"use client";

import { Check, CircleHelp, RotateCcw } from "lucide-react";
import { amount, selectedJarsForSplit, splitIncome } from "@/lib/ledger";
import type { RecordItem } from "@/lib/finance";

const money = (value: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value || 0);
type Props = { jars: RecordItem[]; accounts: RecordItem[]; total: number; currency: string; selectedIds: string; allocations: string; onChange: (ids: string[]) => void };
export default function IncomeSplitPicker({ jars, accounts, total, currency, selectedIds, allocations, onChange }: Props) {
  const selected = selectedJarsForSplit(jars, selectedIds, allocations);
  const ids = selected.map(jar => String(jar.id));
  const portions = splitIncome(total, selected);
  const weightTotal = selected.reduce((sum, jar) => sum + Math.max(0, amount(jar.percent)), 0);
  const include = (id: string) => onChange(ids.includes(id) ? ids.filter(current => current !== id) : jars.filter(jar => ids.includes(String(jar.id)) || jar.id === id).map(jar => String(jar.id)));
  return <div className="income-jar-picker"><div className="income-jar-head"><div><strong>Choose jars for this income</strong><small>{selected.length} of {jars.length} jars included · {jars.length - selected.length} excluded</small></div><div><button type="button" onClick={() => onChange(jars.map(jar => String(jar.id)))}>Select all</button><button type="button" onClick={() => onChange([])}>Clear</button></div></div><div className="income-jar-list">{jars.map(jar => { const active = ids.includes(String(jar.id)); const part = portions.find(portion => portion.jarId === jar.id); const share = active ? weightTotal > 0 ? amount(jar.percent) / weightTotal * 100 : 100 / selected.length : 0; const account = accounts.find(entry => entry.id === jar.accountId); return <label className={`income-jar-option ${active ? "selected" : ""}`} key={jar.id}><input type="checkbox" checked={active} onChange={() => include(String(jar.id))} /><span className="income-jar-check">{active && <Check size={13} />}</span><span className="income-jar-color" style={{ background: String(jar.color || "#7466eb") }} /><span className="income-jar-label"><strong>{jar.name}</strong><small>{account?.name || "Account not mapped"} · set {jar.percent}%</small></span><span className="income-jar-share"><strong>{active ? `${share.toFixed(1)}%` : "Excluded"}</strong><small>{active ? money(part?.amount || 0, currency) : "—"}</small></span></label>; })}</div>{!selected.length ? <p className="income-jar-warning">Choose at least one jar to split this income.</p> : <div className="income-jar-summary"><span>Allocated to {selected.length} jar{selected.length === 1 ? "" : "s"}</span><strong>{money(portions.reduce((sum, part) => sum + part.amount, 0), currency)}</strong></div>}<p className="income-jar-explainer"><CircleHelp size={14} /> Selected jars share this income in proportion to their configured percentages. The shares are reweighted to 100% for this entry only; excluded jars get nothing. If every selected jar is set to 0%, they split equally.</p></div>;
}
