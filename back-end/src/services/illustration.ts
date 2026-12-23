/**
 * AI explanatory image (second image on the board).
 *
 * Generates a realistic teaching illustration with Workers AI text-to-image,
 * caches it in Workers KV by prompt hash (so a repeated lesson never pays
 * twice) and archives it in the R2 `lessons-response` bucket.
 */
import type { Env } from '../types';

const IMAGE_MODELS = [
  '@cf/black-forest-labs/flux-1-schnell',
  '@cf/stabilityai/stable-diffusion-xl-base-1.0',
];
const KV_TTL_SECONDS = 60 * 60 * 24 * 30;

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function sniffMime(b: Uint8Array): string {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x52 && b[1] === 0x49) return 'image/webp';
  return 'image/png';
}

async function normalizeImageOutput(
  output: unknown,
): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (!output) return null;
  if (output instanceof Uint8Array) return { bytes: output, mime: sniffMime(output) };
  if (output instanceof ArrayBuffer) {
    const bytes = new Uint8Array(output);
    return { bytes, mime: sniffMime(bytes) };
  }
  if (typeof output === 'object') {
    const o = output as Record<string, unknown> & { getReader?: () => ReadableStreamDefaultReader<Uint8Array> };
    if (typeof o.image === 'string' && o.image) {
      const bytes = base64ToBytes(o.image);
      return { bytes, mime: sniffMime(bytes) };
    }
    if (o.image instanceof Uint8Array) {
      return { bytes: o.image, mime: sniffMime(o.image) };
    }
    if (typeof o.getReader === 'function') {
      const reader = o.getReader();
      const chunks: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) chunks.push(value);
      }
      const total = chunks.reduce((n, c) => n + c.length, 0);
      const bytes = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        bytes.set(c, off);
        off += c.length;
      }
      return { bytes, mime: sniffMime(bytes) };
    }
  }
  return null;
}

async function generateImage(env: Env, prompt: string): Promise<string | null> {
  if (!env.AI) return null;
  for (const model of IMAGE_MODELS) {
    try {
      const out = await env.AI.run(
        model as never,
        { prompt, num_steps: 4 } as never,
      );
      const image = await normalizeImageOutput(out);
      if (image && image.bytes.length > 1000) {
        console.log(
          JSON.stringify({ event: 'ai_image_ok', model, bytes: image.bytes.length, mime: image.mime }),
        );
        return `data:${image.mime};base64,${bytesToBase64(image.bytes)}`;
      }
    } catch (err) {
      console.error(
        'AI image generation failed:',
        model,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return null;
}

/** KV-cached, R2-archived explanatory illustration. Returns a data URL or null. */
export async function getOrGenerateIllustration(
  env: Env,
  prompt: string,
  accountId?: string | null,
): Promise<string | null> {
  const clean = (prompt || '').replace(/\s+/g, ' ').trim().slice(0, 900);
  if (!clean) return null;
  const hash = await sha256Hex(clean);
  const kvKey = `img:${hash}`;

  if (env.AI_CACHE) {
    try {
      const hit = await env.AI_CACHE.get(kvKey);
      if (hit) return hit;
    } catch {
      /* cache miss is fine */
    }
  }

  const dataUrl = await generateImage(env, clean);
  if (!dataUrl) return null;

  if (env.AI_CACHE) {
    try {
      await env.AI_CACHE.put(kvKey, dataUrl, { expirationTtl: KV_TTL_SECONDS });
    } catch (err) {
      console.error('AI image cache write failed:', err instanceof Error ? err.message : err);
    }
  }
  if (env.AI_RESPONSES) {
    try {
      const [, b64] = dataUrl.split(',');
      const mime = dataUrl.slice(5, dataUrl.indexOf(';'));
      const ext = mime === 'image/jpeg' ? 'jpg' : mime === 'image/webp' ? 'webp' : 'png';
      const scope = accountId ? `${(await sha256Hex(accountId)).slice(0, 16)}/` : '';
      await env.AI_RESPONSES.put(
        `ai-images/${scope}${new Date().toISOString().slice(0, 10)}/${hash}.${ext}`,
        base64ToBytes(b64),
        { httpMetadata: { contentType: mime }, customMetadata: { prompt: clean.slice(0, 500) } },
      );
    } catch (err) {
      console.error('AI image archive failed:', err instanceof Error ? err.message : err);
    }
  }
  return dataUrl;
}
