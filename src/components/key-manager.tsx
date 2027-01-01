"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export interface StoredKeyPreview {
  id: number;
  provider: string;
  preview: string;
  created_at: string;
}

/**
 * Add/delete stored keys. The server NEVER returns the full key — only masked
 * previews (first 4 + last 4). This component renders exactly what it receives.
 */
export function KeyManager({ initialKeys, providers }: { initialKeys: StoredKeyPreview[]; providers: string[] }) {
  const router = useRouter();
  const [provider, setProvider] = useState(providers[0] ?? "");
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function addKey(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, key }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
        setError(data.message ?? `Request failed (${res.status})`);
        return;
      }
      setKey("");
      setNotice("Key stored encrypted. You'll only ever see the masked preview.");
      router.refresh();
    } catch {
      setError("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  async function deleteKey(id: number) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/keys?id=${id}`, { method: "DELETE" });
      if (!res.ok) {
        const data = (await res.json()) as { message?: string };
        setError(data.message ?? `Request failed (${res.status})`);
        return;
      }
      router.refresh();
    } catch {
      setError("Network error — try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-10 grid gap-6 md:grid-cols-2">
      <div className="card p-8">
        <p className="micro-label">add a key</p>
        <form onSubmit={addKey} className="mt-4 space-y-4">
          <div>
            <label htmlFor="key-provider" className="micro-label">provider</label>
            <select id="key-provider" value={provider} onChange={(e) => setProvider(e.target.value)} className="input-field mt-1">
              {providers.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="key-value" className="micro-label">api key</label>
            <input
              id="key-value"
              type="password"
              required
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className="input-field mt-1 font-mono-ui"
              placeholder="sk-…"
              autoComplete="off"
            />
          </div>
          {error && (
            <p className="font-mono-ui text-xs" style={{ color: "var(--color-rose)" }}>
              {error}
            </p>
          )}
          {notice && (
            <p className="font-mono-ui text-xs" style={{ color: "var(--accent-ink)" }}>
              {notice}
            </p>
          )}
          <button type="submit" className="btn-accent" disabled={busy || providers.length === 0}>
            {busy ? "…" : "Store encrypted"}
          </button>
          {providers.length === 0 && (
            <p className="micro-label">no providers tracked — seed the database first</p>
          )}
        </form>
      </div>

      <div className="card p-8">
        <p className="micro-label">stored keys · masked previews only</p>
        {initialKeys.length === 0 ? (
          <p className="mt-4 text-sm" style={{ color: "var(--fg-soft)" }}>
            No keys stored. Stored keys are encrypted with AES-256-GCM before they touch the database, and this list only
            ever shows first-4 + last-4 previews.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {initialKeys.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-3 border-b pb-3 last:border-0" style={{ borderColor: "var(--line)" }}>
                <div>
                  <div className="font-display text-lg font-semibold">{k.provider}</div>
                  <div className="font-mono-ui text-xs" style={{ color: "var(--fg-soft)" }}>
                    {k.preview} · stored {k.created_at.slice(0, 10)}
                  </div>
                </div>
                <button type="button" className="btn-ghost" onClick={() => deleteKey(k.id)} disabled={busy}>
                  delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function SignOutButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="btn-ghost"
      onClick={async () => {
        await fetch("/api/auth/logout", { method: "POST" });
        router.refresh();
      }}
    >
      sign out
    </button>
  );
}
