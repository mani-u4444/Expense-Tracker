"use client";

import { useCallback, useEffect, useState } from "react";
import { applyTheme } from "@/lib/themes";

export type Appearance = "light" | "dark" | "system";
const KEY = "penny-appearance";
const isAppearance = (value: unknown): value is Appearance => value === "light" || value === "dark" || value === "system";

/** Light / dark / follow-the-system, remembered on this device. Also keeps the older "penny-dark" key in step. */
export function useAppearance() {
  const [appearance, setAppearanceState] = useState<Appearance>("light");
  const [systemDark, setSystemDark] = useState(false);
  useEffect(() => {
    let saved: string | null = null;
    let legacy = false;
    try { saved = localStorage.getItem(KEY); legacy = localStorage.getItem("penny-dark") === "true"; } catch { /* storage unavailable */ }
    queueMicrotask(() => setAppearanceState(isAppearance(saved) ? saved : legacy ? "dark" : "light"));
    const query = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!query) return;
    queueMicrotask(() => setSystemDark(query.matches));
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);
  const dark = appearance === "dark" || (appearance === "system" && systemDark);
  useEffect(() => {
    if (dark) document.documentElement.setAttribute("data-appearance", "dark");
    else document.documentElement.removeAttribute("data-appearance");
  }, [dark]);
  const setAppearance = useCallback((next: Appearance) => {
    setAppearanceState(next);
    try {
      localStorage.setItem(KEY, next);
      localStorage.setItem("penny-dark", String(next === "dark" || (next === "system" && !!window.matchMedia?.("(prefers-color-scheme: dark)").matches)));
    } catch { /* storage unavailable */ }
  }, []);
  return { appearance, dark, setAppearance };
}

/** Applies the theme saved with the workspace (it follows you across devices). Nothing happens until one has been chosen. */
export function useThemeFromSettings(theme: string, accent: string) {
  useEffect(() => { if (theme) applyTheme(theme, accent); }, [theme, accent]);
}
