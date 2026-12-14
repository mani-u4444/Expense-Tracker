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
  type MutualFundHolding,
  type MutualFundSip,
  type OAuthCallbackParams,
  type QuoteTick,
  type StockHolding,
  type StoredBrokerConnection,
  type StreamAuthorization,
  type TokenExchangeResult,
} from "../types";

const BASE = "https://api.kite.trade";

function authHeader(conn: StoredBrokerConnection): Record<string, string> {
  if (!conn.apiKey || !conn.accessToken) {
    throw new BrokerApiError("zerodha", "TOKEN_EXPIRED", "Zerodha Kite session is missing. Please sign in again.");
  }
  return {
    "X-Kite-Version": "3",
    Authorization: `token ${conn.apiKey}:${conn.accessToken}`,
  };
}

function rangeWindow(range: HistoryRange) {
  const to = new Date();
  const days = range === "1W" ? 7 : range === "1M" ? 32 : range === "3M" ? 95 : 366;
  const from = new Date(to.getTime() - days * 86_400_000);
  const fmt = (d: Date) => `${d.toISOString().slice(0, 10)} 15:30:00`;
  return { from: `${from.toISOString().slice(0, 10)} 09:15:00`, to: fmt(to), interval: "day" };
}

export const zerodhaAdapter: BrokerAdapter = {
  id: "zerodha",
  meta: brokerMeta("zerodha"),

  buildAuthUrl(conn, _redirectUri, state) {
    if (!conn.apiKey) throw new BrokerApiError("zerodha", "INVALID_CREDENTIALS", "Enter your Kite Connect API Key.");
    const params = new URLSearchParams({
      v: "3",
      api_key: conn.apiKey,
      redirect_params: `state=${state}`,
    });
    return `https://kite.zerodha.com/connect/login?${params.toString()}`;
  },

  async exchangeCallback(conn, params: OAuthCallbackParams): Promise<TokenExchangeResult> {
    const requestToken = params.requestToken || params.code;
    if (!requestToken) throw new BrokerApiError("zerodha", "INVALID_CREDENTIALS", "Missing request_token from Zerodha login.");
    if (!conn.apiKey || !conn.apiSecret) throw new BrokerApiError("zerodha", "INVALID_CREDENTIALS", "Kite API Key and API Secret are required.");
    const checksum = createHash("sha256").update(`${conn.apiKey}${requestToken}${conn.apiSecret}`).digest("hex");
    const body = new URLSearchParams({ api_key: conn.apiKey, request_token: requestToken, checksum });
    const res = await brokerFetch<{ data?: Record<string, unknown> }>("zerodha", `${BASE}/session/token`, {
      method: "POST",
      headers: { "X-Kite-Version": "3", "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const d = res.data || {};
    const accessToken = str(d.access_token);
    if (!accessToken) throw new BrokerApiError("zerodha", "INVALID_CREDENTIALS", "Zerodha did not return an access token.");
    return {
      accessToken,
      refreshToken: str(d.refresh_token) || undefined,
      tokenExpiresAt: nextIstExpiry(6, 0),
      profile: {
        userId: str(d.user_id) || undefined,
        userName: str(d.user_name || d.user_shortname) || undefined,
        email: str(d.email) || undefined,
        exchanges: Array.isArray(d.exchanges) ? d.exchanges.map(String) : undefined,
      },
    };
  },

  async revokeSession(conn) {
    if (!conn.apiKey || !conn.accessToken) return;
    const qs = new URLSearchParams({ api_key: conn.apiKey, access_token: conn.accessToken });
    await fetch(`${BASE}/session/token?${qs.toString()}`, {
      method: "DELETE",
      headers: { "X-Kite-Version": "3" },
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
  },

  async fetchProfile(conn) {
    const res = await brokerFetch<{ data?: Record<string, unknown> }>("zerodha", `${BASE}/user/profile`, {
      headers: authHeader(conn),
    });
    const d = res.data || {};
    return {
      userId: str(d.user_id) || undefined,
      userName: str(d.user_name || d.user_shortname) || undefined,
      email: str(d.email) || undefined,
      exchanges: Array.isArray(d.exchanges) ? d.exchanges.map(String) : undefined,
    };
  },

  async fetchHoldings(conn, connectionId): Promise<StockHolding[]> {
    const res = await brokerFetch<{ data?: Record<string, unknown>[] }>("zerodha", `${BASE}/portfolio/holdings`, {
      headers: authHeader(conn),
    });
    const rows = Array.isArray(res.data) ? res.data : [];
    const now = new Date().toISOString();
    return rows.map((r): StockHolding => {
      const symbol = str(r.tradingsymbol);
      const exchange = normalizeExchange(r.exchange);
      const isin = str(r.isin);
      const t1 = num(r.t1_quantity);
      const baseQty = num(r.quantity);
      const collateral = num(r.collateral_quantity);
      const qty = baseQty + t1 + collateral;
      const available = num(r.authorised_quantity, baseQty);
      const sec = inferSector(symbol);
      return {
        key: `${connectionId}:${isin || `${exchange}:${symbol}`}`,
        connectionId,
        brokerId: "zerodha",
        brokerLabel: conn.label,
        symbol,
        companyName: symbol,
        exchange,
        isin,
        instrumentKey: `${exchange}:${symbol}`,
        instrumentToken: str(r.instrument_token) || undefined,
        sector: sec.sector,
        sectorSource: sec.source,
        quantity: qty,
        availableQuantity: Math.max(0, available),
        t1Quantity: t1,
        pledgedQuantity: collateral,
        collateralQuantity: collateral,
        averagePrice: round2(num(r.average_price)),
        lastPrice: round2(num(r.last_price)),
        previousClose: round2(num(r.close_price)),
        brokerReported: {
          pnl: r.pnl !== undefined ? round2(num(r.pnl)) : undefined,
          dayChange: r.day_change !== undefined ? round2(num(r.day_change)) : undefined,
          dayChangePct: r.day_change_percentage !== undefined ? round2(num(r.day_change_percentage)) : undefined,
        },
        priceUpdatedAt: now,
        priceSource: "broker-holding",
      };
    }).filter(h => h.symbol && h.quantity > 0);
  },

  async fetchMutualFunds(conn, connectionId) {
    const headers = authHeader(conn);
    const [hRes, sRes, oRes] = await Promise.allSettled([
      brokerFetch<{ data?: Record<string, unknown>[] }>("zerodha", `${BASE}/mf/holdings`, { headers }),
      brokerFetch<{ data?: Record<string, unknown>[] }>("zerodha", `${BASE}/mf/sips`, { headers }),
      brokerFetch<{ data?: Record<string, unknown>[] }>("zerodha", `${BASE}/mf/orders`, { headers }),
    ]);
    const holdings: MutualFundHolding[] = [];
    if (hRes.status === "fulfilled" && Array.isArray(hRes.value.data)) {
      for (const r of hRes.value.data) {
        const units = num(r.quantity);
        if (units <= 0) continue;
        const avg = num(r.average_price);
        const nav = num(r.last_price);
        const invested = round2(units * avg);
        const current = round2(units * nav);
        const pnl = round2(current - invested);
        const sym = str(r.tradingsymbol);
        const folio = str(r.folio);
        holdings.push({
          key: `${connectionId}:mf:${sym}:${folio}`,
          connectionId,
          brokerId: "zerodha",
          brokerLabel: conn.label,
          schemeName: str(r.fund) || sym,
          tradingSymbol: sym,
          isin: sym,
          folio,
          units: Math.round(units * 10_000) / 10_000,
          pledgedUnits: num(r.pledged_quantity),
          averageNav: round2(avg),
          currentNav: round2(nav),
          navDate: str(r.last_price_date) || undefined,
          investedValue: invested,
          currentValue: current,
          pnl,
          pnlPct: invested > 0 ? round2((pnl / invested) * 100) : 0,
          brokerReportedPnl: r.pnl !== undefined ? round2(num(r.pnl)) : undefined,
        });
      }
    }
    const sips: MutualFundSip[] = [];
    if (sRes.status === "fulfilled" && Array.isArray(sRes.value.data)) {
      for (const r of sRes.value.data) {
        const sipId = str(r.sip_id);
        if (!sipId) continue;
        sips.push({
          key: `${connectionId}:sip:${sipId}`,
          connectionId,
          brokerId: "zerodha",
          sipId,
          schemeName: str(r.fund || r.tradingsymbol),
          tradingSymbol: str(r.tradingsymbol),
          amount: round2(num(r.instalment_amount)),
          frequency: str(r.frequency || "MONTHLY").toUpperCase(),
          status: str(r.status || "ACTIVE").toUpperCase(),
          nextInstalmentDate: str(r.next_instalment) || undefined,
          instalmentsCompleted: r.completed_instalments !== undefined ? num(r.completed_instalments) : undefined,
        });
      }
    }
    const orders: BrokerOrder[] = [];
    if (oRes.status === "fulfilled" && Array.isArray(oRes.value.data)) {
      for (const r of oRes.value.data) {
        const orderId = str(r.order_id);
        if (!orderId) continue;
        const rawStatus = str(r.status);
        orders.push({
          key: `${connectionId}:mford:${orderId}`,
          connectionId,
          brokerId: "zerodha",
          brokerLabel: conn.label,
          orderId,
          symbol: str(r.fund || r.tradingsymbol),
          exchange: "MF",
          side: str(r.transaction_type).toUpperCase() === "SELL" ? "SELL" : "BUY",
          orderType: "MF",
          product: str(r.variety || "regular"),
          quantity: num(r.quantity),
          filledQuantity: normalizeOrderStatus(rawStatus) === "executed" ? num(r.quantity) : 0,
          pendingQuantity: normalizeOrderStatus(rawStatus) === "executed" ? 0 : num(r.quantity),
          price: round2(num(r.amount || r.price)),
          averagePrice: round2(num(r.average_price || r.last_price)),
          status: normalizeOrderStatus(rawStatus),
          rawStatus,
          statusMessage: str(r.status_message) || undefined,
          placedAt: str(r.order_timestamp) || new Date().toISOString(),
          isMutualFund: true,
        });
      }
    }
    return { holdings, sips, orders };
  },

  async fetchOrders(conn, connectionId): Promise<BrokerOrder[]> {
    const res = await brokerFetch<{ data?: Record<string, unknown>[] }>("zerodha", `${BASE}/orders`, {
      headers: authHeader(conn),
    });
    const rows = Array.isArray(res.data) ? res.data : [];
    return rows.map((r): BrokerOrder => {
      const orderId = str(r.order_id);
      const rawStatus = str(r.status);
      const qty = num(r.quantity);
      const filled = num(r.filled_quantity);
      return {
        key: `${connectionId}:ord:${orderId}`,
        connectionId,
        brokerId: "zerodha",
        brokerLabel: conn.label,
        orderId,
        symbol: str(r.tradingsymbol),
        exchange: normalizeExchange(r.exchange),
        side: str(r.transaction_type).toUpperCase() === "SELL" ? "SELL" : "BUY",
        orderType: str(r.order_type || "MARKET"),
        product: str(r.product || "CNC"),
        quantity: qty,
        filledQuantity: filled,
        pendingQuantity: num(r.pending_quantity, Math.max(0, qty - filled)),
        price: round2(num(r.price)),
        averagePrice: round2(num(r.average_price)),
        status: normalizeOrderStatus(rawStatus),
        rawStatus,
        statusMessage: str(r.status_message) || undefined,
        placedAt: str(r.order_timestamp) || new Date().toISOString(),
        updatedAt: str(r.exchange_update_timestamp || r.exchange_timestamp) || undefined,
      };
    }).filter(o => o.orderId);
  },

  async fetchTrades(conn, connectionId): Promise<BrokerTrade[]> {
    const res = await brokerFetch<{ data?: Record<string, unknown>[] }>("zerodha", `${BASE}/trades`, {
      headers: authHeader(conn),
    });
    const rows = Array.isArray(res.data) ? res.data : [];
    return rows.map((r): BrokerTrade => {
      const tradeId = str(r.trade_id);
      const qty = num(r.quantity);
      const price = num(r.average_price || r.price);
      return {
        key: `${connectionId}:trd:${tradeId}`,
        connectionId,
        brokerId: "zerodha",
        brokerLabel: conn.label,
        tradeId,
        orderId: str(r.order_id),
        symbol: str(r.tradingsymbol),
        exchange: normalizeExchange(r.exchange),
        side: str(r.transaction_type).toUpperCase() === "SELL" ? "SELL" : "BUY",
        quantity: qty,
        price: round2(price),
        value: round2(qty * price),
        executedAt: str(r.fill_timestamp || r.exchange_timestamp || r.order_timestamp) || new Date().toISOString(),
      };
    }).filter(t => t.tradeId);
  },

  async fetchQuotes(conn, holdings): Promise<QuoteTick[]> {
    const keys = Array.from(new Set(holdings.map(h => h.instrumentKey).filter(Boolean))).slice(0, 500);
    if (!keys.length) return [];
    const qs = keys.map(k => `i=${encodeURIComponent(k)}`).join("&");
    const res = await brokerFetch<{ data?: Record<string, Record<string, unknown>> }>("zerodha", `${BASE}/quote/ohlc?${qs}`, {
      headers: authHeader(conn),
    });
    const now = new Date().toISOString();
    const out: QuoteTick[] = [];
    for (const [k, v] of Object.entries(res.data || {})) {
      const ltp = num(v.last_price);
      if (ltp <= 0) continue;
      const close = num((v.ohlc as Record<string, unknown> | undefined)?.close);
      out.push({
        instrumentKey: k,
        ltp: round2(ltp),
        previousClose: close > 0 ? round2(close) : undefined,
        timestamp: now,
        source: "rest-quote",
      });
    }
    return out;
  },

  async fetchHistory(conn, holding, range): Promise<CandlePoint[]> {
    if (!holding.instrumentToken) {
      throw new BrokerApiError("zerodha", "UNSUPPORTED", "Instrument token missing for historical chart.");
    }
    const { from, to, interval } = rangeWindow(range);
    const qs = new URLSearchParams({ from, to });
    const res = await brokerFetch<{ data?: { candles?: unknown[][] } }>(
      "zerodha",
      `${BASE}/instruments/historical/${encodeURIComponent(holding.instrumentToken)}/${interval}?${qs.toString()}`,
      { headers: authHeader(conn) },
    );
    const candles = Array.isArray(res.data?.candles) ? res.data.candles : [];
    return candles
      .map(c => ({
        date: str(c[0]).slice(0, 10),
        open: round2(num(c[1])),
        high: round2(num(c[2])),
        low: round2(num(c[3])),
        close: round2(num(c[4])),
        volume: Math.round(num(c[5])),
      }))
      .filter(c => c.date && c.close > 0);
  },

  async authorizeStream(): Promise<StreamAuthorization> {
    return {
      mode: "quote-refresh",
      reason: "Kite Ticker WebSocket requires passing your access token directly to wss://ws.kite.trade. To keep your token strictly server-side, live updates use throttled server-side OHLC quotes during market hours.",
      recommendedIntervalSec: 30,
    };
  },
};
