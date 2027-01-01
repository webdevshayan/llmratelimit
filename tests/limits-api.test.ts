import { beforeAll, describe, expect, it } from "vitest";

import { GET } from "../src/app/api/limits/route";
import { LimitsEntrySchema, LimitsListSchema } from "../src/lib/schemas";
import { bootstrapTestDb } from "./helpers";

function get(path: string, ip: string): Promise<Response> {
  return GET(new Request(`http://test.local${path}`, { headers: { "x-forwarded-for": ip } }));
}

beforeAll(async () => {
  await bootstrapTestDb();
});

describe("GET /api/limits", () => {
  it("returns all providers matching the zod schema exactly", async () => {
    const res = await get("/api/limits", "10.1.1.1");
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    const parsed = LimitsListSchema.safeParse(body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.count).toBe(parsed.data.providers.length);
      expect(parsed.data.count).toBeGreaterThanOrEqual(8);
      const names = parsed.data.providers.map((p) => p.provider);
      expect(names).toContain("gemini");
      expect(names).toContain("openai");
    }
    // exact key set of each entry
    const list = body as { providers: Record<string, unknown>[] };
    const expectedKeys = ["daily_cap", "fetched_from_db", "label", "notes", "provider", "reset_window", "rpm", "source_url", "tpm", "verified_at"];
    for (const entry of list.providers) {
      expect(Object.keys(entry).sort()).toEqual(expectedKeys);
    }
  });

  it("?provider=X filters to a single entry", async () => {
    const res = await get("/api/limits?provider=gemini", "10.1.1.2");
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    const parsed = LimitsEntrySchema.safeParse(body);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.provider).toBe("gemini");
      expect(parsed.data.rpm).toBe(10); // from data/providers.json seed
      expect(parsed.data.tpm).toBe(250000);
      expect(parsed.data.daily_cap).toBe(250);
      expect(parsed.data.verified_at).toBeNull(); // never fabricated
      expect(parsed.data.fetched_from_db).toBe(true);
    }
    expect((body as { source_url?: string }).source_url).toContain("ai.google.dev");
  });

  it("returns a JSON 404 for unknown providers", async () => {
    const res = await get("/api/limits?provider=no-such-provider", "10.1.1.3");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("not_found");
  });

  it("blocks after 60 requests/min per IP (honest in-memory bucket)", async () => {
    const ip = "192.0.2.77";
    for (let i = 0; i < 60; i++) {
      const res = await get("/api/limits", ip);
      expect(res.status).toBe(200);
    }
    const blocked = await get("/api/limits", ip);
    expect(blocked.status).toBe(429);
    const body = (await blocked.json()) as { error: string; retry_after_sec: number };
    expect(body.error).toBe("rate_limited");
    expect(body.retry_after_sec).toBeGreaterThanOrEqual(1);

    // a different IP is unaffected
    const other = await get("/api/limits", "192.0.2.78");
    expect(other.status).toBe(200);
  });
});
