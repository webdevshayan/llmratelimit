import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  type CipherGCMTypes,
} from "node:crypto";

/**
 * AES-256-GCM encryption for user API keys at rest.
 *
 * The key comes from APP_ENCRYPTION_KEY (lazy read per operation so tests and
 * the "server not configured" path behave honestly). Accepted formats:
 *   - 64-char hex string (32 bytes)   ← recommended, see .env.example
 *   - base64 encoding of 32 bytes
 * Anything else is rejected with an honest error — we do NOT silently derive a
 * key from a low-entropy passphrase.
 *
 * Payload format: "v1.<iv-b64>.<ciphertext-b64>.<tag-b64>"
 */

const CIPHER: CipherGCMTypes = "aes-256-gcm";
const IV_BYTES = 12;
const VERSION = "v1";

export class EncryptionKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EncryptionKeyError";
  }
}

function loadKey(keyHexB64?: string): Buffer {
  if (!keyHexB64) {
    throw new EncryptionKeyError(
      "APP_ENCRYPTION_KEY is not set — refusing to store an API key unencrypted. Generate one with `openssl rand -hex 32` (see .env.example).",
    );
  }
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(keyHexB64)) {
    key = Buffer.from(keyHexB64, "hex");
  } else {
    key = Buffer.from(keyHexB64, "base64");
  }
  if (key.length !== 32) {
    throw new EncryptionKeyError(
      "APP_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars, or 32-byte base64). See .env.example.",
    );
  }
  return key;
}

export function encryptSecret(plaintext: string, keyOverride?: string): string {
  const key = loadKey(keyOverride ?? process.env.APP_ENCRYPTION_KEY);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(CIPHER, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), ciphertext.toString("base64"), tag.toString("base64")].join(".");
}

export function decryptSecret(payload: string, keyOverride?: string): string {
  const key = loadKey(keyOverride ?? process.env.APP_ENCRYPTION_KEY);
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) {
    throw new EncryptionKeyError("stored key payload is malformed or was written by an incompatible version");
  }
  try {
    const iv = Buffer.from(parts[1], "base64");
    const ciphertext = Buffer.from(parts[2], "base64");
    const tag = Buffer.from(parts[3], "base64");
    const decipher = createDecipheriv(CIPHER, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    // Wrong key or tampered payload — GCM auth fails. Fail honestly, never
    // return garbage that could look like a valid key.
    throw new EncryptionKeyError(
      "decryption failed: wrong APP_ENCRYPTION_KEY for this stored key, or the stored payload was corrupted",
    );
  }
}

/**
 * Masked preview: first 4 + last 4 characters, never the middle. Short secrets
 * are fully masked so no meaningful fragment leaks. This is the ONLY shape
 * ever returned by GET /api/keys or rendered on /account.
 */
export function maskKey(plaintext: string): string {
  if (plaintext.length <= 8) return "••••••••";
  return `${plaintext.slice(0, 4)}…${plaintext.slice(-4)}`;
}
