/** Cloudflare Worker bindings for ai-teacher-frontend. */
export interface Env {
  ASSETS: Fetcher;
  /** Same-account service binding to ai-teacher-backend (preferred). */
  BACKEND?: Fetcher;
  /** Public backend URL fallback when service binding is not used. */
  BACKEND_API_URL?: string;
  /** Optional API key forwarded to the backend as x-api-key. */
  BACKEND_API_KEY?: string;
  /** HMAC secret for POST /webhook/backend. */
  WEBHOOK_SECRET?: string;
  FRONTEND_ENV?: string;
}
