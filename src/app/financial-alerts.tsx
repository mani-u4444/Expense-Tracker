"use client";

import { useState } from "react";
import { ArrowRight, BellRing, CalendarDays, Check, CircleCheck, TriangleAlert, Wallet } from "lucide-react";
import { amount, budgetCarryIn, budgetSpent, dueDateForMonth, recurringStatus } from "@/lib/ledger";
import type { Entity, FinanceData, RecordItem } from "@/lib/finance";

type Props = {
  data: FinanceData;
  currency: string;
  commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>;
  navigate: (section: string, month?: string) => void;
  say: (message: string) => void;
};
const money = (value: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value || 0);
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const monthShift = (month: string, by: number) => { const [year, m] = month.split("-").map(Number); const d = new Date(year, m - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

export default function FinancialAlerts({ data, currency, commit, navigate, say }: Props) {
  const [paying, setPaying] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  const thisMonth = today.slice(0, 7);
  const horizon = new Date(`${today}T12:00:00`);
  horizon.setDate(horizon.getDate() + 7);
  const horizonISO = horizon.toISOString().slice(0, 10);
  const periods = [monthShift(thisMonth, -1), thisMonth, monthShift(thisMonth, 1)];
  const bills = data.recurring.flatMap(recurring => periods.flatMap(period => {
    const status = recurringStatus(recurring, data, period);
    if (status === "paid" || status === "inactive") return [];
    const due = dueDateForMonth(recurring, period);
    if (due > horizonISO) return [];
    return [{ recurring, period, due, overdue: due < today, dueToday: due === today }];
  })).sort((a, b) => a.due.localeCompare(b.due)).slice(0, 4);
  const budgets = data.budgets.map(budget => {
    const limit = amount(budget.amount);
    const spent = budgetSpent(data, budget, thisMonth, today);
    const carry = budgetCarryIn(data, budget, thisMonth);
    const adjustedLimit = Math.max(0, limit - carry);
    return { budget, limit, spent, carry, adjustedLimit, percent: adjustedLimit ? Math.round(spent / adjustedLimit * 100) : carry > 0 ? 100 : 0 };
  }).filter(entry => entry.limit > 0 && (entry.percent >= 80 || entry.carry > 0)).sort((a, b) => b.percent - a.percent).slice(0, 3);
  if (!bills.length && !budgets.length) return null;

  async function recordPaid(recurring: RecordItem, period: string, due: string) {
    if (paying || due > today) return;
    const jar = data.jars.find(j => j.id === recurring.jarId);
    const account = data.accounts.find(a => a.id === jar?.accountId);
    if (!jar || !account) return say("Map this payment to a jar with an account before recording it.");
    if (!window.confirm(`Have you paid ${recurring.name} (${money(amount(recurring.amount), currency)})? This will record an expense from ${jar.name} and ${account.name}.`)) return;
    setPaying(`${recurring.id}-${period}`);
    try {
      await commit("transactions", "create", { id: crypto.randomUUID(), date: due, type: "expense", amount: amount(recurring.amount), category: recurring.category, account: account.name, accountId: account.id, note: recurring.name, createdAt: new Date().toISOString(), jarId: jar.id, allocations: "", recurringId: recurring.id });
      say(`${recurring.name} recorded for ${period}. Your jar and account balances were updated.`);
    } catch (error) { say(error instanceof Error ? error.message : "Could not record this payment."); }
    finally { setPaying(""); }
  }

  return <section className="panel attention-panel"><div className="attention-heading"><span className="attention-heading-icon"><BellRing size={19} /></span><div><h2>Needs your attention</h2><p>Upcoming payments and budget limits, based on today</p></div><span className="attention-count">{bills.length + budgets.length} updates</span></div><div className="attention-grid">{bills.length > 0 && <div className="attention-group"><div className="attention-group-title"><CalendarDays size={15} /><strong>Payments</strong><button onClick={() => navigate("recurring", thisMonth)}>View all <ArrowRight size={13} /></button></div>{bills.map(({ recurring, period, due, overdue, dueToday }) => { const key = `${recurring.id}-${period}`; const jar = data.jars.find(j => j.id === recurring.jarId); return <div className="attention-row" key={key}><span className={`attention-status ${overdue ? "late" : "soon"}`}>{overdue ? <TriangleAlert size={17} /> : <CalendarDays size={17} />}</span><div className="attention-row-main"><strong>{recurring.name}</strong><small>{overdue ? "Overdue" : dueToday ? "Due today" : "Coming up"} · {dateLabel(due)} · {jar?.name || "Unmapped jar"}</small></div><strong className="attention-value">{money(amount(recurring.amount), currency)}</strong>{due <= today ? <button className="attention-pay" disabled={!!paying} onClick={() => recordPaid(recurring, period, due)}>{paying === key ? "Saving..." : <><Check size={13} /> Paid</>}</button> : <button className="attention-view" onClick={() => navigate("recurring", period)}><ArrowRight size={16} /></button>}</div>; })}</div>}{budgets.length > 0 && <div className="attention-group"><div className="attention-group-title"><Wallet size={15} /><strong>Budgets to watch</strong><button onClick={() => navigate("budgets", thisMonth)}>View all <ArrowRight size={13} /></button></div>{budgets.map(({ budget, limit, spent, carry, adjustedLimit, percent }) => <button className="attention-budget" key={budget.id} onClick={() => navigate("budgets", thisMonth)}><span className={`attention-status ${percent >= 100 ? "late" : "soon"}`}>{percent >= 100 ? <TriangleAlert size={17} /> : <Wallet size={17} />}</span><span className="attention-row-main"><strong>{budget.category}</strong><small>{carry > 0 ? `${money(carry, currency)} carried over` : percent >= 100 ? "Over adjusted limit" : "Approaching your limit"} · {money(Math.max(0, adjustedLimit - spent), currency)} left</small></span><span className="attention-budget-amount"><strong>{percent}%</strong><small>{money(spent, currency)} / {money(adjustedLimit, currency)} adjusted (base {money(limit, currency)})</small></span></button>)}</div>}</div><div className="attention-foot"><CircleCheck size={14} /><span>Payments are never charged automatically. “Paid” records an expense only after you confirm.</span></div></section>;
}
