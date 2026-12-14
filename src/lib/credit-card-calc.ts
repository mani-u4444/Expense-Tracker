import type { FinanceData, RecordItem } from "./finance";
import { amount } from "./ledger";
import { cardOutstanding, isCreditPurchase } from "./liabilities";

/**
 * Intelligent Credit Card Calculator & Smart Payment Advisor engine.
 *
 * Strictly pure and client-side: no database schema, API, or environment changes.
 * Mirrors the structure of `src/lib/chit.ts`.
 *
 * Key modelling principles:
 * - Daily reducing balance interest: dailyRate = APR / 365.
 * - Interest-free (grace) period on retail purchases applies only when the previous
 *   statement was paid in full AND the current statement balance is paid in full on
 *   or before the due date. Cash withdrawals never get a grace period.
 * - When the grace period is lost (revolving), interest accrues from the transaction
 *   date (using actual transaction dates if supplied, or an explicit average-day
 *   assumption) until payment, and on the remaining balance until the next statement.
 * - GST/tax applies to interest and fees (default 18% for INR, 0% otherwise, editable).
 * - All outputs are clearly tagged as estimates where exact issuer terms are unknown.
 */

export type RateMode = "monthly" | "annual";
export type LateFeeMode = "auto_slab" | "custom";
export type PaymentAllocation = "fees_cash_purchases" | "fees_purchases_cash" | "highest_apr_first";
export type TxKind = "statement_purchase" | "new_purchase" | "cash_withdrawal";

export type CardCalcTransaction = {
  id: string;
  label: string;
  amount: number;
  date: string; // YYYY-MM-DD
  kind: TxKind;
};

export type CardCalcInputs = {
  currency: string;
  totalOutstanding: number;
  creditLimit: number;
  statementBalance: number;
  minimumDue: number;
  billingDate: string; // YYYY-MM-DD
  dueDate: string; // YYYY-MM-DD
  interestRate: number; // % per month or % per year depending on rateMode
  rateMode: RateMode;
  newPurchases: number;
  cashWithdrawals: number;
  cashWithdrawalDate: string; // YYYY-MM-DD
  cashAdvanceRate: number | null; // optional separate rate in same rateMode
  cashAdvanceFeePct: number;
  cashAdvanceMinFee: number;
  lateFeeMode: LateFeeMode;
  latePaymentFee: number; // used when lateFeeMode === "custom"
  otherFees: number;
  overLimitFeePct: number;
  gstPct: number;
  prevStatementPaidInFull: boolean;
  includePreBillingInterest: boolean;
  avgPriorPurchaseDays: number; // days before billingDate when exact tx dates unavailable
  cycleDays: number;
  madPct: number;
  madFloor: number;
  paymentAllocation: PaymentAllocation;
  intendedPayment: number;
  paymentDate: string; // YYYY-MM-DD
  availableBudget: number;
  useTransactions: boolean;
  transactions: CardCalcTransaction[];
};

export type SavedCardTerms = {
  interestRate: number;
  rateMode: RateMode;
  billingDayOffset: number; // days before due date
  gstPct: number;
  madPct: number;
  madFloor: number;
  cashAdvanceFeePct: number;
  cashAdvanceMinFee: number;
  lateFeeMode: LateFeeMode;
  latePaymentFee: number;
  overLimitFeePct: number;
  paymentAllocation: PaymentAllocation;
  prevStatementPaidInFull: boolean;
  includePreBillingInterest: boolean;
  avgPriorPurchaseDays: number;
};

export const SUPPORTED_CURRENCIES = ["INR", "USD", "EUR", "GBP", "CAD", "AUD", "JPY", "AED"] as const;

export const CARD_TERM_DEFAULTS_INR: SavedCardTerms = {
  interestRate: 3.5, // 3.5%/mo = 42% APR (typical Indian retail card)
  rateMode: "monthly",
  billingDayOffset: 20,
  gstPct: 18,
  madPct: 5,
  madFloor: 200,
  cashAdvanceFeePct: 2.5,
  cashAdvanceMinFee: 500,
  lateFeeMode: "auto_slab",
  latePaymentFee: 1000,
  overLimitFeePct: 2.5,
  paymentAllocation: "fees_cash_purchases",
  prevStatementPaidInFull: true,
  includePreBillingInterest: true,
  avgPriorPurchaseDays: 15,
};

export const CARD_TERM_DEFAULTS_OTHER: SavedCardTerms = {
  interestRate: 24,
  rateMode: "annual",
  billingDayOffset: 21,
  gstPct: 0,
  madPct: 3,
  madFloor: 25,
  cashAdvanceFeePct: 3,
  cashAdvanceMinFee: 10,
  lateFeeMode: "custom",
  latePaymentFee: 30,
  overLimitFeePct: 0,
  paymentAllocation: "highest_apr_first",
  prevStatementPaidInFull: true,
  includePreBillingInterest: false,
  avgPriorPurchaseDays: 15,
};

export const defaultTermsForCurrency = (currency: string): SavedCardTerms =>
  currency === "INR" ? { ...CARD_TERM_DEFAULTS_INR } : { ...CARD_TERM_DEFAULTS_OTHER };

const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_SIM_MONTHS = 360;

export const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const pos = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

export function isValidDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(t) && new Date(t).toISOString().slice(0, 10) === value;
}

export function addDays(date: string, days: number): string {
  const base = isValidDate(date) ? Date.parse(`${date}T00:00:00Z`) : Date.parse("2025-01-01T00:00:00Z");
  return new Date(base + Math.round(days) * DAY_MS).toISOString().slice(0, 10);
}

export function diffDays(from: string, to: string): number {
  if (!isValidDate(from) || !isValidDate(to)) return 0;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function formatCardMoney(value: number, currency: string, digits = 0): string {
  const safe = Number.isFinite(value) ? value : 0;
  const locale = currency === "INR" ? "en-IN" : "en-US";
  const maxFrac = currency === "JPY" ? 0 : digits;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: maxFrac,
    maximumFractionDigits: maxFrac,
  }).format(safe);
}

export function formatDuration(months: number | null, neverClears: boolean): string {
  if (neverClears || months === null) return "Never (grows)";
  if (months <= 0) return "Cleared now";
  if (months === 1) return "1 month";
  if (months >= MAX_SIM_MONTHS) return "30+ years";
  const yrs = Math.floor(months / 12);
  const rem = months % 12;
  if (yrs === 0) return `${rem} months`;
  if (rem === 0) return `${yrs} yr${yrs === 1 ? "" : "s"}`;
  return `${yrs} yr${yrs === 1 ? "" : "s"} ${rem} mo`;
}

/** Typical Indian issuer late-payment fee slab estimate (illustrative; varies by bank). */
export function estimateIndianLateFee(statementBalance: number): number {
  if (statementBalance <= 100) return 0;
  if (statementBalance <= 500) return 100;
  if (statementBalance <= 1_000) return 250;
  if (statementBalance <= 5_000) return 500;
  if (statementBalance <= 10_000) return 600;
  if (statementBalance <= 25_000) return 800;
  if (statementBalance <= 50_000) return 1_100;
  return 1_300;
}

export function estimateMinimumDue(statementBalance: number, madPct: number, madFloor: number, otherFees = 0, gstPct = 0): number {
  const stmt = pos(statementBalance);
  if (stmt <= 0) return 0;
  const pctPart = stmt * (clamp(madPct, 0.5, 100) / 100);
  const feePart = pos(otherFees) * (1 + pos(gstPct) / 100);
  const raw = Math.max(pctPart + feePart, Math.min(stmt, pos(madFloor)));
  return round2(Math.min(stmt, raw));
}

export type NormalizedBalances = {
  statementBalance: number;
  newPurchases: number;
  cashWithdrawals: number;
  unbilledOther: number;
  effectiveTotalOutstanding: number;
  enteredTotalOutstanding: number;
  reconciled: boolean;
  reconcileNote: string | null;
  creditLimit: number;
  availableCreditNow: number;
  currentUtilizationPct: number;
  minimumDue: number;
  purchaseApr: number; // e.g. 42 for 42%
  purchaseMonthlyPct: number; // e.g. 3.5 for 3.5%
  cashApr: number;
  cycleDays: number;
  graceDays: number;
  nextBillingDate: string;
  usingExactTransactions: boolean;
  txStatement: CardCalcTransaction[];
  txNew: CardCalcTransaction[];
  txCash: CardCalcTransaction[];
};

export type PayoffPoint = {
  month: number;
  balance: number;
  payment: number;
  interest: number;
  gst: number;
  fees: number;
  cumulativeInterest: number;
  cumulativePaid: number;
};

export type PayoffSimulation = {
  mode: "fixed" | "minimum_declining" | "one_time_full";
  monthlyPayment: number;
  months: number | null; // null if never clears
  neverClears: boolean;
  capped: boolean;
  totalPaid: number;
  totalInterest: number;
  totalGst: number;
  totalFees: number;
  totalExtraCost: number; // interest + gst + fees
  minPaymentToReduce: number; // minimum monthly payment to actually shrink balance
  schedule: PayoffPoint[];
};

export type PaymentEvaluation = {
  label: string;
  payment: number;
  paymentDate: string;
  isLate: boolean;
  daysLate: number;
  daysEarly: number;
  meetsMinimum: boolean;
  paysFullStatement: boolean;
  paysFullStatementOnTime: boolean;
  graceActive: boolean;
  overpayment: number;
  // Allocation breakdown
  allocatedToFees: number;
  allocatedToCash: number;
  allocatedToStatement: number;
  allocatedToNewPurchases: number;
  allocatedToOther: number;
  // Remaining principal immediately after payment (before next-cycle charges)
  remainingStatement: number;
  remainingNewPurchases: number;
  remainingCash: number;
  remainingOther: number;
  remainingPrincipal: number;
  // Interest-bearing balance
  interestBearingBalance: number;
  // Next-cycle estimated charges
  statementInterest: number;
  newPurchaseInterest: number;
  cashInterest: number;
  totalInterest: number;
  lateFee: number;
  cashAdvanceFee: number;
  overLimitFee: number;
  otherFees: number;
  totalFees: number;
  gstOnInterest: number;
  gstOnFees: number;
  totalGst: number;
  totalCharges: number; // interest + fees + gst
  // Projected next statement & limit
  projectedNextBalance: number;
  remainingCreditLimit: number;
  postPaymentUtilizationPct: number;
  // Payoff projection
  payoff: PayoffSimulation;
  // Comparison vs minimum payment scenario (filled in by analyzeCard)
  nextCycleSavingsVsMin: number;
  lifetimeSavingsVsMin: number;
  monthsSavedVsMin: number | null;
};

export type InsightTone = "danger" | "warn" | "good" | "info";
export type CardInsight = {
  id: string;
  tone: InsightTone;
  title: string;
  detail: string;
};

export type RecommendationTier = {
  id: "minimum" | "smart" | "best";
  title: string;
  badge: string;
  tone: "danger" | "smart" | "best";
  amount: number;
  recommendedDate: string;
  dateReason: string;
  headline: string;
  bullets: string[];
  evaluation: PaymentEvaluation;
};

export type DelayComparison = {
  label: string;
  date: string;
  daysFromDue: number;
  totalCharges: number;
  extraVsDueDate: number;
  lateFee: number;
  interest: number;
  gst: number;
};

export type ValidationIssue = {
  field: string;
  severity: "error" | "warn";
  message: string;
};

export type CardAnalysis = {
  valid: boolean;
  issues: ValidationIssue[];
  balances: NormalizedBalances;
  minimum: PaymentEvaluation;
  minimumFixed: PaymentEvaluation;
  intended: PaymentEvaluation;
  smart: PaymentEvaluation;
  fullStatement: PaymentEvaluation;
  fullClear: PaymentEvaluation;
  recommendations: [RecommendationTier, RecommendationTier, RecommendationTier];
  whatIf: PaymentEvaluation[];
  delayTable: DelayComparison[];
  insights: CardInsight[];
  verdict: {
    tone: "good" | "smart" | "warn" | "danger";
    eyebrow: string;
    title: string;
    lines: string[];
  };
  assumptions: string[];
  payoffChart: { month: number; label: string; minimum: number; intended: number; smart: number; full: number }[];
  costChart: { name: string; key: string; payment: number; interest: number; feesAndGst: number; lifetimeExtra: number; lifetimePrincipal: number; totalCharges: number }[];
  amountFor30PctUtil: number;
  extraStepAmount: number;
  extraStepEval: PaymentEvaluation | null;
  smartReason: string;
  recommendedPayDate: string;
  recommendedPayDateReason: string;
};

export function normalizeBalances(inp: CardCalcInputs): NormalizedBalances {
  const txList = inp.useTransactions ? inp.transactions.filter(t => pos(t.amount) > 0 && isValidDate(t.date)) : [];
  const txStatement = txList.filter(t => t.kind === "statement_purchase");
  const txNew = txList.filter(t => t.kind === "new_purchase");
  const txCash = txList.filter(t => t.kind === "cash_withdrawal");
  const usingExactTransactions = inp.useTransactions && txList.length > 0;

  const statementBalance = round2(txStatement.length ? txStatement.reduce((s, t) => s + pos(t.amount), 0) : pos(inp.statementBalance));
  const newPurchases = round2(txNew.length ? txNew.reduce((s, t) => s + pos(t.amount), 0) : pos(inp.newPurchases));
  const cashWithdrawals = round2(txCash.length ? txCash.reduce((s, t) => s + pos(t.amount), 0) : pos(inp.cashWithdrawals));

  const partsSum = round2(statementBalance + newPurchases + cashWithdrawals);
  const enteredTotal = round2(pos(inp.totalOutstanding));
  let unbilledOther = 0;
  let effectiveTotal = enteredTotal;
  let reconciled = false;
  let reconcileNote: string | null = null;

  if (enteredTotal + 0.5 < partsSum) {
    effectiveTotal = partsSum;
    reconciled = true;
    reconcileNote = `Entered total outstanding is lower than statement + new purchases + cash withdrawals. Calculations use ${formatCardMoney(partsSum, inp.currency)} so no balance is omitted.`;
  } else if (enteredTotal > partsSum + 0.5) {
    unbilledOther = round2(enteredTotal - partsSum);
    reconciled = true;
    reconcileNote = `${formatCardMoney(unbilledOther, inp.currency)} of total outstanding exceeds statement + new purchases + cash withdrawals and is treated as additional unbilled balance (e.g., pending EMIs or prior charges).`;
  }

  const creditLimit = round2(pos(inp.creditLimit));
  const availableCreditNow = creditLimit > 0 ? round2(Math.max(0, creditLimit - effectiveTotal)) : 0;
  const currentUtilizationPct = creditLimit > 0 ? round2((effectiveTotal / creditLimit) * 100) : 0;

  const rawRate = pos(inp.interestRate);
  const purchaseApr = inp.rateMode === "monthly" ? round2(rawRate * 12) : round2(rawRate);
  const purchaseMonthlyPct = inp.rateMode === "monthly" ? round2(rawRate) : round2(rawRate / 12);
  const rawCash = inp.cashAdvanceRate !== null && Number.isFinite(inp.cashAdvanceRate) && inp.cashAdvanceRate > 0 ? inp.cashAdvanceRate : rawRate;
  const cashApr = inp.rateMode === "monthly" ? round2(rawCash * 12) : round2(rawCash);

  const cycleDays = clamp(Math.round(inp.cycleDays || 30), 25, 35);
  const billingDate = isValidDate(inp.billingDate) ? inp.billingDate : "2025-01-01";
  const dueDate = isValidDate(inp.dueDate) ? inp.dueDate : addDays(billingDate, 20);
  const graceDays = Math.max(0, diffDays(billingDate, dueDate));
  const nextBillingDate = addDays(billingDate, cycleDays);

  const minDue = round2(Math.min(statementBalance, pos(inp.minimumDue)));

  return {
    statementBalance,
    newPurchases,
    cashWithdrawals,
    unbilledOther,
    effectiveTotalOutstanding: effectiveTotal,
    enteredTotalOutstanding: enteredTotal,
    reconciled,
    reconcileNote,
    creditLimit,
    availableCreditNow,
    currentUtilizationPct,
    minimumDue: minDue,
    purchaseApr,
    purchaseMonthlyPct,
    cashApr,
    cycleDays,
    graceDays,
    nextBillingDate,
    usingExactTransactions,
    txStatement,
    txNew,
    txCash,
  };
}

function allocatePayment(
  payment: number,
  buckets: { fees: number; cash: number; statement: number; newPurchases: number; other: number },
  order: PaymentAllocation,
  cashApr: number,
  purchaseApr: number,
) {
  let rem = pos(payment);
  const take = (amt: number) => {
    const used = Math.min(rem, pos(amt));
    rem -= used;
    return round2(used);
  };
  const out = { fees: 0, cash: 0, statement: 0, newPurchases: 0, other: 0, overpayment: 0 };
  const seq: (keyof typeof buckets)[] =
    order === "fees_purchases_cash"
      ? ["fees", "statement", "newPurchases", "cash", "other"]
      : order === "highest_apr_first"
        ? cashApr >= purchaseApr
          ? ["fees", "cash", "statement", "newPurchases", "other"]
          : ["fees", "statement", "newPurchases", "cash", "other"]
        : ["fees", "cash", "statement", "newPurchases", "other"];
  for (const key of seq) out[key] = take(buckets[key]);
  out.overpayment = round2(rem);
  return out;
}

function simulatePayoff(opts: {
  startBalance: number; // projected balance entering month 2 (after first cycle payment & charges)
  firstPayment: number;
  firstInterest: number;
  firstGst: number;
  firstFees: number;
  mode: "fixed" | "minimum_declining" | "one_time_full";
  monthlyPayment: number;
  purchaseApr: number;
  gstPct: number;
  madPct: number;
  madFloor: number;
  initialTotal: number;
}): PayoffSimulation {
  const monthlyRate = pos(opts.purchaseApr) / 100 / 12;
  const gstRate = pos(opts.gstPct) / 100;
  const effectiveMonthlyRate = monthlyRate * (1 + gstRate);

  const schedule: PayoffPoint[] = [
    {
      month: 0,
      balance: round2(opts.initialTotal),
      payment: 0,
      interest: 0,
      gst: 0,
      fees: 0,
      cumulativeInterest: 0,
      cumulativePaid: 0,
    },
  ];

  let bal = round2(Math.max(0, opts.startBalance));
  let totalPaid = round2(opts.firstPayment);
  let totalInterest = round2(opts.firstInterest);
  let totalGst = round2(opts.firstGst);
  const totalFees = round2(opts.firstFees);

  schedule.push({
    month: 1,
    balance: bal,
    payment: round2(opts.firstPayment),
    interest: round2(opts.firstInterest),
    gst: round2(opts.firstGst),
    fees: round2(opts.firstFees),
    cumulativeInterest: round2(totalInterest + totalGst + totalFees),
    cumulativePaid: totalPaid,
  });

  const minPaymentToReduce = round2(bal * effectiveMonthlyRate + 1);

  if (bal <= 0.5 || opts.mode === "one_time_full") {
    const hasResidual = bal > 0.5;
    if (hasResidual) {
      schedule.push({
        month: 2,
        balance: 0,
        payment: bal,
        interest: 0,
        gst: 0,
        fees: 0,
        cumulativeInterest: round2(totalInterest + totalGst + totalFees),
        cumulativePaid: round2(totalPaid + bal),
      });
    }
    return {
      mode: opts.mode,
      monthlyPayment: round2(opts.monthlyPayment),
      months: hasResidual ? 2 : (opts.firstPayment > 0 ? 1 : 0),
      neverClears: false,
      capped: false,
      totalPaid: round2(totalPaid + (hasResidual ? bal : 0)),
      totalInterest,
      totalGst,
      totalFees,
      totalExtraCost: round2(totalInterest + totalGst + totalFees),
      minPaymentToReduce: 0,
      schedule,
    };
  }

  if (opts.mode === "fixed" && opts.monthlyPayment <= bal * effectiveMonthlyRate + 0.01) {
    // Project 24 months so the chart can visually show the growing/flat debt trap
    let previewBal = bal;
    let previewPaid = totalPaid;
    let previewInt = totalInterest;
    let previewGst = totalGst;
    for (let m = 2; m <= 24; m++) {
      const interest = round2(previewBal * monthlyRate);
      const gst = round2(interest * gstRate);
      const pay = round2(Math.min(pos(opts.monthlyPayment), previewBal + interest + gst));
      previewBal = round2(Math.max(0, previewBal + interest + gst - pay));
      previewPaid = round2(previewPaid + pay);
      previewInt = round2(previewInt + interest);
      previewGst = round2(previewGst + gst);
      schedule.push({
        month: m,
        balance: previewBal,
        payment: pay,
        interest,
        gst,
        fees: 0,
        cumulativeInterest: round2(previewInt + previewGst + totalFees),
        cumulativePaid: previewPaid,
      });
    }
    return {
      mode: "fixed",
      monthlyPayment: round2(opts.monthlyPayment),
      months: null,
      neverClears: true,
      capped: true,
      totalPaid: previewPaid,
      totalInterest: previewInt,
      totalGst: previewGst,
      totalFees,
      totalExtraCost: round2(previewInt + previewGst + totalFees),
      minPaymentToReduce,
      schedule,
    };
  }

  let m = 1;
  while (bal > 0.5 && m < MAX_SIM_MONTHS) {
    m++;
    const interest = round2(bal * monthlyRate);
    const gst = round2(interest * gstRate);
    const dueWithCharges = bal + interest + gst;
    let pay: number;
    if (opts.mode === "minimum_declining") {
      const pctMad = dueWithCharges * (clamp(opts.madPct, 1, 100) / 100);
      pay = Math.min(dueWithCharges, Math.max(pctMad, pos(opts.madFloor)));
    } else {
      pay = Math.min(dueWithCharges, pos(opts.monthlyPayment));
    }
    pay = round2(pay);
    const nextBal = round2(Math.max(0, dueWithCharges - pay));
    totalPaid = round2(totalPaid + pay);
    totalInterest = round2(totalInterest + interest);
    totalGst = round2(totalGst + gst);
    bal = nextBal;
    if (m <= 60 || m % 3 === 0 || bal <= 0.5) {
      schedule.push({
        month: m,
        balance: bal,
        payment: pay,
        interest,
        gst,
        fees: 0,
        cumulativeInterest: round2(totalInterest + totalGst + totalFees),
        cumulativePaid: totalPaid,
      });
    }
    if (opts.mode === "minimum_declining" && m >= 24 && bal > opts.startBalance * 1.5) {
      // Negative amortization under ultra-low MAD %
      return {
        mode: opts.mode,
        monthlyPayment: round2(opts.monthlyPayment),
        months: null,
        neverClears: true,
        capped: true,
        totalPaid,
        totalInterest,
        totalGst,
        totalFees,
        totalExtraCost: round2(totalInterest + totalGst + totalFees),
        minPaymentToReduce,
        schedule,
      };
    }
  }

  const capped = bal > 0.5;
  return {
    mode: opts.mode,
    monthlyPayment: round2(opts.monthlyPayment),
    months: capped ? MAX_SIM_MONTHS : m,
    neverClears: false,
    capped,
    totalPaid,
    totalInterest,
    totalGst,
    totalFees,
    totalExtraCost: round2(totalInterest + totalGst + totalFees),
    minPaymentToReduce,
    schedule,
  };
}

/**
 * Evaluate a single payment amount + payment date against the normalized card inputs.
 */
export function evaluatePayment(
  inp: CardCalcInputs,
  bal: NormalizedBalances,
  rawPayment: number,
  paymentDate: string,
  label: string,
  payoffMode: "fixed" | "minimum_declining" | "one_time_full" = "fixed",
  ongoingMonthlyPayment?: number,
): PaymentEvaluation {
  const payment = round2(pos(rawPayment));
  const billingDate = isValidDate(inp.billingDate) ? inp.billingDate : "2025-01-01";
  const dueDate = isValidDate(inp.dueDate) ? inp.dueDate : addDays(billingDate, 20);
  const payDate = isValidDate(paymentDate) ? paymentDate : dueDate;
  const horizonEnd = payDate > bal.nextBillingDate ? payDate : bal.nextBillingDate;

  const isLate = bal.statementBalance > 0 && payDate > dueDate;
  const daysLate = isLate ? diffDays(dueDate, payDate) : 0;
  const daysEarly = payDate < dueDate ? diffDays(payDate, dueDate) : 0;

  const meetsMinimum = bal.statementBalance <= 0 || (payment >= bal.minimumDue - 0.01 && !isLate);
  const paysFullStatement = payment >= bal.statementBalance - 0.01;
  const paysFullStatementOnTime = paysFullStatement && !isLate;
  const graceActive = inp.prevStatementPaidInFull && paysFullStatementOnTime;

  // Upfront fees this cycle (before payment allocation)
  const cashAdvanceFee = bal.cashWithdrawals > 0
    ? round2(Math.max((bal.cashWithdrawals * pos(inp.cashAdvanceFeePct)) / 100, pos(inp.cashAdvanceMinFee)))
    : 0;
  const otherFees = round2(pos(inp.otherFees));
  const overLimitAmount = bal.creditLimit > 0 ? Math.max(0, bal.effectiveTotalOutstanding - bal.creditLimit) : 0;
  const overLimitFee = overLimitAmount > 0 ? round2((overLimitAmount * pos(inp.overLimitFeePct)) / 100) : 0;

  const lateFee = !meetsMinimum && bal.statementBalance > 0
    ? round2(inp.lateFeeMode === "auto_slab" && inp.currency === "INR" ? estimateIndianLateFee(bal.statementBalance) : pos(inp.latePaymentFee))
    : 0;

  const upfrontFees = round2(otherFees + cashAdvanceFee);
  const alloc = allocatePayment(
    payment,
    {
      fees: upfrontFees,
      cash: bal.cashWithdrawals,
      statement: bal.statementBalance,
      newPurchases: bal.newPurchases,
      other: bal.unbilledOther,
    },
    inp.paymentAllocation,
    bal.cashApr,
    bal.purchaseApr,
  );

  const remainingStatement = round2(Math.max(0, bal.statementBalance - alloc.statement));
  const remainingNewPurchases = round2(Math.max(0, bal.newPurchases - alloc.newPurchases));
  const remainingCash = round2(Math.max(0, bal.cashWithdrawals - alloc.cash));
  const remainingOther = round2(Math.max(0, bal.unbilledOther - alloc.other));
  const remainingUpfrontFees = round2(Math.max(0, upfrontFees - alloc.fees));
  const remainingPrincipal = round2(remainingStatement + remainingNewPurchases + remainingCash + remainingOther);

  const dailyPurchase = bal.purchaseApr / 100 / 365;
  const dailyCash = bal.cashApr / 100 / 365;
  const effectivePayDate = payDate < billingDate ? billingDate : payDate;
  const daysBillingToPay = Math.max(0, diffDays(billingDate, effectivePayDate));
  const daysPayToHorizon = Math.max(0, diffDays(effectivePayDate, horizonEnd));

  // 1. Statement purchase interest
  let statementInterest = 0;
  if (!graceActive && bal.statementBalance > 0 && dailyPurchase > 0) {
    if (bal.txStatement.length > 0 && inp.prevStatementPaidInFull && inp.includePreBillingInterest) {
      // Exact transaction-date accrual up to payment date
      let prePay = 0;
      for (const tx of bal.txStatement) {
        const d = Math.max(0, diffDays(tx.date, effectivePayDate));
        prePay += pos(tx.amount) * dailyPurchase * d;
      }
      statementInterest = prePay + remainingStatement * dailyPurchase * daysPayToHorizon;
    } else {
      // Only include pre-billing days if the user is *losing* an active grace period this cycle
      // (if already revolving, prior-cycle interest was already billed on this statement).
      const preBillingDays = inp.prevStatementPaidInFull && inp.includePreBillingInterest
        ? clamp(Math.round(inp.avgPriorPurchaseDays || 0), 0, 31)
        : 0;
      const beforePay = bal.statementBalance * dailyPurchase * (preBillingDays + daysBillingToPay);
      const afterPay = remainingStatement * dailyPurchase * daysPayToHorizon;
      statementInterest = beforePay + afterPay;
    }
  }
  statementInterest = round2(statementInterest);

  // 2. New purchases interest (accrues when grace period is NOT active)
  let newPurchaseInterest = 0;
  if (!graceActive && bal.newPurchases > 0 && dailyPurchase > 0) {
    if (bal.txNew.length > 0) {
      let total = 0;
      let paidLeft = alloc.newPurchases;
      const sorted = [...bal.txNew].sort((a, b) => a.date.localeCompare(b.date));
      for (const tx of sorted) {
        const amt = pos(tx.amount);
        const start = tx.date > horizonEnd ? horizonEnd : tx.date;
        if (paidLeft > 0 && effectivePayDate >= start) {
          const settled = Math.min(amt, paidLeft);
          paidLeft -= settled;
          total += amt * dailyPurchase * Math.max(0, diffDays(start, effectivePayDate));
          total += (amt - settled) * dailyPurchase * daysPayToHorizon;
        } else {
          total += amt * dailyPurchase * Math.max(0, diffDays(start, horizonEnd));
        }
      }
      newPurchaseInterest = total;
    } else {
      // Mid-cycle average assumption for unbilled purchases
      const avgNewDate = addDays(billingDate, Math.round(bal.cycleDays / 2));
      if (effectivePayDate >= avgNewDate) {
        newPurchaseInterest =
          bal.newPurchases * dailyPurchase * Math.max(0, diffDays(avgNewDate, effectivePayDate)) +
          remainingNewPurchases * dailyPurchase * daysPayToHorizon;
      } else {
        newPurchaseInterest = remainingNewPurchases * dailyPurchase * Math.max(0, diffDays(avgNewDate, horizonEnd));
      }
    }
  }
  newPurchaseInterest = round2(newPurchaseInterest);

  // 3. Cash withdrawal interest (always accrues immediately — no grace period)
  let cashInterest = 0;
  if (bal.cashWithdrawals > 0 && dailyCash > 0) {
    if (bal.txCash.length > 0) {
      let total = 0;
      let paidLeft = alloc.cash;
      const sorted = [...bal.txCash].sort((a, b) => a.date.localeCompare(b.date));
      for (const tx of sorted) {
        const amt = pos(tx.amount);
        const start = tx.date > horizonEnd ? horizonEnd : tx.date;
        if (paidLeft > 0 && effectivePayDate >= start) {
          const settled = Math.min(amt, paidLeft);
          paidLeft -= settled;
          total += amt * dailyCash * Math.max(0, diffDays(start, effectivePayDate));
          total += (amt - settled) * dailyCash * daysPayToHorizon;
        } else {
          total += amt * dailyCash * Math.max(0, diffDays(start, horizonEnd));
        }
      }
      cashInterest = total;
    } else {
      const cashStart = isValidDate(inp.cashWithdrawalDate) ? inp.cashWithdrawalDate : billingDate;
      const clampedStart = cashStart > horizonEnd ? horizonEnd : cashStart;
      if (effectivePayDate >= clampedStart) {
        cashInterest =
          bal.cashWithdrawals * dailyCash * Math.max(0, diffDays(clampedStart, effectivePayDate)) +
          remainingCash * dailyCash * daysPayToHorizon;
      } else {
        cashInterest = remainingCash * dailyCash * Math.max(0, diffDays(clampedStart, horizonEnd));
      }
    }
  }
  cashInterest = round2(cashInterest);

  const totalInterest = round2(statementInterest + newPurchaseInterest + cashInterest);
  const totalFees = round2(lateFee + cashAdvanceFee + overLimitFee + otherFees);
  const gstRate = pos(inp.gstPct) / 100;
  const gstOnInterest = round2(totalInterest * gstRate);
  const gstOnFees = round2(totalFees * gstRate);
  const totalGst = round2(gstOnInterest + gstOnFees);
  const totalCharges = round2(totalInterest + totalFees + totalGst);

  const projectedNextBalance = round2(
    Math.max(0, remainingPrincipal + remainingUpfrontFees + lateFee + overLimitFee + totalInterest + totalGst - alloc.overpayment),
  );

  const interestBearingBalance = graceActive
    ? round2(remainingCash)
    : round2(remainingStatement + remainingNewPurchases + remainingCash);

  const remainingCreditLimit = bal.creditLimit > 0 ? round2(Math.max(0, bal.creditLimit - remainingPrincipal)) : 0;
  const postPaymentUtilizationPct = bal.creditLimit > 0 ? round2((remainingPrincipal / bal.creditLimit) * 100) : 0;

  const monthlyForSim = ongoingMonthlyPayment !== undefined ? ongoingMonthlyPayment : payment;
  const payoff = simulatePayoff({
    startBalance: projectedNextBalance,
    firstPayment: Math.min(payment, round2(bal.effectiveTotalOutstanding + upfrontFees + lateFee + overLimitFee + totalInterest + totalGst)),
    firstInterest: totalInterest,
    firstGst: totalGst,
    firstFees: totalFees,
    mode: payoffMode,
    monthlyPayment: monthlyForSim,
    purchaseApr: bal.purchaseApr,
    gstPct: inp.gstPct,
    madPct: inp.madPct,
    madFloor: inp.madFloor,
    initialTotal: bal.effectiveTotalOutstanding,
  });

  return {
    label,
    payment,
    paymentDate: payDate,
    isLate,
    daysLate,
    daysEarly,
    meetsMinimum,
    paysFullStatement,
    paysFullStatementOnTime,
    graceActive,
    overpayment: alloc.overpayment,
    allocatedToFees: alloc.fees,
    allocatedToCash: alloc.cash,
    allocatedToStatement: alloc.statement,
    allocatedToNewPurchases: alloc.newPurchases,
    allocatedToOther: alloc.other,
    remainingStatement,
    remainingNewPurchases,
    remainingCash,
    remainingOther,
    remainingPrincipal,
    interestBearingBalance,
    statementInterest,
    newPurchaseInterest,
    cashInterest,
    totalInterest,
    lateFee,
    cashAdvanceFee,
    overLimitFee,
    otherFees,
    totalFees,
    gstOnInterest,
    gstOnFees,
    totalGst,
    totalCharges,
    projectedNextBalance,
    remainingCreditLimit,
    postPaymentUtilizationPct,
    payoff,
    nextCycleSavingsVsMin: 0,
    lifetimeSavingsVsMin: 0,
    monthsSavedVsMin: null,
  };
}

function niceRound(value: number, currency: string): number {
  if (value <= 0) return 0;
  const unit = currency === "INR"
    ? value >= 50_000 ? 1_000 : value >= 5_000 ? 500 : 100
    : value >= 5_000 ? 100 : value >= 500 ? 25 : 10;
  return Math.round(value / unit) * unit;
}

function attachSavings(target: PaymentEvaluation, baseline: PaymentEvaluation): PaymentEvaluation {
  const nextCycleSavingsVsMin = round2(Math.max(0, baseline.totalCharges - target.totalCharges));
  const lifetimeSavingsVsMin =
    !baseline.payoff.neverClears && !target.payoff.neverClears
      ? round2(Math.max(0, baseline.payoff.totalExtraCost - target.payoff.totalExtraCost))
      : baseline.payoff.neverClears && !target.payoff.neverClears
        ? round2(Math.max(0, baseline.payoff.totalExtraCost - target.payoff.totalExtraCost))
        : 0;
  const monthsSavedVsMin =
    baseline.payoff.months !== null && target.payoff.months !== null
      ? Math.max(0, baseline.payoff.months - target.payoff.months)
      : null;
  return { ...target, nextCycleSavingsVsMin, lifetimeSavingsVsMin, monthsSavedVsMin };
}

function validateInputs(inp: CardCalcInputs, bal: NormalizedBalances): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (bal.effectiveTotalOutstanding <= 0 && bal.statementBalance <= 0) {
    issues.push({ field: "statementBalance", severity: "error", message: "Enter a statement balance or total outstanding amount greater than zero to run the analysis." });
  }
  if (!isValidDate(inp.billingDate)) {
    issues.push({ field: "billingDate", severity: "error", message: "Enter a valid billing date." });
  }
  if (!isValidDate(inp.dueDate)) {
    issues.push({ field: "dueDate", severity: "error", message: "Enter a valid payment due date." });
  }
  if (isValidDate(inp.billingDate) && isValidDate(inp.dueDate) && inp.dueDate < inp.billingDate) {
    issues.push({ field: "dueDate", severity: "warn", message: "Payment due date is before the billing date. Check both dates for accurate grace-period math." });
  }
  if (pos(inp.minimumDue) > bal.statementBalance + 0.01 && bal.statementBalance > 0) {
    issues.push({ field: "minimumDue", severity: "warn", message: "Minimum amount due exceeds the statement balance; capped at the statement balance for calculations." });
  }
  if (bal.creditLimit > 0 && bal.effectiveTotalOutstanding > bal.creditLimit) {
    issues.push({ field: "creditLimit", severity: "warn", message: "Outstanding balance exceeds your credit limit — an over-limit fee estimate has been included." });
  }
  if (bal.purchaseApr > 120) {
    issues.push({ field: "interestRate", severity: "warn", message: `Effective APR is ${bal.purchaseApr}%/yr. Double-check whether you selected Monthly vs Annual rate.` });
  }
  if (bal.reconcileNote) {
    issues.push({ field: "totalOutstanding", severity: "warn", message: bal.reconcileNote });
  }
  return issues;
}

function computeSmartAmount(inp: CardCalcInputs, bal: NormalizedBalances): { amount: number; reason: string } {
  const bestTarget = round2(bal.statementBalance + bal.cashWithdrawals);
  const fullTotal = round2(bal.effectiveTotalOutstanding);
  const budget = pos(inp.availableBudget);
  const minDue = bal.minimumDue;
  const effMonthly = (bal.purchaseApr / 100 / 12) * (1 + pos(inp.gstPct) / 100);
  const interestFloor = round2(fullTotal * effMonthly * 1.35); // well above monthly interest + GST
  const to30Util = bal.creditLimit > 0 ? round2(Math.max(0, fullTotal - bal.creditLimit * 0.3)) : 0;

  // Target to clear in ~4 months (or 3 months for smaller balances)
  const targetMonths = 4;
  const r = effMonthly;
  const pmt4 = r > 0 ? (fullTotal * r) / (1 - Math.pow(1 + r, -targetMonths)) : fullTotal / targetMonths;
  const pmt6 = r > 0 ? (fullTotal * r) / (1 - Math.pow(1 + r, -6)) : fullTotal / 6;

  if (budget > 0) {
    if (budget >= bestTarget && bestTarget > 0) {
      return {
        amount: bestTarget,
        reason: bal.cashWithdrawals > 0
          ? "Your available budget covers the full statement balance plus cash withdrawals — stopping both purchase and cash interest."
          : "Your available budget covers the full statement balance, preserving your interest-free grace period (if active).",
      };
    }
    if (budget > minDue) {
      const amt = round2(Math.min(budget, fullTotal));
      if (to30Util > 0 && amt >= to30Util) {
        return {
          amount: amt,
          reason: `Uses your ${formatCardMoney(budget, inp.currency)} budget to cut daily interest and pull utilization under 30%.`,
        };
      }
      return {
        amount: amt,
        reason: `Maximizes principal reduction within your ${formatCardMoney(budget, inp.currency)} budget — every extra unit paid saves ~${bal.purchaseApr}% APR${inp.gstPct > 0 ? ` + ${inp.gstPct}% GST` : ""}.`,
      };
    }
    // Budget is at or below MAD — recommend at least MAD and explain the shortfall
    const fallback = round2(Math.min(bestTarget || fullTotal, Math.max(minDue, niceRound(Math.max(pmt6, interestFloor), inp.currency))));
    return {
      amount: fallback,
      reason: `Your budget is at or below the minimum due. Aim for at least ${formatCardMoney(fallback, inp.currency)} to avoid a debt spiral (clears faster than minimum-only).`,
    };
  }

  // No budget entered: pick an intelligent balanced target strictly between MAD and full statement
  if (bestTarget <= 0) return { amount: 0, reason: "No balance due." };
  const candidate = niceRound(Math.max(pmt4, interestFloor, to30Util > 0 && to30Util < bestTarget * 0.7 ? to30Util : 0, minDue * 2), inp.currency);
  const clamped = round2(clamp(candidate, Math.min(bestTarget, minDue + 1), bestTarget));
  if (clamped >= bestTarget * 0.92) {
    const mid = round2(Math.max(minDue, niceRound(bestTarget * 0.4, inp.currency)));
    if (mid > minDue && mid < bestTarget) {
      return {
        amount: mid,
        reason: "A balanced step-up (~40% of the balance) when full payment isn't possible this month — sharply reduces interest and payoff time.",
      };
    }
    return {
      amount: bestTarget,
      reason: "The balance is small enough relative to interest that paying the full statement is the smartest move.",
    };
  }
  const bringsUnder30 = to30Util > 0 && clamped >= to30Util;
  return {
    amount: clamped,
    reason: bringsUnder30
      ? "Sized to clear your debt in roughly 4 months and bring credit utilization below 30%."
      : "Sized to stay well ahead of monthly interest + tax and clear your balance in roughly 4 months if repeated.",
  };
}

function buildWhatIfAmounts(inp: CardCalcInputs, bal: NormalizedBalances, smartAmt: number): number[] {
  const total = bal.effectiveTotalOutstanding;
  if (total <= 0) return [];
  const raw = new Set<number>();
  if (bal.minimumDue > 0) raw.add(round2(bal.minimumDue));

  // Classic ladder: 20%, 40%, 60%, 80%, 100% (for 50,000 -> 10k, 20k, 30k, 40k, 50k)
  for (const frac of [0.2, 0.4, 0.6]) {
    const v = niceRound(total * frac, inp.currency);
    if (v > bal.minimumDue && v < total) raw.add(v);
  }
  if (bal.statementBalance > 0 && bal.statementBalance <= total) raw.add(round2(bal.statementBalance));
  raw.add(round2(total));
  if (smartAmt > 0 && smartAmt <= total) raw.add(round2(smartAmt));
  if (pos(inp.intendedPayment) > 0 && pos(inp.intendedPayment) <= total) raw.add(round2(pos(inp.intendedPayment)));

  // Deduplicate amounts that are within 1% of each other, preserving key landmarks
  const sorted = Array.from(raw).filter(v => v > 0).sort((a, b) => a - b);
  const landmarks = new Set([round2(bal.minimumDue), round2(bal.statementBalance), round2(total), round2(pos(inp.intendedPayment))]);
  const deduped: number[] = [];
  for (const v of sorted) {
    const prev = deduped[deduped.length - 1];
    if (prev !== undefined && Math.abs(v - prev) / Math.max(1, total) < 0.015) {
      if (landmarks.has(v) && !landmarks.has(prev)) deduped[deduped.length - 1] = v;
      continue;
    }
    deduped.push(v);
  }
  return deduped;
}

export function analyzeCard(inp: CardCalcInputs, today: string): CardAnalysis {
  const bal = normalizeBalances(inp);
  const issues = validateInputs(inp, bal);
  const hasError = issues.some(i => i.severity === "error");
  const dueDate = isValidDate(inp.dueDate) ? inp.dueDate : addDays(today, 10);
  const payDate = isValidDate(inp.paymentDate) ? inp.paymentDate : dueDate;
  const safeDuePayDate = dueDate >= today ? (diffDays(today, dueDate) >= 2 ? addDays(dueDate, -2) : today) : today;

  // Baseline: paying only the minimum due on the due date (declining MAD — real-world trap)
  const minAmt = bal.minimumDue > 0 ? bal.minimumDue : estimateMinimumDue(bal.statementBalance, inp.madPct, inp.madFloor);
  const minimumRaw = evaluatePayment(inp, bal, minAmt, dueDate, "Minimum due", "minimum_declining", minAmt);
  const minimumFixedRaw = evaluatePayment(inp, bal, minAmt, dueDate, "Fixed at current MAD", "fixed", minAmt);

  const smartPick = computeSmartAmount(inp, bal);
  const fullStmtAmt = bal.statementBalance > 0 || bal.cashWithdrawals > 0
    ? round2(bal.statementBalance + bal.cashWithdrawals)
    : round2(bal.effectiveTotalOutstanding);
  const fullClearAmt = round2(bal.effectiveTotalOutstanding + pos(inp.otherFees));

  // Best date to pay when revolving vs when keeping grace period
  const willRevolveOnSmart = smartPick.amount < bal.statementBalance - 0.01 || !inp.prevStatementPaidInFull || bal.cashWithdrawals > 0;
  const smartPayDate = willRevolveOnSmart ? today : safeDuePayDate;

  const intendedRaw = evaluatePayment(inp, bal, pos(inp.intendedPayment), payDate, "Your plan", "fixed");
  const smartRaw = evaluatePayment(inp, bal, smartPick.amount, smartPayDate, "Smart payment", "fixed");
  const fullStatementRaw = evaluatePayment(
    inp,
    bal,
    fullStmtAmt,
    dueDate >= today ? dueDate : today,
    bal.cashWithdrawals > 0 ? "Statement + cash" : "Full statement",
    inp.prevStatementPaidInFull ? "one_time_full" : (bal.newPurchases > 0 || bal.unbilledOther > 0 ? "fixed" : "one_time_full"),
    Math.max(fullStmtAmt, bal.newPurchases + bal.unbilledOther),
  );
  const fullClearRaw = evaluatePayment(inp, bal, fullClearAmt, today, "Clear everything", "one_time_full");

  const minimum = attachSavings(minimumRaw, minimumRaw);
  const minimumFixed = attachSavings(minimumFixedRaw, minimumRaw);
  const intended = attachSavings(intendedRaw, minimumRaw);
  const smart = attachSavings(smartRaw, minimumRaw);
  const fullStatement = attachSavings(fullStatementRaw, minimumRaw);
  const fullClear = attachSavings(fullClearRaw, minimumRaw);

  // Recommended payment date for the user's intended plan
  const willRevolveIntended = !intended.graceActive || bal.cashWithdrawals > 0;
  const recommendedPayDate = willRevolveIntended ? today : safeDuePayDate;
  const recommendedPayDateReason = willRevolveIntended
    ? "Pay as early as possible (today) — because interest accrues daily on revolving balances and cash advances, every earlier day trims your charge."
    : `Pay 2 days before the due date (${safeDuePayDate}) to allow settlement time while keeping your interest-free grace period intact.`;

  // What-if ladder
  const whatIfAmounts = buildWhatIfAmounts(inp, bal, smartPick.amount);
  const whatIf = whatIfAmounts.map(amt => {
    const isMin = Math.abs(amt - minAmt) < 0.5 && minAmt > 0;
    const isFull = Math.abs(amt - bal.effectiveTotalOutstanding) < 0.5;
    const isStmt = Math.abs(amt - bal.statementBalance) < 0.5 && !isFull;
    const isSmart = Math.abs(amt - smartPick.amount) < 0.5 && !isMin && !isFull && !isStmt;
    const isPlan = Math.abs(amt - pos(inp.intendedPayment)) < 0.5;
    const tag = isMin ? "Minimum" : isFull ? "Full balance" : isStmt ? "Statement" : isSmart ? "Smart" : isPlan ? "Your plan" : "Option";
    const ev = evaluatePayment(inp, bal, amt, payDate, tag, isMin ? "minimum_declining" : isFull ? "one_time_full" : "fixed");
    return attachSavings(ev, minimumRaw);
  });

  // Delay cost table (for the user's intended payment amount)
  const delayBaseAmt = Math.max(pos(inp.intendedPayment), minAmt);
  const dueEval = evaluatePayment(inp, bal, delayBaseAmt, dueDate, "On due date", "fixed");
  const delaySpecs: { label: string; date: string }[] = [
    ...(today < dueDate ? [{ label: "Today (early)", date: today }] : []),
    { label: "On due date", date: dueDate },
    { label: "+1 day late", date: addDays(dueDate, 1) },
    { label: "+7 days late", date: addDays(dueDate, 7) },
    { label: "+15 days late", date: addDays(dueDate, 15) },
  ];
  const delayTable: DelayComparison[] = delaySpecs.map(spec => {
    const ev = evaluatePayment(inp, bal, delayBaseAmt, spec.date, spec.label, "fixed");
    return {
      label: spec.label,
      date: spec.date,
      daysFromDue: diffDays(dueDate, spec.date),
      totalCharges: ev.totalCharges,
      extraVsDueDate: round2(ev.totalCharges - dueEval.totalCharges),
      lateFee: ev.lateFee,
      interest: ev.totalInterest,
      gst: ev.totalGst,
    };
  });

  // Incremental "pay +X more" insight
  const stepBase = inp.currency === "INR"
    ? bal.effectiveTotalOutstanding >= 25_000 ? 5_000 : bal.effectiveTotalOutstanding >= 5_000 ? 1_000 : 500
    : bal.effectiveTotalOutstanding >= 2_500 ? 250 : 100;
  const remainingHeadroom = Math.max(0, bal.effectiveTotalOutstanding - pos(inp.intendedPayment));
  const extraStepAmount = remainingHeadroom > stepBase * 0.25 ? round2(Math.min(stepBase, remainingHeadroom)) : 0;
  const extraStepEval = extraStepAmount > 0
    ? attachSavings(evaluatePayment(inp, bal, pos(inp.intendedPayment) + extraStepAmount, payDate, `+${extraStepAmount}`, "fixed"), minimumRaw)
    : null;

  const amountFor30PctUtil = bal.creditLimit > 0 ? round2(Math.max(0, bal.effectiveTotalOutstanding - bal.creditLimit * 0.3)) : 0;

  // Money formatter helper
  const m = (v: number) => formatCardMoney(v, inp.currency);

  // Three recommendation cards
  const recommendations: [RecommendationTier, RecommendationTier, RecommendationTier] = [
    {
      id: "minimum",
      title: "Minimum Payment",
      badge: "Not interest-free",
      tone: "danger",
      amount: minAmt,
      recommendedDate: dueDate,
      dateReason: "Latest date to avoid a late-payment fee & credit-report delinquency.",
      headline: "Keeps the account current only — triggers high revolving interest.",
      bullets: [
        `Est. next-cycle charges: ${m(minimum.totalCharges)} (interest ${m(minimum.totalInterest)}${minimum.totalGst > 0 ? ` + GST ${m(minimum.totalGst)}` : ""}).`,
        `Balance after payment & charges: ${m(minimum.projectedNextBalance)}.`,
        `Time to clear paying only MAD: ${formatDuration(minimum.payoff.months, minimum.payoff.neverClears)}.`,
        `Est. total extra cost: ${m(minimum.payoff.totalExtraCost)}${minimum.payoff.neverClears ? " (and rising)" : ""}.`,
      ],
      evaluation: minimum,
    },
    {
      id: "smart",
      title: "Smart Payment",
      badge: "Recommended balance",
      tone: "smart",
      amount: smartPick.amount,
      recommendedDate: smartPayDate,
      dateReason: willRevolveOnSmart ? "Pay early to stop daily interest sooner." : "2 days before due date for safe settlement.",
      headline: smartPick.reason,
      bullets: [
        `Saves ~${m(smart.nextCycleSavingsVsMin)} in next-cycle charges vs minimum.`,
        smart.lifetimeSavingsVsMin > 0
          ? `Saves ~${m(smart.lifetimeSavingsVsMin)} in estimated lifetime interest & charges vs minimum.`
          : `Est. next-cycle charges: ${m(smart.totalCharges)}.`,
        `Clears in ${formatDuration(smart.payoff.months, smart.payoff.neverClears)} if paid monthly${smart.monthsSavedVsMin ? ` (${smart.monthsSavedVsMin} mo faster)` : ""}.`,
        bal.creditLimit > 0 ? `Post-payment utilization: ${smart.postPaymentUtilizationPct.toFixed(1)}%.` : `Remaining principal: ${m(smart.remainingPrincipal)}.`,
      ],
      evaluation: smart,
    },
    {
      id: "best",
      title: "Best Payment",
      badge: "Lowest cost",
      tone: "best",
      amount: fullStmtAmt,
      recommendedDate: bal.cashWithdrawals > 0 || !inp.prevStatementPaidInFull ? today : safeDuePayDate,
      dateReason: bal.cashWithdrawals > 0
        ? "Pay immediately to stop daily cash-advance interest."
        : "Pay 2 days before the due date to protect your grace period.",
      headline: inp.prevStatementPaidInFull
        ? bal.cashWithdrawals > 0
          ? "Clears statement + cash advance; avoids purchase interest (subject to card terms)."
          : "Clears the full statement balance to preserve your interest-free grace period (subject to card terms)."
        : "Clears the statement balance to restore your grace period (residual interest may apply this cycle).",
      bullets: [
        `Est. purchase interest: ${m(fullStatement.statementInterest + fullStatement.newPurchaseInterest)}${fullStatement.cashInterest > 0 ? ` · cash interest ${m(fullStatement.cashInterest)}` : ""}.`,
        `Saves ~${m(fullStatement.nextCycleSavingsVsMin)} next cycle vs minimum payment.`,
        fullStatement.lifetimeSavingsVsMin > 0
          ? `Saves ~${m(fullStatement.lifetimeSavingsVsMin)} in lifetime charges vs paying only MAD.`
          : `Est. total charges: ${m(fullStatement.totalCharges)}.`,
        bal.newPurchases > 0
          ? `Unbilled new purchases (${m(bal.newPurchases)}) roll into next month's statement${inp.prevStatementPaidInFull ? " interest-free" : ""}.`
          : `Remaining credit limit: ${bal.creditLimit > 0 ? m(fullStatement.remainingCreditLimit) : "—"}.`,
      ],
      evaluation: fullStatement,
    },
  ];

  // Intelligent insights & warnings (all strictly derived from real numbers)
  const insights: CardInsight[] = [];
  if (!hasError) {
    if (intended.isLate) {
      insights.push({
        id: "late",
        tone: "danger",
        title: `Payment is ${intended.daysLate} day${intended.daysLate === 1 ? "" : "s"} past the due date`,
        detail: `Paying after ${dueDate} can trigger a late-payment fee of ~${m(intended.lateFee)}${intended.gstOnFees > 0 ? ` (+ ${inp.gstPct}% GST)` : ""}, cancel your interest-free period, and hurt your credit score. Move your payment to ${dueDate} or earlier if possible.`,
      });
    } else if (!intended.meetsMinimum && bal.statementBalance > 0) {
      insights.push({
        id: "below-mad",
        tone: "danger",
        title: `Planned payment is below the minimum due (${m(bal.minimumDue)})`,
        detail: `You are short by ${m(bal.minimumDue - intended.payment)}. Paying less than MAD triggers a late-payment fee (~${m(intended.lateFee)}) and can be reported as a missed payment even if paid on time.`,
      });
    }

    if (intended.meetsMinimum && intended.payment <= minAmt + 0.5 && bal.statementBalance > minAmt) {
      insights.push({
        id: "min-trap",
        tone: "danger",
        title: "Paying only the minimum significantly increases your repayment cost",
        detail: `At ${bal.purchaseApr}% APR${inp.gstPct > 0 ? ` + ${inp.gstPct}% GST` : ""}, paying only MAD (${m(minAmt)}) adds ~${m(minimum.totalCharges)} in charges on the very next statement and takes ${formatDuration(minimum.payoff.months, minimum.payoff.neverClears)} to clear — costing ~${m(minimum.payoff.totalExtraCost)} extra.`,
      });
    }

    if (intended.payoff.neverClears && intended.payment > 0 && intended.remainingPrincipal > 0) {
      insights.push({
        id: "neg-amort",
        tone: "danger",
        title: "Your planned monthly payment won't reduce your balance",
        detail: `Monthly interest${inp.gstPct > 0 ? " + GST" : ""} outpaces ${m(intended.payment)}. You need to pay at least ${m(intended.payoff.minPaymentToReduce)}/month just to start shrinking the principal.`,
      });
    }

    if (extraStepEval && !intended.paysFullStatementOnTime) {
      const nextDiff = round2(intended.totalCharges - extraStepEval.totalCharges);
      const lifeDiff = !intended.payoff.neverClears && !extraStepEval.payoff.neverClears
        ? round2(Math.max(0, intended.payoff.totalExtraCost - extraStepEval.payoff.totalExtraCost))
        : 0;
      if (nextDiff > 1 || lifeDiff > 1) {
        insights.push({
          id: "extra-step",
          tone: "info",
          title: `Paying an additional ${m(extraStepAmount)} could cut your interest`,
          detail: `Raising your payment from ${m(intended.payment)} to ${m(intended.payment + extraStepAmount)} lowers next-cycle charges by ~${m(nextDiff)}${lifeDiff > 0 ? ` and saves ~${m(lifeDiff)} across full payoff (clearing in ${formatDuration(extraStepEval.payoff.months, extraStepEval.payoff.neverClears)})` : ""}.`,
        });
      }
    }

    if (bal.statementBalance > 0 && !intended.paysFullStatementOnTime) {
      insights.push({
        id: "full-stmt",
        tone: "info",
        title: "Paying the full eligible statement balance can avoid purchase interest",
        detail: inp.prevStatementPaidInFull
          ? `Paying ${m(bal.statementBalance)} by ${dueDate} preserves your grace period on eligible retail purchases (subject to your card's terms), saving ~${m(Math.max(0, intended.statementInterest + intended.newPurchaseInterest))} in estimated purchase interest this cycle.`
          : `Because your previous statement wasn't paid in full, residual interest (~${m(fullStatement.statementInterest)}) may still post this cycle. Paying ${m(bal.statementBalance)} in full helps restore your grace period for the following cycle (confirm with your issuer).`,
      });
    } else if (intended.graceActive && bal.statementBalance > 0) {
      insights.push({
        id: "grace-ok",
        tone: "good",
        title: "On track to keep your interest-free grace period",
        detail: `Paying ${m(intended.payment)} on or before ${dueDate} covers your full statement balance (${m(bal.statementBalance)}). Subject to your card's terms and prior full payment, eligible retail purchases avoid interest.${bal.cashWithdrawals > 0 ? ` Note: cash withdrawals (${m(bal.cashWithdrawals)}) still accrue interest until repaid.` : ""}`,
      });
    }

    if (bal.creditLimit > 0) {
      const u = bal.currentUtilizationPct;
      if (u > 100) {
        insights.push({
          id: "util-over",
          tone: "danger",
          title: `Over credit limit (${u.toFixed(1)}% utilization)`,
          detail: `You are ${m(bal.effectiveTotalOutstanding - bal.creditLimit)} over your ${m(bal.creditLimit)} limit. An estimated over-limit fee of ${m(intended.overLimitFee)} may apply. Pay at least ${m(amountFor30PctUtil)} to bring utilization under 30%.`,
        });
      } else if (u > 50) {
        insights.push({
          id: "util-high",
          tone: "warn",
          title: `Your credit utilization is high (${u.toFixed(1)}%)`,
          detail: `Keeping utilization below 30% (${m(bal.creditLimit * 0.3)}) is healthier for your credit score. Paying ${m(amountFor30PctUtil)} brings utilization to 30% (your planned payment brings it to ${intended.postPaymentUtilizationPct.toFixed(1)}%).`,
        });
      } else if (u > 30) {
        insights.push({
          id: "util-mod",
          tone: "warn",
          title: `Credit utilization is moderately elevated (${u.toFixed(1)}%)`,
          detail: `Paying ${m(amountFor30PctUtil)} drops utilization to 30% of your ${m(bal.creditLimit)} limit. After your planned payment it will be ${intended.postPaymentUtilizationPct.toFixed(1)}%.`,
        });
      } else if (u > 0) {
        insights.push({
          id: "util-good",
          tone: "good",
          title: `Healthy credit utilization (${u.toFixed(1)}%)`,
          detail: `Staying below 30% of your ${m(bal.creditLimit)} limit supports a strong credit profile. After your planned payment it will be ${intended.postPaymentUtilizationPct.toFixed(1)}%.`,
        });
      }
    }

    if (!intended.graceActive && bal.newPurchases > 0) {
      insights.push({
        id: "new-purchases",
        tone: "warn",
        title: "Avoid new purchases until your balance is under control",
        detail: `Without an active grace period, your ${m(bal.newPurchases)} in new purchases may attract interest immediately from each purchase date (~${m(intended.newPurchaseInterest)} estimated this cycle). Pause discretionary card spending until you pay a statement in full.`,
      });
    }

    if (bal.cashWithdrawals > 0) {
      insights.push({
        id: "cash-advance",
        tone: "danger",
        title: "Cash withdrawals attract interest and fees immediately",
        detail: `Your ${m(bal.cashWithdrawals)} cash withdrawal incurs an estimated fee of ${m(intended.cashAdvanceFee)} plus ~${m(intended.cashInterest)} in interest this cycle (no grace period applies)${inp.gstPct > 0 ? `, plus ${inp.gstPct}% GST` : ""}. Repay cash advances as early as possible.`,
      });
    }

    if (willRevolveIntended && payDate > today && intended.payment > 0) {
      const todayEval = evaluatePayment(inp, bal, intended.payment, today, "Today", "fixed");
      const savedByEarly = round2(intended.totalCharges - todayEval.totalCharges);
      if (savedByEarly > 1) {
        insights.push({
          id: "pay-early",
          tone: "info",
          title: `Paying today instead of ${payDate} saves ~${m(savedByEarly)}`,
          detail: `Because interest is calculated daily on revolving balances and cash withdrawals, moving your ${m(intended.payment)} payment ${diffDays(today, payDate)} day${diffDays(today, payDate) === 1 ? "" : "s"} earlier reduces next-cycle interest and tax.`,
        });
      }
    }

    if (intended.overpayment > 0.5) {
      insights.push({
        id: "overpay",
        tone: "info",
        title: `Planned payment exceeds total balance by ${m(intended.overpayment)}`,
        detail: "Any excess typically sits as a credit balance on your card account. You only need to pay the total outstanding amount plus applicable fees.",
      });
    }
  }

  // Plain-language top verdict (mirrors Chit Intelligence)
  let verdict: CardAnalysis["verdict"];
  if (hasError) {
    verdict = { tone: "warn", eyebrow: "ENTER DETAILS", title: "Add your statement balance to get smart advice", lines: ["Enter your card balance, due date, and interest rate — or pick a saved card above."] };
  } else if (intended.isLate || !intended.meetsMinimum) {
    verdict = {
      tone: "danger",
      eyebrow: "ACTION NEEDED",
      title: intended.isLate
        ? `Pay at least ${m(Math.max(minAmt, intended.payment))} on or before ${dueDate} to avoid late fees`
        : `Increase your payment to at least ${m(minAmt)} to avoid a late fee`,
      lines: [
        `Your current plan (${m(intended.payment)} on ${payDate}) adds an estimated ${m(intended.totalCharges)} in interest, late fees${inp.gstPct > 0 ? " and GST" : ""} next cycle.`,
        `Best option: pay ${m(fullStmtAmt)} by ${recommendations[2].recommendedDate} to minimize borrowing cost (saves ~${m(Math.max(0, intended.totalCharges - fullStatement.totalCharges))} next cycle vs your plan).`,
        `If cash is tight, aim for our Smart Payment of ${m(smart.payment)} by ${smartPayDate}.`,
      ],
    };
  } else if (intended.graceActive && bal.cashWithdrawals <= 0) {
    verdict = {
      tone: "good",
      eyebrow: "OPTIMAL PLAN",
      title: `Great choice — paying ${m(intended.payment)} by ${payDate} keeps purchase interest at ${m(0)}`,
      lines: [
        `Covering your full statement balance (${m(bal.statementBalance)}) on time preserves your interest-free grace period (subject to your issuer's terms).`,
        `Compared with paying only the minimum (${m(minAmt)}), you save ~${m(fullStatement.nextCycleSavingsVsMin)} next cycle and ~${m(fullStatement.lifetimeSavingsVsMin)} in estimated lifetime charges.`,
        `Recommended payment date: ${safeDuePayDate} (gives a 2-day buffer for bank settlement before ${dueDate}).`,
      ],
    };
  } else if (intended.payment >= smart.payment - 0.5 && intended.payment < fullStmtAmt - 0.5) {
    verdict = {
      tone: "smart",
      eyebrow: "SMART PROGRESS",
      title: `You're paying more than the minimum — saving ~${m(intended.lifetimeSavingsVsMin)} vs MAD`,
      lines: [
        `Your planned ${m(intended.payment)} leaves ${m(intended.remainingPrincipal)} principal and adds ~${m(intended.totalCharges)} in estimated next-cycle charges (including interest${inp.gstPct > 0 ? " & GST" : ""}).`,
        `Repeating ${m(intended.payment)}/month clears the balance in ${formatDuration(intended.payoff.months, intended.payoff.neverClears)}.`,
        `To avoid purchase interest entirely, pay ${m(fullStmtAmt)} by ${recommendations[2].recommendedDate} (shortfall: ${m(fullStmtAmt - intended.payment)}).`,
      ],
    };
  } else {
    verdict = {
      tone: "warn",
      eyebrow: "SMART RECOMMENDATION",
      title: `Pay ${m(smart.payment)} instead of ${m(intended.payment)} to cut interest costs`,
      lines: [
        `Your planned ${m(intended.payment)} triggers ~${m(intended.totalCharges)} in next-cycle charges and leaves ${m(intended.projectedNextBalance)} projected on the next statement.`,
        `Stepping up to ${m(smart.payment)} saves ~${m(Math.max(0, intended.totalCharges - smart.totalCharges))} next cycle and clears the balance in ${formatDuration(smart.payoff.months, smart.payoff.neverClears)} if paid monthly.`,
        `Best option: pay ${m(fullStmtAmt)} by ${recommendations[2].recommendedDate} to protect/restore your interest-free period on eligible purchases.`,
      ],
    };
  }

  // Build payoff chart (aligned months)
  const maxMonthsToPlot = Math.min(
    36,
    Math.max(
      6,
      Math.min(36, minimum.payoff.schedule[minimum.payoff.schedule.length - 1]?.month || 12),
      Math.min(36, intended.payoff.schedule[intended.payoff.schedule.length - 1]?.month || 6),
      Math.min(36, smart.payoff.schedule[smart.payoff.schedule.length - 1]?.month || 6),
    ),
  );
  const balAt = (sim: PayoffSimulation, m: number) => {
    const exact = sim.schedule.find(p => p.month === m);
    if (exact) return exact.balance;
    const prev = [...sim.schedule].reverse().find(p => p.month <= m);
    return prev ? prev.balance : 0;
  };
  const payoffChart = Array.from({ length: maxMonthsToPlot + 1 }, (_, idx) => ({
    month: idx,
    label: idx === 0 ? "Now" : `M${idx}`,
    minimum: balAt(minimum.payoff, idx),
    intended: balAt(intended.payoff, idx),
    smart: balAt(smart.payoff, idx),
    full: balAt(fullStatement.payoff, idx),
  }));

  // Build cost comparison chart
  const costChart = [
    { name: "Minimum", key: "minimum", ev: minimum },
    { name: "Your plan", key: "intended", ev: intended },
    { name: "Smart", key: "smart", ev: smart },
    { name: "Best (Full)", key: "best", ev: fullStatement },
  ].map(({ name, key, ev }) => ({
    name,
    key,
    payment: ev.payment,
    interest: ev.totalInterest,
    feesAndGst: round2(ev.totalFees + ev.totalGst),
    lifetimeExtra: ev.payoff.totalExtraCost,
    lifetimePrincipal: bal.effectiveTotalOutstanding,
    totalCharges: ev.totalCharges,
  }));

  // Transparent assumptions list
  const assumptions: string[] = [
    `Interest uses the daily reducing balance method: APR ${bal.purchaseApr.toFixed(2)}% ÷ 365 = ${(bal.purchaseApr / 365).toFixed(4)}% per day${bal.cashApr !== bal.purchaseApr ? ` (cash advances: ${bal.cashApr.toFixed(2)}% APR)` : ""}.`,
    bal.usingExactTransactions
      ? `Using your ${bal.txStatement.length + bal.txNew.length + bal.txCash.length} entered transaction date(s) for daily interest calculation.`
      : inp.prevStatementPaidInFull && inp.includePreBillingInterest
        ? `When the grace period is lost, statement purchases are assumed to have occurred on average ${inp.avgPriorPurchaseDays} days before the billing date (adjust in Card terms or add exact transactions).`
        : "Statement purchase interest is estimated from the billing date forward (prior-cycle interest assumed already billed or excluded).",
    inp.prevStatementPaidInFull
      ? "Previous statement is marked as paid in full — eligible retail purchases qualify for an interest-free period only if the full statement balance is paid on or before the due date."
      : "Previous statement is marked as NOT paid in full — no grace period applies this cycle; residual/trailing interest may still post even after paying the statement balance.",
    `Payment allocation order: ${inp.paymentAllocation === "fees_purchases_cash" ? "Fees → Statement purchases → New purchases → Cash advances" : inp.paymentAllocation === "highest_apr_first" ? "Fees → Highest APR balance first" : "Fees → Cash advances → Statement purchases → New purchases"}. Actual issuer order may differ.`,
    inp.gstPct > 0
      ? `Tax/GST of ${inp.gstPct}% is applied to interest and fees (not to principal purchases).`
      : "No GST/tax is applied to interest or fees (set GST % in Card terms if applicable).",
    inp.lateFeeMode === "auto_slab" && inp.currency === "INR"
      ? "Late-payment fee uses an illustrative Indian bank slab estimate. Check your card's MITC (Most Important Terms & Conditions) for exact slabs."
      : "Late-payment fee uses your entered custom amount when payment is late or below the minimum due.",
    "Multi-month payoff simulations assume no new purchases or cash withdrawals after this cycle, and constant APR. All figures are estimates, not financial advice.",
  ];

  return {
    valid: !hasError,
    issues,
    balances: bal,
    minimum,
    minimumFixed,
    intended,
    smart,
    fullStatement,
    fullClear,
    recommendations,
    whatIf,
    delayTable,
    insights,
    verdict,
    assumptions,
    payoffChart,
    costChart,
    amountFor30PctUtil,
    extraStepAmount,
    extraStepEval,
    smartReason: smartPick.reason,
    recommendedPayDate,
    recommendedPayDateReason,
  };
}

/** Build default standalone inputs (₹50,000 realistic example in INR, or scaled for other currencies). */
export function defaultCardInputs(today: string, currency = "INR"): CardCalcInputs {
  const terms = defaultTermsForCurrency(currency);
  const billingDate = addDays(today, -10);
  const dueDate = addDays(billingDate, terms.billingDayOffset);
  const isInr = currency === "INR";
  const statementBalance = isInr ? 50_000 : 2_500;
  const creditLimit = isInr ? 100_000 : 8_000;
  const minimumDue = estimateMinimumDue(statementBalance, terms.madPct, terms.madFloor);
  return {
    currency,
    totalOutstanding: statementBalance,
    creditLimit,
    statementBalance,
    minimumDue,
    billingDate,
    dueDate,
    interestRate: terms.interestRate,
    rateMode: terms.rateMode,
    newPurchases: 0,
    cashWithdrawals: 0,
    cashWithdrawalDate: addDays(today, -3),
    cashAdvanceRate: null,
    cashAdvanceFeePct: terms.cashAdvanceFeePct,
    cashAdvanceMinFee: terms.cashAdvanceMinFee,
    lateFeeMode: terms.lateFeeMode,
    latePaymentFee: terms.latePaymentFee,
    otherFees: 0,
    overLimitFeePct: terms.overLimitFeePct,
    gstPct: terms.gstPct,
    prevStatementPaidInFull: terms.prevStatementPaidInFull,
    includePreBillingInterest: terms.includePreBillingInterest,
    avgPriorPurchaseDays: terms.avgPriorPurchaseDays,
    cycleDays: 30,
    madPct: terms.madPct,
    madFloor: terms.madFloor,
    paymentAllocation: terms.paymentAllocation,
    intendedPayment: isInr ? 10_000 : 500,
    paymentDate: dueDate,
    availableBudget: isInr ? 15_000 : 750,
    useTransactions: false,
    transactions: [],
  };
}

/** Build calculator inputs from an existing saved credit card and its transactions (read-only reuse). */
export function cardInputsFromData(
  data: FinanceData,
  card: RecordItem,
  today: string,
  appCurrency: string,
  savedTerms?: Partial<SavedCardTerms>,
): CardCalcInputs {
  const currency = appCurrency || "INR";
  const terms: SavedCardTerms = { ...defaultTermsForCurrency(currency), ...savedTerms };
  const owed = Math.max(0, cardOutstanding(data, card, today));
  const limit = Math.max(0, amount(card.limit));

  // Derive next due date from card.dueDay (1..31)
  const [ty, tm, td] = today.split("-").map(Number);
  const dueDay = clamp(Math.round(amount(card.dueDay) || 5), 1, 31);
  const makeDate = (y: number, m0: number, d: number) => {
    const last = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
    return new Date(Date.UTC(y, m0, Math.min(d, last))).toISOString().slice(0, 10);
  };
  const dueDate = td <= dueDay ? makeDate(ty, tm - 1, dueDay) : makeDate(ty, tm, dueDay);
  const billingDate = addDays(dueDate, -clamp(terms.billingDayOffset, 10, 28));

  // Partition existing card purchases into unbilled (after billingDate) vs billed (on/before billingDate)
  const cardPurchases = data.transactions
    .filter(t => t.cardId === card.id && isCreditPurchase(t) && String(t.date) <= today)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const unbilledTxs = cardPurchases.filter(t => String(t.date) > billingDate);
  const rawNewPurchases = round2(unbilledTxs.reduce((s, t) => s + amount(t.amount), 0));
  const newPurchases = Math.min(owed, rawNewPurchases);
  const statementBalance = round2(Math.max(0, owed - newPurchases));
  const minimumDue = estimateMinimumDue(statementBalance, terms.madPct, terms.madFloor);

  const recentTxs: CardCalcTransaction[] = cardPurchases.slice(0, 12).map(t => ({
    id: String(t.id),
    label: String(t.note || t.category || "Purchase"),
    amount: round2(amount(t.amount)),
    date: String(t.date),
    kind: String(t.date) > billingDate ? "new_purchase" : "statement_purchase",
  }));

  return {
    currency,
    totalOutstanding: owed,
    creditLimit: limit,
    statementBalance,
    minimumDue,
    billingDate,
    dueDate,
    interestRate: terms.interestRate,
    rateMode: terms.rateMode,
    newPurchases,
    cashWithdrawals: 0,
    cashWithdrawalDate: today,
    cashAdvanceRate: null,
    cashAdvanceFeePct: terms.cashAdvanceFeePct,
    cashAdvanceMinFee: terms.cashAdvanceMinFee,
    lateFeeMode: terms.lateFeeMode,
    latePaymentFee: terms.latePaymentFee,
    otherFees: 0,
    overLimitFeePct: terms.overLimitFeePct,
    gstPct: terms.gstPct,
    prevStatementPaidInFull: terms.prevStatementPaidInFull,
    includePreBillingInterest: terms.includePreBillingInterest,
    avgPriorPurchaseDays: terms.avgPriorPurchaseDays,
    cycleDays: 30,
    madPct: terms.madPct,
    madFloor: terms.madFloor,
    paymentAllocation: terms.paymentAllocation,
    intendedPayment: statementBalance > 0 ? round2(Math.max(minimumDue, statementBalance * 0.25)) : owed,
    paymentDate: dueDate,
    availableBudget: 0,
    useTransactions: false,
    transactions: recentTxs,
  };
}

/** One-line advice used on each credit card tile (mirrors `quickVerdict` in `chit.ts`). */
export function quickCardVerdict(
  data: FinanceData,
  card: RecordItem,
  today: string,
  currency: string,
  savedTerms?: Partial<SavedCardTerms>,
): { tone: "good" | "warn" | "danger" | "info"; text: string } {
  const owed = Math.max(0, cardOutstanding(data, card, today));
  const limit = Math.max(0, amount(card.limit));
  if (owed <= 0) return { tone: "good", text: "Zero balance — open Smart Calculator to plan upcoming spends" };
  const inp = cardInputsFromData(data, card, today, currency, savedTerms);
  const analysis = analyzeCard(inp, today);
  const util = limit > 0 ? (owed / limit) * 100 : 0;
  const daysToDue = diffDays(today, inp.dueDate);
  const m = (v: number) => formatCardMoney(v, currency);
  if (util > 75) {
    return { tone: "danger", text: `High utilization (${util.toFixed(0)}%) · save ~${m(analysis.fullStatement.nextCycleSavingsVsMin)} vs min pay` };
  }
  if (daysToDue <= 5 && analysis.balances.statementBalance > 0) {
    return { tone: "warn", text: `Due in ${daysToDue}d · pay ${m(analysis.balances.statementBalance)} to avoid ~${m(analysis.minimum.totalInterest)} interest` };
  }
  if (analysis.minimum.totalCharges > 0) {
    return { tone: "info", text: `Smart advisor: paying only MAD costs ~${m(analysis.minimum.totalCharges)} next cycle` };
  }
  return { tone: "info", text: "Open Smart Calculator for payoff & savings plan" };
}

/* ---- Optional browser-only persistence for per-card calculator assumptions ---- */
const STORAGE_PREFIX = "dailywise-cc-terms:";

export function loadSavedCardTerms(cardId: string): Partial<SavedCardTerms> | undefined {
  if (typeof window === "undefined" || !cardId) return undefined;
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${cardId}`);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return undefined;
    return parsed as Partial<SavedCardTerms>;
  } catch {
    return undefined;
  }
}

export function saveCardTermsLocally(cardId: string, terms: SavedCardTerms): void {
  if (typeof window === "undefined" || !cardId) return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${cardId}`, JSON.stringify(terms));
  } catch {
    /* ignore storage quota errors */
  }
}

export function clearSavedCardTerms(cardId: string): void {
  if (typeof window === "undefined" || !cardId) return;
  try {
    window.localStorage.removeItem(`${STORAGE_PREFIX}${cardId}`);
  } catch {
    /* ignore */
  }
}
