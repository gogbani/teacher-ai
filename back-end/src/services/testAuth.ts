/**
 * Local-only test sessions.
 *
 * Disabled unless TEST_AUTH=1 is present in the worker environment (it lives
 * in .dev.vars for local development and is never set on Cloudflare). When
 * disabled, fixture routes return 404 and no cookie is trusted, so a normal
 * build cannot use test sessions.
 *
 * Sessions are server-issued: POST /__test/login creates the synthetic
 * account and returns an HMAC-signed, HttpOnly cookie. No browser storage is
 * used as identity and no grade is accepted from the client.
 */
import type { Env } from '../types';

export const TEST_SESSION_COOKIE = 'lysna_test_session';

interface TestEnv {
  TEST_AUTH?: string;
  TEST_SESSION_SECRET?: string;
}

function testEnv(env: Env): TestEnv {
  return env as unknown as TestEnv;
}

export function isTestAuthEnabled(env: Env): boolean {
  return String(testEnv(env).TEST_AUTH || '') === '1';
}

function sessionSecret(env: Env): string {
  return String(testEnv(env).TEST_SESSION_SECRET || '');
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function signSessionValue(secret: string, accountId: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(accountId));
  return toHex(sig);
}

export function parseCookie(cookieHeader: string | undefined, name: string): string | undefined {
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

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Returns the Set-Cookie value, or null when test auth is disabled. */
export async function issueTestSessionCookie(env: Env, accountId: string): Promise<string | null> {
  const secret = sessionSecret(env);
  if (!isTestAuthEnabled(env) || !secret) return null;
  const signature = await signSessionValue(secret, accountId);
  return `${TEST_SESSION_COOKIE}=${encodeURIComponent(accountId)}.${signature}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`;
}

/** Returns the account id from a valid signed cookie, else null. */
export async function readTestSession(
  env: Env,
  cookieHeader: string | undefined,
): Promise<string | null> {
  const secret = sessionSecret(env);
  if (!isTestAuthEnabled(env) || !secret) return null;
  const raw = parseCookie(cookieHeader, TEST_SESSION_COOKIE);
  if (!raw) return null;
  const dot = raw.lastIndexOf('.');
  if (dot <= 0) return null;
  const accountId = raw.slice(0, dot);
  const signature = raw.slice(dot + 1);
  const expected = await signSessionValue(secret, accountId);
  return timingSafeEqual(signature, expected) ? accountId : null;
}
