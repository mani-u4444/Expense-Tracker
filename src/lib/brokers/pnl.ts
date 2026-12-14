import type {
  BrokerOrder,
  BrokerSnapshot,
  BrokerTrade,
  EnrichedHolding,
  MutualFundHolding,
  PortfolioSummary,
  PriceFreshness,
  QuoteTick,
  StockHolding,
} from "./types";

export const round2 = (n: number) => Math.round((Number.isFinite(n) ? n : 0) * 100) / 100;
const safeNum = (n: unknown, fallback = 0) => {
  const v = Number(n);
  return Number.isFinite(v) ? v : fallback;
};

/**
 * Formats an INR (or other currency) value using Indian grouping for INR (₹1,25,000.00).
 * Broker holdings on NSE/BSE are always denominated in INR.
 */
export function formatInr(value: number, digits = 2, showSign = false): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const text = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(abs);
  if (safe < 0) return `−${text}`;
  if (showSign && safe > 0) return `+${text}`;
  return text;
}

export function formatPct(value: number, digits = 2, showSign = true): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe).toFixed(digits);
  if (safe < 0) return `−${abs}%`;
  if (showSign && safe > 0) return `+${abs}%`;
  return `${abs}%`;
}

export function pnlTone(value: number): "pos" | "neg" | "flat" {
  if (value > 0.005) return "pos";
  if (value < -0.005) return "neg";
  return "flat";
}

/** Checks whether NSE/BSE regular equity cash market (09:15–15:30 IST, Mon–Fri) is open. */
export function isIndianMarketOpen(now = new Date()): boolean {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: string) => parts.find(p => p.type === type)?.value || "";
  const day = get("weekday");
  if (day === "Sat" || day === "Sun") return false;
  const minutes = Number(get("hour")) * 60 + Number(get("minute"));
  return minutes >= 9 * 60 + 15 && minutes <= 15 * 60 + 30;
}

/** Classifies how fresh a stock price is. */
export function classifyFreshness(
  updatedAt: string | undefined,
  source: StockHolding["priceSource"],
  now = new Date(),
): PriceFreshness {
  if (!updatedAt) return "unavailable";
  const ts = Date.parse(updatedAt);
  if (!Number.isFinite(ts)) return "unavailable";
  const ageSec = Math.max(0, (now.getTime() - ts) / 1000);
  if (source === "websocket" && ageSec <= 30) return "live-ws";
  if (source === "demo" && ageSec <= 15) return "live-ws";
  if (!isIndianMarketOpen(now) && source !== "demo") {
    return ageSec <= 86_400 * 3 ? "market-closed" : "stale";
  }
  if (ageSec <= 60) return source === "websocket" ? "live-ws" : "live-quote";
  if (ageSec <= 900) return "delayed";
  return "stale";
}

export const FRESHNESS_LABEL: Record<PriceFreshness, string> = {
  "live-ws": "Live · WS",
  "live-quote": "Live",
  delayed: "Delayed",
  "market-closed": "Closed",
  stale: "Stale",
  unavailable: "No price",
};

/**
 * Enriches a normalized holding with locally calculated P&L metrics.
 * Invested = Qty × AvgPrice (broker-adjusted for splits/bonuses).
 * Current Value = Qty × LTP.
 * Unrealized P&L = Current Value − Invested.
 * Day P&L = Qty × (LTP − Previous Close).
 */
export function enrichHolding(holding: StockHolding, now = new Date()): EnrichedHolding {
  const qty = Math.max(0, safeNum(holding.quantity));
  const avg = Math.max(0, safeNum(holding.averagePrice));
  const ltp = Math.max(0, safeNum(holding.lastPrice));
  const prevClose = Math.max(0, safeNum(holding.previousClose));

  const investedValue = round2(qty * avg);
  const currentValue = round2(qty * ltp);
  const unrealizedPnl = round2(currentValue - investedValue);
  const unrealizedPnlPct = investedValue > 0 ? round2((unrealizedPnl / investedValue) * 100) : 0;

  const dayPnl = prevClose > 0 && ltp > 0 ? round2(qty * (ltp - prevClose)) : 0;
  const dayPnlPct = prevClose > 0 && ltp > 0 ? round2(((ltp - prevClose) / prevClose) * 100) : 0;

  const freshness = classifyFreshness(holding.priceUpdatedAt, holding.priceSource, now);
  const pnlVariance =
    typeof holding.brokerReported.pnl === "number" && Number.isFinite(holding.brokerReported.pnl)
      ? round2(unrealizedPnl - holding.brokerReported.pnl)
      : null;

  return {
    ...holding,
    investedValue,
    currentValue,
    unrealizedPnl,
    unrealizedPnlPct,
    dayPnl,
    dayPnlPct,
    freshness,
    pnlVariance,
  };
}

/** Applies incoming live quote ticks to holdings without mutating originals. */
export function applyTicks(holdings: StockHolding[], ticks: QuoteTick[]): StockHolding[] {
  if (!ticks.length) return holdings;
  const byKey = new Map<string, QuoteTick>();
  const bySym = new Map<string, QuoteTick>();
  for (const t of ticks) {
    if (!Number.isFinite(t.ltp) || t.ltp <= 0) continue;
    byKey.set(t.instrumentKey, t);
    if (t.symbol && t.exchange) bySym.set(`${t.exchange}:${t.symbol}`, t);
  }
  return holdings.map(h => {
    const tick = byKey.get(h.instrumentKey) || bySym.get(`${h.exchange}:${h.symbol}`);
    if (!tick) return h;
    return {
      ...h,
      lastPrice: round2(tick.ltp),
      previousClose: tick.previousClose && tick.previousClose > 0 ? round2(tick.previousClose) : h.previousClose,
      priceUpdatedAt: tick.timestamp,
      priceSource: tick.source,
    };
  });
}

/** Deduplicates holdings per broker connection so repeated syncs never double-count. */
export function dedupeHoldings(holdings: StockHolding[]): StockHolding[] {
  const map = new Map<string, StockHolding>();
  for (const h of holdings) {
    const id = h.key || `${h.connectionId}:${h.isin || `${h.exchange}:${h.symbol}`}`;
    const existing = map.get(id);
    if (!existing || (h.priceUpdatedAt || "") >= (existing.priceUpdatedAt || "")) {
      map.set(id, { ...h, key: id });
    }
  }
  return Array.from(map.values());
}

export function dedupeByKey<T extends { key: string }>(rows: T[]): T[] {
  const map = new Map<string, T>();
  for (const r of rows) map.set(r.key, r);
  return Array.from(map.values());
}

/**
 * FIFO lot accounting for multiple buys, partial sales, splits, bonuses, and dividends.
 * Ensures accurate average cost & realized P&L when historical trade lots are supplied.
 */
export type LotEvent =
  | { kind: "buy"; date: string; quantity: number; price: number; charges?: number; tradeId?: string }
  | { kind: "sell"; date: string; quantity: number; price: number; charges?: number; tradeId?: string }
  | { kind: "split"; date: string; ratioFrom: number; ratioTo: number } // e.g. 1:5 split => ratioFrom=1, ratioTo=5
  | { kind: "bonus"; date: string; bonusPerHeld: number } // e.g. 1:1 bonus => 1 (1 free share per 1 held, cost = 0 per IT rules)
  | { kind: "dividend"; date: string; perShare: number };

export type FifoResult = {
  remainingQuantity: number;
  remainingCost: number;
  averagePrice: number;
  realizedPnl: number;
  dividendsReceived: number;
  tradePnl: Record<string, number>;
};

export function computeFifoLots(events: LotEvent[]): FifoResult {
  const sorted = [...events].sort((a, b) => a.date.localeCompare(b.date));
  const lots: { qty: number; unitCost: number }[] = [];
  let realizedPnl = 0;
  let dividendsReceived = 0;
  const tradePnl: Record<string, number> = {};

  for (const ev of sorted) {
    if (ev.kind === "buy") {
      const qty = Math.max(0, ev.quantity);
      if (qty <= 0) continue;
      const totalCost = qty * Math.max(0, ev.price) + Math.max(0, ev.charges || 0);
      lots.push({ qty, unitCost: totalCost / qty });
    } else if (ev.kind === "sell") {
      let toSell = Math.max(0, ev.quantity);
      if (toSell <= 0) continue;
      const proceeds = toSell * Math.max(0, ev.price) - Math.max(0, ev.charges || 0);
      let costBasis = 0;
      let matched = 0;
      while (toSell > 1e-9 && lots.length > 0) {
        const lot = lots[0];
        const take = Math.min(lot.qty, toSell);
        costBasis += take * lot.unitCost;
        lot.qty -= take;
        toSell -= take;
        matched += take;
        if (lot.qty <= 1e-9) lots.shift();
      }
      if (matched > 0) {
        const ratio = matched / Math.max(1e-9, ev.quantity);
        const pnl = round2(proceeds * ratio - costBasis);
        realizedPnl = round2(realizedPnl + pnl);
        if (ev.tradeId) tradePnl[ev.tradeId] = pnl;
      }
    } else if (ev.kind === "split") {
      if (ev.ratioFrom > 0 && ev.ratioTo > 0) {
        const factor = ev.ratioTo / ev.ratioFrom;
        for (const lot of lots) {
          lot.qty *= factor;
          lot.unitCost /= factor;
        }
      }
    } else if (ev.kind === "bonus") {
      if (ev.bonusPerHeld > 0) {
        const held = lots.reduce((s, l) => s + l.qty, 0);
        if (held > 0) lots.push({ qty: held * ev.bonusPerHeld, unitCost: 0 });
      }
    } else if (ev.kind === "dividend") {
      const held = lots.reduce((s, l) => s + l.qty, 0);
      dividendsReceived = round2(dividendsReceived + held * Math.max(0, ev.perShare));
    }
  }

  const remainingQuantity = Math.round(lots.reduce((s, l) => s + l.qty, 0) * 10_000) / 10_000;
  const remainingCost = round2(lots.reduce((s, l) => s + l.qty * l.unitCost, 0));
  const averagePrice = remainingQuantity > 0 ? round2(remainingCost / remainingQuantity) : 0;
  return { remainingQuantity, remainingCost, averagePrice, realizedPnl, dividendsReceived, tradePnl };
}

/** Annotates SELL trades with FIFO-estimated realized P&L when matching BUY trades exist. */
export function annotateTradesWithFifo(trades: BrokerTrade[]): BrokerTrade[] {
  const bySymbol = new Map<string, BrokerTrade[]>();
  for (const t of trades) {
    const key = `${t.connectionId}:${t.isin || t.symbol}`;
    const list = bySymbol.get(key) || [];
    list.push(t);
    bySymbol.set(key, list);
  }
  const pnlMap = new Map<string, number>();
  for (const list of bySymbol.values()) {
    const events: LotEvent[] = list.map(t => ({
      kind: t.side === "BUY" ? "buy" : "sell",
      date: t.executedAt,
      quantity: t.quantity,
      price: t.price,
      charges: (t.brokerage || 0) + (t.taxesAndCharges || 0),
      tradeId: t.key,
    }));
    const res = computeFifoLots(events);
    for (const [id, pnl] of Object.entries(res.tradePnl)) pnlMap.set(id, pnl);
  }
  return trades.map(t => {
    if (typeof t.realizedPnl === "number") return t;
    const est = pnlMap.get(t.key);
    if (est === undefined) return t;
    return { ...t, realizedPnl: est, realizedPnlSource: "fifo-estimate" };
  });
}

/** Merges multiple broker snapshots into a single deduplicated portfolio view. */
export function mergeSnapshots(snapshots: BrokerSnapshot[]) {
  const holdings = dedupeHoldings(snapshots.flatMap(s => s.holdings));
  const mutualFunds = dedupeByKey(snapshots.flatMap(s => s.mutualFunds));
  const mfSips = dedupeByKey(snapshots.flatMap(s => s.mfSips));
  const orders = dedupeByKey(snapshots.flatMap(s => s.orders)).sort((a, b) => b.placedAt.localeCompare(a.placedAt));
  const trades = annotateTradesWithFifo(
    dedupeByKey(snapshots.flatMap(s => s.trades)).sort((a, b) => b.executedAt.localeCompare(a.executedAt)),
  );
  const warnings = snapshots.flatMap(s => s.warnings.map(w => `${s.brokerLabel}: ${w}`));
  return { holdings, mutualFunds, mfSips, orders, trades, warnings };
}

export function computePortfolioSummary(
  holdings: EnrichedHolding[],
  mutualFunds: MutualFundHolding[],
  trades: BrokerTrade[],
  snapshots: BrokerSnapshot[],
): PortfolioSummary {
  const totalInvested = round2(holdings.reduce((s, h) => s + h.investedValue, 0));
  const currentValue = round2(holdings.reduce((s, h) => s + h.currentValue, 0));
  const overallPnl = round2(currentValue - totalInvested);
  const overallPnlPct = totalInvested > 0 ? round2((overallPnl / totalInvested) * 100) : 0;

  const dayPnl = round2(holdings.reduce((s, h) => s + h.dayPnl, 0));
  const prevCloseTotal = holdings.reduce((s, h) => s + (h.previousClose > 0 ? h.quantity * h.previousClose : 0), 0);
  const dayPnlPct = prevCloseTotal > 0 ? round2((dayPnl / prevCloseTotal) * 100) : 0;

  let profitableCount = 0;
  let lossCount = 0;
  let unchangedCount = 0;
  for (const h of holdings) {
    const tone = pnlTone(h.unrealizedPnl);
    if (tone === "pos") profitableCount++;
    else if (tone === "neg") lossCount++;
    else unchangedCount++;
  }

  const mfInvested = round2(mutualFunds.reduce((s, m) => s + m.investedValue, 0));
  const mfCurrentValue = round2(mutualFunds.reduce((s, m) => s + m.currentValue, 0));
  const mfPnl = round2(mfCurrentValue - mfInvested);
  const mfPnlPct = mfInvested > 0 ? round2((mfPnl / mfInvested) * 100) : 0;

  const combinedInvested = round2(totalInvested + mfInvested);
  const combinedCurrentValue = round2(currentValue + mfCurrentValue);
  const combinedPnl = round2(combinedCurrentValue - combinedInvested);
  const combinedPnlPct = combinedInvested > 0 ? round2((combinedPnl / combinedInvested) * 100) : 0;

  const snapRealized = snapshots.reduce((s, x) => s + (typeof x.realizedPnlTotal === "number" ? x.realizedPnlTotal : 0), 0);
  const tradeRealized = trades.reduce((s, t) => s + (typeof t.realizedPnl === "number" ? t.realizedPnl : 0), 0);
  const realizedPnl = round2(snapRealized !== 0 ? snapRealized : tradeRealized);

  const hasBrokerPnl = holdings.some(h => typeof h.brokerReported.pnl === "number");
  const brokerReportedPnlTotal = hasBrokerPnl
    ? round2(holdings.reduce((s, h) => s + (h.brokerReported.pnl ?? h.unrealizedPnl), 0))
    : null;

  const timestamps = [
    ...holdings.map(h => h.priceUpdatedAt),
    ...snapshots.map(s => s.syncedAt),
  ].filter(Boolean).sort();

  return {
    totalInvested,
    currentValue,
    overallPnl,
    overallPnlPct,
    dayPnl,
    dayPnlPct,
    stocksCount: holdings.length,
    profitableCount,
    lossCount,
    unchangedCount,
    mfInvested,
    mfCurrentValue,
    mfPnl,
    mfPnlPct,
    mfCount: mutualFunds.length,
    combinedInvested,
    combinedCurrentValue,
    combinedPnl,
    combinedPnlPct,
    realizedPnl,
    brokerReportedPnlTotal,
    lastUpdatedAt: timestamps.at(-1) ?? null,
  };
}

/** Lightweight sector reference for widely held NSE/BSE equities when broker API omits sector. */
const KNOWN_SECTORS: Record<string, string> = {
  RELIANCE: "Energy & Conglomerate",
  TCS: "IT Services",
  INFY: "IT Services",
  WIPRO: "IT Services",
  HCLTECH: "IT Services",
  TECHM: "IT Services",
  LTIM: "IT Services",
  PERSISTENT: "IT Services",
  HDFCBANK: "Banking & Finance",
  ICICIBANK: "Banking & Finance",
  SBIN: "Banking & Finance",
  KOTAKBANK: "Banking & Finance",
  AXISBANK: "Banking & Finance",
  INDUSINDBK: "Banking & Finance",
  BAJFINANCE: "Banking & Finance",
  BAJAJFINSV: "Banking & Finance",
  JIOFIN: "Banking & Finance",
  HDFCLIFE: "Insurance",
  SBILIFE: "Insurance",
  ITC: "FMCG",
  HINDUNILVR: "FMCG",
  NESTLEIND: "FMCG",
  BRITANNIA: "FMCG",
  DABUR: "FMCG",
  MARICO: "FMCG",
  TATACONSUM: "FMCG",
  BHARTIARTL: "Telecom",
  LT: "Infrastructure",
  ULTRACEMCO: "Cement & Materials",
  GRASIM: "Cement & Materials",
  ASIANPAINT: "Consumer Durables",
  TITAN: "Consumer Durables",
  TRENT: "Retail",
  DMART: "Retail",
  ZOMATO: "Consumer Tech",
  ETERNAL: "Consumer Tech",
  MARUTI: "Automobiles",
  TATAMOTORS: "Automobiles",
  "M&M": "Automobiles",
  BAJAJ_AUTO: "Automobiles",
  "BAJAJ-AUTO": "Automobiles",
  EICHERMOT: "Automobiles",
  HEROMOTOCO: "Automobiles",
  SUNPHARMA: "Pharma & Healthcare",
  DRREDDY: "Pharma & Healthcare",
  CIPLA: "Pharma & Healthcare",
  DIVISLAB: "Pharma & Healthcare",
  APOLLOHOSP: "Pharma & Healthcare",
  TATASTEEL: "Metals & Mining",
  JSWSTEEL: "Metals & Mining",
  HINDALCO: "Metals & Mining",
  COALINDIA: "Metals & Mining",
  NTPC: "Power & Utilities",
  POWERGRID: "Power & Utilities",
  TATAPOWER: "Power & Utilities",
  ONGC: "Oil & Gas",
  BPCL: "Oil & Gas",
  IOC: "Oil & Gas",
  ADANIENT: "Infrastructure",
  ADANIPORTS: "Infrastructure",
  HAL: "Defence & Aerospace",
  BEL: "Defence & Aerospace",
  IRCTC: "Transport & Logistics",
  INDIGO: "Transport & Logistics",
  NIFTYBEES: "Index ETF",
  JUNIORBEES: "Index ETF",
  GOLDBEES: "Gold ETF",
  BANKBEES: "Index ETF",
};

export function inferSector(symbol: string): { sector: string; source: "estimated" | "unclassified" } {
  const clean = symbol.trim().toUpperCase().replace(/-EQ$/, "").replace(/-BE$/, "");
  const match = KNOWN_SECTORS[clean];
  return match ? { sector: match, source: "estimated" } : { sector: "Unclassified", source: "unclassified" };
}

const PALETTE = ["#7466eb", "#27b48f", "#5fa9ef", "#f4a166", "#ef83aa", "#a58cf2", "#f5bd67", "#70ccb4", "#6366f1", "#94a3b8"];

export type AllocationSlice = { name: string; value: number; pct: number; color: string; estimated?: boolean };

export function computeAllocationByStock(holdings: EnrichedHolding[], maxSlices = 8): AllocationSlice[] {
  const total = holdings.reduce((s, h) => s + h.currentValue, 0);
  if (total <= 0) return [];
  const grouped = new Map<string, number>();
  for (const h of holdings) {
    grouped.set(h.symbol, (grouped.get(h.symbol) || 0) + h.currentValue);
  }
  const sorted = Array.from(grouped.entries()).sort((a, b) => b[1] - a[1]);
  const head = sorted.slice(0, maxSlices);
  const tailSum = sorted.slice(maxSlices).reduce((s, [, v]) => s + v, 0);
  if (tailSum > 0) head.push(["Others", tailSum]);
  return head.map(([name, value], i) => ({
    name,
    value: round2(value),
    pct: round2((value / total) * 100),
    color: PALETTE[i % PALETTE.length],
  }));
}

export function computeAllocationBySector(holdings: EnrichedHolding[]): AllocationSlice[] {
  const total = holdings.reduce((s, h) => s + h.currentValue, 0);
  if (total <= 0) return [];
  const grouped = new Map<string, { value: number; estimated: boolean }>();
  for (const h of holdings) {
    const label = h.sector || inferSector(h.symbol).sector;
    const isEst = h.sectorSource !== "broker";
    const cur = grouped.get(label) || { value: 0, estimated: isEst };
    cur.value += h.currentValue;
    cur.estimated = cur.estimated || isEst;
    grouped.set(label, cur);
  }
  return Array.from(grouped.entries())
    .sort((a, b) => b[1].value - a[1].value)
    .map(([name, { value, estimated }], i) => ({
      name,
      value: round2(value),
      pct: round2((value / total) * 100),
      color: PALETTE[i % PALETTE.length],
      estimated,
    }));
}

export function computeTopWorst(holdings: EnrichedHolding[], count = 5) {
  const valid = holdings.filter(h => h.investedValue > 0);
  const sorted = [...valid].sort((a, b) => b.unrealizedPnlPct - a.unrealizedPnlPct);
  return {
    top: sorted.slice(0, count),
    worst: [...sorted].reverse().slice(0, count),
  };
}

export function normalizeOrderStatus(raw: string): BrokerOrder["status"] {
  const s = String(raw || "").trim().toLowerCase();
  if (!s) return "unknown";
  if (s.includes("partial")) return "partially_filled";
  if (s === "complete" || s === "completed" || s === "traded" || s === "filled" || s === "executed" || s === "2") return "executed";
  if (s.includes("reject") || s === "5") return "rejected";
  if (s.includes("cancel") || s === "1" || s === "expired") return "cancelled";
  if (s === "open" || s === "pending" || s === "trigger pending" || s === "after market order req received" || s === "accepted" || s === "6" || s === "4" || s === "transit") return "accepted";
  if (s.includes("validation") || s.includes("put order") || s.includes("submit") || s.includes("req received")) return "submitted";
  return "unknown";
}

export function appendSnapshotHistory(
  previous: BrokerSnapshot["history"] | undefined,
  date: string,
  invested: number,
  value: number,
): NonNullable<BrokerSnapshot["history"]> {
  const day = date.slice(0, 10);
  const filtered = (previous || []).filter(p => p.date !== day);
  filtered.push({ date: day, invested: round2(invested), value: round2(value) });
  filtered.sort((a, b) => a.date.localeCompare(b.date));
  return filtered.slice(-365);
}

export type PerfPeriod = "1D" | "1W" | "1M" | "1Y";

export function aggregatePortfolioHistory(
  snapshots: BrokerSnapshot[],
  currentInvested: number,
  currentValue: number,
  dayPnl: number,
  period: PerfPeriod,
  now = new Date(),
): { label: string; date: string; value: number; invested: number; pnl: number }[] {
  const today = now.toISOString().slice(0, 10);
  if (period === "1D") {
    const prevVal = round2(currentValue - dayPnl);
    const yesterday = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
    return [
      { label: "Prev close", date: yesterday, value: prevVal, invested: round2(currentInvested), pnl: round2(prevVal - currentInvested) },
      { label: "Current", date: today, value: round2(currentValue), invested: round2(currentInvested), pnl: round2(currentValue - currentInvested) },
    ];
  }
  const daysBack = period === "1W" ? 7 : period === "1M" ? 31 : 365;
  const cutoff = new Date(now.getTime() - daysBack * 86_400_000).toISOString().slice(0, 10);
  const byDate = new Map<string, { invested: number; value: number }>();
  for (const snap of snapshots) {
    for (const pt of snap.history || []) {
      if (pt.date < cutoff) continue;
      const cur = byDate.get(pt.date) || { invested: 0, value: 0 };
      cur.invested += pt.invested;
      cur.value += pt.value;
      byDate.set(pt.date, cur);
    }
  }
  byDate.set(today, { invested: currentInvested, value: currentValue });
  return Array.from(byDate.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, v]) => ({
      date,
      label: new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", period === "1Y" ? { month: "short", year: "2-digit" } : { month: "short", day: "numeric" }),
      value: round2(v.value),
      invested: round2(v.invested),
      pnl: round2(v.value - v.invested),
    }));
}
