"use client";

import "./new-features.css";
import { createElement, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, CreditCard, Plus, Search, Wallet } from "lucide-react";
import AmountField from "./amount-field";
import IncomeSplitPicker from "./income-split-picker";
import { isJarsEnabled, type FinanceData, type RecordItem } from "@/lib/finance";
import { accountCash, jarAvailable } from "@/lib/ledger";
import { cardAvailable, cardOutstanding, debtOutstanding } from "@/lib/liabilities";
import { resolveIcon } from "@/lib/icon-catalog";
import { categoriesByUse, topCategory } from "@/lib/tx-defaults";

type Props = {
  data: FinanceData;
  form: RecordItem;
  setForm: Dispatch<SetStateAction<RecordItem | null>>;
  updateForm: (field: string, value: string | number) => void;
  currency: string;
  editing: boolean;
  onAddCategory: () => void;
  onAddLinked: (entity: "debts" | "creditCards") => void;
  onSubmit: () => void;
};
const num = (value: unknown) => Number(value) || 0;
const KINDS = {
  income: [["", "Regular income"], ["borrow", "I borrowed money"], ["collect", "Money lent was returned"]],
  expense: [["", "Regular expense"], ["lend", "I lent money"], ["repay", "Pay back a debt"], ["cardPayment", "Pay a credit card"]],
} as const;
const MAX_CHIPS = 8;
const MAX_JAR_CHIPS = 8;
const isoDay = (offset = 0) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

function CategoryChips({ data, type, selected, onSelect, onAdd }: { data: FinanceData; type: "income" | "expense"; selected: string; onSelect: (name: string) => void; onAdd: () => void }) {
  const [all, setAll] = useState(false);
  const [query, setQuery] = useState("");
  const list = useMemo(() => categoriesByUse(data, type), [data, type]);
  const q = query.trim().toLowerCase();
  const chosen = list.find(c => c.name === selected);
  const shown = all ? list.filter(c => !q || String(c.name).toLowerCase().includes(q)) : [...list.slice(0, MAX_CHIPS), ...(chosen && !list.slice(0, MAX_CHIPS).includes(chosen) ? [chosen] : [])];
  return <div className="tx-block">
    <div className="tx-label">Category</div>
    {all && list.length > 12 && <label className="tx-search"><Search size={14} /><input aria-label="Find a category" placeholder="Find a category…" value={query} onChange={e => setQuery(e.target.value)} /></label>}
    <div className="tx-chips" role="group" aria-label={`${type} categories`}>
      {shown.map(c => { const color = String(c.color || "#7466eb"); return <button type="button" key={c.id} aria-pressed={selected === c.name} className={`tx-chip ${selected === c.name ? "on" : ""}`} onClick={() => onSelect(String(c.name))}><span className="tx-chip-icon" style={{ background: `${color}26`, color }}>{createElement(resolveIcon(String(c.icon || "MoreHorizontal")), { size: 14 })}</span>{c.name}</button>; })}
      {list.length > MAX_CHIPS && <button type="button" className="tx-chip ghost" onClick={() => setAll(v => !v)}>{all ? "Show fewer" : `More (${list.length - MAX_CHIPS})`}</button>}
      <button type="button" className="tx-chip ghost" onClick={onAdd}><Plus size={14} /> New</button>
    </div>
  </div>;
}

export default function TransactionForm({ data, form, setForm, updateForm, currency, editing, onAddCategory, onAddLinked, onSubmit }: Props) {
  const money = (value: number) => new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: currency === "JPY" ? 0 : 2 }).format(value || 0);
  const type: "income" | "expense" = form.type === "income" ? "income" : "expense";
  const action = String(form.loanAction || "");
  const useJars = isJarsEnabled(data);
  const jars = useJars ? data.jars : [];
  const [more, setMore] = useState(form.paymentMethod === "credit");
  const root = useRef<HTMLDivElement>(null);
  // After switching type/kind the amount is what people enter next, so put the cursor back there (only while it is still empty).
  const focusAmount = () => { const el = root.current?.querySelector<HTMLInputElement>('input[aria-label="Amount"]'); if (el && !el.value) requestAnimationFrame(() => el.focus()); };
  const today = isoDay();

  const switchType = (next: "income" | "expense") => {
    if (form.type === next && !action) return;
    const category = topCategory(data, next);
    focusAmount();
    setForm(f => f ? (next === "expense"
      ? { ...f, type: "expense", category: category?.name || "Other", allocations: "", jarId: f.jarId || jars[0]?.id || "", loanAction: "", loanId: "", paymentMethod: "bank", cardId: "" }
      : { ...f, type: "income", category: category?.name || "Salary", allocations: "", loanAction: "", loanId: "", paymentMethod: "bank", cardId: "" }) : f);
  };
  const chooseAction = (next: string) => {
    const debt = data.debts.find(d => d.type === (next === "borrow" || next === "repay" ? "owe" : "owed"));
    const card = data.creditCards[0];
    const account = data.accounts[0];
    focusAmount();
    setForm(previous => previous ? {
      ...previous,
      loanAction: next,
      loanId: next === "cardPayment" ? "" : next ? debt?.id || "" : "",
      paymentMethod: "bank",
      cardId: next === "cardPayment" ? card?.id || "" : "",
      jarId: next === "cardPayment" ? "" : previous.jarId || jars[0]?.id || "",
      accountId: next === "cardPayment" ? account?.id || "" : previous.accountId,
      account: next === "cardPayment" ? account?.name || "" : previous.account,
      category: next === "cardPayment" ? "Credit card payment" : topCategory(data, previous.type === "income" ? "income" : "expense")?.name || "",
      allocations: "",
    } : previous);
  };
  const pickJar = (jarId: string) => {
    const jar = jars.find(j => j.id === jarId);
    const account = data.accounts.find(a => a.id === jar?.accountId);
    setForm(f => f ? { ...f, jarId, accountId: account?.id || "", account: account?.name || "" } : f);
  };
  const jar = jars.find(j => j.id === form.jarId);
  const jarAccount = data.accounts.find(a => a.id === jar?.accountId);
  const owedKind = action === "borrow" || action === "repay" ? "owe" : "owed";

  return <div className="tx-form" ref={root}>
    <div className="type-toggle" role="group" aria-label="Transaction type">
      <button type="button" className={type === "expense" ? "selected expense-selected" : ""} aria-pressed={type === "expense"} onClick={() => switchType("expense")}><ArrowUpRight size={17} /> Expense</button>
      <button type="button" className={type === "income" ? "selected income-selected" : ""} aria-pressed={type === "income"} onClick={() => switchType("income")}><ArrowDownLeft size={17} /> Income</button>
    </div>

    <div className="tx-kinds" role="group" aria-label="What is this transaction?">
      {KINDS[type].map(([value, label]) => <button type="button" key={value || "regular"} aria-pressed={action === value} className={action === value ? "on" : ""} onClick={() => chooseAction(value)}>{label}</button>)}
    </div>

    <div className="tx-block">
      <div className="tx-label">Amount</div>
      <AmountField key={String(form.id)} value={String(form.amount ?? "")} onChange={value => updateForm("amount", value)} currency={currency} autoFocus />
    </div>

    {action && action !== "cardPayment" && <div className="transaction-linked-entity">
      <label className="form-field"><span>{action === "borrow" || action === "repay" ? "Debt I owe" : "Money lent to"} *</span>
        <select value={String(form.loanId || "")} onChange={event => {
          const id = event.target.value;
          const original = data.transactions.find(t => t.loanId === id && (t.loanAction === "lend" || t.loanAction === "borrow"));
          const originalJar = data.jars.find(entry => entry.id === original?.jarId);
          const account = data.accounts.find(entry => entry.id === originalJar?.accountId);
          setForm(previous => previous ? { ...previous, loanId: id, ...(account && (previous.loanAction === "repay" || previous.loanAction === "collect") ? { jarId: originalJar?.id || "", accountId: account.id, account: account.name, allocations: "" } : {}) } : previous);
        }}>
          <option value="">Choose a loan</option>
          {data.debts.filter(d => d.type === owedKind).map(d => <option key={d.id} value={String(d.id)}>{d.name} · {money(Math.max(0, debtOutstanding(data, d)))} outstanding</option>)}
        </select>
      </label>
      <button type="button" onClick={() => onAddLinked("debts")}><Plus size={14} /> Create a new {action === "borrow" || action === "repay" ? "debt" : "money-lent record"}</button>
      <small>{action === "borrow" || action === "lend" ? "This increases the loan balance but does not count as ordinary income or spending." : useJars ? "This reduces the loan balance and moves cash through your selected jar and account." : "This reduces the loan balance and moves cash through your selected account."}</small>
    </div>}

    {action !== "cardPayment" && <CategoryChips data={data} type={type} selected={String(form.category || "")} onSelect={name => updateForm("category", name)} onAdd={onAddCategory} />}

    {type === "income" && jars.length > 0 && <div className="tx-block">
      <div className="tx-label">Where should this income go?</div>
      <div className="tx-seg" role="group" aria-label="Income routing">
        <button type="button" className={!form.allocations ? "on" : ""} aria-pressed={!form.allocations} onClick={() => updateForm("allocations", "")}><Wallet size={15} /> One jar</button>
        <button type="button" className={form.allocations ? "on" : ""} aria-pressed={!!form.allocations} onClick={() => updateForm("allocations", "split")}><ArrowLeftRight size={15} /> Split across jars</button>
      </div>
    </div>}

    {action === "cardPayment" ? <div className="transaction-linked-entity">
      <label className="form-field"><span>Card to pay *</span>
        <select value={String(form.cardId || "")} onChange={event => updateForm("cardId", event.target.value)}>
          <option value="">Choose a credit card</option>
          {data.creditCards.map(card => <option key={card.id} value={String(card.id)}>{card.name} · {money(cardOutstanding(data, card))} owed</option>)}
        </select>
      </label>
      <button type="button" onClick={() => onAddLinked("creditCards")}><Plus size={14} /> Add a credit card</button>
      <label className="form-field"><span>Pay from bank account *</span>
        <select value={String(form.accountId || "")} onChange={event => { const account = data.accounts.find(a => a.id === event.target.value); setForm(previous => previous ? { ...previous, accountId: event.target.value, account: account?.name || "" } : previous); }}>
          <option value="">Choose an account</option>
          {data.accounts.map(account => <option key={account.id} value={String(account.id)}>{account.name} · {money(accountCash(data, account))} cash</option>)}
        </select>
      </label>
      <small>Paying reduces this bank account and your card balance, but is not counted as a second expense.</small>
    </div> : type === "income" && form.allocations && jars.length > 0 ? <IncomeSplitPicker jars={data.jars} accounts={data.accounts} total={num(form.amount)} currency={currency} selectedIds={String(form.splitJarIds || "")} allocations={String(form.allocations || "")} onChange={ids => updateForm("splitJarIds", JSON.stringify(ids))} />
      : jars.length > 0 ? <div className="tx-block">
        <div className="tx-label">{type === "expense" ? "Pay from jar" : "Deposit into jar"}</div>
        {jars.length <= MAX_JAR_CHIPS ? <div className="tx-jars" role="group" aria-label="Jar">
          {jars.map(j => <button type="button" key={j.id} aria-pressed={form.jarId === j.id} className={`tx-jar ${form.jarId === j.id ? "on" : ""}`} onClick={() => pickJar(String(j.id))}><i style={{ background: String(j.color || "#7466eb") }} /><span><strong>{j.name}</strong><small>{money(jarAvailable(data, String(j.id)))} free</small></span></button>)}
        </div> : <select className="tx-select" aria-label="Jar" value={String(form.jarId || "")} onChange={e => pickJar(e.target.value)}>
          <option value="">Choose a jar</option>{editing && !form.jarId && <option value="">Unallocated (older transaction)</option>}
          {jars.map(j => <option key={j.id} value={String(j.id)}>{j.name} · {money(jarAvailable(data, String(j.id)))} free</option>)}
        </select>}
        {jar && <div className="mapped-account"><CreditCard size={15} /> {type === "expense" ? "Deducted from" : "Deposited into"} <strong>{jarAccount?.name || "Map an account to this jar"}</strong></div>}
        {!jar && editing && <div className="mapped-account">Unallocated (older transaction)</div>}
      </div>
      : <label className="form-field"><span>{type === "expense" ? "Pay from account *" : "Deposit into account *"}</span>
        <select value={String(form.accountId || data.accounts.find(a => a.name === form.account)?.id || "")} onChange={e => { const a = data.accounts.find(x => x.id === e.target.value); setForm(f => f ? { ...f, account: a?.name || "", accountId: a?.id || "", jarId: "", allocations: "", splitJarIds: "" } : f); }}>
          <option value="">Choose an account</option>
          {data.accounts.map(a => <option key={a.id} value={String(a.id)}>{a.name} · {money(accountCash(data, a))}</option>)}
        </select>
        {useJars && <small className="form-hint">Add jars to route income and expenses automatically.</small>}
      </label>}

    <div className="tx-block">
      <div className="tx-label">Date</div>
      <div className="tx-date">
        <button type="button" className={form.date === today ? "on" : ""} aria-pressed={form.date === today} onClick={() => updateForm("date", today)}>Today</button>
        <button type="button" className={form.date === isoDay(-1) ? "on" : ""} aria-pressed={form.date === isoDay(-1)} onClick={() => updateForm("date", isoDay(-1))}>Yesterday</button>
        <input type="date" aria-label="Date" value={String(form.date || "")} onChange={e => updateForm("date", e.target.value)} />
      </div>
    </div>

    <label className="form-field"><span>Description <small>(optional)</small></span>
      <input placeholder="What was this for?" value={String(form.note || "")} onChange={e => updateForm("note", e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); onSubmit(); } }} />
    </label>

    {type === "expense" && !action && <details className="tx-more" open={more} onToggle={e => setMore((e.currentTarget as HTMLDetailsElement).open)}>
      <summary>More options <small>· pay with a credit card</small></summary>
      <div className="tx-seg" role="group" aria-label="Pay using">
        <button type="button" className={(form.paymentMethod || "bank") === "bank" ? "on" : ""} aria-pressed={(form.paymentMethod || "bank") === "bank"} onClick={() => setForm(p => p ? { ...p, paymentMethod: "bank", cardId: "" } : p)}>{useJars ? "Jar’s linked bank account" : "Bank account"}</button>
        <button type="button" className={form.paymentMethod === "credit" ? "on" : ""} aria-pressed={form.paymentMethod === "credit"} onClick={() => setForm(p => p ? { ...p, paymentMethod: "credit", cardId: String(data.creditCards[0]?.id || "") } : p)}>Credit card</button>
      </div>
      {form.paymentMethod === "credit" && <div className="transaction-linked-entity">
        <label className="form-field"><span>Credit card *</span>
          <select value={String(form.cardId || "")} onChange={event => updateForm("cardId", event.target.value)}>
            <option value="">Choose a credit card</option>
            {data.creditCards.map(card => <option key={card.id} value={String(card.id)}>{card.name} · {money(cardAvailable(data, card))} available</option>)}
          </select>
        </label>
        <button type="button" onClick={() => onAddLinked("creditCards")}><Plus size={14} /> Add a credit card</button>
        <small>{useJars ? "The purchase counts as spending and reduces your jar now; the bank account is debited when you pay the card." : "The purchase counts as spending now; your bank account is debited when you pay the card."}</small>
      </div>}
    </details>}

    {form.recurringId && <p className="form-hint">Linked to a recurring payment. Changing the month or deleting this expense will update its paid status.</p>}
  </div>;
}
