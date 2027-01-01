"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/** Login / signup card for /account. Posts to the API routes, then refreshes the server component. */
export function AuthForms() {
  const router = useRouter();
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = (await res.json()) as { message?: string };
      if (!res.ok) {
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
    <div className="card mx-auto mt-10 max-w-md p-8">
      <p className="micro-label">{mode === "login" ? "sign in" : "create account"}</p>
      <h2 className="font-display mt-2 text-3xl font-bold">Your private key locker.</h2>
      <p className="mt-3 text-sm" style={{ color: "var(--fg-soft)" }}>
        Store provider API keys encrypted at rest (AES-256-GCM) with masked previews. The SDK still never needs them —
        this locker is purely for your own dashboard convenience.
      </p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <div>
          <label htmlFor="auth-email" className="micro-label">email</label>
          <input
            id="auth-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="input-field mt-1"
            autoComplete="email"
          />
        </div>
        <div>
          <label htmlFor="auth-password" className="micro-label">password {mode === "signup" ? "(min 8 chars)" : ""}</label>
          <input
            id="auth-password"
            type="password"
            required
            minLength={mode === "signup" ? 8 : 1}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input-field mt-1"
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
          />
        </div>
        {error && (
          <p className="font-mono-ui text-xs" style={{ color: "var(--color-rose)" }}>
            {error}
          </p>
        )}
        <button type="submit" className="btn-accent w-full" disabled={busy}>
          {busy ? "…" : mode === "login" ? "Sign in" : "Create account"}
        </button>
      </form>
      <button
        type="button"
        className="btn-ghost mt-4 w-full"
        onClick={() => {
          setMode(mode === "login" ? "signup" : "login");
          setError(null);
        }}
      >
        {mode === "login" ? "No account? Sign up" : "Have an account? Sign in"}
      </button>
    </div>
  );
}
