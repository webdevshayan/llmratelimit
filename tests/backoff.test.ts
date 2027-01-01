import { describe, expect, it, vi } from "vitest";

import { withBackoff } from "../packages/sdk/src";
import { LLMRateLimitError } from "../packages/sdk/src";
import { constantRng, FAKE_KEY, make429 } from "./helpers";
import type { TelemetryEvent } from "../packages/sdk/src";

function collector() {
  const events: TelemetryEvent[] = [];
  const onEvent = (e: TelemetryEvent) => events.push(e);
  return { events, onEvent };
}

describe("withBackoff — exponential growth + full jitter bounds", () => {
  it("grows exponentially with deterministic rng (rng=0.5)", async () => {
    const { events, onEvent } = collector();
    const fn = vi.fn(async () => {
      throw make429();
    });
    await expect(
      withBackoff(fn, { provider: "test", maxRetries: 3, baseDelayMs: 10, maxDelayMs: 10_000, rng: constantRng(0.5), onEvent }),
    ).rejects.toBeInstanceOf(LLMRateLimitError);

    const delays = events.filter((e) => e.type === "retry").map((e) => e.delayMs);
    // jitter = 0.5 * min(max, base * 2^(attempt-1)) → 5, 10, 20
    expect(delays).toEqual([5, 10, 20]);
    expect(fn).toHaveBeenCalledTimes(4); // 1 initial + 3 retries
  });

  it("never exceeds the jitter cap min(maxDelayMs, base * 2^(attempt-1)) and stays >= 0", async () => {
    const { events, onEvent } = collector();
    const fn = vi.fn(async () => {
      throw make429();
    });
    // rng ≈ 1 → delays hug the cap; base 10, maxDelay 40 → caps 10, 20, 40, 40
    await expect(
      withBackoff(fn, { provider: "test", maxRetries: 3, baseDelayMs: 10, maxDelayMs: 40, rng: constantRng(0.9999), onEvent }),
    ).rejects.toBeInstanceOf(LLMRateLimitError);

    const caps = [10, 20, 40];
    const delays = events.filter((e) => e.type === "retry").map((e) => e.delayMs as number);
    delays.forEach((d, i) => {
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(caps[i]);
    });
    expect(delays[2]).toBe(40); // cap reached and clipped by maxDelayMs
  });

  it("rng near 0 → near-zero delays (full jitter lower bound)", async () => {
    const { events, onEvent } = collector();
    await expect(
      withBackoff(
        async () => {
          throw make429();
        },
        { provider: "test", maxRetries: 2, baseDelayMs: 1000, maxDelayMs: 10_000, rng: constantRng(0.001), onEvent },
      ),
    ).rejects.toBeInstanceOf(LLMRateLimitError);
    const delays = events.filter((e) => e.type === "retry").map((e) => e.delayMs as number);
    expect(delays[0]).toBeLessThanOrEqual(2);
    expect(delays[1]).toBeLessThanOrEqual(3);
  });
});

describe("withBackoff — Retry-After honored", () => {
  it("uses the exact Retry-After header value (seconds → ms) instead of jitter", async () => {
    const { events, onEvent } = collector();
    const err: Error & { status?: number; headers?: Headers } = new Error("slow down");
    err.status = 429;
    err.headers = new Headers({ "retry-after": "0.4" });
    await expect(
      withBackoff(
        async () => {
          throw err;
        },
        { provider: "test", maxRetries: 1, baseDelayMs: 5, maxDelayMs: 10, rng: constantRng(0.5), onEvent },
      ),
    ).rejects.toBeInstanceOf(LLMRateLimitError);
    const retry = events.find((e) => e.type === "retry");
    expect(retry?.delayMs).toBe(400);
  });

  it("honors Retry-After behaviorally (waits at least that long)", async () => {
    const start = Date.now();
    let calls = 0;
    await expect(
      withBackoff(
        async () => {
          calls += 1;
          if (calls === 1) {
            const err: Error & { status?: number; headers?: Record<string, string> } = new Error("429");
            err.status = 429;
            err.headers = { "retry-after": "0.05" }; // 50ms
            throw err;
          }
          return "ok";
        },
        { provider: "test", maxRetries: 2, baseDelayMs: 1, maxDelayMs: 5, rng: constantRng(0.0) },
      ),
    ).resolves.toBe("ok");
    expect(Date.now() - start).toBeGreaterThanOrEqual(50);
  });

  it("honors retryAfterMs even when it exceeds maxDelayMs", async () => {
    const { events, onEvent } = collector();
    const err: Error & { status?: number; retryAfterMs?: number } = new Error("429");
    err.status = 429;
    err.retryAfterMs = 1500;
    await expect(
      withBackoff(
        async () => {
          throw err;
        },
        { provider: "test", maxRetries: 1, baseDelayMs: 5, maxDelayMs: 10, rng: constantRng(0.5), onEvent },
      ),
    ).rejects.toBeInstanceOf(LLMRateLimitError);
    expect(events.find((e) => e.type === "retry")?.delayMs).toBe(1500);
  });
});

describe("withBackoff — retries, abort and redaction", () => {
  it("respects maxRetries=0 (single attempt, no retries)", async () => {
    const { events, onEvent } = collector();
    const fn = vi.fn(async () => {
      throw make429();
    });
    await expect(withBackoff(fn, { provider: "test", maxRetries: 0, baseDelayMs: 1, onEvent })).rejects.toBeInstanceOf(
      LLMRateLimitError,
    );
    expect(fn).toHaveBeenCalledTimes(1);
    expect(events.filter((e) => e.type === "retry")).toHaveLength(0);
  });

  it("does not retry non-retriable (unknown) errors", async () => {
    const { events, onEvent } = collector();
    const fn = vi.fn(async () => {
      const err: Error & { status?: number } = new Error(`bad request with ${FAKE_KEY}`);
      err.status = 400;
      throw err;
    });
    await expect(withBackoff(fn, { provider: "test", maxRetries: 5, baseDelayMs: 1, onEvent })).rejects.toMatchObject({
      code: "unknown",
      retriable: false,
    });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("succeeds after retries and emits a success event with the winning attempt", async () => {
    const { events, onEvent } = collector();
    let calls = 0;
    const result = await withBackoff(
      async () => {
        calls += 1;
        if (calls < 3) throw make429("0.001");
        return "payload";
      },
      { provider: "test", maxRetries: 3, baseDelayMs: 1, maxDelayMs: 2, onEvent },
    );
    expect(result).toBe("payload");
    const success = events.find((e) => e.type === "success");
    expect(success).toMatchObject({ type: "success", provider: "test", attempt: 3 });
  });

  it("rejects immediately when the signal is pre-aborted (fn never called)", async () => {
    const controller = new AbortController();
    controller.abort();
    const fn = vi.fn(async () => "never");
    await expect(withBackoff(fn, { provider: "test", maxRetries: 3, signal: controller.signal })).rejects.toMatchObject({
      code: "aborted",
      retriable: false,
    });
    expect(fn).not.toHaveBeenCalled();
  });

  it("abort cancels mid-backoff-wait", async () => {
    const controller = new AbortController();
    const start = Date.now();
    setTimeout(() => controller.abort(), 30);
    await expect(
      withBackoff(
        async () => {
          const err: Error & { status?: number; retryAfterMs?: number } = new Error("429");
          err.status = 429;
          err.retryAfterMs = 5000; // would wait 5s without abort
          throw err;
        },
        { provider: "test", maxRetries: 3, signal: controller.signal },
      ),
    ).rejects.toMatchObject({ code: "aborted" });
    expect(Date.now() - start).toBeLessThan(2000);
  });

  it("onRetry events have the structured shape and contain NO key material", async () => {
    const retries: unknown[] = [];
    const { events, onEvent } = collector();
    await expect(
      withBackoff(
        async () => {
          throw make429("0.001"); // message contains FAKE_KEY
        },
        {
          provider: "groq",
          maxRetries: 2,
          baseDelayMs: 1,
          maxDelayMs: 2,
          rng: constantRng(0.5),
          onEvent,
          onRetry: (e) => retries.push(e),
        },
      ),
    ).rejects.toBeInstanceOf(LLMRateLimitError);

    expect(retries.length).toBe(2);
    for (const r of retries as TelemetryEvent[]) {
      expect(Object.keys(r).sort()).toEqual(["attempt", "delayMs", "error_code", "provider", "type"]);
      expect(r.type).toBe("retry");
      expect(r.provider).toBe("groq");
      expect(r.error_code).toBe("rate_limited");
      expect(typeof r.delayMs).toBe("number");
    }
    const serialized = JSON.stringify({ retries, events });
    expect(serialized).not.toContain(FAKE_KEY);
    expect(serialized).not.toContain("sk-FAKE");
  });

  it("thrown error messages are sanitized (no raw error text, no key material)", async () => {
    await expect(
      withBackoff(
        async () => {
          throw make429(); // raw message contains FAKE_KEY
        },
        { provider: "test", maxRetries: 0 },
      ),
    ).rejects.toSatisfy((e: LLMRateLimitError) => {
      expect(e.message).not.toContain(FAKE_KEY);
      expect(e.message).toContain('provider "test"');
      expect(e.message).toContain("code=rate_limited");
      return true;
    });
  });
});
