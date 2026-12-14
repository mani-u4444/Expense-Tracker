/**
 * Shared types for the modular Multi-Broker Stock Portfolio Integration.
 * Safe to import from both server and client modules (no secrets or server-only APIs).
 */

export type BrokerId = "upstox" | "zerodha" | "angelone" | "fyers" | "dhan";

export type AuthFlowKind = "oauth" | "token" | "oauth_or_token" | "oauth_or_pin_totp";

export type Exchange = "NSE" | "BSE" | "NFO" | "BFO" | "MCX" | "CDS" | "MF" | "OTHER";

export type PriceFreshness = "live-ws" | "live-quote" | "delayed" | "market-closed" | "stale" | "unavailable";

export type OrderLifecycleStatus =
  | "submitted"
  | "accepted"
  | "partially_filled"
  | "executed"
  | "cancelled"
  | "rejected"
  | "unknown";

export type BrokerCapabilities = {
  equityHoldings: boolean;
  mutualFundHoldings: boolean;
  mutualFundSips: boolean;
  mutualFundOrders: boolean;
  orderBook: boolean;
  tradeBook: boolean;
  historicalTrades: boolean;
  realizedPnlReport: boolean;
  liveQuotesRest: boolean;
  liveWebSocket: boolean;
  /** True only when the broker offers a single-use authorized WS URL so the browser never sees the access token. */
  browserSafeWebSocket: boolean;
  historicalCandles: boolean;
  pledgedQuantity: boolean;
  t1Quantity: boolean;
  sectorData: boolean;
  sandbox: boolean;
  tokenRefresh: boolean;
  multipleAccounts: boolean;
};

export type BrokerMeta = {
  id: BrokerId;
  name: string;
  shortName: string;
  tagline: string;
  docsUrl: string;
  developerPortalUrl: string;
  color: string;
  accentBg: string;
  authFlow: AuthFlowKind;
  tokenExpiryNote: string;
  rateLimitNote: string;
  staticIpNote?: string;
  mfNote: string;
  wsNote: string;
  capabilities: BrokerCapabilities;
};

export type BrokerConnectionStatus =
  | "pending_oauth"
  | "connected"
  | "token_expired"
  | "error"
  | "disconnected";

/** Stored server-side ONLY, AES-256-GCM encrypted in `user_api_keys`. Never returned to the browser. */
export type StoredBrokerConnection = {
  brokerId: BrokerId;
  accountKey: string; // e.g. "primary" or short slug/uuid
  label: string;
  apiKey?: string;
  apiSecret?: string;
  clientId?: string;
  accessToken?: string;
  refreshToken?: string;
  feedToken?: string;
  sandbox?: boolean;
  status: BrokerConnectionStatus;
  connectedAt?: string;
  lastSyncedAt?: string;
  tokenExpiresAt?: string;
  lastError?: string;
  profile?: {
    userId?: string;
    userName?: string;
    email?: string;
    exchanges?: string[];
  };
};

/** Sanitized view safe to send to the browser. Zero secrets, zero tokens. */
export type BrokerConnectionPublic = {
  id: string; // `${brokerId}:${accountKey}`
  brokerId: BrokerId;
  accountKey: string;
  label: string;
  sandbox: boolean;
  status: BrokerConnectionStatus;
  hasApiKey: boolean;
  hasApiSecret: boolean;
  hasAccessToken: boolean;
  apiKeyHint?: string;
  clientIdHint?: string;
  connectedAt?: string;
  lastSyncedAt?: string;
  tokenExpiresAt?: string;
  lastError?: string;
  profile?: {
    userId?: string;
    userName?: string;
    email?: string;
    exchanges?: string[];
  };
};

export type StockHolding = {
  /** Stable dedupe key: `${connectionId}:${isin || exchange + ':' + symbol}` */
  key: string;
  connectionId: string;
  brokerId: BrokerId;
  brokerLabel: string;
  symbol: string;
  companyName: string;
  exchange: Exchange;
  isin: string;
  instrumentKey: string; // broker-specific identifier (e.g. NSE_EQ|INE002A01018, token, securityId)
  instrumentToken?: string;
  sector?: string;
  sectorSource?: "broker" | "estimated" | "unclassified";
  quantity: number; // total held (incl. T1 where applicable)
  availableQuantity: number;
  t1Quantity: number;
  pledgedQuantity: number;
  collateralQuantity: number;
  averagePrice: number; // broker-reported cost basis per share (adjusted for splits/bonuses by broker)
  lastPrice: number;
  previousClose: number;
  /** Broker-reported values preserved separately from locally calculated values. */
  brokerReported: {
    pnl?: number;
    dayChange?: number;
    dayChangePct?: number;
    investedValue?: number;
    currentValue?: number;
    realizedPnl?: number;
  };
  priceUpdatedAt: string;
  priceSource: "broker-holding" | "rest-quote" | "websocket" | "demo";
  corporateActionNote?: string;
};

export type EnrichedHolding = StockHolding & {
  investedValue: number;
  currentValue: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  dayPnl: number;
  dayPnlPct: number;
  freshness: PriceFreshness;
  /** Difference between locally calculated unrealized P&L and broker-reported P&L, if both exist. */
  pnlVariance: number | null;
};

export type MutualFundHolding = {
  key: string;
  connectionId: string;
  brokerId: BrokerId;
  brokerLabel: string;
  schemeName: string;
  tradingSymbol: string;
  isin: string;
  folio: string;
  amc?: string;
  category?: string;
  units: number;
  pledgedUnits: number;
  averageNav: number;
  currentNav: number;
  navDate?: string;
  investedValue: number;
  currentValue: number;
  pnl: number;
  pnlPct: number;
  brokerReportedPnl?: number;
};

export type MutualFundSip = {
  key: string;
  connectionId: string;
  brokerId: BrokerId;
  sipId: string;
  schemeName: string;
  tradingSymbol: string;
  amount: number;
  frequency: string;
  status: string;
  nextInstalmentDate?: string;
  instalmentsCompleted?: number;
};

export type BrokerOrder = {
  key: string;
  connectionId: string;
  brokerId: BrokerId;
  brokerLabel: string;
  orderId: string;
  symbol: string;
  exchange: Exchange;
  side: "BUY" | "SELL";
  orderType: string;
  product: string;
  quantity: number;
  filledQuantity: number;
  pendingQuantity: number;
  price: number;
  averagePrice: number;
  status: OrderLifecycleStatus;
  rawStatus: string;
  statusMessage?: string;
  placedAt: string;
  updatedAt?: string;
  isMutualFund?: boolean;
};

export type BrokerTrade = {
  key: string;
  connectionId: string;
  brokerId: BrokerId;
  brokerLabel: string;
  tradeId: string;
  orderId: string;
  symbol: string;
  exchange: Exchange;
  isin?: string;
  side: "BUY" | "SELL";
  quantity: number;
  price: number;
  value: number;
  brokerage?: number;
  taxesAndCharges?: number;
  executedAt: string;
  realizedPnl?: number;
  realizedPnlSource?: "broker" | "fifo-estimate";
};

export type CandlePoint = {
  date: string; // ISO date or timestamp
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type QuoteTick = {
  instrumentKey: string;
  symbol?: string;
  exchange?: Exchange;
  ltp: number;
  previousClose?: number;
  timestamp: string;
  source: "websocket" | "rest-quote" | "demo";
};

export type BrokerSnapshot = {
  connectionId: string;
  brokerId: BrokerId;
  brokerLabel: string;
  syncedAt: string;
  holdings: StockHolding[];
  mutualFunds: MutualFundHolding[];
  mfSips: MutualFundSip[];
  orders: BrokerOrder[];
  trades: BrokerTrade[];
  realizedPnlTotal?: number;
  warnings: string[];
  /** Compact history of past synced portfolio totals (max 90 points) for performance chart. */
  history?: { date: string; invested: number; value: number }[];
};

export type PortfolioSummary = {
  totalInvested: number;
  currentValue: number;
  overallPnl: number;
  overallPnlPct: number;
  dayPnl: number;
  dayPnlPct: number;
  stocksCount: number;
  profitableCount: number;
  lossCount: number;
  unchangedCount: number;
  mfInvested: number;
  mfCurrentValue: number;
  mfPnl: number;
  mfPnlPct: number;
  mfCount: number;
  combinedInvested: number;
  combinedCurrentValue: number;
  combinedPnl: number;
  combinedPnlPct: number;
  realizedPnl: number;
  brokerReportedPnlTotal: number | null;
  lastUpdatedAt: string | null;
};

export type BrokerErrorCode =
  | "TOKEN_EXPIRED"
  | "RATE_LIMITED"
  | "UNAVAILABLE"
  | "INVALID_CREDENTIALS"
  | "UNSUPPORTED"
  | "BAD_RESPONSE"
  | "CONFIG_MISSING";

export class BrokerApiError extends Error {
  readonly code: BrokerErrorCode;
  readonly brokerId: BrokerId;
  readonly status?: number;
  constructor(brokerId: BrokerId, code: BrokerErrorCode, message: string, status?: number) {
    super(message);
    this.name = "BrokerApiError";
    this.brokerId = brokerId;
    this.code = code;
    this.status = status;
  }
}

export type OAuthCallbackParams = {
  code?: string;
  requestToken?: string;
  authCode?: string;
  authToken?: string;
  feedToken?: string;
  refreshToken?: string;
  redirectUri: string;
};

export type TokenExchangeResult = {
  accessToken: string;
  refreshToken?: string;
  feedToken?: string;
  tokenExpiresAt?: string;
  profile?: StoredBrokerConnection["profile"];
};

export type DirectLoginInput = {
  apiKey?: string;
  apiSecret?: string;
  clientId?: string;
  accessToken?: string;
  /** Ephemeral only (e.g. Angel One MPIN) — NEVER persisted. */
  pin?: string;
  /** Ephemeral only (e.g. Angel One 6-digit TOTP) — NEVER persisted. */
  totp?: string;
  sandbox?: boolean;
};

export type HistoryRange = "1W" | "1M" | "3M" | "1Y";

export type StreamAuthorization =
  | { mode: "upstox-ws-v3"; wsUrl: string; instrumentKeys: string[]; expiresNote: string }
  | { mode: "quote-refresh"; reason: string; recommendedIntervalSec: number };

/** Server-side contract implemented by every broker adapter. */
export interface BrokerAdapter {
  readonly id: BrokerId;
  readonly meta: BrokerMeta;
  buildAuthUrl?(conn: StoredBrokerConnection, redirectUri: string, state: string): string;
  exchangeCallback?(conn: StoredBrokerConnection, params: OAuthCallbackParams): Promise<TokenExchangeResult>;
  connectDirect?(input: DirectLoginInput): Promise<TokenExchangeResult>;
  refreshSession?(conn: StoredBrokerConnection): Promise<TokenExchangeResult>;
  revokeSession?(conn: StoredBrokerConnection): Promise<void>;
  fetchProfile(conn: StoredBrokerConnection): Promise<NonNullable<StoredBrokerConnection["profile"]>>;
  fetchHoldings(conn: StoredBrokerConnection, connectionId: string): Promise<StockHolding[]>;
  fetchMutualFunds?(conn: StoredBrokerConnection, connectionId: string): Promise<{ holdings: MutualFundHolding[]; sips: MutualFundSip[]; orders: BrokerOrder[] }>;
  fetchOrders?(conn: StoredBrokerConnection, connectionId: string): Promise<BrokerOrder[]>;
  fetchTrades?(conn: StoredBrokerConnection, connectionId: string): Promise<BrokerTrade[]>;
  fetchQuotes?(conn: StoredBrokerConnection, holdings: StockHolding[]): Promise<QuoteTick[]>;
  fetchHistory?(conn: StoredBrokerConnection, holding: Pick<StockHolding, "symbol" | "exchange" | "instrumentKey" | "instrumentToken">, range: HistoryRange): Promise<CandlePoint[]>;
  authorizeStream?(conn: StoredBrokerConnection, holdings: StockHolding[]): Promise<StreamAuthorization>;
}
