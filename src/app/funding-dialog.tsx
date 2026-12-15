"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, Check, CreditCard, X } from "lucide-react";
import { amount, budgetCarryIn, budgetFunded, budgetSpent, goalSaved, jarAvailableAt, jarCashAt } from "@/lib/ledger";
import type { Entity, FinanceData, RecordItem } from "@/lib/finance";

export type FundingRequest = { kind: "budget" | "goal"; jarId?: string; targetId?: string; month?: string };
type Props = { request: FundingRequest; data: FinanceData; currency: string; close: () => void; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>; say: (message: string) => void };
const format = (n: number, currency: string) => new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: currency === "JPY" ? 0 : 2 }).format(n || 0);
export default function FundingDialog({ request, data, currency, close, commit, say }: Props) {
  const targets = request.kind === "budget" ? data.budgets : data.goals;
  const initialTarget = targets.find(t => t.id === request.targetId);
  const [jarId, setJarId] = useState(String(initialTarget?.jarId || request.jarId || data.jars[0]?.id || ""));
  const [targetId, setTargetId] = useState(String(initialTarget?.id || targets.find(t => t.jarId === (request.jarId || data.jars[0]?.id))?.id || ""));
  const [value, setValue] = useState("");
  const [date, setDate] = useState(request.kind === "budget" && request.month && request.month < new Date().toISOString().slice(0, 7) ? `${request.month}-01` : new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const jar = data.jars.find(j => j.id === jarId);
  const account = data.accounts.find(a => a.id === jar?.accountId);
  const available = jarId ? jarAvailableAt(data, jarId, date) : 0;
  const cash = jarId ? jarCashAt(data, jarId, date) : 0;
  const reserved = Math.max(0, cash - available);
  const eligible = targets.filter(t => t.jarId === jarId);
  const target = eligible.find(t => t.id === targetId);
  const goalBefore = target && request.kind === "goal" ? goalSaved(data, target) : 0;
  const goalAfter = goalBefore + Math.max(0, amount(value));
  const availableAfter = available - Math.max(0, amount(value));
  const remaining = target ? request.kind === "budget" ? Math.max(0, amount(target.amount) - budgetFunded(data, String(target.id), date.slice(0, 7))) : Math.max(0, amount(target.target) - goalSaved(data, target)) : 0;
  const carry = target && request.kind === "budget" ? budgetCarryIn(data, target, date.slice(0, 7)) : 0;
  const offset = target && request.kind === "budget" ? Math.max(0, carry + budgetSpent(data, target, date.slice(0, 7), date) - budgetFunded(data, String(target.id), date.slice(0, 7), date)) : 0;
  const maximum = Math.max(0, Math.min(remaining, request.kind === "budget" ? available + offset : available));

  async function submit() {
    if (!jar || !account || !target) return say(`Map a ${request.kind} to this jar first.`);
    if (!date || date > new Date().toISOString().slice(0, 10)) return say("Choose a funding date no later than today.");
    if (request.kind === "budget" && request.month && date.slice(0, 7) !== request.month) return say("Choose a date within the selected budget month.");
    if (!Number.isFinite(Number(value)) || amount(value) <= 0 || amount(value) > maximum + .001) return say(`Enter an amount up to ${format(maximum, currency)}.`);
    setSaving(true);
    try {
      const entity: Entity = request.kind === "budget" ? "budgetTransfers" : "goalTransfers";
      const item: RecordItem = { id: crypto.randomUUID(), date, jarId, [request.kind === "budget" ? "budgetId" : "goalId"]: targetId, amount: Math.round(amount(value) * 100) / 100, note: note.trim(), createdAt: new Date().toISOString() };
      await commit(entity, "create", item);
      close(); say(`${format(amount(value), currency)} reserved from ${jar.name} for ${request.kind === "budget" ? target.category : target.name}. Your account balance is unchanged.`);
    } catch (error) { say(error instanceof Error ? error.message : "Could not fund this item."); }
    finally { setSaving(false); }
  }

  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !saving) close(); }}><div className="modal-card funding-dialog" role="dialog" aria-modal="true" aria-label={`Fund ${request.kind}`}><div className="modal-header"><div><span className="eyebrow">MOVE MONEY WITH INTENTION</span><h2>Fund a {request.kind === "budget" ? "budget" : "savings goal"}</h2></div><button className="icon-button" onClick={close}><X size={20} /></button></div><div className="modal-body"><div className="funding-explainer">This reserves money inside the jar. It does <strong>not</strong> move cash between bank accounts or count as an expense.</div><label className="form-field"><span>From jar *</span><select value={jarId} onChange={e => { setJarId(e.target.value); setTargetId(targets.find(t => t.jarId === e.target.value)?.id?.toString() || ""); }}><option value="">Choose a jar</option>{data.jars.map(j => <option key={j.id} value={String(j.id)}>{j.name} · {format(jarCashAt(data, String(j.id), date), currency)} cash · {format(jarAvailableAt(data, String(j.id), date), currency)} free</option>)}</select></label><div className="funding-source"><span><CreditCard size={15} /> Mapped account: <strong>{account?.name || "Not mapped"}</strong></span><span>Available: <strong>{format(available, currency)}</strong></span></div>{request.kind === "goal" && jar && <div className="goal-jar-balances"><div><small>JAR CASH</small><strong>{format(cash, currency)}</strong></div><div><small>ALREADY SET ASIDE</small><strong>{format(reserved, currency)}</strong></div><div><small>FREE TO SAVE</small><strong className="positive">{format(available, currency)}</strong></div></div>}<label className="form-field"><span>{request.kind === "budget" ? "Budget category" : "Savings goal"} *</span><select value={targetId} onChange={e => setTargetId(e.target.value)}><option value="">Select a {request.kind === "budget" ? "budget" : "goal"}</option>{eligible.map(t => <option value={String(t.id)} key={t.id}>{request.kind === "budget" ? t.category : `${t.name} · ${format(goalSaved(data, t), currency)} of ${format(amount(t.target), currency)}`}</option>)}</select></label>{!eligible.length && <p className="form-hint">No {request.kind === "budget" ? "budgets" : "goals"} are mapped to this jar yet. Edit one to link it first.</p>}<div className="form-row"><label className="form-field"><span>Amount to reserve *</span><input autoFocus type="number" step="0.01" min="0.01" placeholder="0.00" value={value} onChange={e => setValue(e.target.value)} /></label><label className="form-field"><span>Date *</span><input type="date" max={new Date().toISOString().slice(0, 10)} value={date} onChange={e => setDate(e.target.value)} /></label></div><p className="form-hint">Maximum: {format(maximum, currency)}. {request.kind === "budget" && carry > 0 ? `${format(carry, currency)} is carried from earlier overspending and is covered before this month's funds become spendable.` : `Limited by ${request.kind === "budget" ? "this month's recurring limit and available jar cash" : "the remaining goal target and available jar cash"}.`}</p><label className="form-field"><span>Note (optional)</span><input placeholder="e.g. Set aside for this month" value={note} onChange={e => setNote(e.target.value)} /></label><div className="funding-preview"><span>{jar?.name || "Jar"}</span><ArrowRight size={16} /><strong>{target ? request.kind === "budget" ? target.category : target.name : "Select a destination"}</strong><b>{format(amount(value), currency)}</b></div>{request.kind === "goal" && target && jar && account && <div className="goal-destination"><strong>Where does this savings money go?</strong><p>It is reserved for <b>{target.name}</b> inside <b>{jar.name}</b>. The actual money stays in your mapped account, <b>{account.name}</b>—the app does not move it between banks.</p><div className="goal-before-after"><span>Goal saved <b>{format(goalBefore, currency)} → {format(goalAfter, currency)}</b></span><span>Jar free balance <b className={availableAfter < 0 ? "negative" : ""}>{format(available, currency)} → {format(availableAfter, currency)}</b></span><span>Bank balance <b>Unchanged</b></span></div></div>}</div><div className="modal-footer"><button className="cancel-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={saving || !target || maximum <= 0} onClick={submit}>{saving ? "Saving..." : <><Check size={16} /> Reserve funds</>}</button></div></div></div>;
}
