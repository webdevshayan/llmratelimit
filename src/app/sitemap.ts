import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site-url";
import providersJson from "../../data/providers.json";

/**
 * sitemap.xml: the reference table, SDK docs, and one page per tracked
 * provider. Provider names come straight from data/providers.json — the
 * committed, PR-reviewed source of truth — so the sitemap never depends on
 * the database being up. /account is login-required and /api is machine
 * surface: neither belongs here.
 */
export const dynamic = "force-dynamic";

interface ProviderFile {
  $comment?: string;
  providers: { name: string; label?: string | null }[];
}

export default function sitemap(): MetadataRoute.Sitemap {
  const providers = (providersJson as ProviderFile).providers ?? [];
  const entries: MetadataRoute.Sitemap = [
    { url: `${SITE_URL}/`, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/docs`, changeFrequency: "weekly", priority: 0.8 },
  ];
  for (const p of providers) {
    if (!p?.name || !/^[a-z0-9][a-z0-9-]*$/.test(p.name)) continue;
    entries.push({
      url: `${SITE_URL}/providers/${p.name}`,
      changeFrequency: "daily",
      priority: 0.6,
    });
  }
  return entries;
}
