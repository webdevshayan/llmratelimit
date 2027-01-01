import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * HMAC-signed session tokens carried in an HttpOnly cookie.
 * Token format: "<userId>.<expiresAtMs>.<hmacSha256(userId.expiresAtMs)>"
 *
 * SESSION_SECRET handling:
 *   - set    → used as the HMAC key (never logged, never returned)
 *   - unset  → an ephemeral per-boot secret is generated and a warning is
 *     logged ONCE. This is honest dev convenience: sessions reset on restart.
 *     It is never silently accepted in production (NODE_ENV=production logs a
 *     louder warning).
 */

const COOKIE_NAME = "llmrl_session";
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

let ephemeralSecret: Buffer | null = null;
let warnedEphemeral = false;

function getSecret(): Buffer {
  const envSecret = process.env.SESSION_SECRET;
  if (envSecret && envSecret.length >= 32) {
    return Buffer.from(envSecret, "utf8");
  }
  if (!ephemeralSecret) {
    ephemeralSecret = randomBytes(32);
  }
  if (!warnedEphemeral) {
    warnedEphemeral = true;
    const scope = process.env.NODE_ENV === "production" ? "PRODUCTION" : "development";
    console.warn(
      `[session] SESSION_SECRET is unset or shorter than 32 chars — using an EPHEMERAL per-boot secret in ${scope}. Sessions will reset on every restart. Set SESSION_SECRET (see .env.example).`,
    );
  }
  return ephemeralSecret;
}

function sign(payload: string): string {
  return createHmac("sha256", getSecret()).update(payload).digest("hex");
}

export function signSession(userId: string, nowMs: number = Date.now()): string {
  const expiresAt = nowMs + SESSION_TTL_MS;
  const payload = `${userId}.${expiresAt}`;
  return `${payload}.${sign(payload)}`;
}

export function verifySession(token: string | undefined | null): string | null {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [userId, expiresAt, mac] = parts;
  const payload = `${userId}.${expiresAt}`;
  const expected = sign(payload);
  const a = Buffer.from(mac, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length || a.length === 0 || !timingSafeEqual(a, b)) return null;
  const exp = Number(expiresAt);
  if (!Number.isFinite(exp) || exp < Date.now()) return null;
  return userId;
}

export function parseSessionCookie(cookieHeader: string | undefined | null): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name === COOKIE_NAME) return decodeURIComponent(value);
  }
  return null;
}

export function getUserIdFromRequest(req: Request): string | null {
  return verifySession(parseSessionCookie(req.headers.get("cookie")));
}

export function buildSessionSetCookie(userId: string): string {
  const token = signSession(userId);
  // Secure flag in production (HTTPS); vitest runs with NODE_ENV=test so tests
  // exercise the non-secure shape used in local dev.
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}${secure}`;
}

export function buildClearSessionSetCookie(): string {
  return `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`;
}
