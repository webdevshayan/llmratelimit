/**
 * Seed script: loads data/providers.json into the providers table (idempotent
 * upsert) and creates one baseline snapshot per provider if none exists.
 *
 *   npm run db:seed            (uses DATABASE_URL, defaults to file:local.db)
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { createClient } from "@libsql/client";

import { countRows, seedProviders, type ProvidersFile } from "../src/db/bootstrap";

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL || "file:local.db";
  const authToken = process.env.DATABASE_AUTH_TOKEN || undefined;

  const filePath = resolve(process.cwd(), "data/providers.json");
  const file = JSON.parse(readFileSync(filePath, "utf8")) as ProvidersFile;
  if (!Array.isArray(file.providers) || file.providers.length === 0) {
    throw new Error("data/providers.json contains no providers — nothing to seed");
  }

  const client = createClient({ url, authToken });
  try {
    const seeded = await seedProviders(client, file);
    const providers = await countRows(client, "providers");
    const snapshots = await countRows(client, "limits_snapshots");
    console.log(
      `[seed] database=${url.startsWith("file:") ? url : "libsql://…"} seeded=${seeded} providers_total=${providers} snapshots_total=${snapshots}`,
    );
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error("[seed] failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
