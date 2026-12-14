"use client";

import "./credit-card-intelligence.css";
import { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  Brain,
  Calculator,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock3,
  CreditCard,
  Info,
  Plus,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingDown,
  Wallet,
  X,
} from "lucide-react";
import {
  analyzeCard,
  cardInputsFromData,
  clearSavedCardTerms,
  defaultCardInputs,
  defaultTermsForCurrency,
  diffDays,
  estimateIndianLateFee,
  estimateMinimumDue,
  formatCardMoney,
  formatDuration,
  loadSavedCardTerms,
  quickCardVerdict,
  saveCardTermsLocally,
  SUPPORTED_CURRENCIES,
  type CardCalcInputs,
  type CardCalcTransaction,
  type LateFeeMode,
  type PaymentAllocation,
  type RateMode,
  type SavedCardTerms,
  type TxKind,
} from "@/lib/credit-card-calc";
import type { FinanceData, RecordItem } from "@/lib/finance";

type FormState = {
  currency: string;
  totalOutstanding: string;
  creditLimit: string;
  statementBalance: string;
  minimumDue: string;
  billingDate: string;
  dueDate: string;
  interestRate: string;
  rateMode: RateMode;
  newPurchases: string;
  cashWithdrawals: string;
  cashWithdrawalDate: string;
  cashAdvanceRate: string;
  cashAdvanceFeePct: string;
  cashAdvanceMinFee: string;
  lateFeeMode: LateFeeMode;
  latePaymentFee: string;
  otherFees: string;
  overLimitFeePct: string;
  gstPct: string;
  prevStatementPaidInFull: boolean;
  includePreBillingInterest: boolean;
  avgPriorPurchaseDays: string;
  cycleDays: string;
  madPct: string;
  madFloor: string;
  paymentAllocation: PaymentAllocation;
  intendedPayment: string;
  paymentDate: string;
  availableBudget: string;
  useTransactions: boolean;
  transactions: CardCalcTransaction[];
};

const toNum = (v: string) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const niceDate = (d: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d || "—";
  const dt = new Date(`${d}T12:00:00`);
  return Number.isNaN(dt.getTime()) ? d : dt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

function inputsToForm(inp: CardCalcInputs): FormState {
  return {
    currency: inp.currency,
    totalOutstanding: String(inp.totalOutstanding),
    creditLimit: String(inp.creditLimit),
    statementBalance: String(inp.statementBalance),
    minimumDue: String(inp.minimumDue),
    billingDate: inp.billingDate,
    dueDate: inp.dueDate,
    interestRate: String(inp.interestRate),
    rateMode: inp.rateMode,
    newPurchases: inp.newPurchases ? String(inp.newPurchases) : "0",
    cashWithdrawals: inp.cashWithdrawals ? String(inp.cashWithdrawals) : "0",
    cashWithdrawalDate: inp.cashWithdrawalDate,
    cashAdvanceRate: inp.cashAdvanceRate !== null ? String(inp.cashAdvanceRate) : "",
    cashAdvanceFeePct: String(inp.cashAdvanceFeePct),
    cashAdvanceMinFee: String(inp.cashAdvanceMinFee),
    lateFeeMode: inp.lateFeeMode,
    latePaymentFee: String(inp.latePaymentFee),
    otherFees: inp.otherFees ? String(inp.otherFees) : "0",
    overLimitFeePct: String(inp.overLimitFeePct),
    gstPct: String(inp.gstPct),
    prevStatementPaidInFull: inp.prevStatementPaidInFull,
    includePreBillingInterest: inp.includePreBillingInterest,
    avgPriorPurchaseDays: String(inp.avgPriorPurchaseDays),
    cycleDays: String(inp.cycleDays),
    madPct: String(inp.madPct),
    madFloor: String(inp.madFloor),
    paymentAllocation: inp.paymentAllocation,
    intendedPayment: String(inp.intendedPayment),
    paymentDate: inp.paymentDate,
    availableBudget: inp.availableBudget ? String(inp.availableBudget) : "",
    useTransactions: inp.useTransactions,
    transactions: inp.transactions,
  };
}

function formToInputs(f: FormState): CardCalcInputs {
  return {
    currency: f.currency,
    totalOutstanding: toNum(f.totalOutstanding),
    creditLimit: toNum(f.creditLimit),
    statementBalance: toNum(f.statementBalance),
    minimumDue: toNum(f.minimumDue),
    billingDate: f.billingDate,
    dueDate: f.dueDate,
    interestRate: toNum(f.interestRate),
    rateMode: f.rateMode,
    newPurchases: toNum(f.newPurchases),
    cashWithdrawals: toNum(f.cashWithdrawals),
    cashWithdrawalDate: f.cashWithdrawalDate,
    cashAdvanceRate: f.cashAdvanceRate.trim() !== "" && Number.isFinite(Number(f.cashAdvanceRate)) ? Number(f.cashAdvanceRate) : null,
    cashAdvanceFeePct: toNum(f.cashAdvanceFeePct),
    cashAdvanceMinFee: toNum(f.cashAdvanceMinFee),
    lateFeeMode: f.lateFeeMode,
    latePaymentFee: toNum(f.latePaymentFee),
    otherFees: toNum(f.otherFees),
    overLimitFeePct: toNum(f.overLimitFeePct),
    gstPct: toNum(f.gstPct),
    prevStatementPaidInFull: f.prevStatementPaidInFull,
    includePreBillingInterest: f.includePreBillingInterest,
    avgPriorPurchaseDays: toNum(f.avgPriorPurchaseDays),
    cycleDays: toNum(f.cycleDays) || 30,
    madPct: toNum(f.madPct) || 5,
    madFloor: toNum(f.madFloor),
    paymentAllocation: f.paymentAllocation,
    intendedPayment: toNum(f.intendedPayment),
    paymentDate: f.paymentDate,
    availableBudget: toNum(f.availableBudget),
    useTransactions: f.useTransactions,
    transactions: f.transactions,
  };
}

function compactAxis(value: number, currency: string): string {
  const abs = Math.abs(value);
  if (currency === "INR") {
    if (abs >= 100_000) return `₹${(value / 100_000).toFixed(1)}L`;
    if (abs >= 1_000) return `₹${Math.round(value / 1_000)}k`;
    return `₹${Math.round(value)}`;
  }
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${Math.round(value / 1_000)}k`;
  return String(Math.round(value));
}

type WorkspaceProps = {
  data: FinanceData;
  appCurrency: string;
  initialCardId?: string;
  say?: (message: string) => void;
  onPayCard?: (card: RecordItem, suggestedAmount: number) => void;
  onBack?: () => void;
};

export function CreditCardCalculatorWorkspace({ data, appCurrency, initialCardId = "", say, onPayCard, onBack }: WorkspaceProps) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedCardId, setSelectedCardId] = useState(initialCardId);
  const [form, setForm] = useState<FormState>(() => {
    const card = initialCardId ? data.creditCards.find(c => String(c.id) === initialCardId) : undefined;
    if (card) {
      const saved = loadSavedCardTerms(String(card.id));
      return inputsToForm(cardInputsFromData(data, card, today, appCurrency || "INR", saved));
    }
    return inputsToForm(defaultCardInputs(today, "INR"));
  });
  const [scenarioTab, setScenarioTab] = useState<"s1" | "s2" | "s3" | "s4">("s4");
  const [chartMode, setChartMode] = useState<"cycle" | "lifetime">("cycle");
  const [newTx, setNewTx] = useState<{ label: string; amount: string; date: string; kind: TxKind }>({
    label: "",
    amount: "",
    date: today,
    kind: "new_purchase",
  });

  const selectedCard = selectedCardId ? data.creditCards.find(c => String(c.id) === selectedCardId) : undefined;
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm(prev => ({ ...prev, [key]: value }));

  const inputs = useMemo(() => formToInputs(form), [form]);
  const analysis = useMemo(() => analyzeCard(inputs, today), [inputs, today]);
  const { balances: bal, intended, minimum, minimumFixed, smart, fullStatement, fullClear } = analysis;

  const m = (v: number, digits = 0) => formatCardMoney(v, form.currency, digits);

  function selectSource(cardId: string) {
    setSelectedCardId(cardId);
    if (!cardId) {
      setForm(inputsToForm(defaultCardInputs(today, "INR")));
      return;
    }
    const card = data.creditCards.find(c => String(c.id) === cardId);
    if (!card) return;
    const saved = loadSavedCardTerms(String(card.id));
    setForm(inputsToForm(cardInputsFromData(data, card, today, appCurrency || "INR", saved)));
  }

  function changeCurrency(next: string) {
    const terms = defaultTermsForCurrency(next);
    setForm(prev => ({
      ...prev,
      currency: next,
      gstPct: String(terms.gstPct),
      lateFeeMode: terms.lateFeeMode,
      latePaymentFee: String(terms.latePaymentFee),
      madFloor: String(terms.madFloor),
      cashAdvanceMinFee: String(terms.cashAdvanceMinFee),
    }));
  }

  function resetCalculator() {
    if (selectedCard) {
      clearSavedCardTerms(String(selectedCard.id));
      setForm(inputsToForm(cardInputsFromData(data, selectedCard, today, appCurrency || "INR")));
      say?.(`Reset calculator to ${selectedCard.name}'s current balance and default terms.`);
    } else {
      setForm(inputsToForm(defaultCardInputs(today, "INR")));
      say?.("Calculator reset to default ₹50,000 example.");
    }
  }

  function saveTerms() {
    if (!selectedCard) return;
    const terms: SavedCardTerms = {
      interestRate: toNum(form.interestRate),
      rateMode: form.rateMode,
      billingDayOffset: Math.max(10, Math.min(28, diffDays(form.billingDate, form.dueDate) || 20)),
      gstPct: toNum(form.gstPct),
      madPct: toNum(form.madPct) || 5,
      madFloor: toNum(form.madFloor),
      cashAdvanceFeePct: toNum(form.cashAdvanceFeePct),
      cashAdvanceMinFee: toNum(form.cashAdvanceMinFee),
      lateFeeMode: form.lateFeeMode,
      latePaymentFee: toNum(form.latePaymentFee),
      overLimitFeePct: toNum(form.overLimitFeePct),
      paymentAllocation: form.paymentAllocation,
      prevStatementPaidInFull: form.prevStatementPaidInFull,
      includePreBillingInterest: form.includePreBillingInterest,
      avgPriorPurchaseDays: toNum(form.avgPriorPurchaseDays),
    };
    saveCardTermsLocally(String(selectedCard.id), terms);
    say?.(`Saved ${selectedCard.name} calculator terms in this browser.`);
  }

  function autoCalcMad() {
    const est = estimateMinimumDue(toNum(form.statementBalance), toNum(form.madPct) || 5, toNum(form.madFloor), toNum(form.otherFees), toNum(form.gstPct));
    set("minimumDue", String(est));
  }

  function syncTotal() {
    const sum = Math.round((bal.statementBalance + bal.newPurchases + bal.cashWithdrawals) * 100) / 100;
    set("totalOutstanding", String(sum));
  }

  function applyPayment(amt: number, date?: string) {
    setForm(prev => ({
      ...prev,
      intendedPayment: String(Math.round(Math.max(0, amt) * 100) / 100),
      ...(date ? { paymentDate: date } : {}),
    }));
  }

  function addTransaction() {
    const amt = toNum(newTx.amount);
    if (amt <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(newTx.date)) {
      say?.("Enter a positive amount and valid date for the transaction.");
      return;
    }
    const item: CardCalcTransaction = {
      id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `tx-${Date.now()}`,
      label: newTx.label.trim() || (newTx.kind === "cash_withdrawal" ? "Cash withdrawal" : newTx.kind === "new_purchase" ? "New purchase" : "Statement purchase"),
      amount: Math.round(amt * 100) / 100,
      date: newTx.date,
      kind: newTx.kind,
    };
    setForm(prev => ({ ...prev, useTransactions: true, transactions: [...prev.transactions, item] }));
    setNewTx({ label: "", amount: "", date: today, kind: "new_purchase" });
  }

  function removeTransaction(id: string) {
    setForm(prev => ({ ...prev, transactions: prev.transactions.filter(t => t.id !== id) }));
  }

  const sliderMax = Math.max(100, Math.ceil(bal.effectiveTotalOutstanding));
  const sliderStep = form.currency === "INR" ? (sliderMax >= 20_000 ? 500 : 100) : sliderMax >= 2_000 ? 25 : 5;
  const utilColor = bal.currentUtilizationPct > 75 ? "#d4534f" : bal.currentUtilizationPct > 30 ? "#d98a1c" : "#27b48f";

  const tooltipStyle = {
    border: "1px solid var(--line)",
    borderRadius: 12,
    background: "var(--surface)",
    color: "var(--text)",
    boxShadow: "0 10px 28px rgba(20,26,56,.14)",
    fontSize: 12,
  };

  return (
    <div className="cci-root">
      {/* Source & currency toolbar */}
      <div className="cci-toolbar">
        <div className="cci-toolbar-left">
          <span className="cci-source-label"><CreditCard size={13} /> Card source</span>
          <select className="cci-source-select" aria-label="Choose card source" value={selectedCardId} onChange={e => selectSource(e.target.value)}>
            <option value="">Manual / custom calculator (₹ INR example)</option>
            {data.creditCards.map(card => (
              <option key={card.id} value={String(card.id)}>
                {card.name} (from your workspace)
              </option>
            ))}
          </select>
          <span className="cci-estimate-pill"><Sparkles size={11} /> Estimates · does not move money</span>
        </div>
        <div className="cci-toolbar-right">
          <select className="cci-currency-select" aria-label="Calculator currency" value={form.currency} onChange={e => changeCurrency(e.target.value)}>
            {SUPPORTED_CURRENCIES.map(code => (
              <option key={code} value={code}>{code === "INR" ? "₹ INR" : code}</option>
            ))}
          </select>
          <button type="button" className="outline-btn" onClick={resetCalculator}><RotateCcw size={14} /> Reset</button>
          {onBack && <button type="button" className="outline-btn" onClick={onBack}>Back to cards</button>}
        </div>
      </div>

      {/* Validation issues */}
      {analysis.issues.length > 0 && (
        <div className="cci-issues" role="status">
          {analysis.issues.map((issue, idx) => (
            <div key={idx} className={`cci-issue ${issue.severity}`}>
              {issue.severity === "error" ? <ShieldAlert size={16} /> : <AlertTriangle size={16} />}
              <span>{issue.message}</span>
              {issue.field === "totalOutstanding" && (
                <button type="button" onClick={syncTotal}>Sync total</button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Top Smart Verdict Banner */}
      <section className={`cci-verdict ${analysis.verdict.tone}`} aria-label="Smart advisor verdict">
        <div className="cci-verdict-head">
          <Brain size={15} />
          <span>{analysis.verdict.eyebrow}</span>
        </div>
        <h3>{analysis.verdict.title}</h3>
        <ul>
          {analysis.verdict.lines.map((line, i) => <li key={i}>{line}</li>)}
        </ul>
        {analysis.valid && (
          <div className="cci-verdict-actions">
            <button type="button" className="primary-btn" onClick={() => applyPayment(smart.payment, analysis.recommendations[1].recommendedDate)}>
              <Sparkles size={14} /> Try Smart Payment ({m(smart.payment)})
            </button>
            <button type="button" className="outline-btn" onClick={() => applyPayment(fullStatement.payment, analysis.recommendations[2].recommendedDate)}>
              <BadgeCheck size={14} /> Try Best Payment ({m(fullStatement.payment)})
            </button>
            {selectedCard && onPayCard && bal.effectiveTotalOutstanding > 0 && (
              <button type="button" className="outline-btn" onClick={() => onPayCard(selectedCard, Math.min(intended.payment || smart.payment, bal.effectiveTotalOutstanding))}>
                <Wallet size={14} /> Record payment on {selectedCard.name} <ArrowRight size={13} />
              </button>
            )}
          </div>
        )}
      </section>

      {/* 5-KPI Summary Dashboard distinguishing core balances */}
      <section className="cci-summary-grid" aria-label="Balance summary">
        <div className="cci-kpi accent">
          <small>Statement balance</small>
          <strong>{m(bal.statementBalance)}</strong>
          <span>Billed on {niceDate(form.billingDate)} · due {niceDate(form.dueDate)}</span>
        </div>
        <div className="cci-kpi">
          <small>Total outstanding</small>
          <strong>{m(bal.effectiveTotalOutstanding)}</strong>
          <span>{bal.newPurchases > 0 ? `Incl. ${m(bal.newPurchases)} unbilled` : "Statement + unbilled"}</span>
        </div>
        <div className="cci-kpi">
          <small>Minimum due (MAD)</small>
          <strong>{m(bal.minimumDue)}</strong>
          <span>Avoids late fee only — not interest-free</span>
        </div>
        <div className="cci-kpi good">
          <small>Available credit limit</small>
          <strong>{bal.creditLimit > 0 ? m(bal.availableCreditNow) : "—"}</strong>
          <span>{bal.creditLimit > 0 ? `After payment: ${m(intended.remainingCreditLimit)}` : "Enter credit limit"}</span>
        </div>
        <div className={`cci-kpi ${intended.interestBearingBalance > 0 ? "danger" : "good"}`}>
          <small>Interest-bearing balance</small>
          <strong>{m(intended.interestBearingBalance)}</strong>
          <span>{intended.graceActive ? "Grace period active on purchases" : "Accrues daily interest after payment"}</span>
        </div>
      </section>

      {/* Main two-column workspace: Inputs left, Live Advisor right */}
      <div className="cci-main-grid">
        {/* LEFT: Input Panel */}
        <section className="cci-panel" aria-label="Credit card inputs">
          <div className="cci-panel-head">
            <div>
              <h3><Calculator size={16} /> Card &amp; statement details</h3>
              <p>Enter your numbers manually or tweak values pulled from your saved card.</p>
            </div>
          </div>

          <div className="cci-fieldset">
            <div className="cci-fieldset-title">Balances &amp; limit</div>
            <div className="form-row">
              <label className="form-field">
                <span>Statement balance *</span>
                <input type="number" min="0" step="any" value={form.statementBalance} onChange={e => set("statementBalance", e.target.value)} disabled={form.useTransactions && bal.txStatement.length > 0} />
              </label>
              <label className="form-field">
                <span>Total outstanding *</span>
                <input type="number" min="0" step="any" value={form.totalOutstanding} onChange={e => set("totalOutstanding", e.target.value)} />
              </label>
            </div>
            <div className="form-row">
              <label className="form-field">
                <span>Total credit limit</span>
                <input type="number" min="0" step="any" value={form.creditLimit} onChange={e => set("creditLimit", e.target.value)} />
              </label>
              <label className="form-field">
                <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  Minimum due (MAD)
                  <button type="button" className="cci-inline-btn" onClick={autoCalcMad}>Auto {form.madPct || 5}%</button>
                </span>
                <input type="number" min="0" step="any" value={form.minimumDue} onChange={e => set("minimumDue", e.target.value)} />
              </label>
            </div>
            {bal.creditLimit > 0 && (
              <div className="cci-util">
                <div className="cci-util-top">
                  <span>Credit utilization</span>
                  <strong>{bal.currentUtilizationPct.toFixed(1)}% → {intended.postPaymentUtilizationPct.toFixed(1)}%</strong>
                </div>
                <div className="cci-util-bar" title="Vertical tick marks the recommended 30% utilization ceiling">
                  <span className="cci-util-fill" style={{ width: `${Math.min(100, bal.currentUtilizationPct)}%`, background: utilColor, opacity: 0.35 }} />
                  <span className="cci-util-after" style={{ width: `${Math.min(100, intended.postPaymentUtilizationPct)}%` }} />
                  <span className="cci-util-mark" />
                </div>
                <div className="cci-util-legend">
                  <span>Now: {m(bal.effectiveTotalOutstanding)} / {m(bal.creditLimit)}</span>
                  <span>30% target: {m(bal.creditLimit * 0.3)}</span>
                </div>
              </div>
            )}
          </div>

          <div className="cci-fieldset">
            <div className="cci-fieldset-title">Dates &amp; interest rate</div>
            <div className="form-row">
              <label className="form-field">
                <span>Billing date *</span>
                <input type="date" value={form.billingDate} onChange={e => set("billingDate", e.target.value)} />
              </label>
              <label className="form-field">
                <span>Payment due date *</span>
                <input type="date" value={form.dueDate} onChange={e => set("dueDate", e.target.value)} />
              </label>
            </div>
            <div className="cci-rate-row">
              <label className="form-field">
                <span>Interest rate ({form.rateMode === "monthly" ? "% / month" : "% / year APR"}) *</span>
                <input type="number" min="0" max="200" step="0.05" value={form.interestRate} onChange={e => set("interestRate", e.target.value)} />
              </label>
              <div className="cci-seg" role="group" aria-label="Interest rate period">
                <button type="button" className={form.rateMode === "monthly" ? "on" : ""} onClick={() => {
                  if (form.rateMode === "annual") setForm(p => ({ ...p, rateMode: "monthly", interestRate: String(Math.round((toNum(p.interestRate) / 12) * 100) / 100) }));
                }}>Monthly</button>
                <button type="button" className={form.rateMode === "annual" ? "on" : ""} onClick={() => {
                  if (form.rateMode === "monthly") setForm(p => ({ ...p, rateMode: "annual", interestRate: String(Math.round((toNum(p.interestRate) * 12) * 100) / 100) }));
                }}>Annual</button>
              </div>
            </div>
            <div className="cci-rate-hint">
              Equals <strong>{bal.purchaseMonthlyPct.toFixed(2)}%/mo</strong> · <strong>{bal.purchaseApr.toFixed(2)}% APR</strong> · {(bal.purchaseApr / 365).toFixed(4)}%/day · Grace window: {bal.graceDays} days
            </div>
          </div>

          <div className="cci-fieldset">
            <div className="cci-fieldset-title">New activity &amp; fees</div>
            <div className="form-row">
              <label className="form-field">
                <span>New purchases (unbilled)</span>
                <input type="number" min="0" step="any" value={form.newPurchases} onChange={e => set("newPurchases", e.target.value)} disabled={form.useTransactions && bal.txNew.length > 0} />
              </label>
              <label className="form-field">
                <span>Cash withdrawals</span>
                <input type="number" min="0" step="any" value={form.cashWithdrawals} onChange={e => set("cashWithdrawals", e.target.value)} disabled={form.useTransactions && bal.txCash.length > 0} />
              </label>
            </div>
            {toNum(form.cashWithdrawals) > 0 && !(form.useTransactions && bal.txCash.length > 0) && (
              <label className="form-field">
                <span>Cash withdrawal date</span>
                <input type="date" value={form.cashWithdrawalDate} onChange={e => set("cashWithdrawalDate", e.target.value)} />
              </label>
            )}
            <div className="form-row">
              <label className="form-field">
                <span>Other / additional fees</span>
                <input type="number" min="0" step="any" value={form.otherFees} onChange={e => set("otherFees", e.target.value)} />
              </label>
              <label className="form-field">
                <span style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                  Late fee {form.lateFeeMode === "auto_slab" && form.currency === "INR" ? "(slab est.)" : "(if late)"}
                  {form.currency === "INR" && (
                    <button
                      type="button"
                      className="cci-inline-btn"
                      onClick={() => set("lateFeeMode", form.lateFeeMode === "auto_slab" ? "custom" : "auto_slab")}
                    >
                      {form.lateFeeMode === "auto_slab" ? "Edit" : "Auto"}
                    </button>
                  )}
                </span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={form.lateFeeMode === "auto_slab" && form.currency === "INR" ? String(estimateIndianLateFee(bal.statementBalance)) : form.latePaymentFee}
                  disabled={form.lateFeeMode === "auto_slab" && form.currency === "INR"}
                  onChange={e => set("latePaymentFee", e.target.value)}
                />
              </label>
            </div>
          </div>

          <div className="cci-fieldset">
            <div className="cci-fieldset-title">Your payment plan</div>
            <div className="form-row">
              <label className="form-field">
                <span>Amount you intend to pay</span>
                <input type="number" min="0" step="any" value={form.intendedPayment} onChange={e => set("intendedPayment", e.target.value)} />
              </label>
              <label className="form-field">
                <span>Expected payment date</span>
                <input type="date" value={form.paymentDate} onChange={e => set("paymentDate", e.target.value)} />
              </label>
            </div>
            <label className="form-field">
              <span>Available payment budget (optional, for Smart advice)</span>
              <input type="number" min="0" step="any" placeholder="Leave blank for auto-balanced target" value={form.availableBudget} onChange={e => set("availableBudget", e.target.value)} />
            </label>
            <label className="cci-check">
              <input type="checkbox" checked={form.prevStatementPaidInFull} onChange={e => set("prevStatementPaidInFull", e.target.checked)} />
              <span>Previous statement was paid in full (interest-free grace period currently active).</span>
            </label>
          </div>

          {/* Optional transaction-level breakdown */}
          <details className="cci-details">
            <summary><span>Transaction-level dates ({form.transactions.length})</span><ChevronDown size={15} /></summary>
            <div className="cci-details-body">
              <label className="cci-check">
                <input type="checkbox" checked={form.useTransactions} onChange={e => set("useTransactions", e.target.checked)} />
                <span>Use exact transaction dates below for daily-balance interest (overrides totals for categories that have rows).</span>
              </label>
              {form.transactions.length > 0 && (
                <div className="cci-tx-list">
                  {form.transactions.map(tx => (
                    <div className="cci-tx-row" key={tx.id}>
                      <div>
                        <strong>{tx.label}</strong>
                        <small>{niceDate(tx.date)} · {tx.kind === "statement_purchase" ? "Statement" : tx.kind === "new_purchase" ? "New purchase" : "Cash withdrawal"}</small>
                      </div>
                      <b>{m(tx.amount)}</b>
                      <button type="button" aria-label={`Remove ${tx.label}`} onClick={() => removeTransaction(tx.id)}><Trash2 size={13} /></button>
                    </div>
                  ))}
                </div>
              )}
              <div className="form-row">
                <label className="form-field">
                  <span>Label</span>
                  <input placeholder="e.g. Flight ticket" value={newTx.label} onChange={e => setNewTx({ ...newTx, label: e.target.value })} />
                </label>
                <label className="form-field">
                  <span>Amount</span>
                  <input type="number" min="0.01" step="any" placeholder="0" value={newTx.amount} onChange={e => setNewTx({ ...newTx, amount: e.target.value })} />
                </label>
              </div>
              <div className="form-row">
                <label className="form-field">
                  <span>Date</span>
                  <input type="date" value={newTx.date} onChange={e => setNewTx({ ...newTx, date: e.target.value })} />
                </label>
                <label className="form-field">
                  <span>Type</span>
                  <select value={newTx.kind} onChange={e => setNewTx({ ...newTx, kind: e.target.value as TxKind })}>
                    <option value="statement_purchase">Statement purchase</option>
                    <option value="new_purchase">New purchase (unbilled)</option>
                    <option value="cash_withdrawal">Cash withdrawal</option>
                  </select>
                </label>
              </div>
              <button type="button" className="outline-btn" onClick={addTransaction}><Plus size={14} /> Add transaction</button>
            </div>
          </details>

          {/* Advanced card terms & assumptions */}
          <details className="cci-details">
            <summary><span>Card terms, GST &amp; assumptions</span><ChevronDown size={15} /></summary>
            <div className="cci-details-body">
              <div className="form-row">
                <label className="form-field">
                  <span>GST / tax on interest &amp; fees (%)</span>
                  <input type="number" min="0" max="50" step="0.5" value={form.gstPct} onChange={e => set("gstPct", e.target.value)} />
                </label>
                <label className="form-field">
                  <span>Billing cycle (days)</span>
                  <input type="number" min="25" max="35" step="1" value={form.cycleDays} onChange={e => set("cycleDays", e.target.value)} />
                </label>
              </div>
              <div className="form-row">
                <label className="form-field">
                  <span>MAD formula (%)</span>
                  <input type="number" min="1" max="100" step="0.5" value={form.madPct} onChange={e => set("madPct", e.target.value)} />
                </label>
                <label className="form-field">
                  <span>MAD minimum floor</span>
                  <input type="number" min="0" step="any" value={form.madFloor} onChange={e => set("madFloor", e.target.value)} />
                </label>
              </div>
              <div className="form-row">
                <label className="form-field">
                  <span>Late-fee rule</span>
                  <select value={form.lateFeeMode} onChange={e => set("lateFeeMode", e.target.value as LateFeeMode)}>
                    <option value="auto_slab" disabled={form.currency !== "INR"}>Auto Indian slab estimate</option>
                    <option value="custom">Custom flat fee</option>
                  </select>
                </label>
                <label className="form-field">
                  <span>Over-limit fee (%)</span>
                  <input type="number" min="0" max="20" step="0.1" value={form.overLimitFeePct} onChange={e => set("overLimitFeePct", e.target.value)} />
                </label>
              </div>
              <div className="form-row">
                <label className="form-field">
                  <span>Cash advance fee (%)</span>
                  <input type="number" min="0" max="20" step="0.1" value={form.cashAdvanceFeePct} onChange={e => set("cashAdvanceFeePct", e.target.value)} />
                </label>
                <label className="form-field">
                  <span>Cash advance min fee</span>
                  <input type="number" min="0" step="any" value={form.cashAdvanceMinFee} onChange={e => set("cashAdvanceMinFee", e.target.value)} />
                </label>
              </div>
              <div className="form-row">
                <label className="form-field">
                  <span>Cash advance rate (optional, {form.rateMode})</span>
                  <input type="number" min="0" max="200" step="0.05" placeholder="Same as purchase rate" value={form.cashAdvanceRate} onChange={e => set("cashAdvanceRate", e.target.value)} />
                </label>
                <label className="form-field">
                  <span>Avg. days before billing</span>
                  <input type="number" min="0" max="31" step="1" value={form.avgPriorPurchaseDays} onChange={e => set("avgPriorPurchaseDays", e.target.value)} />
                </label>
              </div>
              <label className="form-field">
                <span>Payment allocation order</span>
                <select value={form.paymentAllocation} onChange={e => set("paymentAllocation", e.target.value as PaymentAllocation)}>
                  <option value="fees_cash_purchases">Fees → Cash advances → Purchases (typical)</option>
                  <option value="fees_purchases_cash">Fees → Purchases → Cash advances</option>
                  <option value="highest_apr_first">Fees → Highest APR first</option>
                </select>
              </label>
              <label className="cci-check">
                <input type="checkbox" checked={form.includePreBillingInterest} onChange={e => set("includePreBillingInterest", e.target.checked)} />
                <span>Include pre-billing purchase-date interest when grace period is lost (standard for most Indian issuers).</span>
              </label>
              {selectedCard && (
                <button type="button" className="outline-btn" onClick={saveTerms}>
                  Save terms for {selectedCard.name} (this browser only)
                </button>
              )}
            </div>
          </details>
        </section>

        {/* RIGHT: Live Recommendations, What-If, Scenarios, Breakdown */}
        <div className="cci-stack">
          {/* 3 Payment Recommendation Cards */}
          <section className="cci-panel" aria-label="Payment recommendations">
            <div className="cci-panel-head">
              <div>
                <h3><Sparkles size={16} /> Smart payment recommendations</h3>
                <p>Compare the minimum requirement, an intelligent balanced target, and the lowest-cost option.</p>
              </div>
            </div>
            <div className="cci-rec-grid">
              {analysis.recommendations.map(rec => (
                <div key={rec.id} className={`cci-rec ${rec.tone}`}>
                  <div className="cci-rec-top">
                    <h4>{rec.title}</h4>
                    <span className={`cci-badge ${rec.tone}`}>{rec.badge}</span>
                  </div>
                  <div className="cci-rec-amount">{m(rec.amount)}</div>
                  <div className="cci-rec-date"><CalendarClock size={12} /> Pay by {niceDate(rec.recommendedDate)}</div>
                  <p className="cci-rec-headline">{rec.headline}</p>
                  <ul>
                    {rec.bullets.map((b, i) => <li key={i}>{b}</li>)}
                  </ul>
                  <button
                    type="button"
                    className={rec.id === "smart" ? "primary-btn" : "outline-btn"}
                    onClick={() => applyPayment(rec.amount, rec.recommendedDate)}
                  >
                    {Math.abs(intended.payment - rec.amount) < 0.5 ? "Selected in plan" : `Use ${m(rec.amount)}`}
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Interactive What-If Calculator */}
          <section className="cci-panel" aria-label="Interactive what-if calculator">
            <div className="cci-panel-head">
              <div>
                <h3><SlidersHorizontal size={16} /> Interactive what-if simulator</h3>
                <p>Drag the slider or click any row below to immediately see how your payment amount and date change the outcome.</p>
              </div>
            </div>
            <div className="cci-slider-box">
              <div className="cci-slider-head">
                <div>
                  <span>If you pay on <b>{niceDate(form.paymentDate)}</b>:</span>
                </div>
                <strong>{m(intended.payment)}</strong>
              </div>
              <input
                type="range"
                className="cci-range"
                aria-label="What-if payment amount"
                min={0}
                max={sliderMax}
                step={sliderStep}
                value={Math.min(sliderMax, Math.max(0, intended.payment))}
                onChange={e => set("intendedPayment", e.target.value)}
              />
              <div className="cci-slider-ticks">
                <span>{m(0)}</span>
                <span>MAD {m(bal.minimumDue)}</span>
                <span>Stmt {m(bal.statementBalance)}</span>
                <span>Full {m(bal.effectiveTotalOutstanding)}</span>
              </div>
              <div className="cci-quick-pills">
                {analysis.whatIf.map(row => (
                  <button
                    type="button"
                    key={row.payment}
                    className={Math.abs(row.payment - intended.payment) < 0.5 ? "on" : ""}
                    onClick={() => applyPayment(row.payment)}
                  >
                    {m(row.payment)}
                  </button>
                ))}
              </div>
            </div>

            <div className="cci-outcome-grid">
              <div className="cci-outcome">
                <small>Remaining balance</small>
                <strong>{m(intended.remainingPrincipal)}</strong>
                <em>Next bill est. {m(intended.projectedNextBalance)}</em>
              </div>
              <div className="cci-outcome">
                <small>Next-cycle charges</small>
                <strong className={intended.totalCharges > 0 ? "cci-neg" : "cci-pos"}>{m(intended.totalCharges)}</strong>
                <em>Int. {m(intended.totalInterest)} · Fees/GST {m(intended.totalFees + intended.totalGst)}</em>
              </div>
              <div className="cci-outcome">
                <small>Savings vs minimum</small>
                <strong className={intended.nextCycleSavingsVsMin > 0 ? "cci-pos" : ""}>{m(intended.nextCycleSavingsVsMin)}</strong>
                <em>{intended.lifetimeSavingsVsMin > 0 ? `~${m(intended.lifetimeSavingsVsMin)} over payoff` : "Next cycle"}</em>
              </div>
              <div className="cci-outcome">
                <small>Time to clear (fixed)</small>
                <strong className={intended.payoff.neverClears ? "cci-neg" : ""}>{formatDuration(intended.payoff.months, intended.payoff.neverClears)}</strong>
                <em>Total repaid ~{m(intended.payoff.totalPaid)}</em>
              </div>
            </div>

            {analysis.whatIf.length > 0 && (
              <div className="cci-tablewrap">
                <table className="cci-table">
                  <thead>
                    <tr>
                      <th>Payment</th>
                      <th>Remaining</th>
                      <th>Est. interest</th>
                      <th>Fees &amp; GST</th>
                      <th>Total charges</th>
                      <th>Savings vs MAD</th>
                      <th>Utilization</th>
                      <th>Time to clear</th>
                    </tr>
                  </thead>
                  <tbody>
                    {analysis.whatIf.map(row => {
                      const isActive = Math.abs(row.payment - intended.payment) < 0.5;
                      const tagCls = row.label === "Minimum" ? "min" : row.label === "Smart" ? "smart" : row.label === "Full balance" || row.label === "Statement" ? "best" : row.label === "Your plan" ? "plan" : "";
                      return (
                        <tr
                          key={row.payment}
                          className={`${isActive ? "active" : ""} ${row.graceActive && row.totalInterest === 0 ? "best-row" : ""}`}
                          onClick={() => applyPayment(row.payment)}
                          title="Click to test this payment amount"
                        >
                          <td>
                            {m(row.payment)}
                            {tagCls && <span className={`cci-row-tag ${tagCls}`}>{row.label}</span>}
                          </td>
                          <td>{m(row.remainingPrincipal)}</td>
                          <td className={row.totalInterest > 0 ? "cci-neg" : "cci-pos"}>{m(row.totalInterest)}</td>
                          <td>{m(row.totalFees + row.totalGst)}</td>
                          <td className={row.totalCharges > 0 ? "cci-neg" : "cci-pos"}>{m(row.totalCharges)}</td>
                          <td className={row.nextCycleSavingsVsMin > 0 ? "cci-pos" : ""}>{row.nextCycleSavingsVsMin > 0 ? m(row.nextCycleSavingsVsMin) : "—"}</td>
                          <td>{bal.creditLimit > 0 ? `${row.postPaymentUtilizationPct.toFixed(0)}%` : "—"}</td>
                          <td className={row.payoff.neverClears ? "cci-neg" : ""}>{formatDuration(row.payoff.months, row.payoff.neverClears)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* 4 Detailed Scenarios */}
          <section className="cci-panel" aria-label="Detailed payment scenarios">
            <div className="cci-panel-head">
              <div>
                <h3><TrendingDown size={16} /> Scenario breakdown &amp; timing advice</h3>
                <p>Plain-language impact of each strategy, including what happens if you delay payment.</p>
              </div>
            </div>
            <div className="cci-scen-tabs" role="tablist">
              <button type="button" role="tab" aria-selected={scenarioTab === "s1"} className={scenarioTab === "s1" ? "on" : ""} onClick={() => setScenarioTab("s1")}>1. Minimum only</button>
              <button type="button" role="tab" aria-selected={scenarioTab === "s2"} className={scenarioTab === "s2" ? "on" : ""} onClick={() => setScenarioTab("s2")}>2. More than minimum</button>
              <button type="button" role="tab" aria-selected={scenarioTab === "s3"} className={scenarioTab === "s3" ? "on" : ""} onClick={() => setScenarioTab("s3")}>3. Full statement</button>
              <button type="button" role="tab" aria-selected={scenarioTab === "s4"} className={scenarioTab === "s4" ? "on" : ""} onClick={() => setScenarioTab("s4")}>4. Smart advisor &amp; timing</button>
            </div>

            {scenarioTab === "s1" && (
              <div className="cci-scen-body">
                <p className="cci-scen-explain">
                  <strong>Why paying only the minimum is expensive:</strong> Paying {m(minimum.payment)} by {niceDate(form.dueDate)} avoids a late-payment fee, <em>not</em> interest. You lose your interest-free period, so daily interest accrues on the statement balance{bal.newPurchases > 0 ? " and new purchases" : ""} at <strong>{bal.purchaseApr}% APR</strong>{toNum(form.gstPct) > 0 ? ` plus ${form.gstPct}% GST` : ""}. Next statement&apos;s estimated charges ({m(minimum.totalCharges)}) {minimum.totalCharges >= minimum.payment ? "actually exceed your payment!" : "eat heavily into your payment."}
                </p>
                <div className="cci-scen-grid">
                  <div className="cci-scen-metric"><small>Pay now</small><b>{m(minimum.payment)}</b></div>
                  <div className="cci-scen-metric"><small>Next-cycle charges</small><b className="cci-neg">{m(minimum.totalCharges)}</b></div>
                  <div className="cci-scen-metric"><small>Projected next balance</small><b>{m(minimum.projectedNextBalance)}</b></div>
                  <div className="cci-scen-metric"><small>If fixed at {m(minimum.payment)}/mo</small><b>{formatDuration(minimumFixed.payoff.months, minimumFixed.payoff.neverClears)}</b></div>
                </div>
                <p className="cci-scen-explain">
                  Continuing with declining minimum-only payments takes <strong>{formatDuration(minimum.payoff.months, minimum.payoff.neverClears)}</strong> and adds roughly <strong>{m(minimum.payoff.totalExtraCost)}</strong> in total interest, fees and tax (total repaid ~{m(minimum.payoff.totalPaid)}).
                </p>
              </div>
            )}

            {scenarioTab === "s2" && (
              <div className="cci-scen-body">
                <p className="cci-scen-explain">
                  <strong>Paying more than the minimum ({m(smart.payment)}):</strong> Every extra rupee/unit above MAD goes straight toward shrinking your principal, compounding your savings every day thereafter. {analysis.smartReason}
                </p>
                <div className="cci-scen-grid">
                  <div className="cci-scen-metric"><small>Recommended payment</small><b>{m(smart.payment)}</b></div>
                  <div className="cci-scen-metric"><small>Next-cycle savings vs MAD</small><b className="cci-pos">{m(smart.nextCycleSavingsVsMin)}</b></div>
                  <div className="cci-scen-metric"><small>Lifetime savings vs MAD</small><b className="cci-pos">{m(smart.lifetimeSavingsVsMin)}</b></div>
                  <div className="cci-scen-metric"><small>Payoff time (fixed/mo)</small><b>{formatDuration(smart.payoff.months, smart.payoff.neverClears)}</b></div>
                </div>
                {smart.monthsSavedVsMin !== null && smart.monthsSavedVsMin > 0 && (
                  <p className="cci-scen-explain">
                    You clear the balance <strong>{smart.monthsSavedVsMin} months faster</strong> than paying only the declining minimum due, reducing total repayment from ~{m(minimum.payoff.totalPaid)} to ~{m(smart.payoff.totalPaid)}.
                  </p>
                )}
              </div>
            )}

            {scenarioTab === "s3" && (
              <div className="cci-scen-body">
                <p className="cci-scen-explain">
                  <strong>Paying the full statement balance ({m(fullStatement.payment)}):</strong>{" "}
                  {form.prevStatementPaidInFull
                    ? `Paying the full billed statement (${m(bal.statementBalance)})${bal.cashWithdrawals > 0 ? ` plus cash withdrawals (${m(bal.cashWithdrawals)})` : ""} on or before ${niceDate(form.dueDate)} keeps your interest-free grace period intact on eligible retail purchases (subject to your card's terms).`
                    : `Because your previous statement was not paid in full, residual interest (~${m(fullStatement.statementInterest)}) may still appear on the next bill. Paying the full statement now is the fastest step to restore your interest-free period (many issuers require two consecutive full payments).`}
                </p>
                <div className="cci-scen-grid">
                  <div className="cci-scen-metric"><small>Amount to pay</small><b>{m(fullStatement.payment)}</b></div>
                  <div className="cci-scen-metric"><small>Est. purchase interest</small><b className="cci-pos">{m(fullStatement.statementInterest + fullStatement.newPurchaseInterest)}</b></div>
                  <div className="cci-scen-metric"><small>Saved vs MAD (next cycle)</small><b className="cci-pos">{m(fullStatement.nextCycleSavingsVsMin)}</b></div>
                  <div className="cci-scen-metric"><small>Remaining credit limit</small><b>{bal.creditLimit > 0 ? m(fullStatement.remainingCreditLimit) : "—"}</b></div>
                </div>
                {fullClear.payment > fullStatement.payment + 1 && (
                  <p className="cci-scen-explain">
                    Want a completely zero balance including unbilled purchases and fees? Pay <strong>{m(fullClear.payment)}</strong> (though unbilled retail purchases of {m(bal.newPurchases)} are not yet due until next statement if your grace period stays active).
                  </p>
                )}
              </div>
            )}

            {scenarioTab === "s4" && (
              <div className="cci-scen-body">
                <p className="cci-scen-explain">
                  <strong>Best move for your budget:</strong> Pay <strong>{m(smart.payment)}</strong> on <strong>{niceDate(analysis.recommendedPayDate)}</strong>. {analysis.recommendedPayDateReason}
                </p>
                <div className="cci-tablewrap">
                  <table className="cci-table" style={{ minWidth: 540 }}>
                    <thead>
                      <tr>
                        <th>Payment timing ({m(Math.max(intended.payment, bal.minimumDue))})</th>
                        <th>Date</th>
                        <th>Est. interest</th>
                        <th>Late fee</th>
                        <th>GST</th>
                        <th>Total charges</th>
                        <th>vs Due date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analysis.delayTable.map(row => (
                        <tr key={row.label} className={row.date === form.paymentDate ? "active" : ""} onClick={() => set("paymentDate", row.date)} title="Click to set as expected payment date">
                          <td>{row.label}</td>
                          <td>{niceDate(row.date)}</td>
                          <td>{m(row.interest)}</td>
                          <td className={row.lateFee > 0 ? "cci-neg" : ""}>{row.lateFee > 0 ? m(row.lateFee) : "—"}</td>
                          <td>{row.gst > 0 ? m(row.gst) : "—"}</td>
                          <td><b>{m(row.totalCharges)}</b></td>
                          <td className={row.extraVsDueDate > 0 ? "cci-neg" : row.extraVsDueDate < 0 ? "cci-pos" : ""}>
                            {row.extraVsDueDate > 0 ? `+${m(row.extraVsDueDate)}` : row.extraVsDueDate < 0 ? `−${m(Math.abs(row.extraVsDueDate))}` : "Baseline"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="cci-scen-explain" style={{ fontSize: 11, color: "var(--muted)" }}>
                  <Clock3 size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
                  Tip: Even a single day past the due date can trigger a late fee and cancel your grace period (some Indian issuers allow a 3-day RBI-mandated buffer, but never rely on it — pay 2 days early for NEFT/UPI settlement).
                </p>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Visual Charts */}
      {analysis.valid && (
        <section className="cci-charts" aria-label="Payment strategy charts">
          <div className="cci-panel">
            <div className="cci-panel-head">
              <div>
                <h3>Extra cost by strategy</h3>
                <p>{chartMode === "cycle" ? "Estimated next-cycle interest vs fees & GST." : "Estimated full-payoff principal vs total interest, fees & GST."}</p>
              </div>
              <div className="cci-seg" style={{ height: 32 }}>
                <button type="button" className={chartMode === "cycle" ? "on" : ""} onClick={() => setChartMode("cycle")}>Next cycle</button>
                <button type="button" className={chartMode === "lifetime" ? "on" : ""} onClick={() => setChartMode("lifetime")}>Full payoff</button>
              </div>
            </div>
            <div className="cci-legend">
              {chartMode === "cycle" ? (
                <>
                  <span><i style={{ background: "#7466eb" }} /> Interest</span>
                  <span><i style={{ background: "#f09572" }} /> Fees &amp; GST</span>
                </>
              ) : (
                <>
                  <span><i style={{ background: "#27b48f" }} /> Principal</span>
                  <span><i style={{ background: "#e0635c" }} /> Total extra cost</span>
                </>
              )}
            </div>
            <div className="cci-chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analysis.costChart} margin={{ top: 8, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                  <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} tickFormatter={v => compactAxis(Number(v), form.currency)} />
                  <Tooltip formatter={(value, name) => [m(Number(value)), String(name)]} contentStyle={tooltipStyle} />
                  {chartMode === "cycle" ? (
                    <>
                      <Bar dataKey="interest" name="Interest" stackId="a" fill="#7466eb" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="feesAndGst" name="Fees & GST" stackId="a" fill="#f09572" radius={[6, 6, 0, 0]} />
                    </>
                  ) : (
                    <>
                      <Bar dataKey="lifetimePrincipal" name="Principal" stackId="b" fill="#27b48f" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="lifetimeExtra" name="Extra cost" stackId="b" fill="#e0635c" radius={[6, 6, 0, 0]} />
                    </>
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="cci-panel">
            <div className="cci-panel-head">
              <div>
                <h3>Balance payoff trajectory</h3>
                <p>Projected remaining balance over time (assuming no new purchases after this cycle).</p>
              </div>
            </div>
            <div className="cci-legend">
              <span><i style={{ background: "#e0635c" }} /> Minimum (MAD)</span>
              <span><i style={{ background: "#5fa9ef" }} /> Your plan</span>
              <span><i style={{ background: "#7466eb" }} /> Smart</span>
              <span><i style={{ background: "#27b48f" }} /> Best (Full)</span>
            </div>
            <div className="cci-chart-box">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={analysis.payoffChart} margin={{ top: 8, right: 10, left: -10, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} tickFormatter={v => compactAxis(Number(v), form.currency)} />
                  <Tooltip formatter={(value, name) => [m(Number(value)), String(name)]} contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="minimum" name="Minimum (MAD)" stroke="#e0635c" strokeWidth={2.2} fill="#e0635c" fillOpacity={0.08} />
                  <Area type="monotone" dataKey="intended" name="Your plan" stroke="#5fa9ef" strokeWidth={2.2} fill="#5fa9ef" fillOpacity={0.08} />
                  <Area type="monotone" dataKey="smart" name="Smart" stroke="#7466eb" strokeWidth={2.5} fill="#7466eb" fillOpacity={0.12} />
                  <Area type="monotone" dataKey="full" name="Best (Full)" stroke="#27b48f" strokeWidth={2.2} fill="#27b48f" fillOpacity={0.08} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      )}

      {/* Itemized Interest, Fees & Allocation Breakdown */}
      {analysis.valid && (
        <section className="cci-panel" aria-label="Interest and savings breakdown">
          <div className="cci-panel-head">
            <div>
              <h3>Interest, fees &amp; payment allocation (your plan: {m(intended.payment)})</h3>
              <p>Exact breakdown of how your planned payment is applied and what posts on the next statement ({niceDate(bal.nextBillingDate)}).</p>
            </div>
          </div>
          <div className="cci-breakdown">
            <div className="cci-kv">
              <h4>Estimated next-cycle charges</h4>
              <div><span>Statement purchase interest</span><b>{m(intended.statementInterest, 2)}</b></div>
              <div><span>New purchase interest</span><b>{m(intended.newPurchaseInterest, 2)}</b></div>
              <div><span>Cash withdrawal interest</span><b>{m(intended.cashInterest, 2)}</b></div>
              <div><span>Late payment fee</span><b className={intended.lateFee > 0 ? "cci-neg" : ""}>{m(intended.lateFee, 2)}</b></div>
              <div><span>Cash advance fee</span><b>{m(intended.cashAdvanceFee, 2)}</b></div>
              <div><span>Over-limit fee</span><b>{m(intended.overLimitFee, 2)}</b></div>
              <div><span>Other / additional fees</span><b>{m(intended.otherFees, 2)}</b></div>
              <div><span>GST / tax ({form.gstPct || 0}%) on interest &amp; fees</span><b>{m(intended.totalGst, 2)}</b></div>
              <div className="total"><span>Total extra charges</span><b className={intended.totalCharges > 0 ? "cci-neg" : "cci-pos"}>{m(intended.totalCharges, 2)}</b></div>
            </div>
            <div className="cci-kv">
              <h4>Payment allocation &amp; savings</h4>
              <div><span>Applied to upfront fees</span><b>{m(intended.allocatedToFees, 2)}</b></div>
              <div><span>Applied to cash withdrawals</span><b>{m(intended.allocatedToCash, 2)}</b></div>
              <div><span>Applied to statement balance</span><b>{m(intended.allocatedToStatement, 2)}</b></div>
              <div><span>Applied to new purchases</span><b>{m(intended.allocatedToNewPurchases, 2)}</b></div>
              {intended.allocatedToOther > 0 && <div><span>Applied to other unbilled</span><b>{m(intended.allocatedToOther, 2)}</b></div>}
              <div><span>Remaining principal</span><b>{m(intended.remainingPrincipal, 2)}</b></div>
              <div><span>Projected next statement</span><b>{m(intended.projectedNextBalance, 2)}</b></div>
              <div><span>Saved vs MAD (next cycle)</span><b className="cci-pos">{m(intended.nextCycleSavingsVsMin, 2)}</b></div>
              <div className="total"><span>Est. total repayment (fixed/mo)</span><b>{intended.payoff.neverClears ? "Never clears" : m(intended.payoff.totalPaid, 0)}</b></div>
            </div>
          </div>
        </section>
      )}

      {/* Intelligent Insights & Warnings */}
      {analysis.insights.length > 0 && (
        <section className="cci-panel" aria-label="Intelligent insights and warnings">
          <div className="cci-panel-head">
            <div>
              <h3><Brain size={16} /> Intelligent insights &amp; warnings</h3>
              <p>Generated directly from your balances, payment timing, and card terms.</p>
            </div>
          </div>
          <div className="cci-insights">
            {analysis.insights.map(item => {
              const Icon = item.tone === "danger" ? ShieldAlert : item.tone === "warn" ? AlertTriangle : item.tone === "good" ? CheckCircle2 : Info;
              return (
                <div key={item.id} className={`cci-insight ${item.tone}`}>
                  <span className="cci-insight-icon"><Icon size={16} /></span>
                  <div>
                    <strong>{item.title}</strong>
                    <p>{item.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Assumptions & Methodology */}
      <details className="cci-details">
        <summary><span><Info size={14} style={{ verticalAlign: -2, marginRight: 6 }} />Calculation assumptions &amp; methodology</span><ChevronDown size={15} /></summary>
        <ul className="cci-assumptions">
          {analysis.assumptions.map((line, i) => <li key={i}>{line}</li>)}
        </ul>
      </details>
      <p className="cci-disclaimer">
        Estimates are for planning only and are not financial advice. Exact interest, grace-period restoration, late-fee slabs, GST, and payment allocation depend on your card issuer&apos;s Most Important Terms &amp; Conditions (MITC). This calculator never modifies your saved records or moves money.
      </p>
    </div>
  );
}

/** Wide modal wrapper, mirroring `ChitIntelligenceDialog`. */
export function CreditCardIntelligenceDialog({
  data,
  currency,
  card,
  say,
  onPayCard,
  onClose,
}: {
  data: FinanceData;
  currency: string;
  card?: RecordItem;
  say?: (message: string) => void;
  onPayCard?: (card: RecordItem, suggestedAmount: number) => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card cci-modal" role="dialog" aria-modal="true" aria-label="Intelligent Credit Card Calculator">
        <div className="modal-header">
          <div>
            <span className="eyebrow">CREDIT CARD INTELLIGENCE</span>
            <h2>{card ? `${card.name} · Smart Payment Advisor` : "Intelligent Credit Card Calculator"}</h2>
            <p className="quote-subtitle">Estimate interest, fees &amp; GST, compare strategies, and find the smartest amount and date to pay.</p>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}><X size={21} /></button>
        </div>
        <div className="modal-body">
          <CreditCardCalculatorWorkspace
            data={data}
            appCurrency={currency}
            initialCardId={card ? String(card.id) : ""}
            say={say}
            onPayCard={onPayCard ? (c, amt) => { onClose(); onPayCard(c, amt); } : undefined}
          />
        </div>
        <div className="modal-footer">
          <button className="cancel-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}

/** Inline advice strip shown on each credit card tile (mirrors `ChitAdvice`). */
export function CreditCardAdvice({
  card,
  data,
  currency,
  onOpen,
  say,
  onPayCard,
}: {
  card: RecordItem;
  data: FinanceData;
  currency: string;
  onOpen?: (card: RecordItem) => void;
  say?: (message: string) => void;
  onPayCard?: (card: RecordItem, suggestedAmount: number) => void;
}) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [open, setOpen] = useState(false);
  const verdict = useMemo(() => {
    const saved = loadSavedCardTerms(String(card.id));
    return quickCardVerdict(data, card, today, currency, saved);
  }, [data, card, today, currency]);

  return (
    <>
      <button
        type="button"
        className={`cci-advice ${verdict.tone}`}
        onClick={() => (onOpen ? onOpen(card) : setOpen(true))}
      >
        <Brain size={15} />
        <span>{verdict.text}</span>
        <span aria-hidden>→</span>
      </button>
      {!onOpen && open && (
        <CreditCardIntelligenceDialog
          data={data}
          currency={currency}
          card={card}
          say={say}
          onPayCard={onPayCard}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

/** Standalone header button (mirrors `ChitCalculatorButton`). */
export function CreditCardCalculatorButton({
  data,
  currency,
  onOpen,
  say,
}: {
  data: FinanceData;
  currency: string;
  onOpen?: () => void;
  say?: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="outline-btn" onClick={() => (onOpen ? onOpen() : setOpen(true))}>
        <Brain size={16} /> Smart calculator
      </button>
      {!onOpen && open && (
        <CreditCardIntelligenceDialog data={data} currency={currency} say={say} onClose={() => setOpen(false)} />
      )}
    </>
  );
}
