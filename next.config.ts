import type { NextConfig } from "next";

// Security headers on every route (QA MED: live site served HSTS only).
// The app never embeds itself in an iframe, so SAMEORIGIN is safe; HSTS is
// Vercel's default here so it is not duplicated. CSP added by the
// security-headers audit (2027-01): built from what the app actually loads —
// all scripts/CSS are same-origin /_next chunks; the App Router streams RSC
// flight data through INLINE <script> tags, so script-src needs
// 'unsafe-inline' (upgrade path: per-request nonces via middleware, then
// drop it).
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'" },
];

const nextConfig: NextConfig = {
  // No env required at build time: every DB-reading page/route is force-dynamic
  // and the DB client is created lazily on first request, never at import/build.
  async headers() {
    // `/:path*` matches "/" as well (path-to-regexp zero-or-more segments).
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
