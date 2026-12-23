/**
 * Account profile + one-time locked curriculum selection.
 *
 * The lock is written atomically by a single conditional UPDATE
 * (`WHERE locked_at IS NULL`), so repeat or concurrent confirmations can
 * never overwrite it. Nothing in this module ever resets a valid lock.
 */
import type { Env } from '../types';
import {
  resolveCurriculumAccess,
  validateSelection,
  type CurriculumAccess,
  type CurriculumSelection,
  type CurriculumTree,
} from './curriculumAccess';

export interface AccountRecord {
  id: string;
  email: string;
  email_verified: number;
  level: string | null;
  locked_stage: string | null;
  locked_class: string | null;
  locked_at: string | null;
  password_hash?: string | null;
  last_login_at?: string | null;
}

export function publicProfile(account: AccountRecord) {
  return {
    id: account.id,
    email: account.email,
    verified: Boolean(account.email_verified),
    level: account.level || null,
    lockedStage: account.locked_stage || null,
    lockedClass: account.locked_class || null,
    lockedAt: account.locked_at || null,
    onboarded: Boolean(account.locked_at),
  };
}

export async function getAccountById(env: Env, id: string): Promise<AccountRecord | null> {
  return env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(id).first<AccountRecord>();
}

export async function getAccountByEmail(env: Env, email: string): Promise<AccountRecord | null> {
  return env.DB.prepare('SELECT * FROM accounts WHERE email = ?')
    .bind(email.trim().toLowerCase())
    .first<AccountRecord>();
}

/** Synthetic local account for the test harness (never used in production). */
export async function ensureSyntheticAccount(
  env: Env,
  email: string,
  verified = true,
): Promise<AccountRecord> {
  const normalized = email.trim().toLowerCase();
  const existing = await getAccountByEmail(env, normalized);
  if (existing) return existing;
  const id = crypto.randomUUID();
  await env.DB.prepare(
    'INSERT INTO accounts (id, email, email_verified) VALUES (?, ?, ?)',
  )
    .bind(id, normalized, verified ? 1 : 0)
    .run();
  const created = await getAccountById(env, id);
  if (!created) throw new Error('Failed to create synthetic account.');
  return created;
}

export type LockResult =
  | { status: 'locked'; account: AccountRecord }
  | { status: 'already-locked'; account: AccountRecord }
  | { status: 'invalid'; reason: string }
  | { status: 'not-found' };

/** Confirm the selection once. A second call can never replace it. */
export async function lockCurriculumSelection(
  env: Env,
  accountId: string,
  tree: CurriculumTree,
  selection: Partial<CurriculumSelection>,
  options: { requireVerified?: boolean } = {},
): Promise<LockResult> {
  const account = await getAccountById(env, accountId);
  if (!account) return { status: 'not-found' };
  if (account.locked_at) return { status: 'already-locked', account };
  /* Email verification is only a gate when the deployment enforces it. */
  const requireVerified = options.requireVerified === true;
  if (requireVerified && !account.email_verified) {
    return { status: 'invalid', reason: 'email-not-verified' };
  }

  const validated = validateSelection(tree, selection);
  if (!validated.ok) return { status: 'invalid', reason: validated.reason };

  const level = validated.kind; /* 'school' | 'university' */
  const stage = validated.kind === 'school' ? validated.stage : null;
  const className = validated.kind === 'school' ? validated.className : null;

  /* Single atomic write: only an unlocked row can ever match. */
  const verifiedClause = requireVerified ? ' AND email_verified = 1' : '';
  const res = await env.DB.prepare(
    `UPDATE accounts
        SET level = ?, locked_stage = ?, locked_class = ?, locked_at = datetime('now')
      WHERE id = ? AND locked_at IS NULL${verifiedClause}`,
  )
    .bind(level, stage, className, accountId)
    .run();

  const changed = Number(res.meta?.changes || 0);
  const fresh = await getAccountById(env, accountId);
  if (!fresh) return { status: 'not-found' };
  if (changed === 0) return { status: 'already-locked', account: fresh };
  return { status: 'locked', account: fresh };
}

/** Access derived ONLY from the server-side profile. */
export function accessForAccount(
  tree: CurriculumTree,
  account: AccountRecord | null,
): CurriculumAccess {
  if (!account || !account.locked_at) {
    return { allowed: false, reason: 'missing-selection' };
  }
  return resolveCurriculumAccess(tree, {
    level: account.level === 'university' ? 'university' : 'school',
    stage: account.locked_stage || undefined,
    className: account.locked_class || undefined,
  });
}
