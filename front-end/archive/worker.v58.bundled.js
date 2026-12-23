var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/worker.js
var JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store"
};
var FORWARD_REQUEST_HEADERS = [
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
  "x-requested-with"
];
function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...extraHeaders }
  });
}
__name(jsonResponse, "jsonResponse");
function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.byteLength !== bufB.byteLength) return false;
  let diff = 0;
  for (let i = 0; i < bufA.byteLength; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}
__name(constantTimeEqual, "constantTimeEqual");
async function verifyWebhookSignature(rawBody, signatureHeader, secret) {
  if (!secret) return true;
  if (!signatureHeader || typeof signatureHeader !== "string") return false;
  const provided = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, enc.encode(rawBody));
  const expected = Array.from(new Uint8Array(sigBuf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  return constantTimeEqual(provided, expected);
}
__name(verifyWebhookSignature, "verifyWebhookSignature");
function proxyUpstreamResponse(upstream, backendBase) {
  const headers = new Headers(upstream.headers);
  headers.set("cache-control", "no-store");
  const cookies = typeof upstream.headers.getSetCookie === "function" ? upstream.headers.getSetCookie() : [];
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
    headers
  });
}
__name(proxyUpstreamResponse, "proxyUpstreamResponse");
async function handleApiRequest(request, env, url) {
  if (url.pathname === "/api/health" && (request.method === "GET" || request.method === "HEAD")) {
    return jsonResponse({
      ok: true,
      service: "ai-teacher-frontend",
      environment: env.FRONTEND_ENV || "production",
      backendLinked: Boolean(env.BACKEND || env.BACKEND_API_URL),
      backendUrl: env.BACKEND_API_URL || null,
      webhookEndpoint: "/webhook/backend",
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  }
  const backendBase = (env.BACKEND_API_URL || "").trim().replace(/\/+$/, "");
  if (!env.BACKEND && !backendBase) {
    return jsonResponse(
      {
        ok: false,
        configured: false,
        error: "Backend API URL is not configured on this frontend worker."
      },
      503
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
    request.headers.get("x-request-id") || request.headers.get("cf-ray") || crypto.randomUUID()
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
    body: hasBody ? request.body : void 0,
    redirect: "manual"
  });
  try {
    const upstreamResponse = env.BACKEND ? await env.BACKEND.fetch(upstreamRequest) : await fetch(upstreamRequest);
    return proxyUpstreamResponse(upstreamResponse, backendBase);
  } catch (err) {
    console.error(JSON.stringify({ event: "api_proxy_error", path: url.pathname, message: err.message }));
    return jsonResponse({ ok: false, error: "Failed to reach backend API." }, 502);
  }
}
__name(handleApiRequest, "handleApiRequest");
async function handleWebhookRequest(request, env, url) {
  if (url.pathname === "/webhook/health" && request.method === "GET") {
    return jsonResponse({
      ok: true,
      endpoint: "/webhook/backend",
      signatureRequired: Boolean(env.WEBHOOK_SECRET)
    });
  }
  if (url.pathname === "/webhook/backend" && request.method === "POST") {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 1024 * 1024) {
      return jsonResponse({ ok: false, error: "Payload too large." }, 413);
    }
    const rawBody = await request.text();
    const signature = request.headers.get("x-webhook-signature") || "";
    const valid = await verifyWebhookSignature(rawBody, signature, env.WEBHOOK_SECRET);
    if (!valid) {
      return jsonResponse({ ok: false, error: "Invalid webhook signature." }, 401);
    }
    let payload;
    try {
      payload = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      return jsonResponse({ ok: false, error: "Invalid JSON payload." }, 400);
    }
    const eventId = payload.id || crypto.randomUUID();
    const eventType = typeof payload.event === "string" ? payload.event : "unknown";
    console.log(
      JSON.stringify({
        event: "backend_webhook_received",
        eventId,
        eventType,
        sessionId: payload.sessionId || null
      })
    );
    return jsonResponse({
      ok: true,
      received: true,
      eventId,
      eventType,
      receivedAt: (/* @__PURE__ */ new Date()).toISOString()
    });
  }
  return jsonResponse({ ok: false, error: "Method or webhook route not allowed." }, 405);
}
__name(handleWebhookRequest, "handleWebhookRequest");
async function serveAssets(request, env) {
  const assetResponse = await env.ASSETS.fetch(request);
  const headers = new Headers(assetResponse.headers);
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("x-frame-options", "SAMEORIGIN");
  return new Response(assetResponse.body, {
    status: assetResponse.status,
    statusText: assetResponse.statusText,
    headers
  });
}
__name(serveAssets, "serveAssets");
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      return handleApiRequest(request, env, url);
    }
    if (url.pathname.startsWith("/webhook/")) {
      return handleWebhookRequest(request, env, url);
    }
    return serveAssets(request, env);
  }
};
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
