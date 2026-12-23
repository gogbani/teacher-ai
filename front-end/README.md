# Lysna frontend (`ai-teacher-frontend`)

Cloudflare Worker that serves the static Lysna site and proxies `/api/*` to `ai-teacher-backend`.

**Design note:** Files under `site/` (HTML, CSS, JS, images, fonts) are the production UI and must stay pixel-identical. This package only adds deploy scaffolding around them.

## Layout

```
front-end/
  package.json          # wrangler + TypeScript
  tsconfig.json
  wrangler.toml         # Worker + ASSETS + BACKEND binding
  src/
    worker.ts           # API proxy, webhooks, asset headers
    env.d.ts            # Env bindings
  site/                 # Unchanged static assets (pages, css, js, images, fonts)
  .dev.vars.example
```

## Pages

| Page | Active scripts |
|------|----------------|
| `site/index.html` | `i18n-resolve.js`, `i18n.js`, `main-v2.js` |
| `site/signin.html` | `i18n-resolve.js`, `i18n.js`, `api-client.js`, `auth-entry-v1.js`, … |
| `site/signup.html` | `i18n-resolve.js`, `i18n.js`, `auth-country-v1.js`, `auth-entry-v2.js`, … |
| `site/chat.html` | `i18n-resolve.js`, `i18n-settings-v2.js`, `api-client-v2.js`, `chat-settings-board-v7.js`, … |

## i18n

- Default language: **Arabic (`ar`)** — first visit always Arabic (browser language ignored)
- Resolution: `?lang=` → `localStorage.lysna-lang` → `ar`
- Supported: `ar`, `en`, `de` (manual switch via language selector)
- Locale JSON: `site/i18n/{ar,en,de}.json`
- Resolver: `site/js/i18n-resolve.js`

## Commands

```bash
cd front-end
npm install
npm run dev          # local Worker + site
npm run deploy       # deploy to Cloudflare
npm run deploy:dry   # validate bundle without publishing
npm run check        # TypeScript check
```

## Bindings

| Binding / var | Purpose |
|---------------|---------|
| `ASSETS` | Static files from `./site` |
| `BACKEND` | Service binding → `ai-teacher-backend` |
| `BACKEND_API_URL` | Fallback HTTP URL to the backend |
| `BACKEND_API_KEY` | Optional secret → `x-api-key` |
| `WEBHOOK_SECRET` | Optional HMAC for `POST /webhook/backend` |

Set secrets:

```bash
npx wrangler secret put BACKEND_API_KEY
npx wrangler secret put WEBHOOK_SECRET
```

## Routes

- `/` and static paths → `site/` via `ASSETS`
- `/api/*` → backend (service binding or `BACKEND_API_URL`)
- `/api/health` → frontend health (does not require backend)
- `/webhook/backend` → signed webhook receiver
- `/webhook/health` → webhook health
