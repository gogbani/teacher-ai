/**
 * AI token-saving cache in front of Gemini.
 *
 * Three Cloudflare stores, each with one job:
 *  - Workers KV  (`AI_CACHE`)     fast lookup of recent completions (30-day TTL).
 *  - R2          (`AI_RESPONSES`) durable archive of every AI response,
 *                                bucket `lessons-response`, keyed by prompt hash.
 *  - D1          (`ai_response_cache`) index + hit counters for auditing savings.
 *
 * An exact repeat of the same system prompt + user prompt (+ image) returns the
 * stored completion without calling Gemini at all → zero AI tokens.
 */
import type { Env } from '../types';
import type { callGemini, AiCompletionResult } from './gemini';
import { TEACHING_MODEL } from './gemini';

import { qualityInstruction, validate, verifiedCompletion, type QualityPolicy } from './quality';

/** Bump when the prompt/response shape changes so old entries stop matching. */
const CACHE_VERSION = 'v7';
const KV_TTL_SECONDS = 60 * 60 * 24 * 30;
/** Tiny prompts are cheap; caching them adds noise. */
const MIN_CACHEABLE_CHARS = 200;

/** In-flight generations shared by identical concurrent requests. */
const inFlight = new Map<string, Promise<CachedAiCompletion>>();

export interface AiCacheRequest {
  systemPrompt: string;
  userTextPrompt: string;
  imageDataUrl?: string;
  documentDataUrl?: string;
  extraImages?: string[];
  maxTokens?: number;
  temperature?: number;
  groundedCurriculum?: boolean;
  /** Model order chosen for this turn (difficulty routing); part of the key. */
  modelPreference?: string[];
  reasoning?: string;
}

export interface AiCacheContext {
  endpoint: string;
  quality: QualityPolicy;
  waitUntil?: (job: Promise<unknown>) => void;
  sessionId?: string | null;
  subjectPath?: string | null;
  /** Account that caused the call; scopes the R2 archive for deletion. */
  accountId?: string | null;
}

export interface CachedAiCompletion extends AiCompletionResult {
  cached: boolean;
}

interface KvEntry {
  v: number;
  content: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  r2Key?: string;
  savedAt: string;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Stable hash of everything that can change the model output. */
export async function buildAiCacheKey(env: Env, request: AiCacheRequest, accountId?: string | null): Promise<string> {
  const canonical = JSON.stringify({
    v: CACHE_VERSION,
    accountId: accountId || null,
    model: env.ENVIRONMENT==='production' ? TEACHING_MODEL : env.GEMINI_MODEL || TEACHING_MODEL,
    systemPrompt: request.systemPrompt,
    userTextPrompt: request.userTextPrompt,
    imageHash: request.imageDataUrl ? await sha256Hex(request.imageDataUrl) : '',
    documentHash: request.documentDataUrl ? await sha256Hex(request.documentDataUrl) : '',
    extraImagesHash:
      request.extraImages && request.extraImages.length
        ? await sha256Hex(request.extraImages.join('|'))
        : '',
    maxTokens: request.maxTokens ?? null,
    temperature: request.temperature ?? null,
    grounded: request.groundedCurriculum !== false,
    modelPreference: request.modelPreference ?? null,
    reasoning: request.reasoning ?? env.GEMINI_THINKING_LEVEL,
  });
  return sha256Hex(canonical);
}

async function bumpCacheHit(env: Env, cacheKey: string): Promise<void> {
  if (!env.DB) return;
  await env.DB.prepare(
    'UPDATE ai_response_cache SET hits = hits + 1, last_hit_at = ? WHERE cache_key = ?',
  )
    .bind(new Date().toISOString(), cacheKey)
    .run();
}

async function readCachedCompletion(
  env: Env,
  cacheKey: string,
  waitUntil?: AiCacheContext['waitUntil'],
): Promise<AiCompletionResult | null> {
  if (!env.AI_CACHE) return null;
  try {
    const entry = (await env.AI_CACHE.get(cacheKey, 'json')) as KvEntry | null;
    if (!entry || entry.v !== Number(CACHE_VERSION.slice(1)) || !entry.content) return null;
    const bump=bumpCacheHit(env, cacheKey).catch(() => {});
    if (waitUntil) waitUntil(bump);
    else await bump;
    return {
      content: entry.content,
      model: entry.model,
      /* Tokens already paid for on the first call; this hit costs 0. */
      promptTokens: 0,
      completionTokens: 0,
      latencyMs: 0,
    };
  } catch (err) {
    console.error('AI cache read failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

/**
 * Persist one completion: full JSON in R2 `lessons-response`,
 * hot copy in KV, and an audit row in D1.
 */
export async function saveAiCompletion(
  env: Env,
  input: {
    cacheKey: string;
    request: AiCacheRequest;
    result: AiCompletionResult;
    endpoint: string;
    sessionId?: string | null;
    subjectPath?: string | null;
    accountId?: string | null;
  },
): Promise<string | null> {
  const { cacheKey, request, result } = input;
  const now = new Date().toISOString();
  /* Account-scoped prefix so a deleted account's archive can be purged. */
  const scope = input.accountId ? (await sha256Hex(input.accountId)).slice(0, 16) : '';
  const r2Key = `ai-responses/${scope ? `${scope}/` : ''}${now.slice(0, 10)}/${cacheKey.slice(0, 2)}/${cacheKey}.json`;

  const archive = {
    version: 1,
    cacheKey,
    endpoint: input.endpoint,
    sessionId: input.sessionId ?? null,
    subjectPath: input.subjectPath ?? null,
    model: result.model,
    createdAt: now,
    request: {
      systemPrompt: request.systemPrompt,
      userTextPrompt: request.userTextPrompt,
      hasImage: Boolean(request.imageDataUrl),
      maxTokens: request.maxTokens ?? null,
      temperature: request.temperature ?? null,
      groundedCurriculum: request.groundedCurriculum !== false,
    },
    response: {
      content: result.content,
      promptTokens: result.promptTokens,
      completionTokens: result.completionTokens,
      latencyMs: result.latencyMs,
    },
  };

  let storedR2Key: string | null = null;
  if (env.AI_RESPONSES) {
    try {
      await env.AI_RESPONSES.put(r2Key, JSON.stringify(archive), {
        httpMetadata: { contentType: 'application/json' },
        customMetadata: {
          cacheKey,
          model: result.model,
          endpoint: input.endpoint,
        },
      });
      storedR2Key = r2Key;
    } catch (err) {
      console.error('AI response archive failed:', err instanceof Error ? err.message : err);
    }
  }

  if (env.AI_CACHE) {
    try {
      const entry: KvEntry = {
        v: Number(CACHE_VERSION.slice(1)),
        content: result.content,
        model: result.model,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        r2Key: storedR2Key ?? undefined,
        savedAt: now,
      };
      await env.AI_CACHE.put(cacheKey, JSON.stringify(entry), {
        expirationTtl: KV_TTL_SECONDS,
        metadata: { endpoint: input.endpoint, model: result.model },
      });
    } catch (err) {
      console.error('AI cache write failed:', err instanceof Error ? err.message : err);
    }
  }

  if (env.DB) {
    try {
      await env.DB.prepare(
        `INSERT INTO ai_response_cache (cache_key, endpoint, model, r2_key, prompt_tokens, completion_tokens, hits, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)
         ON CONFLICT(cache_key) DO NOTHING`,
      )
        .bind(
          cacheKey,
          input.endpoint,
          result.model,
          storedR2Key ?? '',
          result.promptTokens,
          result.completionTokens,
          now,
        )
        .run();
    } catch (err) {
      console.error('AI cache index failed:', err instanceof Error ? err.message : err);
    }
  }

  return storedR2Key;
}

/**
 * Drop-in replacement for `callGemini`: same params, plus KV/R2/D1 bookkeeping.
 * On a cache hit the stored completion is replayed through `onChunk` so SSE
 * consumers keep working unchanged. Concurrent identical requests share one
 * Gemini call (single-flight) instead of paying for the same tokens twice.
 */
export async function callGeminiCached(
  env: Env,
  params: Parameters<typeof callGemini>[1],
  context: AiCacheContext,
): Promise<CachedAiCompletion> {
  const policy = context.quality;
  params = { ...params, systemPrompt: params.systemPrompt + '\n' + qualityInstruction(policy) };
  const cacheable =
    params.systemPrompt.length + params.userTextPrompt.length >= MIN_CACHEABLE_CHARS;
  if (!cacheable) {
    const result = await verifiedCompletion(env, params, policy);
    params.onChunk?.(result.content, result.content);
    return { ...result, cached: false };
  }

  const cacheKey = await buildAiCacheKey(env, params, JSON.stringify([context.accountId,context.subjectPath,policy.kind,policy.review,policy.finalRequired,policy.steps]));
  const cached = await readCachedCompletion(env, cacheKey, context.waitUntil);
  if (cached && !validate(cached.content, policy)) {
    /* Replay the whole answer as one chunk; the chat SSE handler parses it fine. */
    params.onChunk?.(cached.content, cached.content);
    return { ...cached, cached: true };
  }

  /* Single-flight: a second identical request waits for the first one. */
  const pending = inFlight.get(cacheKey);
  if (pending) {
    const shared = await pending;
    params.onChunk?.(shared.content, shared.content);
    return { ...shared, cached:true, promptTokens:0, completionTokens:0 };
  }

  const task = (async (): Promise<CachedAiCompletion> => {
    const result = await verifiedCompletion(env, params, policy);
    const persist=saveAiCompletion(env, {
      cacheKey,
      request: params,
      result,
      endpoint: context.endpoint,
      sessionId: context.sessionId,
      subjectPath: context.subjectPath,
      accountId: context.accountId,
    }).catch(()=>{ console.warn('AI response persistence failed'); });
    if (context.waitUntil) context.waitUntil(persist);
    else await persist;
    params.onChunk?.(result.content, result.content);
    return { ...result, cached: false };
  })();
  inFlight.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inFlight.delete(cacheKey);
  }
}

/**
 * Delete every archived AI artifact (responses, audio, images) that belongs to
 * one account. Only objects stored under the account-scoped prefix can be
 * attributed; older unscoped objects expire through the retention sweep.
 */
export async function purgeAccountArchive(env: Env, accountId: string): Promise<number> {
  if (!env.AI_RESPONSES) return 0;
  const scope = (await sha256Hex(accountId)).slice(0, 16);
  let deleted = 0;
  for (const prefix of [`ai-responses/${scope}/`, `ai-audio/${scope}/`, `ai-images/${scope}/`]) {
    let cursor: string | undefined;
    do {
      const listed = await env.AI_RESPONSES.list({ prefix, cursor, limit: 1000 });
      const keys = listed.objects.map((o) => o.key);
      if (keys.length) await env.AI_RESPONSES.delete(keys);
      deleted += keys.length;
      cursor = listed.truncated ? listed.cursor : undefined;
    } while (cursor);
  }
  return deleted;
}
