/**
 * Server-side account sessions.
 *
 * A random 256-bit token is stored in an HttpOnly cookie; D1 keeps only its
 * SHA-256 hash (auth_sessions). Sessions live for 3 hours, are renewed on
 * activity only within that window, and are deleted on logout.
 *
 * The cookie carries no account id and no signature: the database row is the
 * single source of truth, so a session can always be revoked.
 */
import type { Env } from '../types';

export const SESSION_COOKIE = 'lysna_session';
export const SESSION_TTL_SECONDS = 3 * 60 * 60; // 3 hours

interface SessionRow {
  account_id: string;
}

interface SettingsEnv {
  DB: D1Database;
}

function db(env: Env): D1Database {
  return (env as unknown as SettingsEnv).DB;
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return toHex(digest);
}

function randomToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function parseCookie(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() === name) {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return undefined;
}

/** Create a session row and return the Set-Cookie value. */
export async function issueSessionCookie(
  env: Env,
  accountId: string,
  meta: { userAgent?: string; ip?: string } = {},
): Promise<string> {
  const token = randomToken();
  const id = await hashToken(token);
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_TTL_SECONDS * 1000).toISOString();

  /* Opportunistic cleanup: expired rows can never be used again. */
  await db(env)
    .prepare('DELETE FROM auth_sessions WHERE expires_at <= ?')
    .bind(new Date(now).toISOString())
    .run();

  await db(env)
    .prepare(
      `INSERT INTO auth_sessions (id, account_id, created_at, expires_at, last_seen_at, user_agent, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      accountId,
      new Date(now).toISOString(),
      expiresAt,
      new Date(now).toISOString(),
      meta.userAgent || null,
      meta.ip || null,
    )
    .run();

  return `${SESSION_COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}`;
}

/** Expired cookie that removes the session from the browser. */
export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

/** Returns the account id for a live session, or null when missing/expired. */
export async function readSession(env: Env, cookieHeader: string | undefined): Promise<string | null> {
  const token = parseCookie(cookieHeader, SESSION_COOKIE);
  if (!token) return null;
  const id = await hashToken(token);
  const nowIso = new Date().toISOString();
  const row = await db(env)
    .prepare('SELECT account_id FROM auth_sessions WHERE id = ? AND expires_at > ?')
    .bind(id, nowIso)
    .first<SessionRow>();

  if (!row) {
    /* Either unknown or expired: drop the stale row if it exists. */
    await db(env).prepare('DELETE FROM auth_sessions WHERE id = ?').bind(id).run();
    return null;
  }

  /* Keep last_seen_at useful without writing D1 on every request. */
  await db(env)
    .prepare(
      "UPDATE auth_sessions SET last_seen_at = ? WHERE id = ? AND julianday(last_seen_at) < julianday('now', '-5 minutes')",
    )
    .bind(nowIso, id)
    .run();

  return row.account_id;
}

/** Revoke the current session (logout). Returns the clearing cookie. */
export async function destroySession(env: Env, cookieHeader: string | undefined): Promise<string> {
  const token = parseCookie(cookieHeader, SESSION_COOKIE);
  if (token) {
    const id = await hashToken(token);
    await db(env).prepare('DELETE FROM auth_sessions WHERE id = ?').bind(id).run();
  }
  return clearSessionCookie();
}
