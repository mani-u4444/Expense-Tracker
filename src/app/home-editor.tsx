"use client";

import { useState } from "react";
import { Check, GripVertical, LayoutDashboard, X } from "lucide-react";
import { defaultHomeSettings, isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import type { FlowSource } from "@/lib/ledger";
import { featuredIds } from "@/lib/featured";

type Props = { data: FinanceData; close: () => void; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>; say: (message: string) => void };
const sections = [
  { key: "showIncome", name: "Monthly income", description: "Show the income summary card" },
  { key: "showExpenses", name: "Monthly expenses", description: "Show the expenses summary card" },
  { key: "showShortcuts", name: "Quick links", description: "Shortcuts to your key workspace sections" },
  { key: "showAlerts", name: "Needs attention", description: "Upcoming bills and budgets nearing their limits" },
  { key: "showCashflow", name: "Cash flow chart", description: "Income and spending trend" },
  { key: "showSpending", name: "Spending breakdown", description: "Category donut chart" },
  { key: "showRecent", name: "Recent transactions", description: "Latest activity on your home screen" },
  { key: "showBudgets", name: "Monthly budgets", description: "Your category funding and limits" },
];
function TotalFilter({ kind, source, sourceId, data, onChange }: { kind: "income" | "expense"; source: FlowSource; sourceId: string; data: FinanceData; onChange: (source: FlowSource, id: string) => void }) {
  const useJars = isJarsEnabled(data);
  const choices = source === "account" ? data.accounts : source === "jar" ? data.jars : source === "category" ? data.categories.filter(category => category.type === kind) : [];
  return <div className="editor-total-card"><strong>{kind === "income" ? "Total income" : "Total expenses"} card</strong><div className="form-row"><label className="form-field"><span>Count transactions from</span><select value={source} onChange={event => { const selected = event.target.value as FlowSource; const first = selected === "account" ? data.accounts[0] : selected === "jar" ? data.jars[0] : selected === "category" ? data.categories.find(category => category.type === kind) : undefined; onChange(selected, String(first?.id || "")); }}><option value="all">All transactions</option><option value="account">One account</option>{useJars && <option value="jar">One jar</option>}<option value="category">One {kind} category</option></select></label>{source !== "all" && <label className="form-field"><span>Select {source}</span><select value={sourceId} onChange={event => onChange(source, event.target.value)}><option value="">Choose {source}</option>{choices.map(choice => <option key={choice.id} value={String(choice.id)}>{choice.name}</option>)}</select></label>}</div><small>{kind === "income" ? (useJars ? "Split income is counted only for the amount routed to the selected jar or account." : "Income is counted for the selected account or category.") : (useJars ? "Expenses are counted for the selected jar, account, or category." : "Expenses are counted for the selected account or category.")}</small></div>;
}
export default function HomeEditor({ data, close, commit, say }: Props) {
  const existing = data.homeSettings[0];
  const [draft, setDraft] = useState<RecordItem>({ ...defaultHomeSettings(), ...existing });
  const [saving, setSaving] = useState(false);
  const options = draft.sourceType === "account" ? data.accounts : draft.sourceType === "jar" ? data.jars : draft.sourceType === "budget" ? data.budgets : [];
  const update = (field: string, value: string) => setDraft(previous => ({ ...previous, [field]: value }));
  const setIds = (ids: string[]) => setDraft(previous => { const ordered = options.map(o => String(o.id)).filter(id => ids.includes(id)); return { ...previous, sourceIds: JSON.stringify(ordered), sourceId: ordered[0] || "" }; });
  async function save() {
    const multi = draft.sourceType === "account" || draft.sourceType === "jar";
    const chosen = multi ? featuredIds(draft) : [];
    if (multi && (!chosen.length || chosen.some(id => !options.some(o => o.id === id)))) return say(`Choose at least one ${draft.sourceType} to display.`);
    if (draft.sourceType === "budget" && !options.some(o => o.id === draft.sourceId)) return say("Choose the account, jar, or budget to display.");
    for (const kind of ["income", "expense"] as const) {
      const source = String(draft[`${kind}SourceType`] || "all");
      const id = draft[`${kind}SourceId`];
      const matching = source === "account" ? data.accounts : source === "jar" ? data.jars : source === "category" ? data.categories.filter(category => category.type === kind) : [];
      if (source !== "all" && !matching.some(item => item.id === id)) return say(`Choose a valid ${kind} ${source}.`);
    }
    setSaving(true);
    try {
      await commit("homeSettings", existing ? "update" : "create", { ...draft, sourceId: draft.sourceType === "all" ? "" : multi ? chosen[0] : draft.sourceId, sourceIds: multi ? JSON.stringify(chosen) : "" });
      close(); say("Your home screen has been updated.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not save your home screen."); }
    finally { setSaving(false); }
  }
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !saving) close(); }}><div className="modal-card home-editor" role="dialog" aria-modal="true" aria-label="Edit home screen"><div className="modal-header"><div><span className="eyebrow">MAKE IT YOURS</span><h2>Edit home screen</h2></div><button className="icon-button" onClick={close}><X size={20} /></button></div><div className="modal-body"><div className="editor-intro"><LayoutDashboard size={20} /><span>Choose the balance that matters most and the sections you want to see when you open dailywise.</span></div><div className="editor-section-title">FEATURED BALANCE</div><div className="source-grid">{[{ value: "all", label: "All accounts" }, { value: "account", label: "Accounts" }, ...(isJarsEnabled(data) ? [{ value: "jar", label: "Jars" }] : []), { value: "budget", label: "Budget category" }].map(option => <button type="button" key={option.value} className={draft.sourceType === option.value ? "selected" : ""} onClick={() => { const pool = option.value === "account" ? data.accounts : option.value === "jar" ? data.jars : option.value === "budget" ? data.budgets : []; setDraft(prev => ({ ...prev, sourceType: option.value, sourceId: option.value === "all" ? "" : String(pool[0]?.id || ""), sourceIds: option.value === "account" || option.value === "jar" ? JSON.stringify(pool[0] ? [String(pool[0].id)] : []) : "" })); }}>{option.label}</button>)}</div>{(draft.sourceType === "account" || draft.sourceType === "jar") && <div className="featured-multi"><div className="featured-multi-head"><span>Which {draft.sourceType}s?<small>{featuredIds(draft).length} selected · pick one or more</small></span><span><button type="button" onClick={() => setIds(options.map(o => String(o.id)))}>Select all</button><button type="button" onClick={() => setIds([])}>Clear</button></span></div><div className="featured-multi-list" role="group" aria-label={`Featured ${draft.sourceType}s`}>{options.map(option => { const on = featuredIds(draft).includes(String(option.id)); return <label key={option.id} className={`featured-multi-item ${on ? "on" : ""}`}><input type="checkbox" checked={on} onChange={() => setIds(on ? featuredIds(draft).filter(id => id !== String(option.id)) : [...featuredIds(draft), String(option.id)])} /><span><strong>{option.name}</strong>{draft.sourceType === "jar" && <small>{data.accounts.find(a => a.id === option.accountId)?.name || "Unmapped"}</small>}</span></label>; })}</div></div>}{draft.sourceType === "budget" && <label className="form-field"><span>Which budget?</span><select value={draft.sourceId} onChange={e => update("sourceId", e.target.value)}><option value="">Choose one</option>{options.map(option => <option key={option.id} value={String(option.id)}>{draft.sourceType === "budget" ? option.category : option.name}{draft.sourceType === "jar" ? ` · ${data.accounts.find(a => a.id === option.accountId)?.name || "Unmapped"}` : ""}</option>)}</select></label>}<div className="editor-section-title">INCOME & EXPENSE TOTALS</div><TotalFilter kind="income" source={String(draft.incomeSourceType || "all") as FlowSource} sourceId={String(draft.incomeSourceId || "")} data={data} onChange={(source, id) => setDraft(previous => ({ ...previous, incomeSourceType: source, incomeSourceId: id }))} /><TotalFilter kind="expense" source={String(draft.expenseSourceType || "all") as FlowSource} sourceId={String(draft.expenseSourceId || "")} data={data} onChange={(source, id) => setDraft(previous => ({ ...previous, expenseSourceType: source, expenseSourceId: id }))} /><div className="editor-section-title">HOME SECTIONS</div><div className="editor-list">{sections.map(section => <label key={section.key} className="editor-section"><GripVertical size={16} /><span><strong>{section.name}</strong><small>{section.description}</small></span><input type="checkbox" checked={draft[section.key] !== "no"} onChange={e => update(section.key, e.target.checked ? "yes" : "no")} /><i /></label>)}</div><p className="form-hint">This layout is saved to your workspace. Demo changes stay in this browser.</p></div><div className="modal-footer"><button className="cancel-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={saving} onClick={save}>{saving ? "Saving..." : <><Check size={16} /> Save home screen</>}</button></div></div></div>;
}
