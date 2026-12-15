"use client";

import { useCallback, useEffect, useState } from "react";
import { applyTheme, MENU_SIDE_STORAGE_KEY } from "@/lib/themes";

export type Appearance = "light" | "dark" | "system";
export type MenuSide = "left" | "right";
export const isMenuSide = (value: unknown): value is MenuSide => value === "left" || value === "right";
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

function applyMenuSideAttr(side: MenuSide) {
  if (typeof document === "undefined") return;
  if (side === "right") document.documentElement.setAttribute("data-menu-side", "right");
  else document.documentElement.removeAttribute("data-menu-side");
}

/** Keeps the chosen sidebar side ("left" default, or "right") in sync with localStorage and <html> attribute. */
export function useMenuSide(savedSetting: unknown) {
  const [menuSide, setMenuSideState] = useState<MenuSide>("left");
  useEffect(() => {
    let stored: string | null = null;
    try { stored = localStorage.getItem(MENU_SIDE_STORAGE_KEY); } catch { /* storage unavailable */ }
    const initial: MenuSide = isMenuSide(stored) ? stored : "left";
    applyMenuSideAttr(initial);
    queueMicrotask(() => setMenuSideState(initial));
  }, []);
  useEffect(() => {
    if (!isMenuSide(savedSetting)) return;
    applyMenuSideAttr(savedSetting);
    queueMicrotask(() => setMenuSideState(savedSetting));
    try { localStorage.setItem(MENU_SIDE_STORAGE_KEY, savedSetting); } catch { /* storage unavailable */ }
  }, [savedSetting]);
  const setMenuSideLocal = useCallback((next: MenuSide) => {
    applyMenuSideAttr(next);
    setMenuSideState(next);
    try { localStorage.setItem(MENU_SIDE_STORAGE_KEY, next); } catch { /* storage unavailable */ }
  }, []);
  return { menuSide, setMenuSideLocal };
}
