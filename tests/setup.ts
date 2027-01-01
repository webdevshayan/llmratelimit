import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Runs before every test file (vitest workers isolate module state per file).
// Each file gets its own throwaway libsql database under /tmp.
const dir = mkdtempSync(join(tmpdir(), "llmrl-test-"));
process.env.DATABASE_URL = `file:${join(dir, "test.db")}`;

// Deterministic test secrets (NOT real credentials — fixtures, safe to commit
// in test code). 64 hex chars = 32 bytes, the shape APP_ENCRYPTION_KEY expects.
process.env.APP_ENCRYPTION_KEY = "ab".repeat(32);
process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef-0123456789abcdef";
// NODE_ENV is left to vitest (defaults to "test"; newer @types/node marks it readonly).
