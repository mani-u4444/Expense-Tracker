import type { FinanceData, RecordItem } from "./finance";
import { amount } from "./ledger";

/**
 * Auction-chit maths (the "Chit Intelligence" engine).
 *
 * A chit of value V runs N months with N members. Every month each member pays the
 * subscription S = V / N and one member takes the pot at an auction by giving up a
 * discount D. The foreman keeps a commission C; the rest of the discount is shared as a
 * dividend ((D - C) / N) that comes off everyone's subscription. Month 1 is taken by the
 * foreman without a discount; the last member takes V - C.
 *
 * Future auctions are unknown, so bids are assumed to fall in a straight line from the
 * first-auction discount down to the commission in the last month. Real, recorded
 * auction results replace the assumption month by month.
 */

export type ChitInputs = {
  installment: number; // S, the nominal monthly subscription
  months: number; // N
  paid: number; // instalments already paid
  paidSoFar: number; // cash actually paid so far
  commissionPct: number; // foreman commission, % of chit value
  gstPct: number; // GST charged on the commission, %
  firstBidPct: number; // assumed discount at month 2, % of chit value
  reinvestPct: number; // annual return (effective) you could earn on a payout
  prizedPaysFull: boolean; // after taking the chit you pay the full subscription (no dividends)
  takenMonth: number | null; // month in which you already took the chit
  recorded: Record<number, number>; // actual winning discounts by month
  actualReceipt?: number; // what you actually received, if the payout is recorded
};

export const PLAN_DEFAULTS = { commissionPct: 5, gstPct: 0, firstBidPct: 30, reinvestPct: 8, prizedPaysFull: false };

export type Scenario = {
  month: number;
  bid: number; // expected winning discount that month
  instalment: number; // what you pay in that month
  receive: number; // payout if you take the chit that month
  futurePay: number; // instalments still to pay from now on
  totalPaid: number; // everything paid over the life of the chit
  profit: number; // receive - totalPaid
  reinvestGain: number; // growth of the payout until the chit ends
  total: number; // profit + reinvestGain
  rate: number | null; // effective annual rate of the cash flows from now
  rateKind: "cost" | "return";
  breakEven: number | null; // reinvestment return needed to beat waiting for the last month
};

export type Analysis = {
  valid: boolean;
  V: number;
  C: number;
  S: number;
  N: number;
  p: number;
  t0: number; // next month you could still take the chit
  done: boolean;
  taken: number | null;
  bids: number[];
  scenarios: Scenario[];
  best: Scenario | null;
  next: Scenario | null;
  last: Scenario | null;
  walkAway: { amount: number; pct: number; state: "limit" | "never" | "any" } | null;
  takenSummary: { month: number; received: number; remaining: number; totalPaid: number; profit: number } | null;
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const monthlyRate = (annualPct: number) => Math.pow(1 + annualPct / 100, 1 / 12) - 1;
const annual = (monthly: number) => Math.pow(1 + monthly, 12) - 1;

export function basics(inp: ChitInputs) {
  const N = Math.max(2, Math.round(inp.months) || 2);
  const S = Math.max(0, inp.installment || 0);
  const V = S * N;
  const C = (V * clamp(inp.commissionPct || 0, 0, 100)) / 100;
  const p = clamp(Math.round(inp.paid || 0), 0, N);
  return { N, S, V, C, p };
}

/** Winning discount for months 1..N (index 0 unused). */
export function bidSchedule(inp: ChitInputs): number[] {
  const { N, V, C } = basics(inp);
  const knots = new Map<number, number>();
  knots.set(2, clamp((V * (inp.firstBidPct || 0)) / 100, 0, V));
  knots.set(N, C);
  for (const [k, d] of Object.entries(inp.recorded)) {
    const m = Number(k);
    if (m >= 2 && m <= N) knots.set(m, clamp(d, 0, V));
  }
  const pts = Array.from(knots.entries()).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(N + 1).fill(0);
  out[1] = clamp(inp.recorded[1] ?? 0, 0, V);
  for (let m = 2; m <= N; m++) {
    const exact = knots.get(m);
    if (exact !== undefined) {
      out[m] = exact;
      continue;
    }
    let lo = pts[0];
    let hi = pts[pts.length - 1];
    for (let j = 0; j < pts.length - 1; j++) {
      if (pts[j][0] < m && m < pts[j + 1][0]) {
        lo = pts[j];
        hi = pts[j + 1];
        break;
      }
    }
    out[m] = lo[1] + ((hi[1] - lo[1]) * (m - lo[0])) / (hi[0] - lo[0]);
  }
  return out;
}

/** What you pay in month m if you take the chit in `takeMonth` (null = not taken). */
export function instalment(inp: ChitInputs, bids: number[], m: number, takeMonth: number | null) {
  const { N, S, C } = basics(inp);
  const dividend = m === 1 ? 0 : Math.max(0, bids[m] - C) / N;
  const gst = m === 1 ? 0 : (((inp.gstPct || 0) / 100) * C) / N;
  const noDividend = inp.prizedPaysFull && takeMonth !== null && m > takeMonth;
  return S - (noDividend ? 0 : dividend) + gst;
}

function irr(flows: number[]): number | null {
  if (!flows.some((x) => x > 1e-9) || !flows.some((x) => x < -1e-9)) return null;
  const npv = (r: number) => flows.reduce((a, c, k) => a + c / Math.pow(1 + r, k), 0);
  let prevR = -0.3;
  let prev = npv(prevR);
  for (let r = -0.299; r <= 1.5; r += 0.001) {
    const v = npv(r);
    if (prev * v < 0) {
      let lo = prevR;
      let hi = r;
      for (let i = 0; i < 60; i++) {
        const mid = (lo + hi) / 2;
        if (npv(lo) * npv(mid) <= 0) hi = mid;
        else lo = mid;
      }
      return annual((lo + hi) / 2);
    }
    prevR = r;
    prev = v;
  }
  return null;
}

export function scenario(inp: ChitInputs, bids: number[], t: number, withRate = true): Scenario {
  const { N, V, p } = basics(inp);
  const i = monthlyRate(inp.reinvestPct || 0);
  const receive = V - bids[t];
  const flows: number[] = [];
  let futurePay = 0;
  let before = 0;
  let after = 0;
  for (let m = p + 1; m <= N; m++) {
    const pay = instalment(inp, bids, m, t);
    futurePay += pay;
    if (m < t) before += pay;
    if (m > t) after += pay;
    flows.push((m === t ? receive : 0) - pay);
  }
  const totalPaid = inp.paidSoFar + futurePay;
  const profit = receive - totalPaid;
  const reinvestGain = receive * (Math.pow(1 + i, N - t) - 1);
  return {
    month: t,
    bid: bids[t],
    instalment: instalment(inp, bids, t, t),
    receive,
    futurePay,
    totalPaid,
    profit,
    reinvestGain,
    total: profit + reinvestGain,
    rate: withRate ? irr(flows) : null,
    rateKind: after > before ? "cost" : "return",
    breakEven: null,
  };
}

/** Highest discount worth offering in month t: above it, waiting for a later month is better. */
function walkAway(inp: ChitInputs, bids: number[], t: number) {
  const { N, V } = basics(inp);
  if (t >= N) return null;
  const gap = (d: number) => {
    const b = bids.slice();
    b[t] = d;
    const mine = scenario(inp, b, t, false).total;
    let alt = -Infinity;
    for (let u = t + 1; u <= N; u++) alt = Math.max(alt, scenario(inp, b, u, false).total);
    return mine - alt;
  };
  const cap = V * 0.5;
  if (gap(0) < 0) return { amount: 0, pct: 0, state: "never" as const };
  if (gap(cap) >= 0) return { amount: cap, pct: 50, state: "any" as const };
  let lo = 0;
  let hi = cap;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (gap(mid) >= 0) lo = mid;
    else hi = mid;
  }
  return { amount: lo, pct: (lo / V) * 100, state: "limit" as const };
}

export function analyze(inp: ChitInputs): Analysis {
  const { N, S, V, C, p } = basics(inp);
  const empty: Analysis = { valid: false, V, C, S, N, p, t0: 2, done: false, taken: null, bids: [], scenarios: [], best: null, next: null, last: null, walkAway: null, takenSummary: null };
  if (!(S > 0)) return empty;
  const bids = bidSchedule(inp);
  const done = p >= N;
  const taken = inp.takenMonth && inp.takenMonth >= 1 && inp.takenMonth <= N ? Math.round(inp.takenMonth) : null;
  const t0 = Math.max(2, p + 1);
  const scenarios: Scenario[] = [];
  if (!done && taken === null) {
    for (let t = t0; t <= N; t++) scenarios.push(scenario(inp, bids, t));
    const lastScenario = scenarios[scenarios.length - 1];
    for (const s of scenarios) {
      if (s.month >= N || s.receive <= 0) continue;
      const x = (lastScenario.profit - s.profit) / s.receive;
      if (x <= 0) s.breakEven = 0;
      else s.breakEven = annual(Math.pow(1 + x, 1 / (N - s.month)) - 1);
    }
  }
  let best: Scenario | null = null;
  for (const s of scenarios) if (!best || s.total > best.total + 1e-9) best = s;
  let takenSummary: Analysis["takenSummary"] = null;
  if (taken !== null) {
    const received = inp.actualReceipt ?? V - bids[taken];
    let remaining = 0;
    for (let m = p + 1; m <= N; m++) remaining += instalment(inp, bids, m, taken);
    const totalPaid = inp.paidSoFar + remaining;
    takenSummary = { month: taken, received, remaining, totalPaid, profit: received - totalPaid };
  }
  return {
    valid: true,
    V,
    C,
    S,
    N,
    p,
    t0,
    done,
    taken,
    bids,
    scenarios,
    best,
    next: scenarios[0] ?? null,
    last: scenarios[scenarios.length - 1] ?? null,
    walkAway: scenarios.length ? walkAway(inp, bids, t0) : null,
    takenSummary,
  };
}

/** Build engine inputs from a saved chit fund (an investment with assetType "Chit fund"), its plan and recorded auctions. */
export function chitInputsFromData(data: FinanceData, asset: RecordItem): ChitInputs {
  const contributions = data.chitContributions.filter(entry => entry.investmentId === asset.id);
  const sales = data.investmentSales.filter(sale => sale.investmentId === asset.id);
  const plan = (data.chitPlans ?? []).find(entry => entry.investmentId === asset.id);
  const auctions = (data.chitAuctions ?? []).filter(entry => entry.investmentId === asset.id);
  const paid = amount(asset.chitOpeningPaidMonths) + contributions.length;
  const received = sales.reduce((sum, sale) => sum + amount(sale.proceeds) - amount(sale.fees), 0);
  const savedTaken = Math.round(amount(plan?.takenMonth));
  return {
    installment: amount(asset.chitMonthlyInstallment),
    months: amount(asset.chitTotalMonths),
    paid,
    paidSoFar: amount(asset.invested) + contributions.reduce((sum, entry) => sum + amount(entry.amount), 0),
    commissionPct: plan ? amount(plan.commissionPct) : PLAN_DEFAULTS.commissionPct,
    gstPct: plan ? amount(plan.gstPct) : PLAN_DEFAULTS.gstPct,
    firstBidPct: plan ? amount(plan.firstBidPct) : PLAN_DEFAULTS.firstBidPct,
    reinvestPct: plan ? amount(plan.reinvestPct) : PLAN_DEFAULTS.reinvestPct,
    prizedPaysFull: plan ? plan.prizedPaysFull === "yes" : PLAN_DEFAULTS.prizedPaysFull,
    takenMonth: savedTaken >= 1 ? savedTaken : sales.length ? Math.max(1, paid) : null,
    recorded: Object.fromEntries(auctions.map(entry => [Math.round(amount(entry.month)), amount(entry.discount)])),
    actualReceipt: sales.length ? received : undefined,
  };
}

/** One-line recommendation used on the chit card. */
export function quickVerdict(a: Analysis):
  | { kind: "setup" | "done" | "taken" }
  | { kind: "take"; month: number }
  | { kind: "wait"; month: number; gain: number } {
  if (!a.valid) return { kind: "setup" };
  if (a.taken !== null) return { kind: "taken" };
  if (a.done || !a.best || !a.next) return { kind: "done" };
  if (a.best.month === a.next.month) return { kind: "take", month: a.next.month };
  return { kind: "wait", month: a.best.month, gain: a.best.total - a.next.total };
}
