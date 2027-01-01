import { LLMRateLimitError } from "./errors";
import type { FetchLimitsOptions, LimitsEntry } from "./types";

/**
 * Optional limits snapshot fetcher against the public /api/limits endpoint of
 * an LLMRateLimit dashboard. No auth, no keys — by design. Results are cached
 * in-memory per baseUrl for ttlMs (default 5 minutes).
 */

export const DEFAULT_LIMITS_BASE_URL = "https://llmratelimit.vercel.app";
const DEFAULT_TTL_MS = 300_000;

const cache = new Map<string, { at: number; data: LimitsEntry[] }>();

/** Test/ops hook: drop the in-memory limits cache. */
export function clearLimitsCache(): void {
  cache.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function numOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function strOrNull(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function shapeError(): LLMRateLimitError {
  return new LLMRateLimitError(
    "unknown",
    "limits-api",
    "limits response had an unexpected shape (expected { providers: [{ provider, rpm, … }] })",
    { retriable: false },
  );
}

function validateEntries(payload: unknown): LimitsEntry[] {
  if (!isRecord(payload) || !Array.isArray(payload.providers)) throw shapeError();
  return payload.providers.map((item) => {
    if (!isRecord(item) || typeof item.provider !== "string") throw shapeError();
    return {
      provider: item.provider,
      label: strOrNull(item.label),
      rpm: numOrNull(item.rpm),
      tpm: numOrNull(item.tpm),
      daily_cap: numOrNull(item.daily_cap),
      reset_window: strOrNull(item.reset_window),
      notes: strOrNull(item.notes),
      source_url: strOrNull(item.source_url),
      verified_at: strOrNull(item.verified_at),
    };
  });
}

export async function fetchLimits(options: FetchLimitsOptions = {}): Promise<LimitsEntry[]> {
  const baseUrl = (options.baseUrl ?? DEFAULT_LIMITS_BASE_URL).replace(/\/+$/, "");
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? Date.now;
  const ttlMs = Math.max(0, options.ttlMs ?? DEFAULT_TTL_MS);

  const cached = cache.get(baseUrl);
  if (cached && now() - cached.at < ttlMs) {
    return cached.data;
  }

  let payload: unknown;
  try {
    const res = await fetchImpl(`${baseUrl}/api/limits`, {
      headers: { accept: "application/json" },
      signal: options.signal,
    });
    if (res.status === 429) {
      throw new LLMRateLimitError("rate_limited", "limits-api", "limits endpoint is rate limited (60 req/min per IP) — retry later", {
        retriable: true,
      });
    }
    if (!res.ok) {
      throw new LLMRateLimitError("network", "limits-api", `limits endpoint returned HTTP ${res.status}`, { retriable: true });
    }
    payload = await res.json();
  } catch (err) {
    if (err instanceof LLMRateLimitError) throw err;
    // Deliberately NOT embedding the raw error text — it can carry arbitrary content.
    throw new LLMRateLimitError(
      "network",
      "limits-api",
      `could not fetch limits from ${baseUrl} (public endpoint, no auth — check baseUrl/network)`,
    );
  }

  const entries = validateEntries(payload);
  cache.set(baseUrl, { at: now(), data: entries });
  return entries;
}
