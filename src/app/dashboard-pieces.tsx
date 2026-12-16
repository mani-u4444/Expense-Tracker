"use client";

import { createContext, createElement, useContext, useState, type ReactNode } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Copy, Pencil, Plus, ReceiptText } from "lucide-react";
import { allocationsFor } from "@/lib/ledger";
import { isCreditPurchase } from "@/lib/liabilities";
import { resolveIcon } from "@/lib/icon-catalog";
import { formatDay, formatDayHeading, formatMoney, formatMonth, shiftYearMonth } from "@/lib/format";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";

type DashboardContextValue = { data: FinanceData; month: string; setMonth: (month: string) => void; currency: string; open: (entity: Entity, item?: RecordItem) => void };
export const DashboardContext = createContext<DashboardContextValue | null>(null);
function useDashboard() { const context = useContext(DashboardContext); if (!context) throw new Error("Dashboard context is missing"); return context; }

function TxIcon({ name, type }: { name: string; type: string }) {
  const { data } = useDashboard();
  const category = data.categories.find(c => c.name === name);
  return <span className="tx-icon" style={{ background: `${category?.color || "#9ba7b7"}1d`, color: String(category?.color || "#9ba7b7") }}>{createElement(resolveIcon(category?.icon || (type === "income" ? "BriefcaseBusiness" : "MoreHorizontal")), { size: 19, strokeWidth: 2 })}</span>;
}

export function Empty({ title, detail, entity }: { title: string; detail: string; entity?: Entity }) {
  const { open } = useDashboard();
  return <div className="empty-state"><span className="empty-icon"><ReceiptText size={27} /></span><h3>{title}</h3><p>{detail}</p>{entity && <button className="primary-btn" onClick={() => open(entity)}><Plus size={16} /> Add {entity.slice(0, -1)}</button>}</div>;
}

export function Period() {
  const { month, setMonth } = useDashboard();
  const [currentMonth] = useState(() => new Date().toISOString().slice(0, 7));
  return (
    <div className="period-wrap">
      <div className="period-control">
        <button type="button" aria-label="Previous month" onClick={() => setMonth(shiftYearMonth(month, -1))}><ChevronLeft size={17} /></button>
        <span><CalendarDays size={15} /> {formatMonth(month)}</span>
        <button type="button" aria-label="Next month" onClick={() => setMonth(shiftYearMonth(month, 1))}><ChevronRight size={17} /></button>
      </div>
      {month !== currentMonth && (
        <button type="button" className="period-today" title="Jump back to current month" onClick={() => setMonth(currentMonth)}>Today</button>
      )}
    </div>
  );
}

function TxRow({ t, onDuplicate }: { t: RecordItem; onDuplicate?: (item: RecordItem) => void }) {
  const { data, currency, open } = useDashboard();
  const useJars = isJarsEnabled(data);
  const jar = useJars ? data.jars.find(j => j.id === t.jarId) : undefined;
  return (
    <div className="transaction-row">
      <TxIcon name={String(t.category)} type={String(t.type)} />
      <div className="transaction-main">
        <strong>{t.note || t.category}</strong>
        <span>{t.loanAction === "cardPayment" ? `Card payment · ${data.creditCards.find(card => card.id === t.cardId)?.name || "Card"} · ${t.account}` : t.loanAction ? `${t.loanAction === "borrow" ? "Borrowed" : t.loanAction === "repay" ? "Paid back" : t.loanAction === "lend" ? "Lent out" : "Collected"} · ${data.debts.find(debt => debt.id === t.loanId)?.name || "Loan"}` : isCreditPurchase(t) ? `${data.creditCards.find(card => card.id === t.cardId)?.name || "Credit card"}${jar ? ` · ${jar.name}` : ` · ${t.category}`}` : `${t.category} · ${allocationsFor(t).length ? (useJars ? "Split across jars" : "Multiple accounts") : jar ? `${jar.name} · ${t.account}` : t.account}`}</span>
      </div>
      <span className="transaction-date">{formatDay(String(t.date))}</span>
      <strong className={`transaction-amount ${t.type === "income" ? "positive" : ""}`}>{t.type === "income" ? "+" : "−"}{formatMoney(Number(t.amount) || 0, currency)}</strong>
      <div className="tx-row-actions">
        {onDuplicate && !t.loanAction && (
          <button type="button" className="icon-button row-action" title="Duplicate transaction" aria-label={`Duplicate ${t.note || t.category}`} onClick={() => onDuplicate(t)}><Copy size={14} /></button>
        )}
        <button type="button" className="icon-button row-action" title="Edit transaction" aria-label={`Edit ${t.note || t.category}`} onClick={() => open("transactions", t)}><Pencil size={15} /></button>
      </div>
    </div>
  );
}

export function TransactionRows({ rows, grouped = false, onDuplicate }: { rows: RecordItem[]; grouped?: boolean; onDuplicate?: (item: RecordItem) => void }) {
  const { currency } = useDashboard();
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  if (!rows.length) return <Empty title="Nothing here yet" detail="Add a transaction to start tracking your money." entity="transactions" />;
  if (!grouped) {
    return <div className="transaction-list">{rows.map(t => <TxRow key={t.id} t={t} onDuplicate={onDuplicate} />)}</div>;
  }
  const groups: { date: string; items: RecordItem[]; net: number }[] = [];
  for (const t of rows) {
    const d = String(t.date || "");
    const delta = (t.type === "income" ? 1 : -1) * (Number(t.amount) || 0);
    const last = groups[groups.length - 1];
    if (last && last.date === d) { last.items.push(t); last.net += delta; }
    else groups.push({ date: d, items: [t], net: delta });
  }
  return (
    <div className="transaction-list">
      {groups.map(g => (
        <div key={g.date} className="txg-group">
          <div className="txg-head">
            <strong>{formatDayHeading(g.date, today)}</strong>
            <span className={`sensitive ${g.net > 0 ? "positive" : g.net < 0 ? "negative" : ""}`}>
              {g.net > 0 ? "+" : g.net < 0 ? "−" : ""}{formatMoney(Math.abs(g.net), currency)}
            </span>
          </div>
          {g.items.map(t => <TxRow key={t.id} t={t} onDuplicate={onDuplicate} />)}
        </div>
      ))}
    </div>
  );
}

export function DashboardProvider({ value, children }: { value: DashboardContextValue; children: ReactNode }) {
  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}
