"use client";

import { createPortal } from "react-dom";
import { createElement, useEffect, useState } from "react";
import { Search, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { iconCount, iconGroups, resolveIcon } from "@/lib/icon-catalog";

const readable = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([0-9])/g, " $1");
export default function IconPicker({ value, onChange, compact = false, fallbackIcon, label }: { value: string; onChange: (value: string) => void; compact?: boolean; fallbackIcon?: LucideIcon; label?: string }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState("All");
  const [search, setSearch] = useState("");
  useEffect(() => { if (!open) return; const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); }; window.addEventListener("keydown", close); return () => window.removeEventListener("keydown", close); }, [open]);
  const choices = (group === "All" ? Object.values(iconGroups).flat() : iconGroups[group] || []).filter(name => readable(name).toLowerCase().includes(search.toLowerCase().trim()));
  return <>{compact ? <button type="button" className="icon-compact-trigger" aria-label={label || "Change icon"} title={label || "Change icon"} onClick={() => setOpen(true)}>{createElement(value ? resolveIcon(value) : fallbackIcon || resolveIcon(value), { size: 20 })}</button> : <button type="button" className="icon-select-trigger" onClick={() => setOpen(true)}>{createElement(resolveIcon(value), { size: 20 })}<span>{readable(value || "MoreHorizontal")}</span><small>Browse {iconCount}+ icons</small></button>}{open && typeof document !== "undefined" && createPortal(<div className={`icon-picker-backdrop ${document.querySelector(".dark-app") ? "dark-app" : ""}`} onMouseDown={e => { if (e.target === e.currentTarget) setOpen(false); }}><div className="icon-picker-dialog" role="dialog" aria-modal="true" aria-label="Choose an icon"><div className="icon-picker-head"><div><strong>Choose an icon</strong><small>{iconCount} icons for your categories, accounts and jars</small></div><button title="Close icon picker" onClick={() => setOpen(false)}><X size={20} /></button></div><label className="icon-picker-search"><Search size={17} /><input autoFocus placeholder="Search icons, e.g. coffee, train, heart..." value={search} onChange={e => setSearch(e.target.value)} /></label><div className="icon-picker-tabs">{["All", ...Object.keys(iconGroups)].map(name => <button key={name} className={name === group ? "selected" : ""} onClick={() => setGroup(name)}>{name}</button>)}</div><div className="icon-picker-grid">{choices.map(name => <button type="button" className={value === name ? "selected" : ""} key={name} title={readable(name)} onClick={() => { onChange(name); setOpen(false); }}>{createElement(resolveIcon(name), { size: 22, strokeWidth: 1.8 })}<span>{readable(name)}</span></button>)}{!choices.length && <p>No icons match your search. Try another term.</p>}</div></div></div>, document.body)}</>;
}
