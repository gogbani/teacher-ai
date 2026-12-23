/**
 * Edge-TTS (Microsoft read-aloud) WebSocket client with native Iraqi voices
 * (`ar-IQ-RanaNeural` / `ar-IQ-BasselNeural`).
 *
 * Microsoft requires a time-based `Sec-MS-GEC` token. Instead of porting their
 * obfuscated hash into the Worker, tokens for 13 months are precomputed and
 * stored in Workers KV (`gec:YYYY-MM`, one 81-char token per 5-minute window).
 */
import type { Env } from '../types';

/* Workers upgrade this https URL to a WebSocket when the Upgrade header is sent. */
const WSS_URL =
  'https://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?TrustedClientToken=6A5AA1D4EAFF4E9FB37E23D68491D6F4';
const GEC_VERSION = '2-143.0.3650.75';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0';
const TOKEN_LEN = 81;

async function gecToken(env: Env, offsetWindows = 0): Promise<string | null> {
  if (!env.AI_CACHE) return null;
  const now = Date.now() / 1000 + offsetWindows * 300;
  const d = new Date(now * 1000);
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth();
  const key = `gec:${y}-${String(mo + 1).padStart(2, '0')}`;
  let blob: string | null = null;
  try {
    blob = await env.AI_CACHE.get(key);
  } catch {
    return null;
  }
  if (!blob) return null;
  const idx = Math.floor((now - Date.UTC(y, mo, 1) / 1000) / 300);
  const token = blob.slice(idx * TOKEN_LEN, idx * TOKEN_LEN + TOKEN_LEN);
  console.log(JSON.stringify({ event: 'gec_lookup', key, found: Boolean(blob), len: blob ? blob.length : 0, idx, tokenLen: token.length }));
  return token && token.length === TOKEN_LEN ? token : null;
}

function dateToString(): string {
  const d = new Date();
  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const p = (n: number) => String(n).padStart(2, '0');
  return `${days[d.getUTCDay()]} ${months[d.getUTCMonth()]} ${p(d.getUTCDate())} ${d.getUTCFullYear()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())} GMT+0000 (Coordinated Universal Time)`;
}

function escapeSsml(t: string): string {
  return t
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export async function synthesizeEdgeTts(
  env: Env,
  text: string,
  gender: string,
): Promise<{ audio: Uint8Array; mimeType: string; voice: string } | null> {
  const voice = gender === 'male' ? 'ar-IQ-BasselNeural' : 'ar-IQ-RanaNeural';
  for (const offset of [0, -1, 1]) {
    const gec = await gecToken(env, offset);
    if (!gec) continue;
    const url = `${WSS_URL}&ConnectionId=${crypto.randomUUID().replace(/-/g, '')}&Sec-MS-GEC=${encodeURIComponent(gec)}&Sec-MS-GEC-Version=${GEC_VERSION}`;
    try {
      const res = await fetch(url, {
        headers: {
          Upgrade: 'websocket',
          Pragma: 'no-cache',
          'Cache-Control': 'no-cache',
          Origin: 'chrome-extension://jdiccldimpdaibmpdkjnbmckianbfold',
          'Accept-Language': 'en-US,en;q=0.9',
          'User-Agent': UA,
        },
      });
      const ws = (res as unknown as { webSocket?: WebSocket }).webSocket;
      if (!ws) {
        console.warn(JSON.stringify({ event: 'edge_tts_no_socket', status: res.status }));
        continue;
      }
      ws.accept();

      const chunks: Uint8Array[] = [];
      const done = new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), 25_000);
        ws.addEventListener('message', (ev: MessageEvent) => {
          if (typeof ev.data === 'string') {
            if (ev.data.includes('Path:turn.end')) {
              clearTimeout(timer);
              resolve(true);
            }
            return;
          }
          let buf: Uint8Array;
          if (ev.data instanceof ArrayBuffer) buf = new Uint8Array(ev.data);
          else if (ArrayBuffer.isView(ev.data)) {
            buf = new Uint8Array(ev.data.buffer, ev.data.byteOffset, ev.data.byteLength);
          } else return;
          if (buf.length < 2) return;
          const headerLen = (buf[0] << 8) | buf[1];
          const header = new TextDecoder().decode(buf.subarray(2, 2 + headerLen));
          if (!header.includes('Path:audio')) return;
          chunks.push(buf.slice(2 + headerLen));
        });
        ws.addEventListener('close', () => {
          clearTimeout(timer);
          resolve(false);
        });
        ws.addEventListener('error', () => {
          clearTimeout(timer);
          resolve(false);
        });
      });

      const ts = dateToString();
      ws.send(
        `X-Timestamp:${ts}\r\nContent-Type:application/json; charset=utf-8\r\nPath:speech.config\r\n\r\n` +
          JSON.stringify({
            context: {
              synthesis: {
                audio: {
                  metadataoptions: { sentenceBoundaryEnabled: 'false', wordBoundaryEnabled: 'false' },
                  outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
                },
              },
            },
          }),
      );
      ws.send(
        `X-RequestId:${crypto.randomUUID().replace(/-/g, '')}\r\nContent-Type:application/ssml+xml\r\nX-Timestamp:${ts}Z\r\nPath:ssml\r\n\r\n` +
          `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='ar-IQ'><voice name='${voice}'><prosody pitch='+0Hz' rate='+0%' volume='+0%'>${escapeSsml(text)}</prosody></voice></speak>`,
      );

      const ok = await done;
      try {
        ws.close();
      } catch {
        /* already closed */
      }
      if (!ok || !chunks.length) continue;
      const total = chunks.reduce((n, c) => n + c.length, 0);
      const audio = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        audio.set(c, off);
        off += c.length;
      }
      console.log(JSON.stringify({ event: 'edge_tts_ok', voice, bytes: total }));
      return { audio, mimeType: 'audio/mpeg', voice };
    } catch (err) {
      console.warn(
        JSON.stringify({ event: 'edge_tts_error', error: String(err).slice(0, 160) }),
      );
    }
  }
  return null;
}
