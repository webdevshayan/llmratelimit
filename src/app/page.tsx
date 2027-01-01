import Link from "next/link";

import { getRawClient, getDb } from "@/db";
import { getAllProviderEntries } from "@/lib/limits";
import type { LimitsEntry } from "@/lib/schemas";

export const dynamic = "force-dynamic";

function StatRail({ tracked, verified, snapshots }: { tracked: number; verified: number; snapshots: number }) {
  return (
    <div className="grid grid-cols-3 gap-4">
      {[
        { label: "providers tracked", value: tracked },
        { label: "verified vs community", value: `${verified}/${tracked}` },
        { label: "snapshots stored", value: snapshots },
      ].map((stat) => (
        <div key={stat.label} className="card p-6">
          <div className="stat-number">{stat.value}</div>
          <div className="micro-label mt-2">{stat.label}</div>
        </div>
      ))}
    </div>
  );
}

function ValuePill({ label, value }: { label: string; value: string }) {
  return (
    <span className="pill">
      <span style={{ color: "var(--fg-soft)" }}>{label}</span>
      <span className="pill-value">{value}</span>
    </span>
  );
}

export default async function HomePage() {
  let entries: LimitsEntry[];
  let snapshots: number;
  try {
    entries = await getAllProviderEntries();
    const client = getRawClient();
    const res = await client.execute("SELECT COUNT(*) AS n FROM limits_snapshots");
    snapshots = Number(res.rows[0]?.n ?? 0);
  } catch (err) {
    const message = err instanceof Error ? err.message : "unknown error";
    return (
      <div className="card mt-12 p-10">
        <h1 className="font-display text-3xl font-bold">The reference table needs a database.</h1>
        <div className="rule-accent my-5" />
        <p className="text-sm" style={{ color: "var(--fg-soft)" }}>
          This deployment could not read the providers table, so showing nothing rather than stale numbers:{" "}
          <span className="font-mono-ui text-xs">{message}</span>
        </p>
        <p className="mt-4 text-sm" style={{ color: "var(--fg-soft)" }}>
          Local dev: copy <code className="font-mono-ui text-xs">.env.example</code> → <code className="font-mono-ui text-xs">.env</code>, set{" "}
          <code className="font-mono-ui text-xs">DATABASE_URL=file:local.db</code>, then run{" "}
          <code className="font-mono-ui text-xs">npm run db:seed</code>.
        </p>
      </div>
    );
  }

  const verified = entries.filter((e) => e.verified_at !== null).length;

  return (
    <div className="pt-12">
      <p className="micro-label">community-tracked rate limits · free AI providers</p>
      <h1 className="font-display mt-3 text-5xl font-bold tracking-tight sm:text-6xl">
        Know the ceiling
        <br />
        before you hit it.
      </h1>
      <div className="rule-accent my-6" />
      <p className="max-w-2xl text-base" style={{ color: "var(--fg-soft)" }}>
        Free-tier rate limits for OpenAI, Gemini, Groq, Mistral and friends — curated in public, edited via pull requests,
        and consumed by <code className="font-mono-ui text-xs">@llmratelimit/sdk</code> so your backoff waits exactly as long
        as the provider demands. No API keys are ever required, stored, or transmitted by this project.
      </p>

      <div className="mt-8">
        <StatRail tracked={entries.length} verified={verified} snapshots={snapshots} />
      </div>

      <div className="mt-12 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="micro-label">the reference table</h2>
          <span className="micro-label">
            {verified === 0 ? "all values community-reported · verified_at null by design" : `${verified} verified`}
          </span>
        </div>

        {entries.map((entry) => (
          <div key={entry.provider} className="card block p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <Link href={`/providers/${entry.provider}`} className="hover:opacity-80">
                <div className="font-display text-2xl font-bold">{entry.label ?? entry.provider}</div>
                <div className="micro-label mt-1">{entry.provider} · details ↗</div>
              </Link>
              <div className="flex flex-wrap items-center gap-2">
                {entry.verified_at ? (
                  <span className="pill pill-verified" title={`verified ${entry.verified_at}`}>
                    verified
                  </span>
                ) : (
                  <span className="pill pill-community" title="Community-reported — not independently verified">
                    community-reported
                  </span>
                )}
                {entry.source_url && (
                  <a href={entry.source_url} target="_blank" rel="noopener noreferrer" className="pill underline decoration-dotted underline-offset-4">
                    source ↗
                  </a>
                )}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <ValuePill label="rpm" value={entry.rpm === null ? "—" : String(entry.rpm)} />
              <ValuePill label="tpm" value={entry.tpm === null ? "—" : entry.tpm.toLocaleString("en-US")} />
              <ValuePill label={entry.reset_window === "monthly" ? "cap / mo" : "cap / day"} value={entry.daily_cap === null ? "—" : entry.daily_cap.toLocaleString("en-US")} />
              <ValuePill label="reset" value={entry.reset_window ?? "—"} />
            </div>
            {entry.notes && (
              <p className="mt-3 text-sm" style={{ color: "var(--fg-soft)" }}>
                {entry.notes}
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="card mt-12 p-8">
        <p className="micro-label">build against the ceiling</p>
        <h2 className="font-display mt-2 text-3xl font-bold">Backoff that respects the 429.</h2>
        <p className="mt-3 max-w-xl text-sm" style={{ color: "var(--fg-soft)" }}>
          The SDK wraps any async provider call with full-jitter exponential backoff, honors Retry-After, breaks circuits
          per provider, and never asks for your keys.
        </p>
        <div className="mt-5 flex flex-wrap gap-3">
          <Link href="/docs" className="btn-accent inline-block">
            Read the SDK docs
          </Link>
          <span className="pill">npm install @llmratelimit/sdk · publishing pending</span>
        </div>
      </div>
    </div>
  );
}
