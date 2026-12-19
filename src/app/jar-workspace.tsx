"use client";

import { useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CalendarDays, Check, ChevronRight, CircleDollarSign, Filter, Gem, Goal, Pencil, Plus, Repeat2, Trash2, Wallet, X } from "lucide-react";
import { amount, investmentValueAt, budgetFunded, budgetRemaining, budgetSpent, goalSaved, jarActivity, jarAvailable, jarAvailableAt, jarCash, jarCashAt } from "@/lib/ledger";
import type { Entity, FinanceData, RecordItem } from "@/lib/finance";
import type { FundingRequest } from "./funding-dialog";
import { resolveIcon } from "@/lib/icon-catalog";
import { formatMoney } from "@/lib/format";
import { frequencyLabel, nextOccurrence, occurrencesInMonth } from "@/lib/recurrence";
import { DeleteTransferDialog, JarTransferButton, JarTransfersPanel } from "./jar-transfers";

type Props = { commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>; data: FinanceData; currency: string; month: string; open: (entity: Entity, item?: RecordItem) => void; openForJar: (entity: "recurring" | "budgets" | "goals", jarId: string) => void; remove: (entity: Entity, item: RecordItem) => Promise<void>; fund: (request: FundingRequest) => void; navigate: (view: string) => void; say: (message: string) => void };
const format = (n: number, currency: string) => formatMoney(n, currency);
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const today = () => new Date().toISOString().slice(0, 10);
export default function JarWorkspace({ data, currency, month, open, openForJar, remove, fund, navigate, say, commit }: Props) {
  const [selectedId, setSelectedId] = useState("");
  const [asOf, setAsOf] = useState(today());
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [kind, setKind] = useState("all");
  const [deletingTransfer, setDeletingTransfer] = useState<RecordItem | null>(null);
  const selected = data.jars.find(j => j.id === selectedId);
  useEffect(() => {
    if (!selected || deletingTransfer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setSelectedId(""); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, deletingTransfer]);
  const mappedAccount = (jar: RecordItem) => data.accounts.find(a => a.id === jar.accountId);
  const totalPercent = data.jars.reduce((sum, j) => sum + amount(j.percent), 0);
  const openJar = (id: string) => { setSelectedId(id); setAsOf(today()); setFrom(""); setTo(""); setKind("all"); };
  const linkedBudgets = selected ? data.budgets.filter(b => b.jarId === selected.id) : [];
  const linkedGoals = selected ? data.goals.filter(g => g.jarId === selected.id) : [];
  const linkedRecurring = selected ? data.recurring.filter(r => r.jarId === selected.id && r.active !== "no") : [];
  const linkedAssets = selected ? data.investments.filter(i => i.jarId === selected.id) : [];
  const reservedBudget = linkedBudgets.reduce((sum, b) => sum + budgetRemaining(data, b, asOf.slice(0, 7), asOf), 0);
  const reservedGoals = selected ? data.goalTransfers.filter(t => t.jarId === selected.id && String(t.date) <= asOf).reduce((sum, t) => sum + amount(t.amount), 0) : 0;
  const events = selected ? jarActivity(data, String(selected.id)).filter(e => (!from || e.date >= from) && (!to || e.date <= to) && (kind === "all" || e.kind === kind)) : [];
  const allDates = selected ? Array.from(new Set([String(selected.createdAt || "").slice(0, 10), ...jarActivity(data, String(selected.id)).map(e => e.date), asOf])).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= asOf).sort() : [];
  const chart = allDates.slice(-12).map(date => ({ date: dateLabel(date), cash: jarCashAt(data, String(selected?.id), date), available: jarAvailableAt(data, String(selected?.id), date) }));

  return <>
    <div className="page-heading"><div><div className="eyebrow">GIVE EVERY DOLLAR A JOB</div><h1>Your money jars</h1><p>Accounts hold your cash. Jars give it a purpose. Select a jar to see its story.</p></div><div className="home-heading-actions"><JarTransferButton data={data} currency={currency} commit={commit} say={say} /><button className="primary-btn heading-btn" onClick={() => open("jars")}><Plus size={18} /> Add a jar</button></div></div>
    <div className="allocation-bar" aria-label={`${totalPercent}% allocated`}>{data.jars.map(j => <span key={j.id} title={`${j.name}: ${j.percent}%`} style={{ width: `${Math.max(0, amount(j.percent) / Math.max(100, totalPercent) * 100)}%`, background: String(j.color || "#7466eb") }} />)}</div><div className={`allocation-note ${totalPercent !== 100 ? "allocation-warning" : ""}`}><span>{totalPercent === 100 ? <Check size={15} /> : <CircleDollarSign size={15} />}{totalPercent === 100 ? "Your default jar plan totals 100%. You can still exclude jars for any income." : "Income splits reweight only your selected jars to 100% without changing these settings."}</span><span>{data.jars.length} jars</span></div>
    {data.jars.length ? <div className="cc-grid">{data.jars.map(j => {
      const cash = jarCash(data, String(j.id));
      const available = jarAvailable(data, String(j.id));
      const reserved = Math.max(0, cash - available);
      const freePct = cash > 0 ? Math.max(0, Math.min(100, Math.round((available / cash) * 100))) : 0;
      const color = String(j.color || "#7466eb");
      const JarIcon = resolveIcon(j.icon);
      const acct = mappedAccount(j);
      return (
        <button type="button" className="cc-card" key={j.id} onClick={() => openJar(String(j.id))} aria-label={`Open ${j.name} jar details`}>
          <div className="cc-top">
            <span className="cc-icon" style={{ background: `${color}1e`, color }}><JarIcon size={17} strokeWidth={2} /></span>
            <div className="cc-main">
              <h3>{j.name}</h3>
              <small>{j.percent}% · {acct?.name || "Unmapped"}</small>
            </div>
            <div className="cc-val">
              <strong className={available < 0 ? "negative" : ""}>{format(available, currency)}</strong>
              <small className="sensitive">{reserved > 0.005 ? `${format(cash, currency)} cash` : "free"}</small>
            </div>
            <ChevronRight size={15} className="cc-chev" />
          </div>
          <div className="cc-bar">
            <span style={{ width: `${cash > 0 ? freePct : 0}%`, background: color }} />
          </div>
          <div className="cc-meta">
            <span>{reserved > 0.005 ? <><b className="sensitive">{format(reserved, currency)}</b> reserved</> : "Nothing reserved"}</span>
            <span className="cc-pill" style={{ background: `${color}18`, color }}>{j.percent}%</span>
          </div>
        </button>
      );
    })}</div> : <div className="feature-empty"><Wallet size={28} /><h3>No jars yet</h3><p>Create your first jar and map it to an account.</p><button className="primary-btn" onClick={() => open("jars")}><Plus size={16} /> Add jar</button></div>}
    <div className="feature-tip"><CircleDollarSign size={20} /><p><strong>Cash vs. available</strong><br />Jar cash reflects income, expenses and investments. Available cash also subtracts money reserved for active budget categories this month and savings goals. Funding a budget or goal never deducts the mapped bank account a second time.</p></div>
    {selected && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setSelectedId(""); }}><div className="jar-detail" role="dialog" aria-modal="true" aria-label={`${selected.name} jar details`}><div className="jar-detail-header" style={{ background: `linear-gradient(120deg, ${selected.color || "#7466eb"}, #252f5e)` }}><div><span className="feature-hero-kicker">JAR ACTIVITY & BALANCES</span><h2>{selected.name}</h2><p>{selected.percent}% of split income · Mapped account: {mappedAccount(selected)?.name || "Not mapped"}</p></div><button title="Close details" onClick={() => setSelectedId("")}><X size={20} /></button></div><div className="jar-detail-body"><div className="jar-detail-actions"><button type="button" className="outline-btn" onClick={() => { const j = selected; setSelectedId(""); open("jars", j); }}><Pencil size={15} /> Edit jar</button><button type="button" className="outline-btn" onClick={() => { const j = selected; setSelectedId(""); fund({ kind: "budget", jarId: String(j.id) }); }}><Plus size={15} /> Fund budget</button><button type="button" className="outline-btn" onClick={() => { const j = selected; setSelectedId(""); fund({ kind: "goal", jarId: String(j.id) }); }}><Plus size={15} /> Fund goal</button><button type="button" className="outline-btn" onClick={() => { const j = selected; setSelectedId(""); openForJar("recurring", String(j.id)); }}><Repeat2 size={15} /> Add recurring</button><button type="button" className="cd-danger-outline" onClick={() => { void remove("jars", selected); }}><Trash2 size={14} /> Delete</button></div><div className="jar-asof"><span><CalendarDays size={16} /> Balance as of</span><input type="date" value={asOf} max={today()} onChange={e => setAsOf(e.target.value)} /></div><div className="jar-detail-stats"><div><small>JAR CASH</small><strong>{format(jarCashAt(data, String(selected.id), asOf), currency)}</strong></div><div><small>RESERVED FOR BUDGETS</small><strong>{format(reservedBudget, currency)}</strong></div><div><small>RESERVED FOR GOALS</small><strong>{format(reservedGoals, currency)}</strong></div><div className="available-stat"><small>REMAINING AVAILABLE</small><strong>{format(jarAvailableAt(data, String(selected.id), asOf), currency)}</strong></div></div><section className="jar-detail-panel"><div className="jar-panel-heading"><h3>Balance over time</h3><span>Cash and spendable cash</span></div><div className="jar-detail-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chart}><CartesianGrid vertical={false} stroke="#edf0f5" strokeDasharray="3 4" /><XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#9da5b6" }} /><Tooltip formatter={value => format(Number(value), currency)} /><Area dataKey="cash" type="monotone" stroke="var(--purple)" strokeWidth={2.5} fill="var(--purple)" fillOpacity={0.1} /><Area dataKey="available" type="monotone" stroke="#29b795" strokeWidth={2.5} fill="#29b79512" /></AreaChart></ResponsiveContainer></div></section><section className="jar-detail-panel"><div className="jar-panel-heading"><h3>Mapped to this jar</h3><span>{mappedAccount(selected)?.name || "No account"}</span></div><div className="jar-mappings"><div className="jar-map-group"><div className="jar-map-label"><Wallet size={16} /> Budgets <button onClick={() => { setSelectedId(""); openForJar("budgets", String(selected.id)); }}><Plus size={14} /> Link</button></div>{linkedBudgets.length ? linkedBudgets.map(b => <div className="jar-map-item" key={b.id}><span>{b.category}<small>Limit {format(amount(b.amount), currency)} · Funded {format(budgetFunded(data, String(b.id), asOf.slice(0, 7), asOf), currency)}</small></span><strong>{format(budgetRemaining(data, b, asOf.slice(0, 7), asOf), currency)} left</strong><button className="jar-map-edit" title="Fund this budget" onClick={() => { setSelectedId(""); fund({ kind: "budget", jarId: String(selected.id), targetId: String(b.id), month: asOf.slice(0, 7) }); }}><Plus size={13} /> Fund</button></div>) : <p>No linked budgets yet</p>}</div><div className="jar-map-group"><div className="jar-map-label"><Goal size={16} /> Savings goals <button onClick={() => { setSelectedId(""); openForJar("goals", String(selected.id)); }}><Plus size={14} /> Link</button></div>{linkedGoals.length ? linkedGoals.map(g => <div className="jar-map-item" key={g.id}><span>{g.name}<small>Target {format(amount(g.target), currency)}</small></span><strong>{format(goalSaved(data, g, asOf), currency)} saved</strong><button className="jar-map-edit" title="Fund this goal" onClick={() => { setSelectedId(""); fund({ kind: "goal", jarId: String(selected.id), targetId: String(g.id) }); }}><Plus size={13} /> Fund</button></div>) : <p>No linked goals yet</p>}</div><div className="jar-map-group"><div className="jar-map-label"><Repeat2 size={16} /> Recurring payments <button onClick={() => { setSelectedId(""); openForJar("recurring", String(selected.id)); }}><Plus size={14} /> Add</button></div>{linkedRecurring.length ? linkedRecurring.map(r => { const next = nextOccurrence(r, asOf); return <div className="jar-map-item" key={r.id}><span>{r.name}<small>{frequencyLabel(r)}{next ? ` · next ${dateLabel(next)}` : ""}</small></span><strong>{format(amount(r.amount), currency)}</strong><button className="jar-map-edit" title="Edit recurring payment" onClick={() => { setSelectedId(""); open("recurring", r); }}><Pencil size={13} /> Edit</button></div>; }) : <p>No recurring payments linked</p>}<div className="jar-map-total">Due in {asOf.slice(0, 7)} from this jar <strong>{format(linkedRecurring.reduce((sum, r) => sum + amount(r.amount) * occurrencesInMonth(r, asOf.slice(0, 7)).length, 0), currency)}</strong></div></div><div className="jar-map-group"><div className="jar-map-label"><Gem size={16} /> Investments</div>{linkedAssets.length ? linkedAssets.map(i => <div className="jar-map-item" key={i.id}><span>{i.name}<small>{i.assetType}</small></span><strong>{format(investmentValueAt(data, i, asOf), currency)}</strong></div>) : <p>No assets linked</p>}</div></div></section><section className="jar-detail-panel"><div className="jar-panel-heading"><h3>Jar activity log</h3><span>{events.length} entries</span></div><div className="jar-log-filters"><label><CalendarDays size={14} /> From <input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label><label><CalendarDays size={14} /> To <input type="date" value={to} onChange={e => setTo(e.target.value)} /></label><label><Filter size={14} /><select value={kind} onChange={e => setKind(e.target.value)}><option value="all">All activity</option><option value="income">Income</option><option value="expense">Expenses</option><option value="investment">Investments</option><option value="transfer">Transfers</option><option value="budget">Budget funding</option><option value="goal">Goal funding</option></select></label></div>{events.length ? <div className="jar-log-list">{events.map(e => <div className="jar-log-row" key={`${e.kind}-${e.id}`}><span className={`log-kind ${e.kind}`}>{e.kind === "income" ? <ArrowDownLeft size={17} /> : e.kind === "expense" ? <ArrowUpRight size={17} /> : e.kind === "budget" ? <Wallet size={17} /> : e.kind === "goal" ? <Goal size={17} /> : e.kind === "transfer" ? <ArrowLeftRight size={17} /> : <Gem size={17} />}</span><div><strong>{e.label}</strong><small>{dateLabel(e.date)} · {e.kind === "budget" ? "Budget reservation" : e.kind === "goal" ? "Goal reservation" : e.kind === "transfer" ? "Jar transfer" : e.kind}</small></div><div className="log-amount"><strong className={e.cashChange > 0 ? "positive" : e.cashChange < 0 ? "negative" : ""}>{e.cashChange ? `${e.cashChange > 0 ? "+" : "−"}${format(Math.abs(e.cashChange), currency)}` : `${e.reservedChange < 0 ? "−" : "+"}${format(Math.abs(e.reservedChange), currency)} reserved`}</strong><small>Cash {format(jarCashAt(data, String(selected.id), e.date), currency)} · Free {format(jarAvailableAt(data, String(selected.id), e.date), currency)}</small></div>{(e.kind === "budget" || e.kind === "goal") && <button className="log-delete" title="Remove funding entry" aria-label="Remove funding entry" onClick={() => { const entity = e.kind === "budget" ? "budgetTransfers" : "goalTransfers"; const item = data[entity].find(row => row.id === e.id); if (item) remove(entity, item); }}><Trash2 size={15} /></button>}{e.kind === "transfer" && <button className="log-delete" title="Delete transfer" aria-label={`Delete transfer: ${e.label}`} onClick={() => { const item = (data.jarTransfers ?? []).find(row => row.id === e.id); if (item) setDeletingTransfer(item); }}><Trash2 size={15} /></button>}</div>)}</div> : <p className="jar-no-log">No activity matches these filters.</p>}</section></div></div></div>}
  <JarTransfersPanel data={data} currency={currency} commit={commit} say={say} />
  {deletingTransfer && <DeleteTransferDialog data={data} currency={currency} commit={commit} say={say} transfer={deletingTransfer} onClose={() => setDeletingTransfer(null)} />}
  </>;
}
