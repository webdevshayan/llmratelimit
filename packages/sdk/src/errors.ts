import type { ErrorCode } from "./types";

const RETRIABLE_CODES: ReadonlySet<ErrorCode> = new Set(["rate_limited", "quota", "network"]);

export function isRetriableCode(code: ErrorCode): boolean {
  return RETRIABLE_CODES.has(code);
}

/**
 * Typed error with coarse code, provider name and retriability.
 *
 * SECURITY DESIGN: the message is constructed from the code + provider name +
 * attempt count ONLY. Raw error messages/headers/bodies from your `call`
 * closures are deliberately NOT propagated (they can echo key material), so
 * throwing or logging this error is always safe. Diagnose deeper failures
 * inside your own closure or via error_code telemetry.
 */
export class LLMRateLimitError extends Error {
  readonly code: ErrorCode;
  readonly provider: string;
  readonly retriable: boolean;

  constructor(code: ErrorCode, provider: string, message?: string, options?: { retriable?: boolean }) {
    super(message ?? `provider "${provider}" failed (code=${code})`);
    this.name = "LLMRateLimitError";
    this.code = code;
    this.provider = provider;
    this.retriable = options?.retriable ?? isRetriableCode(code);
  }
}
