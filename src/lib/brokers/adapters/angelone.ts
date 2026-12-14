import "server-only";
import { brokerMeta } from "../catalog";
import { inferSector, normalizeOrderStatus, round2 } from "../pnl";
import { brokerFetch, nextIstExpiry, normalizeExchange, num, str } from "../store";
import {
  BrokerApiError,
  type BrokerAdapter,
  type BrokerOrder,
  type BrokerTrade,
  type CandlePoint,
  type DirectLoginInput,
  type HistoryRange,
  type OAuthCallbackParams,
  type QuoteTick,
  type StockHolding,
  type StoredBrokerConnection,
  type StreamAuthorization,
  type TokenExchangeResult,
} from "../types";

const BASE = "https://apiconnect.angelone.in";

function smartHeaders(apiKey: string, jwt?: string): Record<string, string> {
  return {
    "Content-Type": "application/json",
    Accept: "application/json",
    "X-UserType": "USER",
    "X-SourceID": "WEB",
    "X-ClientLocalIP": "127.0.0.1",
    "X-ClientPublicIP": "127.0.0.1",
    "X-MACAddress": "00:00:00:00:00:00",
    "X-PrivateKey": apiKey,
    ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}),
  };
}

function requireAuth(conn: StoredBrokerConnection) {
  if (!conn.apiKey || !conn.accessToken) {
    throw new BrokerApiError("angelone", "TOKEN_EXPIRED", "Angel One session missing. Please reconnect.");
  }
  return smartHeaders(conn.apiKey, conn.accessToken);
}

function checkSmartStatus(res: Record<string, unknown>) {
  if (res.status === false || res.success === false) {
    const code = str(res.errorcode || res.errorCode);
    const msg = str(res.message) || "Angel One API error.";
    if (code === "AG8001" || code === "AG8002" || code === "AB1010" || /invalid token|expired/i.test(msg)) {
      throw new BrokerApiError("angelone", "TOKEN_EXPIRED", msg);
    }
    throw new BrokerApiError("angelone", "BAD_RESPONSE", msg);
  }
}

export const angelOneAdapter: BrokerAdapter = {
  id: "angelone",
  meta: brokerMeta("angelone"),

  buildAuthUrl(conn, redirectUri, state) {
    if (!conn.apiKey) throw new BrokerApiError("angelone", "INVALID_CREDENTIALS", "Enter your Angel One SmartAPI Key.");
    const params = new URLSearchParams({ api_key: conn.apiKey, redirect_url: redirectUri, state });
    return `https://smartapi.angelone.in/publisher-login?${params.toString()}`;
  },

  async exchangeCallback(conn, params: OAuthCallbackParams): Promise<TokenExchangeResult> {
    const jwt = params.authToken || params.code;
    if (!jwt) throw new BrokerApiError("angelone", "INVALID_CREDENTIALS", "Missing auth_token from Angel One redirect.");
    const tempConn: StoredBrokerConnection = { ...conn, accessToken: jwt, refreshToken: params.refreshToken, feedToken: params.feedToken };
    const profile = await angelOneAdapter.fetchProfile(tempConn).catch(() => ({ userId: conn.clientId }));
    return {
      accessToken: jwt,
      refreshToken: params.refreshToken,
      feedToken: params.feedToken,
      tokenExpiresAt: nextIstExpiry(0, 0),
      profile,
    };
  },

  /**
   * Direct MPIN + TOTP session creation via official SmartAPI `loginByPassword`.
   * NOTE: `pin` and `totp` are used ONLY for this single HTTPS request and NEVER stored.
   */
  async connectDirect(input: DirectLoginInput): Promise<TokenExchangeResult> {
    const apiKey = str(input.apiKey);
    const clientcode = str(input.clientId);
    const pin = str(input.pin);
    const totp = str(input.totp);
    if (!apiKey || !clientcode || !pin || !totp) {
      throw new BrokerApiError("angelone", "INVALID_CREDENTIALS", "API Key, Client Code, MPIN, and current 6-digit TOTP are required.");
    }
    const res = await brokerFetch<Record<string, unknown>>("angelone", `${BASE}/rest/auth/angelbroking/user/v1/loginByPassword`, {
      method: "POST",
      headers: smartHeaders(apiKey),
      body: JSON.stringify({ clientcode, password: pin, totp }),
    });
    checkSmartStatus(res);
    const d = (res.data || {}) as Record<string, unknown>;
    const jwt = str(d.jwtToken);
    if (!jwt) throw new BrokerApiError("angelone", "INVALID_CREDENTIALS", "Angel One did not return a session token.");
    const profile = await angelOneAdapter.fetchProfile({
      brokerId: "angelone",
      accountKey: "verify",
      label: "Angel One",
      apiKey,
      clientId: clientcode,
      accessToken: jwt,
      status: "connected",
    }).catch(() => ({ userId: clientcode }));
    return {
      accessToken: jwt,
      refreshToken: str(d.refreshToken) || undefined,
      feedToken: str(d.feedToken) || undefined,
      tokenExpiresAt: nextIstExpiry(0, 0),
      profile,
    };
  },

  async refreshSession(conn): Promise<TokenExchangeResult> {
    if (!conn.apiKey || !conn.refreshToken) {
      throw new BrokerApiError("angelone", "TOKEN_EXPIRED", "No refresh token available. Please sign in again.");
    }
    const res = await brokerFetch<Record<string, unknown>>("angelone", `${BASE}/rest/auth/angelbroking/jwt/v1/generateTokens`, {
      method: "POST",
      headers: smartHeaders(conn.apiKey, conn.accessToken),
      body: JSON.stringify({ refreshToken: conn.refreshToken }),
    });
    checkSmartStatus(res);
    const d = (res.data || {}) as Record<string, unknown>;
    const jwt = str(d.jwtToken);
    if (!jwt) throw new BrokerApiError("angelone", "TOKEN_EXPIRED", "Could not renew Angel One session.");
    return {
      accessToken: jwt,
      refreshToken: str(d.refreshToken) || conn.refreshToken,
      feedToken: str(d.feedToken) || conn.feedToken,
      tokenExpiresAt: nextIstExpiry(0, 0),
    };
  },

  async fetchProfile(conn) {
    const res = await brokerFetch<Record<string, unknown>>("angelone", `${BASE}/rest/secure/angelbroking/user/v1/getProfile`, {
      headers: requireAuth(conn),
    });
    checkSmartStatus(res);
    const d = (res.data || {}) as Record<string, unknown>;
    return {
      userId: str(d.clientcode) || conn.clientId,
      userName: str(d.name) || undefined,
      email: str(d.email) || undefined,
      exchanges: Array.isArray(d.exchanges) ? d.exchanges.map(String) : undefined,
    };
  },

  async fetchHoldings(conn, connectionId): Promise<StockHolding[]> {
    const res = await brokerFetch<Record<string, unknown>>("angelone", `${BASE}/rest/secure/angelbroking/portfolio/v1/getAllHolding`, {
      headers: requireAuth(conn),
    });
    checkSmartStatus(res);
    const data = (res.data || {}) as Record<string, unknown>;
    const rows = Array.isArray(data.holdings) ? (data.holdings as Record<string, unknown>[]) : Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
    const now = new Date().toISOString();
    return rows.map((r): StockHolding => {
      const rawSym = str(r.tradingsymbol);
      const symbol = rawSym.replace(/-EQ$/i, "");
      const exchange = normalizeExchange(r.exchange);
      const isin = str(r.isin);
      const t1 = num(r.t1quantity);
      const baseQty = num(r.quantity);
      const collateral = num(r.collateralquantity);
      const qty = num(r.realisedquantity, baseQty) + t1;
      const token = str(r.symboltoken);
      const sec = inferSector(symbol);
      return {
        key: `${connectionId}:${isin || `${exchange}:${symbol}`}`,
        connectionId,
        brokerId: "angelone",
        brokerLabel: conn.label,
        symbol,
        companyName: symbol,
        exchange,
        isin,
        instrumentKey: `${exchange}:${token || rawSym}`,
        instrumentToken: token || undefined,
        sector: sec.sector,
        sectorSource: sec.source,
        quantity: qty > 0 ? qty : baseQty,
        availableQuantity: Math.max(0, baseQty - collateral),
        t1Quantity: t1,
        pledgedQuantity: collateral,
        collateralQuantity: collateral,
        averagePrice: round2(num(r.averageprice)),
        lastPrice: round2(num(r.ltp)),
        previousClose: round2(num(r.close)),
        brokerReported: {
          pnl: r.profitandloss !== undefined ? round2(num(r.profitandloss)) : undefined,
        },
        priceUpdatedAt: now,
        priceSource: "broker-holding",
      };
    }).filter(h => h.symbol && h.quantity > 0);
  },

  async fetchOrders(conn, connectionId): Promise<BrokerOrder[]> {
    const res = await brokerFetch<Record<string, unknown>>("angelone", `${BASE}/rest/secure/angelbroking/order/v1/getOrderBook`, {
      headers: requireAuth(conn),
    });
    checkSmartStatus(res);
    const rows = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
    return rows.map((r): BrokerOrder => {
      const orderId = str(r.orderid);
      const rawStatus = str(r.orderstatus || r.status);
      const qty = num(r.quantity);
      const filled = num(r.filledshares);
      return {
        key: `${connectionId}:ord:${orderId}`,
        connectionId,
        brokerId: "angelone",
        brokerLabel: conn.label,
        orderId,
        symbol: str(r.tradingsymbol).replace(/-EQ$/i, ""),
        exchange: normalizeExchange(r.exchange),
        side: str(r.transactiontype).toUpperCase() === "SELL" ? "SELL" : "BUY",
        orderType: str(r.ordertype || "MARKET"),
        product: str(r.producttype || "DELIVERY"),
        quantity: qty,
        filledQuantity: filled,
        pendingQuantity: num(r.unfilledshares, Math.max(0, qty - filled)),
        price: round2(num(r.price)),
        averagePrice: round2(num(r.averageprice)),
        status: normalizeOrderStatus(rawStatus),
        rawStatus,
        statusMessage: str(r.text) || undefined,
        placedAt: str(r.updatetime || r.exchtime) || new Date().toISOString(),
      };
    }).filter(o => o.orderId);
  },

  async fetchTrades(conn, connectionId): Promise<BrokerTrade[]> {
    const res = await brokerFetch<Record<string, unknown>>("angelone", `${BASE}/rest/secure/angelbroking/order/v1/getTradeBook`, {
      headers: requireAuth(conn),
    });
    checkSmartStatus(res);
    const rows = Array.isArray(res.data) ? (res.data as Record<string, unknown>[]) : [];
    return rows.map((r): BrokerTrade => {
      const tradeId = str(r.fillid || r.tradeid || r.orderid);
      const qty = num(r.fillsize || r.quantity);
      const price = num(r.fillprice || r.price);
      return {
        key: `${connectionId}:trd:${tradeId}`,
        connectionId,
        brokerId: "angelone",
        brokerLabel: conn.label,
        tradeId,
        orderId: str(r.orderid),
        symbol: str(r.tradingsymbol).replace(/-EQ$/i, ""),
        exchange: normalizeExchange(r.exchange),
        side: str(r.transactiontype).toUpperCase() === "SELL" ? "SELL" : "BUY",
        quantity: qty,
        price: round2(price),
        value: round2(qty * price),
        executedAt: str(r.filltime) || new Date().toISOString(),
      };
    }).filter(t => t.tradeId);
  },

  async fetchQuotes(conn, holdings): Promise<QuoteTick[]> {
    const exchangeTokens: Record<string, string[]> = {};
    for (const h of holdings) {
      if (!h.instrumentToken || (h.exchange !== "NSE" && h.exchange !== "BSE")) continue;
      exchangeTokens[h.exchange] = exchangeTokens[h.exchange] || [];
      if (!exchangeTokens[h.exchange].includes(h.instrumentToken)) exchangeTokens[h.exchange].push(h.instrumentToken);
    }
    if (!Object.keys(exchangeTokens).length) return [];
    const res = await brokerFetch<Record<string, unknown>>("angelone", `${BASE}/rest/secure/angelbroking/market/v1/quote/`, {
      method: "POST",
      headers: requireAuth(conn),
      body: JSON.stringify({ mode: "OHLC", exchangeTokens }),
    });
    checkSmartStatus(res);
    const fetched = ((res.data as Record<string, unknown> | undefined)?.fetched || []) as Record<string, unknown>[];
    const now = new Date().toISOString();
    return fetched.map(row => {
      const ex = normalizeExchange(row.exchange);
      const token = str(row.symbolToken);
      const ltp = num(row.ltp);
      const close = num(row.close);
      return {
        instrumentKey: `${ex}:${token}`,
        symbol: str(row.tradingSymbol).replace(/-EQ$/i, ""),
        exchange: ex,
        ltp: round2(ltp),
        previousClose: close > 0 ? round2(close) : undefined,
        timestamp: now,
        source: "rest-quote" as const,
      };
    }).filter(t => t.ltp > 0);
  },

  async fetchHistory(conn, holding, range: HistoryRange): Promise<CandlePoint[]> {
    if (!holding.instrumentToken) throw new BrokerApiError("angelone", "UNSUPPORTED", "Missing symbol token for historical data.");
    const to = new Date();
    const days = range === "1W" ? 7 : range === "1M" ? 32 : range === "3M" ? 95 : 366;
    const from = new Date(to.getTime() - days * 86_400_000);
    const fmt = (d: Date, hm: string) => `${d.toISOString().slice(0, 10)} ${hm}`;
    const res = await brokerFetch<Record<string, unknown>>("angelone", `${BASE}/rest/secure/angelbroking/historical/v1/getCandleData`, {
      method: "POST",
      headers: requireAuth(conn),
      body: JSON.stringify({
        exchange: holding.exchange,
        symboltoken: holding.instrumentToken,
        interval: "ONE_DAY",
        fromdate: fmt(from, "09:15"),
        todate: fmt(to, "15:30"),
      }),
    });
    checkSmartStatus(res);
    const candles = Array.isArray(res.data) ? (res.data as unknown[][]) : [];
    return candles.map(c => ({
      date: str(c[0]).slice(0, 10),
      open: round2(num(c[1])),
      high: round2(num(c[2])),
      low: round2(num(c[3])),
      close: round2(num(c[4])),
      volume: Math.round(num(c[5])),
    })).filter(c => c.date && c.close > 0);
  },

  async authorizeStream(): Promise<StreamAuthorization> {
    return {
      mode: "quote-refresh",
      reason: "Angel One SmartStream WebSocket requires your auth & feed tokens. To keep credentials server-side, live updates use throttled server-side OHLC quotes during market hours.",
      recommendedIntervalSec: 30,
    };
  },
};
