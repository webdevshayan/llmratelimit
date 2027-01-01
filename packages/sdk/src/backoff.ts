import { classifyError, extractRetryAfterMs } from "./classify";
import { LLMRateLimitError } from "./errors";
import type { ErrorCode, RetryEvent, TelemetryEvent, WithBackoffOptions } from "./types";

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_DELAY_MS = 300;
const DEFAULT_MAX_DELAY_MS = 30_000;

function defaultRetryOn(err: unknown): boolean {
  return classifyError(err).retriable;
}

/**
 * Exponential backoff with FULL JITTER (AWS style):
 *   delay = rng() * min(maxDelayMs, baseDelayMs * 2^(attempt - 1))
 * attempt is 1-based for the first retry.
 */
export function jitterDelayMs(attempt: number, baseDelayMs: number, maxDelayMs: number, rng: () => number): number {
  const cap = Math.min(maxDelayMs, baseDelayMs * Math.pow(2, attempt - 1));
  return Math.round(rng() * cap);
}

function abortError(provider: string): LLMRateLimitError {
  return new LLMRateLimitError("aborted", provider, `aborted (provider "${provider}")`, { retriable: false });
}

function sleep(ms: number, signal: AbortSignal | undefined, provider: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError(provider));
      return;
    }
    const timer = setTimeout(done, ms);
    function onAbort() {
      cleanup();
      reject(abortError(provider));
    }
    function done() {
      cleanup();
      resolve();
    }
    function cleanup() {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Wrap ANY async provider call with exponential backoff + full jitter.
 *
 * - Retries only classified retriable failures (rate_limited / quota / network);
 *   override with `retryOn`.
 * - If the thrown error carries a Retry-After header (Headers-like, plain
 *   object), retryAfterMs or retryAfter (seconds), that exact delay is honored
 *   instead of the jitter curve — even when it exceeds maxDelayMs.
 * - The abort signal cancels immediately (before an attempt or mid-wait).
 * - Telemetry: emits {attempt} before each try, {retry} after each failure
 *   (also passed to onRetry), {success} on completion. Events carry provider
 *   NAMES, numbers and error CODES only — never key material.
 * - All throws are normalized to LLMRateLimitError with sanitized messages
 *   (raw error text from your closure is intentionally not propagated).
 */
export async function withBackoff<T>(fn: () => Promise<T>, options: WithBackoffOptions = {}): Promise<T> {
  const provider = options.provider ?? "default";
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS);
  const maxDelayMs = Math.max(0, options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS);
  const rng = options.rng ?? Math.random;
  const retryOn = options.retryOn ?? defaultRetryOn;
  const emit: (event: TelemetryEvent) => void = options.onEvent ?? (() => {});
  const onRetry: (event: RetryEvent) => void = options.onRetry ?? (() => {});

  if (options.signal?.aborted) {
    throw abortError(provider);
  }

  let lastCode: ErrorCode = "unknown";
  const totalAttempts = maxRetries + 1;

  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    if (options.signal?.aborted) {
      throw abortError(provider);
    }
    emit({ type: "attempt", provider, attempt });
    try {
      const value = await fn();
      emit({ type: "success", provider, attempt });
      return value;
    } catch (err) {
      const { code, retriable } = classifyError(err);
      lastCode = code;
      const isLastAttempt = attempt === totalAttempts;
      if (isLastAttempt || !retriable || !retryOn(err)) {
        throw new LLMRateLimitError(
          code,
          provider,
          `provider "${provider}" failed after ${attempt} attempt(s) (code=${code})`,
          { retriable },
        );
      }
      const retryAfterMs = extractRetryAfterMs(err);
      const delayMs = retryAfterMs ?? jitterDelayMs(attempt, baseDelayMs, maxDelayMs, rng);
      const event: RetryEvent = { type: "retry", provider, attempt, delayMs, error_code: code };
      emit(event);
      onRetry(event);
      await sleep(delayMs, options.signal, provider);
    }
  }
  // Unreachable (the loop always returns or throws), kept for type safety.
  throw new LLMRateLimitError(lastCode, provider);
}
