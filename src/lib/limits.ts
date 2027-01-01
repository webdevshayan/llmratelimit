import { eq } from "drizzle-orm";

import { getDb } from "@/db";
import { providers } from "@/db/schema";
import type { LimitsEntry } from "@/lib/schemas";

/**
 * Reads limit data from the providers table (seeded from data/providers.json —
 * the single source of truth, edited via PRs). Read-only: there is no API or
 * UI write path for limits.
 */
export async function getProviderEntry(name: string): Promise<LimitsEntry | null> {
  const db = getDb();
  const row = (await db.select().from(providers).where(eq(providers.name, name)).limit(1))[0];
  if (!row) return null;
  return rowToEntry(row);
}

export async function getAllProviderEntries(): Promise<LimitsEntry[]> {
  const db = getDb();
  const rows = await db.select().from(providers);
  return rows.map(rowToEntry).sort((a, b) => a.provider.localeCompare(b.provider));
}

function rowToEntry(row: typeof providers.$inferSelect): LimitsEntry {
  return {
    provider: row.name,
    label: row.label ?? null,
    rpm: row.rpm ?? null,
    tpm: row.tpm ?? null,
    daily_cap: row.dailyCap ?? null,
    reset_window: row.resetWindow ?? null,
    notes: row.notes ?? null,
    source_url: row.sourceUrl ?? null,
    verified_at: row.verifiedAt ?? null,
    fetched_from_db: true,
  };
}
