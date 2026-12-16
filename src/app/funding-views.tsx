"use client";

import { useState } from "react";
import BudgetDetails from "./budget-details";
import { ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, CreditCard, Goal, Pencil, Plus, Trash2, Wallet } from "lucide-react";
import { amount, budgetCarryIn, budgetCarryOut, budgetFunded, budgetRemaining, budgetSpent, goalSaved, jarAvailable, jarCash } from "@/lib/ledger";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import { formatMoney } from "@/lib/format";
import type { FundingRequest } from "./funding-dialog";

type Props = { data: FinanceData; currency: string; month: string; setMonth: (month: string) => void; open: (entity: Entity, item?: RecordItem) => void; remove: (entity: Entity, item: RecordItem) => Promise<void>; fund: (request: FundingRequest) => void; openBudgetTransaction?: (budget: RecordItem) => void };
const format = (n: number, currency: string) => formatMoney(n, currency);
const monthName = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const dateLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const shiftMonth = (month: string, delta: number) => { const [y, m] = month.split("-").map(Number); const d = new Date(y, m - 1 + delta, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

export function BudgetView({ data, currency, month, setMonth, open, remove, fund, openBudgetTransaction }: Props) {
  const useJars = isJarsEnabled(data);
  const totalPlanned = data.budgets.reduce((s, b) => s + amount(b.amount), 0);
  const totalFunded = data.budgets.reduce((s, b) => s + budgetFunded(data, String(b.id), month), 0);
  const totalCarry = data.budgets.reduce((s, b) => s + budgetCarryIn(data, b, month), 0);
  const totalSpent = data.budgets.reduce((s, b) => s + budgetSpent(data, b, month), 0);
  const [selectedBudgetId, setSelectedBudgetId] = useState("");
  const selectedBudget = data.budgets.find(b => b.id === selectedBudgetId);
  return <>
    <div className="page-heading"><div><div className="eyebrow">SPEND WITH INTENTION</div><h1>Budgets</h1><p>{useJars ? "Set a monthly limit, then reserve money from a mapped jar for each category." : "Set monthly spending limits for each expense category and stay on track."}</p></div><button className="primary-btn heading-btn" onClick={() => open("budgets")}><Plus size={18} /> Create budget</button></div>
    <div className="compact-stats"><div><span>Recurring monthly limits</span><strong>{format(totalPlanned, currency)}</strong></div><div><span>Carry from prior months</span><strong className={totalCarry > 0 ? "negative" : "positive"}>{format(totalCarry, currency)}</strong></div><div><span>Spent in categories</span><strong className="negative">{format(totalSpent, currency)}</strong></div></div>
    <div className="section-toolbar"><div><h2>{useJars ? "Category allocations" : "Category budgets"}</h2><p className="funding-subtitle">{useJars ? `${format(totalFunded, currency)} funded this month. Unused limit repeats monthly; overspending reduces the next allotment.` : "Limits repeat monthly; overspending carries forward to reduce next month’s allowance."}</p></div><div className="period-control"><button aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={17} /></button><span><CalendarDays size={15} /> {monthName(month)}</span><button aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={17} /></button></div></div>
    {data.budgets.length ? <div className="tile-grid funding-grid">{data.budgets.map(b => {
      const spent = budgetSpent(data, b, month);
      const limit = amount(b.amount);
      const carry = budgetCarryIn(data, b, month);
      const nextCarry = budgetCarryOut(data, b, month);
      const adjustedLimit = Math.max(0, limit - carry);
      const funded = budgetFunded(data, String(b.id), month);
      const reserved = budgetRemaining(data, b, month);
      const jar = useJars ? data.jars.find(j => j.id === b.jarId) : undefined;
      const account = data.accounts.find(a => a.id === jar?.accountId);
      const history = useJars ? data.budgetTransfers.filter(t => t.budgetId === b.id && String(t.date).startsWith(month)) : [];
      const color = String(data.categories.find(c => c.name === b.category)?.color || "#7466eb");
      const left = Math.max(0, adjustedLimit - spent);
      return <div className="tile funding-tile" key={b.id}>
        <div className="tile-top"><span className="tile-icon" style={{ background: `${color}1e`, color }}><Wallet size={22} /></span><div className="tile-actions"><button title="Edit budget" onClick={() => open("budgets", b)}><Pencil size={16} /></button><button title="Delete budget" onClick={() => remove("budgets", b)}><Trash2 size={16} /></button></div></div>
        <button className="budget-open-trigger" onClick={() => setSelectedBudgetId(String(b.id))} title={`View ${b.category} expenses for ${monthName(month)}`}><h3>{b.category}</h3><span>View transactions <ArrowRight size={14} /></span></button>
        {useJars && <div className="funding-mapped"><CreditCard size={14} /> {jar ? `${jar.name} → ${account?.name || "Unmapped account"}` : "No jar mapped yet"}</div>}
        {carry > 0 && <div className="budget-rollover">{format(carry, currency)} carried from earlier overspending · {format(adjustedLimit, currency)} spendable before this month’s expenses</div>}
        <div className="funding-numbers">
          <div><small>MONTHLY LIMIT</small><strong>{format(limit, currency)}</strong></div>
          {useJars ? <div><small>FUNDED</small><strong>{format(funded, currency)}</strong></div> : <div><small>REMAINING</small><strong className={spent > adjustedLimit ? "negative" : "positive"}>{format(left, currency)}</strong></div>}
          <div><small>SPENT</small><strong>{format(spent, currency)}</strong></div>
        </div>
        <div className="progress-track"><span style={{ width: `${Math.min(100, adjustedLimit ? spent / adjustedLimit * 100 : spent > 0 ? 100 : 0)}%`, background: spent > adjustedLimit ? "#ed7474" : color }} /></div>
        <div className="funding-remaining">
          <span>Budget left <strong>{format(left, currency)}</strong></span>
          {useJars ? <span>Funded balance <strong>{format(reserved, currency)}</strong></span> : <span>{adjustedLimit ? `${Math.round(spent / adjustedLimit * 100)}% used` : spent > 0 ? "Over limit" : "0% used"}</span>}
        </div>
        {nextCarry > 0 && <div className="budget-next-carry">Next month’s {format(limit, currency)} allotment covers {format(nextCarry, currency)} first, leaving {format(Math.max(0, limit - nextCarry), currency)} before new spending{nextCarry > limit ? " (the rest carries forward again)" : ""}.</div>}
        {useJars && jar && <div className="funding-jar-available">Free cash in {jar.name}: <strong>{format(jarAvailable(data, String(jar.id)), currency)}</strong></div>}
        {useJars
          ? <button className="funding-action" disabled={!jar || month > new Date().toISOString().slice(0, 7) || funded >= limit} onClick={() => fund({ kind: "budget", jarId: String(jar?.id || ""), targetId: String(b.id), month })}><Plus size={15} /> {jar ? "Fund from jar" : "Map a jar to fund"} <ArrowRight size={15} /></button>
          : <button className="funding-action" onClick={() => { if (openBudgetTransaction) openBudgetTransaction(b); else open("transactions"); }}><Plus size={15} /> Add expense <ArrowRight size={15} /></button>}
        {history.length > 0 && <div className="funding-history"><span>Funding this month</span>{history.map(h => <div key={h.id}><small>{dateLabel(String(h.date))} · {h.note || "Reserved funds"}</small><strong>{format(amount(h.amount), currency)}</strong><button title="Remove reservation" onClick={() => remove("budgetTransfers", h)}><Trash2 size={13} /></button></div>)}</div>}
      </div>;
    })}</div> : <div className="feature-empty"><Wallet size={30} /><h3>Make a plan for your money</h3><p>{useJars ? "Create a category budget and map it to a jar." : "Create a monthly spending limit for any expense category."}</p><button className="primary-btn" onClick={() => open("budgets")}><Plus size={16} /> Create budget</button></div>}
    <div className="feature-tip"><Wallet size={20} /><p>{useJars ? <><strong>No double deduction</strong><br />Funding a category earmarks jar money. An expense from that same jar and category reduces both bank cash and the funded category balance. It does not deduct jar cash a second time.</> : <><strong>How budgets work</strong><br />Every expense recorded in a budgeted category counts automatically toward its monthly limit. If you spend over the limit, the excess carries into next month’s allowance.</>}</p></div>
    {selectedBudget && <BudgetDetails key={`${selectedBudget.id}-${month}`} budget={selectedBudget} data={data} currency={currency} month={month} onClose={() => setSelectedBudgetId("")} onEdit={() => { setSelectedBudgetId(""); open("budgets", selectedBudget); }} onFund={() => { setSelectedBudgetId(""); fund({ kind: "budget", jarId: String(selectedBudget.jarId), targetId: String(selectedBudget.id), month }); }} onAddTransaction={() => { setSelectedBudgetId(""); if (openBudgetTransaction) openBudgetTransaction(selectedBudget); else open("transactions"); }} onTransaction={transaction => { setSelectedBudgetId(""); open("transactions", transaction); }} />}
  </>;
}

export function GoalsView({ data, currency, open, remove, fund }: Props) {
  const useJars = isJarsEnabled(data);
  const totalTarget = data.goals.reduce((s, g) => s + amount(g.target), 0);
  const totalSaved = data.goals.reduce((s, g) => s + goalSaved(data, g), 0);
  return <>
    <div className="page-heading"><div><div className="eyebrow">DREAM IT. PLAN IT. DO IT.</div><h1>Savings goals</h1><p>{useJars ? "Link a goal to a jar, then set aside funds without moving bank cash twice." : "Set savings targets, track your progress, and hit your milestones."}</p></div><button className="primary-btn heading-btn" onClick={() => open("goals")}><Plus size={18} /> New goal</button></div>
    <div className="compact-stats">
      <div><span>Total goal targets</span><strong>{format(totalTarget, currency)}</strong></div>
      <div><span>Saved towards goals</span><strong className="positive">{format(totalSaved, currency)}</strong></div>
      {useJars
        ? <div><span>Added from jars</span><strong>{format(data.goalTransfers.reduce((s, t) => s + amount(t.amount), 0), currency)}</strong></div>
        : <div><span>Remaining to save</span><strong>{format(Math.max(0, totalTarget - totalSaved), currency)}</strong></div>}
    </div>
    <div className="section-toolbar"><h2>Your goals</h2><span className="light-count">{data.goals.length} goal{data.goals.length !== 1 ? "s" : ""}</span></div>
    {data.goals.length ? <div className="tile-grid funding-grid">{data.goals.map(g => {
      const saved = goalSaved(data, g);
      const target = amount(g.target);
      const progress = target ? Math.min(100, Math.round(saved / target * 100)) : 0;
      const jar = useJars ? data.jars.find(j => j.id === g.jarId) : undefined;
      const account = data.accounts.find(a => a.id === jar?.accountId);
      const history = useJars ? data.goalTransfers.filter(t => t.goalId === g.id) : [];
      return <div className="tile goal-tile funding-tile" key={g.id}>
        <div className="tile-top"><span className="tile-icon" style={{ background: `${g.color}1e`, color: String(g.color) }}><Goal size={23} /></span><div className="tile-actions"><button title="Edit goal" onClick={() => open("goals", g)}><Pencil size={16} /></button><button title="Delete goal" onClick={() => remove("goals", g)}><Trash2 size={16} /></button></div></div>
        <h3>{g.name}</h3>
        {useJars && <div className="funding-mapped"><CreditCard size={14} /> {jar ? `${jar.name} → ${account?.name || "Unmapped account"}` : "No jar mapped yet"}</div>}
        <div className="goal-amount"><strong>{format(saved, currency)}</strong><span>of {format(target, currency)}</span></div>
        <div className="progress-track"><span style={{ width: `${progress}%`, background: String(g.color || "#7466eb") }} /></div>
        <div className="goal-footer"><span>{progress}% complete · {format(Math.max(0, target - saved), currency)} to go</span></div>
        {g.deadline && <p>Target date: {new Date(`${g.deadline}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</p>}
        {useJars && jar && <div className="goal-card-source"><div><span>Jar cash</span><strong>{format(jarCash(data, String(jar.id)), currency)}</strong></div><div><span>Already reserved</span><strong>{format(Math.max(0, jarCash(data, String(jar.id)) - jarAvailable(data, String(jar.id))), currency)}</strong></div><div><span>Free to save</span><strong className="positive">{format(jarAvailable(data, String(jar.id)), currency)}</strong></div><small>Money stays in {account?.name || "the mapped bank account"} and is earmarked for {g.name}.</small></div>}
        {useJars
          ? <button className="funding-action" disabled={!jar || saved >= target} onClick={() => fund({ kind: "goal", jarId: String(jar?.id || ""), targetId: String(g.id) })}><Plus size={15} /> {jar ? "Fund from jar" : "Map a jar to fund"} <ArrowRight size={15} /></button>
          : <button className="funding-action" onClick={() => open("goals", g)}><Pencil size={14} /> Update saved amount <ArrowRight size={15} /></button>}
        {history.length > 0 && <div className="funding-history"><span>Saved from jars</span>{history.map(h => <div key={h.id}><small>{dateLabel(String(h.date))} · {h.note || "Reserved savings"}</small><strong>{format(amount(h.amount), currency)}</strong><button title="Remove reservation" onClick={() => remove("goalTransfers", h)}><Trash2 size={13} /></button></div>)}</div>}
      </div>;
    })}</div> : <div className="feature-empty"><Goal size={30} /><h3>Big dreams start small</h3><p>{useJars ? "Create a savings goal, map it to a jar and start saving." : "Create a savings goal with a target amount and track your progress."}</p><button className="primary-btn" onClick={() => open("goals")}><Plus size={16} /> Create a goal</button></div>}
    <div className="feature-tip"><Check size={20} /><p>{useJars ? <><strong>About existing savings</strong><br />The “saved so far” amount is a starting balance for older goals. New funding entries reserve additional cash from the mapped jar. Reservations do not change your bank account balance.</> : <><strong>Tracking progress</strong><br />Update the saved amount on any goal whenever you set money aside. Editing a goal does not alter your bank account balances.</>}</p></div>
  </>;
}
