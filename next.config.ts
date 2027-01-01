import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // No env required at build time: every DB-reading page/route is force-dynamic
  // and the DB client is created lazily on first request, never at import/build.
};

export default nextConfig;
