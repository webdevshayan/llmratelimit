import { describe, expect, it } from "vitest";

import { CircuitBreaker } from "../packages/sdk/src";

function makeClock() {
  let t = 0;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe("CircuitBreaker", () => {
  it("opens after the failure threshold, blocks attempts, and resets on success", () => {
    const clock = makeClock();
    const opened: number[] = [];
    const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 1_000, windowMs: 60_000, now: clock.now, onOpen: () => opened.push(1) });

    expect(breaker.beforeAttempt()).toBe(true);
    breaker.recordFailure();
    expect(breaker.snapshot()).toMatchObject({ state: "closed", consecutiveFailures: 1 });

    expect(breaker.beforeAttempt()).toBe(true);
    breaker.recordFailure();
    expect(breaker.beforeAttempt()).toBe(true); // still closed at 2 failures

    breaker.recordFailure(); // 3rd → open
    expect(breaker.snapshot().state).toBe("open");
    expect(breaker.snapshot().consecutiveFailures).toBe(3);
    expect(opened).toHaveLength(1);
    expect(breaker.beforeAttempt()).toBe(false); // blocked while cooling down

    breaker.recordSuccess();
    expect(breaker.snapshot()).toMatchObject({ state: "closed", consecutiveFailures: 0, openedAt: null });
    expect(breaker.beforeAttempt()).toBe(true);
  });

  it("half-opens after the cooldown (injectable clock), allows one probe, closes on success", () => {
    const clock = makeClock();
    const events: string[] = [];
    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      cooldownMs: 5_000,
      windowMs: 60_000,
      now: clock.now,
      onOpen: () => events.push("open"),
      onClose: () => events.push("close"),
    });

    breaker.recordFailure();
    breaker.recordFailure();
    expect(breaker.snapshot().state).toBe("open");

    clock.advance(4_999);
    expect(breaker.beforeAttempt()).toBe(false); // still cooling down

    clock.advance(1); // cooldown elapsed
    expect(breaker.beforeAttempt()).toBe(true); // probe allowed
    expect(breaker.snapshot().state).toBe("half-open");
    expect(breaker.beforeAttempt()).toBe(false); // one probe at a time

    breaker.recordSuccess();
    expect(breaker.snapshot().state).toBe("closed");
    expect(events).toEqual(["open", "close"]);
  });

  it("re-opens when the half-open probe fails", () => {
    const clock = makeClock();
    let opens = 0;
    const breaker = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 100, windowMs: 60_000, now: clock.now, onOpen: () => (opens += 1) });

    breaker.recordFailure();
    expect(breaker.snapshot().state).toBe("open");

    clock.advance(100);
    expect(breaker.beforeAttempt()).toBe(true); // probe
    breaker.recordFailure(); // probe failed → back to open
    expect(breaker.snapshot().state).toBe("open");
    expect(breaker.beforeAttempt()).toBe(false);
    expect(opens).toBe(2);
  });

  it("resets the consecutive-failure streak when failures fall outside the window", () => {
    const clock = makeClock();
    const breaker = new CircuitBreaker({ failureThreshold: 3, cooldownMs: 1_000, windowMs: 1_000, now: clock.now });

    breaker.recordFailure();
    breaker.recordFailure();
    clock.advance(1_001); // outside windowMs → streak resets on next failure
    breaker.recordFailure();
    expect(breaker.snapshot()).toMatchObject({ state: "closed", consecutiveFailures: 1 });
  });

  it("isolates state per breaker instance (per-provider isolation)", () => {
    const clock = makeClock();
    const a = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 10_000, windowMs: 60_000, now: clock.now });
    const b = new CircuitBreaker({ failureThreshold: 1, cooldownMs: 10_000, windowMs: 60_000, now: clock.now });

    a.recordFailure();
    expect(a.snapshot().state).toBe("open");
    expect(b.snapshot().state).toBe("closed");
    expect(b.beforeAttempt()).toBe(true);
  });
});
