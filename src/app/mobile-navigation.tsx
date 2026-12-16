"use client";

import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import { Check, Plus, RotateCcw, Smartphone } from "lucide-react";
import { defaultHomeSettings, defaultMobileNav, defaultMobileNavNoJars, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";

export type MobileNavItem = { id: string; label: string; icon: LucideIcon };
const shortLabels: Record<string, string> = { overview: "Home", transactions: "Activity", jars: "Jars", investments: "Assets", recurring: "Bills", reports: "Reports", budgets: "Budgets", accounts: "Accounts", goals: "Goals", debts: "Debts", "money-lent": "Lent", "credit-cards": "Cards", add: "Add" };
export const mobileLabel = (id: string) => shortLabels[id] || "Tab";
export function mobileNavFromSettings(raw: unknown, available: string[]) {
  let selected: unknown;
  try { selected = JSON.parse(String(raw || "[]")); } catch { selected = []; }
  const allowed = [...available, "add"];
  const fallback = available.includes("jars") ? defaultMobileNav : defaultMobileNavNoJars;
  const saved = Array.isArray(selected) ? selected.filter((id): id is string => typeof id === "string" && allowed.includes(id)) : [];
  const upgraded = saved.length === 4 && !saved.includes("add") ? [...saved.slice(0, 2), "add", ...saved.slice(2)] : saved;
  return [...new Set([...upgraded, ...fallback.filter(id => allowed.includes(id)), ...available])].slice(0, 5);
}
type Props = { items: MobileNavItem[]; data: FinanceData; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>; say: (message: string) => void };
export default function MobileNavigationSettings({ items, data, commit, say }: Props) {
  const initial = mobileNavFromSettings(data.homeSettings[0]?.mobileNav, items.map(item => item.id));
  const [slots, setSlots] = useState(initial);
  const [saving, setSaving] = useState(false);
  const changed = JSON.stringify(initial) !== JSON.stringify(slots);
  const preview = slots;
  async function save() {
    if (!changed || saving) return;
    setSaving(true);
    try {
      const existing = data.homeSettings[0];
      await commit("homeSettings", existing ? "update" : "create", { ...defaultHomeSettings(), ...existing, mobileNav: JSON.stringify(slots) });
      say("Mobile bottom tabs saved. Your preference will follow your account.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not save mobile tabs."); }
    finally { setSaving(false); }
  }
  return <section className="panel settings-panel mobile-nav-settings"><div className="settings-heading"><span className="settings-icon violet"><Smartphone size={21} /></span><div><h2>Mobile bottom navigation</h2><p>Choose and reorder all five tabs, including Add transaction if you want it.</p></div></div><div className="mobile-nav-preview" aria-label="Preview of your mobile bottom navigation">{preview.map(id => { const item = items.find(entry => entry.id === id); const Icon = item?.icon || Plus; return <div key={id} className={id === "add" ? "mobile-preview-add" : ""}><Icon size={20} /><small>{id === "add" ? "Add" : mobileLabel(id)}</small></div>; })}</div><div className="mobile-nav-selectors">{slots.map((id, index) => <label className="form-field" key={index}><span>Position {index + 1}</span><select value={id} onChange={event => setSlots(current => current.map((value, position) => position === index ? event.target.value : value))}><option value="add" disabled={slots.some((selected, position) => position !== index && selected === "add")}>Add transaction</option>{items.map(item => <option value={item.id} key={item.id} disabled={slots.some((selected, position) => position !== index && selected === item.id)}>{item.label}</option>)}</select></label>)}</div><div className="mobile-nav-footer"><p>All sections remain available in the side menu. This only changes the five-button mobile bar.</p><div><button className="outline-btn" onClick={() => setSlots(items.some(i => i.id === "jars") ? [...defaultMobileNav] : [...defaultMobileNavNoJars])} disabled={saving}><RotateCcw size={14} /> Reset</button><button className="primary-btn" onClick={save} disabled={!changed || saving}><Check size={15} /> {saving ? "Saving..." : "Save mobile tabs"}</button></div></div></section>;
}
