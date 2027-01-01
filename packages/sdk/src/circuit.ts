import type { BreakerSnapshot, BreakerStatus } from "./types";

export interface CircuitBreakerOptions {
  /** Consecutive capacity failures within windowMs that trip the breaker. Default 3. */
  failureThreshold?: number;
  /** Open → half-open probe delay in ms. Default 30_000. */
  cooldownMs?: number;
  /** Rolling window in ms; a failure older than this resets the consecutive streak. Default 60_000. */
  windowMs?: number;
  /** Injectable clock (ms). Default Date.now. */
  now?: () => number;
  /** Fired when the breaker trips to open. */
  onOpen?: () => void;
  /** Fired when a probe (or normal call) succeeds and the breaker closes. */
  onClose?: () => void;
}

/**
 * Per-provider circuit breaker: closed → open (N consecutive capacity failures
 * within windowMs) → half-open (single probe after cooldownMs) → closed.
 *
 * "Capacity failures" are rate_limited and quota errors — the client only feeds
 * those in. Non-capacity errors (network/unknown/aborted) neither advance nor
 * reset the streak.
 */
export class CircuitBreaker {
  private state: BreakerStatus = "closed";
  private consecutiveFailures = 0;
  private lastFailureAt: number | null = null;
  private openedAt: number | null = null;
  private probeInFlight = false;

  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly onOpen?: () => void;
  private readonly onClose?: () => void;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = Math.max(1, options.failureThreshold ?? 3);
    this.cooldownMs = Math.max(0, options.cooldownMs ?? 30_000);
    this.windowMs = Math.max(1, options.windowMs ?? 60_000);
    this.now = options.now ?? Date.now;
    this.onOpen = options.onOpen;
    this.onClose = options.onClose;
  }

  /** Gate one attempt. Returns false when blocked; marks half-open probes in flight. */
  beforeAttempt(): boolean {
    if (this.state === "closed") return true;
    const t = this.now();
    if (this.state === "open" && this.openedAt !== null && t - this.openedAt >= this.cooldownMs) {
      this.state = "half-open";
      this.probeInFlight = false;
    }
    if (this.state === "half-open") {
      if (this.probeInFlight) return false; // one probe at a time
      this.probeInFlight = true;
      return true;
    }
    return false; // open, still cooling down
  }

  recordSuccess(): void {
    const wasOpen = this.state !== "closed";
    this.state = "closed";
    this.consecutiveFailures = 0;
    this.lastFailureAt = null;
    this.openedAt = null;
    this.probeInFlight = false;
    if (wasOpen) this.onClose?.();
  }

  /** Feed one capacity failure (rate_limited | quota). */
  recordFailure(): void {
    this.probeInFlight = false;
    const t = this.now();
    if (this.state === "half-open") {
      this.trip(t);
      return;
    }
    if (this.lastFailureAt !== null && t - this.lastFailureAt > this.windowMs) {
      this.consecutiveFailures = 0; // stale streak — window expired
    }
    this.consecutiveFailures += 1;
    this.lastFailureAt = t;
    if (this.consecutiveFailures >= this.failureThreshold) {
      this.trip(t);
    }
  }

  private trip(t: number): void {
    this.state = "open";
    this.openedAt = t;
    this.onOpen?.();
  }

  snapshot(): BreakerSnapshot {
    return {
      state: this.state,
      consecutiveFailures: this.consecutiveFailures,
      openedAt: this.openedAt,
    };
  }

  /** Reset to closed (tests / manual ops). */
  reset(): void {
    this.state = "closed";
    this.consecutiveFailures = 0;
    this.lastFailureAt = null;
    this.openedAt = null;
    this.probeInFlight = false;
  }
}
