import type { NextConfig } from "next";

// Security headers on every route (QA MED: live site served HSTS only).
// The app never embeds itself in an iframe, so SAMEORIGIN is safe; CSP is an
// owner decision (a wrong one breaks production) and HSTS is Vercel's
// default here, so neither is set in this file.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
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
