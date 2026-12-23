/** Minimal SSE helpers for tutor token streaming. */

export type SseSend = (event: string, data: unknown) => Promise<void>;

/** Best-effort extract of a JSON string field while the model is still streaming. */
export function extractPartialJsonString(buf: string, field: string): string | null {
  const re = new RegExp(`"${field.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*:\\s*"`);
  const m = re.exec(buf);
  if (!m || m.index < 0) return null;
  let i = m.index + m[0].length;
  let out = '';
  while (i < buf.length) {
    const ch = buf[i];
    if (ch === '\\' && i + 1 < buf.length) {
      const n = buf[i + 1];
      const map: Record<string, string> = {
        n: '\n',
        t: '\t',
        r: '\r',
        '"': '"',
        '\\': '\\',
        '/': '/',
      };
      out += map[n] ?? n;
      i += 2;
      continue;
    }
    if (ch === '"') break;
    out += ch;
    i++;
  }
  return out;
}

export function createSseResponse(
  run: (send: SseSend) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send: SseSend = async (event, data) => {
        if (closed) return;
        try {
          controller.enqueue(
            encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`),
          );
        } catch {
          closed = true;
        }
      };
      try {
        await run(send);
      } catch (err) {
        try {
          await send('error', {
            ok: false,
            error: 'The teacher could not finish this response. Please try again.',
          });
        } catch {
          /* controller may already be closed */
        }
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  });
}

export function clientWantsStream(
  acceptHeader: string | undefined,
  body: Record<string, unknown>,
): boolean {
  if ((acceptHeader || '').includes('text/event-stream')) return true;
  return body.stream === true || body.stream === 'true' || body.stream === 1;
}
