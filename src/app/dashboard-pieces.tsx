"use client";

import { createContext, createElement, useContext, type ReactNode } from "react";
import { ArrowRight, CalendarDays, ChevronLeft, ChevronRight, MoreHorizontal, Pencil, Plus, ReceiptText, ShoppingBag, Car, Sparkles, Heart, BriefcaseBusiness, CreditCard, PiggyBank, Wallet, UtensilsCrossed } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { allocationsFor } from "@/lib/ledger";
import { isCreditPurchase } from "@/lib/liabilities";
import { resolveIcon } from "@/lib/icon-catalog";
import type { Entity, FinanceData, RecordItem } from "@/lib/finance";

type DashboardContextValue = { data: FinanceData; month: string; setMonth: (month: string) => void; currency: string; open: (entity: Entity, item?: RecordItem) => void };
export const DashboardContext = createContext<DashboardContextValue | null>(null);
function useDashboard() { const context = useContext(DashboardContext); if (!context) throw new Error("Dashboard context is missing"); return context; }
const money = (n: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n || 0);
const monthLabel = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const dayLabel = (d: string) => { const date = new Date(`${d}T12:00:00`); return isNaN(date.getTime()) ? d : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const shiftMonth = (month: string, delta: number) => { const [y, m] = month.split("-").map(Number); const d = new Date(y, m - 1 + delta, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const icons: Record<string, LucideIcon> = { utensils: UtensilsCrossed, bag: ShoppingBag, car: Car, receipt: ReceiptText, sparkles: Sparkles, heart: Heart, briefcase: BriefcaseBusiness, laptop: CreditCard, more: MoreHorizontal, building: CreditCard, wallet: Wallet, piggy: PiggyBank };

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
  return <div className="period-control"><button aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><ChevronLeft size={17} /></button><span><CalendarDays size={15} /> {monthLabel(month)}</span><button aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}><ChevronRight size={17} /></button></div>;
}
export function TransactionRows({ rows }: { rows: RecordItem[] }) {
  const { data, currency, open } = useDashboard();
  return rows.length ? <div className="transaction-list">{rows.map(t => { const jar = data.jars.find(j => j.id === t.jarId); return <div className="transaction-row" key={t.id}><TxIcon name={String(t.category)} type={String(t.type)} /><div className="transaction-main"><strong>{t.note || t.category}</strong><span>{t.loanAction === "cardPayment" ? `Card payment · ${data.creditCards.find(card => card.id === t.cardId)?.name || "Card"} · ${t.account}` : t.loanAction ? `${t.loanAction === "borrow" ? "Borrowed" : t.loanAction === "repay" ? "Paid back" : t.loanAction === "lend" ? "Lent out" : "Collected"} · ${data.debts.find(debt => debt.id === t.loanId)?.name || "Loan"}` : isCreditPurchase(t) ? `${data.creditCards.find(card => card.id === t.cardId)?.name || "Credit card"} · ${jar?.name || "Jar"}` : `${t.category} · ${allocationsFor(t).length ? "Split across jars" : jar ? `${jar.name} · ${t.account}` : t.account}`}</span></div><span className="transaction-date">{dayLabel(String(t.date))}</span><strong className={`transaction-amount ${t.type === "income" ? "positive" : ""}`}>{t.type === "income" ? "+" : "−"}{money(Number(t.amount) || 0, currency)}</strong><button className="icon-button row-action" title="Edit transaction" onClick={() => open("transactions", t)}><Pencil size={15} /></button></div>; })}</div> : <Empty title="Nothing here yet" detail="Add a transaction to start tracking your money." entity="transactions" />;
}
export function DashboardProvider({ value, children }: { value: DashboardContextValue; children: ReactNode }) {
  return <DashboardContext.Provider value={value}>{children}</DashboardContext.Provider>;
}
