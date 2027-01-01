import { checkRateLimit, clientIpFromRequest } from "@/lib/ratelimit";
import { getAllProviderEntries, getProviderEntry } from "@/lib/limits";
import { jsonError } from "@/lib/schemas";

export const dynamic = "force-dynamic";

/**
 * GET /api/limits          → all providers, { count, providers: [...] }
 * GET /api/limits?provider=X → single entry or 404
 *
 * Public, read-only, no auth. Rate-limited per IP: 60 requests/minute via an
 * in-memory bucket (per-instance, resets on deploy — documented in README).
 */
export async function GET(req: Request): Promise<Response> {
  const ip = clientIpFromRequest(req);
  const rl = checkRateLimit(ip);
  if (!rl.allowed) {
    return jsonError(429, "rate_limited", `This public endpoint allows 60 requests per minute per IP. Retry after ${rl.retryAfterSec}s.`, {
      retry_after_sec: rl.retryAfterSec,
    });
  }

  const url = new URL(req.url);
  const requested = url.searchParams.get("provider");

  if (requested !== null) {
    const name = requested.trim().toLowerCase();
    const entry = await getProviderEntry(name);
    if (!entry) {
      return jsonError(404, "not_found", `No tracked provider named '${name}'. GET /api/limits lists all tracked providers.`);
    }
    return Response.json(entry, { headers: { "cache-control": "no-store" } });
  }

  const all = await getAllProviderEntries();
  return Response.json(
    { count: all.length, providers: all },
    { headers: { "cache-control": "no-store" } },
  );
}
