import { and, eq } from "drizzle-orm";

import { getDb } from "@/db";
import { providers, userKeys } from "@/db/schema";
import { encryptSecret, decryptSecret, maskKey } from "@/lib/crypto";
import { getUserIdFromRequest } from "@/lib/session";
import { AddKeySchema, jsonError } from "@/lib/schemas";

export const dynamic = "force-dynamic";

/**
 * /api/keys — stored user API keys for the /account dashboard.
 *
 * SECURITY DESIGN:
 *   - Every method requires a valid session cookie.
 *   - Keys are encrypted with AES-256-GCM (APP_ENCRYPTION_KEY) before storage.
 *     If the env is unset the POST fails with an honest 500 — keys are never
 *     stored in plaintext as a fallback.
 *   - GET/POST responses contain MASKED previews only (first 4 + last 4
 *     characters); the full plaintext never leaves the server after upload.
 *   - The SDK never touches this: users keep keys in their own closures.
 */

function unauthorized(): Response {
  return jsonError(401, "unauthorized", "not signed in — Sign in at /account before managing stored keys.");
}

export async function GET(req: Request): Promise<Response> {
  const userId = getUserIdFromRequest(req);
  if (!userId) return unauthorized();

  const db = getDb();
  const rows = await db.select().from(userKeys).where(eq(userKeys.userId, userId));
  const keys = rows
    .map((row) => {
      let preview = "••••••••";
      try {
        preview = maskKey(decryptSecret(row.keyEncrypted));
      } catch {
        // Wrong/rotated APP_ENCRYPTION_KEY — show an honest placeholder rather
        // than crashing or inventing a preview.
        preview = "[undecryptable — APP_ENCRYPTION_KEY changed?]";
      }
      return {
        id: row.id,
        provider: row.provider,
        preview,
        created_at: row.createdAt,
      };
    })
    .sort((a, b) => a.provider.localeCompare(b.provider));
  return Response.json({ count: keys.length, keys }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request): Promise<Response> {
  const userId = getUserIdFromRequest(req);
  if (!userId) return unauthorized();

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "bad_request", "invalid JSON — Request body must be JSON: { provider, key }.");
  }
  const parsed = AddKeySchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(400, "bad_request", "invalid payload — Expected { provider: string, key: string (min length 1) }.");
  }
  const { provider, key } = parsed.data;

  const db = getDb();
  const known = (await db.select().from(providers).where(eq(providers.name, provider.trim().toLowerCase())).limit(1))[0];
  if (!known) {
    return jsonError(400, "bad_request", `unknown provider — Provider '${provider}' is not tracked. GET /api/limits lists tracked providers.`);
  }

  let encrypted: string;
  try {
    encrypted = encryptSecret(key);
  } catch (err) {
    const message = err instanceof Error ? err.message : "encryption unavailable";
    // Honest failure: APP_ENCRYPTION_KEY unset/invalid → 500, not silent plaintext.
    return jsonError(500, "server_not_configured", `encryption unavailable — ${message}`);
  }

  const now = new Date().toISOString();
  const inserted = await db
    .insert(userKeys)
    .values({ userId, provider: known.name, keyEncrypted: encrypted, createdAt: now })
    .returning({ id: userKeys.id, createdAt: userKeys.createdAt });

  return Response.json(
    {
      id: inserted[0]?.id,
      provider: known.name,
      preview: maskKey(key),
      created_at: now,
      note: "Stored encrypted (AES-256-GCM). The full key is never returned by this API — only this masked preview.",
    },
    { status: 201 },
  );
}

export async function DELETE(req: Request): Promise<Response> {
  const userId = getUserIdFromRequest(req);
  if (!userId) return unauthorized();

  const idParam = new URL(req.url).searchParams.get("id");
  const id = Number(idParam);
  if (!idParam || !Number.isInteger(id) || id <= 0) {
    return jsonError(400, "bad_request", "invalid id — DELETE /api/keys?id=<numeric id>.");
  }

  const db = getDb();
  // Ownership check is part of the WHERE clause — users can only delete their own rows.
  const deleted = await db.delete(userKeys).where(and(eq(userKeys.id, id), eq(userKeys.userId, userId))).returning({ id: userKeys.id });
  if (deleted.length === 0) {
    return jsonError(404, "not_found", "key not found — No stored key with that id belongs to your account.");
  }
  return Response.json({ ok: true, deleted_id: deleted[0].id });
}
