"use client";

import { useEffect, useState } from "react";

/** Porcelain / deep-ink theme toggle. Persists to localStorage, honors prefers-color-scheme. */
export function ThemeToggle() {
  const [dark, setDark] = useState<boolean | null>(null);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("llmrl-theme", next ? "dark" : "light");
    } catch {
      // private mode etc. — theme simply won't persist
    }
  }

  return (
    <button
      type="button"
      onClick={toggle}
      className="btn-ghost"
      aria-label="Toggle dark mode"
      title="Toggle porcelain / deep-ink mode"
    >
      {dark === null ? "·" : dark ? "porcelain" : "ink"}
    </button>
  );
}
