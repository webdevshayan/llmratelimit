import { beforeAll, describe, expect, it } from "vitest";

import { DELETE, GET, POST } from "../src/app/api/keys/route";
import { getRawClient } from "../src/db";
import { decryptSecret, encryptSecret, EncryptionKeyError, maskKey } from "../src/lib/crypto";
import { bootstrapTestDb, FAKE_KEY, signupForCookie } from "./helpers";

const KEY_ONE = "ab".repeat(32); // mirrors tests/setup.ts APP_ENCRYPTION_KEY
const KEY_TWO = "cd".repeat(32);

function req(method: string, path: string, cookie?: string, body?: unknown): Request {
  return new Request(`http://test.local${path}`, {
    method,
    headers: {
      ...(cookie ? { cookie } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

beforeAll(async () => {
  await bootstrapTestDb();
});

describe("crypto core (AES-256-GCM)", () => {
  it("roundtrips encrypt → decrypt with the same key", () => {
    const payload = encryptSecret(FAKE_KEY, KEY_ONE);
    expect(payload.startsWith("v1.")).toBe(true);
    expect(decryptSecret(payload, KEY_ONE)).toBe(FAKE_KEY);
  });

  it("produces a fresh IV every time (ciphertexts differ)", () => {
    expect(encryptSecret("same", KEY_ONE)).not.toBe(encryptSecret("same", KEY_ONE));
  });

  it("fails honestly (throws) with a wrong APP_ENCRYPTION_KEY — never returns garbage", () => {
    const payload = encryptSecret(FAKE_KEY, KEY_ONE);
    expect(() => decryptSecret(payload, KEY_TWO)).toThrow(EncryptionKeyError);
    expect(() => decryptSecret(payload, KEY_TWO)).toThrow(/wrong APP_ENCRYPTION_KEY/);
  });

  it("rejects keys that are not exactly 32 bytes", () => {
    expect(() => encryptSecret("x", "short")).toThrow(EncryptionKeyError);
  });

  it("masks previews: first 4 + last 4, short keys fully masked", () => {
    expect(maskKey("sk-abcdefghij1234")).toBe("sk-a…1234");
    expect(maskKey("tiny")).toBe("••••••••");
    expect(maskKey("12345678")).toBe("••••••••");
    expect(maskKey("sk-proj-longer-example-key")).toBe("sk-p…-key");
  });
});

describe("POST /api/keys", () => {
  it("requires a session", async () => {
    const res = await POST(req("POST", "/api/keys", undefined, { provider: "gemini", key: FAKE_KEY }));
    expect(res.status).toBe(401);
  });

  it("stores the key encrypted and returns a masked preview only", async () => {
    const cookie = await signupForCookie("keys-user@example.com", "hunter2hunter2");
    const res = await POST(req("POST", "/api/keys", cookie, { provider: "gemini", key: FAKE_KEY }));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: number; provider: string; preview: string };
    expect(body.provider).toBe("gemini");
    // masked preview shape: first 4 + ellipsis + last 4 — and NOT the full key
    expect(body.preview).toBe(`${FAKE_KEY.slice(0, 4)}…${FAKE_KEY.slice(-4)}`);
    expect(body.preview).not.toContain(FAKE_KEY);
    expect(JSON.stringify(body)).not.toContain(FAKE_KEY);

    // stored ciphertext in the DB is NOT the plaintext
    const client = getRawClient();
    const rows = await client.execute({
      sql: "SELECT key_encrypted FROM user_keys WHERE id = ?",
      args: [body.id],
    });
    const stored = String(rows.rows[0]?.key_encrypted ?? "");
    expect(stored).not.toBe(FAKE_KEY);
    expect(stored.startsWith("v1.")).toBe(true);
    expect(decryptSecret(stored, KEY_ONE)).toBe(FAKE_KEY);
  });

  it("rejects providers that are not tracked", async () => {
    const cookie = await signupForCookie("keys-provider-check@example.com", "hunter2hunter2");
    const res = await POST(req("POST", "/api/keys", cookie, { provider: "not-a-provider", key: FAKE_KEY }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: string; message: string };
    expect(body.error).toBe("bad_request");
    expect(body.message).toContain("not tracked");
  });

  it("fails HONESTLY (500, no plaintext fallback) when APP_ENCRYPTION_KEY is unset", async () => {
    const cookie = await signupForCookie("keys-noenv@example.com", "hunter2hunter2");
    const original = process.env.APP_ENCRYPTION_KEY;
    try {
      delete process.env.APP_ENCRYPTION_KEY;
      const res = await POST(req("POST", "/api/keys", cookie, { provider: "gemini", key: FAKE_KEY }));
      expect(res.status).toBe(500);
      const body = (await res.json()) as { error: string; message: string };
      expect(body.error).toBe("server_not_configured");
      expect(body.message).toContain("APP_ENCRYPTION_KEY");
    } finally {
      process.env.APP_ENCRYPTION_KEY = original;
    }
  });
});

describe("GET /api/keys", () => {
  it("requires a session", async () => {
    const res = await GET(req("GET", "/api/keys"));
    expect(res.status).toBe(401);
  });

  it("returns masked previews only — the full key never appears in the response", async () => {
    const cookie = await signupForCookie("keys-get@example.com", "hunter2hunter2");
    await POST(req("POST", "/api/keys", cookie, { provider: "openai", key: FAKE_KEY }));

    const res = await GET(req("GET", "/api/keys", cookie));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { count: number; keys: { id: number; provider: string; preview: string; created_at: string }[] };
    expect(body.count).toBe(1);
    const entry = body.keys[0];
    expect(entry.provider).toBe("openai");
    expect(Object.keys(entry).sort()).toEqual(["created_at", "id", "preview", "provider"]);
    expect(entry.preview).toBe(`${FAKE_KEY.slice(0, 4)}…${FAKE_KEY.slice(-4)}`);
    expect(JSON.stringify(body)).not.toContain(FAKE_KEY);
    expect(JSON.stringify(body)).not.toContain("sk-FAKE");
  });

  it("shows an honest placeholder for keys encrypted with a rotated APP_ENCRYPTION_KEY", async () => {
    const cookie = await signupForCookie("keys-rotate@example.com", "hunter2hunter2");
    await POST(req("POST", "/api/keys", cookie, { provider: "groq", key: FAKE_KEY }));

    const original = process.env.APP_ENCRYPTION_KEY;
    try {
      process.env.APP_ENCRYPTION_KEY = KEY_TWO; // "rotate" the key
      const res = await GET(req("GET", "/api/keys", cookie));
      const body = (await res.json()) as { keys: { preview: string }[] };
      expect(body.keys[0].preview).toBe("[undecryptable — APP_ENCRYPTION_KEY changed?]");
    } finally {
      process.env.APP_ENCRYPTION_KEY = original;
    }
  });
});

describe("DELETE /api/keys", () => {
  it("requires a session and enforces ownership", async () => {
    const owner = await signupForCookie("keys-owner@example.com", "hunter2hunter2");
    const attacker = await signupForCookie("keys-attacker@example.com", "hunter2hunter2");

    const created = (await (
      await POST(req("POST", "/api/keys", owner, { provider: "cohere", key: FAKE_KEY }))
    ).json()) as { id: number };

    // attacker cannot delete someone else's key
    const forbidden = await DELETE(req("DELETE", `/api/keys?id=${created.id}`, attacker));
    expect(forbidden.status).toBe(404);

    // owner can
    const ok = await DELETE(req("DELETE", `/api/keys?id=${created.id}`, owner));
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { ok: boolean; deleted_id: number };
    expect(body).toMatchObject({ ok: true, deleted_id: created.id });

    // gone from the store
    const list = (await (await GET(req("GET", "/api/keys", owner))).json()) as { count: number };
    expect(list.count).toBe(0);
  });

  it("rejects malformed ids", async () => {
    const cookie = await signupForCookie("keys-badid@example.com", "hunter2hunter2");
    const res = await DELETE(req("DELETE", "/api/keys?id=notanumber", cookie));
    expect(res.status).toBe(400);
  });
});
