import { jitterDelayMs, withBackoff } from "./backoff";
import { classifyError } from "./classify";
import { CircuitBreaker } from "./circuit";
import { LLMRateLimitError } from "./errors";
import type {
  BreakerSnapshot,
  ClientOptions,
  ErrorCode,
  ProviderConfig,
  TelemetryEvent,
} from "./types";

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BASE_DELAY_MS = 200;
const DEFAULT_MAX_DELAY_MS = 10_000;
const DEFAULT_FAILURE_THRESHOLD = 3;
const DEFAULT_COOLDOWN_MS = 30_000;
const DEFAULT_WINDOW_MS = 60_000;

/** Errors that feed the circuit breaker ("quota failures"). */
function isCapacityCode(code: ErrorCode | undefined): boolean {
  return code === "rate_limited" || code === "quota";
}

export interface LLMRateLimitClient {
  /**
   * Run the provider chain: try provider 1 (with per-provider backoff) → on
   * quota-ish failure / open breaker → circuit-breaker check → provider 2 → …
   * Throws LLMRateLimitError (code 'exhausted') when every provider failed.
   */
  call<T = unknown>(): Promise<T>;
  /** Live breaker state per provider name. */
  state(): Record<string, BreakerSnapshot>;
  /** Provider NAMES only — the SDK never holds your keys. */
  readonly providerNames: readonly string[];
}

export function createClient(options: ClientOptions): LLMRateLimitClient {
  const providers: ProviderConfig[] = options.providers;
  for (const p of providers) {
    if (!p.name || typeof p.name !== "string") {
      throw new Error("each provider config needs a string 'name' (a NAME — never a key)");
    }
    if (typeof p.call !== "function") {
      throw new Error(`provider "${p.name}" is missing its call() function`);
    }
  }
  const names = new Set<string>();
  for (const p of providers) {
    if (names.has(p.name)) throw new Error(`duplicate provider name "${p.name}"`);
    names.add(p.name);
  }

  const emit: (event: TelemetryEvent) => void = options.onEvent ?? (() => {});
  const now = options.now ?? Date.now;
  const rng = options.rng ?? Math.random;
  const maxRetries = Math.max(0, options.maxRetries ?? DEFAULT_MAX_RETRIES);
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? DEFAULT_BASE_DELAY_MS);
  const maxDelayMs = Math.max(0, options.maxDelayMs ?? DEFAULT_MAX_DELAY_MS);

  const breakers = new Map<string, CircuitBreaker>();
  for (const p of providers) {
    breakers.set(
      p.name,
      new CircuitBreaker({
        failureThreshold: options.failureThreshold ?? DEFAULT_FAILURE_THRESHOLD,
        cooldownMs: options.cooldownMs ?? DEFAULT_COOLDOWN_MS,
        windowMs: options.windowMs ?? DEFAULT_WINDOW_MS,
        now,
        onOpen: () => emit({ type: "open", provider: p.name, attempt: 0 }),
        onClose: () => emit({ type: "close", provider: p.name, attempt: 0 }),
      }),
    );
  }

  return {
    providerNames: providers.map((p) => p.name),

    state(): Record<string, BreakerSnapshot> {
      const out: Record<string, BreakerSnapshot> = {};
      for (const [name, breaker] of breakers) {
        out[name] = breaker.snapshot();
      }
      return out;
    },

    async call<T = unknown>(): Promise<T> {
      let lastError: LLMRateLimitError | null = null;

      for (const provider of providers) {
        if (options.signal?.aborted) {
          throw new LLMRateLimitError("aborted", provider.name, `aborted before calling provider "${provider.name}"`, {
            retriable: false,
          });
        }
        const breaker = breakers.get(provider.name) as CircuitBreaker;

        // Circuit-breaker check BEFORE spending an attempt on this provider.
        if (!breaker.beforeAttempt()) {
          emit({ type: "fallback", provider: provider.name, attempt: 0, error_code: "breaker_open" });
          continue;
        }

        // Per-provider retry loop via withBackoff. Every failed attempt that is
        // quota-ish feeds the breaker (retry events) plus the final throw below.
        const runEvent = (event: TelemetryEvent): void => {
          if (event.type === "retry" && isCapacityCode(event.error_code)) {
            breaker.recordFailure();
          }
          emit(event);
        };

        try {
          const value = (await withBackoff(provider.call, {
            provider: provider.name,
            maxRetries,
            baseDelayMs,
            maxDelayMs,
            signal: options.signal,
            onEvent: runEvent,
            rng,
          })) as T;
          breaker.recordSuccess();
          return value;
        } catch (err) {
          const { code, retriable } = classifyError(err);
          const normalized =
            err instanceof LLMRateLimitError
              ? err
              : new LLMRateLimitError(code, provider.name, undefined, { retriable });
          lastError = normalized;
          if (normalized.code === "aborted") {
            throw normalized; // aborts are not provider failures — stop the whole chain
          }
          if (isCapacityCode(normalized.code)) {
            breaker.recordFailure(); // the final failed attempt of this run
          }
          emit({ type: "fallback", provider: provider.name, attempt: 0, error_code: normalized.code });
          continue;
        }
      }

      emit({
        type: "exhausted",
        provider: lastError?.provider ?? "none",
        attempt: 0,
        error_code: lastError?.code ?? "unknown",
      });
      throw new LLMRateLimitError(
        "exhausted",
        lastError?.provider ?? "none",
        `all ${providers.length} provider(s) failed — last: provider "${lastError?.provider ?? "none"}" code=${lastError?.code ?? "unknown"}`,
        { retriable: false },
      );
    },
  };
}

export { jitterDelayMs };
