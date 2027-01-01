import { defineConfig } from "drizzle-kit";

// Turso dialect covers both local file: databases and remote libsql:// URLs.
// DATABASE_AUTH_TOKEN is only needed for remote Turso databases.
export default defineConfig({
  dialect: "turso",
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: process.env.DATABASE_URL ?? "file:local.db",
    authToken: process.env.DATABASE_AUTH_TOKEN || undefined,
  },
});
