"use client";

import { createElement, useEffect, useState } from "react";
import BudgetDetails from "./budget-details";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Goal, Pencil, Plus, Trash2, Wallet, X } from "lucide-react";
import { amount, budgetCarryIn, budgetFunded, budgetSpent, goalSaved, jarAvailable, jarCash } from "@/lib/ledger";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import { formatMoney } from "@/lib/format";
import { resolveIcon } from "@/lib/icon-catalog";
import type { FundingRequest } from "./funding-dialog";

type Props = {
  data: FinanceData;
  currency: string;
  month: string;
  setMonth: (month: string) => void;
  open: (entity: Entity, item?: RecordItem) => void;
  remove: (entity: Entity, item: RecordItem) => Promise<void>;
  fund: (request: FundingRequest) => void;
  openBudgetTransaction?: (budget: RecordItem) => void;
};

const format = (n: number, currency: string) => formatMoney(n, currency);
const monthName = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const dateLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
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
    <div className="page-heading">
      <div>
        <div className="eyebrow">SPEND WITH INTENTION</div>
        <h1>Budgets</h1>
        <p>{useJars ? "Set a monthly limit and reserve money from a mapped jar. Tap any budget for details." : "Set monthly spending limits for each category. Tap any budget for details."}</p>
      </div>
      <button className="primary-btn heading-btn" onClick={() => open("budgets")}><Plus size={18} /> Create budget</button>
    </div>

    <div className="compact-stats">
      <div><span>Monthly limits</span><strong>{format(totalPlanned, currency)}</strong></div>
      <div><span>{useJars ? "Funded this month" : "Prior carry-over"}</span><strong className={!useJars && totalCarry > 0 ? "negative" : ""}>{format(useJars ? totalFunded : totalCarry, currency)}</strong></div>
      <div><span>Spent this month</span><strong className="negative">{format(totalSpent, currency)}</strong></div>
    </div>

    <div className="section-toolbar">
      <div>
        <h2>{useJars ? "Category allocations" : "Category budgets"}</h2>
        <p className="funding-subtitle">Tap a budget to view transactions, rollover{useJars ? ", funding" : ""} and actions.</p>
      </div>
      <div className="period-control">
        <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={17} /></button>
        <span><CalendarDays size={15} /> {monthName(month)}</span>
        <button type="button" aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={17} /></button>
      </div>
    </div>

    {data.budgets.length ? (
      <div className="cc-grid">
        {data.budgets.map(b => {
          const spent = budgetSpent(data, b, month);
          const limit = amount(b.amount);
          const carry = budgetCarryIn(data, b, month);
          const adjustedLimit = Math.max(0, limit - carry);
          const left = Math.max(0, adjustedLimit - spent);
          const over = spent > adjustedLimit;
          const pct = adjustedLimit ? Math.round((spent / adjustedLimit) * 100) : spent > 0 ? 100 : 0;
          const jar = useJars ? data.jars.find(j => j.id === b.jarId) : undefined;
          const cat = data.categories.find(c => c.name === b.category);
          const color = String(cat?.color || "#7466eb");
          return (
            <button
              type="button"
              className="cc-card"
              key={b.id}
              onClick={() => setSelectedBudgetId(String(b.id))}
              aria-label={`Open ${b.category} budget details`}
            >
              <div className="cc-top">
                <span className="cc-icon" style={{ background: `${color}1e`, color }}>
                  {createElement(resolveIcon(cat?.icon || "Wallet"), { size: 17, strokeWidth: 2 })}
                </span>
                <div className="cc-main">
                  <h3>{b.category}</h3>
                  <small>{useJars ? (jar?.name || "No jar mapped") : "Monthly limit"}{carry > 0 ? " · Carry-over" : ""}</small>
                </div>
                <div className="cc-val">
                  <strong className={over ? "negative" : ""}>{format(spent, currency)}</strong>
                  <small className="sensitive">of {format(adjustedLimit, currency)}</small>
                </div>
                <ChevronRight size={15} className="cc-chev" />
              </div>
              <div className="cc-bar">
                <span style={{ width: `${Math.min(100, pct)}%`, background: over ? "#e11d48" : pct >= 85 ? "#f59e0b" : color }} />
              </div>
              <div className="cc-meta">
                <span className={over ? "negative" : ""}>
                  {over ? <>Over by <b className="negative sensitive">{format(spent - adjustedLimit, currency)}</b></> : <><b className="sensitive">{format(left, currency)}</b> left</>}
                </span>
                <span className={`cc-pill ${over ? "danger" : pct >= 85 ? "warn" : "good"}`}>{pct}%</span>
              </div>
            </button>
          );
        })}
      </div>
    ) : (
      <div className="feature-empty">
        <Wallet size={28} />
        <h3>Make a plan for your money</h3>
        <p>{useJars ? "Create a category budget and map it to a jar." : "Create a monthly spending limit for any expense category."}</p>
        <button className="primary-btn" onClick={() => open("budgets")}><Plus size={16} /> Create budget</button>
      </div>
    )}

    {selectedBudget && (
      <BudgetDetails
        key={`${selectedBudget.id}-${month}`}
        budget={selectedBudget}
        data={data}
        currency={currency}
        month={month}
        onClose={() => setSelectedBudgetId("")}
        onEdit={() => { const b = selectedBudget; setSelectedBudgetId(""); open("budgets", b); }}
        onDelete={() => { void remove("budgets", selectedBudget); }}
        onFund={() => { const b = selectedBudget; setSelectedBudgetId(""); fund({ kind: "budget", jarId: String(b.jarId), targetId: String(b.id), month }); }}
        onRemoveTransfer={t => { void remove("budgetTransfers", t); }}
        onAddTransaction={() => { const b = selectedBudget; setSelectedBudgetId(""); if (openBudgetTransaction) openBudgetTransaction(b); else open("transactions"); }}
        onTransaction={transaction => { setSelectedBudgetId(""); open("transactions", transaction); }}
      />
    )}
  </>;
}

function GoalDetailsModal({
  goal,
  data,
  currency,
  onClose,
  onEdit,
  onDelete,
  onFund,
  onRemoveTransfer,
}: {
  goal: RecordItem;
  data: FinanceData;
  currency: string;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onFund: () => void;
  onRemoveTransfer: (t: RecordItem) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const useJars = isJarsEnabled(data);
  const saved = goalSaved(data, goal);
  const target = amount(goal.target);
  const remaining = Math.max(0, target - saved);
  const progress = target ? Math.min(100, Math.round((saved / target) * 100)) : 0;
  const color = String(goal.color || "#7466eb");
  const jar = useJars ? data.jars.find(j => j.id === goal.jarId) : undefined;
  const account = data.accounts.find(a => a.id === jar?.accountId);
  const history = useJars
    ? data.goalTransfers.filter(t => t.goalId === goal.id).sort((a, b) => String(b.date).localeCompare(String(a.date)))
    : [];

  return (
    <div className="modal-backdrop category-details-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="category-details-dialog" role="dialog" aria-modal="true" aria-label={`${goal.name} goal details`}>
        <div className="category-details-header">
          <span className="category-details-icon" style={{ background: `${color}20`, color }}>
            <Goal size={23} strokeWidth={1.8} />
          </span>
          <div>
            <span className="eyebrow">SAVINGS GOAL</span>
            <h2>{goal.name}</h2>
            <p>{useJars ? (jar ? `${jar.name} → ${account?.name || "Unmapped account"}` : "No jar mapped yet") : "Personal savings target"}{goal.deadline ? ` · Target ${dateLabel(String(goal.deadline))}` : ""}</p>
          </div>
          <button type="button" className="category-details-close" title="Close" aria-label="Close goal details" onClick={onClose}><X size={21} /></button>
        </div>

        <div className="category-details-body">
          <div className="category-details-actions">
            <button type="button" className="outline-btn" onClick={onEdit}><Pencil size={14} /> Edit</button>
            <button type="button" className="cd-danger-outline" onClick={onDelete}><Trash2 size={14} /> Delete</button>
            {useJars ? (
              <button type="button" className="primary-btn" disabled={!jar || saved >= target} onClick={onFund}>
                <Plus size={14} /> {jar ? "Fund from jar" : "Map a jar first"}
              </button>
            ) : (
              <button type="button" className="primary-btn" onClick={onEdit}>
                <Pencil size={14} /> Update saved amount
              </button>
            )}
          </div>

          <div className="cd-progress-card">
            <div className="cd-progress-head">
              <span>{progress >= 100 ? "Goal reached!" : `${format(remaining, currency)} remaining to reach target`}</span>
              <strong style={{ color: progress >= 100 ? "#10b981" : color }}>{progress}%</strong>
            </div>
            <div className="progress-track">
              <span style={{ width: `${progress}%`, background: progress >= 100 ? "#10b981" : color }} />
            </div>
          </div>

          <div className="cd-metrics">
            <div><small>Saved</small><strong className="positive sensitive">{format(saved, currency)}</strong></div>
            <div><small>Target</small><strong className="sensitive">{format(target, currency)}</strong></div>
            <div><small>To go</small><strong className="sensitive">{format(remaining, currency)}</strong></div>
          </div>

          <div className="cd-kv">
            <div><span>Opening savings</span><b className="sensitive">{format(amount(goal.saved), currency)}</b></div>
            {useJars && <div><span>Added from jar</span><b className="sensitive">{format(history.reduce((s, h) => s + amount(h.amount), 0), currency)}</b></div>}
            <div><span>Target date</span><b>{goal.deadline ? dateLabel(String(goal.deadline)) : "No deadline"}</b></div>
          </div>

          {useJars && jar && (
            <div className="goal-card-source" style={{ marginTop: 0, marginBottom: 14 }}>
              <div><span>Jar cash</span><strong className="sensitive">{format(jarCash(data, String(jar.id)), currency)}</strong></div>
              <div><span>Already reserved</span><strong className="sensitive">{format(Math.max(0, jarCash(data, String(jar.id)) - jarAvailable(data, String(jar.id))), currency)}</strong></div>
              <div><span>Free to save</span><strong className="positive sensitive">{format(jarAvailable(data, String(jar.id)), currency)}</strong></div>
              <small>Money stays in {account?.name || "the mapped bank account"} and is earmarked for {goal.name}.</small>
            </div>
          )}

          {useJars && (
            <>
              <div className="cd-section-title"><span>Funding history</span><span>{history.length}</span></div>
              {history.length ? (
                <div className="cd-list">
                  {history.map(h => (
                    <div className="cd-row" key={h.id}>
                      <div className="cd-row-main">
                        <strong>{h.note || "Reserved savings"}</strong>
                        <small>{dateLabel(String(h.date))}</small>
                      </div>
                      <strong className="cd-row-amt positive">+{format(amount(h.amount), currency)}</strong>
                      <button type="button" className="cd-row-del" title="Remove reservation" aria-label="Remove reservation" onClick={() => onRemoveTransfer(h)}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="cd-empty">No jar contributions yet. Tap &ldquo;Fund from jar&rdquo; above to set money aside.</div>
              )}
            </>
          )}

          <p className="account-detail-footnote" style={{ marginTop: 14 }}>
            {useJars
              ? "Opening savings is a starting balance. Funding entries reserve additional cash from the mapped jar without moving bank cash twice."
              : "Update the saved amount whenever you put money aside. Editing a goal does not alter your bank account balances."}
          </p>
        </div>
      </div>
    </div>
  );
}

export function GoalsView({ data, currency, open, remove, fund }: Props) {
  const useJars = isJarsEnabled(data);
  const [selectedGoalId, setSelectedGoalId] = useState("");
  const selectedGoal = data.goals.find(g => g.id === selectedGoalId);
  const totalTarget = data.goals.reduce((s, g) => s + amount(g.target), 0);
  const totalSaved = data.goals.reduce((s, g) => s + goalSaved(data, g), 0);

  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow">DREAM IT. PLAN IT. DO IT.</div>
        <h1>Savings goals</h1>
        <p>{useJars ? "Set aside funds from a mapped jar. Tap any goal to view details and fund it." : "Set savings targets and track milestones. Tap any goal for details."}</p>
      </div>
      <button className="primary-btn heading-btn" onClick={() => open("goals")}><Plus size={18} /> New goal</button>
    </div>

    <div className="compact-stats">
      <div><span>Total targets</span><strong>{format(totalTarget, currency)}</strong></div>
      <div><span>Saved so far</span><strong className="positive">{format(totalSaved, currency)}</strong></div>
      <div><span>Remaining</span><strong>{format(Math.max(0, totalTarget - totalSaved), currency)}</strong></div>
    </div>

    <div className="section-toolbar">
      <h2>Your goals</h2>
      <span className="cc-tap-hint">{data.goals.length} goal{data.goals.length !== 1 ? "s" : ""} · tap to open</span>
    </div>

    {data.goals.length ? (
      <div className="cc-grid">
        {data.goals.map(g => {
          const saved = goalSaved(data, g);
          const target = amount(g.target);
          const progress = target ? Math.min(100, Math.round((saved / target) * 100)) : 0;
          const color = String(g.color || "#7466eb");
          const jar = useJars ? data.jars.find(j => j.id === g.jarId) : undefined;
          const done = progress >= 100;
          return (
            <button
              type="button"
              className="cc-card"
              key={g.id}
              onClick={() => setSelectedGoalId(String(g.id))}
              aria-label={`Open ${g.name} goal details`}
            >
              <div className="cc-top">
                <span className="cc-icon" style={{ background: `${color}1e`, color }}>
                  <Goal size={17} strokeWidth={2} />
                </span>
                <div className="cc-main">
                  <h3>{g.name}</h3>
                  <small>{g.deadline ? `Due ${shortDate(String(g.deadline))}` : (useJars && jar ? jar.name : "No deadline")}</small>
                </div>
                <div className="cc-val">
                  <strong className={done ? "positive" : ""}>{format(saved, currency)}</strong>
                  <small className="sensitive">of {format(target, currency)}</small>
                </div>
                <ChevronRight size={15} className="cc-chev" />
              </div>
              <div className="cc-bar">
                <span style={{ width: `${progress}%`, background: done ? "#10b981" : color }} />
              </div>
              <div className="cc-meta">
                <span>{done ? "Target reached" : <><b className="sensitive">{format(Math.max(0, target - saved), currency)}</b> to go</>}</span>
                <span className={`cc-pill ${done ? "good" : "info"}`}>{done ? <><Check size={10} /> Done</> : `${progress}%`}</span>
              </div>
            </button>
          );
        })}
      </div>
    ) : (
      <div className="feature-empty">
        <Goal size={28} />
        <h3>Big dreams start small</h3>
        <p>{useJars ? "Create a savings goal, map it to a jar and start saving." : "Create a savings goal with a target amount and track your progress."}</p>
        <button className="primary-btn" onClick={() => open("goals")}><Plus size={16} /> Create a goal</button>
      </div>
    )}

    {selectedGoal && (
      <GoalDetailsModal
        goal={selectedGoal}
        data={data}
        currency={currency}
        onClose={() => setSelectedGoalId("")}
        onEdit={() => { const g = selectedGoal; setSelectedGoalId(""); open("goals", g); }}
        onDelete={() => { void remove("goals", selectedGoal); }}
        onFund={() => { const g = selectedGoal; setSelectedGoalId(""); fund({ kind: "goal", jarId: String(g.jarId || ""), targetId: String(g.id) }); }}
        onRemoveTransfer={t => { void remove("goalTransfers", t); }}
      />
    )}
  </>;
}
