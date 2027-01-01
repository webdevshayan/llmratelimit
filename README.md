# LLMRateLimit

Community-tracked rate limits for **free AI provider tiers** — OpenAI, Gemini, Groq, Mistral, Together, Hugging Face, Cohere, OpenRouter — plus **`@llmratelimit/sdk`**, a tiny zero-dependency TypeScript SDK with exponential backoff that *respects those limits*: full-jitter retries, `Retry-After` honoring, provider fallback chains, and per-provider circuit breakers.

**No API keys. Ever.** The SDK handles provider *names*, error *codes* and timings; your keys stay in your own closures. The dashboard stores optional keys only if you explicitly save them — encrypted at rest, masked in every response.

---

## The dashboard (this repo = a Next.js 15 app)

- `/` — the public reference table: rpm / tpm / daily cap / reset pills per provider, notes, source links, and an honest **verified** vs **community-reported** badge (everything ships as community-reported; `verified_at` is `null` until a real verification happens — never fabricated).
- `/providers/[name]` — per-provider detail + snapshot history table (with an ASCII sparkline over stored snapshots).
- `/docs` — SDK usage docs.
- `/account` — login-required key locker: AES-256-GCM encrypted storage, masked previews (first 4 + last 4) only, add/delete.
- `GET /api/limits?provider=X` — public JSON, zod-validated, no auth. Unknown provider → 404 JSON. **Rate limited per IP at 60 req/min** via an in-memory bucket — honest limitation: it is per-instance, resets on deploy, and is not distributed. It is a politeness throttle, not a security boundary.

### Data model & where truth lives

Canonical provider data lives in **[`data/providers.json`](data/providers.json)** — committed and PR-reviewed by design. **The API has no write path for limits.** The `providers`, `limits_snapshots`, `user_keys`, `users` tables (Drizzle ORM + libsql) are seeded from that file (`npm run db:seed`, idempotent upsert). Community edits = pull requests against the JSON file.

### Local development

```bash
cp .env.example .env          # set DATABASE_URL=file:local.db (+ secrets later)
npm install
npm run db:seed               # loads data/providers.json (idempotent)
npm run dev                   # http://localhost:3000
```

Production (Turso): `DATABASE_URL=libsql://…-shayanali.aws-ap-south-1.turso.io` + `DATABASE_AUTH_TOKEN`. The DB client is created lazily on first request (never at import/build), and every DB-reading route is `force-dynamic`; missing env degrades to honest error cards, not crashes.

### Secrets (all optional, honest degradation)

| Env | Purpose | If unset |
| --- | --- | --- |
| `DATABASE_URL` | libsql file: or Turso URL | honest error cards, no fake data |
| `DATABASE_AUTH_TOKEN` | Turso auth | omitted from `createClient` (fine for local files) |
| `APP_ENCRYPTION_KEY` | AES-256-GCM key for stored user keys (32-byte hex) | `POST /api/keys` returns 500 `server_not_configured` — keys are **never** stored in plaintext |
| `SESSION_SECRET` | HMAC key for session cookies | ephemeral per-boot secret + logged warning (dev only convenience) |

---

## `@llmratelimit/sdk` ([packages/sdk](packages/sdk))

Zero runtime dependencies. Builds to `dist/` (cjs + esm + types) via tsup. **Publishing is pending an `NPM_TOKEN` repository secret** — CI builds and tests the package, but it is not yet on the npm registry; the `/docs` page carries the same honest placeholder. Once published: `npm install @llmratelimit/sdk`.

### Quickstart

**1. Backoff that respects the 429** — wraps ANY async provider call:

```ts
import { withBackoff } from "@llmratelimit/sdk";

const completion = await withBackoff(() => client.chat.completions.create({ /* … */ }), {
  provider: "openai",
  maxRetries: 4,
  baseDelayMs: 300,
  maxDelayMs: 30_000,
  signal: controller.signal,
  onRetry: (e) => console.log(`retry #${e.attempt} in ${e.delayMs}ms (${e.error_code})`),
});
```

Exponential growth with **full jitter**: `delay = random() * min(maxDelayMs, baseDelayMs * 2^(attempt-1))`. If the thrown error carries `Retry-After` (Headers-like, plain object header, `retryAfterMs`, or `retryAfter` in seconds), that exact value is honored instead — even above `maxDelayMs`. Only retriable codes (`rate_limited`, `quota`, `network`) are retried; abort the signal to cancel instantly (code `aborted`).

**2. Provider fallback chain** — try A → on 429/quota → breaker check → B → …:

```ts
import { createClient } from "@llmratelimit/sdk";

const llm = createClient({
  providers: [
    { name: "groq",    call: () => groq.chat(…) },    // keys live HERE, in your closures
    { name: "gemini",  call: () => gemini.run(…) },
    { name: "openrouter", call: () => openrouter.chat(…) },
  ],
  maxRetries: 2,          // per provider before falling through
  failureThreshold: 3,    // breaker opens: 3 consecutive quota failures within windowMs
  cooldownMs: 30_000,     // half-open probe after 30s → success closes again
  onEvent: (e) => metrics.record(e),
});

const result = await llm.call();   // throws LLMRateLimitError code 'exhausted' if all fail
console.log(llm.state());          // { groq: { state: 'closed', … }, … }
```

**3. Structured telemetry** — events are code-shaped, never leak secrets:

```ts
// { type, provider, attempt, delayMs?, error_code? }
// type: 'attempt' | 'retry' | 'fallback' | 'open' | 'close' | 'success' | 'exhausted'
// error_code: 'rate_limited' | 'quota' | 'network' | 'aborted' | 'breaker_open' | 'exhausted' | 'unknown'
```

**4. Limits snapshot fetcher** — public API, no auth:

```ts
import { fetchLimits } from "@llmratelimit/sdk";
const limits = await fetchLimits({ baseUrl: "https://your-deployment.example" }); // cached 5 min
```

### Typed errors

`LLMRateLimitError { code, provider, retriable }` — thrown for every failure path. **Messages are constructed from provider names and error codes only**; raw error text, headers and bodies from your closures are deliberately not propagated (they can echo key material). Tests assert the absence of planted key material in every emitted event and thrown message.

---

## Security design (keys, end to end)

1. **SDK**: never receives keys. A provider is `{ name, call }` — the key lives in your closure. Telemetry and errors are sanitized; redaction is unit-tested with planted fake key strings.
2. **Limits API**: public, read-only, no auth, no key inputs. Community data edits happen via PRs — no write path exists.
3. **Key locker** (opt-in): `POST /api/keys` requires an HMAC-signed HttpOnly session cookie; passwords hashed with scrypt (`node:crypto`, per-password salt, `timingSafeEqual`). Keys are encrypted with AES-256-GCM (fresh IV per encryption, auth-tag verified) **before** touching the database. Unset/rotated `APP_ENCRYPTION_KEY` fails honestly (500 / `[undecryptable]` placeholder) — never plaintext fallback, never garbage output. Every response carries masked previews only (first 4 + last 4); short keys fully masked. `DELETE` enforces row ownership in the SQL `WHERE`.
4. **Sessions**: `userId.expiry.hmac` tokens, HttpOnly / SameSite=Lax / Secure-in-prod cookies, constant-time MAC comparison.
5. **This repo**: no `.env` is ever committed (`.gitignore` blocks `.env*`, `.env.example` documented). CI never handles key material.

## Scraping policy (for future automated snapshot checks)

Snapshot checks are **future work** — nothing scrapes anything today. When built, bots will: identify with an explicit User-Agent (`LLMRateLimitBot/0.1 (+https://github.com/webdevshayan/llmratelimit)`), respect `robots.txt`, rate-limit themselves far below free-tier ceilings, fetch only public docs pages, and record `verified_at` only when a check actually ran. No provider credentials are ever used to scrape.

## Repo layout

```
├── data/providers.json          # canonical community limit data (edit via PR)
├── scripts/seed.ts              # idempotent seed: JSON → providers table + baseline snapshots
├── src/app/                     # Next.js 15 App Router (dashboard + API routes)
├── src/db/                      # drizzle schema, lazy libsql singleton, bootstrap DDL+seed
├── src/lib/                     # crypto (AES-GCM), scrypt auth, sessions, rate limit, zod schemas
├── tests/                       # vitest: backoff, circuit, fallback integration, limits API, keys
├── packages/sdk/                # @llmratelimit/sdk (tsup → dist cjs/esm, zero deps)
└── .github/workflows/           # ci.yml (root + sdk) · deploy.yml (guarded vercel)
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js app |
| `npm run type:check` | strict TS across app, tests and SDK source |
| `npm test -- --run` | all vitest suites (isolated temp DB per file) |
| `npm run db:seed` | load `data/providers.json` into the DB (idempotent) |
| `npm run sdk:build` / `sdk:test` | build / test `@llmratelimit/sdk` |

## License

MIT — © 2027 webdevshayan.
