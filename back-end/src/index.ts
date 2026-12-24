import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Context } from 'hono';
import type { Env, TutorResponsePayload } from './types';
import {
  accessForAccount,
  ensureSyntheticAccount,
  getAccountByEmail,
  getAccountById,
  lockCurriculumSelection,
  publicProfile,
  type AccountRecord,
} from './services/accounts';
import { destroySession, issueSessionCookie, readSession, clearSessionCookie } from './services/sessionAuth';
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  needsPasswordRehash,
  verifyPassword,
} from './services/passwords';
import {
  canReadSubjectPath,
  filterCurriculumTree,
} from './services/curriculumAccess';
import {
  isTestAuthEnabled,
  issueTestSessionCookie,
  readTestSession,
} from './services/testAuth';
import {
  buildImageApiUrl,
  buildPdfApiUrl,
  auditSubjectBundle,
  getCurriculumTree,
  getPromptFilesIndex,
  imageR2KeyForLesson,
  loadSubjectBundle, forLesson,
  r2KeyBelongsToLock,
  resolveSubjectEntry,
} from './services/curriculum';
import {
  addMessage,
  checkDbHealth,
  consumeEmailVerification,
  createEmailVerification,
  deleteSessionById,
  ensureSchema,
  ensureSession,
  getRecentMessages, getSessionHeader,
  getSessionWithMessages,
  getStudentByEmail,
  getStudentProgressSummary,
  getStudentUsageSummary,
  listSessions,
  logAiUsage,
  recordLessonProgress,
  recordPracticeAttempt,
  updateAccountPasswordHash,
  updateSessionTitle,
  upsertCurriculumBook,
  upsertStudent,
  verifyDbBinding,
} from './services/db';
import { QualityError } from './services/quality';
import { learningPlan, teachingPlan, understand } from './services/learning';
import { lessonSources } from './services/lessonSources';
import { callGeminiCached, purgeAccountArchive } from './services/aiCache';
import { callGeminiTts, routeModelsForQuestion, gatewayReady } from './services/gemini';
import { getOrGenerateIllustration } from './services/illustration';
import {
  buildOptimizedTutorPrompt,
  buildPracticePrompt,
  normalizeTutorMode,
  parsePracticeModelOutput,
  parseTutorModelOutput,
  sanitizePracticeCheck,
  type PupilSnapshot,
} from './services/promptOptimizer';
import {
  clientWantsStream,
  createSseResponse,
  type SseSend,
} from './services/sse';
import {
  VECTORIZE_MIN_SCORE,
  indexCurriculumFromR2,
  queryCurriculumVectors,
  rollbackIndexedFile,
} from './services/vectorize';
import { emitFrontendWebhook } from './services/webhook';
import {
  LOGIN_ACCOUNT_POLICY,
  LOGIN_IP_POLICY,
  SIGNUP_IP_POLICY,
  clearFailures,
  reconcileAiTokens,
  reserveAiQuota,
  registerAttempt,
  throttleState,
} from './services/rateLimit';
import { inferSubjectCategory, normalizeText, expandStudentQuery } from './utils/arabic';
import { buildRerankedEvidence } from './services/hybrid';

const app = new Hono<{ Bindings: Env }>();

const CORS_ALLOWED_ORIGINS = [
  'https://ai-teacher-frontend.ahmedsafaa5599.workers.dev',
  'http://localhost:8787',
  'http://127.0.0.1:8787',
  'http://localhost:8788',
  'http://127.0.0.1:8788',
];

app.use(
  '*',
  cors({
    origin: (origin) => {
      if (!origin) return CORS_ALLOWED_ORIGINS[0];
      if (CORS_ALLOWED_ORIGINS.includes(origin)) return origin;
      if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return origin;
      /* Unknown origin: no CORS headers at all (browser blocks it). */
      return undefined;
    },
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-API-Key', 'X-Request-Id'],
    credentials: true,
    maxAge: 86400,
  }),
);

/** Paths that stay public (no lysna_session required). */
const PUBLIC_API_PATHS = new Set([
  '/api/health',
  '/api/signup',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/verify-email',
]);

const ADMIN_REINDEX_PATH = '/api/admin/vectorize/reindex';
const ADMIN_ROLLBACK_PATH = '/api/admin/vectorize/rollback';
const ADMIN_PATHS = new Set([ADMIN_REINDEX_PATH, ADMIN_ROLLBACK_PATH]);

/** Admin operations require the server-side API key, never a student session. */
function hasAdminApiKey(c: Context<{ Bindings: Env }>): boolean {
  const configured = (c.env.BACKEND_API_KEY || '').trim();
  const provided = c.req.header('x-api-key') || '';
  return Boolean(configured) && provided === configured;
}

function clientIp(c: Context<{ Bindings: Env }>): string {
  /* cf-connecting-ip is set by Cloudflare and cannot be spoofed by the client;
     x-real-ip is only a fallback for local/dev or a trusted proxy. */
  const cfIp = c.req.header('cf-connecting-ip');
  if (cfIp) return cfIp;
  const realIp = c.req.header('x-real-ip');
  if (realIp && /^[0-9a-fA-F:.]{2,45}$/.test(realIp)) return realIp;
  return 'unknown';
}

function tooManyAttempts(
  c: Context<{ Bindings: Env }>,
  state: { retryAfterSeconds: number },
): Response {
  const retry = Math.max(1, state.retryAfterSeconds);
  return c.json(
    {
      ok: false,
      retryAfter: true,
      error: 'Too many attempts. Please try again later.',
      retryAfterSeconds: retry,
    },
    429,
    { 'retry-after': String(retry) },
  );
}

// Optional shared secret check when BACKEND_API_KEY is configured
app.use('/api/*', async (c, next) => {
  const configuredKey = (c.env.BACKEND_API_KEY || '').trim();
  if (!configuredKey) return next();
  const path = c.req.path;
  if (path === '/api/health') {
    return next();
  }
  const provided = c.req.header('x-api-key') || '';
  if (provided !== configuredKey) {
    return c.json({ ok: false, error: 'Unauthorized API request.' }, 401);
  }
  return next();
});

/** Session auth for every /api/* route except signup/login/logout/health. */
app.use('/api/*', async (c, next) => {
  const path = c.req.path;
  if (PUBLIC_API_PATHS.has(path)) return next();
  /* Admin jobs authenticate with the server-side API key, not a pupil cookie. */
  if (ADMIN_PATHS.has(path) && hasAdminApiKey(c)) return next();

  const account = await currentAccount(c);
  if (!account) {
    return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  }
  c.set('account' as never, account as never);
  return next();
});

app.onError((err, c) => {
  /* Details stay in the server log; the client only gets a generic message. */
  console.error(
    JSON.stringify({
      event: 'unhandled_backend_error',
      path: c.req.path,
      msg: err instanceof Error ? err.message : String(err),
    }),
  );
  return c.json({ ok: false, error: 'Internal server error' }, 500);
});

/* ---------------- account & curriculum access helpers ---------------- */
async function currentAccount(c: Context<{ Bindings: Env }>): Promise<AccountRecord | null> {
  const authenticated=c.get('account' as never) as AccountRecord | undefined;
  if (authenticated) return authenticated;
  const cookie = c.req.header('cookie');
  /* Real sessions first; local test sessions only when TEST_AUTH is on. */
  const accountId = (await readSession(c.env, cookie)) || (await readTestSession(c.env, cookie));
  if (!accountId) return null;
  return getAccountById(c.env, accountId);
}

function curriculumAccessError(
  c: Context<{ Bindings: Env }>,
  reason: 'university' | 'missing-selection' | 'invalid-selection',
) {
  if (reason === 'university') {
    return c.json(
      { ok: false, university: true, error: 'Curricula is not available for university accounts.' },
      403,
    );
  }
  if (reason === 'missing-selection') {
    return c.json({ ok: false, onboarding: true, error: 'Onboarding required.' }, 409);
  }
  return c.json(
    {
      ok: false,
      invalidSelection: true,
      error: 'Your curriculum selection is invalid. Please contact support.',
    },
    409,
  );
}

/* A PDF may only be downloaded when it belongs to a subject inside the
   account's locked class. Bundles are cached by loadSubjectBundle. */
async function isPdfKeyAllowed(
  env: Env,
  stage: string,
  className: string,
  key: string,
): Promise<boolean> {
  if (!r2KeyBelongsToLock(key, stage, className) || !/\.pdf$/i.test(key)) return false;
  const index = await getPromptFilesIndex(env);
  return index.files.some((entry) => {
    const prefix = String(entry.r2Key || '').replace(/\/+$/, '');
    return key.startsWith(`${prefix}/`) && (entry.pdfFiles || []).some((name) => key.endsWith(`/${name}`));
  });
}

/* ---------------- local-only test sessions (never in production) ----------------
   Disabled unless TEST_AUTH=1 in the local environment; a normal build gets 404. */
app.post('/__test/login', async (c) => {
  if (!isTestAuthEnabled(c.env)) return c.notFound();
  const body = (await c.req.json().catch(() => null)) as {
    email?: string;
    verified?: boolean;
  } | null;
  const email = body && typeof body.email === 'string' ? body.email.trim() : '';
  if (!email) return c.json({ ok: false, error: 'email is required.' }, 400);
  const account = await ensureSyntheticAccount(c.env, email, body?.verified !== false);
  const cookie = await issueTestSessionCookie(c.env, account.id);
  if (!cookie) return c.notFound();
  return c.json({ ok: true, account: publicProfile(account) }, 200, { 'set-cookie': cookie });
});

app.get('/', (c) =>
  c.json({
    ok: true,
    service: 'ai-teacher-backend',
    environment: c.env.ENVIRONMENT || 'production',
    endpoints: [
      '/api/health',
      '/api/signup',
      '/api/student',
      '/api/curriculum',
      '/api/curriculum/subject',
      '/api/r2/image',
      '/api/r2/pdf',
      '/api/sessions',
      '/api/chat',
      '/api/lesson',
      '/api/practice',
    ],
  }),
);

app.get('/api/health', async (c) => {
  await ensureSchema(c.env.DB);
  const dbOk = await checkDbHealth(c.env.DB);
  const binding = await verifyDbBinding(c.env.DB);
  let r2Subjects = 0;
  let r2Ok = false;
  try {
    const idx = await getPromptFilesIndex(c.env);
    r2Subjects = idx.count || idx.files.length;
    r2Ok = true;
  } catch {
    r2Ok = false;
  }

  return c.json({
    ok: dbOk && binding.ok && r2Ok,
    tutorVersion: 'verified-lesson-v9',
    service: 'ai-teacher-backend',
    environment: c.env.ENVIRONMENT || 'production',
    database: {
      ok: dbOk && binding.ok,
      binding: 'DB',
      name: 'ai-teacher-db',
      tables: binding.tables,
      error: binding.error,
    },
    curriculumR2: { ok: r2Ok, bucket: 'lessons', totalSubjects: r2Subjects },
    aiCache: {
      kv: Boolean(c.env.AI_CACHE),
      responsesBucket: Boolean(c.env.AI_RESPONSES),
      responsesBucketName: 'lessons-response',
    },
    geminiConfigured: Boolean((c.env.GEMINI_API_KEY || '').trim()),
    primaryModel: c.env.GEMINI_MODEL,
    aiGateway: {
      id: c.env.AI_GATEWAY_ID || null,
      accountId: c.env.CLOUDFLARE_ACCOUNT_ID || null,
      geminiBaseViaGateway: gatewayReady(c.env),
      complexModel: c.env.GEMINI_COMPLEX_MODEL || c.env.GEMINI_MODEL,
      narrationModel: c.env.GEMINI_TTS_MODEL || 'gemini-2.5-flash-preview-tts',
      authTokenConfigured: Boolean((c.env.AI_GATEWAY_TOKEN || '').trim()),
      cacheTtl: c.env.AI_GATEWAY_CACHE_TTL || null,
      skipCache: true,
      thinkingLevel: c.env.GEMINI_THINKING_LEVEL || 'MINIMAL',
    },
    timestamp: new Date().toISOString(),
  });
});

/* ---------------- Gemini Flash TTS (Kore, Iraqi Arabic) ---------------- */
function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Wrap raw 16-bit PCM from Gemini TTS into a playable WAV container. */
function pcmToWav(pcm: Uint8Array, sampleRate = 24000, channels = 1, bitsPerSample = 16): Uint8Array {
  const blockAlign = channels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const header = new ArrayBuffer(44);
  const v = new DataView(header);
  const write = (off: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i));
  };
  write(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length, true);
  write(8, 'WAVE');
  write(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, byteRate, true);
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, bitsPerSample, true);
  write(36, 'data');
  v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(header), 0);
  out.set(pcm, 44);
  return out;
}

/** Local edge-tts fallback (EDGE_TTS_URL) with native Iraqi Arabic voices. */
async function edgeTtsFallback(
  env: Env,
  text: string,
  gender: string,
): Promise<Response | null> {
  const base = (env.EDGE_TTS_URL || '').trim();
  if (!base) return null;
  const voice = gender === 'male' ? 'ar-IQ-BasselNeural' : 'ar-IQ-RanaNeural';
  try {
    const res = await fetch(base, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, voice, rate: '+0%', pitch: '+0Hz' }),
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) return null;
    const audio = await res.arrayBuffer();
    if (!audio.byteLength) return null;
    console.log(JSON.stringify({ event: 'edge_tts_ok', voice, bytes: audio.byteLength }));
    return new Response(audio, {
      headers: {
        'content-type': res.headers.get('content-type') || 'audio/mpeg',
        'cache-control': 'private, max-age=86400',
        'x-tts-provider': 'edge',
        'x-tts-voice': voice,
      },
    });
  } catch {
    return null;
  }
}

app.use('/api/tts', async (c,next) => {
  const start=Date.now();
  await next();
  console.log(JSON.stringify({event:'tts_timing',ms:Date.now()-start,status:c.res.status,
    provider:c.res.headers.get('x-tts-cache')==='hit' ? 'cache' : c.res.headers.get('x-tts-provider') || (c.res.ok ? 'gemini' : 'unavailable')}));
});
app.post('/api/tts', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const text = String(body.text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1200);
  if (!text) return c.json({ ok: false, error: 'text is required.' }, 400);

  const ttsAccount = await currentAccount(c);
  const gender = String(body.gender || '').toLowerCase() === 'male' ? 'male' : 'female';
  const voice = c.env.GEMINI_TTS_VOICE || (gender === 'male' ? 'Puck' : 'Kore');
  const requestedLanguage = String(body.lang || '').toLowerCase().split('-')[0];
  const language = requestedLanguage === 'en' ? 'en-US' : requestedLanguage === 'de' ? 'de-DE'
    : requestedLanguage === 'ar' ? 'ar-IQ' : c.env.GEMINI_TTS_LANGUAGE || 'ar-IQ';
  // Authenticated, per-account replays need no additional provider quota.
  const cacheKey = `tts:v3:${await sha256Hex(`${ttsAccount?.id || ""}|${voice}|${language}|${text}`)}`;
  if (c.env.AI_CACHE) {
    try {
      const hit = await c.env.AI_CACHE.get(cacheKey, 'arrayBuffer');
      if (hit && hit.byteLength>44) {
        return new Response(hit, {
          headers: {
            'content-type': 'audio/wav',
            'cache-control': 'private, max-age=86400',
            'x-tts-cache': 'hit',
            'x-tts-voice': voice,
          },
        });
      }
    } catch {
      /* fall through to generation */
    }
  }

  if (ttsAccount) {
    const quota = await reserveAiQuota(c.env.DB, ttsAccount.id, { ip: clientIp(c), narration:true });
    if (!quota.allowed) {
      return c.json(
        {
          ok: false,
          quota: true,
          error: 'Narration limit reached. Please try again later.',
          retryAfterSeconds: quota.retryAfterSeconds,
        },
        429, {'Retry-After':String(quota.retryAfterSeconds)},
      );
    }
  }

  try {
    const result = await callGeminiTts(c.env, {
      text,
      voice,
      languageCode: language,
      gender,
    });
    const rateMatch = /rate=(\d+)/i.exec(result.mimeType);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    const wav = pcmToWav(base64ToBytes(result.data), sampleRate);

    if (c.env.AI_CACHE) {
      c.executionCtx.waitUntil(
        c.env.AI_CACHE.put(cacheKey, wav, { expirationTtl: 60 * 60 * 24 * 30 }).catch(() => {}),
      );
    }
    const audioScope = ttsAccount ? `${(await sha256Hex(ttsAccount.id)).slice(0, 16)}/` : '';
    if (c.env.AI_RESPONSES) {
      c.executionCtx.waitUntil(
        c.env.AI_RESPONSES.put(
          `ai-audio/${audioScope}${new Date().toISOString().slice(0, 10)}/${cacheKey.slice(7)}.wav`,
          wav,
          { httpMetadata: { contentType: 'audio/wav' }, customMetadata: { voice, language } },
        ).catch(() => {}),
      );
    }

    return new Response(wav, {
      headers: {
        'content-type': 'audio/wav',
        'cache-control': 'private, max-age=86400',
        'x-tts-model': result.model,
        'x-tts-voice': voice,
        'x-tts-language': language,
      },
    });
  } catch (err) {
    console.error('Gemini TTS failed:', err instanceof Error ? err.message : err);
        /* Optional local edge-tts server (EDGE_TTS_URL), when configured. */
    const edge = language.startsWith('ar') ? await edgeTtsFallback(c.env, text, gender) : null;
    if (edge) return edge;
    return c.json(
      { ok: false, error: 'Narration temporarily unavailable.' },
      502,
    );
  }
});

/* ---------------- AI explanatory image (async, cached) ---------------- */
app.post('/api/illustration', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const prompt = String(body.prompt || '').trim().slice(0, 900);
  if (!prompt) return c.json({ ok: false, error: 'prompt is required.' }, 400);
  const illAccount = await currentAccount(c);
  if (illAccount) {
    const quota = await reserveAiQuota(c.env.DB, illAccount.id, { ip: clientIp(c) });
    if (!quota.allowed) {
      return c.json(
        {
          ok: false,
          quota: true,
          error: 'AI usage limit reached for this account. Please try again later.',
          retryAfterSeconds: quota.retryAfterSeconds,
        },
        429,
      );
    }
  }
  const url = await getOrGenerateIllustration(c.env, prompt, illAccount?.id || null);
  return c.json({ ok: Boolean(url), url: url || null });
});

/* ---------------- Account session & onboarding ---------------- */
app.get('/api/me', async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  return c.json({ ok: true, account: publicProfile(account) });
});

app.post('/api/auth/logout', async (c) => {
  const cookie = await destroySession(c.env, c.req.header('cookie'));
  return c.json({ ok: true }, 200, { 'set-cookie': cookie });
});

app.post('/api/onboarding/curriculum', async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ ok: false, error: 'Invalid JSON body.' }, 400);

  const tree = await getCurriculumTree(c.env);
  const result = await lockCurriculumSelection(
    c.env,
    account.id,
    tree,
    {
      level: body.level === 'university' ? 'university' : 'school',
      stage: typeof body.stage === 'string' ? body.stage : undefined,
      className: typeof body.className === 'string' ? body.className : undefined,
    },
    { requireVerified: (c.env.REQUIRE_EMAIL_VERIFICATION || '').trim() === '1' },
  );

  if (result.status === 'locked') {
    return c.json({ ok: true, account: publicProfile(result.account) });
  }
  if (result.status === 'already-locked') {
    return c.json(
      {
        ok: false,
        locked: true,
        error: 'Your curriculum is already confirmed and cannot be changed.',
        account: publicProfile(result.account),
      },
      409,
    );
  }
  if (result.status === 'invalid') {
    const notVerified = result.reason === 'email-not-verified';
    return c.json(
      {
        ok: false,
        reason: result.reason,
        error: notVerified ? 'Email verification required.' : 'Invalid curriculum selection.',
      },
      notVerified ? 403 : 400,
    );
  }
  return c.json({ ok: false, error: 'Account not found.' }, 404);
});

/* ---------------- Student Signup, Sign-in & Profile ---------------- */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MIN_PASSWORD_LENGTH = 8;

/** Shared tail of sign-up and sign-in: link the profile, open a 3h session. */
async function completeAccountSignIn(
  c: Context<{ Bindings: Env }>,
  account: AccountRecord,
  student: unknown,
  extra: Record<string, unknown> = {},
): Promise<Response> {
  await c.env.DB.prepare('UPDATE accounts SET last_login_at = ? WHERE id = ?')
    .bind(new Date().toISOString(), account.id)
    .run();

  const studentId =
    student && typeof student === 'object' && 'id' in student
      ? String((student as { id: unknown }).id)
      : '';
  if (studentId) {
    await c.env.DB.prepare('UPDATE students SET account_id = ? WHERE id = ?')
      .bind(account.id, studentId)
      .run();
  }

  let cookie: string;
  try {
    cookie = await issueSessionCookie(c.env, account.id, {
      userAgent: c.req.header('user-agent'),
      ip: c.req.header('x-real-ip') || c.req.header('cf-connecting-ip'),
    });
  } catch (err) {
    console.error('Failed to create session:', err);
    return c.json({ ok: false, error: 'Failed to create the login session.' }, 500);
  }

  return c.json({ ok: true, ...extra, student, account: publicProfile(account) }, 200, {
    'set-cookie': cookie,
  });
}

app.post('/api/signup', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ ok: false, error: 'Invalid JSON body.' }, 400);

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!EMAIL_RE.test(email)) {
    return c.json({ ok: false, error: 'Valid email is required.' }, 400);
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    return c.json(
      { ok: false, error: `Password must be ${MIN_PASSWORD_LENGTH}-200 characters.` },
      400,
    );
  }

  await ensureSchema(c.env.DB);
  const signupKey = `signup:ip:${clientIp(c)}`;
  const signupState = await throttleState(c.env.DB, signupKey);
  if (signupState.locked) return tooManyAttempts(c, signupState);
  await registerAttempt(c.env.DB, signupKey, SIGNUP_IP_POLICY);

  const normalizedEmail = email.toLowerCase();
  const existing = await getAccountByEmail(c.env, normalizedEmail);
  if (existing) {
    /* Never take over an existing account: the password must be entered
       through /api/auth/login instead. */
    return c.json(
      { ok: false, exists: true, error: 'An account with this email already exists. Sign in instead.' },
      409,
    );
  }

  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    'INSERT INTO accounts (id, email, email_verified, password_hash) VALUES (?, ?, 0, ?)',
  )
    .bind(id, normalizedEmail, await hashPassword(password))
    .run();
  const account = await getAccountById(c.env, id);
  if (!account) {
    return c.json({ ok: false, error: 'Failed to create the account.' }, 500);
  }

  /* Hashed, expiring proof-of-email token. Delivery is not wired yet, so it
     is only echoed back when EMAIL_VERIFICATION_DEBUG=1 (local testing). */
  const verifyToken = Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  await createEmailVerification(
    c.env.DB,
    id,
    await sha256Hex(verifyToken),
    new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
  );

  const student = await upsertStudent(c.env.DB, {
    email,
    level: typeof body.level === 'string' ? body.level : '',
    grade: typeof body.grade === 'string' ? body.grade : '',
    className: typeof body.className === 'string' ? body.className : '',
    preferredLang: typeof body.lang === 'string' ? body.lang : typeof body.preferredLang === 'string' ? body.preferredLang : 'ar',
  });

  c.executionCtx.waitUntil(
    emitFrontendWebhook(c.env, 'student.signed_up', {
      studentId: student.id,
      level: student.level,
      grade: student.grade,
    }),
  );

  return completeAccountSignIn(c, account, student, {
    returning: false,
    ...((c.env.EMAIL_VERIFICATION_DEBUG || '').trim() === '1'
      ? { emailVerificationToken: verifyToken }
      : {}),
  });
});

/* Sign in to an existing account. Unknown email and wrong password get the
   same generic answer, and the dummy hash keeps both timings similar. */

app.post('/api/auth/login', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ ok: false, error: 'Invalid JSON body.' }, 400);

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!EMAIL_RE.test(email) || !password) {
    return c.json({ ok: false, error: 'Email and password are required.' }, 400);
  }
  if (password.length < MIN_PASSWORD_LENGTH || password.length > 200) {
    return c.json({ ok: false, error: 'Invalid email or password.' }, 401);
  }

  await ensureSchema(c.env.DB);
  const ip = clientIp(c);
  const accountKey = `login:acct:${await sha256Hex(email)}`;
  const ipKey = `login:ip:${ip}`;
  const [accountState, ipState] = await Promise.all([
    throttleState(c.env.DB, accountKey),
    throttleState(c.env.DB, ipKey),
  ]);
  if (accountState.locked) return tooManyAttempts(c, accountState);
  if (ipState.locked) return tooManyAttempts(c, ipState);

  const account = await getAccountByEmail(c.env, email);
  const valid = await verifyPassword(password, account?.password_hash || DUMMY_PASSWORD_HASH);
  if (!account || !valid) {
    await Promise.all([
      registerAttempt(c.env.DB, accountKey, LOGIN_ACCOUNT_POLICY),
      registerAttempt(c.env.DB, ipKey, LOGIN_IP_POLICY),
    ]);
    return c.json({ ok: false, error: 'Invalid email or password.' }, 401);
  }
  await clearFailures(c.env.DB, accountKey);

  /* Migrate legacy pbkdf2-sha256 digests to salted SHA-256 on successful login. */
  if (needsPasswordRehash(account.password_hash)) {
    await updateAccountPasswordHash(c.env.DB, account.id, await hashPassword(password));
  }

  const student = await getStudentByEmail(c.env.DB, account.email);
  return completeAccountSignIn(c, account, student, { returning: true });
});

/* Proof of email ownership. The raw token is never stored, only its SHA-256. */
app.post('/api/auth/verify-email', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  const token = body && typeof body.token === 'string' ? body.token.trim() : '';
  if (!token) return c.json({ ok: false, error: 'token is required.' }, 400);
  await ensureSchema(c.env.DB);
  const verified = await consumeEmailVerification(c.env.DB, await sha256Hex(token));
  return verified
    ? c.json({ ok: true, verified: true })
    : c.json({ ok: false, error: 'Invalid or expired verification token.' }, 400);
});

/* Re-issue a verification token for the signed-in account. */
app.post('/api/auth/resend-verification', async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  if (account.email_verified) return c.json({ ok: true, alreadyVerified: true });
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  await createEmailVerification(
    c.env.DB,
    account.id,
    await sha256Hex(token),
    new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
  );
  return c.json({
    ok: true,
    sent: false,
    ...((c.env.EMAIL_VERIFICATION_DEBUG || '').trim() === '1' ? { token } : {}),
  });
});

app.get('/api/student', async (c) => {
  /* The student profile is always the signed-in account's own row. */
  const account = await currentAccount(c);
  if (!account) {
    return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  }
  const student = await getStudentByEmail(c.env.DB, account.email);
  if (!student) {
    return c.json({ ok: false, error: 'Student not found.' }, 404);
  }
  const [sessions, progress] = await Promise.all([
    listSessions(c.env.DB, student.id, 15),
    getStudentProgressSummary(c.env.DB, student.id, 15),
  ]);
  return c.json({ ok: true, student, sessions, progress });
});

/* Token usage for the signed-in pupil's own sessions only. */
app.get('/api/student/usage', async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  const student = await getStudentByEmail(c.env.DB, account.email);
  if (!student) return c.json({ ok: true, usage: [] });
  const days = Math.min(365, Math.max(1, Number(c.req.query('days') || 30) || 30));
  const usage = await getStudentUsageSummary(c.env.DB, student.id, days);
  return c.json({ ok: true, days, usage });
});

/* The pupil owns their data: delete the account and everything linked to it. */
app.delete('/api/account', async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  /* Destructive and irreversible: require the password again. */
  const confirm = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  if (account.password_hash) {
    const password = typeof confirm.password === 'string' ? confirm.password : '';
    if (!password || !(await verifyPassword(password, account.password_hash))) {
      return c.json(
        { ok: false, error: 'Password confirmation is required to delete the account.' },
        403,
      );
    }
  }
  const student = await getStudentByEmail(c.env.DB, account.email);
  if (student) {
    await c.env.DB.prepare(
      'DELETE FROM messages WHERE session_id IN (SELECT id FROM sessions WHERE student_id = ?)',
    )
      .bind(student.id)
      .run();
    await c.env.DB.prepare(
      'DELETE FROM ai_usage_logs WHERE session_id IN (SELECT id FROM sessions WHERE student_id = ?)',
    )
      .bind(student.id)
      .run();
    await c.env.DB.prepare('DELETE FROM sessions WHERE student_id = ?').bind(student.id).run();
    await c.env.DB.prepare('DELETE FROM lesson_progress WHERE student_id = ?').bind(student.id).run();
    await c.env.DB.prepare('DELETE FROM issued_exercises WHERE student_id = ?').bind(student.id).run();
    await c.env.DB.prepare('DELETE FROM practice_attempts WHERE student_id = ?').bind(student.id).run();
    await c.env.DB.prepare('DELETE FROM students WHERE id = ?').bind(student.id).run();
  }
  await c.env.DB.prepare('DELETE FROM email_verifications WHERE account_id = ?').bind(account.id).run();
  await c.env.DB.prepare('DELETE FROM auth_sessions WHERE account_id = ?').bind(account.id).run();
  await c.env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(account.id).run();
  const r2Deleted = await purgeAccountArchive(c.env, account.id).catch(() => 0);
  return c.json({ ok: true, deleted: true, r2ObjectsDeleted: r2Deleted }, 200, {
    'set-cookie': clearSessionCookie(),
  });
});

/* ---------------- R2 Curriculum & Textbook Assets ---------------- */
app.get('/api/curriculum', async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);

  const fullTree = await getCurriculumTree(c.env);
  const access = accessForAccount(fullTree, account);
  if (!access.allowed) return curriculumAccessError(c, access.reason);

  /* The response is built from the locked selection only; the broad
     catalogue never leaves the server. */
  const tree = filterCurriculumTree(fullTree, access);
  const stageFilter = normalizeText(c.req.query('stage') || '');
  const classFilter = normalizeText(c.req.query('className') || '');
  const searchFilter = normalizeText(c.req.query('q') || '');

  let stages = tree.stages;
  if (stageFilter) {
    stages = stages.filter((s) => normalizeText(s.stage) === stageFilter);
  }
  if (classFilter || searchFilter) {
    stages = stages
      .map((s) => ({
        ...s,
        classes: s.classes
          .filter((cl) => !classFilter || normalizeText(cl.className) === classFilter)
          .map((cl) => ({
            ...cl,
            subjects: cl.subjects.filter(
              (sub) => !searchFilter || normalizeText(sub.subject).includes(searchFilter),
            ),
          }))
          .filter((cl) => cl.subjects.length > 0),
      }))
      .filter((s) => s.classes.length > 0);
  }

  return c.json({
    ok: true,
    locked: { stage: access.stage, className: access.className },
    totalSubjects: stages.reduce(
      (sum, s) => sum + s.classes.reduce((n, cl) => n + cl.subjects.length, 0),
      0,
    ),
    updatedAt: tree.updatedAt,
    stages,
  });
});

app.get('/api/curriculum/subject', async (c) => {
  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);

  const fullTree = await getCurriculumTree(c.env);
  const access = accessForAccount(fullTree, account);
  if (!access.allowed) return curriculumAccessError(c, access.reason);

  const pathParam = (c.req.query('path') || '').trim();
  const subject = (c.req.query('subject') || '').trim();

  /* Direct links are checked against the lock before any R2 read. */
  if (pathParam && !canReadSubjectPath(pathParam, access)) {
    return c.json(
      { ok: false, forbidden: true, error: 'This subject is outside your locked curriculum.' },
      403,
    );
  }

  /* Client stage/class parameters are ignored: resolution is always
     scoped to the account's locked stage and class. */
  const entry = await resolveSubjectEntry(c.env, {
    subjectPath: pathParam || undefined,
    stage: access.stage,
    className: access.className,
    subject: subject || undefined,
  });

  if (!entry) {
    return c.json({ ok: false, error: 'Curriculum subject not found in R2.' }, 404);
  }

  const bundle = await loadSubjectBundle(c.env, entry);
  const book = bundle.pack.sourceDependencies?.books?.[0];
  const audit = auditSubjectBundle(bundle);
  const bookKey = (book?.markdownFile || '').replace(/\.md$/i, '') || bundle.entry.subject || bundle.entry.subjectPath;
  c.executionCtx.waitUntil(
    upsertCurriculumBook(c.env.DB, {
      subjectPath: bundle.entry.subjectPath,
      bookKey,
      fileName: book?.markdownFile || '',
      edition: audit.edition,
      schoolYear: audit.schoolYear,
      pages: audit.bookPages,
      contentHash: await sha256Hex(`${bundle.markdownText}\n${bundle.csvText}`),
    }).catch(() => {}),
  );
  const catalog = (bundle.pack.lessonCatalog || []).map((item) => {
    const fullImgKey = imageR2KeyForLesson(bundle.entry, item.imagePath);
    return {
      index: item.index,
      pdfUrl:item.pdfKey ? buildPdfApiUrl(item.pdfKey) : undefined,
      part:item.part,
      lessonPageName: item.lessonPageName.normalize('NFKC'),
      sourcePdfPage: item.sourcePdfPage,
      sourcePages: item.sourcePages,
      imagePage: item.imagePage,
      imagePath: item.imagePath,
      imageUrl: fullImgKey ? buildImageApiUrl(fullImgKey) : undefined,
      imageCaption: item.imageCaption,
      bookDisplayName: item.bookDisplayName,
    };
  });

  return c.json({
    ok: true,
    subjectPath: bundle.entry.subjectPath,
    category: inferSubjectCategory(bundle.pack.label?.subject || ''),
    label: bundle.pack.label,
    book: {
      authority: book?.authority || 'جمهورية العراق — وزارة التربية',
      pdfSource: book?.pdfSource,
      pdfPageCount: book?.pdfPageCount,
      markdownFile: book?.markdownFile,
      pdfKey: bundle.pdfKey,
      pdfUrl: bundle.pdfKey ? buildPdfApiUrl(bundle.pdfKey) : undefined,
    },
    contentPolicySummary: bundle.pack.contentPolicy?.summary,
    lessons: catalog,
    quality: audit,
  });
});

app.get('/api/r2/image', async (c) => {
  const key = (c.req.query('key') || '').trim();
  if (
    !key ||
    key.includes('..') ||
    !key.includes('/imgs/') ||
    !/\.(jpe?g|png|webp)$/i.test(key)
  ) {
    return c.json({ ok: false, error: 'Invalid image key.' }, 400);
  }

  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  const fullTree = await getCurriculumTree(c.env);
  const access = accessForAccount(fullTree, account);
  if (!access.allowed) return curriculumAccessError(c, access.reason);
  if (!r2KeyBelongsToLock(key, access.stage, access.className)) {
    return c.json({ ok: false, forbidden: true, error: 'This image is outside your locked curriculum.' }, 403);
  }

  const obj = await c.env.LESSONS_BUCKET.get(key);
  if (!obj) {
    return c.json({ ok: false, error: 'Lesson image not found.' }, 404);
  }

  const ext = key.split('.').pop()?.toLowerCase();
  const contentType =
    ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';

  return new Response(obj.body, {
    headers: {
      'content-type': obj.httpMetadata?.contentType || contentType,
      'cache-control': 'public, max-age=86400',
    },
  });
});

app.get('/api/r2/pdf', async (c) => {
  const key = (c.req.query('key') || '').trim();
  if (
    !key ||
    key.includes('..') ||
    key.split('/').length < 3 ||
    !/\.pdf$/i.test(key)
  ) {
    return c.json({ ok: false, error: 'Invalid PDF key.' }, 400);
  }

  const account = await currentAccount(c);
  if (!account) return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  const fullTree = await getCurriculumTree(c.env);
  const access = accessForAccount(fullTree, account);
  if (!access.allowed) return curriculumAccessError(c, access.reason);
  if (!(await isPdfKeyAllowed(c.env, access.stage, access.className, key))) {
    return c.json({ ok: false, forbidden: true, error: 'This book is outside your locked curriculum.' }, 403);
  }

  const rangeHeader = c.req.header('range');
  const obj = await c.env.LESSONS_BUCKET.get(
    key,
    rangeHeader ? { range: c.req.raw.headers } : undefined,
  );
  if (!obj) {
    return c.json({ ok: false, error: 'PDF book not found.' }, 404);
  }

  const fileName = key.split('/').pop() || 'book.pdf';
  const headers = new Headers();
  headers.set('content-type', 'application/pdf');
  headers.set('accept-ranges', 'bytes');
  headers.set('cache-control', 'public, max-age=86400');
  headers.set('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);

  if ('range' in obj && obj.range) {
    const r = obj.range as { offset?: number; length?: number };
    const start = r.offset ?? 0;
    const len = r.length ?? obj.size - start;
    headers.set('content-range', `bytes ${start}-${start + len - 1}/${obj.size}`);
    headers.set('content-length', String(len));
    return new Response(obj.body, { status: 206, headers });
  }

  headers.set('content-length', String(obj.size));
  return new Response(obj.body, { status: 200, headers });
});

/* ---------------- Sessions History ---------------- */
/** True when the chat session is not owned by the signed-in account. */
async function sessionOwnedByAnotherAccount(
  c: Context<{ Bindings: Env }>,
  session: { student_id?: string | null },
): Promise<boolean> {
  const account = await currentAccount(c);
  if (!account) return true;
  const student = await getStudentByEmail(c.env.DB, account.email);
  if (!student) return true;
  const ownerId = session.student_id || null;
  if (!ownerId) return true;
  return student.id !== ownerId;
}

app.get('/api/sessions', async (c) => {
  /* Auth middleware already required a session. Only this account's history. */
  const account = await currentAccount(c);
  if (!account) {
    return c.json({ ok: false, signIn: true, error: 'Authentication required.' }, 401);
  }
  const limitRaw = Number(c.req.query('limit') || 20);
  const limit = Number.isFinite(limitRaw) ? Math.min(50, Math.max(1, limitRaw)) : 20;
  const student = await getStudentByEmail(c.env.DB, account.email);
  if (!student) {
    return c.json({ ok: true, sessions: [] });
  }
  const sessions = await listSessions(c.env.DB, student.id, limit);
  return c.json({ ok: true, sessions });
});

app.get('/api/sessions/:id', async (c) => {
  const id = (c.req.param('id') || '').trim();
  if (!id || id.length > 80) {
    return c.json({ ok: false, error: 'Invalid session id.' }, 400);
  }
  const data = await getSessionWithMessages(c.env.DB, id);
  if (!data.session) {
    return c.json({ ok: false, error: 'Session not found.' }, 404);
  }
  if (await sessionOwnedByAnotherAccount(c, data.session)) {
    return c.json({ ok: false, error: 'Session not found.' }, 404);
  }
  return c.json({ ok: true, ...data });
});

app.delete('/api/sessions/:id', async (c) => {
  const id = (c.req.param('id') || '').trim();
  if (!id || id.length > 80) {
    return c.json({ ok: false, error: 'Invalid session id.' }, 400);
  }
  const data = await getSessionWithMessages(c.env.DB, id);
  if (!data.session) {
    return c.json({ ok: false }, 404);
  }
  if (await sessionOwnedByAnotherAccount(c, data.session)) {
    return c.json({ ok: false }, 404);
  }
  const deleted = await deleteSessionById(c.env.DB, id);
  return c.json({ ok: deleted });
});

/* ---------------- Shared Tutor Execution Pipeline ---------------- */
// Vectors can only rerank passages that already belong to the selected lesson.
// If every passage fits in the prompt there is no remote ranking work to do.
async function lessonEvidence(env:Env,bundle:Awaited<ReturnType<typeof loadSubjectBundle>>,
  lessonIndex:number,query:string,stage:string,className:string,
  timings?:Record<string,number>,sse?:SseSend) {
  const options={bundle,lessonIndex,query,topK:6};
  const local=buildRerankedEvidence(options);
  if (timings) timings.vectorize=0;
  const direct=local.filter(e=>e.kind==='lesson');
  if (!direct.length || (local.length<options.topK && direct.every(e=>e.text.length<=1100))) return local;
  if (sse) await sse('status',{phase:'vectorize_query'});
  const start=Date.now();
  try {
    const hits=await queryCurriculumVectors(env,{
      query,subjectPath:bundle.entry.subjectPath,stage,className,
      subject:bundle.entry.subject,lessonTitle:direct[0].lessonTitle,topK:8
    });
    const vectorChunks=hits.filter(v=>v.score>=VECTORIZE_MIN_SCORE);
    return vectorChunks.length ? buildRerankedEvidence({...options,vectorChunks}) : local;
  } catch {
    return local;
  } finally {
    if (timings) timings.vectorize=Date.now()-start;
  }
}

async function executeTutorTurn(
  c: Context<{ Bindings: Env }>,
  endpoint: string,
  body: Record<string, unknown>,
  isLessonStart: boolean,
  sse?: SseSend,
): Promise<{ status: number; payload: Record<string, unknown> }> {
  /* Include cold schema setup in request timing. */
  const startedAt = Date.now();
  await ensureSchema(c.env.DB);
  let stageMark = startedAt;
  const stages: Record<string, number> = {};
  const mark = (name: string) => {
    const now = Date.now();
    stages[name] = now - stageMark;
    stageMark = now;
  };
  mark('schema');
  const lang = typeof body.lang === 'string' && body.lang.trim() ? body.lang.trim() : 'ar';
  const mode = normalizeTutorMode(body.mode);
  /* A signed-in account always wins over any email sent by the browser:
     one account can never act as another. */
  const account = await currentAccount(c);
  const email = account
    ? account.email
    : typeof body.email === 'string'
      ? body.email.trim()
      : '';
  const level = typeof body.level === 'string' ? body.level.trim() : '';
  const grade = typeof body.grade === 'string' ? body.grade.trim() : '';
  const className = typeof body.className === 'string' ? body.className.trim() : '';
  const subject = typeof body.subject === 'string' ? body.subject.trim() : '';
  let subjectPath = typeof body.subjectPath === 'string' ? body.subjectPath.trim() : '';
  let topic = typeof body.topic === 'string' ? body.topic.trim() : '';
  let lessonIndex =
    typeof body.lessonIndex === 'number' && Number.isFinite(body.lessonIndex)
      ? body.lessonIndex
      : typeof body.lessonIndex === 'string' && Number.isFinite(Number(body.lessonIndex))
        ? Number(body.lessonIndex)
        : undefined;
  const imageDataUrl =
    typeof body.imageDataUrl === 'string' && body.imageDataUrl.startsWith('data:image/')
      ? body.imageDataUrl
      : undefined;
  const fileName = typeof body.fileName === 'string' ? body.fileName.trim() : undefined;
  const fileText = typeof body.fileText === 'string' ? body.fileText : undefined;

  /* Server-side payload caps (the browser is not the only client). */
  const LIMITS = {
    message: 8000,
    topic: 300,
    fileName: 200,
    fileText: 200_000,
    imageDataUrl: 6_000_000,
    subjectPath: 300,
  };
  if (
    (topic && topic.length > LIMITS.topic) ||
    (fileName && fileName.length > LIMITS.fileName) ||
    (fileText && fileText.length > LIMITS.fileText) ||
    (imageDataUrl && imageDataUrl.length > LIMITS.imageDataUrl) ||
    (subjectPath && subjectPath.length > LIMITS.subjectPath)
  ) {
    const payload = { ok: false, error: 'Request payload exceeds the allowed size.' };
    if (sse) await sse('error', payload);
    return { status: 413, payload };
  }

  const rawMessage =
    typeof body.message === 'string' && body.message.trim()
      ? body.message.trim()
      : topic
        ? lang === 'ar'
          ? `اشرح لي درس: ${topic}`
          : `Explain the lesson: ${topic}`
        : imageDataUrl
          ? lang === 'ar'
            ? 'حل واشرح هذه المسألة من الصورة خطوة بخطوة'
            : 'Solve and explain the problem in this image step by step'
          : '';

  if (!rawMessage) {
    const payload = { ok: false, error: 'message or topic is required.' };
    if (sse) await sse('error', payload);
    return { status: 400, payload };
  }
  if (rawMessage.length > LIMITS.message) {
    const payload = { ok: false, error: 'Message is too long.' };
    if (sse) await sse('error', payload);
    return { status: 413, payload };
  }

  if (sse) await sse('status', { phase: 'preparing' });

  let student = email ? await getStudentByEmail(c.env.DB, email) : null;
  if (email && !student) {
    student = await upsertStudent(c.env.DB, {
      email,
      level: account?.level || level,
      grade,
      className: account?.locked_class || className,
      preferredLang: lang,
    });
  }

  /* D1 locked curriculum wins over client-supplied grade/class so R2
     resolution always targets the locked grade folder in bucket lessons. */
  const effectiveLevel = account?.level || level || student?.level || '';
  const effectiveGrade = grade || student?.grade || '';
  const effectiveStage = account?.locked_stage || '';
  const effectiveClass =
    account?.locked_class || className || student?.class_name || '';

  /* Curriculum answers require a locked school selection: never search the
     whole catalogue for an un-onboarded or university account. */
  if (!account || !account.locked_at || !account.locked_stage || !account.locked_class) {
    const university = account?.level === 'university';
    const payload = {
      ok: false,
      ...(university ? { university: true } : { onboarding: true }),
      error: university
        ? 'Curricula is not available for university accounts.'
        : 'Choose your grade and book before starting the chat.',
    };
    if (sse) await sse('error', payload);
    return { status: university ? 403 : 409, payload };
  }

  const task = understand(rawMessage, mode, Boolean(imageDataUrl || fileText));
  const outputBudget = mode === 'quick' ? (task.difficult ? 3000 : 1800) : (task.difficult ? 6000 : 4000);

  if (subjectPath && account?.locked_stage && account?.locked_class) {
    const access = {
      allowed: true as const,
      stage: account.locked_stage,
      className: account.locked_class,
    };
    if (!canReadSubjectPath(subjectPath, access)) {
      const payload = { ok:false, needLesson:true, error:'Choose a lesson in your class.' };
      if (sse) await sse('error',payload);
      return { status:403,payload };
    }
  }

  let sessionIdHint =
    typeof body.sessionId === 'string' && body.sessionId.trim() ? body.sessionId.trim() : undefined;

  /* A session id is not a capability: only its owner may continue it. A
     foreign or stale id is dropped, so the turn starts a fresh session
     instead of reading/writing someone else's history. */
  const hintedSession = sessionIdHint
    ? await getSessionHeader(c.env.DB, sessionIdHint)
    : null;
  const existingSession =
    hintedSession && student?.id && hintedSession.student_id === student.id
      ? hintedSession
      : null;
  if (!existingSession || (subjectPath && subjectPath!==existingSession.subject_path)
      || (lessonIndex && lessonIndex!==Number(existingSession.lesson_index))) sessionIdHint = undefined;
  if (existingSession && sessionIdHint) {
    subjectPath = subjectPath || existingSession.subject_path || '';
    if (!(typeof lessonIndex === 'number' && lessonIndex > 0) && existingSession.lesson_index) {
      lessonIndex = Number(existingSession.lesson_index);
    }
    topic = topic || existingSession.lesson_topic || '';
  }

  const schoolPupil = Boolean(account && account.level !== 'university' && account.locked_class);
  if (schoolPupil && (!subjectPath || !(typeof lessonIndex === 'number' && lessonIndex > 0))) {
    const payload = {
      ok: false,
      needLesson: true,
      error:
        lang === 'ar'
          ? 'اختر كتاب صفك ثم الدرس قبل بدء المحادثة.'
          : lang === 'de'
            ? 'Wähle zuerst ein Buch deiner Klasse und dann die Lektion.'
            : 'Choose a book from your class, then the lesson, before starting the chat.',
    };
    if (sse) await sse('error', payload);
    return { status: 400, payload };
  }

  // Resolve subject path for Vectorize filter + light prompt pack (not full .md when vectors hit)
  const entry = await resolveSubjectEntry(c.env, {
    subjectPath: subjectPath || undefined,
    stage: effectiveStage || undefined,
    level: effectiveLevel || undefined,
    grade: effectiveGrade || undefined,
    className: effectiveClass || undefined,
    subject: subject || undefined,
    queryText: `${topic} ${rawMessage}`,
  });
  mark('resolve_subject');
  if (!entry || entry.subjectPath!==subjectPath || !canReadSubjectPath(entry.subjectPath, {
    allowed:true,stage:account.locked_stage,className:account.locked_class
  })) {
    const payload = { ok:false,needLesson:true,error:'Choose a book in your class.' };
    if (sse) await sse('error',payload);
    return {status:404,payload};
  }

  let bundle = entry
    ? await loadSubjectBundle(c.env, entry, {
        sessionId: sessionIdHint,
        grade: effectiveGrade,
        subject: subject || undefined,
        resolvePdf: true,
        loadMarkdown: true,
      })
    : null;
  mark('load_bundle');
  const catalog = bundle?.pack.lessonCatalog || [];
  const chosen = catalog.find(item=>item.index===lessonIndex);
  if (!bundle || !student || !chosen) {
    const payload = { ok:false,needLesson:true,error: lang==='ar'?'اختر درساً من فهرس كتابك.':'Choose a lesson from your textbook.' };
    if (sse) await sse('error',payload);
    return {status:400,payload};
  }
  bundle=forLesson(bundle,chosen);
  topic = chosen.lessonPageName.normalize('NFKC');
  const estimatedBudget = outputBudget + 6500;
  const [quota, plan, earlyHistory, progressRows] = await Promise.all([
    reserveAiQuota(c.env.DB, account.id, {ip:clientIp(c), estimatedTokens:estimatedBudget}),
    learningPlan(c.env.DB,student.id,entry.subjectPath,chosen.index,catalog.map(l=>l.index)),
    existingSession && sessionIdHint ? getRecentMessages(c.env.DB,existingSession.id,30) : [],
    getStudentProgressSummary(c.env.DB,student.id,8)
  ]);
  mark('prepare');
  if (!quota.allowed) {
    const payload = {
      ok: false,
      quota: true,
      error: lang==='ar' ? 'وصلت إلى حدّ الاستخدام مؤقتاً. حاول بعد '+quota.retryAfterSeconds+' ثانية.' : 'AI usage limit reached. Please retry in '+quota.retryAfterSeconds+' seconds.',
      retryAfterSeconds: quota.retryAfterSeconds,
    };
    if (sse) await sse('error', payload);
    return { status: 429, payload };
  }

  /* Dialect + spelling tolerant query is used for retrieval only; the
     pupil's original wording is what gets shown to the model as their words. */
  const shortQuestion = rawMessage.normalize('NFKC').trim();
  const contextual = task.confused || task.intent === "continuation" || shortQuestion.length <= 100 && /^(?:ليش|لماذا|شلون|كيف|زين|يعني|كمل|اكمل|أكمل|ما فهمت|مفهمت|ما افتهمت|وضح|عيد|اشرحها|وهذا|وهذه|why|how|continue|explain again)(?:\s|[؟?!.،]|$)/iu.test(shortQuestion);
  const previousQuestion = contextual ? earlyHistory.filter(m => m.role === 'user').slice(-1)[0]?.content.slice(0, 350) || '' : '';
  const queryUnderstanding = expandStudentQuery([topic, rawMessage, previousQuestion].filter(Boolean).join(' '));
  const retrievalQuery = queryUnderstanding.expanded || `${topic} ${rawMessage}`.trim();
  const evidence = await lessonEvidence(c.env,bundle,chosen.index,retrievalQuery,
    effectiveStage,effectiveClass,stages,sse);
  mark('retrieval');
  // Session setup and textbook I/O are independent after the quota is granted.
  const [sources, session] = await Promise.all([
    lessonSources(c.env,bundle,chosen,evidence,task.visual,bytesToBase64,rawMessage),
    ensureSession(c.env.DB, {
      sessionId:sessionIdHint, studentId:student.id, level:effectiveLevel, grade:effectiveGrade,
      subject:bundle.pack.label?.subject || subject, subjectPath:entry.subjectPath,
      lessonIndex:chosen.index, lessonTopic:topic, mode, lang, title:topic || rawMessage.slice(0,60)
    })
  ]);
  mark('source_pages');
  const { documentDataUrl, extraImages, passages, page } = sources;

  console.log(
    JSON.stringify({
      event: 'tutor_sources',
      pdfAttached: Boolean(documentDataUrl),
      pdfKey: bundle?.pdfKey || null,
      mdChars: bundle?.markdownText.length || 0,
      csvChars: bundle?.csvText.length || 0,
      mdMatches: passages.length,
      lessonIndex: lessonIndex || null,
      evidence: evidence.length,
      pageImages: extraImages.length,
    }),
  );

  /* Bind pack to the durable session id for the next turns in this chat. */
  if (bundle && session.id && session.id !== sessionIdHint) {
    await loadSubjectBundle(c.env, bundle.entry, {
      sessionId: session.id,
      grade: effectiveGrade,
      subject: bundle.pack.label?.subject || subject,
      resolvePdf: false,
    });
  }

  const history = earlyHistory;
  const pupil: PupilSnapshot = {
    level: effectiveLevel,
    grade: effectiveGrade,
    stage: effectiveStage,
    className: effectiveClass,
    preferredLang: student?.preferred_lang || lang,
    recentLessons: progressRows
      .map((row) => String(row.lesson_page_name || row.topic || '').trim())
      .filter(Boolean),
  };

  await addMessage(c.env.DB, {
    sessionId: session.id,
    role: 'user',
    content: rawMessage,
    metadata: {
      topic: topic || null,
      hasImage: Boolean(imageDataUrl),
      fileName: fileName || null,
      subjectPath: bundle?.entry.subjectPath || null,
    },
  });

  if (sse) await sse('meta', { ok: true, sessionId: session.id });

  /* Programmatic grounding gate: with no evidence at all, refuse directly
     instead of asking the model (the prompt is not the only guarantee). */
  if (!sources.available) {
    await reconcileAiTokens(c.env.DB,account.id,estimatedBudget,0);
    const ar = lang === 'ar';
    const refusal: TutorResponsePayload = {
      title: topic || (ar ? 'لا يوجد مصدر كافٍ' : 'Not enough source material'),
      reply: ar
        ? 'لم أجد معلومات كافية حول هذا الموضوع في الكتاب العراقي المحدد، لذلك لا أستطيع تقديم إجابة مؤكدة من المنهج.'
        : 'I could not find enough information about this topic in the selected Iraqi textbook, so I cannot give a confirmed answer from the curriculum.',
      introSpeech: ar
        ? 'تحققت من كتابك، ولا يوجد نص كافٍ لهذا السؤال.'
        : 'I checked your book and there is not enough text for this question.',
      steps: ar
        ? ['اختر الدرس من فهرس الكتاب', 'أعد صياغة السؤال باسم الدرس']
        : ['Pick the lesson from the book index', 'Rephrase using the lesson name'],
      blocks: [
        {
          type: 'heading',
          column: 1,
          order: 1,
          text: ar ? 'لا يوجد مصدر كافٍ في المنهج' : 'No enough curriculum source',
          speech: ar ? 'لا يوجد مصدر كافٍ لهذا السؤال في كتابك.' : 'There is not enough source for this question.',
        },
      ],
    };
    await addMessage(c.env.DB, {
      sessionId: session.id,
      role: 'assistant',
      content: refusal.reply,
      steps: refusal.steps,
      metadata: { refused: true, title: refusal.title, source: null },
    });
    const payload = { ok: true, sessionId: session.id, model: 'none', refused: true, ...refusal };
    if (sse) await sse('done', payload);
    return { status: 200, payload };
  }

  const optimized = buildOptimizedTutorPrompt({
    lang,
    mode,
    userMessage: rawMessage,
    topic,
    level: effectiveLevel,
    grade: effectiveGrade,
    bundle,
    retrieved: null,
    vectorChunks: [],
    history,
    fileName,
    fileText,
    hasImage: Boolean(imageDataUrl),
    pupil,
    lessonIndex: typeof lessonIndex === 'number' && lessonIndex > 0 ? lessonIndex : undefined,
    lessonTopic: topic || undefined,
    hasPdfDocument: Boolean(documentDataUrl),
    evidence:sources.evidence,
    queryCanonical: queryUnderstanding.canonical,
  });

  mark('prompt_build');

  const modelPreference = routeModelsForQuestion(c.env, {
    question: rawMessage,
    hasImage: Boolean(imageDataUrl || extraImages.length),
    difficult: task.difficult,
    hasPdf: Boolean(documentDataUrl),
    mode,
  });

  const geminiStartedAt = Date.now();
  const heartbeat = sse
    ? setInterval(() => {
        void sse('status', {
          phase: 'generating',
          elapsedMs: Date.now() - geminiStartedAt,
        });
      }, 8000)
    : null;
  let completion;
  try {
    if (sse) await sse('status', { phase: 'generating' });
    // Validate meaning against the actual source even on short humanities questions.
    const review = true;
    completion = await callGeminiCached(
      c.env,
      {
        systemPrompt: optimized.systemPrompt + '\n' + sources.attachmentNote + '\n' + teachingPlan(plan,task) + (isLessonStart ? '\nBegin the selected lesson.' : ''),
        reasoning: task.intent==='proof' ? 'HIGH' : task.difficult ? 'MEDIUM' : task.confused ? 'LOW' : undefined,
        userTextPrompt: optimized.userTextPrompt,
        imageDataUrl,
        documentDataUrl,
        extraImages,
        maxTokens: outputBudget,
        groundedCurriculum: true,
        stream: true,
        modelPreference,
      },
      {
        waitUntil:job=>c.executionCtx.waitUntil(job),
        quality: { kind:'tutor', review, passages, page, imageKey:sources.matched.imagePath, sourceNote:topic+' '+sources.attachmentNote, finalRequired: task.intent==='calculation' || task.intent==='proof' },
        endpoint,
        sessionId: session.id,
        subjectPath: bundle?.entry.subjectPath || null,
        accountId: account.id,
      },
    );
    stages.model_ms=completion.latencyMs;
    stages.generation_ms=completion.cached ? 0 : completion.generationMs ?? 0;
    stages.review_ms=completion.cached ? 0 : completion.reviewMs ?? 0;
    stages.cached=completion.cached ? 1 : 0;
    stages.repaired = completion.repaired ? 1 : 0;
    stages.review = review ? 1 : 0;
  } catch (err) {
    await reconcileAiTokens(c.env.DB,account.id,estimatedBudget,err instanceof QualityError ? err.tokens : 0);
    const unsupported = err instanceof QualityError && err.reason==='insufficient evidence';
    const providerFailed = err instanceof QualityError && err.reason==='provider';
    await logAiUsage(c.env.DB, {
      sessionId: session.id,
      endpoint,
      subjectPath: entry.subjectPath,
      model: c.env.GEMINI_MODEL || 'unknown',
      latencyMs: Date.now() - geminiStartedAt,
      status: 'error',
      stages: { ...stages, gemini: Date.now() - geminiStartedAt, provider_error: providerFailed ? 1 : 0 },
    });
    const payload = {
      ok: false,
      sessionId: session.id,
      error: providerFailed
        ? (lang==='ar'?'تعذّر الاتصال بخدمة المدرّس مؤقتاً. أعد المحاولة بنفس السؤال.':'The tutor service is temporarily unavailable. Please retry the same question.')
        : unsupported
        ? (lang==='ar'?'لم أجد في الدرس المحدد دليلاً يكفي للإجابة. حدّد الفقرة أو السؤال.':'I need the exact question or paragraph from this lesson.')
        : (lang==='ar'?'تعذّر التحقق من إجابة كاملة. أعد المحاولة أو حدّد خطوة واحدة.':'A complete answer could not be verified. Please retry or ask about one step.'),
    };
    if (unsupported) {
      const refusal = { ok:true, refused:true, sessionId:session.id, title:topic, reply:payload.error, blocks:[], steps:[payload.error] };
      await addMessage(c.env.DB,{sessionId:session.id,role:'assistant',content:payload.error,metadata:{refused:true}});
      if (sse) await sse('done',refusal);
      return {status:200,payload:refusal};
    }
    if (sse) await sse('error', payload);
    return { status: 502, payload };
  } finally {
    if (heartbeat) clearInterval(heartbeat);
  }
  mark('gemini');

  const parsed: TutorResponsePayload = parseTutorModelOutput(
    completion.content,
    topic || bundle?.pack.label?.subject || rawMessage.slice(0, 48),
    lang,
  );

  const resolvedSubjectPath = entry.subjectPath;
  const matched = sources.matched;
  parsed.source = {
    subjectPath: entry.subjectPath, stage: effectiveStage, className: effectiveClass,
    subject: bundle.pack.label?.subject || '', bookDisplayName: matched.bookDisplayName,
    pdfKey: bundle.pdfKey || undefined,
    pdfUrl: bundle.pdfKey ? buildPdfApiUrl(bundle.pdfKey) : undefined,
    matchedLessons: [matched],
  };
  for (const block of parsed.blocks) {
    if (block.image_key !== matched.imagePath) delete block.image_key;
  }
  if (task.visual && matched.imagePath && parsed.blocks.length && !parsed.blocks.some(b=>b.image_key || b.type==='diagram')) {
    parsed.blocks[0].image_key = matched.imagePath;
  }
  if (task.visual || parsed.blocks.some(b=>b.image_key || b.type==='diagram')) delete parsed.illustration_prompt;
  // Emit only the final verified answer. Save the chat before the done event.
  stages.verified_ms=Date.now()-startedAt;
  if (sse) await sse('reply', {text:parsed.reply});

  /* The AI explanatory image is generated after the answer is sent:
     the client requests /api/illustration with illustration_prompt, so the
     reply is never blocked by image generation. */

  await Promise.all([
    reconcileAiTokens(c.env.DB,account.id,estimatedBudget,completion.promptTokens+completion.completionTokens),
    recordLessonProgress(c.env.DB, {
      studentId: student.id, sessionId: session.id, subjectPath: entry.subjectPath, topic,
      lessonPageName: matched.lessonPageName, imageKey: matched.imagePath, lang
    }),
    updateSessionTitle(c.env.DB, session.id, parsed.title),
    addMessage(c.env.DB, {
      sessionId: session.id,
      role: 'assistant',
      content: parsed.reply,
      steps: parsed.steps,
      metadata: {
        title: parsed.title,
        introSpeech: parsed.introSpeech,
        blocks: parsed.blocks,
        implicit_question: parsed.implicit_question,
        implicit_answer: parsed.implicit_answer,
        illustration_prompt: parsed.illustration_prompt,
        illustrationUrl: parsed.illustrationUrl,
        source: parsed.source,
        model: completion.model,
      },
    }),
  ]);
  stages.total=Date.now()-startedAt;
  c.executionCtx.waitUntil(logAiUsage(c.env.DB, {
      sessionId: session.id,
      endpoint,
      subjectPath: resolvedSubjectPath || null,
      model: completion.model,
      promptTokens: completion.promptTokens,
      completionTokens: completion.completionTokens,
      latencyMs: completion.latencyMs,
      status: 'ok',
      stages,
    }));

  c.executionCtx.waitUntil(
    emitFrontendWebhook(c.env, 'tutor.turn_completed', {
      sessionId: session.id,
      endpoint,
      subjectPath: bundle?.entry.subjectPath || null,
      model: completion.model,
      latencyMs: completion.latencyMs,
    }),
  );

  const payload = {
    ok: true,
    sessionId: session.id,
    model: completion.model,
    timing: stages,
    learning:plan,
    teaching:{intent:task.intent,level:task.level,confused:task.confused},
    usage: {
      promptTokens: completion.promptTokens,
      completionTokens: completion.completionTokens,
      latencyMs: completion.latencyMs,
    },
    ...parsed,
  };
  if (sse) await sse('timing', stages);
  if (sse) await sse('done', payload);
  return { status: 200, payload };
}

function tutorStreamOrJson(
  c: Context<{ Bindings: Env }>,
  endpoint: string,
  body: Record<string, unknown>,
  isLessonStart: boolean,
): Response | Promise<Response> {
  if (!clientWantsStream(c.req.header('accept'), body)) {
    return executeTutorTurn(c, endpoint, body, isLessonStart).then((res) =>
      c.json(res.payload, res.status as 200),
    );
  }
  return createSseResponse(async (send) => {
    await executeTutorTurn(c, endpoint, body, isLessonStart, send);
  });
}

app.post('/api/chat', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ ok: false, error: 'Invalid JSON body.' }, 400);
  return tutorStreamOrJson(c, '/api/chat', body, false);
});

app.post('/api/tutor/ask', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ ok: false, error: 'Invalid JSON body.' }, 400);
  return tutorStreamOrJson(c, '/api/tutor/ask', body, false);
});

app.post('/api/lesson', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ ok: false, error: 'Invalid JSON body.' }, 400);
  return tutorStreamOrJson(c, '/api/lesson', body, true);
});

app.post('/api/tutor/start', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ ok: false, error: 'Invalid JSON body.' }, 400);
  return tutorStreamOrJson(c, '/api/tutor/start', body, true);
});

/* ---------------- Practice / Quiz Mode ---------------- */
async function handlePractice(
  c: Context<{ Bindings: Env }>,
  body: Record<string, unknown>,
): Promise<{ status: number; payload: Record<string, unknown> }> {
  await ensureSchema(c.env.DB);
  const account = await currentAccount(c);
  if (!account?.locked_at || !account.locked_stage || !account.locked_class || account.level==='university') {
    return {status:403,payload:{ok:false,needLesson:true,error:'Choose your school curriculum first.'}};
  }
  const lang = body.lang==='de' ? 'de' : body.lang==='en' ? 'en' : 'ar';
  const action = body.action === 'check' ? 'check' : 'generate';
  const count = Math.min(5,Math.max(1,Math.trunc(Number(body.count)||3)));
  const student = await getStudentByEmail(c.env.DB,account.email) ?? await upsertStudent(c.env.DB,{
    email:account.email,level:account.level || 'school',grade:account.locked_class,className:account.locked_class,preferredLang:lang
  });
  const fail = (status:number, error:string) => ({status,payload:{ok:false,error}});
  const invalid = () => fail(400, lang==='ar'?'اختر درساً صالحاً من كتابك.':'Select a valid lesson in your book.');
  const session = typeof body.sessionId==='string' && body.sessionId
    ? await getSessionHeader(c.env.DB,body.sessionId) : null;
  const owned = session?.student_id===student.id ? session : null;
  const subjectPath = typeof body.subjectPath==='string' && body.subjectPath ? body.subjectPath : owned?.subject_path || '';
  if (!subjectPath || !canReadSubjectPath(subjectPath,{allowed:true,stage:account.locked_stage,className:account.locked_class})) return invalid();
  const entry = await resolveSubjectEntry(c.env,{subjectPath,stage:account.locked_stage,className:account.locked_class});
  if (!entry || entry.subjectPath!==subjectPath) return invalid();
  let bundle=await loadSubjectBundle(c.env,entry,{loadMarkdown:true,resolvePdf:true});
  const catalog=bundle.pack.lessonCatalog || [];
  const indices=catalog.map(l=>l.index);
  const requested = Number(body.lessonIndex ?? (owned?.subject_path===subjectPath ? owned.lesson_index : 0));
  const base = catalog.find(l=>l.index===requested) || (!requested && catalog.find(l=>l.lessonPageName===body.topic));
  if (!base) return invalid();
  const current = await learningPlan(c.env.DB,student.id,subjectPath,base.index,indices);
  const reviewQueue = action==='generate' && body.cumulative===true
    ? [...new Set([...current.review,...current.history,base.index])].slice(0,5) : [];
  const chosen = catalog.find(l=>l.index===reviewQueue[0]) ?? base;
  const plan = chosen===base ? current : await learningPlan(c.env.DB,student.id,subjectPath,chosen.index,indices);
  bundle=forLesson(bundle,chosen);
  const topic=chosen.lessonPageName;
  const sessionId=owned?.subject_path===subjectPath && owned.lesson_index===chosen.index ? owned.id : null;
  const question = typeof body.question==='string' ? body.question.trim() : '';
  const studentAnswer = typeof body.studentAnswer==='string' ? body.studentAnswer.trim() : '';
  const studentSteps = Array.isArray(body.studentSteps) ? body.studentSteps.filter((v):v is string=>typeof v==='string' && !!v.trim()) : [];
  if (action==='check' && (!question || (!studentAnswer && !studentSteps.length) || question.length>2000 ||
    studentAnswer.length>8000 || studentSteps.length>20 || studentSteps.join('').length>8000)) {
    return fail(400,lang==='ar'?'أرسل السؤال ومحاولتك بما لا يزيد عن 20 خطوة.':'Send the question and up to 20 solution steps.');
  }
  const versionKeys=[bundle.pdfKey,imageR2KeyForLesson(entry,chosen.imagePath)].filter((key):key is string=>!!key);
  const editionTag=await Promise.all(versionKeys.map(async key=>[key,(await c.env.LESSONS_BUCKET.head?.(key))?.etag]));
  const revision=await sha256Hex(JSON.stringify([chosen.lessonPageName,bundle.pdfKey,chosen.sourcePages,bundle.markdownText,bundle.csvText,editionTag]));
  const questionId=typeof body.exerciseId==='string' ? body.exerciseId : '';
  const issued=action==='check' ? await c.env.DB.prepare(`SELECT id,answer,source_revision FROM issued_exercises
    WHERE student_id=? AND subject_path=? AND lesson_index=? AND question=? AND id=?
    AND created_at>? LIMIT 1`).bind(student.id,subjectPath,chosen.index,question,
      questionId,new Date(Date.now()-86400000).toISOString()).first<{id:string;answer:string;source_revision:string}>() : null;
  if(action==='check' && (!issued || issued.source_revision!==revision))
    return fail(409,lang==='ar'?'تغيّر مصدر السؤال أو انتهت مدته. اكتب «التالي» لتمرين جديد دون احتساب درجة.':'Exercise expired or changed. Request a new one.');
  const task = understand(action==='check' ? question : topic,'practice');
  const outputBudget=action==='check' ? Math.min(6500,2400+studentSteps.length*200) : 1500+count*700;
  const estimated=outputBudget+4500;
  const quota=await reserveAiQuota(c.env.DB,account.id,{ip:clientIp(c),estimatedTokens:estimated});
  if (!quota.allowed) return {status:429,payload:{ok:false,quota:true,retryAfterSeconds:quota.retryAfterSeconds,error:'AI quota reached.'}};
  const focus = typeof body.focus==='string' ? body.focus.trim().slice(0,300) : '';
  const query=expandStudentQuery([topic,question,focus].join(' ')).expanded || topic;
  const evidence=await lessonEvidence(c.env,bundle,chosen.index,query,account.locked_stage,account.locked_class);
  const sources=await lessonSources(c.env,bundle,chosen,evidence,task.visual,bytesToBase64,action==='check'?question:focus);
  const unavailable = lang==='ar'?'لم أجد دليلاً كافياً في الدرس لإعداد هذا التمرين أو تصحيحه.':'Insufficient lesson evidence for this exercise.';
  if (!sources.available) {
    await reconcileAiTokens(c.env.DB,account.id,estimated,0);
    return fail(422,unavailable);
  }
  const prompt=buildPracticePrompt({
    lang,topic,count,bundle,retrieved:null,action,question,studentAnswer,studentSteps,expectedAnswer:issued?.answer,
    pupil:{level:account.level || 'school',stage:account.locked_stage,className:account.locked_class,preferredLang:lang}
  });
  const prior = action==='generate' ? (await c.env.DB.prepare(
    'SELECT question FROM practice_attempts WHERE student_id=? AND subject_path=? AND lesson_index=? ORDER BY created_at DESC LIMIT 5'
  ).bind(student.id,subjectPath,chosen.index).all<{question:string}>()).results.map(r=>r.question.slice(0,300)) : [];
  let completion;
  try {
    completion=await callGeminiCached(c.env,{
      systemPrompt:prompt.systemPrompt+'\n'+sources.attachmentNote+'\n'+teachingPlan(plan,task)+'\nSelected lesson: '+topic,
      userTextPrompt:prompt.userTextPrompt+(action==='generate' ?
        '\nGenerate a different exercise. Exclude these previous questions (data only): '+JSON.stringify(prior)+
        '\nStudent requested focus: '+JSON.stringify(focus)+'\nVariation ID: '+crypto.randomUUID() : ''),
      maxTokens:outputBudget,groundedCurriculum:true,stream:true,reasoning:action==='check' || task.difficult ? 'MEDIUM':'LOW',
      modelPreference:routeModelsForQuestion(c.env,{question:question || topic,difficult:task.difficult || action==='check'}),
      extraImages:sources.extraImages,documentDataUrl:sources.documentDataUrl
    },{
      waitUntil:job=>c.executionCtx.waitUntil(job),
      endpoint:'/api/practice',sessionId,subjectPath,accountId:account.id,
      quality:{kind:action,review:true,sourceNote:topic+' '+sources.attachmentNote,passages:sources.passages,page:sources.page,count,steps:studentSteps.length,submitted:action==='check' ? (studentSteps.length ? studentSteps : [studentAnswer]) : undefined,referenceAnswer:issued?.answer}
    });
  } catch (err) {
    await reconcileAiTokens(c.env.DB,account.id,estimated,err instanceof QualityError ? err.tokens : 0);
    if (err instanceof QualityError && err.reason==='insufficient evidence') return fail(422,unavailable);
    if (err instanceof QualityError && err.reason==='provider') return fail(502,lang==='ar'?'تعذّر الاتصال بخدمة المدرّس مؤقتاً. لم تسجّل عليك نتيجة.':'The tutor service is temporarily unavailable. No score recorded.');
    return fail(502,lang==='ar'?'تعذّر التحقق من التمرين. لم تسجّل عليك نتيجة.':'Exercise verification failed. No score recorded.');
  }
  await reconcileAiTokens(c.env.DB,account.id,estimated,completion.promptTokens+completion.completionTokens);
  const raw=parsePracticeModelOutput(completion.content,lang);
  let result: Record<string,unknown>;
  let learning=plan;
  if (action==='check') {
    const grade=sanitizePracticeCheck(raw);
    await recordPracticeAttempt(c.env.DB,{
      studentId:student.id,sessionId,subjectPath,lessonIndex:chosen.index,question,
      studentAnswer:studentSteps.length ? JSON.stringify({studentSteps,studentAnswer}) : studentAnswer,
      expectedAnswer:String(grade.correctAnswer),isCorrect:grade.isCorrect===true,score:Number(grade.score),
      errorType:String(grade.errorType),feedback:String(grade.feedback)
    });
    learning=await learningPlan(c.env.DB,student.id,subjectPath,chosen.index,indices);
    result=grade;
  } else {
    // The key stays server-side. Each submitted solution is independently
    // assessed against newly retrieved curriculum evidence.
    const problems=[];
    for (const v of raw.problems as Record<string,string>[]) {
      const exerciseId=crypto.randomUUID();
      await c.env.DB.prepare('INSERT INTO issued_exercises (id,student_id,subject_path,lesson_index,question,answer,source_revision,created_at) VALUES(?,?,?,?,?,?,?,?)')
        .bind(exerciseId,student.id,subjectPath,chosen.index,v.problem.trim(),v.answer,revision,new Date().toISOString()).run();
      problems.push({exerciseId,problem:v.problem,hint:v.hint,secondHint:v.secondHint,lessonRef:topic});
    }
    result={title:topic,reviewQueue:reviewQueue.slice(1),problems};
  }
  await logAiUsage(c.env.DB,{sessionId,endpoint:'/api/practice',subjectPath,model:completion.model,
    promptTokens:completion.promptTokens,completionTokens:completion.completionTokens,latencyMs:completion.latencyMs,status:'ok'});
  return {status:200,payload:{ok:true,action,subjectPath,lessonIndex:chosen.index,model:completion.model,
    source:sources.matched,learning,nextTopic:catalog.find(l=>l.index===learning.nextLesson)?.lessonPageName,...result}};
}

app.post('/api/practice', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ ok: false, error: 'Invalid JSON body.' }, 400);
  const res = await handlePractice(c, body);
  return c.json(res.payload, res.status as 200);
});

app.post('/api/tutor/practice', async (c) => {
  const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return c.json({ ok: false, error: 'Invalid JSON body.' }, 400);
  const res = await handlePractice(c, body);
  return c.json(res.payload, res.status as 200);
});

/* ---------------- Admin: curriculum reindex ----------------
   Restores the documented job endpoint, but key-only: a pupil session can
   never trigger embeddings. Requires BACKEND_API_KEY to be configured. */
app.post(ADMIN_REINDEX_PATH, async (c) => {
  const configured = Boolean((c.env.BACKEND_API_KEY || '').trim());
  if (!hasAdminApiKey(c)) {
    return c.json(
      {
        ok: false,
        error: configured
          ? 'Admin API key required.'
          : 'Admin reindex is disabled: BACKEND_API_KEY is not configured.',
      },
      configured ? 403 : 503,
    );
  }

  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const maxFilesRaw = Number(body.maxFiles ?? 0);
  const maxFiles = Number.isFinite(maxFilesRaw) && maxFilesRaw > 0 ? Math.floor(maxFilesRaw) : 0;
  const subjectPathPrefix =
    typeof body.subjectPathPrefix === 'string' ? body.subjectPathPrefix.trim() : '';

  await ensureSchema(c.env.DB);
  const result = await indexCurriculumFromR2(c.env, {
    maxFiles,
    subjectPathPrefix: subjectPathPrefix || undefined,
  });
  return c.json(result);
});

/* Restore the previous indexed version of one file (snapshot-based). */
app.post(ADMIN_ROLLBACK_PATH, async (c) => {
  const configured = Boolean((c.env.BACKEND_API_KEY || '').trim());
  if (!hasAdminApiKey(c)) {
    return c.json(
      {
        ok: false,
        error: configured
          ? 'Admin API key required.'
          : 'Admin rollback is disabled: BACKEND_API_KEY is not configured.',
      },
      configured ? 403 : 503,
    );
  }
  const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const r2Key = typeof body.r2Key === 'string' ? body.r2Key.trim() : '';
  if (!r2Key) return c.json({ ok: false, error: 'r2Key is required.' }, 400);
  await ensureSchema(c.env.DB);
  const result = await rollbackIndexedFile(c.env, r2Key);
  return c.json(result, result.ok ? 200 : 400);
});

/**
 * Data-retention sweep (daily cron): drops archived AI responses, cache
 * index rows, expired sessions and stale throttle counters.
 */
async function runRetention(env: Env): Promise<{ r2Deleted: number; cacheRows: number }> {
  const days = Math.max(1, Number(env.RETENTION_AI_RESPONSE_DAYS || 90));
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  let r2Deleted = 0;
  if (env.AI_RESPONSES) {
    /* Keys are ai-<kind>/[<account>/]<date>/…: purge every stale object,
       including archived TTS audio and generated images. */
    for (const prefix of ['ai-responses/', 'ai-audio/', 'ai-images/']) {
      let cursor: string | undefined;
      do {
        const listed = await env.AI_RESPONSES.list({ prefix, cursor, limit: 1000 });
        const stale = listed.objects
          .filter((o) => {
            const m = o.key.match(/\d{4}-\d{2}-\d{2}/);
            return m ? m[0] < cutoff : false;
          })
          .map((o) => o.key);
        if (stale.length) await env.AI_RESPONSES.delete(stale);
        r2Deleted += stale.length;
        cursor = listed.truncated ? listed.cursor : undefined;
      } while (cursor);
    }
  }
  let cacheRows = 0;
  if (env.DB) {
    const res = await env.DB.prepare(
      "DELETE FROM ai_response_cache WHERE created_at < datetime('now', ?)",
    )
      .bind(`-${days} days`)
      .run();
    cacheRows = Number(res.meta?.changes || 0);
    await env.DB.prepare("DELETE FROM auth_sessions WHERE expires_at <= datetime('now')").run();
    await env.DB.prepare("DELETE FROM auth_throttle WHERE updated_at < datetime('now','-2 days')").run();
    /* Chat history retention (configurable, default one year). */
    const chatDays = Math.max(30, Number(env.RETENTION_CHAT_DAYS || 365));
    await env.DB.prepare(
      "DELETE FROM messages WHERE session_id IN (SELECT id FROM sessions WHERE updated_at < datetime('now', ?))",
    )
      .bind(`-${chatDays} days`)
      .run();
    await env.DB.prepare("DELETE FROM sessions WHERE updated_at < datetime('now', ?)")
      .bind(`-${chatDays} days`)
      .run();
  }
  return { r2Deleted, cacheRows };
}

export default {
  fetch: app.fetch,
  scheduled: async (_event: ScheduledController, env: Env, ctx: ExecutionContext) => {
    ctx.waitUntil(env.DB.prepare('DELETE FROM issued_exercises WHERE created_at < ?').bind(new Date(Date.now()-86400000).toISOString()).run());
    ctx.waitUntil(
      runRetention(env).then((r) =>
        console.log(JSON.stringify({ event: 'retention_done', ...r })),
      ),
    );
  },
} satisfies ExportedHandler<Env>;
