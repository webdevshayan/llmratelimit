import { eq } from "drizzle-orm";

import { getDb } from "@/db";
import { users } from "@/db/schema";
import { verifyPassword } from "@/lib/auth";
import { buildSessionSetCookie } from "@/lib/session";
import { jsonError, LoginSchema } from "@/lib/schemas";
import { checkRateLimit, clientIpFromRequest } from "@/lib/ratelimit";
import { hashPassword } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Dummy scrypt hash so unknown emails cost the same as a real verify
 * (flattens the user-enumeration timing signal).
 */
const DUMMY_HASH = hashPassword("timing-flattening-dummy-value");

/** POST /api/auth/login { email, password } → verifies scrypt hash, sets session cookie. */
export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "bad_request", "invalid JSON — Request body must be JSON: { email, password }.");
  }
  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "bad_request", "invalid payload — Expected { email: string, password: string }.");
  }
  const email = parsed.data.email.trim().toLowerCase();

  const rl = checkRateLimit(clientIpFromRequest(req));
  if (!rl.allowed) {
    return jsonError(429, "rate_limited", "too many attempts — try again later.");
  }

  const db = getDb();
  const user = (await db.select().from(users).where(eq(users.email, email)).limit(1))[0];
  // Same generic message for unknown email and wrong password (no user enumeration).
  const invalid = jsonError(401, "unauthorized", "invalid credentials — Email or password is incorrect.");
  if (!user) {
    verifyPassword(parsed.data.password, DUMMY_HASH);
    return invalid;
  }
  if (!verifyPassword(parsed.data.password, user.passwordHash)) return invalid;

  return Response.json(
    { user: { id: user.id, email: user.email } },
    { headers: { "set-cookie": buildSessionSetCookie(user.id) } },
  );
}
