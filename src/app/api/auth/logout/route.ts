import { buildClearSessionSetCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

/** POST /api/auth/logout → clears the session cookie. */
export async function POST(): Promise<Response> {
  return Response.json({ ok: true }, { headers: { "set-cookie": buildClearSessionSetCookie() } });
}
