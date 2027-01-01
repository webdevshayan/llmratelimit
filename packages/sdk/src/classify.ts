import { LLMRateLimitError } from "./errors";
import type { ErrorCode } from "./types";

/**
 * Best-effort classification of unknown thrown values into coarse error codes.
 *
 * The SDK never propagates raw error text; classification only READS the error
 * to decide a code. Supported shapes:
 *   - LLMRateLimitError            → as-is
 *   - err.status / err.statusCode  → HTTP status mapping
 *   - err.response?.status         → wrapped fetch responses
 *   - AbortError / DOMException    → 'aborted'
 *   - message heuristics           → rate-limited / quota / network phrases
 * Anything else → 'unknown' (non-retriable).
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function extractStatus(err: unknown): number | null {
  if (!isRecord(err)) return null;
  const direct = err.status ?? err.statusCode;
  if (typeof direct === "number") return direct;
  if (isRecord(err.response)) {
    const nested = err.response.status;
    if (typeof nested === "number") return nested;
  }
  return null;
}

/**
 * Retry-After extraction. Accepts (in priority order):
 *   - err.headers: Headers-like with .get(name)
 *   - err.headers: plain object with a 'retry-after' key (value in seconds)
 *   - err.retryAfterMs (already in ms)
 *   - err.retryAfter (seconds)
 * Numeric seconds may be fractional (RFC allows decimal delays). HTTP-dates are
 * not parsed → returns null so the caller falls back to the jitter curve.
 */
export function extractRetryAfterMs(err: unknown): number | null {
  if (!isRecord(err)) return null;
  const headers = err.headers;
  if (headers && typeof (headers as { get?: unknown }).get === "function") {
    const v = (headers as { get: (n: string) => string | null }).get("retry-after");
    const ms = parseRetryAfterValue(v);
    if (ms !== null) return ms;
  } else if (isRecord(headers)) {
    for (const [name, value] of Object.entries(headers)) {
      if (name.toLowerCase() === "retry-after") {
        const ms = parseRetryAfterValue(typeof value === "string" ? value : null);
        if (ms !== null) return ms;
      }
    }
  }
  const directMs = err.retryAfterMs;
  if (typeof directMs === "number" && Number.isFinite(directMs) && directMs >= 0) {
    return directMs;
  }
  return parseRetryAfterValue(typeof err.retryAfter === "number" ? String(err.retryAfter) : null);
}

function parseRetryAfterValue(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const seconds = Number(value);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return Math.round(seconds * 1000);
}

const RATE_LIMITED_PATTERNS = /rate ?limit|too many requests|429/;
const QUOTA_PATTERNS = /quota|insufficient_credits|insufficient_quota|billing|usage cap|monthly limit/;
const NETWORK_PATTERNS = /fetch failed|network|econnrefused|econnreset|etimedout|enotfound|socket hang up|timeout/;

export function classifyError(err: unknown): { code: ErrorCode; retriable: boolean } {
  if (err instanceof LLMRateLimitError) {
    return { code: err.code, retriable: err.retriable };
  }
  if (isRecord(err) && (err.name === "AbortError" || err.name === "TimeoutError")) {
    return { code: "aborted", retriable: false };
  }
  const status = extractStatus(err);
  if (status !== null) {
    if (status === 429) return { code: "rate_limited", retriable: true };
    if (status === 402) return { code: "quota", retriable: true };
    if (status >= 500 && status <= 599) return { code: "network", retriable: true };
    return { code: "unknown", retriable: false };
  }
  const message = isRecord(err) && typeof err.message === "string" ? err.message.toLowerCase() : "";
  if (RATE_LIMITED_PATTERNS.test(message)) return { code: "rate_limited", retriable: true };
  if (QUOTA_PATTERNS.test(message)) return { code: "quota", retriable: true };
  if (NETWORK_PATTERNS.test(message)) return { code: "network", retriable: true };
  return { code: "unknown", retriable: false };
}
