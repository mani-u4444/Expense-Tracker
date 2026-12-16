"use client";

import { createElement, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, CalendarDays, Download, Pencil, Plus, ReceiptText, X } from "lucide-react";
import { allocationsFor, amount } from "@/lib/ledger";
import { resolveIcon } from "@/lib/icon-catalog";
import { isJarsEnabled, type FinanceData, type RecordItem } from "@/lib/finance";

type Props = {
  category: RecordItem;
  data: FinanceData;
  currency: string;
  initialFrom?: string;
  initialTo?: string;
  reportMonth?: string;
  onClose: () => void;
  onEdit: () => void;
  onAdd: () => void;
  onTransaction: (item: RecordItem) => void;
};
const dateLabel = (date: string) => { const parsed = new Date(`${date}T12:00:00`); return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const format = (value: number, currency: string) => new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: currency === "JPY" ? 0 : 2 }).format(value || 0);

export default function CategoryDetails({ category, data, currency, initialFrom, initialTo, reportMonth, onClose, onEdit, onAdd, onTransaction }: Props) {
  const [from, setFrom] = useState(initialFrom || "");
  const [to, setTo] = useState(initialTo || "");
  const [preset, setPreset] = useState(reportMonth ? "report" : "all");
  const isIncome = category.type === "income";
  const categoryName = String(category.name);
  const transactions = data.transactions.filter(transaction => transaction.category === category.name && transaction.type === category.type);
  const filtered = transactions.filter(transaction => { const date = String(transaction.date).slice(0, 10); return (!from || date >= from) && (!to || date <= to); }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  const total = filtered.reduce((sum, transaction) => sum + amount(transaction.amount), 0);
  const choosePreset = (value: "all" | "report" | "month" | "30days") => {
    const today = new Date();
    const todayISO = today.toISOString().slice(0, 10);
    setPreset(value);
    if (value === "all") { setFrom(""); setTo(""); }
    else if (value === "report") { setFrom(initialFrom || ""); setTo(initialTo || ""); }
    else if (value === "month") { setFrom(`${todayISO.slice(0, 7)}-01`); setTo(todayISO); }
    else { const start = new Date(today); start.setDate(start.getDate() - 29); setFrom(start.toISOString().slice(0, 10)); setTo(todayISO); }
  };
  const download = () => {
    const header = ["Date", "Type", "Description", "Category", "Account", "Amount"];
    const rows = filtered.map(transaction => [transaction.date, transaction.type, transaction.note || "", transaction.category, transaction.account, transaction.amount]);
    const csv = [header, ...rows].map(row => row.map(value => `"${String(value ?? "").replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${categoryName.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "category"}-transactions.csv`; anchor.click(); URL.revokeObjectURL(url);
  };

  return <div className="modal-backdrop category-details-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="category-details-dialog" role="dialog" aria-modal="true" aria-label={`${categoryName} transactions`}><div className="category-details-header"><span className="category-details-icon" style={{ background: `${category.color || "#7466eb"}20`, color: String(category.color || "#7466eb") }}>{createElement(resolveIcon(category.icon), { size: 24, strokeWidth: 1.8 })}</span><div><span className="eyebrow">{isIncome ? "INCOME CATEGORY" : "EXPENSE CATEGORY"}</span><h2>{categoryName}</h2><p>{reportMonth ? `Showing ${new Date(`${reportMonth}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" })} from Reports & Insights` : "Transactions and balances for this category"}</p></div><button className="category-details-close" title="Close category details" onClick={onClose}><X size={21} /></button></div><div className="category-details-body"><div className="category-details-actions"><button className="outline-btn" onClick={onEdit}><Pencil size={15} /> Edit category</button><button className="outline-btn" onClick={download} disabled={!filtered.length}><Download size={15} /> Export these transactions</button><button className="primary-btn" onClick={onAdd}><Plus size={16} /> Add {isIncome ? "income" : "expense"}</button></div><div className="category-date-card"><div className="category-date-top"><strong><CalendarDays size={16} /> Filter by date</strong><div className="category-date-presets">{[...(reportMonth ? [{ id: "report", label: "Report month" }] : []), { id: "all", label: "All time" }, { id: "month", label: "This month" }, { id: "30days", label: "Last 30 days" }].map(option => <button key={option.id} className={preset === option.id ? "active" : ""} onClick={() => choosePreset(option.id as "all" | "report" | "month" | "30days")}>{option.label}</button>)}</div></div><div className="category-date-inputs"><label>From <input aria-label="Filter from date" type="date" value={from} onChange={event => { setFrom(event.target.value); setPreset(""); }} /></label><label>To <input aria-label="Filter to date" type="date" value={to} onChange={event => { setTo(event.target.value); setPreset(""); }} /></label>{(from || to) && <button onClick={() => choosePreset("all")}>Clear dates</button>}</div>{from && to && from > to && <small className="negative">The From date is after the To date. Change the date range to see transactions.</small>}</div><div className="category-details-summary"><div><span>{isIncome ? "Income received" : "Amount spent"}</span><strong className={isIncome ? "positive" : "negative"}>{format(total, currency)}</strong></div><div><span>Matching transactions</span><strong>{filtered.length}</strong></div><div><span>All-time entries</span><strong>{transactions.length}</strong></div></div><div className="category-details-list-head"><h3>Transaction history</h3><span>Newest first</span></div>{filtered.length ? <div className="category-details-list">{filtered.map(transaction => { const jar = data.jars.find(j => j.id === transaction.jarId); return <button className="category-detail-transaction" key={transaction.id} onClick={() => onTransaction(transaction)}><span className={`category-transaction-arrow ${isIncome ? "income" : "expense"}`}>{isIncome ? <ArrowDownLeft size={18} /> : <ArrowUpRight size={18} />}</span><span className="category-transaction-description"><strong>{transaction.note || categoryName}</strong><small>{dateLabel(String(transaction.date))} · {allocationsFor(transaction).length ? (isJarsEnabled(data) ? "Split across jars" : "Multiple accounts") : (isJarsEnabled(data) && jar) ? `${jar.name} · ${transaction.account}` : transaction.account}</small></span><strong className={isIncome ? "positive" : "negative"}>{isIncome ? "+" : "−"}{format(amount(transaction.amount), currency)}</strong></button>; })}</div> : <div className="category-details-empty"><ReceiptText size={25} /><strong>No transactions in this date range</strong><p>{transactions.length ? "Try changing the dates or choose All time." : `Add your first ${isIncome ? "income" : "expense"} entry in ${categoryName}.`}</p></div>}</div></div></div>;
}
