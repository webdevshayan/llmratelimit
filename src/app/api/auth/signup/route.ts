import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";

import { getDb } from "@/db";
import { users } from "@/db/schema";
import { hashPassword } from "@/lib/auth";
import { buildSessionSetCookie } from "@/lib/session";
import { jsonError, SignupSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

/** POST /api/auth/signup { email, password } → creates user, sets session cookie. */
export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "bad_request", "invalid JSON — Request body must be JSON: { email, password }.");
  }
  const parsed = SignupSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "bad_request", "invalid payload — Expected { email: string, password: string (min 8 chars) }.");
  }
  const { email, password } = parsed.data;
  const normalizedEmail = email.trim().toLowerCase();

  const db = getDb();
  const existing = (await db.select({ id: users.id }).from(users).where(eq(users.email, normalizedEmail)).limit(1))[0];
  if (existing) {
    return jsonError(409, "conflict", "email taken — An account with that email already exists. Try signing in.");
  }

  const id = randomUUID();
  const now = new Date().toISOString();
  await db.insert(users).values({
    id,
    email: normalizedEmail,
    passwordHash: hashPassword(password),
    createdAt: now,
  });

  return Response.json(
    { user: { id, email: normalizedEmail }, note: "Session cookie set (HttpOnly, HMAC-signed)." },
    { status: 201, headers: { "set-cookie": buildSessionSetCookie(id) } },
  );
}
