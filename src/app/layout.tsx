import type { Metadata } from "next";
import Link from "next/link";

import { ThemeToggle } from "@/components/theme-toggle";
import "./globals.css";

export const metadata: Metadata = {
  title: "LLMRateLimit — community-tracked rate limits for free AI APIs",
  description:
    "Community-tracked rate limits for free tiers of OpenAI, Gemini, Groq, Mistral and friends — plus @llmratelimit/sdk, backoff and provider fallback that respect them.",
};

const themeBoot = `(function(){try{var t=localStorage.getItem('llmrl-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}})();`;

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "LLMRateLimit",
      url: "https://llmratelimit.vercel.app",
      description:
        "Community-tracked rate limits for free tiers of OpenAI, Gemini, Groq, Mistral and friends.",
    },
    {
      "@type": "SoftwareApplication",
      name: "LLMRateLimit",
      url: "https://llmratelimit.vercel.app",
      description:
        "Rate-limit reference table plus @llmratelimit/sdk, a zero-dependency TypeScript SDK with backoff and provider fallback that respects those limits.",
    },
  ],
};

const NAV = [
  { href: "/", label: "Limits" },
  { href: "/docs", label: "SDK Docs" },
  { href: "/account", label: "Account" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <script dangerouslySetInnerHTML={{ __html: themeBoot }} />
      </head>
      <body className="antialiased">
        <header className="border-b" style={{ borderColor: "var(--line)" }}>
          <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
            <Link href="/" className="flex items-baseline gap-3">
              <span className="font-display text-2xl font-bold tracking-tight">LLMRateLimit</span>
              <span className="micro-label hidden sm:inline">free-tier ceilings, tracked</span>
            </Link>
            <nav className="flex items-center gap-5">
              {NAV.map((item) => (
                <Link key={item.href} href={item.href} className="micro-label hover:opacity-70">
                  {item.label}
                </Link>
              ))}
              <ThemeToggle />
            </nav>
          </div>
        </header>
        <main className="mx-auto max-w-6xl px-6 pb-24">{children}</main>
        <footer className="border-t" style={{ borderColor: "var(--line)" }}>
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-8 text-sm" style={{ color: "var(--fg-soft)" }}>
            <p>
              <span className="micro-label">community data · MIT license · no keys, ever</span>
            </p>
            <p>
              Values are community-reported unless marked VERIFIED. Corrections? Open a pull request against{" "}
              <code className="font-mono-ui text-xs">data/providers.json</code>.
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
