"use client";

import { createElement, useState } from "react";
import { CalendarDays, CreditCard, Download, Pencil, Plus, ReceiptText, Wallet, X } from "lucide-react";
import { amount, budgetCarryIn, budgetCarryOut, budgetFunded, budgetRemaining, budgetSpent } from "@/lib/ledger";
import { isCreditPurchase, isOperatingTransaction } from "@/lib/liabilities";
import { resolveIcon } from "@/lib/icon-catalog";
import { isJarsEnabled, type FinanceData, type RecordItem } from "@/lib/finance";

type Props = {
  budget: RecordItem;
  data: FinanceData;
  currency: string;
  month: string;
  onClose: () => void;
  onEdit: () => void;
  onFund: () => void;
  onAddTransaction: () => void;
  onTransaction: (transaction: RecordItem) => void;
};
const money = (value: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value || 0);
const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const monthLabel = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const endOfMonth = (month: string) => { const [year, selectedMonth] = month.split("-").map(Number); return `${month}-${String(new Date(year, selectedMonth, 0).getDate()).padStart(2, "0")}`; };

export default function BudgetDetails({ budget, data, currency, month, onClose, onEdit, onFund, onAddTransaction, onTransaction }: Props) {
  const [from, setFrom] = useState(`${month}-01`);
  const [to, setTo] = useState(endOfMonth(month));
  const [preset, setPreset] = useState("budget");
  const useJars = isJarsEnabled(data);
  const category = data.categories.find(item => item.type === "expense" && item.name === budget.category);
  const jar = useJars ? data.jars.find(item => item.id === budget.jarId) : undefined;
  const account = data.accounts.find(item => item.id === jar?.accountId);
  const thisMonthSpent = budgetSpent(data, budget, month);
  const funded = budgetFunded(data, String(budget.id), month);
  const availableFunding = budgetRemaining(data, budget, month);
  const carry = budgetCarryIn(data, budget, month);
  const nextCarry = budgetCarryOut(data, budget, month);
  const adjustedLimit = Math.max(0, amount(budget.amount) - carry);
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
  return <div className="modal-backdrop category-details-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="category-details-dialog budget-details-dialog" role="dialog" aria-modal="true" aria-label={`${budget.category} budget transactions`}><div className="category-details-header"><span className="category-details-icon" style={{ background: `${category?.color || "#7466eb"}20`, color: String(category?.color || "#7466eb") }}>{createElement(resolveIcon(category?.icon), { size: 24, strokeWidth: 1.8 })}</span><div><span className="eyebrow">MONTHLY BUDGET ACTIVITY</span><h2>{budget.category}</h2><p>{monthLabel(month)}{useJars ? ` · ${jar ? `${jar.name} → ${account?.name || "Unmapped account"}` : "All jars (unmapped budget)"}` : " · All accounts"}</p></div><button className="category-details-close" title="Close budget details" onClick={onClose}><X size={21} /></button></div><div className="category-details-body"><div className="category-details-actions"><button className="outline-btn" onClick={onEdit}><Pencil size={15} /> Edit budget</button><button className="outline-btn" onClick={download} disabled={!filtered.length}><Download size={15} /> Export filtered</button><button className="outline-btn" onClick={onAddTransaction}><Plus size={15} /> Add expense</button>{jar && <button className="primary-btn" disabled={month > new Date().toISOString().slice(0, 7) || funded >= amount(budget.amount)} onClick={onFund}><Wallet size={15} /> Fund budget</button>}</div><div className="category-date-card"><div className="category-date-top"><strong><CalendarDays size={16} /> Filter transactions by date</strong><div className="category-date-presets"><button className={preset === "budget" ? "active" : ""} onClick={() => choosePreset("budget")}>Budget month</button><button className={preset === "all" ? "active" : ""} onClick={() => choosePreset("all")}>All time</button><button className={preset === "30days" ? "active" : ""} onClick={() => choosePreset("30days")}>Last 30 days</button></div></div><div className="category-date-inputs"><label>From <input aria-label="Budget transactions from date" type="date" value={from} onChange={event => { setFrom(event.target.value); setPreset(""); }} /></label><label>To <input aria-label="Budget transactions to date" type="date" value={to} onChange={event => { setTo(event.target.value); setPreset(""); }} /></label>{(from || to) && <button onClick={() => choosePreset("all")}>Clear dates</button>}</div>{from && to && from > to && <small className="negative">From date must be before To date.</small>}</div><div className="budget-detail-metrics"><div><span>Recurring monthly limit</span><strong>{money(amount(budget.amount), currency)}</strong></div><div><span>Spent this month</span><strong className="negative">{money(thisMonthSpent, currency)}</strong></div><div><span>{useJars ? "Funded balance left" : "Budget remaining"}</span><strong className={useJars || adjustedLimit >= thisMonthSpent ? "positive" : "negative"}>{money(useJars ? availableFunding : Math.max(0, adjustedLimit - thisMonthSpent), currency)}</strong></div></div><div className="budget-carry-summary"><span>Carried into {monthLabel(month)}: <strong>{money(carry, currency)}</strong></span><span>Adjusted plan before spending: <strong>{money(adjustedLimit, currency)}</strong></span>{nextCarry > 0 && <span>Projected next-month carry: <strong>{money(nextCarry, currency)}</strong></span>}</div><div className="budget-filtered-total"><span>Transactions in selected dates <strong>{filtered.length}</strong></span><span>Filtered spending <strong>{money(filteredTotal, currency)}</strong></span></div><div className="category-details-list-head"><h3>Expense history</h3><span>{jar ? `From ${jar.name}` : useJars ? "From all jars" : "All accounts"} · newest first</span></div>{filtered.length ? <div className="category-details-list">{filtered.map(transaction => { const paidByCard = isCreditPurchase(transaction); const card = paidByCard ? data.creditCards.find(item => item.id === transaction.cardId) : undefined; return <button className="category-detail-transaction" key={transaction.id} onClick={() => onTransaction(transaction)}><span className="category-transaction-arrow expense"><ReceiptText size={18} /></span><span className="category-transaction-description"><strong>{transaction.note || budget.category}</strong><small>{dayLabel(String(transaction.date))} · {paidByCard ? <><CreditCard size={11} /> {card?.name || "Credit card"}</> : transaction.account}{jar ? ` · ${jar.name}` : ""}</small></span><strong className="negative">−{money(amount(transaction.amount), currency)}</strong></button>; })}</div> : <div className="category-details-empty"><ReceiptText size={25} /><strong>No expenses in these dates</strong><p>{all.length ? "Change the date range or choose All time." : useJars ? `Expenses from ${jar?.name || "a jar"} in ${budget.category} will appear here.` : `Expenses in ${budget.category} will appear here.`}</p></div>}</div></div></div>;
}
