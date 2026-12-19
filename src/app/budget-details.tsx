"use client";

import { createElement, useEffect, useState } from "react";
import { CalendarDays, CreditCard, Download, Pencil, Plus, ReceiptText, Trash2, Wallet, X } from "lucide-react";
import { amount, budgetCarryIn, budgetCarryOut, budgetFunded, budgetRemaining, budgetSpent, jarAvailable } from "@/lib/ledger";
import { isCreditPurchase, isOperatingTransaction } from "@/lib/liabilities";
import { resolveIcon } from "@/lib/icon-catalog";
import { formatMoney } from "@/lib/format";
import { isJarsEnabled, type FinanceData, type RecordItem } from "@/lib/finance";

type Props = {
  budget: RecordItem;
  data: FinanceData;
  currency: string;
  month: string;
  onClose: () => void;
  onEdit: () => void;
  onDelete?: () => void;
  onFund: () => void;
  onRemoveTransfer?: (transfer: RecordItem) => void;
  onAddTransaction: () => void;
  onTransaction: (transaction: RecordItem) => void;
};

const money = (value: number, currency: string) => formatMoney(value, currency);
const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const monthLabel = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const endOfMonth = (month: string) => { const [year, selectedMonth] = month.split("-").map(Number); return `${month}-${String(new Date(year, selectedMonth, 0).getDate()).padStart(2, "0")}`; };

export default function BudgetDetails({ budget, data, currency, month, onClose, onEdit, onDelete, onFund, onRemoveTransfer, onAddTransaction, onTransaction }: Props) {
  const [from, setFrom] = useState(`${month}-01`);
  const [to, setTo] = useState(endOfMonth(month));
  const [preset, setPreset] = useState("budget");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const useJars = isJarsEnabled(data);
  const category = data.categories.find(item => item.type === "expense" && item.name === budget.category);
  const color = String(category?.color || "#7466eb");
  const jar = useJars ? data.jars.find(item => item.id === budget.jarId) : undefined;
  const account = data.accounts.find(item => item.id === jar?.accountId);
  const limit = amount(budget.amount);
  const thisMonthSpent = budgetSpent(data, budget, month);
  const funded = budgetFunded(data, String(budget.id), month);
  const availableFunding = budgetRemaining(data, budget, month);
  const carry = budgetCarryIn(data, budget, month);
  const nextCarry = budgetCarryOut(data, budget, month);
  const adjustedLimit = Math.max(0, limit - carry);
  const pct = adjustedLimit ? Math.round((thisMonthSpent / adjustedLimit) * 100) : thisMonthSpent > 0 ? 100 : 0;
  const over = thisMonthSpent > adjustedLimit;
  const fundingHistory = useJars
    ? data.budgetTransfers.filter(t => t.budgetId === budget.id && String(t.date).startsWith(month)).sort((a, b) => String(b.date).localeCompare(String(a.date)))
    : [];

  const scopeByJar = useJars && Boolean(budget.jarId);
  const all = data.transactions.filter(transaction => transaction.type === "expense" && isOperatingTransaction(transaction) && transaction.category === budget.category && (!scopeByJar || transaction.jarId === budget.jarId));
  const filtered = all.filter(transaction => { const date = String(transaction.date).slice(0, 10); return (!from || date >= from) && (!to || date <= to); }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const filteredTotal = filtered.reduce((total, transaction) => total + amount(transaction.amount), 0);

  const choosePreset = (value: "budget" | "all" | "30days") => {
    setPreset(value);
    if (value === "budget") { setFrom(`${month}-01`); setTo(endOfMonth(month)); }
    else if (value === "all") { setFrom(""); setTo(""); }
    else { const today = new Date(); const start = new Date(today); start.setDate(today.getDate() - 29); setFrom(start.toISOString().slice(0, 10)); setTo(today.toISOString().slice(0, 10)); }
  };

  const download = () => {
    const header = ["Date", "Description", "Category", "Jar", "Account / Card", "Amount"];
    const rows = filtered.map(t => [t.date, t.note || "", t.category, jar?.name || "", isCreditPurchase(t) ? data.creditCards.find(card => card.id === t.cardId)?.name || "Credit card" : t.account, t.amount]);
    const csv = [header, ...rows].map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${String(budget.category).toLowerCase().replace(/[^a-z0-9]+/g, "-") || "budget"}-${month}.csv`; anchor.click(); URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-backdrop category-details-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="category-details-dialog budget-details-dialog" role="dialog" aria-modal="true" aria-label={`${budget.category} budget details`}>
        <div className="category-details-header">
          <span className="category-details-icon" style={{ background: `${color}20`, color }}>
            {createElement(resolveIcon(category?.icon), { size: 23, strokeWidth: 1.8 })}
          </span>
          <div>
            <span className="eyebrow">MONTHLY BUDGET</span>
            <h2>{budget.category}</h2>
            <p>{monthLabel(month)}{useJars ? ` · ${jar ? `${jar.name} → ${account?.name || "Unmapped account"}` : "All jars (unmapped)"}` : " · All accounts"}</p>
          </div>
          <button type="button" className="category-details-close" title="Close budget details" aria-label="Close budget details" onClick={onClose}><X size={21} /></button>
        </div>

        <div className="category-details-body">
          <div className="category-details-actions">
            <button type="button" className="outline-btn" onClick={onEdit}><Pencil size={14} /> Edit</button>
            <button type="button" className="outline-btn" onClick={onAddTransaction}><Plus size={14} /> Add expense</button>
            <button type="button" className="outline-btn" onClick={download} disabled={!filtered.length}><Download size={14} /> Export</button>
            {onDelete && <button type="button" className="cd-danger-outline" onClick={onDelete}><Trash2 size={14} /> Delete</button>}
            {jar && <button type="button" className="primary-btn" disabled={month > new Date().toISOString().slice(0, 7) || funded >= limit} onClick={onFund}><Wallet size={14} /> Fund from jar</button>}
          </div>

          <div className="cd-progress-card">
            <div className="cd-progress-head">
              <span>{over ? `Over budget by ${money(thisMonthSpent - adjustedLimit, currency)}` : `${money(Math.max(0, adjustedLimit - thisMonthSpent), currency)} left to spend`}</span>
              <strong className={over ? "negative" : ""}>{pct}% used</strong>
            </div>
            <div className="progress-track">
              <span style={{ width: `${Math.min(100, pct)}%`, background: over ? "#ed7474" : color }} />
            </div>
          </div>

          <div className={`cd-metrics ${useJars ? "cols-4" : ""}`}>
            <div><small>Monthly limit</small><strong className="sensitive">{money(limit, currency)}</strong></div>
            {useJars && <div><small>Funded</small><strong className="sensitive">{money(funded, currency)}</strong></div>}
            <div><small>Spent</small><strong className="negative sensitive">{money(thisMonthSpent, currency)}</strong></div>
            <div><small>{useJars ? "Funded left" : "Remaining"}</small><strong className={`sensitive ${useJars || !over ? "positive" : "negative"}`}>{money(useJars ? availableFunding : Math.max(0, adjustedLimit - thisMonthSpent), currency)}</strong></div>
          </div>

          {(carry > 0 || nextCarry > 0 || (useJars && jar)) && (
            <div className="cd-kv">
              {carry > 0 && <div><span>Carried from earlier overspending</span><b className="negative">{money(carry, currency)}</b></div>}
              {carry > 0 && <div><span>Adjusted spendable plan</span><b>{money(adjustedLimit, currency)}</b></div>}
              {nextCarry > 0 && <div><span>Projected carry to next month</span><b className="negative">{money(nextCarry, currency)}</b></div>}
              {useJars && jar && <div><span>Free cash in {jar.name}</span><b className="positive sensitive">{money(jarAvailable(data, String(jar.id)), currency)}</b></div>}
            </div>
          )}

          {useJars && fundingHistory.length > 0 && (
            <>
              <div className="cd-section-title"><span>Funding this month</span><span>{fundingHistory.length}</span></div>
              <div className="cd-list" style={{ marginBottom: 16 }}>
                {fundingHistory.map(h => (
                  <div className="cd-row" key={h.id}>
                    <div className="cd-row-main">
                      <strong>{h.note || "Reserved funds"}</strong>
                      <small>{dayLabel(String(h.date))}</small>
                    </div>
                    <strong className="cd-row-amt">{money(amount(h.amount), currency)}</strong>
                    {onRemoveTransfer && (
                      <button type="button" className="cd-row-del" title="Remove reservation" aria-label="Remove reservation" onClick={() => onRemoveTransfer(h)}>
                        <Trash2 size={14} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          <div className="category-date-card">
            <div className="category-date-top">
              <strong><CalendarDays size={15} /> Filter expenses by date</strong>
              <div className="category-date-presets">
                <button type="button" className={preset === "budget" ? "active" : ""} onClick={() => choosePreset("budget")}>Budget month</button>
                <button type="button" className={preset === "all" ? "active" : ""} onClick={() => choosePreset("all")}>All time</button>
                <button type="button" className={preset === "30days" ? "active" : ""} onClick={() => choosePreset("30days")}>Last 30 days</button>
              </div>
            </div>
            <div className="category-date-inputs">
              <label>From <input aria-label="Budget transactions from date" type="date" value={from} onChange={event => { setFrom(event.target.value); setPreset(""); }} /></label>
              <label>To <input aria-label="Budget transactions to date" type="date" value={to} onChange={event => { setTo(event.target.value); setPreset(""); }} /></label>
              {(from || to) && <button type="button" onClick={() => choosePreset("all")}>Clear dates</button>}
            </div>
            {from && to && from > to && <small className="negative">From date must be before To date.</small>}
          </div>

          <div className="budget-filtered-total" style={{ marginTop: 12 }}>
            <span>Matching expenses <strong>{filtered.length}</strong></span>
            <span>Filtered total <strong className="sensitive">{money(filteredTotal, currency)}</strong></span>
          </div>

          <div className="category-details-list-head">
            <h3>Expense history</h3>
            <span>{jar ? `From ${jar.name}` : useJars ? "From all jars" : "All accounts"} · newest first</span>
          </div>
          {filtered.length ? (
            <div className="category-details-list">
              {filtered.map(transaction => {
                const paidByCard = isCreditPurchase(transaction);
                const card = paidByCard ? data.creditCards.find(item => item.id === transaction.cardId) : undefined;
                return (
                  <button type="button" className="category-detail-transaction" key={transaction.id} onClick={() => onTransaction(transaction)}>
                    <span className="category-transaction-arrow expense"><ReceiptText size={17} /></span>
                    <span className="category-transaction-description">
                      <strong>{transaction.note || budget.category}</strong>
                      <small>{dayLabel(String(transaction.date))} · {paidByCard ? <><CreditCard size={11} /> {card?.name || "Credit card"}</> : transaction.account}{jar ? ` · ${jar.name}` : ""}</small>
                    </span>
                    <strong className="negative sensitive">−{money(amount(transaction.amount), currency)}</strong>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="category-details-empty">
              <ReceiptText size={24} />
              <strong>No expenses in these dates</strong>
              <p>{all.length ? "Change the date range or choose All time." : useJars ? `Expenses from ${jar?.name || "a jar"} in ${budget.category} will appear here.` : `Expenses in ${budget.category} will appear here.`}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
