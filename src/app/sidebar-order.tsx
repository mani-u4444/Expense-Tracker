"use client";

import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import { ArrowDown, ArrowUp, Check, GripVertical, ListOrdered, RotateCcw } from "lucide-react";
import { defaultHomeSettings, defaultSidebarOrder, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";

export type SidebarItem = { id: string; label: string; icon: LucideIcon };
export function sidebarOrderFromSettings(value: unknown, available: string[]): string[] {
  let saved: unknown;
  try { saved = JSON.parse(String(value || "[]")); } catch { saved = []; }
  const ordered = Array.isArray(saved) ? saved.filter((id): id is string => typeof id === "string" && available.includes(id)) : [];
  return [...new Set(ordered), ...available.filter(id => !ordered.includes(id))];
}

type Props = { items: SidebarItem[]; data: FinanceData; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>; say: (message: string) => void };
export default function SidebarOrder({ items, data, commit, say }: Props) {
  const initial = sidebarOrderFromSettings(data.homeSettings[0]?.navOrder, items.map(item => item.id));
  const [order, setOrder] = useState(initial);
  const [dragging, setDragging] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const changed = JSON.stringify(order) !== JSON.stringify(initial);
  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= order.length) return;
    setOrder(current => { const next = [...current]; const [picked] = next.splice(from, 1); next.splice(to, 0, picked); return next; });
  };
  async function save() {
    if (!changed || saving) return;
    setSaving(true);
    try {
      const existing = data.homeSettings[0];
      await commit("homeSettings", existing ? "update" : "create", { ...defaultHomeSettings(), ...existing, navOrder: JSON.stringify(order) });
      say("Sidebar order saved. Your menu now follows this order on mobile and web.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not save sidebar order."); }
    finally { setSaving(false); }
  }
  return <section className="panel settings-panel sidebar-order-panel"><div className="settings-heading"><span className="settings-icon violet"><ListOrdered size={21} /></span><div><h2>Organize the left menu</h2><p>Drag sections on desktop, or use the arrows on any device.</p></div></div><div className="sidebar-order-list" role="list">{order.map((id, index) => { const item = items.find(entry => entry.id === id); if (!item) return null; const Icon = item.icon; return <div key={id} role="listitem" className={`sidebar-order-row ${dragging === index ? "dragging" : ""}`} draggable onDragStart={event => { event.dataTransfer.effectAllowed = "move"; setDragging(index); }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (dragging !== null) move(dragging, index); setDragging(null); }} onDragEnd={() => setDragging(null)}><GripVertical size={17} className="sidebar-drag-grip" /><span className="sidebar-order-number">{index + 1}</span><Icon size={17} className="sidebar-order-icon" /><strong>{item.label}</strong><div className="sidebar-order-actions"><button type="button" aria-label={`Move ${item.label} up`} title="Move up" disabled={index === 0} onClick={() => move(index, index - 1)}><ArrowUp size={16} /></button><button type="button" aria-label={`Move ${item.label} down`} title="Move down" disabled={index === order.length - 1} onClick={() => move(index, index + 1)}><ArrowDown size={16} /></button></div></div>; })}</div><div className="sidebar-order-footer"><span>Settings stays pinned below your workspace sections.</span><div><button className="outline-btn" onClick={() => setOrder([...defaultSidebarOrder])} disabled={saving}><RotateCcw size={14} /> Reset</button><button className="primary-btn" onClick={save} disabled={!changed || saving}><Check size={15} /> {saving ? "Saving..." : "Save order"}</button></div></div></section>;
}
