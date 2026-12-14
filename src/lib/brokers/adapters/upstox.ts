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
  type MutualFundHolding,
  type MutualFundSip,
  type OAuthCallbackParams,
  type QuoteTick,
  type StockHolding,
  type StoredBrokerConnection,
  type StreamAuthorization,
  type TokenExchangeResult,
} from "../types";

const BASE = "https://api.upstox.com";

function authHeader(conn: StoredBrokerConnection): Record<string, string> {
  if (!conn.accessToken) throw new BrokerApiError("upstox", "TOKEN_EXPIRED", "Upstox access token is missing. Please sign in again.");
  return { Authorization: `Bearer ${conn.accessToken}`, "Api-Version": "2.0" };
}

function rangeFrom(range: HistoryRange): { from: string; to: string; interval: string } {
  const to = new Date();
  const days = range === "1W" ? 7 : range === "1M" ? 32 : range === "3M" ? 95 : 366;
  const from = new Date(to.getTime() - days * 86_400_000);
  return {
    from: from.toISOString().slice(0, 10),
    to: to.toISOString().slice(0, 10),
    interval: range === "1Y" ? "week" : "day",
  };
}

export const upstoxAdapter: BrokerAdapter = {
  id: "upstox",
  meta: brokerMeta("upstox"),

  buildAuthUrl(conn, redirectUri, state) {
    if (!conn.apiKey) throw new BrokerApiError("upstox", "INVALID_CREDENTIALS", "Enter your Upstox API Key (client_id).");
    const params = new URLSearchParams({
      response_type: "code",
      client_id: conn.apiKey,
      redirect_uri: redirectUri,
      state,
    });
    return `${BASE}/v2/login/authorization/dialog?${params.toString()}`;
  },

  async exchangeCallback(conn, params: OAuthCallbackParams): Promise<TokenExchangeResult> {
    if (!params.code) throw new BrokerApiError("upstox", "INVALID_CREDENTIALS", "Missing authorization code from Upstox.");
    if (!conn.apiKey || !conn.apiSecret) throw new BrokerApiError("upstox", "INVALID_CREDENTIALS", "Upstox API Key and API Secret are required.");
    const body = new URLSearchParams({
      code: params.code,
      client_id: conn.apiKey,
      client_secret: conn.apiSecret,
      redirect_uri: params.redirectUri,
      grant_type: "authorization_code",
    });
    const res = await brokerFetch<Record<string, unknown>>("upstox", `${BASE}/v2/login/authorization/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Api-Version": "2.0" },
      body: body.toString(),
    });
    const token = str(res.access_token);
    if (!token) throw new BrokerApiError("upstox", "INVALID_CREDENTIALS", "Upstox did not return an access token.");
    return {
      accessToken: token,
      tokenExpiresAt: nextIstExpiry(3, 30),
      profile: {
        userId: str(res.user_id) || undefined,
        userName: str(res.user_name) || undefined,
        email: str(res.email) || undefined,
        exchanges: Array.isArray(res.exchanges) ? res.exchanges.map(String) : undefined,
      },
    };
  },

  async connectDirect(input: DirectLoginInput): Promise<TokenExchangeResult> {
    const token = str(input.accessToken);
    if (!token || token.length < 16) {
      throw new BrokerApiError("upstox", "INVALID_CREDENTIALS", "Paste a valid Upstox Access Token or Analytics Token.");
    }
    const profile = await upstoxAdapter.fetchProfile({
      brokerId: "upstox",
      accountKey: "verify",
      label: "Upstox",
      accessToken: token,
      status: "connected",
    });
    return { accessToken: token, profile };
  },

  async revokeSession(conn) {
    if (!conn.accessToken) return;
    await fetch(`${BASE}/v2/logout`, {
      method: "DELETE",
      headers: { Accept: "application/json", ...authHeader(conn) },
      signal: AbortSignal.timeout(5000),
    }).catch(() => undefined);
  },

  async fetchProfile(conn) {
    const res = await brokerFetch<{ data?: Record<string, unknown> }>("upstox", `${BASE}/v2/user/profile`, {
      headers: authHeader(conn),
    });
    const d = res.data || {};
    return {
      userId: str(d.user_id) || undefined,
      userName: str(d.user_name) || undefined,
      email: str(d.email) || undefined,
      exchanges: Array.isArray(d.exchanges) ? d.exchanges.map(String) : undefined,
    };
  },

  async fetchHoldings(conn, connectionId): Promise<StockHolding[]> {
    const res = await brokerFetch<{ data?: Record<string, unknown>[] }>("upstox", `${BASE}/v2/portfolio/long-term-holdings`, {
      headers: authHeader(conn),
    });
    const rows = Array.isArray(res.data) ? res.data : [];
    const now = new Date().toISOString();
    return rows.map((r): StockHolding => {
      const symbol = str(r.trading_symbol || r.tradingsymbol);
      const exchange = normalizeExchange(r.exchange);
      const isin = str(r.isin);
      const t1 = num(r.t1_quantity);
      const baseQty = num(r.quantity);
      const qty = baseQty + t1;
      const collateral = num(r.collateral_quantity);
      const pledged = collateral;
      const available = Math.max(0, baseQty - pledged);
      const sec = inferSector(symbol);
      const instrumentKey = str(r.instrument_token) || `${exchange}_EQ|${isin || symbol}`;
      return {
        key: `${connectionId}:${isin || `${exchange}:${symbol}`}`,
        connectionId,
        brokerId: "upstox",
        brokerLabel: conn.label,
        symbol,
        companyName: str(r.company_name) || symbol,
        exchange,
        isin,
        instrumentKey,
        instrumentToken: str(r.instrument_token) || undefined,
        sector: sec.sector,
        sectorSource: sec.source,
        quantity: qty,
        availableQuantity: available,
        t1Quantity: t1,
        pledgedQuantity: pledged,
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
      brokerFetch<{ data?: Record<string, unknown>[] }>("upstox", `${BASE}/v2/mf/holdings`, { headers }),
      brokerFetch<{ data?: Record<string, unknown>[] }>("upstox", `${BASE}/v2/mf/sips`, { headers }),
      brokerFetch<{ data?: Record<string, unknown>[] }>("upstox", `${BASE}/v2/mf/orders`, { headers }),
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
        const isin = str(r.instrument_key || r.isin);
        const folio = str(r.folio);
        holdings.push({
          key: `${connectionId}:mf:${isin || str(r.fund)}:${folio}`,
          connectionId,
          brokerId: "upstox",
          brokerLabel: conn.label,
          schemeName: str(r.fund) || isin,
          tradingSymbol: isin,
          isin,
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
        const sipId = str(r.sip_id || r.id);
        if (!sipId) continue;
        sips.push({
          key: `${connectionId}:sip:${sipId}`,
          connectionId,
          brokerId: "upstox",
          sipId,
          schemeName: str(r.fund || r.scheme_name || r.instrument_key),
          tradingSymbol: str(r.instrument_key || r.tradingsymbol),
          amount: round2(num(r.amount || r.instalment_amount)),
          frequency: str(r.frequency || "MONTHLY").toUpperCase(),
          status: str(r.status || "ACTIVE").toUpperCase(),
          nextInstalmentDate: str(r.next_instalment || r.next_instalment_date) || undefined,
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
          brokerId: "upstox",
          brokerLabel: conn.label,
          orderId,
          symbol: str(r.fund || r.instrument_key || r.tradingsymbol),
          exchange: "MF",
          side: str(r.transaction_type).toUpperCase() === "SELL" ? "SELL" : "BUY",
          orderType: "MF",
          product: str(r.purchase_type || "CNC"),
          quantity: num(r.quantity),
          filledQuantity: normalizeOrderStatus(rawStatus) === "executed" ? num(r.quantity) : 0,
          pendingQuantity: normalizeOrderStatus(rawStatus) === "executed" ? 0 : num(r.quantity),
          price: round2(num(r.amount || r.price)),
          averagePrice: round2(num(r.average_price || r.last_price)),
          status: normalizeOrderStatus(rawStatus),
          rawStatus,
          statusMessage: str(r.status_message) || undefined,
          placedAt: str(r.order_timestamp || r.exchange_timestamp) || new Date().toISOString(),
          isMutualFund: true,
        });
      }
    }
    return { holdings, sips, orders };
  },

  async fetchOrders(conn, connectionId): Promise<BrokerOrder[]> {
    const res = await brokerFetch<{ data?: Record<string, unknown>[] }>("upstox", `${BASE}/v2/order/retrieve-all`, {
      headers: authHeader(conn),
    });
    const rows = Array.isArray(res.data) ? res.data : [];
    return rows.map((r): BrokerOrder => {
      const orderId = str(r.order_id);
      const rawStatus = str(r.status);
      const qty = num(r.quantity);
      const filled = num(r.filled_quantity);
      const pending = num(r.pending_quantity, Math.max(0, qty - filled));
      return {
        key: `${connectionId}:ord:${orderId}`,
        connectionId,
        brokerId: "upstox",
        brokerLabel: conn.label,
        orderId,
        symbol: str(r.trading_symbol || r.tradingsymbol),
        exchange: normalizeExchange(r.exchange),
        side: str(r.transaction_type).toUpperCase() === "SELL" ? "SELL" : "BUY",
        orderType: str(r.order_type || "MARKET"),
        product: str(r.product || "D"),
        quantity: qty,
        filledQuantity: filled,
        pendingQuantity: pending,
        price: round2(num(r.price)),
        averagePrice: round2(num(r.average_price)),
        status: normalizeOrderStatus(rawStatus),
        rawStatus,
        statusMessage: str(r.status_message) || undefined,
        placedAt: str(r.order_timestamp) || new Date().toISOString(),
        updatedAt: str(r.exchange_timestamp) || undefined,
      };
    }).filter(o => o.orderId);
  },

  async fetchTrades(conn, connectionId): Promise<BrokerTrade[]> {
    const res = await brokerFetch<{ data?: Record<string, unknown>[] }>("upstox", `${BASE}/v2/order/trades/get-trades-for-day`, {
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
        brokerId: "upstox",
        brokerLabel: conn.label,
        tradeId,
        orderId: str(r.order_id),
        symbol: str(r.trading_symbol || r.tradingsymbol),
        exchange: normalizeExchange(r.exchange),
        side: str(r.transaction_type).toUpperCase() === "SELL" ? "SELL" : "BUY",
        quantity: qty,
        price: round2(price),
        value: round2(qty * price),
        executedAt: str(r.exchange_timestamp || r.order_timestamp) || new Date().toISOString(),
      };
    }).filter(t => t.tradeId);
  },

  async fetchQuotes(conn, holdings): Promise<QuoteTick[]> {
    const keys = Array.from(new Set(holdings.map(h => h.instrumentKey).filter(Boolean))).slice(0, 500);
    if (!keys.length) return [];
    const qs = encodeURIComponent(keys.join(","));
    const res = await brokerFetch<{ data?: Record<string, Record<string, unknown>> }>(
      "upstox",
      `${BASE}/v3/market-quote/ltp?instrument_key=${qs}`,
      { headers: { Authorization: `Bearer ${conn.accessToken}` } },
    );
    const now = new Date().toISOString();
    const out: QuoteTick[] = [];
    for (const [k, v] of Object.entries(res.data || {})) {
      const ltp = num(v.last_price);
      if (ltp <= 0) continue;
      const instKey = str(v.instrument_token) || k;
      const cp = num(v.cp || (v.ohlc as Record<string, unknown> | undefined)?.close);
      out.push({
        instrumentKey: instKey,
        ltp: round2(ltp),
        previousClose: cp > 0 ? round2(cp) : undefined,
        timestamp: now,
        source: "rest-quote",
      });
    }
    return out;
  },

  async fetchHistory(conn, holding, range): Promise<CandlePoint[]> {
    const { from, to, interval } = rangeFrom(range);
    const key = encodeURIComponent(holding.instrumentKey);
    const res = await brokerFetch<{ data?: { candles?: unknown[][] } }>(
      "upstox",
      `${BASE}/v2/historical-candle/${key}/${interval}/${to}/${from}`,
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
      .filter(c => c.date && c.close > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
  },

  async authorizeStream(conn, holdings): Promise<StreamAuthorization> {
    if (!conn.accessToken) throw new BrokerApiError("upstox", "TOKEN_EXPIRED", "Upstox access token missing.");
    const res = await brokerFetch<{ data?: { authorized_redirect_uri?: string } }>(
      "upstox",
      `${BASE}/v3/feed/market-data-feed/authorize`,
      { headers: { Authorization: `Bearer ${conn.accessToken}` } },
    );
    const wsUrl = str(res.data?.authorized_redirect_uri);
    if (!wsUrl.startsWith("wss://")) {
      throw new BrokerApiError("upstox", "BAD_RESPONSE", "Upstox did not return an authorized WebSocket URI.");
    }
    const instrumentKeys = Array.from(new Set(holdings.map(h => h.instrumentKey).filter(Boolean))).slice(0, 100);
    return {
      mode: "upstox-ws-v3",
      wsUrl,
      instrumentKeys,
      expiresNote: "Single-use Upstox Market Data Feed V3 URI. Your access token is never sent to the browser.",
    };
  },
};
