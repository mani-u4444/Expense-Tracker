import "server-only";
import { createHash } from "node:crypto";
import { brokerMeta } from "../catalog";
import { inferSector, normalizeOrderStatus, round2 } from "../pnl";
import { brokerFetch, nextIstExpiry, normalizeExchange, num, str } from "../store";
import {
  BrokerApiError,
  type BrokerAdapter,
  type BrokerOrder,
  type BrokerTrade,
  type CandlePoint,
  type HistoryRange,
  type OAuthCallbackParams,
  type QuoteTick,
  type StockHolding,
  type StoredBrokerConnection,
  type StreamAuthorization,
  type TokenExchangeResult,
} from "../types";

const BASE = "https://api-t1.fyers.in";

function authHeader(conn: StoredBrokerConnection): Record<string, string> {
  if (!conn.apiKey || !conn.accessToken) {
    throw new BrokerApiError("fyers", "TOKEN_EXPIRED", "FYERS session missing. Please sign in again.");
  }
  return { Authorization: `${conn.apiKey}:${conn.accessToken}` };
}

function checkFyers(res: Record<string, unknown>) {
  if (res.s === "error") {
    const code = Number(res.code);
    const msg = str(res.message) || "FYERS API error.";
    if ([-8, -15, -16, -17].includes(code)) {
      throw new BrokerApiError("fyers", "TOKEN_EXPIRED", msg);
    }
    if (code === 429) throw new BrokerApiError("fyers", "RATE_LIMITED", msg);
    throw new BrokerApiError("fyers", "BAD_RESPONSE", msg);
  }
}

function parseFyersSymbol(raw: string): { exchange: ReturnType<typeof normalizeExchange>; symbol: string } {
  const [ex, rest] = raw.includes(":") ? raw.split(":") : ["NSE", raw];
  return { exchange: normalizeExchange(ex), symbol: (rest || raw).replace(/-EQ$/i, "") };
}

export const fyersAdapter: BrokerAdapter = {
  id: "fyers",
  meta: brokerMeta("fyers"),

  buildAuthUrl(conn, redirectUri, state) {
    if (!conn.apiKey) throw new BrokerApiError("fyers", "INVALID_CREDENTIALS", "Enter your FYERS App ID (client_id).");
    const params = new URLSearchParams({
      client_id: conn.apiKey,
      redirect_uri: redirectUri,
      response_type: "code",
      state,
    });
    return `${BASE}/api/v3/generate-authcode?${params.toString()}`;
  },

  async exchangeCallback(conn, params: OAuthCallbackParams): Promise<TokenExchangeResult> {
    const code = params.authCode || params.code;
    if (!code) throw new BrokerApiError("fyers", "INVALID_CREDENTIALS", "Missing auth_code from FYERS redirect.");
    if (!conn.apiKey || !conn.apiSecret) throw new BrokerApiError("fyers", "INVALID_CREDENTIALS", "FYERS App ID and Secret ID are required.");
    const appIdHash = createHash("sha256").update(`${conn.apiKey}:${conn.apiSecret}`).digest("hex");
    const res = await brokerFetch<Record<string, unknown>>("fyers", `${BASE}/api/v3/validate-authcode`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "authorization_code", appIdHash, code }),
    });
    checkFyers(res);
    const accessToken = str(res.access_token);
    if (!accessToken) throw new BrokerApiError("fyers", "INVALID_CREDENTIALS", "FYERS did not return an access token.");
    const profile = await fyersAdapter.fetchProfile({ ...conn, accessToken }).catch(() => ({}));
    return {
      accessToken,
      refreshToken: str(res.refresh_token) || undefined,
      tokenExpiresAt: nextIstExpiry(6, 30),
      profile,
    };
  },

  async fetchProfile(conn) {
    const res = await brokerFetch<Record<string, unknown>>("fyers", `${BASE}/api/v3/profile`, {
      headers: authHeader(conn),
    });
    checkFyers(res);
    const d = (res.data || {}) as Record<string, unknown>;
    return {
      userId: str(d.fy_id) || undefined,
      userName: str(d.name || d.display_name) || undefined,
      email: str(d.email_id) || undefined,
    };
  },

  async fetchHoldings(conn, connectionId): Promise<StockHolding[]> {
    const res = await brokerFetch<Record<string, unknown>>("fyers", `${BASE}/api/v3/holdings`, {
      headers: authHeader(conn),
    });
    checkFyers(res);
    const rows = Array.isArray(res.holdings) ? (res.holdings as Record<string, unknown>[]) : [];
    const now = new Date().toISOString();
    return rows.map((r): StockHolding => {
      const rawSym = str(r.symbol);
      const { exchange, symbol } = parseFyersSymbol(rawSym);
      const isin = str(r.isin);
      const qty = num(r.quantity);
      const collateral = num(r.collateralQuantity);
      const remaining = num(r.remainingQuantity, qty);
      const t1 = num(r.qty_t1);
      const sec = inferSector(symbol);
      return {
        key: `${connectionId}:${isin || `${exchange}:${symbol}`}`,
        connectionId,
        brokerId: "fyers",
        brokerLabel: conn.label,
        symbol,
        companyName: symbol,
        exchange,
        isin,
        instrumentKey: rawSym || `${exchange}:${symbol}-EQ`,
        instrumentToken: str(r.fyToken) || undefined,
        sector: sec.sector,
        sectorSource: sec.source,
        quantity: qty,
        availableQuantity: Math.max(0, remaining - collateral),
        t1Quantity: t1,
        pledgedQuantity: collateral,
        collateralQuantity: collateral,
        averagePrice: round2(num(r.costPrice)),
        lastPrice: round2(num(r.ltp)),
        previousClose: round2(num(r.prevClose || r.close)),
        brokerReported: {
          pnl: r.pl !== undefined ? round2(num(r.pl)) : undefined,
          currentValue: r.marketVal !== undefined ? round2(num(r.marketVal)) : undefined,
        },
        priceUpdatedAt: now,
        priceSource: "broker-holding",
      };
    }).filter(h => h.symbol && h.quantity > 0);
  },

  async fetchOrders(conn, connectionId): Promise<BrokerOrder[]> {
    const res = await brokerFetch<Record<string, unknown>>("fyers", `${BASE}/api/v3/orders`, {
      headers: authHeader(conn),
    });
    checkFyers(res);
    const rows = Array.isArray(res.orderBook) ? (res.orderBook as Record<string, unknown>[]) : [];
    const statusMap: Record<number, string> = { 1: "cancelled", 2: "traded", 3: "pending", 4: "transit", 5: "rejected", 6: "pending" };
    return rows.map((r): BrokerOrder => {
      const orderId = str(r.id);
      const { exchange, symbol } = parseFyersSymbol(str(r.symbol));
      const rawStatus = statusMap[Number(r.status)] || str(r.status);
      const qty = num(r.qty);
      const filled = num(r.filledQty);
      const status = filled > 0 && filled < qty ? "partially_filled" : normalizeOrderStatus(rawStatus);
      return {
        key: `${connectionId}:ord:${orderId}`,
        connectionId,
        brokerId: "fyers",
        brokerLabel: conn.label,
        orderId,
        symbol,
        exchange,
        side: Number(r.side) === -1 ? "SELL" : "BUY",
        orderType: String(r.type || "MARKET"),
        product: str(r.productType || "CNC"),
        quantity: qty,
        filledQuantity: filled,
        pendingQuantity: num(r.remainingQuantity, Math.max(0, qty - filled)),
        price: round2(num(r.limitPrice)),
        averagePrice: round2(num(r.tradedPrice)),
        status,
        rawStatus,
        statusMessage: str(r.message) || undefined,
        placedAt: str(r.orderDateTime) || new Date().toISOString(),
      };
    }).filter(o => o.orderId);
  },

  async fetchTrades(conn, connectionId): Promise<BrokerTrade[]> {
    const res = await brokerFetch<Record<string, unknown>>("fyers", `${BASE}/api/v3/tradebook`, {
      headers: authHeader(conn),
    });
    checkFyers(res);
    const rows = Array.isArray(res.tradeBook) ? (res.tradeBook as Record<string, unknown>[]) : [];
    return rows.map((r): BrokerTrade => {
      const tradeId = str(r.tradeNumber);
      const { exchange, symbol } = parseFyersSymbol(str(r.symbol));
      const qty = num(r.tradedQty);
      const price = num(r.tradePrice);
      return {
        key: `${connectionId}:trd:${tradeId}`,
        connectionId,
        brokerId: "fyers",
        brokerLabel: conn.label,
        tradeId,
        orderId: str(r.orderNumber),
        symbol,
        exchange,
        side: Number(r.side) === -1 ? "SELL" : "BUY",
        quantity: qty,
        price: round2(price),
        value: round2(num(r.tradeValue, qty * price)),
        executedAt: str(r.orderDateTime) || new Date().toISOString(),
      };
    }).filter(t => t.tradeId);
  },

  async fetchQuotes(conn, holdings): Promise<QuoteTick[]> {
    const symbols = Array.from(new Set(holdings.map(h => h.instrumentKey).filter(Boolean))).slice(0, 50);
    if (!symbols.length) return [];
    const res = await brokerFetch<Record<string, unknown>>(
      "fyers",
      `${BASE}/data/quotes?symbols=${encodeURIComponent(symbols.join(","))}`,
      { headers: authHeader(conn) },
    );
    checkFyers(res);
    const rows = Array.isArray(res.d) ? (res.d as Record<string, unknown>[]) : [];
    const now = new Date().toISOString();
    return rows.map(row => {
      const v = (row.v || {}) as Record<string, unknown>;
      const ltp = num(v.lp);
      const close = num(v.prev_close_price || v.open_price);
      return {
        instrumentKey: str(row.n || v.symbol),
        ltp: round2(ltp),
        previousClose: close > 0 ? round2(close) : undefined,
        timestamp: now,
        source: "rest-quote" as const,
      };
    }).filter(t => t.ltp > 0);
  },

  async fetchHistory(conn, holding, range: HistoryRange): Promise<CandlePoint[]> {
    const to = new Date();
    const days = range === "1W" ? 7 : range === "1M" ? 32 : range === "3M" ? 95 : 366;
    const from = new Date(to.getTime() - days * 86_400_000);
    const qs = new URLSearchParams({
      symbol: holding.instrumentKey,
      resolution: range === "1Y" ? "W" : "D",
      date_format: "1",
      range_from: from.toISOString().slice(0, 10),
      range_to: to.toISOString().slice(0, 10),
      cont_flag: "1",
    });
    const res = await brokerFetch<Record<string, unknown>>("fyers", `${BASE}/data/history?${qs.toString()}`, {
      headers: authHeader(conn),
    });
    checkFyers(res);
    const candles = Array.isArray(res.candles) ? (res.candles as unknown[][]) : [];
    return candles.map(c => ({
      date: new Date(num(c[0]) * 1000).toISOString().slice(0, 10),
      open: round2(num(c[1])),
      high: round2(num(c[2])),
      low: round2(num(c[3])),
      close: round2(num(c[4])),
      volume: Math.round(num(c[5])),
    })).filter(c => c.close > 0);
  },

  async authorizeStream(): Promise<StreamAuthorization> {
    return {
      mode: "quote-refresh",
      reason: "FYERS Data Socket requires your access token in the handshake. To keep your token server-side, live updates use throttled server-side quotes during market hours.",
      recommendedIntervalSec: 30,
    };
  },
};
