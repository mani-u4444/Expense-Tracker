"use client";

import "./new-features.css";
import { useEffect, useRef, useState } from "react";
import { Monitor, Moon, Palette, Sun } from "lucide-react";
import { defaultHomeSettings, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import { applyTheme, CUSTOM_THEME, DEFAULT_THEME, readableAccent, readStoredTheme, THEMES } from "@/lib/themes";
import type { Appearance } from "./use-theme";

type Props = { data: FinanceData; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>; say: (message: string) => void; appearance: Appearance; setAppearance: (value: Appearance) => void };
const MODES: { value: Appearance; label: string; icon: typeof Sun }[] = [{ value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }, { value: "system", label: "Auto", icon: Monitor }];

export default function ThemeSettings({ data, commit, say, appearance, setAppearance }: Props) {
  const existing = data.homeSettings[0];
  const savedId = String(existing?.theme || "");
  const savedAccent = String(existing?.accent || "");
  const [local] = useState(readStoredTheme);
  const [pending, setPending] = useState<{ id: string; accent: string } | null>(null);
  const [custom, setCustom] = useState(/^#[0-9a-f]{6}$/i.test(savedAccent) ? savedAccent : /^#[0-9a-f]{6}$/i.test(local.accent) ? local.accent : "#7466eb");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const current = pending ?? (savedId ? { id: savedId, accent: savedAccent } : local);

  async function save(id: string, accent: string, announce: string) {
    setPending({ id, accent });
    try {
      await commit("homeSettings", existing ? "update" : "create", { ...defaultHomeSettings(), ...existing, theme: id, accent: id === CUSTOM_THEME ? accent : "" });
      say(announce);
    } catch (error) {
      say(`Theme applied on this device, but it could not be saved to your workspace: ${error instanceof Error ? error.message : "try again"}`);
    } finally { setPending(null); }
  }
  const choose = (id: string, label: string) => { if (timer.current) clearTimeout(timer.current); applyTheme(id); void save(id, "", `${label} theme applied.`); };
  const pickCustom = (hex: string) => {
    setCustom(hex);
    applyTheme(CUSTOM_THEME, hex);
    setPending({ id: CUSTOM_THEME, accent: hex });
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => { void save(CUSTOM_THEME, readableAccent(hex), "Custom colour saved."); }, 700);
  };

  return <section className="panel settings-panel theme-panel">
    <div className="settings-heading"><span className="settings-icon violet"><Palette size={21} /></span><div><h2>Appearance &amp; theme</h2><p>Pick a colour theme for the whole app. Your theme follows you to every device; light or dark is chosen per device.</p></div></div>
    <div className="settings-field"><div><strong>Appearance</strong><small>Auto follows your device&apos;s light or dark setting.</small></div>
      <div className="tx-seg theme-modes" role="radiogroup" aria-label="Appearance">{MODES.map(({ value, label, icon: Icon }) => <button key={value} type="button" role="radio" aria-checked={appearance === value} className={appearance === value ? "on" : ""} onClick={() => setAppearance(value)}><Icon size={15} /> {label}</button>)}</div>
    </div>
    <div className="theme-heading"><strong>Colour theme</strong><small>Changes buttons, highlights, charts and the sidebar.</small></div>
    <div className="theme-grid" role="radiogroup" aria-label="Colour theme">
      {THEMES.map(theme => <button key={theme.id} type="button" role="radio" aria-checked={current.id === theme.id} className={`theme-card ${current.id === theme.id ? "on" : ""}`} onClick={() => choose(theme.id, theme.label)} title={theme.id === DEFAULT_THEME ? "The original dailywise look" : theme.label}>
        <span className="theme-preview" style={{ background: theme.bg }}><i style={{ background: theme.sidebar }} /><b style={{ background: theme.accent }} /><em style={{ background: theme.accent }} /></span>
        <strong>{theme.label}</strong>
      </button>)}
      <label className={`theme-card custom ${current.id === CUSTOM_THEME ? "on" : ""}`} role="radio" aria-checked={current.id === CUSTOM_THEME}>
        <span className="theme-preview" style={{ background: "var(--bg)" }}><i style={{ background: `color-mix(in srgb, ${custom} 24%, #0b0f1a)` }} /><b style={{ background: custom }} /><em style={{ background: custom }} /></span>
        <strong>Custom</strong>
        <input type="color" aria-label="Custom accent colour" value={custom} onChange={event => pickCustom(event.target.value)} />
      </label>
    </div>
    <small className="form-hint">Custom colours that are too light for white text are darkened automatically so buttons stay readable.</small>
  </section>;
}
