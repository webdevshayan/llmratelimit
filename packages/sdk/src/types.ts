/** Error codes carried by every LLMRateLimitError and telemetry event. */
export type ErrorCode =
  | "rate_limited"
  | "quota"
  | "network"
  | "aborted"
  | "breaker_open"
  | "exhausted"
  | "unknown";

/** Structured telemetry event. NEVER contains headers, key material, or raw error bodies. */
export interface TelemetryEvent {
  type: "attempt" | "retry" | "fallback" | "open" | "close" | "success" | "exhausted";
  /** Provider NAME only — never a key. */
  provider: string;
  /** 1-based attempt number within the current provider run. */
  attempt: number;
  /** Milliseconds the SDK will wait before the next attempt (retry events). */
  delayMs?: number;
  /** Coarse error code only — never a raw error message or body. */
  error_code?: ErrorCode;
}

export type RetryEvent = TelemetryEvent & { type: "retry" };

export type BreakerStatus = "closed" | "open" | "half-open";

export interface BreakerSnapshot {
  state: BreakerStatus;
  consecutiveFailures: number;
  openedAt: number | null;
}

export interface WithBackoffOptions {
  /** Label used in telemetry + error messages (a provider NAME, never a key). Default "default". */
  provider?: string;
  /** Retries after the initial attempt. Default 3. */
  maxRetries?: number;
  /** Base for the exponential curve. Default 300ms. */
  baseDelayMs?: number;
  /** Cap for the exponential curve. Default 30_000ms. Retry-After values are honored even above this. */
  maxDelayMs?: number;
  /** Abort mid-flight or mid-backoff. */
  signal?: AbortSignal;
  /** Called on every retry with the structured retry event. */
  onRetry?: (event: RetryEvent) => void;
  /** Full telemetry sink (attempt / retry / success). */
  onEvent?: (event: TelemetryEvent) => void;
  /** Override which errors are retried. Default: classification (rate_limited/quota/network). */
  retryOn?: (err: unknown) => boolean;
  /** Injectable RNG for full jitter — deterministic in tests. Default Math.random. */
  rng?: () => number;
}

export interface ProviderConfig {
  /** Provider NAME only. Keys live in your `call` closure — never pass them here. */
  name: string;
  call: () => Promise<unknown>;
}

export interface ClientOptions {
  providers: ProviderConfig[];
  /** Per-provider retries before falling through to the next provider. Default 2. */
  maxRetries?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  /** Consecutive quota-ish failures (rate_limited | quota) within windowMs that open the breaker. Default 3. */
  failureThreshold?: number;
  /** Open → half-open probe delay. Default 30_000ms. */
  cooldownMs?: number;
  /** Rolling window for consecutive-failure counting. Default 60_000ms. */
  windowMs?: number;
  signal?: AbortSignal;
  onEvent?: (event: TelemetryEvent) => void;
  /** Injectable clock (ms) for breaker cooldowns — deterministic in tests. Default Date.now. */
  now?: () => number;
  /** Injectable RNG for full jitter. Default Math.random. */
  rng?: () => number;
}

export interface LimitsEntry {
  provider: string;
  label?: string | null;
  rpm?: number | null;
  tpm?: number | null;
  daily_cap?: number | null;
  reset_window?: string | null;
  notes?: string | null;
  source_url?: string | null;
  verified_at?: string | null;
}

export interface FetchLimitsOptions {
  /** Base URL of an LLMRateLimit dashboard. Default: the hosted instance. */
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  /** In-memory cache TTL. Default 300_000ms (5 min). */
  ttlMs?: number;
  signal?: AbortSignal;
  now?: () => number;
}
