"use client";

import "./new-features.css";
import { RotateCcw, Shapes } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import IconPicker from "./icon-picker";
import { defaultHomeSettings, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import { parseNavIcons } from "@/lib/nav-icons";

type Item = { id: string; label: string; icon: LucideIcon };
type Props = { items: Item[]; data: FinanceData; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>; say: (message: string) => void };
const readable = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([0-9])/g, " $1");

/** Settings: change the icon of any section (sidebar and mobile tabs). Stored with the synced home settings. */
export default function NavIconSettings({ items, data, commit, say }: Props) {
  const existing = data.homeSettings[0];
  const custom = parseNavIcons(existing?.navIcons);
  const changed = Object.keys(custom).length;

  async function save(next: Record<string, string>, message: string) {
    try {
      await commit("homeSettings", existing ? "update" : "create", { ...defaultHomeSettings(), ...existing, navIcons: Object.keys(next).length ? JSON.stringify(next) : "" });
      say(message);
    } catch (error) { say(error instanceof Error ? error.message : "Could not save the icon."); }
  }
  const set = (id: string, name: string, label: string) => void save({ ...custom, [id]: name }, `${label} now uses the ${readable(name)} icon.`);
  const reset = (id: string, label: string) => { const next = { ...custom }; delete next[id]; void save(next, `${label} is back to its original icon.`); };

  return <section className="panel settings-panel nav-icons-panel">
    <div className="settings-heading"><span className="settings-icon violet"><Shapes size={21} /></span><div><h2>Section icons</h2><p>Choose your own icon for Overview, Transactions, Money jars and every other section.</p></div></div>
    <div className="nav-icon-list">
      {items.map(item => <div className="nav-icon-row" key={item.id}>
        <IconPicker compact value={custom[item.id] || ""} fallbackIcon={item.icon} label={`Change icon for ${item.label}`} onChange={name => set(item.id, name, item.label)} />
        <span><strong>{item.label}</strong><small>{custom[item.id] ? readable(custom[item.id]) : "Original icon"}</small></span>
        {custom[item.id] && <button type="button" className="nav-icon-reset" aria-label={`Reset ${item.label} icon`} title="Back to the original icon" onClick={() => reset(item.id, item.label)}><RotateCcw size={14} /></button>}
      </div>)}
    </div>
    <div className="nav-icon-foot"><small>Tap an icon to browse 180+ icons. Changes show in the sidebar and the mobile bottom bar.</small><button type="button" className="outline-btn" disabled={!changed} onClick={() => void save({}, "All section icons are back to their originals.")}><RotateCcw size={15} /> Reset all</button></div>
  </section>;
}
