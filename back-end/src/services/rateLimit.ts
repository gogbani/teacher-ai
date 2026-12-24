/**
 * D1-backed throttling for the authentication endpoints.
 *
 * One row per key (`login:acct:<sha256(email)>`, `login:ip:<ip>`,
 * `signup:ip:<ip>`). A fixed window counts failures; reaching the policy
 * limit locks the key for `lockMs`. Successful logins clear the account key
 * (the IP key is kept, so one account's success cannot reset an attacker).
 */

export interface ThrottlePolicy {
  maxFailures: number;
  windowMs: number;
  lockMs: number;
  /** Lock until the current window ends instead of a fixed lock duration. */
  lockToWindowEnd?: boolean;
}

/** Wrong password / unknown account, per account. */
export const LOGIN_ACCOUNT_POLICY: ThrottlePolicy = {
  maxFailures: 5,
  windowMs: 10 * 60_000,
  lockMs: 15 * 60_000,
};

/** Wrong password / unknown account, per client IP. */
export const LOGIN_IP_POLICY: ThrottlePolicy = {
  maxFailures: 20,
  windowMs: 10 * 60_000,
  lockMs: 15 * 60_000,
};

/** Account creation per client IP. */
export const SIGNUP_IP_POLICY: ThrottlePolicy = {
  maxFailures: 10,
  windowMs: 60 * 60_000,
  lockMs: 60 * 60_000,
};

interface ThrottleRow {
  failures: number;
  window_started_at: string;
  locked_until: string | null;
}

export interface ThrottleState {
  locked: boolean;
  retryAfterSeconds: number;
}

export async function throttleState(db: D1Database, key: string, now = Date.now()): Promise<ThrottleState> {
  const row = await db
    .prepare('SELECT failures, window_started_at, locked_until FROM auth_throttle WHERE key = ?')
    .bind(key)
    .first<ThrottleRow>();
  if (!row) return { locked: false, retryAfterSeconds: 0 };
  const lockedUntil = row.locked_until ? Date.parse(row.locked_until) : 0;
  if (lockedUntil > now) {
    return { locked: true, retryAfterSeconds: Math.ceil((lockedUntil - now) / 1000) };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

/** Count one attempt (or `amount` units); may lock the key. */
export async function registerAttempt(
  db: D1Database,
  key: string,
  policy: ThrottlePolicy,
  now = Date.now(),
  amount = 1,
): Promise<void> {
  const row = await db
    .prepare('SELECT failures, window_started_at, locked_until FROM auth_throttle WHERE key = ?')
    .bind(key)
    .first<ThrottleRow>();

  let failures = amount;
  let windowStart = now;
  if (row) {
    const started = Date.parse(row.window_started_at) || 0;
    const lockExpired = row.locked_until ? Date.parse(row.locked_until) <= now : true;
    if (lockExpired && now - started < policy.windowMs) {
      failures = Number(row.failures || 0) + amount;
      windowStart = started;
    }
  }

  const lockedUntil =
    failures >= policy.maxFailures ? new Date(now + policy.lockMs).toISOString() : null;

  await db
    .prepare(
      `INSERT INTO auth_throttle (key, failures, window_started_at, locked_until, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         failures = excluded.failures,
         window_started_at = excluded.window_started_at,
         locked_until = excluded.locked_until,
         updated_at = excluded.updated_at`,
    )
    .bind(
      key,
      failures,
      new Date(windowStart).toISOString(),
      lockedUntil,
      new Date(now).toISOString(),
    )
    .run();

  /* Opportunistic cleanup so IP keys cannot grow the table forever. */
  if (lockedUntil) {
    await db
      .prepare("DELETE FROM auth_throttle WHERE updated_at < datetime('now', '-2 days')")
      .run()
      .catch(() => {});
  }
}

/** Reset a key after a successful, legitimate authentication. */
export async function clearFailures(db: D1Database, key: string): Promise<void> {
  await db.prepare('DELETE FROM auth_throttle WHERE key = ?').bind(key).run();
}

/* ---------------- AI usage quotas (per account) ---------------- */

/** Requests per minute, requests per day, and tokens per day. */
export const AI_MINUTE_POLICY: ThrottlePolicy = {
  maxFailures: 12,
  windowMs: 60_000,
  lockMs: 60_000,
};
export const AI_DAY_POLICY: ThrottlePolicy = {
  maxFailures: 300,
  windowMs: 24 * 60 * 60_000,
  lockMs: 60 * 60_000,
  lockToWindowEnd: true,
};
export const AI_TOKEN_DAY_POLICY: ThrottlePolicy = {
  maxFailures: 250_000,
  windowMs: 24 * 60 * 60_000,
  lockMs: 60 * 60_000,
  lockToWindowEnd: true,
};
/** Aggregate cap per client IP, so many accounts cannot bypass the budget. */
export const AI_IP_MINUTE_POLICY: ThrottlePolicy = {
  maxFailures: 40,
  windowMs: 60_000,
  lockMs: 60_000,
};

function quotaKeys(accountId: string): string[] {
  return [`ai:min:${accountId}`, `ai:day:${accountId}`, `ai:tok:${accountId}`];
}

/** Check all three quota windows before an AI call. */
export async function checkAiQuota(
  db: D1Database,
  accountId: string,
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const states = await Promise.all(quotaKeys(accountId).map((k) => throttleState(db, k)));
  const locked = states.filter((s) => s.locked);
  if (!locked.length) return { allowed: true, retryAfterSeconds: 0 };
  return {
    allowed: false,
    retryAfterSeconds: Math.max(...locked.map((s) => s.retryAfterSeconds)),
  };
}

/**
 * Atomically reserve `amount` units against one key.
 * Returns false when the key is locked or the limit would be exceeded.
 * The conditional upsert is the gate, so concurrent requests cannot overshoot.
 */
async function tryReserve(
  db: D1Database,
  key: string,
  policy: ThrottlePolicy,
  amount = 1,
): Promise<boolean> {
  const now = new Date();
  const nowIso = now.toISOString();
  const windowDays = policy.windowMs / 86_400_000;

  /* Normalize an expired window first (benign if it races). */
  await db
    .prepare(
      `UPDATE auth_throttle
          SET failures = 0, window_started_at = ?, locked_until = NULL, updated_at = ?
        WHERE key = ? AND window_started_at IS NOT NULL
          AND (julianday(?) - julianday(window_started_at)) >= ?`,
    )
    .bind(nowIso, nowIso, key, nowIso, windowDays)
    .run();

  const firstLockMs = policy.lockToWindowEnd ? policy.windowMs : policy.lockMs;
  const res = await db
    .prepare(
      `INSERT INTO auth_throttle (key, failures, window_started_at, locked_until, updated_at)
       VALUES (?, ?, ?, CASE WHEN ? >= ? THEN ? ELSE NULL END, ?)
       ON CONFLICT(key) DO UPDATE SET
         failures = auth_throttle.failures + ?,
         locked_until = CASE
           WHEN auth_throttle.failures + ? < ? THEN auth_throttle.locked_until
           WHEN ? = 1 THEN datetime(auth_throttle.window_started_at, '+' || ? || ' seconds')
           ELSE datetime('now', '+' || ? || ' seconds')
         END,
         updated_at = excluded.updated_at
       WHERE (auth_throttle.locked_until IS NULL OR auth_throttle.locked_until <= ?)
         AND auth_throttle.failures + ? <= ?`,
    )
    .bind(
      key, amount, nowIso,
      amount, policy.maxFailures, new Date(now.getTime() + firstLockMs).toISOString(), nowIso,
      amount,
      amount, policy.maxFailures,
      policy.lockToWindowEnd ? 1 : 0, Math.floor(policy.windowMs / 1000),
      Math.floor(policy.lockMs / 1000),
      nowIso,
      amount, policy.maxFailures,
    )
    .run();

  return Number(res.meta?.changes || 0) > 0;
}

/**
 * Reserve one request slot (and an estimated token budget) BEFORE the model
 * call. Every key is incremented by the atomic conditional upsert.
 */
export async function reserveAiQuota(
  db: D1Database,
  accountId: string,
  opts: { ip?: string; estimatedTokens?: number; narration?: boolean } = {},
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const estimated = Math.max(0, Math.floor(opts.estimatedTokens || 0));
  const checks: Array<[string, ThrottlePolicy, number]> = [
    // A narrated lesson can contain many short cues. Protect the pupil's
    // question slots while retaining the combined daily and IP limits.
    [`${opts.narration ? 'tts' : 'ai'}:min:${accountId}`, AI_MINUTE_POLICY, 1],
    [`ai:day:${accountId}`, AI_DAY_POLICY, 1],
  ];
  if (estimated > 0) checks.push([`ai:tok:${accountId}`, AI_TOKEN_DAY_POLICY, estimated]);
  if (opts.ip) checks.push([`ai:ip:${opts.ip}`, AI_IP_MINUTE_POLICY, 1]);

  for (const [key, policy, amount] of checks) {
    const ok = await tryReserve(db, key, policy, amount);
    if (!ok) {
      const state = await throttleState(db, key);
      return { allowed: false, retryAfterSeconds: Math.max(1, state.retryAfterSeconds) };
    }
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

/** Correct the token estimate after the model reports real usage. */
export async function reconcileAiTokens(
  db: D1Database,
  accountId: string,
  estimated: number,
  actual: number,
): Promise<void> {
  const diff = Math.floor(estimated) - Math.floor(actual);
  if (!diff) return;
  await db
    .prepare('UPDATE auth_throttle SET failures = MAX(0, failures - ?) WHERE key = ?')
    .bind(diff, `ai:tok:${accountId}`)
    .run()
    .catch(() => {});
}
