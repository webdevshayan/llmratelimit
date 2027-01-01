import { createClient, type Client } from "@libsql/client";
import { drizzle, type LibSQLDatabase } from "drizzle-orm/libsql";

import * as schema from "./schema";

export type Database = LibSQLDatabase<typeof schema>;

// Lazy singleton: nothing connects at import time or during `next build`.
// The client is created on the first getDb() call inside a request handler
// (all DB-reading pages/routes are force-dynamic).
let cachedClient: Client | null = null;
let cachedDb: Database | null = null;

export function getDb(): Database {
  if (!cachedDb) {
    cachedClient = createClientFromEnv();
    cachedDb = drizzle(cachedClient, { schema });
  }
  return cachedDb;
}

export function getRawClient(): Client {
  getDb();
  return cachedClient as Client;
}

function createClientFromEnv(): Client {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. This app needs a libsql database: use 'file:local.db' for local development or a 'libsql://…' Turso URL in production (see .env.example).",
    );
  }
  const authToken = process.env.DATABASE_AUTH_TOKEN || undefined;
  return createClient({ url, authToken });
}

/** Test/ops hook: drop the cached singleton so a new env is picked up. */
export function resetDbForTests(): void {
  cachedClient = null;
  cachedDb = null;
}
