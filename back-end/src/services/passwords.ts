/**
 * Password hashing: PBKDF2-SHA256 (WebCrypto) with legacy upgrade.
 *
 * Current stored format (accounts.password_hash):
 *   pbkdf2-sha256$<iterations>$<salt hex>$<hash hex>
 *
 * Legacy formats still accepted on login, then upgraded:
 *   sha256$<salt hex>$<hash hex>            (salted SHA-256, fast/weak)
 *   pbkdf2-sha256$<low iterations>$...      (old, too few iterations)
 *
 * Argon2id/scrypt need a WASM/native dependency that is not available in
 * this Workers project; PBKDF2-SHA256 via WebCrypto is the strongest
 * password KDF the runtime offers natively.
 */

const SCHEME_PBKDF2 = 'pbkdf2-sha256';
const SCHEME_SHA256 = 'sha256';
const SALT_BYTES = 16;
const KEY_BYTES = 32;

/** Work factor for new hashes. Cloudflare Workers rejects PBKDF2 above
 *  100,000 iterations, so this is the platform maximum. */
export const PBKDF2_ITERATIONS = 100_000;
/** Reject absurd stored iteration counts to bound CPU on hostile rows. */
const PBKDF2_MAX_ITERATIONS = 1_000_000;

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(Math.floor(hex.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hashSha256WithSalt(password: string, salt: Uint8Array): Promise<Uint8Array> {
  const pwd = new TextEncoder().encode(password);
  const combined = new Uint8Array(salt.length + pwd.length);
  combined.set(salt, 0);
  combined.set(pwd, salt.length);
  const digest = await crypto.subtle.digest('SHA-256', combined);
  return new Uint8Array(digest);
}

async function derivePbkdf2(
  password: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    KEY_BYTES * 8,
  );
  return new Uint8Array(bits);
}

/** Hash a new password with PBKDF2-SHA256 and a random salt. */
export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const digest = await derivePbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `${SCHEME_PBKDF2}$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(digest)}`;
}

/** True when the stored digest uses a weaker scheme or work factor. */
export function needsPasswordRehash(stored: string | null | undefined): boolean {
  if (!stored) return false;
  const parts = stored.split('$');
  if (parts[0] !== SCHEME_PBKDF2) return true;
  const iterations = Number(parts[1]);
  return !Number.isInteger(iterations) || iterations < PBKDF2_ITERATIONS;
}

async function verifySha256Legacy(
  password: string,
  saltHex: string,
  hashHex: string,
): Promise<boolean> {
  if (!saltHex || !hashHex) return false;
  const actual = await hashSha256WithSalt(password, fromHex(saltHex));
  return timingSafeEqualBytes(actual, fromHex(hashHex));
}

async function verifyPbkdf2(
  password: string,
  iterStr: string,
  saltHex: string,
  hashHex: string,
): Promise<boolean> {
  if (!saltHex || !hashHex) return false;
  const iterations = Number(iterStr);
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > PBKDF2_MAX_ITERATIONS) {
    return false;
  }
  try {
    const actual = await derivePbkdf2(password, fromHex(saltHex), iterations);
    return timingSafeEqualBytes(actual, fromHex(hashHex));
  } catch (err) {
    /* e.g. the runtime's iteration cap: never turn a bad stored row into a 500. */
    console.warn(
      JSON.stringify({
        event: 'password_verify_failed',
        iterations,
        msg: err instanceof Error ? err.message : String(err),
      }),
    );
    return false;
  }
}

/**
 * Check a password against the stored digest.
 * Supports `pbkdf2-sha256$…` (current) and legacy `sha256$…`.
 */
export async function verifyPassword(
  password: string,
  stored: string | null | undefined,
): Promise<boolean> {
  if (!stored) return false;
  const parts = stored.split('$');
  const scheme = parts[0];

  if (scheme === SCHEME_PBKDF2) {
    const [, iterStr, saltHex, hashHex] = parts;
    return verifyPbkdf2(password, iterStr || '', saltHex || '', hashHex || '');
  }

  if (scheme === SCHEME_SHA256) {
    const [, saltHex, hashHex] = parts;
    return verifySha256Legacy(password, saltHex || '', hashHex || '');
  }

  return false;
}

/**
 * Dummy digest for login timing when the email is unknown.
 * Uses the same PBKDF2 work factor so both paths cost the same.
 */
export const DUMMY_PASSWORD_HASH =
  `${SCHEME_PBKDF2}$${PBKDF2_ITERATIONS}$${'0'.repeat(SALT_BYTES * 2)}$${'0'.repeat(KEY_BYTES * 2)}`;
