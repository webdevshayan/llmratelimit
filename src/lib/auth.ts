import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Password hashing with node:crypto scrypt (no external deps).
 * Stored format: "scrypt.<saltHex>.<hashHex>" — salt is per-password.
 */
const KEYLEN = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 } as const;

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, KEYLEN, SCRYPT_OPTIONS);
  return `scrypt.${salt.toString("hex")}.${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(".");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "hex");
  const expected = Buffer.from(parts[2], "hex");
  if (salt.length === 0 || expected.length !== KEYLEN) return false;
  const actual = scryptSync(password, salt, KEYLEN, SCRYPT_OPTIONS);
  return timingSafeEqual(actual, expected);
}
