/**
 * @llmratelimit/sdk — community-tracked rate-limit awareness for LLM providers.
 *
 * DESIGN GUARANTEE: this SDK handles provider NAMES, error CODES and timings.
 * It never asks for, stores, logs, or transmits API keys — keys live exclusively
 * in YOUR `call` closures. All emitted events and thrown errors are sanitized
 * (no headers, no key material, no raw error bodies).
 */

export { withBackoff, jitterDelayMs } from "./backoff";
export { createClient, type LLMRateLimitClient } from "./client";
export { CircuitBreaker, type CircuitBreakerOptions } from "./circuit";
export { LLMRateLimitError, isRetriableCode } from "./errors";
export { classifyError, extractRetryAfterMs, extractStatus } from "./classify";
export { fetchLimits, clearLimitsCache, DEFAULT_LIMITS_BASE_URL } from "./limits";

export type {
  ErrorCode,
  TelemetryEvent,
  RetryEvent,
  BreakerStatus,
  BreakerSnapshot,
  WithBackoffOptions,
  ClientOptions,
  ProviderConfig,
  LimitsEntry,
  FetchLimitsOptions,
} from "./types";
