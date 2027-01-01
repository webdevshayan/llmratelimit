import type { Client, InValue } from "@libsql/client";

/**
 * Shared schema DDL + idempotent seed, used by scripts/seed.ts, the vitest
 * setup and any fresh environment. Uses raw libsql SQL so it never depends on
 * the drizzle singleton (tests can bootstrap an isolated temp database).
 */

const DDL = `
CREATE TABLE IF NOT EXISTS providers (
  name TEXT PRIMARY KEY,
  label TEXT,
  rpm INTEGER,
  tpm INTEGER,
  daily_cap INTEGER,
  reset_window TEXT,
  notes TEXT,
  source_url TEXT,
  verified_at TEXT
);
CREATE TABLE IF NOT EXISTS limits_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  checked_at TEXT NOT NULL,
  values_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS user_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  key_encrypted TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_user_keys_user_id ON user_keys(user_id);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
`;

export interface ProviderSeedEntry {
  name: string;
  label?: string | null;
  rpm?: number | null;
  tpm?: number | null;
  daily_cap?: number | null;
  reset_window?: string | null;
  notes?: string | null;
  source_url?: string | null;
  verified_at?: string | null;
}

export interface ProvidersFile {
  providers: ProviderSeedEntry[];
}

export async function ensureSchema(client: Client): Promise<void> {
  await client.executeMultiple(DDL);
}

function intOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : null;
}

function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

/**
 * Upsert provider rows from a parsed data/providers.json payload. Idempotent:
 * re-running updates values but never fabricates verified_at.
 * Also inserts one honest baseline snapshot per provider (only if that
 * provider has no snapshots yet) so provider detail pages have history.
 */
export async function seedProviders(client: Client, file: ProvidersFile): Promise<number> {
  await ensureSchema(client);
  let count = 0;
  const now = new Date().toISOString();
  for (const p of file.providers) {
    if (!p.name || typeof p.name !== "string") {
      throw new Error("providers.json entry is missing a string 'name'");
    }
    await client.execute({
      sql: `INSERT INTO providers (name, label, rpm, tpm, daily_cap, reset_window, notes, source_url, verified_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(name) DO UPDATE SET
              label = excluded.label,
              rpm = excluded.rpm,
              tpm = excluded.tpm,
              daily_cap = excluded.daily_cap,
              reset_window = excluded.reset_window,
              notes = excluded.notes,
              source_url = excluded.source_url,
              verified_at = excluded.verified_at`,
      args: [
        p.name,
        strOrNull(p.label),
        intOrNull(p.rpm),
        intOrNull(p.tpm),
        intOrNull(p.daily_cap),
        strOrNull(p.reset_window),
        strOrNull(p.notes),
        strOrNull(p.source_url),
        strOrNull(p.verified_at), // never fabricated — null stays null
      ],
    });

    const snapshotJson = JSON.stringify({
      rpm: intOrNull(p.rpm),
      tpm: intOrNull(p.tpm),
      daily_cap: intOrNull(p.daily_cap),
      reset_window: strOrNull(p.reset_window),
    });
    // Baseline snapshot only if none exist yet (keeps re-seeding idempotent).
    await client.execute({
      sql: `INSERT INTO limits_snapshots (provider, checked_at, values_json)
            SELECT ?, ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM limits_snapshots WHERE provider = ?)`,
      args: [p.name, now, snapshotJson, p.name],
    });
    count += 1;
  }
  return count;
}

export async function countRows(client: Client, table: string): Promise<number> {
  // table is only ever called with internal constants, but keep it strict anyway.
  if (!/^[a-z_]+$/.test(table)) throw new Error("invalid table name");
  const res = await client.execute({ sql: `SELECT COUNT(*) AS n FROM ${table}`, args: [] as InValue[] });
  return Number(res.rows[0]?.n ?? 0);
}
