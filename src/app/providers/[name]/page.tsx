import Link from "next/link";
import { notFound } from "next/navigation";
import { desc, eq } from "drizzle-orm";

import { getDb } from "@/db";
import { limitsSnapshots } from "@/db/schema";
import { getProviderEntry } from "@/lib/limits";

export const dynamic = "force-dynamic";

interface SnapshotRow {
  id: number;
  provider: string;
  checked_at: string;
  values_json: string;
}

function Sparkline({ values }: { values: (number | null)[] }) {
  // Tiny ASCII-style sparkline: ▁▂▃▄▅▆▇█ over non-null values.
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length < 2) return null;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;
  const blocks = "▁▂▃▄▅▆▇█";
  const bars = values
    .filter((v) => v !== null)
    .map((v) => blocks[Math.min(7, Math.floor((((v as number) - min) / span) * 7.999))])
    .join("");
  return <span className="font-mono-ui text-lg" style={{ color: "var(--accent)" }}>{bars}</span>;
}

export default async function ProviderDetailPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const entry = await getProviderEntry(name.toLowerCase());
  if (!entry) notFound();

  let snapshots: SnapshotRow[] = [];
  try {
    const db = getDb();
    const rows = await db
      .select()
      .from(limitsSnapshots)
      .where(eq(limitsSnapshots.provider, entry.provider))
      .orderBy(desc(limitsSnapshots.checkedAt))
      .limit(30);
    snapshots = rows.map((r) => ({
      id: r.id,
      provider: r.provider,
      checked_at: r.checkedAt,
      values_json: r.valuesJson,
    }));
  } catch {
    // Honest empty state below; detail card still renders.
  }

  const rpmHistory = snapshots.map((s) => {
    try {
      return (JSON.parse(s.values_json) as { rpm?: number | null }).rpm ?? null;
    } catch {
      return null;
    }
  });

  const rows: Array<[string, string]> = [
    ["rpm", entry.rpm === null ? "—" : String(entry.rpm)],
    ["tpm", entry.tpm === null ? "—" : entry.tpm.toLocaleString("en-US")],
    ["daily cap", entry.daily_cap === null ? "—" : entry.daily_cap.toLocaleString("en-US")],
    ["reset window", entry.reset_window ?? "—"],
    ["verified at", entry.verified_at ?? "never (community-reported)"],
  ];

  return (
    <div className="pt-12">
      <Link href="/" className="micro-label hover:opacity-70">
        ← all providers
      </Link>
      <h1 className="font-display mt-3 text-5xl font-bold tracking-tight">{entry.label ?? entry.provider}</h1>
      <div className="rule-accent my-6" />

      <div className="grid gap-6 md:grid-cols-2">
        <div className="card p-8">
          <p className="micro-label">limits on record</p>
          <dl className="mt-4 space-y-3">
            {rows.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between border-b pb-2 last:border-0" style={{ borderColor: "var(--line)" }}>
                <dt className="micro-label">{label}</dt>
                <dd className="font-display text-xl font-semibold">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 flex flex-wrap gap-2">
            {entry.verified_at ? (
              <span className="pill pill-verified">verified</span>
            ) : (
              <span className="pill pill-community">community-reported</span>
            )}
            {entry.source_url && (
              <a href={entry.source_url} target="_blank" rel="noopener noreferrer" className="pill underline decoration-dotted underline-offset-4">
                source docs ↗
              </a>
            )}
          </div>
        </div>

        <div className="card p-8">
          <p className="micro-label">notes</p>
          <p className="mt-3 text-sm leading-relaxed" style={{ color: "var(--fg-soft)" }}>
            {entry.notes ?? "No notes on file for this provider yet."}
          </p>
          <p className="mt-6 text-sm" style={{ color: "var(--fg-soft)" }}>
            Spotted a wrong number? The canonical record lives in{" "}
            <code className="font-mono-ui text-xs">data/providers.json</code> — fix it via pull request and the table
            updates on the next seed. The API has no write path by design.
          </p>
        </div>
      </div>

      <div className="card mt-8 p-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="micro-label">snapshot history</p>
          <Sparkline values={rpmHistory} />
        </div>
        {snapshots.length === 0 ? (
          <p className="mt-4 text-sm" style={{ color: "var(--fg-soft)" }}>
            No snapshots stored yet. Snapshot checks (a respectful, explicit-UA scraper) are future work — see the README
            scraping policy. This table will fill in as checks run.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="micro-label">
                  <th className="py-2 pr-6">checked at</th>
                  <th className="py-2 pr-6">rpm</th>
                  <th className="py-2 pr-6">tpm</th>
                  <th className="py-2 pr-6">daily cap</th>
                  <th className="py-2">reset</th>
                </tr>
              </thead>
              <tbody>
                {snapshots.map((s) => {
                  let v: { rpm?: number | null; tpm?: number | null; daily_cap?: number | null; reset_window?: string | null } = {};
                  try {
                    v = JSON.parse(s.values_json);
                  } catch {
                    // leave empty — honest blank cells for corrupt rows
                  }
                  return (
                    <tr key={s.id} className="border-t" style={{ borderColor: "var(--line)" }}>
                      <td className="py-2 pr-6 font-mono-ui text-xs">{s.checked_at}</td>
                      <td className="py-2 pr-6">{v.rpm ?? "—"}</td>
                      <td className="py-2 pr-6">{v.tpm?.toLocaleString("en-US") ?? "—"}</td>
                      <td className="py-2 pr-6">{v.daily_cap?.toLocaleString("en-US") ?? "—"}</td>
                      <td className="py-2">{v.reset_window ?? "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
