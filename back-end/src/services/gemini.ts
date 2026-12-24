import type { Env } from '../types';

/* Gemini (Google Generative Language API) completion client.
   Production uses the configured Cloudflare AI Gateway for all Gemini traffic.
   Local development can use the provider URL directly.
   Curriculum grounding is injected into systemPrompt upstream (Vectorize / R2). */

export interface AiCompletionResult {
  content: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  latencyMs: number;
  finishReason?: string;
  repaired?: boolean;
  generationMs?: number;
  reviewMs?: number;
}

interface GeminiPart {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType?: string; data?: string };
}

interface GeminiResponse {
  modelVersion?: string;
  promptFeedback?: { blockReason?: string };
  candidates?: Array<{
    content?: { parts?: GeminiPart[] };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
  };
}

// Workers supports manual redirects without a compatibility flag. Treat any
// 3xx as a failed attempt and never forward gateway credentials to Location.
const DEFAULT_DIRECT_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const DEFAULT_TIMEOUT_MS = 180_000;
/** Gemini Flash TTS regularly takes 6-9 s and can exceed 10 s under load. */
const DEFAULT_TTS_TIMEOUT_MS = 25_000;

// Use the stable 3.5 Flash-Lite ID: the unqualified Flash alias can be
// redirected to a different generation. Keep TTS isolated from text routes.
export const TEACHING_MODEL='gemini-3.5-flash-lite';
export const NARRATION_MODEL='gemini-3.8-flash-lite-tts';
function buildModelCandidates(env: Env): string[] {
  if(env.ENVIRONMENT==='production')return [TEACHING_MODEL];
  const rawList: string[] = [];
  if (env.GEMINI_MODEL) rawList.push(env.GEMINI_MODEL.trim());
  if (env.GEMINI_FALLBACK_MODEL) rawList.push(env.GEMINI_FALLBACK_MODEL.trim());
  if (env.GEMINI_FALLBACK_MODELS) {
    for (const m of env.GEMINI_FALLBACK_MODELS.split(',')) {
      if (m.trim()) rawList.push(m.trim());
    }
  }
  rawList.push(TEACHING_MODEL);

  return Array.from(new Set(rawList.filter(Boolean)));
}

export interface QuestionRouting {
  question: string;
  hasImage?: boolean;
  hasPdf?: boolean;
  mode?: string;
  difficult?: boolean;
}

export function routeModelsForQuestion(env: Env, routing: QuestionRouting): string[] {
  const base = buildModelCandidates(env);
  if(env.ENVIRONMENT==='production')return base;
  const q = routing.question || '';
  const hard =
    Boolean(routing.difficult || routing.hasImage || routing.hasPdf) ||
    q.length > 220 ||
    /(احسب|حل|اثبت|برهن|معادلة|فسر|قارن|لماذا|مسألة|كيمياء|فيزياء|تجربة|محاكاة)/.test(q) ||
    routing.mode === 'homework' ||
    routing.mode === 'exam';
  if (!hard) return base;
  // Explicit routing takes precedence over the legacy strong-model list.
  const preferred=env.GEMINI_COMPLEX_MODEL?.trim();
  if (preferred) return Array.from(new Set([preferred,...base]));
  const strong = [
    ...(env.GEMINI_FALLBACK_MODELS || '').split(',').map((s) => s.trim()),
    (env.GEMINI_FALLBACK_MODEL || '').trim(),
    ...base,
  ].filter(Boolean);
  return Array.from(new Set(strong));
}

// Only remember transient provider failures. Never put user data here.
const coolingUntil = new Map<string,number>();
// Share definitive model-removal responses between isolates for six hours.
// The marker contains only a deadline, never a prompt, answer, key or user ID.
const removedTtl=6*3600;
function removedKey(env:Env,model:string){
  return 'gateway:removed:v1:'+env.CLOUDFLARE_ACCOUNT_ID+':'+env.AI_GATEWAY_ID+':'+model;
}
const checkedAt=new Map<string,number>();
async function checkRemovedModel(env:Env,base:string,model:string){
  if(!env.AI_CACHE || !isAiGatewayUrl(base))return;
  const key=base+'|'+model, now=Date.now();
  if((coolingUntil.get(key)||0)>now || (checkedAt.get(key)||0)>now)return;
  checkedAt.set(key,now+60000);
  try{
    const until=Number(await env.AI_CACHE.get(removedKey(env,model)));
    if(until>now)coolingUntil.set(key,Math.min(until,now+removedTtl*1000));
  }catch{ /* Try the primary when KV is unavailable. */ }
}

function modelOrder(base:string, candidates:string[]) {
  const now=Date.now();
  const available=candidates.filter(m=>(coolingUntil.get(base+'|'+m) || 0)<=now);
  return available.length ? available : candidates.slice(0,1);
}

function parseImageDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1].toLowerCase(), data: match[2].replace(/\s/g, '') };
}

/** Gemini accepts PDFs natively as inline document data. */
function parseDocumentDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:(application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1].toLowerCase(), data: match[2].replace(/\s/g, '') };
}

// All model attempts (including review and voice) share the same provider
// endpoint. Production must never fall through to a direct Google request.
function gatewayBase(env:Env):string {
  const account=env.CLOUDFLARE_ACCOUNT_ID?.trim();
  const gateway=env.AI_GATEWAY_ID?.trim();
  return account && gateway
    ? `https://gateway.ai.cloudflare.com/v1/${encodeURIComponent(account)}/${encodeURIComponent(gateway)}/google-ai-studio/v1beta`
    : '';
}
function resolveBaseUrl(env: Env): string {
  const configured=(env.GEMINI_BASE_URL || '').trim().replace(/\/+$/, '');
  const expected=gatewayBase(env);
  if(env.ENVIRONMENT==='production'){
    if(!expected || (configured && configured!==expected) || !env.AI_GATEWAY_TOKEN?.trim())
      throw new Error('Cloudflare AI Gateway configuration is incomplete or does not match its binding.');
    return expected;
  }
  return configured || expected || DEFAULT_DIRECT_BASE;
}
function isAiGatewayUrl(baseUrl: string): boolean {
  return new URL(baseUrl).origin==='https://gateway.ai.cloudflare.com';
}
export function gatewayReady(env:Env):boolean {
  try { return isAiGatewayUrl(resolveBaseUrl(env)) && !!env.AI_GATEWAY_TOKEN?.trim(); }
  catch { return false; }
}

function thinkingLevel(env: Env): string {
  const raw = (env.GEMINI_THINKING_LEVEL || 'MINIMAL').trim().toUpperCase();
  if (['MINIMAL', 'LOW', 'MEDIUM', 'HIGH'].includes(raw)) return raw;
  return 'MINIMAL';
}

function requestTimeoutMs(env: Env): number {
  const n = Number(env.GEMINI_REQUEST_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  if (!Number.isFinite(n) || n < 30_000) return DEFAULT_TIMEOUT_MS;
  return Math.min(Math.floor(n), 300_000);
}

export function ttsTimeoutMs(env: Env): number {
  const n = Number(env.GEMINI_TTS_TIMEOUT_MS || DEFAULT_TTS_TIMEOUT_MS);
  if (!Number.isFinite(n) || n < 5_000) return DEFAULT_TTS_TIMEOUT_MS;
  return Math.min(Math.floor(n), 60_000);
}

function buildThinkingConfig(env: Env, model: string): Record<string, unknown> | undefined {
  return model.startsWith('gemini-3.') ? {thinkingLevel:thinkingLevel(env)} : undefined;
}

function buildRequestBody(
  env: Env,
  model: string,
  params: {
    systemPrompt: string;
    userTextPrompt: string;
    imageDataUrl?: string;
    /** Official source PDF, sent to Gemini as an inline document. */
    documentDataUrl?: string;
    /** Additional inline page images (data URLs), e.g. matched textbook pages. */
    extraImages?: string[];
    maxTokens?: number;
    temperature?: number;
    reasoning?: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
    groundedCurriculum?: boolean;
    responseJsonSchema?: Record<string,unknown>;
  },
  options?: { omitThinking?: boolean },
): Record<string, unknown> {
  const grounded = params.groundedCurriculum !== false;
  const defaultTemp = grounded ? 0.2 : 0.35;
  const parts: GeminiPart[] = [{ text: params.userTextPrompt }];
  if (params.imageDataUrl) {
    const image = parseImageDataUrl(params.imageDataUrl);
    if (image) {
      parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
    }
  }
  for (const extra of params.extraImages || []) {
    const image = parseImageDataUrl(extra);
    if (image) {
      parts.push({ inlineData: { mimeType: image.mimeType, data: image.data } });
    }
  }
  if (params.documentDataUrl) {
    const doc = parseDocumentDataUrl(params.documentDataUrl);
    if (doc) {
      parts.push({ inlineData: { mimeType: doc.mimeType, data: doc.data } });
    }
  }
  const generationConfig: Record<string, unknown> = {
    responseMimeType: 'application/json',
    temperature: params.temperature ?? defaultTemp,
    maxOutputTokens: params.maxTokens ?? 1800,
  };
  if (!options?.omitThinking) {
    if(params.responseJsonSchema)generationConfig.responseJsonSchema=params.responseJsonSchema;
    const tc = buildThinkingConfig(params.reasoning ? { ...env, GEMINI_THINKING_LEVEL: params.reasoning } : env, model);
    if (tc) generationConfig.thinkingConfig = tc;
  }
  return {
    systemInstruction: { parts: [{ text: params.systemPrompt }] },
    contents: [{ role: 'user', parts }],
    generationConfig,
  };
}

/** Headers for Google AI Studio via AI Gateway (or direct). */
function buildGeminiHeaders(
  env: Env,
  apiKey: string,
  options: { stream: boolean; model: string; omitProviderKey?: boolean },
): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey && !options.omitProviderKey) {
    headers['x-goog-api-key'] = apiKey;
  }
  if (options.stream) {
    headers.Accept = 'text/event-stream';
  }

  const baseUrl = resolveBaseUrl(env);
  if (isAiGatewayUrl(baseUrl)) {
    /* Authenticated Gateway requires this; new gateways cannot disable auth. */
    const aigToken = (env.AI_GATEWAY_TOKEN || '').trim();
    if (aigToken) {
      headers['cf-aig-authorization'] = aigToken.startsWith('Bearer ')
        ? aigToken
        : `Bearer ${aigToken}`;
    } else {
      console.warn(
        JSON.stringify({
          event: 'ai_gateway_missing_token',
          gatewayId: env.AI_GATEWAY_ID || null,
          model: options.model,
        }),
      );
    }
    /* Never serve Gemini chat from AI Gateway cache (prevents stale/identical answers). */
    headers['cf-aig-skip-cache'] = 'true';
    const ttl = Number(env.AI_GATEWAY_CACHE_TTL || 0);
    headers['cf-aig-cache-ttl'] = Number.isFinite(ttl) && ttl > 0 ? String(Math.floor(ttl)) : '0';
    headers['cf-aig-metadata'] = JSON.stringify({
      service: 'ai-teacher-backend',
      model: options.model,
      stream: options.stream,
    });
  }
  return headers;
}

function isThinkingConfigError(status: number, msg: string): boolean {
  return status === 400 && /thinking|unknown name|invalid.*generationconfig/i.test(msg);
}

function textFromChunk(data: GeminiResponse | null): string {
  if (!data?.candidates?.[0]?.content?.parts) return '';
  return data.candidates[0].content.parts
    .filter((part) => !part.thought)
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('');
}

/** Parse Gemini SSE (`alt=sse`) or newline-delimited JSON stream into chunks. */
async function* iterateGeminiStream(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<GeminiResponse> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const emitJson = function* (raw: string): Generator<GeminiResponse> {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '[DONE]') return;
    try {
      const parsed = JSON.parse(trimmed) as GeminiResponse | GeminiResponse[];
      if (Array.isArray(parsed)) {
        for (const item of parsed) yield item;
      } else {
        yield parsed;
      }
    } catch {
      /* incomplete JSON fragment — wait for more bytes */
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    if (buffer.includes('data:')) {
      const parts = buffer.split('\n');
      buffer = parts.pop() || '';
      let dataBlock = '';
      for (const line of parts) {
        if (line.startsWith('data:')) {
          dataBlock += line.slice(5).trim();
        } else if (!line.trim() && dataBlock) {
          yield* emitJson(dataBlock);
          dataBlock = '';
        } else if (line.trim() && !line.startsWith(':')) {
          yield* emitJson(line);
        }
      }
      if (dataBlock) {
        try {
          const parsed = JSON.parse(dataBlock) as GeminiResponse;
          yield parsed;
          dataBlock = '';
        } catch {
          buffer = `data: ${dataBlock}${buffer}`;
        }
      }
    } else {
      const start = buffer.indexOf('{');
      if (start > 0) buffer = buffer.slice(start);
      let depth = 0;
      let inString = false;
      let escaped = false;
      let objStart = -1;
      for (let i = 0; i < buffer.length; i++) {
        const ch = buffer[i];
        if (inString) {
          if (escaped) escaped = false;
          else if (ch === '\\') escaped = true;
          else if (ch === '"') inString = false;
          continue;
        }
        if (ch === '"') inString = true;
        else if (ch === '{') {
          if (depth === 0) objStart = i;
          depth++;
        } else if (ch === '}') {
          depth--;
          if (depth === 0 && objStart >= 0) {
            const slice = buffer.slice(objStart, i + 1);
            yield* emitJson(slice);
            buffer = buffer.slice(i + 1);
            i = -1;
            objStart = -1;
          }
        }
      }
    }
  }

  if (buffer.trim()) {
    const cleaned = buffer.replace(/^data:\s*/gm, '').trim();
    if (cleaned.startsWith('[')) {
      try {
        const arr = JSON.parse(cleaned) as GeminiResponse[];
        for (const item of arr) yield item;
        return;
      } catch {
        /* fall through */
      }
    }
    yield* (function* () {
      yield* emitJson(cleaned);
    })();
  }
}

/**
 * Stream tokens from Gemini. Invokes onChunk for each text delta.
 * Accumulates and returns the same shape as a non-streaming call.
 */
export async function callGemini(
  env: Env,
  params: {
    systemPrompt: string;
    userTextPrompt: string;
    imageDataUrl?: string;
    /** Official source PDF, sent to Gemini as an inline document. */
    documentDataUrl?: string;
    /** Additional inline page images (data URLs). */
    extraImages?: string[];
    maxTokens?: number;
    temperature?: number;
    reasoning?: 'MINIMAL' | 'LOW' | 'MEDIUM' | 'HIGH';
    groundedCurriculum?: boolean;
    responseJsonSchema?: Record<string,unknown>;
    /** When true (default), use streamGenerateContent. */
    stream?: boolean;
    deadline?:number;
    onChunk?: (delta: string, fullSoFar: string) => void;
    /** Difficulty-routed model order (see routeModelsForQuestion). */
    modelPreference?: string[];
  },
): Promise<AiCompletionResult> {
  const apiKey = (env.GEMINI_API_KEY || '').trim();
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the backend worker.');
  }

  const useStream = params.stream !== false;
  const baseUrl = resolveBaseUrl(env);
  const viaGateway = isAiGatewayUrl(baseUrl);
  const candidates =
    env.ENVIRONMENT!=='production' && params.modelPreference && params.modelPreference.length
      ? Array.from(new Set([...params.modelPreference, ...buildModelCandidates(env)]))
      : buildModelCandidates(env);
  const startedAt = Date.now();
  const errors: string[] = [];
  const timeoutMs = requestTimeoutMs(env);

  if(candidates.length>1)await checkRemovedModel(env,baseUrl,candidates[0]);
  const order=modelOrder(baseUrl,candidates);
  const complex=params.reasoning==='HIGH' || params.reasoning==='MEDIUM';
  for (const model of order) {
    const healthKey=baseUrl+'|'+model;
    const attemptStartedAt = Date.now();
    const remaining=Math.min(timeoutMs,(params.deadline || (attemptStartedAt+timeoutMs))-attemptStartedAt);
    if(remaining<1000)break;
    const controller = new AbortController();
    let emittedText = false;
    let firstTextMs: number | null = null;
    const timeout = setTimeout(() => controller.abort(), remaining);
    // Give complex reasoning and the last available route a longer first
    // token window. A productive stream is subject only to the overall deadline.
    const firstWindow = order.length===1 || model===order.at(-1) ? 15000 : complex ? 10000 : 6000;
    const firstTextTimeout = useStream ? setTimeout(() => controller.abort(), Math.min(firstWindow, remaining)) : undefined;

    try {
      const headers = buildGeminiHeaders(env, apiKey, { stream: useStream, model });

      const sendFetch = (omitThinking: boolean) => {
        const body = buildRequestBody(env, model, params, { omitThinking });
        const endpoint = useStream
          ? `${baseUrl}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
          : `${baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
        return fetch(endpoint, {
          method: 'POST',
          redirect: 'manual',
          headers,
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      };

      let res = await sendFetch(false);

      if (!res.ok) {
        const errData = (await res.json().catch(() => null)) as GeminiResponse | null;
        const msg = errData?.error?.message || `HTTP ${res.status}`;
        if (isThinkingConfigError(res.status, msg) ||
            (res.status===400 && params.responseJsonSchema && /schema|constraint/i.test(msg))) {
          console.warn(
            JSON.stringify({
              event: 'gemini_retry_without_optional_config',
              model,
              viaGateway,
              status: res.status,
              msg,
            }),
          );
          res = await sendFetch(true);
        } else {
          if (res.status===404) {
            const removed=/no longer available|no longer supported|has been retired/i.test(msg);
            const until=Date.now()+(removed?removedTtl:60)*1000;
            coolingUntil.set(healthKey,until);
            if(removed && viaGateway && env.AI_CACHE){
              try{await env.AI_CACHE.put(removedKey(env,model),String(until),{expirationTtl:removedTtl});}
              catch{ /* The isolate still skips the retired route. */ }
            }
          }
          if (res.status===429 || res.status>=500) {
            const seconds=Number(res.headers.get('retry-after'));
            coolingUntil.set(healthKey,Date.now()+1000*Math.min(120,Math.max(5,seconds || 30)));
          }
          errors.push(`${model}: ${msg}`);
          console.error(
            JSON.stringify({
              event: 'gemini_attempt_failed',
              model,
              viaGateway,
              status: res.status,
              elapsedMs: Date.now() - attemptStartedAt,
              msg,
            }),
          );
          continue;
        }
      }

      if (useStream) {
        if (!res.ok || !res.body) {
          const data = (await res.json().catch(() => null)) as GeminiResponse | null;
          const msg = data?.error?.message || `HTTP ${res.status}`;
          errors.push(`${model}: ${msg}`);
          console.error(
            JSON.stringify({
              event: 'gemini_attempt_failed',
              model,
              viaGateway,
              status: res.status,
              elapsedMs: Date.now() - attemptStartedAt,
              msg,
            }),
          );
          continue;
        }

        let content = '';
        let promptTokens = 0;
        let completionTokens = 0;
        let modelVersion = model;
        let streamError = '';
        let finishReason = '';

        for await (const chunk of iterateGeminiStream(res.body)) {
          finishReason = chunk.promptFeedback?.blockReason || chunk.candidates?.[0]?.finishReason || finishReason;
          if (chunk.error?.message) {
            streamError = chunk.error.message;
            errors.push(`${model}: ${streamError}`);
            if (emittedText) throw new Error('Gemini stream interrupted after output');
            content = '';
            break;
          }
          const delta = textFromChunk(chunk);
          if (delta) {
            if (!emittedText) {
              emittedText = true;
              coolingUntil.delete(healthKey);
              firstTextMs = Date.now() - attemptStartedAt;
              if (firstTextTimeout !== undefined) clearTimeout(firstTextTimeout);
            }
            content += delta;
            params.onChunk?.(delta, content);
          }
          if (chunk.modelVersion) modelVersion = chunk.modelVersion;
          if (chunk.usageMetadata) {
            promptTokens = Number(chunk.usageMetadata.promptTokenCount || promptTokens);
            completionTokens = Number(
              Math.max(chunk.usageMetadata.candidatesTokenCount || 0, (chunk.usageMetadata.totalTokenCount || 0) - promptTokens, completionTokens),
            );
          }
        }

        if (!content.trim() && !finishReason) {
          if (!streamError) errors.push(`${model}: empty streamed completion`);
          console.error(
            JSON.stringify({
              event: 'gemini_empty_stream',
              model,
              modelVersion,
              viaGateway,
              elapsedMs: Date.now() - attemptStartedAt,
              streamError: streamError || null,
            }),
          );
          continue;
        }

        const latencyMs = Date.now() - startedAt;
        console.log(
          JSON.stringify({
            event: 'gemini_ok',
            requestedModel: model,
            model: modelVersion,
            viaGateway,
            stream: true,
            firstTextMs,
            latencyMs,
            promptTokens,
            completionTokens,
          }),
        );
        return {
          content: content.trim(),
          finishReason: finishReason || "INTERRUPTED",
          model: modelVersion,
          promptTokens,
          completionTokens,
          latencyMs,
        };
      }

      /* Non-streaming fallback (eligible for AI Gateway cache TTL). */
      const data = (await res.json().catch(() => null)) as GeminiResponse | null;

      if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        errors.push(`${model}: ${msg}`);
        console.error(
          JSON.stringify({
            event: 'gemini_attempt_failed',
            model,
            viaGateway,
            status: res.status,
            elapsedMs: Date.now() - attemptStartedAt,
            msg,
          }),
        );
        continue;
      }

      const content = textFromChunk(data).trim();
      if (!content && !data?.promptFeedback?.blockReason && !data?.candidates?.[0]?.finishReason) {
        const reason = data?.candidates?.[0]?.finishReason;
        errors.push(`${model}: empty completion${reason ? ` (${reason})` : ''}`);
        console.error(
          JSON.stringify({
            event: 'gemini_empty_completion',
            model,
            viaGateway,
            reason: reason || null,
            elapsedMs: Date.now() - attemptStartedAt,
          }),
        );
        continue;
      }

      const latencyMs = Date.now() - startedAt;
      console.log(
        JSON.stringify({
          event: 'gemini_ok',
          requestedModel: model,
          model: data?.modelVersion || model,
          viaGateway,
          stream: false,
          latencyMs,
          promptTokens: Number(data?.usageMetadata?.promptTokenCount || 0),
          completionTokens: Number(data?.usageMetadata?.candidatesTokenCount || 0),
        }),
      );
      return {
        content,
        finishReason: data?.promptFeedback?.blockReason || data?.candidates?.[0]?.finishReason || "INTERRUPTED",
        model: data?.modelVersion || model,
        promptTokens: Number(data?.usageMetadata?.promptTokenCount || 0),
        completionTokens: Number(data?.usageMetadata?.candidatesTokenCount || 0),
        latencyMs,
      };
    } catch (err) {
      if (controller.signal.aborted && !emittedText) coolingUntil.set(healthKey,Date.now()+20000);
      if (emittedText) return { content: '', model, finishReason: 'INTERRUPTED', promptTokens: 0, completionTokens: 0, latencyMs:Date.now()-startedAt };
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${model}: ${msg}`);
      console.error(
        JSON.stringify({
          event: 'gemini_attempt_exception',
          model,
          viaGateway,
          elapsedMs: Date.now() - attemptStartedAt,
          msg,
        }),
      );
    } finally {
      clearTimeout(timeout);
      if (firstTextTimeout !== undefined) clearTimeout(firstTextTimeout);
    }
  }

  throw new Error(`All Gemini models failed: ${errors.join(' | ')}`);
}

/* ------------------------------------------------------------------ */
/* Text-to-speech (Gemini Flash TTS)                                    */
/* ------------------------------------------------------------------ */

export interface TtsResult {
  /** base64-encoded audio returned by Gemini. */
  data: string;
  /** e.g. audio/L16;codec=pcm;rate=24000 */
  mimeType: string;
  model: string;
}

// Unary speech generation returns a WAV container by default. Do not put
// delivery instructions in text: the model speaks the transcript verbatim.
export async function callGeminiTts(
  env: Env,
  params: { text: string; voice?: string; languageCode?: string; gender?: string },
): Promise<TtsResult> {
  const apiKey = (env.GEMINI_API_KEY || '').trim();
  const gateway = isAiGatewayUrl(resolveBaseUrl(env));
  if (gateway ? !env.AI_GATEWAY_TOKEN?.trim() : !apiKey) throw new Error('TTS authentication is not configured.');
  const text = (params.text || '').replace(/\s+/g, ' ').trim();
  if (!text) throw new Error('TTS text is empty.');
  const male = String(params.gender || '').toLowerCase() === 'male';
  const defaultVoice = male ? 'Puck' : 'Kore';
  const voice = (params.voice || env.GEMINI_TTS_VOICE || defaultVoice).trim() || defaultVoice;
  const languageCode = (params.languageCode || env.GEMINI_TTS_LANGUAGE || 'ar-IQ').trim();
  const dialect=languageCode.startsWith('de')?'standard German':languageCode.startsWith('en')?'English':'Iraqi Arabic';
  const model=NARRATION_MODEL;
  const baseUrl=resolveBaseUrl(env);
  const style='Warm, patient school teacher. Speak clearly in '+dialect+' at a moderate pace. Pause briefly after equations.';
  const tryOnce=async (useLanguage:boolean) => {
    const speechConfig={voiceConfig:{voice},...(useLanguage?{languageCode}:{})};
    const res=await fetch(baseUrl+'/models/'+model+':generateContent',{
      method:'POST',redirect:'manual',
      headers:buildGeminiHeaders(env,apiKey,{stream:false,model,omitProviderKey:gateway}),
      signal:AbortSignal.timeout(ttsTimeoutMs(env)),
      body:JSON.stringify({
        contents:[{role:'user',parts:[{text,speechMetadata:{style}}]}],
        generationConfig:{responseModalities:['AUDIO'],speechConfig}
      })
    });
    const data=(await res.json().catch(()=>null)) as GeminiResponse|null;
    if(!res.ok)return {ok:false as const,status:res.status,msg:data?.error?.message || 'HTTP '+res.status};
    const parts=data?.candidates?.[0]?.content?.parts || [];
    const inline=parts.find(p=>p.inlineData?.data)?.inlineData;
    if(!inline?.data)throw Error('Empty TTS audio');
    return {ok:true as const,data:inline.data,mimeType:inline.mimeType || 'audio/wav'};
  };
  let result=await tryOnce(true);
  if(!result.ok && result.status===400 && /language|locale|ar[-_]IQ/i.test(result.msg))result=await tryOnce(false);
  if(!result.ok)throw Error('Gemini TTS failed: '+result.msg);
  console.log(JSON.stringify({event:'gemini_tts_ok',model,voice,languageCode,chars:text.length}));
  return {data:result.data,mimeType:result.mimeType,model};
}
