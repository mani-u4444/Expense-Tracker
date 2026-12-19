"use client";

import { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, Brain, Check, ChevronRight, CreditCard, HandCoins, Pencil, Plus, ReceiptText, Trash2, Wallet, X } from "lucide-react";
import { cardAvailable, cardOutstanding, debtOutstanding, isCreditPurchase } from "@/lib/liabilities";
import { amount } from "@/lib/ledger";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import { formatMoney } from "@/lib/format";
import { CreditCardAdvice, CreditCardCalculatorWorkspace } from "./credit-card-intelligence";

const money = (n: number, currency: string) => formatMoney(n, currency);
const dateLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
type CommonProps = { data: FinanceData; currency: string; remove: (entity: Entity, item: RecordItem) => Promise<void>; say: (message: string) => void };

function LoanDetailsModal({
  kind,
  loan,
  data,
  currency,
  onClose,
  onEdit,
  onDelete,
  onLog,
  onEditTx,
}: {
  kind: "owe" | "owed";
  loan: RecordItem;
  data: FinanceData;
  currency: string;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onLog: (action: "borrow" | "repay" | "lend" | "collect") => void;
  onEditTx: (tx: RecordItem) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const owed = Math.max(0, debtOutstanding(data, loan));
  const movements = data.transactions.filter(t => t.loanId === loan.id).sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const addedViaTx = movements.filter(t => t.loanAction === "borrow" || t.loanAction === "lend").reduce((s, t) => s + amount(t.amount), 0);
  const settledViaTx = movements.filter(t => t.loanAction === "repay" || t.loanAction === "collect").reduce((s, t) => s + amount(t.amount), 0);
  const totalPrincipal = Math.round((amount(loan.total) + addedViaTx) * 100) / 100;
  const totalSettled = Math.round((amount(loan.paid) + settledViaTx) * 100) / 100;
  const pct = totalPrincipal > 0 ? Math.min(100, Math.round((totalSettled / totalPrincipal) * 100)) : owed <= 0 ? 100 : 0;
  const isOwe = kind === "owe";
  const accent = isOwe ? "#e89070" : "#2bab86";

  return (
    <div className="modal-backdrop category-details-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="category-details-dialog" role="dialog" aria-modal="true" aria-label={`${loan.name} details`}>
        <div className="category-details-header">
          <span className="category-details-icon" style={{ background: `${accent}20`, color: accent }}>
            {isOwe ? <ReceiptText size={22} /> : <HandCoins size={22} />}
          </span>
          <div>
            <span className="eyebrow">{isOwe ? "DEBT I OWE" : "MONEY LENT"}</span>
            <h2>{loan.name}</h2>
            <p>{owed <= 0 ? "Settled in full" : `${money(owed, currency)} remaining ${isOwe ? "to pay" : "to collect"}`}{loan.dueDate ? ` · Due ${dateLabel(String(loan.dueDate))}` : ""}</p>
          </div>
          <button type="button" className="category-details-close" aria-label="Close" onClick={onClose}><X size={21} /></button>
        </div>

        <div className="category-details-body">
          <div className="category-details-actions">
            <button type="button" className="outline-btn" onClick={() => onLog(isOwe ? "borrow" : "lend")}><Plus size={14} /> {isOwe ? "Borrow more" : "Lend more"}</button>
            <button type="button" className="outline-btn" onClick={onEdit}><Pencil size={14} /> Edit</button>
            <button type="button" className="cd-danger-outline" onClick={onDelete}><Trash2 size={14} /> Delete</button>
            <button type="button" className="primary-btn" disabled={owed <= 0} onClick={() => onLog(isOwe ? "repay" : "collect")}>
              <ArrowRight size={14} /> {isOwe ? "Pay back" : "Record payback"}
            </button>
          </div>

          <div className="cd-progress-card">
            <div className="cd-progress-head">
              <span>{owed <= 0 ? "Fully settled" : `${money(totalSettled, currency)} of ${money(totalPrincipal, currency)} ${isOwe ? "repaid" : "collected"}`}</span>
              <strong style={{ color: owed <= 0 ? "#10b981" : accent }}>{pct}%</strong>
            </div>
            <div className="progress-track">
              <span style={{ width: `${pct}%`, background: owed <= 0 ? "#10b981" : accent }} />
            </div>
          </div>

          <div className="cd-metrics">
            <div><small>Remaining</small><strong className={`sensitive ${owed > 0 ? (isOwe ? "negative" : "positive") : ""}`}>{money(owed, currency)}</strong></div>
            <div><small>Total {isOwe ? "borrowed" : "lent"}</small><strong className="sensitive">{money(totalPrincipal, currency)}</strong></div>
            <div><small>Total {isOwe ? "repaid" : "collected"}</small><strong className="positive sensitive">{money(totalSettled, currency)}</strong></div>
          </div>

          <div className="cd-kv">
            <div><span>Opening balance</span><b className="sensitive">{money(Math.max(0, amount(loan.total) - amount(loan.paid)), currency)}</b></div>
            {amount(loan.paid) > 0 && <div><span>Opening paid</span><b className="sensitive">{money(amount(loan.paid), currency)}</b></div>}
            <div><span>Due date</span><b>{loan.dueDate ? dateLabel(String(loan.dueDate)) : "No due date"}</b></div>
          </div>

          <div className="cd-section-title"><span>Movement history</span><span>{movements.length}</span></div>
          {movements.length ? (
            <div className="cd-list">
              {movements.map(t => {
                const isRepay = t.loanAction === "repay" || t.loanAction === "collect";
                const actionLabel = t.loanAction === "borrow" ? "Borrowed" : t.loanAction === "repay" ? "Paid back" : t.loanAction === "lend" ? "Lent out" : "Collected";
                return (
                  <button type="button" className="cd-row" key={t.id} onClick={() => onEditTx(t)}>
                    <span className={`category-transaction-arrow ${isRepay ? "income" : "expense"}`}>
                      {isRepay ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}
                    </span>
                    <div className="cd-row-main">
                      <strong>{t.note || actionLabel}</strong>
                      <small>{dateLabel(String(t.date))} · {actionLabel}{t.account ? ` · ${t.account}` : ""}</small>
                    </div>
                    <strong className={`cd-row-amt ${isRepay ? "positive" : ""}`}>{isRepay ? "−" : "+"}{money(amount(t.amount), currency)}</strong>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="cd-empty">No linked transactions yet. Use the buttons above to record one.</div>
          )}

          <p className="account-detail-footnote" style={{ marginTop: 14 }}>
            Loan principal movements adjust your account balances without inflating income or expense reports.
          </p>
        </div>
      </div>
    </div>
  );
}

export function LoansView({ kind, data, currency, addLoan, logLoan, editLoan, editTransaction, remove }: CommonProps & { kind: "owe" | "owed"; addLoan: (kind: "owe" | "owed") => void; logLoan: (loan: RecordItem, action: "borrow" | "repay" | "lend" | "collect") => void; editLoan: (loan: RecordItem) => void; editTransaction: (transaction: RecordItem) => void }) {
  const [selectedId, setSelectedId] = useState("");
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const loans = data.debts.filter(debt => debt.type === kind);
  const selectedLoan = loans.find(l => l.id === selectedId);
  const outstanding = loans.reduce((sum, debt) => sum + Math.max(0, debtOutstanding(data, debt)), 0);
  const isOwe = kind === "owe";
  const accent = isOwe ? "#e89070" : "#2bab86";

  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow">{isOwe ? "STAY ON TOP OF WHAT YOU OWE" : "KNOW WHAT IS OWED TO YOU"}</div>
        <h1>{isOwe ? "Debts I owe" : "Money lent"}</h1>
        <p>{isOwe ? "Track borrowed money and repayments. Tap any entry for history and actions." : "Track money lent and repayments received. Tap any entry for history and actions."}</p>
      </div>
      <button className="primary-btn heading-btn" onClick={() => addLoan(kind)}><Plus size={18} /> {isOwe ? "Add debt" : "Add person / loan"}</button>
    </div>

    <div className="liability-summary">
      <span className={isOwe ? "liability-summary-icon owe" : "liability-summary-icon lent"}>{isOwe ? <ReceiptText size={22} /> : <HandCoins size={22} />}</span>
      <div>
        <small>{isOwe ? "TOTAL STILL OWED" : "TOTAL TO COLLECT"}</small>
        <strong>{money(outstanding, currency)}</strong>
        <p>{loans.length} {isOwe ? (loans.length === 1 ? "debt" : "debts") : (loans.length === 1 ? "loan" : "loans")} · Excluded from income &amp; expense reports</p>
      </div>
    </div>

    {loans.length ? (
      <div className="cc-grid">
        {loans.map(loan => {
          const owed = Math.max(0, debtOutstanding(data, loan));
          const movements = data.transactions.filter(t => t.loanId === loan.id);
          const addedViaTx = movements.filter(t => t.loanAction === "borrow" || t.loanAction === "lend").reduce((s, t) => s + amount(t.amount), 0);
          const settledViaTx = movements.filter(t => t.loanAction === "repay" || t.loanAction === "collect").reduce((s, t) => s + amount(t.amount), 0);
          const totalPrincipal = amount(loan.total) + addedViaTx;
          const totalSettled = amount(loan.paid) + settledViaTx;
          const pct = totalPrincipal > 0 ? Math.min(100, Math.round((totalSettled / totalPrincipal) * 100)) : owed <= 0 ? 100 : 0;
          const settled = owed <= 0;
          const overdue = !settled && Boolean(loan.dueDate) && String(loan.dueDate) < today;
          return (
            <button type="button" className="cc-card" key={loan.id} onClick={() => setSelectedId(String(loan.id))} aria-label={`Open ${loan.name} details`}>
              <div className="cc-top">
                <span className="cc-icon" style={{ background: `${accent}20`, color: accent }}>
                  {isOwe ? <ReceiptText size={17} /> : <HandCoins size={17} />}
                </span>
                <div className="cc-main">
                  <h3>{loan.name}</h3>
                  <small>{loan.dueDate ? `Due ${shortDate(String(loan.dueDate))}` : `${movements.length} movement${movements.length === 1 ? "" : "s"}`}</small>
                </div>
                <div className="cc-val">
                  <strong className={settled ? "positive" : ""}>{money(owed, currency)}</strong>
                  <span className={`cc-pill ${settled ? "good" : overdue ? "danger" : ""}`}>
                    {settled ? "Settled" : overdue ? "Overdue" : isOwe ? "To pay" : "To collect"}
                  </span>
                </div>
                <ChevronRight size={15} className="cc-chev" />
              </div>
              {totalPrincipal > 0 && (
                <>
                  <div className="cc-bar"><span style={{ width: `${pct}%`, background: settled ? "#10b981" : accent }} /></div>
                  <div className="cc-meta">
                    <span>{isOwe ? "Repaid" : "Collected"} <b className="sensitive">{money(totalSettled, currency)}</b></span>
                    <span>{pct}%</span>
                  </div>
                </>
              )}
            </button>
          );
        })}
      </div>
    ) : (
      <div className="feature-empty">
        <HandCoins size={28} />
        <h3>{isOwe ? "No debts recorded" : "No money lent yet"}</h3>
        <p>Create a record, then select it when logging an income or expense.</p>
        <button className="primary-btn" onClick={() => addLoan(kind)}><Plus size={16} /> {isOwe ? "Add debt" : "Add loan"}</button>
      </div>
    )}

    {selectedLoan && (
      <LoanDetailsModal
        kind={kind}
        loan={selectedLoan}
        data={data}
        currency={currency}
        onClose={() => setSelectedId("")}
        onEdit={() => { const l = selectedLoan; setSelectedId(""); editLoan(l); }}
        onDelete={() => { void remove("debts", selectedLoan); }}
        onLog={action => { const l = selectedLoan; setSelectedId(""); logLoan(l, action); }}
        onEditTx={tx => { setSelectedId(""); editTransaction(tx); }}
      />
    )}
  </>;
}

function CreditCardDetailsModal({
  card,
  data,
  currency,
  say,
  onClose,
  onEdit,
  onDelete,
  onAddPurchase,
  onPayCard,
  onOpenCalculator,
  onEditTx,
}: {
  card: RecordItem;
  data: FinanceData;
  currency: string;
  say: (message: string) => void;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onAddPurchase: () => void;
  onPayCard: (suggestedAmount?: number) => void;
  onOpenCalculator: () => void;
  onEditTx: (tx: RecordItem) => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const owed = Math.max(0, cardOutstanding(data, card));
  const limit = amount(card.limit);
  const avail = cardAvailable(data, card);
  const percent = limit ? Math.min(100, Math.max(0, Math.round((owed / limit) * 100))) : 0;
  const color = String(card.color || "#7466eb");
  const barColor = percent >= 85 ? "#e11d48" : percent >= 50 ? "#f59e0b" : color;
  const entries = data.transactions.filter(t => t.cardId === card.id).sort((a, b) => String(b.date).localeCompare(String(a.date)));

  return (
    <div className="modal-backdrop category-details-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="category-details-dialog" role="dialog" aria-modal="true" aria-label={`${card.name} credit card details`}>
        <div className="category-details-header">
          <span className="category-details-icon" style={{ background: `${color}20`, color }}>
            <CreditCard size={22} />
          </span>
          <div>
            <span className="eyebrow">CREDIT CARD</span>
            <h2>{card.name}</h2>
            <p>{card.dueDay ? `Due day ${card.dueDay} of each month · ` : ""}Limit {money(limit, currency)}</p>
          </div>
          <button type="button" className="category-details-close" aria-label="Close" onClick={onClose}><X size={21} /></button>
        </div>

        <div className="category-details-body">
          <div className="category-details-actions">
            <button type="button" className="outline-btn" disabled={avail <= 0} onClick={onAddPurchase}><Plus size={14} /> New purchase</button>
            <button type="button" className="outline-btn" onClick={onOpenCalculator}><Brain size={14} /> Smart advisor</button>
            <button type="button" className="outline-btn" onClick={onEdit}><Pencil size={14} /> Edit</button>
            <button type="button" className="cd-danger-outline" onClick={onDelete}><Trash2 size={14} /> Delete</button>
            <button type="button" className="primary-btn" disabled={owed <= 0 || !data.accounts.length} onClick={() => onPayCard()}>
              <Wallet size={14} /> Pay card
            </button>
          </div>

          <div className="cd-progress-card">
            <div className="cd-progress-head">
              <span>Credit utilization {percent > 30 ? "(aim under 30%)" : "(healthy)"}</span>
              <strong style={{ color: barColor }}>{percent}% used</strong>
            </div>
            <div className="progress-track">
              <span style={{ width: `${percent}%`, background: barColor }} />
            </div>
          </div>

          <div className="cd-metrics">
            <div><small>Amount owed</small><strong className={`sensitive ${owed > 0 ? "negative" : "positive"}`}>{money(owed, currency)}</strong></div>
            <div><small>Available credit</small><strong className="positive sensitive">{money(avail, currency)}</strong></div>
            <div><small>Credit limit</small><strong className="sensitive">{money(limit, currency)}</strong></div>
          </div>

          <CreditCardAdvice
            card={card}
            data={data}
            currency={currency}
            onOpen={() => onOpenCalculator()}
            say={say}
            onPayCard={(_c, amt) => onPayCard(amt)}
          />

          <div className="cd-section-title"><span>Card activity</span><span>{entries.length}</span></div>
          {entries.length ? (
            <div className="cd-list">
              {entries.map(t => {
                const purchase = isCreditPurchase(t);
                return (
                  <button type="button" className="cd-row" key={t.id} onClick={() => onEditTx(t)}>
                    <span className={`category-transaction-arrow ${purchase ? "expense" : "income"}`}>
                      {purchase ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}
                    </span>
                    <div className="cd-row-main">
                      <strong>{t.note || (purchase ? "Purchase" : "Card payment")}</strong>
                      <small>{dateLabel(String(t.date))} · {purchase ? t.category || "Purchase" : `Paid from ${t.account || "bank"}`}</small>
                    </div>
                    <strong className={`cd-row-amt ${purchase ? "negative" : "positive"}`}>{purchase ? "+" : "−"}{money(amount(t.amount), currency)}</strong>
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="cd-empty">No card purchases or payments yet.</div>
          )}

          <p className="account-detail-footnote" style={{ marginTop: 14 }}>
            {isJarsEnabled(data)
              ? "Card purchases count as expenses and reduce the selected jar; your bank account is debited when you pay the card."
              : "Card purchases count as expenses; your bank account is debited when you pay the card."}{" "}
            Paying a card is not counted as a second expense. Opening balance: {money(amount(card.openingBalance), currency)}.
          </p>
        </div>
      </div>
    </div>
  );
}

export function CreditCardsView({ data, currency, addCard, editCard, addPurchase, editTransaction, remove, commit, say }: CommonProps & { addCard: () => void; editCard: (card: RecordItem) => void; addPurchase: (card: RecordItem) => void; editTransaction: (transaction: RecordItem) => void; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void> }) {
  const [selectedCardId, setSelectedCardId] = useState("");
  const [payingCard, setPayingCard] = useState<RecordItem | null>(null);
  const [accountId, setAccountId] = useState("");
  const [payment, setPayment] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<"cards" | "calculator">("cards");
  const [calcCardId, setCalcCardId] = useState("");
  const selectedCard = data.creditCards.find(c => c.id === selectedCardId);
  useEffect(() => {
    if (!payingCard || busy) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPayingCard(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [payingCard, busy]);
  const totalOwed = data.creditCards.reduce((sum, card) => sum + Math.max(0, cardOutstanding(data, card)), 0);
  const totalLimit = data.creditCards.reduce((sum, card) => sum + amount(card.limit), 0);

  const openPayment = (card: RecordItem, suggestedAmount?: number) => {
    const owed = Math.max(0, cardOutstanding(data, card));
    setSelectedCardId("");
    setPayingCard(card);
    setAccountId(String(data.accounts[0]?.id || ""));
    setPayment(suggestedAmount && suggestedAmount > 0 ? String(Math.round(Math.min(owed, suggestedAmount) * 100) / 100) : "");
    setDate(new Date().toISOString().slice(0, 10));
  };
  const openCalculator = (card?: RecordItem) => { setSelectedCardId(""); setCalcCardId(card ? String(card.id) : ""); setTab("calculator"); };

  async function submitPayment() {
    if (!payingCard || busy) return;
    const account = data.accounts.find(a => a.id === accountId);
    if (!account || amount(payment) <= 0 || amount(payment) > cardOutstanding(data, payingCard) + .001 || !date || date > new Date().toISOString().slice(0, 10)) return say("Choose an account, a valid date and an amount no greater than the outstanding balance.");
    setBusy(true);
    try {
      await commit("transactions", "create", { id: crypto.randomUUID(), date, type: "expense", amount: Math.round(amount(payment) * 100) / 100, category: "Credit card payment", account: account.name, accountId: account.id, note: `Payment to ${payingCard.name}`, createdAt: new Date().toISOString(), jarId: "", allocations: "", recurringId: "", loanId: "", loanAction: "cardPayment", paymentMethod: "bank", cardId: payingCard.id });
      say(`${money(amount(payment), currency)} paid from ${account.name} towards ${payingCard.name}. The card balance was reduced.`); setPayingCard(null);
    } catch (error) { say(error instanceof Error ? error.message : "Could not pay the card."); }
    finally { setBusy(false); }
  }

  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow">{tab === "calculator" ? "CREDIT CARD INTELLIGENCE" : "SPEND NOW. PAY YOUR CARD LATER."}</div>
        <h1>{tab === "calculator" ? "Intelligent card calculator" : "Credit cards"}</h1>
        <p>{tab === "calculator" ? "Estimate interest, fees & GST, compare payment strategies, and get smart repayment advice." : "Track limits, balances and payments. Tap any card for activity and actions."}</p>
      </div>
      <div className="home-heading-actions">
        {tab === "cards"
          ? <button type="button" className="outline-btn" onClick={() => openCalculator()}><Brain size={16} /> Smart calculator</button>
          : <button type="button" className="outline-btn" onClick={() => setTab("cards")}><CreditCard size={16} /> My cards</button>}
        <button className="primary-btn heading-btn" onClick={addCard}><Plus size={18} /> Add credit card</button>
      </div>
    </div>

    <div className="cci-tabs" role="tablist" aria-label="Credit card views">
      <button type="button" role="tab" aria-selected={tab === "cards"} className={tab === "cards" ? "on" : ""} onClick={() => setTab("cards")}><CreditCard size={15} /> My cards ({data.creditCards.length})</button>
      <button type="button" role="tab" aria-selected={tab === "calculator"} className={tab === "calculator" ? "on" : ""} onClick={() => setTab("calculator")}><Brain size={15} /> Intelligent calculator</button>
    </div>

    {tab === "calculator" ? (
      <CreditCardCalculatorWorkspace key={calcCardId || "manual"} data={data} appCurrency={currency} initialCardId={calcCardId} say={say} onPayCard={(card, amt) => openPayment(card, amt)} onBack={() => setTab("cards")} />
    ) : <>
      <div className="compact-stats">
        <div><span>Total limits</span><strong>{money(totalLimit, currency)}</strong></div>
        <div><span>Balance owed</span><strong className="negative">{money(totalOwed, currency)}</strong></div>
        <div><span>Available</span><strong className="positive">{money(data.creditCards.reduce((sum, card) => sum + cardAvailable(data, card), 0), currency)}</strong></div>
      </div>

      {data.creditCards.length ? (
        <div className="cc-grid">
          {data.creditCards.map(card => {
            const owed = Math.max(0, cardOutstanding(data, card));
            const limit = amount(card.limit);
            const avail = cardAvailable(data, card);
            const percent = limit ? Math.min(100, Math.max(0, Math.round((owed / limit) * 100))) : 0;
            const color = String(card.color || "#7466eb");
            const barColor = percent >= 85 ? "#e11d48" : percent >= 50 ? "#f59e0b" : color;
            return (
              <button type="button" className="cc-card" key={card.id} onClick={() => setSelectedCardId(String(card.id))} aria-label={`Open ${card.name} details`}>
                <div className="cc-top">
                  <span className="cc-icon" style={{ background: `${color}20`, color }}><CreditCard size={17} /></span>
                  <div className="cc-main">
                    <h3>{card.name}</h3>
                    <small>{card.dueDay ? `Due day ${card.dueDay}` : "Credit card"} · {percent}% used</small>
                  </div>
                  <div className="cc-val">
                    <strong className={percent >= 85 ? "negative" : ""}>{money(owed, currency)}</strong>
                    <small className="sensitive">{money(avail, currency)} free</small>
                  </div>
                  <ChevronRight size={15} className="cc-chev" />
                </div>
                <div className="cc-bar">
                  <span style={{ width: `${percent}%`, background: barColor }} />
                </div>
                <div className="cc-meta">
                  <span>Limit <b className="sensitive">{money(limit, currency)}</b></span>
                  <span className={`cc-pill ${percent >= 85 ? "danger" : percent >= 50 ? "warn" : owed <= 0 ? "good" : "info"}`}>
                    {owed <= 0 ? "Clear" : `${percent}% used`}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="feature-empty">
          <CreditCard size={28} />
          <h3>No credit cards yet</h3>
          <p>Add a card and its credit limit to start tracking spending, or try the Intelligent Calculator directly.</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            <button className="primary-btn" onClick={addCard}><Plus size={16} /> Add credit card</button>
            <button className="outline-btn" onClick={() => openCalculator()}><Brain size={16} /> Open Smart calculator</button>
          </div>
        </div>
      )}
    </>}

    {selectedCard && (
      <CreditCardDetailsModal
        card={selectedCard}
        data={data}
        currency={currency}
        say={say}
        onClose={() => setSelectedCardId("")}
        onEdit={() => { const c = selectedCard; setSelectedCardId(""); editCard(c); }}
        onDelete={() => { void remove("creditCards", selectedCard); }}
        onAddPurchase={() => { const c = selectedCard; setSelectedCardId(""); addPurchase(c); }}
        onPayCard={amt => openPayment(selectedCard, amt)}
        onOpenCalculator={() => openCalculator(selectedCard)}
        onEditTx={tx => { setSelectedCardId(""); editTransaction(tx); }}
      />
    )}

    {payingCard && (
      <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setPayingCard(null); }}>
        <div className="modal-card" role="dialog" aria-modal="true" aria-label="Pay credit card">
          <div className="modal-header">
            <div><span className="eyebrow">SETTLE YOUR CARD BALANCE</span><h2>Pay {payingCard.name}</h2></div>
            <button type="button" className="icon-button" onClick={() => setPayingCard(null)}><X size={20} /></button>
          </div>
          <div className="modal-body">
            <div className="card-payment-balance">Current amount owed <strong>{money(cardOutstanding(data, payingCard), currency)}</strong></div>
            <label className="form-field">
              <span>Pay from bank account *</span>
              <select value={accountId} onChange={e => setAccountId(e.target.value)}>
                <option value="">Choose an account</option>
                {data.accounts.map(a => <option value={String(a.id)} key={a.id}>{a.name}</option>)}
              </select>
            </label>
            <div className="form-row">
              <label className="form-field">
                <span>Amount *</span>
                <input autoFocus type="number" min="0.01" step="0.01" max={cardOutstanding(data, payingCard)} value={payment} onChange={e => setPayment(e.target.value)} placeholder="0.00" />
              </label>
              <label className="form-field">
                <span>Payment date</span>
                <input type="date" max={new Date().toISOString().slice(0, 10)} value={date} onChange={e => setDate(e.target.value)} />
              </label>
            </div>
            <p className="form-hint">{isJarsEnabled(data) ? "The bank account is deducted once. Your jar was already reduced when the purchase was made." : "The bank account is deducted once and your card balance is reduced."}</p>
          </div>
          <div className="modal-footer">
            <button type="button" className="cancel-btn" onClick={() => setPayingCard(null)}>Cancel</button>
            <button type="button" className="primary-btn" disabled={busy} onClick={submitPayment}>{busy ? "Saving..." : <><Check size={16} /> Record payment</>}</button>
          </div>
        </div>
      </div>
    )}
  </>;
}
