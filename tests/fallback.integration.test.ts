import { describe, expect, it } from "vitest";

import { createClient, LLMRateLimitError } from "../packages/sdk/src";
import type { TelemetryEvent } from "../packages/sdk/src";
import { constantRng, FAKE_KEY, make429 } from "./helpers";

/**
 * SDK against mock providers. Every mock closure "holds" FAKE_KEY (as real user
 * closures would hold real keys) and every failure message embeds it — the test
 * asserts that key material NEVER surfaces in emitted events or thrown errors.
 */

const ALLOWED_ERROR_CODES = new Set([
  "rate_limited",
  "quota",
  "network",
  "aborted",
  "breaker_open",
  "exhausted",
  "unknown",
]);

function assertEventsAreClean(events: TelemetryEvent[], providerNames: string[]): void {
  const serialized = JSON.stringify(events);
  expect(serialized).not.toContain(FAKE_KEY);
  expect(serialized).not.toContain("sk-FAKE");
  for (const event of events) {
    expect(providerNames).toContain(event.provider);
    expect(event.error_code === undefined || ALLOWED_ERROR_CODES.has(event.error_code)).toBe(true);
    if (event.delayMs !== undefined) expect(typeof event.delayMs).toBe("number");
    expect(typeof event.attempt).toBe("number");
  }
}

describe("client fallback chain (integration)", () => {
  it("retries A on 429 → falls back to B → B succeeds after one retry", async () => {
    const events: TelemetryEvent[] = [];
    let aCalls = 0;
    let bCalls = 0;

    const client = createClient({
      providers: [
        {
          name: "a",
          call: async () => {
            aCalls += 1;
            throw make429("0.001"); // always 429, Retry-After 1ms, message embeds FAKE_KEY
          },
        },
        {
          name: "b",
          call: async () => {
            bCalls += 1;
            if (bCalls === 1) throw make429("0.001"); // 429 once, then success
            return { ok: true, from: "b" };
          },
        },
      ],
      maxRetries: 2,
      baseDelayMs: 1,
      maxDelayMs: 5,
      failureThreshold: 3,
      cooldownMs: 60_000,
      windowMs: 60_000,
      rng: constantRng(0.5),
      onEvent: (e) => events.push(e),
    });

    const result = (await client.call()) as { ok: boolean; from: string };
    expect(result).toEqual({ ok: true, from: "b" });

    // A was attempted 3 times (1 + 2 retries), all 429 → retry events fired on A
    expect(aCalls).toBe(3);
    const aRetries = events.filter((e) => e.type === "retry" && e.provider === "a");
    expect(aRetries.length).toBe(2);
    expect(aRetries.every((e) => e.error_code === "rate_limited")).toBe(true);

    // Fallback happened: leaving A, arriving at B
    expect(events.some((e) => e.type === "fallback" && e.provider === "a" && e.error_code === "rate_limited")).toBe(true);
    expect(events.some((e) => e.type === "attempt" && e.provider === "b")).toBe(true);

    // B retried once, then succeeded
    expect(bCalls).toBe(2);
    const success = events.find((e) => e.type === "success");
    expect(success).toMatchObject({ type: "success", provider: "b", attempt: 2 });

    assertEventsAreClean(events, ["a", "b"]);
  });

  it("opens A's breaker after the failure threshold and skips it (breaker_open) on later calls", async () => {
    const events: TelemetryEvent[] = [];
    let aCalls = 0;
    let bCalls = 0;

    const client = createClient({
      providers: [
        {
          name: "a",
          call: async () => {
            aCalls += 1;
            throw make429("0.001");
          },
        },
        {
          name: "b",
          call: async () => {
            bCalls += 1;
            return { ok: true };
          },
        },
      ],
      maxRetries: 2,
      baseDelayMs: 1,
      maxDelayMs: 2,
      failureThreshold: 3,
      cooldownMs: 60_000, // long — breaker stays open for the whole test
      windowMs: 60_000,
      rng: constantRng(0.5),
      onEvent: (e) => events.push(e),
    });

    // Run 1: A fails 3 attempts (2 retries + final) → 3 capacity failures → breaker opens
    await client.call();
    expect(client.state().a.state).toBe("open");
    expect(client.state().b.state).toBe("closed"); // per-provider isolation
    const callsAfterRun1 = aCalls;
    expect(callsAfterRun1).toBe(3);

    events.length = 0;
    // Run 2: A is skipped entirely (breaker_open), B serves directly
    const result = (await client.call()) as { ok: boolean };
    expect(result).toEqual({ ok: true });
    expect(aCalls).toBe(callsAfterRun1); // A untouched — breaker blocked it
    expect(bCalls).toBe(2); // once in run 1, once in run 2
    const skipped = events.find((e) => e.type === "fallback" && e.provider === "a" && e.error_code === "breaker_open");
    expect(skipped).toBeDefined();
    expect(events.some((e) => e.type === "success" && e.provider === "b")).toBe(true);

    assertEventsAreClean(events, ["a", "b"]);
  });

  it("throws an exhausted error with a sanitized message when all providers fail", async () => {
    const events: TelemetryEvent[] = [];

    const client = createClient({
      providers: [
        { name: "a", call: async () => { throw make429(); } },
        { name: "c", call: async () => { throw make429(); } },
      ],
      maxRetries: 1, // 2 failed attempts per run
      baseDelayMs: 1,
      maxDelayMs: 2,
      failureThreshold: 100, // keep breakers closed for this test
      windowMs: 60_000,
      rng: constantRng(0.5),
      onEvent: (e) => events.push(e),
    });

    await expect(client.call()).rejects.toSatisfy((err: LLMRateLimitError) => {
      expect(err).toBeInstanceOf(LLMRateLimitError);
      expect(err.code).toBe("exhausted");
      expect(err.retriable).toBe(false);
      expect(err.message).toContain('provider "c"'); // names the last-failing provider
      expect(err.message).toContain("code=rate_limited");
      expect(err.message).not.toContain(FAKE_KEY); // seeded into every mock failure message
      return true;
    });

    expect(events.some((e) => e.type === "exhausted")).toBe(true);
    assertEventsAreClean(events, ["a", "c"]);
  });

  it("honors the abort signal across the chain", async () => {
    const controller = new AbortController();
    controller.abort();
    const client = createClient({
      providers: [{ name: "a", call: async () => "never" }],
      signal: controller.signal,
    });
    const fnCalls = await client.call().then(
      () => "resolved",
      (err: LLMRateLimitError) => {
        expect(err.code).toBe("aborted");
        return "rejected";
      },
    );
    expect(fnCalls).toBe("rejected");
  });
});
