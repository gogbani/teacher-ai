import type { Env } from '../types';

async function signHmacSha256(secret: string, body: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(body));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function emitFrontendWebhook(
  env: Env,
  event: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const target = (env.FRONTEND_WEBHOOK_URL || '').trim();
  if (!target) return;

  const body = JSON.stringify({
    id: crypto.randomUUID(),
    event,
    timestamp: new Date().toISOString(),
    ...payload,
  });

  const headers: Record<string, string> = {
    'content-type': 'application/json',
  };
  if (env.WEBHOOK_SECRET) {
    const hex = await signHmacSha256(env.WEBHOOK_SECRET, body);
    headers['x-webhook-signature'] = `sha256=${hex}`;
  }

  try {
    if (env.FRONTEND) {
      await env.FRONTEND.fetch('https://ai-teacher-frontend.internal/webhook/backend', {
        method: 'POST',
        headers,
        body,
      });
    } else {
      await fetch(target, { method: 'POST', headers, body });
    }
  } catch {
    // Non-blocking telemetry webhook; never break tutor flow
  }
}

