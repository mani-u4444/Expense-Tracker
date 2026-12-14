import "server-only";
import { brokerMeta } from "../catalog";
import { inferSector, normalizeOrderStatus, round2 } from "../pnl";
import { brokerFetch, normalizeExchange, num, str } from "../store";
import {
  BrokerApiError,
  type BrokerAdapter,
  type BrokerOrder,
  type BrokerTrade,
  type CandlePoint,
  type DirectLoginInput,
  type HistoryRange,
  type QuoteTick,
  type StockHolding,
  type StoredBrokerConnection,
  type StreamAuthorization,
  type TokenExchangeResult,
} from "../types";

const baseFor = (conn: Pick<StoredBrokerConnection, "sandbox">) =>
  conn.sandbox ? "https://sandbox.dhan.co/v2" : "https://api.dhan.co/v2";

function dhanHeaders(conn: StoredBrokerConnection): Record<string, string> {
  if (!conn.accessToken || !conn.clientId) {
    throw new BrokerApiError("dhan", "TOKEN_EXPIRED", "Dhan Client ID and Access Token are required.");
  }
  return {
    "Content-Type": "application/json",
    "access-token": conn.accessToken,
    "client-id": conn.clientId,
  };
}

export const dhanAdapter: BrokerAdapter = {
  id: "dhan",
  meta: brokerMeta("dhan"),

  async connectDirect(input: DirectLoginInput): Promise<TokenExchangeResult> {
    const clientId = str(input.clientId);
    const accessToken = str(input.accessToken);
    if (!clientId || !accessToken || accessToken.length < 16) {
      throw new BrokerApiError("dhan", "INVALID_CREDENTIALS", "Enter your Dhan Client ID and Access Token.");
    }
    const temp: StoredBrokerConnection = {
      brokerId: "dhan",
      accountKey: "verify",
      label: "Dhan",
      clientId,
      accessToken,
      sandbox: Boolean(input.sandbox),
      status: "connected",
    };
    const profile = await dhanAdapter.fetchProfile(temp).catch(async () => {
      // Fallback verification via /holdings if /profile is unavailable on sandbox
      await brokerFetch("dhan", `${baseFor(temp)}/holdings`, { headers: dhanHeaders(temp) });
      return { userId: clientId };
    });
    return { accessToken, profile };
  },

  async fetchProfile(conn) {
    const res = await brokerFetch<Record<string, unknown>>("dhan", `${baseFor(conn)}/profile`, {
      headers: dhanHeaders(conn),
    });
    return {
      userId: str(res.dhanClientId) || conn.clientId,
      userName: str(res.clientName || res.name) || undefined,
      email: str(res.email) || undefined,
      exchanges: Array.isArray(res.activeSegment) ? res.activeSegment.map(String) : undefined,
    };
  },

  async fetchHoldings(conn, connectionId): Promise<StockHolding[]> {
    const res = await brokerFetch<unknown>("dhan", `${baseFor(conn)}/holdings`, {
      headers: dhanHeaders(conn),
    });
    const rows = Array.isArray(res) ? (res as Record<string, unknown>[]) : [];
    const now = new Date().toISOString();
    const holdings: StockHolding[] = rows.map((r): StockHolding => {
      const symbol = str(r.tradingSymbol);
      const rawEx = str(r.exchange);
      const exchange = rawEx === "ALL" ? "NSE" : normalizeExchange(rawEx);
      const isin = str(r.isin);
      const secId = str(r.securityId);
      const qty = num(r.totalQty);
      const available = num(r.availableQty, qty);
      const t1 = num(r.t1Qty);
      const collateral = num(r.collateralQty);
      const avg = round2(num(r.avgCostPrice));
      const sec = inferSector(symbol);
      const seg = exchange === "BSE" ? "BSE_EQ" : "NSE_EQ";
      return {
        key: `${connectionId}:${isin || `${exchange}:${symbol}`}`,
        connectionId,
        brokerId: "dhan",
        brokerLabel: conn.label,
        symbol,
        companyName: symbol,
        exchange,
        isin,
        instrumentKey: `${seg}:${secId || symbol}`,
        instrumentToken: secId || undefined,
        sector: sec.sector,
        sectorSource: sec.source,
        quantity: qty,
        availableQuantity: Math.max(0, available),
        t1Quantity: t1,
        pledgedQuantity: collateral,
        collateralQuantity: collateral,
        averagePrice: avg,
        lastPrice: round2(num(r.lastTradedPrice, avg)),
        previousClose: 0,
        brokerReported: {},
        priceUpdatedAt: now,
        priceSource: "broker-holding",
      };
    }).filter(h => h.symbol && h.quantity > 0);

    // Dhan /holdings omits live LTP & prevClose — enrich with /marketfeed/ohlc when available.
    if (holdings.length) {
      const ticks = await dhanAdapter.fetchQuotes!(conn, holdings).catch(() => [] as QuoteTick[]);
      const map = new Map(ticks.map(t => [t.instrumentKey, t]));
      for (const h of holdings) {
        const t = map.get(h.instrumentKey);
        if (t) {
          h.lastPrice = t.ltp;
          if (t.previousClose) h.previousClose = t.previousClose;
          h.priceSource = "rest-quote";
        }
      }
    }
    return holdings;
  },

  async fetchOrders(conn, connectionId): Promise<BrokerOrder[]> {
    const res = await brokerFetch<unknown>("dhan", `${baseFor(conn)}/orders`, {
      headers: dhanHeaders(conn),
    });
    const rows = Array.isArray(res) ? (res as Record<string, unknown>[]) : [];
    return rows.map((r): BrokerOrder => {
      const orderId = str(r.orderId);
      const rawStatus = str(r.orderStatus);
      const qty = num(r.quantity);
      const filled = num(r.filledQty || r.filled_qty);
      return {
        key: `${connectionId}:ord:${orderId}`,
        connectionId,
        brokerId: "dhan",
        brokerLabel: conn.label,
        orderId,
        symbol: str(r.tradingSymbol),
        exchange: normalizeExchange(r.exchangeSegment),
        side: str(r.transactionType).toUpperCase() === "SELL" ? "SELL" : "BUY",
        orderType: str(r.orderType || "MARKET"),
        product: str(r.productType || "CNC"),
        quantity: qty,
        filledQuantity: filled,
        pendingQuantity: num(r.remainingQuantity, Math.max(0, qty - filled)),
        price: round2(num(r.price)),
        averagePrice: round2(num(r.averageTradedPrice)),
        status: normalizeOrderStatus(rawStatus),
        rawStatus,
        statusMessage: str(r.omsErrorDescription) || undefined,
        placedAt: str(r.createTime || r.exchangeTime) || new Date().toISOString(),
        updatedAt: str(r.updateTime) || undefined,
      };
    }).filter(o => o.orderId);
  },

  async fetchTrades(conn, connectionId): Promise<BrokerTrade[]> {
    const res = await brokerFetch<unknown>("dhan", `${baseFor(conn)}/trades`, {
      headers: dhanHeaders(conn),
    });
    const rows = Array.isArray(res) ? (res as Record<string, unknown>[]) : [];
    return rows.map((r): BrokerTrade => {
      const tradeId = str(r.exchangeTradeId || r.orderId);
      const qty = num(r.tradedQuantity);
      const price = num(r.tradedPrice);
      return {
        key: `${connectionId}:trd:${tradeId}`,
        connectionId,
        brokerId: "dhan",
        brokerLabel: conn.label,
        tradeId,
        orderId: str(r.orderId),
        symbol: str(r.tradingSymbol),
        exchange: normalizeExchange(r.exchangeSegment),
        side: str(r.transactionType).toUpperCase() === "SELL" ? "SELL" : "BUY",
        quantity: qty,
        price: round2(price),
        value: round2(qty * price),
        executedAt: str(r.exchangeTime || r.createTime) || new Date().toISOString(),
      };
    }).filter(t => t.tradeId);
  },

  async fetchQuotes(conn, holdings): Promise<QuoteTick[]> {
    const payload: Record<string, number[]> = {};
    for (const h of holdings) {
      const id = Number(h.instrumentToken);
      if (!Number.isInteger(id) || id <= 0) continue;
      const seg = h.exchange === "BSE" ? "BSE_EQ" : "NSE_EQ";
      payload[seg] = payload[seg] || [];
      if (!payload[seg].includes(id)) payload[seg].push(id);
    }
    if (!Object.keys(payload).length) return [];
    const res = await brokerFetch<{ data?: Record<string, Record<string, Record<string, unknown>>> }>(
      "dhan",
      `${baseFor(conn)}/marketfeed/ohlc`,
      { method: "POST", headers: dhanHeaders(conn), body: JSON.stringify(payload) },
    );
    const now = new Date().toISOString();
    const out: QuoteTick[] = [];
    for (const [seg, entries] of Object.entries(res.data || {})) {
      for (const [secId, row] of Object.entries(entries || {})) {
        const ltp = num(row.last_price);
        if (ltp <= 0) continue;
        const close = num((row.ohlc as Record<string, unknown> | undefined)?.close);
        out.push({
          instrumentKey: `${seg}:${secId}`,
          ltp: round2(ltp),
          previousClose: close > 0 ? round2(close) : undefined,
          timestamp: now,
          source: "rest-quote",
        });
      }
    }
    return out;
  },

  async fetchHistory(conn, holding, range: HistoryRange): Promise<CandlePoint[]> {
    if (!holding.instrumentToken) throw new BrokerApiError("dhan", "UNSUPPORTED", "Missing Dhan securityId for historical chart.");
    const to = new Date(Date.now() + 86_400_000); // non-inclusive in Dhan v2
    const days = range === "1W" ? 8 : range === "1M" ? 33 : range === "3M" ? 96 : 367;
    const from = new Date(to.getTime() - days * 86_400_000);
    const res = await brokerFetch<Record<string, unknown[]>>("dhan", `${baseFor(conn)}/charts/historical`, {
      method: "POST",
      headers: dhanHeaders(conn),
      body: JSON.stringify({
        securityId: holding.instrumentToken,
        exchangeSegment: holding.exchange === "BSE" ? "BSE_EQ" : "NSE_EQ",
        instrument: "EQUITY",
        expiryCode: 0,
        oi: false,
        fromDate: from.toISOString().slice(0, 10),
        toDate: to.toISOString().slice(0, 10),
      }),
    });
    const ts = Array.isArray(res.timestamp) ? res.timestamp : [];
    const open = Array.isArray(res.open) ? res.open : [];
    const high = Array.isArray(res.high) ? res.high : [];
    const low = Array.isArray(res.low) ? res.low : [];
    const close = Array.isArray(res.close) ? res.close : [];
    const vol = Array.isArray(res.volume) ? res.volume : [];
    const out: CandlePoint[] = [];
    for (let i = 0; i < ts.length; i++) {
      const c = num(close[i]);
      if (c <= 0) continue;
      out.push({
        date: new Date(num(ts[i]) * 1000).toISOString().slice(0, 10),
        open: round2(num(open[i])),
        high: round2(num(high[i])),
        low: round2(num(low[i])),
        close: round2(c),
        volume: Math.round(num(vol[i])),
      });
    }
    return out;
  },

  async authorizeStream(): Promise<StreamAuthorization> {
    return {
      mode: "quote-refresh",
      reason: "Dhan Live Market Feed requires your access token in the WebSocket URL. To keep your token server-side, live updates use throttled server-side OHLC quotes (requires active Dhan Data API plan).",
      recommendedIntervalSec: 30,
    };
  },
};
