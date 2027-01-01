import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { resetDbForTests, getRawClient } from "../src/db";
import { seedProviders, type ProvidersFile } from "../src/db/bootstrap";
import { POST as signupPOST } from "../src/app/api/auth/signup/route";

/**
 * Ensure schema + seed provider data into this worker's isolated temp database.
 * Idempotent — safe to call from multiple test files.
 */
export async function bootstrapTestDb(): Promise<void> {
  resetDbForTests();
  const client = getRawClient();
  const file = JSON.parse(readFileSync(resolve(process.cwd(), "data/providers.json"), "utf8")) as ProvidersFile;
  await seedProviders(client, file);
}

/** Planted fake key material used to assert redaction. NEVER a real key. */
export const FAKE_KEY = "sk-FAKE-secret-key-DO-NOT-LEAK-1234567890";

/** Create a user through the real signup route; return the session cookie header value. */
export async function signupForCookie(email: string, password: string): Promise<string> {
  const res = await signupPOST(
    new Request("http://test.local/api/auth/signup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    }),
  );
  if (res.status !== 201) {
    throw new Error(`signup failed with ${res.status}: ${await res.text()}`);
  }
  const setCookie = res.headers.get("set-cookie");
  if (!setCookie) throw new Error("signup did not set a session cookie");
  return setCookie.split(";")[0] as string; // "llmrl_session=…"
}

/** Deterministic rng for full-jitter assertions. */
export function constantRng(value: number): () => number {
  return () => value;
}

/** 429-shaped error with a Retry-After header, seeded with fake key material in the message. */
export function make429(retryAfterSeconds?: string): Error {
  const err: Error & { status?: number; headers?: Record<string, string> } = new Error(
    `synthetic 429 containing ${FAKE_KEY} and other noise`,
  );
  err.status = 429;
  if (retryAfterSeconds !== undefined) {
    err.headers = { "retry-after": retryAfterSeconds };
  }
  return err;
}
