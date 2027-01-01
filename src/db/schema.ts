import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

/**
 * Canonical provider limit data is committed in data/providers.json and seeded
 * into this table. The API has NO write path for limits — community edits
 * happen via pull requests to that JSON file (PR-reviewed by design).
 */
export const providers = sqliteTable("providers", {
  name: text("name").primaryKey(),
  label: text("label"),
  rpm: integer("rpm"),
  tpm: integer("tpm"),
  dailyCap: integer("daily_cap"),
  resetWindow: text("reset_window"),
  notes: text("notes"),
  sourceUrl: text("source_url"),
  verifiedAt: text("verified_at"),
});

export const limitsSnapshots = sqliteTable("limits_snapshots", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  provider: text("provider").notNull(),
  checkedAt: text("checked_at").notNull(),
  valuesJson: text("values_json").notNull(),
});

export const userKeys = sqliteTable("user_keys", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: text("user_id").notNull(),
  provider: text("provider").notNull(),
  keyEncrypted: text("key_encrypted").notNull(),
  createdAt: text("created_at").notNull(),
});

export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  createdAt: text("created_at").notNull(),
});

export type Provider = typeof providers.$inferSelect;
export type LimitsSnapshot = typeof limitsSnapshots.$inferSelect;
export type UserKey = typeof userKeys.$inferSelect;
export type User = typeof users.$inferSelect;
