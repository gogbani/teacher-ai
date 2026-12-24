/**
 * Lysna frontend Worker.
 * Serves static assets from `site/` and proxies `/api/*` to ai-teacher-backend.
 * Behavior matches the previously deployed worker.js (v58).
 */
import type { Env } from "./env";

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
} as const;

const FORWARD_REQUEST_HEADERS = [
  "accept",
  "accept-language",
  "authorization",
  "content-type",
  "cookie",
  "origin",
  "referer",
  "user-agent",
  "range",
  "if-range",
  "if-none-match",
  "if-modified-since",
  "x-requested-with",
] as const;

function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders },
  });
}

function constantTimeEqual(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.byteLength !== bufB.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < bufA.byteLength; i++) {
    diff |= bufA[i]! ^ bufB[i]!;
  }
  return diff === 0;
}

async function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string | undefined,
): Promise<boolean> {
  /* Fail closed: without a configured secret any sender could forge events. */
  if (!secret) {
    console.warn(JSON.stringify({ event: "webhook_secret_missing", rejected: true }));
    return false;
  }
  if (!signatureHeader || typeof signatureHeader !== "string") return false;
  const provided = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  const expected = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return constantTimeEqual(provided, expected);
}

function proxyUpstreamResponse(upstream: Response, backendBase: string): Response {
  const headers = new Headers(upstream.headers);
  const isSse = (headers.get("content-type") || "").includes("text/event-stream");
  headers.set("cache-control", isSse ? "no-cache, no-transform" : "no-store");
  if (isSse) {
    headers.set("x-accel-buffering", "no");
    /* Let the browser consume the SSE body without a wrong length. */
    headers.delete("content-length");
  }
  const headersWithCookies = upstream.headers as Headers & {
    getSetCookie?: () => string[];
  };
  const cookies =
    typeof headersWithCookies.getSetCookie === "function"
      ? headersWithCookies.getSetCookie()
      : [];
  if (cookies.length) {
    headers.delete("set-cookie");
    for (const cookie of cookies) headers.append("set-cookie", cookie);
  }
  const location = headers.get("location");
  if (location && backendBase && location.startsWith(backendBase)) {
    headers.set("location", location.slice(backendBase.length) || "/");
  }
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

async function handleApiRequest(
  request: Request,
  env: Env,
  url: URL,
): Promise<Response> {
  // The browser can request authorized book IDs, never storage or maintenance endpoints.
  if (/^\/api\/(?:r2|admin)(?:\/|$)/i.test(url.pathname)) {
    return jsonResponse({ok:false},404);
  }
  if (url.pathname === "/api/health" && (request.method === "GET" || request.method === "HEAD")) {
    return jsonResponse({
      ok: true,
      service: "ai-teacher-frontend",
      environment: env.FRONTEND_ENV || "production",
      backendLinked: Boolean(env.BACKEND || env.BACKEND_API_URL),
      backendUrl: env.BACKEND_API_URL || null,
      webhookEndpoint: "/webhook/backend",
      timestamp: new Date().toISOString(),
    });
  }

  const backendBase = (env.BACKEND_API_URL || "").trim().replace(/\/+$/, "");
  if (!env.BACKEND && !backendBase) {
    return jsonResponse(
      {
        ok: false,
        configured: false,
        error: "Backend API URL is not configured on this frontend worker.",
      },
      503,
    );
  }

  const targetUrl = `${backendBase || "https://ai-teacher-backend.internal"}${url.pathname}${url.search}`;
  const headers = new Headers();
  for (const name of FORWARD_REQUEST_HEADERS) {
    const val = request.headers.get(name);
    if (val) headers.set(name, val);
  }
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
  headers.set(
    "x-request-id",
    request.headers.get("x-request-id") ||
      request.headers.get("cf-ray") ||
      crypto.randomUUID(),
  );
  const clientIp = request.headers.get("cf-connecting-ip");
  if (clientIp) headers.set("x-real-ip", clientIp);
  if (env.BACKEND_API_KEY) {
    headers.set("x-api-key", env.BACKEND_API_KEY);
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  const upstreamRequest = new Request(targetUrl, {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    redirect: "manual",
  });

  try {
    const upstreamResponse = env.BACKEND
      ? await env.BACKEND.fetch(upstreamRequest)
      : await fetch(upstreamRequest);
    return proxyUpstreamResponse(upstreamResponse, backendBase);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ event: "api_proxy_error", path: url.pathname, message }));
    return jsonResponse({ ok: false, error: "Failed to reach backend API." }, 502);
  }
}

/** Read the body with a hard byte cap (Content-Length can be absent or lie). */
async function readCappedBody(request: Request, maxBytes: number): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let out = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    out += decoder.decode(value, { stream: true });
  }
  out += decoder.decode();
  return out;
}

async function handleWebhookRequest(
  request: Request,
  env: Env,
  url: URL,
): Promise<Response> {
  if (url.pathname === "/webhook/health" && request.method === "GET") {
    return jsonResponse({
      ok: true,
      endpoint: "/webhook/backend",
      signatureRequired: Boolean(env.WEBHOOK_SECRET),
    });
  }

  if (url.pathname === "/webhook/backend" && request.method === "POST") {
    const MAX_WEBHOOK_BYTES = 1024 * 1024;
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > MAX_WEBHOOK_BYTES) {
      return jsonResponse({ ok: false, error: "Payload too large." }, 413);
    }
    const rawBody = await readCappedBody(request, MAX_WEBHOOK_BYTES);
    if (rawBody === null) {
      return jsonResponse({ ok: false, error: "Payload too large." }, 413);
    }
    const signature = request.headers.get("x-webhook-signature") || "";
    const valid = await verifyWebhookSignature(rawBody, signature, env.WEBHOOK_SECRET);
    if (!valid) {
      return jsonResponse({ ok: false, error: "Invalid webhook signature." }, 401);
    }
    let payload: Record<string, unknown>;
    try {
      payload = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400);
    }
    const eventId =
      typeof payload.id === "string" && payload.id ? payload.id : crypto.randomUUID();
    const eventType = typeof payload.event === "string" ? payload.event : "unknown";
    console.log(
      JSON.stringify({
        event: "backend_webhook_received",
        eventId,
        eventType,
        sessionId: payload.sessionId || null,
      }),
    );
    return jsonResponse({
      ok: true,
      received: true,
      eventId,
      eventType,
      receivedAt: new Date().toISOString(),
    });
  }

  return jsonResponse({ ok: false, error: "Method or webhook route not allowed." }, 405);
}

async function serveAssets(request: Request, env: Env): Promise<Response> {
  const assetResponse = await env.ASSETS.fetch(request);
  const headers = new Headers(assetResponse.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("x-frame-options", "SAMEORIGIN");
  /* Long-lived caching for immutable-ish media; HTML/JS/CSS keep revalidating. */
  if (assetResponse.ok && (request.method === "GET" || request.method === "HEAD")) {
    const path = new URL(request.url).pathname.toLowerCase();
    if (/\.(?:webp|png|jpe?g|gif|svg|ico|woff2?|ttf|otf)$/.test(path)) {
      headers.set("cache-control", "public, max-age=86400, stale-while-revalidate=604800");
    } else if (!headers.has("cache-control")) {
      headers.set("cache-control", "public, max-age=0, must-revalidate");
    }
  }
  return new Response(assetResponse.body, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers,
  });
}

/** Chat + whiteboard live on chat.html (whiteboard is an in-page mode). */
function isAuthProtectedPage(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return path === "/chat" || path === "/chat.html";
}

function sessionCookieValue(cookieHeader: string | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== "lysna_session") continue;
    const value = part.slice(eq + 1).trim();
    return value ? decodeURIComponent(value) : null;
  }
  return null;
}

function signInRedirect(requestUrl: URL): Response {
  const target = new URL("/signin", requestUrl.origin);
  const lang = requestUrl.searchParams.get("lang");
  if (lang) target.searchParams.set("lang", lang);
  const next = `${requestUrl.pathname}${requestUrl.search}`;
  if (next && next !== "/" && next !== "/signin" && next !== "/signin.html") {
    target.searchParams.set("next", next);
  }
  return Response.redirect(target.toString(), 302);
}

/**
 * Confirm the HttpOnly lysna_session cookie against backend GET /api/me.
 * Uses BACKEND_API_URL when set (reliable in local/dev); otherwise the service binding.
 */
async function verifyLoggedInSession(request: Request, env: Env): Promise<boolean> {
  if (!sessionCookieValue(request.headers.get("cookie"))) return false;

  const headers = new Headers();
  const cookie = request.headers.get("cookie");
  if (cookie) headers.set("cookie", cookie);
  headers.set("accept", "application/json");
  if (env.BACKEND_API_KEY) headers.set("x-api-key", env.BACKEND_API_KEY);

  const backendBase = (env.BACKEND_API_URL || "").trim().replace(/\/+$/, "");
  try {
    let upstream: Response;
    if (backendBase) {
      upstream = await fetch(`${backendBase}/api/me`, {
        method: "GET",
        headers,
        redirect: "manual",
      });
    } else if (env.BACKEND) {
      upstream = await env.BACKEND.fetch(
        new Request("https://ai-teacher-backend.internal/api/me", {
          method: "GET",
          headers,
        }),
      );
    } else {
      return false;
    }
    return upstream.ok;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ event: "auth_guard_error", message }));
    return false;
  }
}

async function guardProtectedPage(
  request: Request,
  env: Env,
  url: URL,
): Promise<Response | null> {
  if (!isAuthProtectedPage(url.pathname)) return null;
  if (request.method !== "GET" && request.method !== "HEAD") return null;

  const ok = await verifyLoggedInSession(request, env);
  if (!ok) return signInRedirect(url);
  return null;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env, url);
    }
    if (url.pathname.startsWith("/webhook/")) {
      return handleWebhookRequest(request, env, url);
    }
    const blocked = await guardProtectedPage(request, env, url);
    if (blocked) return blocked;
    return serveAssets(request, env);
  },
} satisfies ExportedHandler<Env>;
