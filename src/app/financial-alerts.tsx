"use client";

import { useMemo, useState } from "react";
import { ArrowRight, BellRing, CalendarDays, Check, CircleCheck, CreditCard, TriangleAlert, Wallet } from "lucide-react";
import { amount, budgetCarryIn, budgetSpent } from "@/lib/ledger";
import { addDays, upcomingCardReminders } from "@/lib/notification-planner";
import { frequencyLabel, occurrencePaid, occurrencesInRange } from "@/lib/recurrence";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import type { ConfirmFn } from "./confirm-dialog";

type Props = {
  data: FinanceData;
  currency: string;
  commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>;
  navigate: (section: string, month?: string) => void;
  say: (message: string) => void;
  confirm?: ConfirmFn;
};

const money = (value: number, currency: string) => {
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: currency === "JPY" ? 0 : 2 }).format(value || 0);
};
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export default function FinancialAlerts({ data, currency, commit, navigate, say, confirm }: Props) {
  const [paying, setPaying] = useState("");
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const thisMonth = today.slice(0, 7);
  const useJars = isJarsEnabled(data);

  const bills = useMemo(() => {
    const from = addDays(today, -14);
    const to = addDays(today, 7);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    return data.recurring
      .filter(r => r.active !== "no")
      .flatMap(recurring =>
        occurrencesInRange(recurring, from, to)
          .filter(due => !occurrencePaid(recurring, data, due))
          .map(due => {
            const daysAway = Math.round((Date.parse(`${due}T00:00:00Z`) - todayMs) / 86_400_000);
            return { recurring, period: due.slice(0, 7), due, daysAway, overdue: daysAway < 0, dueToday: daysAway === 0 };
          }),
      )
      .sort((a, b) => a.due.localeCompare(b.due))
      .slice(0, 4);
  }, [data, today]);

  const cardBills = useMemo(() => upcomingCardReminders(data, today, 10, 14).slice(0, 4), [data, today]);

  const budgets = useMemo(() => {
    return data.budgets
      .map(budget => {
        const limit = amount(budget.amount);
        const spent = budgetSpent(data, budget, thisMonth, today);
        const carry = budgetCarryIn(data, budget, thisMonth);
        const adjustedLimit = Math.max(0, limit - carry);
        return { budget, limit, spent, carry, adjustedLimit, percent: adjustedLimit ? Math.round((spent / adjustedLimit) * 100) : carry > 0 ? 100 : 0 };
      })
      .filter(entry => entry.limit > 0 && (entry.percent >= 80 || entry.carry > 0))
      .sort((a, b) => b.percent - a.percent)
      .slice(0, 3);
  }, [data, thisMonth, today]);

  const totalCount = bills.length + cardBills.length + budgets.length;
  if (!totalCount) return null;

  const urgentCount =
    bills.filter(b => b.overdue || b.dueToday).length +
    cardBills.filter(c => c.overdue || c.dueToday).length +
    budgets.filter(b => b.percent >= 100).length;

  async function recordPaid(recurring: RecordItem, due: string) {
    if (paying || due > today) return;
    const linkedJar = data.jars.find(j => j.id === recurring.jarId);
    const jar = useJars ? linkedJar : undefined;
    const account = data.accounts.find(a => a.id === (jar?.accountId || recurring.accountId || linkedJar?.accountId));
    if ((useJars && !jar) || !account) return say(useJars ? "Map this payment to a jar with an account before recording it." : "Link this payment to an account before recording it.");
    const sourceLabel = jar ? `${jar.name} · ${account.name}` : String(account.name);
    const ok = confirm
      ? await confirm({
          title: `Mark ${recurring.name} as paid?`,
          message: `Record ${money(amount(recurring.amount), currency)} as an expense for ${dateLabel(due)}.`,
          detail: `From ${sourceLabel}`,
          confirmLabel: "Record payment",
          tone: "success",
          icon: "check",
        })
      : window.confirm(`Have you paid ${recurring.name} (${money(amount(recurring.amount), currency)})? This will record an expense from ${sourceLabel}.`);
    if (!ok) return;
    const key = `${recurring.id}-${due}`;
    setPaying(key);
    try {
      await commit("transactions", "create", {
        id: crypto.randomUUID(),
        date: due,
        type: "expense",
        amount: amount(recurring.amount),
        category: recurring.category,
        account: account.name,
        accountId: account.id,
        note: recurring.name,
        createdAt: new Date().toISOString(),
        jarId: jar ? jar.id : "",
        allocations: "",
        recurringId: recurring.id,
      });
      say(`${recurring.name} recorded for ${dateLabel(due)}. Your ${jar ? "jar and account balances were" : "account balance was"} updated.`);
    } catch (error) {
      say(error instanceof Error ? error.message : "Could not record this payment.");
    } finally {
      setPaying("");
    }
  }

  return (
    <section className="panel attention-panel" aria-label="Reminders and alerts">
      <div className="attention-heading">
        <span className={`attention-heading-icon ${urgentCount > 0 ? "urgent" : ""}`}>
          <BellRing size={18} />
        </span>
        <div>
          <h2>Needs your attention</h2>
          <p>Credit card dues, recurring bills and budget limits — updated live</p>
        </div>
        <div className="attention-pills">
          {urgentCount > 0 && <span className="attention-pill urgent">{urgentCount} urgent</span>}
          <span className="attention-count">{totalCount} reminder{totalCount === 1 ? "" : "s"}</span>
        </div>
      </div>

      <div className="attention-grid">
        {cardBills.length > 0 && (
          <div className="attention-group">
            <div className="attention-group-title">
              <CreditCard size={14} />
              <strong>Credit card bills</strong>
              <button type="button" onClick={() => navigate("credit-cards")}>View all <ArrowRight size={12} /></button>
            </div>
            <div className="attention-list">
              {cardBills.map(({ card, due, daysAway, owed, utilizationPct, overdue, dueToday }) => {
                const tone = overdue || dueToday ? "late" : daysAway <= 3 ? "soon" : "calm";
                const tag = overdue ? `${Math.abs(daysAway)}d overdue` : dueToday ? "Due today" : `In ${daysAway}d`;
                return (
                  <div className={`attention-row ${tone}`} key={`${card.id}-${due}`}>
                    <span className={`attention-status ${tone}`} style={!overdue && !dueToday ? { background: `${card.color || "#7466eb"}1f`, color: String(card.color || "#7466eb") } : undefined}>
                      {overdue ? <TriangleAlert size={16} /> : <CreditCard size={16} />}
                    </span>
                    <div className="attention-row-main">
                      <div className="attention-row-top">
                        <strong>{card.name}</strong>
                        <span className={`attention-tag ${tone}`}>{tag}</span>
                      </div>
                      <small>Due {dateLabel(due)}{utilizationPct > 0 ? ` · ${utilizationPct}% limit used` : ""}</small>
                    </div>
                    <div className="attention-right">
                      <strong className="attention-value">{money(owed, currency)}</strong>
                      <button type="button" className="attention-cta" onClick={() => navigate("credit-cards")}>
                        Pay <ArrowRight size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {bills.length > 0 && (
          <div className="attention-group">
            <div className="attention-group-title">
              <CalendarDays size={14} />
              <strong>Recurring payments</strong>
              <button type="button" onClick={() => navigate("recurring", thisMonth)}>View all <ArrowRight size={12} /></button>
            </div>
            <div className="attention-list">
              {bills.map(({ recurring, period, due, daysAway, overdue, dueToday }) => {
                const key = `${recurring.id}-${due}`;
                const jar = data.jars.find(j => j.id === recurring.jarId);
                const tone = overdue || dueToday ? "late" : "soon";
                const tag = overdue ? `${Math.abs(daysAway)}d overdue` : dueToday ? "Due today" : `In ${daysAway}d`;
                return (
                  <div className={`attention-row ${tone}`} key={key}>
                    <span className={`attention-status ${tone}`}>
                      {overdue ? <TriangleAlert size={16} /> : <CalendarDays size={16} />}
                    </span>
                    <div className="attention-row-main">
                      <div className="attention-row-top">
                        <strong>{recurring.name}</strong>
                        <span className={`attention-tag ${tone}`}>{tag}</span>
                      </div>
                      <small>{dateLabel(due)} · {frequencyLabel(recurring)} · {useJars ? (jar?.name || "Unmapped jar") : (data.accounts.find(a => a.id === (recurring.accountId || jar?.accountId))?.name || "Account")}</small>
                    </div>
                    <div className="attention-right">
                      <strong className="attention-value">{money(amount(recurring.amount), currency)}</strong>
                      {due <= today ? (
                        <button type="button" className="attention-pay" disabled={!!paying} onClick={() => recordPaid(recurring, due)}>
                          {paying === key ? "Saving…" : <><Check size={12} /> Paid</>}
                        </button>
                      ) : (
                        <button type="button" className="attention-view" aria-label={`View ${recurring.name}`} onClick={() => navigate("recurring", period)}>
                          <ArrowRight size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {budgets.length > 0 && (
          <div className="attention-group">
            <div className="attention-group-title">
              <Wallet size={14} />
              <strong>Budgets to watch</strong>
              <button type="button" onClick={() => navigate("budgets", thisMonth)}>View all <ArrowRight size={12} /></button>
            </div>
            <div className="attention-list">
              {budgets.map(({ budget, spent, carry, adjustedLimit, percent }) => {
                const over = percent >= 100;
                return (
                  <button type="button" className={`attention-budget ${over ? "late" : "soon"}`} key={budget.id} onClick={() => navigate("budgets", thisMonth)}>
                    <span className={`attention-status ${over ? "late" : "soon"}`}>
                      {over ? <TriangleAlert size={16} /> : <Wallet size={16} />}
                    </span>
                    <span className="attention-row-main">
                      <span className="attention-row-top">
                        <strong>{budget.category}</strong>
                        <span className={`attention-tag ${over ? "late" : "soon"}`}>{over ? "Over" : `${percent}%`}</span>
                      </span>
                      <span className="attention-meter"><i style={{ width: `${Math.min(100, percent)}%` }} /></span>
                      <small>{carry > 0 ? `${money(carry, currency)} carried over · ` : ""}{money(spent, currency)} / {money(adjustedLimit, currency)}</small>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <div className="attention-foot">
        <CircleCheck size={14} />
        <span>Reminders only — nothing is charged automatically. Tap “Paid” or “Pay” to record when settled.</span>
      </div>
    </section>
  );
}
