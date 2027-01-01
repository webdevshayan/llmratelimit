import { cookies } from "next/headers";
import { eq } from "drizzle-orm";

import { getDb } from "@/db";
import { userKeys, users } from "@/db/schema";
import { decryptSecret, maskKey } from "@/lib/crypto";
import { getAllProviderEntries } from "@/lib/limits";
import { AuthForms } from "@/components/auth-forms";
import { KeyManager, SignOutButton, type StoredKeyPreview } from "@/components/key-manager";
import { parseSessionCookie, verifySession } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AccountPage() {
  const cookieStore = await cookies();
  const userId = verifySession(parseSessionCookie(cookieStore.get("llmrl_session")?.value));

  if (!userId) {
    return <AuthForms />;
  }

  let email = "unknown";
  let keys: StoredKeyPreview[] = [];
  let providers: string[] = [];
  let dbError: string | null = null;
  try {
    const db = getDb();
    const user = (await db.select().from(users).where(eq(users.id, userId)).limit(1))[0];
    email = user?.email ?? "unknown";
    const rows = await db.select().from(userKeys).where(eq(userKeys.userId, userId));
    keys = rows
      .map((row) => {
        let preview = "••••••••";
        try {
          preview = maskKey(decryptSecret(row.keyEncrypted));
        } catch {
          preview = "[undecryptable — APP_ENCRYPTION_KEY changed?]";
        }
        return { id: row.id, provider: row.provider, preview, created_at: row.createdAt };
      })
      .sort((a, b) => a.provider.localeCompare(b.provider));
    providers = (await getAllProviderEntries()).map((p) => p.provider);
  } catch (err) {
    dbError = err instanceof Error ? err.message : "unknown database error";
  }

  if (dbError) {
    return (
      <div className="card mx-auto mt-12 max-w-2xl p-10">
        <p className="micro-label">signed in · {email}</p>
        <h1 className="font-display mt-2 text-3xl font-bold">The key locker needs a database.</h1>
        <div className="rule-accent my-5" />
        <p className="text-sm" style={{ color: "var(--fg-soft)" }}>
          Showing nothing rather than pretending: <span className="font-mono-ui text-xs">{dbError}</span>
        </p>
      </div>
    );
  }

  return (
    <div className="pt-12">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="micro-label">signed in · {email}</p>
          <h1 className="font-display mt-2 text-5xl font-bold tracking-tight">Key locker.</h1>
          <div className="rule-accent my-5" />
        </div>
        <SignOutButton />
      </div>
      <KeyManager initialKeys={keys} providers={providers} />
      <p className="mt-8 text-sm" style={{ color: "var(--fg-soft)" }}>
        Reminder: the SDK never reads this locker. Keys stored here are for your own reference — encrypted at rest with
        AES-256-GCM, decrypted only server-side to render masked previews, never returned in full by any endpoint.
      </p>
    </div>
  );
}
