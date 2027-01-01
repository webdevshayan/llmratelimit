export const metadata = {
  title: "SDK docs — @llmratelimit/sdk",
};

const INSTALL = `# Publishing pending NPM_TOKEN secret — the package is built and tested in CI
# but not yet on the npm registry. Until then, build from source:
git clone https://github.com/webdevshayan/llmratelimit.git
cd llmratelimit/packages/sdk && npm install && npm run build`;

const BACKOFF = `import { withBackoff } from "@llmratelimit/sdk";

// Wrap ANY async provider call. Your key stays in YOUR closure — the SDK
// never sees it, stores it, or logs it.
const completion = await withBackoff(
  () => client.chat.completions.create({ /* your call */ }),
  {
    provider: "openai",        // label used in telemetry + errors
    maxRetries: 4,             // retries after the first attempt
    baseDelayMs: 300,          // exponential base
    maxDelayMs: 30_000,        // cap for the exponential curve
    signal: abortController.signal,
    onRetry: (event) => {
      // { type: 'retry', provider, attempt, delayMs, error_code }
      console.log(\`retry #\${event.attempt} in \${event.delayMs}ms (\${event.error_code})\`);
    },
  },
);

// Behavior:
// - exponential growth with FULL JITTER: delay = random() * min(maxDelayMs, baseDelayMs * 2^(attempt-1))
// - if the thrown error carries a Retry-After header (or retryAfterMs), that
//   exact value is honored instead of the jittered curve
// - only retriable failures (rate_limited / quota / network) are retried;
//   override with retryOn: (err) => boolean
// - aborting the signal rejects immediately with code 'aborted'`;

const FALLBACK = `import { createClient } from "@llmratelimit/sdk";

const llm = createClient({
  providers: [
    {
      name: "groq",
      call: () => groq.chat.completions.create({ /* groq key lives here, in your closure */ }),
    },
    {
      name: "gemini",
      call: () => gemini.generateContent({ /* gemini key lives here */ }),
    },
    {
      name: "openrouter",
      call: () => openrouter.chat({ /* openrouter key lives here */ }),
    },
  ],
  maxRetries: 2,          // per provider before falling through
  failureThreshold: 3,    // breaker opens after 3 consecutive quota-ish failures
  cooldownMs: 30_000,     // half-open probe after 30s
  onEvent: (event) => metrics.record(event), // structured telemetry
});

const result = await llm.call();
// Tries groq (with backoff on 429s) → falls back to gemini → openrouter.
// If every provider is exhausted, throws LLMRateLimitError with code 'exhausted'.

// Circuit breaker state, per provider:
console.log(llm.state());
// { groq: { state: 'closed', consecutiveFailures: 0, openedAt: null }, ... }`;

const TELEMETRY = `import { createClient } from "@llmratelimit/sdk";

createClient({
  providers: [{ name: "groq", call }],
  onEvent: (event) => {
    // event is ONE of:
    //   { type: 'attempt',   provider, attempt }
    //   { type: 'retry',     provider, attempt, delayMs, error_code }
    //   { type: 'fallback',  provider, attempt, error_code }   // leaving this provider
    //   { type: 'open',      provider }                        // breaker opened
    //   { type: 'close',     provider }                        // breaker closed again
    //   { type: 'success',   provider, attempt }
    //   { type: 'exhausted', provider, error_code }
    //
    // GUARANTEE: events contain provider NAMES, numeric delays and error CODES
    // only — never headers, never key material, never raw error bodies.
  },
});

// Error codes: 'rate_limited' | 'quota' | 'network' | 'aborted'
//            | 'breaker_open' | 'exhausted' | 'unknown'`;

const LIMITS = `import { fetchLimits } from "@llmratelimit/sdk";

// Reads the public /limits API — no auth, zero keys. Cached in-memory for 5 min.
const limits = await fetchLimits();                       // default: the hosted dashboard
const limits2 = await fetchLimits({ baseUrl: "http://localhost:3000" });
// [{ provider: 'gemini', rpm: 10, tpm: 250000, daily_cap: 250, ... }, ...]`;

export default function DocsPage() {
  return (
    <div className="pt-12">
      <p className="micro-label">@llmratelimit/sdk · zero dependencies · zero keys</p>
      <h1 className="font-display mt-3 text-5xl font-bold tracking-tight">Ship through 429s.</h1>
      <div className="rule-accent my-6" />
      <p className="max-w-2xl text-base" style={{ color: "var(--fg-soft)" }}>
        A small TypeScript SDK that wraps provider calls with full-jitter exponential backoff, honors Retry-After, and
        falls back across providers using a per-provider circuit breaker. It handles provider <em>names</em> and{" "}
        <em>error codes</em> — API keys live exclusively in your own closures and are never passed to, stored by, or
        logged by the SDK.
      </p>

      <div className="card mt-6 p-6">
        <p className="micro-label">installation status</p>
        <p className="mt-2 text-sm" style={{ color: "var(--fg-soft)" }}>
          Publishing is pending an <code className="font-mono-ui text-xs">NPM_TOKEN</code> repository secret — the package
          builds and tests green in CI, but is not yet on the npm registry. Honest placeholder until then:
        </p>
        <pre className="code-block mt-3">{INSTALL}</pre>
        <p className="mt-3 text-sm" style={{ color: "var(--fg-soft)" }}>
          Once published: <code className="font-mono-ui text-xs">npm install @llmratelimit/sdk</code>
        </p>
      </div>

      {[
        { id: "backoff", label: "01 · withBackoff — retry any call", code: BACKOFF },
        { id: "fallback", label: "02 · provider fallback chain + circuit breaker", code: FALLBACK },
        { id: "telemetry", label: "03 · structured telemetry (never leaks keys)", code: TELEMETRY },
        { id: "limits", label: "04 · fetch the limits snapshot", code: LIMITS },
      ].map((section) => (
        <section key={section.id} id={section.id} className="card mt-8 p-8">
          <p className="micro-label">{section.label}</p>
          <pre className="code-block mt-4">{section.code}</pre>
        </section>
      ))}

      <div className="card mt-8 p-8">
        <p className="micro-label">security model</p>
        <ul className="mt-3 list-disc space-y-2 pl-5 text-sm" style={{ color: "var(--fg-soft)" }}>
          <li>
            <strong>Your keys never enter the SDK.</strong> A provider is just <code className="font-mono-ui text-xs">{`{ name, call }`}</code>{" "}
            where <code className="font-mono-ui text-xs">call</code> is your closure holding your key. The SDK tracks names, errors and timings only.
          </li>
          <li>
            <strong>Telemetry is code-shaped.</strong> Events and thrown errors carry provider names and error codes —
            headers, key material and raw error bodies are deliberately dropped, and unit tests assert the absence of key
            material.
          </li>
          <li>
            <strong>The limits API is read-only.</strong> Community limit edits happen via pull requests to{" "}
            <code className="font-mono-ui text-xs">data/providers.json</code>; the dashboard has no write path for limits.
          </li>
        </ul>
      </div>
    </div>
  );
}
