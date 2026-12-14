"use client";

import "./broker-portfolio.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AlertTriangle,
  ArrowDownUp,
  ArrowUpRight,
  BarChart3,
  Briefcase,
  Check,
  Info,
  Layers,
  Link2,
  Minus,
  PieChart as PieIcon,
  Radio,
  ReceiptText,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingDown,
  TrendingUp,
  WifiOff,
} from "lucide-react";
import { BROKER_CATALOG, brokerMeta, isBrokerId } from "@/lib/brokers/catalog";
import { buildDemoBrokerState, nextDemoTicks } from "@/lib/brokers/demo-data";
import {
  aggregatePortfolioHistory,
  applyTicks,
  computeAllocationBySector,
  computeAllocationByStock,
  computePortfolioSummary,
  computeTopWorst,
  enrichHolding,
  formatInr,
  formatPct,
  FRESHNESS_LABEL,
  isIndianMarketOpen,
  mergeSnapshots,
  pnlTone,
  type PerfPeriod,
} from "@/lib/brokers/pnl";
import { decodeUpstoxFeedV3 } from "@/lib/brokers/upstox-proto";
import type {
  BrokerConnectionPublic,
  BrokerId,
  BrokerSnapshot,
  EnrichedHolding,
  QuoteTick,
  StreamAuthorization,
} from "@/lib/brokers/types";
import { authHeaders } from "@/lib/supabase-browser";
import BrokerConnectModal from "./broker-connect-modal";
import { BrokerLogo } from "./broker-logos";
import BrokerStockDetail from "./broker-stock-detail";

type Props = {
  connected: boolean;
  say: (message: string) => void;
  onAddManualMf?: () => void;
  openConnectSignal?: number;
};

type SubTab = "holdings" | "analytics" | "transactions" | "mf" | "brokers";
type SortKey = "pnl" | "pnlPct" | "invested" | "current" | "dayPnl" | "symbol";

const compactInr = (v: number) => {
  const abs = Math.abs(v);
  if (abs >= 10_000_000) return `₹${(v / 10_000_000).toFixed(1)}Cr`;
  if (abs >= 100_000) return `₹${(v / 100_000).toFixed(1)}L`;
  if (abs >= 1_000) return `₹${Math.round(v / 1_000)}k`;
  return `₹${Math.round(v)}`;
};

export default function BrokerPortfolioWorkspace({ connected, say, onAddManualMf, openConnectSignal = 0 }: Props) {
  const [clock, setClock] = useState(() => new Date());
  const [loading, setLoading] = useState(connected);
  const [syncing, setSyncing] = useState(false);
  const [quoting, setQuoting] = useState(false);
  const [encryptionReady, setEncryptionReady] = useState(true);
  const [callbacks, setCallbacks] = useState<Record<string, string>>({});
  const [connections, setConnections] = useState<BrokerConnectionPublic[]>([]);
  const [snapshots, setSnapshots] = useState<BrokerSnapshot[]>([]);
  const [liveTicks, setLiveTicks] = useState<QuoteTick[]>([]);
  const [demoOverride, setDemoOverride] = useState(!connected);
  const [demoSeed] = useState(() => buildDemoBrokerState(new Date()));

  const [subTab, setSubTab] = useState<SubTab>("holdings");
  const [connectOpen, setConnectOpen] = useState(openConnectSignal > 0);
  const [connectBroker, setConnectBroker] = useState<BrokerId>("upstox");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  // Filters & sorting
  const [search, setSearch] = useState("");
  const [brokerFilter, setBrokerFilter] = useState("all");
  const [exchangeFilter, setExchangeFilter] = useState("all");
  const [pnlFilter, setPnlFilter] = useState<"all" | "profit" | "loss">("all");
  const [sortKey, setSortKey] = useState<SortKey>("current");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [txSide, setTxSide] = useState<"all" | "BUY" | "SELL">("all");
  const [txView, setTxView] = useState<"trades" | "orders">("trades");
  const [perfPeriod, setPerfPeriod] = useState<PerfPeriod>("1Y");

  // Live streaming state
  const [streamEnabled, setStreamEnabled] = useState(false);
  const [wsStatus, setWsStatus] = useState<"idle" | "connecting" | "live" | "reconnecting" | "quote-fallback" | "error">("idle");
  const [wsNote, setWsNote] = useState("");
  const wsRefs = useRef<WebSocket[]>([]);
  const reconnectTimer = useRef<number | null>(null);
  const demoStepRef = useRef(0);
  const lastSignalRef = useRef(openConnectSignal);

  const demoMode = !connected || demoOverride;
  const activeConnections = demoMode ? demoSeed.connections : connections;
  const activeSnapshots = demoMode ? demoSeed.snapshots : snapshots;

  // Respond to external "Connect Broker Account" button clicks from Investments header
  useEffect(() => {
    if (openConnectSignal !== lastSignalRef.current) {
      lastSignalRef.current = openConnectSignal;
      queueMicrotask(() => setConnectOpen(true));
    }
  }, [openConnectSignal]);

  // Gentle clock tick to keep freshness badges accurate (once per 30s)
  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const loadState = useCallback(async () => {
    if (!connected) {
      fetch("/api/brokers", { cache: "no-store" })
        .then(r => r.json())
        .then(d => { if (d.callbacks) setCallbacks(d.callbacks); if (typeof d.encryptionReady === "boolean") setEncryptionReady(d.encryptionReady); })
        .catch(() => undefined);
      return;
    }
    setLoading(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/brokers", { headers, cache: "no-store" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not load broker portfolio.");
      setEncryptionReady(Boolean(data.encryptionReady));
      setCallbacks(data.callbacks || {});
      setConnections(Array.isArray(data.connections) ? data.connections : []);
      setSnapshots(Array.isArray(data.snapshots) ? data.snapshots : []);
      if (Array.isArray(data.connections) && data.connections.length > 0) setDemoOverride(false);
    } catch (err) {
      say(err instanceof Error ? err.message : "Could not load broker accounts.");
    } finally {
      setLoading(false);
    }
  }, [connected, say]);

  const syncAccounts = useCallback(async (target?: { brokerId: BrokerId; accountKey?: string }) => {
    if (!connected) return say("Sign in to sync a real broker account.");
    setSyncing(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/brokers/sync", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(target || {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Sync failed.");
      setConnections(Array.isArray(data.connections) ? data.connections : []);
      setSnapshots(Array.isArray(data.snapshots) ? data.snapshots : []);
      setLiveTicks([]);
      setClock(new Date());
      setDemoOverride(false);
      const results = (data.results || {}) as Record<string, { ok: boolean; error?: string; code?: string }>;
      const okCount = Object.values(results).filter(r => r.ok).length;
      const failed = Object.entries(results).filter(([, r]) => !r.ok);
      if (failed.length === 0) {
        say(`Synced ${okCount} broker account${okCount === 1 ? "" : "s"} successfully.`);
      } else {
        const firstErr = failed[0][1];
        say(okCount > 0
          ? `Synced ${okCount} account(s); ${failed.length} failed (${firstErr.error || "error"}).`
          : `Sync failed: ${firstErr.error || "Check connection status."}`);
      }
    } catch (err) {
      say(err instanceof Error ? err.message : "Could not sync broker portfolio.");
    } finally {
      setSyncing(false);
    }
  }, [connected, say]);

  // Initial load + handle OAuth callback query parameters
  useEffect(() => {
    queueMicrotask(() => { void loadState(); });
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const connectedParam = params.get("broker_connected");
    const errorParam = params.get("broker_error");
    if (connectedParam || errorParam) {
      params.delete("broker_connected");
      params.delete("broker_error");
      const next = params.toString();
      window.history.replaceState(null, "", `${window.location.pathname}${next ? `?${next}` : ""}`);
      if (errorParam) {
        say(`Broker connection failed: ${errorParam}`);
      } else if (connectedParam && connected) {
        const [b, k] = connectedParam.split(":");
        if (isBrokerId(b)) {
          say(`${brokerMeta(b).shortName} authorized! Syncing your holdings…`);
          queueMicrotask(() => { void syncAccounts({ brokerId: b, accountKey: k || "primary" }); });
        }
      }
    }
  }, [connected, loadState, say, syncAccounts]);

  const refreshQuotesOnce = useCallback(async (connectionIds?: string[], notify = false) => {
    if (demoMode) {
      demoStepRef.current += 1;
      const merged = mergeSnapshots(demoSeed.snapshots);
      setLiveTicks(nextDemoTicks(merged.holdings, demoStepRef.current));
      setClock(new Date());
      if (notify) say("Sample prices refreshed.");
      return;
    }
    if (!connected) return;
    setQuoting(true);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/brokers/quotes", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(connectionIds ? { connectionIds } : {}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Quote refresh failed.");
      const incoming = (data.ticks || []) as QuoteTick[];
      if (incoming.length) {
        setLiveTicks(prev => {
          const map = new Map(prev.map(t => [t.instrumentKey, t]));
          for (const t of incoming) map.set(t.instrumentKey, t);
          return Array.from(map.values());
        });
        setClock(new Date());
      }
      if (notify) say(`Refreshed ${incoming.length} live quote${incoming.length === 1 ? "" : "s"}.`);
    } catch (err) {
      if (notify) say(err instanceof Error ? err.message : "Could not refresh quotes.");
    } finally {
      setQuoting(false);
    }
  }, [connected, demoMode, demoSeed.snapshots, say]);

  // Live streaming: real Upstox V3 WebSocket + throttled market-hours quote refresh for others (or demo ticks)
  useEffect(() => {
    const closeAll = () => {
      for (const ws of wsRefs.current) {
        try { ws.close(); } catch { /* ignore */ }
      }
      wsRefs.current = [];
      if (reconnectTimer.current) {
        window.clearTimeout(reconnectTimer.current);
        reconnectTimer.current = null;
      }
    };

    if (!streamEnabled) {
      closeAll();
      queueMicrotask(() => { setWsStatus("idle"); setWsNote(""); });
      return;
    }

    if (demoMode) {
      queueMicrotask(() => { setWsStatus("live"); setWsNote("Simulated sample feed (updates every 3s)"); });
      const id = window.setInterval(() => {
        if (document.visibilityState !== "visible") return;
        demoStepRef.current += 1;
        const merged = mergeSnapshots(demoSeed.snapshots);
        setLiveTicks(nextDemoTicks(merged.holdings, demoStepRef.current));
        setClock(new Date());
      }, 3000);
      return () => { window.clearInterval(id); };
    }

    if (!connected) return;
    let active = true;
    let attempt = 0;
    const quoteFallbackIds: string[] = [];
    let quoteTimer: number | null = null;

    const connectUpstox = async (conn: BrokerConnectionPublic) => {
      if (!active) return;
      try {
        const headers = await authHeaders();
        const res = await fetch("/api/brokers/stream", {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json" },
          body: JSON.stringify({ brokerId: conn.brokerId, accountKey: conn.accountKey }),
        });
        const data = await res.json();
        if (!active || !res.ok) throw new Error(data.error || "Stream authorization failed.");
        const stream = data.stream as StreamAuthorization;
        if (stream.mode !== "upstox-ws-v3") {
          quoteFallbackIds.push(conn.id);
          return;
        }
        if (!stream.instrumentKeys.length) return;
        const ws = new WebSocket(stream.wsUrl);
        ws.binaryType = "arraybuffer";
        wsRefs.current.push(ws);
        ws.onopen = () => {
          if (!active) return;
          attempt = 0;
          setWsStatus("live");
          setWsNote("Upstox Market Data Feed V3 WebSocket active");
          const sub = {
            guid: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
            method: "sub",
            data: { mode: "ltpc", instrumentKeys: stream.instrumentKeys },
          };
          ws.send(new TextEncoder().encode(JSON.stringify(sub)));
        };
        ws.onmessage = async event => {
          if (!active) return;
          try {
            const buf = event.data instanceof ArrayBuffer ? event.data : await (event.data as Blob).arrayBuffer();
            const decoded = decodeUpstoxFeedV3(buf);
            const entries = Object.entries(decoded.feeds);
            if (!entries.length) return;
            const ts = decoded.currentTs > 1_000_000_000_000 ? new Date(decoded.currentTs).toISOString() : new Date().toISOString();
            const ticks: QuoteTick[] = entries.map(([k, v]) => ({
              instrumentKey: k,
              ltp: v.ltp,
              previousClose: v.cp > 0 ? v.cp : undefined,
              timestamp: v.ltt > 1_000_000_000_000 ? new Date(v.ltt).toISOString() : ts,
              source: "websocket",
            }));
            setLiveTicks(prev => {
              const map = new Map(prev.map(t => [t.instrumentKey, t]));
              for (const t of ticks) map.set(t.instrumentKey, t);
              return Array.from(map.values());
            });
            setClock(new Date());
          } catch {
            /* ignore malformed frame */
          }
        };
        ws.onerror = () => { if (active) setWsStatus("reconnecting"); };
        ws.onclose = () => {
          if (!active || !streamEnabled) return;
          attempt += 1;
          if (attempt > 5) {
            setWsStatus("error");
            setWsNote("WebSocket disconnected. Use Refresh LTP or re-enable live stream.");
            return;
          }
          const delay = Math.min(30_000, 1000 * Math.pow(2, attempt));
          setWsStatus("reconnecting");
          setWsNote(`Reconnecting in ${Math.round(delay / 1000)}s…`);
          reconnectTimer.current = window.setTimeout(() => { void connectUpstox(conn); }, delay);
        };
      } catch (err) {
        if (!active) return;
        setWsStatus("error");
        setWsNote(err instanceof Error ? err.message : "Could not open WebSocket.");
      }
    };

    const start = async () => {
      setWsStatus("connecting");
      const liveConns = connections.filter(c => c.status === "connected");
      const upstoxConns = liveConns.filter(c => c.brokerId === "upstox");
      const otherConns = liveConns.filter(c => c.brokerId !== "upstox");
      for (const c of upstoxConns) await connectUpstox(c);
      for (const c of otherConns) quoteFallbackIds.push(c.id);
      if (!active) return;
      if (quoteFallbackIds.length > 0) {
        if (!upstoxConns.length) {
          setWsStatus("quote-fallback");
          setWsNote(isIndianMarketOpen()
            ? "Server-side quote refresh every 30s (tokens stay server-side)"
            : "Market closed — live polling paused to respect broker rate limits");
        }
        if (isIndianMarketOpen()) void refreshQuotesOnce(quoteFallbackIds, false);
        quoteTimer = window.setInterval(() => {
          if (document.visibilityState !== "visible" || !isIndianMarketOpen()) return;
          void refreshQuotesOnce(quoteFallbackIds, false);
        }, 30_000);
      } else if (!upstoxConns.length) {
        setWsStatus("idle");
        setWsNote("Connect a broker account first.");
      }
    };
    void start();

    return () => {
      active = false;
      closeAll();
      if (quoteTimer) window.clearInterval(quoteTimer);
    };
  }, [streamEnabled, demoMode, connected, connections, demoSeed.snapshots, refreshQuotesOnce]);

  // Derived normalized portfolio
  const merged = useMemo(() => mergeSnapshots(activeSnapshots), [activeSnapshots]);
  const tickedHoldings = useMemo(() => applyTicks(merged.holdings, liveTicks), [merged.holdings, liveTicks]);
  const enriched = useMemo(() => tickedHoldings.map(h => enrichHolding(h, clock)), [tickedHoldings, clock]);
  const summary = useMemo(
    () => computePortfolioSummary(enriched, merged.mutualFunds, merged.trades, activeSnapshots),
    [enriched, merged.mutualFunds, merged.trades, activeSnapshots],
  );

  const filteredHoldings = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = enriched.filter(h => {
      if (brokerFilter !== "all" && h.connectionId !== brokerFilter) return false;
      if (exchangeFilter !== "all" && h.exchange !== exchangeFilter) return false;
      if (pnlFilter === "profit" && h.unrealizedPnl <= 0.005) return false;
      if (pnlFilter === "loss" && h.unrealizedPnl >= -0.005) return false;
      if (q && !`${h.symbol} ${h.companyName} ${h.isin} ${h.sector || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const dir = sortDir === "asc" ? 1 : -1;
    return [...list].sort((a, b) => {
      if (sortKey === "symbol") return a.symbol.localeCompare(b.symbol) * dir;
      if (sortKey === "pnl") return (a.unrealizedPnl - b.unrealizedPnl) * dir;
      if (sortKey === "pnlPct") return (a.unrealizedPnlPct - b.unrealizedPnlPct) * dir;
      if (sortKey === "invested") return (a.investedValue - b.investedValue) * dir;
      if (sortKey === "dayPnl") return (a.dayPnl - b.dayPnl) * dir;
      return (a.currentValue - b.currentValue) * dir;
    });
  }, [enriched, search, brokerFilter, exchangeFilter, pnlFilter, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortDir(d => (d === "asc" ? "desc" : "asc"));
    else { setSortKey(key); setSortDir(key === "symbol" ? "asc" : "desc"); }
  };

  const stockAlloc = useMemo(() => computeAllocationByStock(enriched), [enriched]);
  const sectorAlloc = useMemo(() => computeAllocationBySector(enriched), [enriched]);
  const movers = useMemo(() => computeTopWorst(enriched, 5), [enriched]);
  const perfSeries = useMemo(
    () => aggregatePortfolioHistory(activeSnapshots, summary.totalInvested, summary.currentValue, summary.dayPnl, perfPeriod, clock),
    [activeSnapshots, summary.totalInvested, summary.currentValue, summary.dayPnl, perfPeriod, clock],
  );
  const perfDelta = perfSeries.length >= 2 ? perfSeries[perfSeries.length - 1].value - perfSeries[0].value : 0;
  const perfDeltaPct = perfSeries.length >= 2 && perfSeries[0].value > 0 ? (perfDelta / perfSeries[0].value) * 100 : 0;

  const selectedHolding: EnrichedHolding | null = selectedKey ? enriched.find(h => h.key === selectedKey) || null : null;
  const marketOpen = isIndianMarketOpen(clock);
  const expiredConns = activeConnections.filter(c => c.status === "token_expired");
  const unsupportedMfConns = activeConnections.filter(c => !brokerMeta(c.brokerId).capabilities.mutualFundHoldings);

  const equityOrders = merged.orders.filter(o => !o.isMutualFund && (txSide === "all" || o.side === txSide) && (brokerFilter === "all" || o.connectionId === brokerFilter));
  const mfOrders = merged.orders.filter(o => o.isMutualFund);
  const filteredTrades = merged.trades.filter(t => (txSide === "all" || t.side === txSide) && (brokerFilter === "all" || t.connectionId === brokerFilter));

  const tooltipStyle = {
    border: "1px solid var(--line)",
    borderRadius: 10,
    background: "var(--surface)",
    color: "var(--text)",
    fontSize: 12,
  };

  return (
    <div className="bp-root">
      {/* Toolbar */}
      <div className="bp-toolbar">
        <div className="bp-toolbar-left">
          <span className={`bp-pill ${marketOpen ? "live" : "closed"}`}>
            <span className={`bp-dot ${marketOpen ? "pulse" : ""}`} />
            NSE/BSE {marketOpen ? "Open" : "Closed"}
          </span>
          {demoMode && (
            <span className="bp-pill demo"><Sparkles size={11} /> Sample portfolio (sandbox)</span>
          )}
          {streamEnabled && (
            <span className={`bp-pill ${wsStatus === "live" ? "live" : wsStatus === "error" ? "danger" : "warn"}`} title={wsNote}>
              {wsStatus === "live" ? <Radio size={11} /> : wsStatus === "error" ? <WifiOff size={11} /> : <Activity size={11} />}
              {wsStatus === "live" ? (demoMode ? "Simulated live" : "Live WS") : wsStatus === "quote-fallback" ? "Auto quotes" : wsStatus === "reconnecting" ? "Reconnecting…" : wsStatus === "connecting" ? "Connecting…" : "Stream paused"}
            </span>
          )}
          {summary.lastUpdatedAt && (
            <span style={{ fontSize: 11, color: "var(--muted)" }}>
              Updated {new Date(summary.lastUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
            </span>
          )}
        </div>
        <div className="bp-toolbar-right">
          {connected && (
            <button type="button" className="outline-btn" onClick={() => setDemoOverride(v => !v)}>
              <Sparkles size={14} /> {demoMode ? "Exit sample" : "Preview sample"}
            </button>
          )}
          <button
            type="button"
            className={streamEnabled ? "primary-btn" : "outline-btn"}
            onClick={() => setStreamEnabled(v => !v)}
            disabled={!demoMode && !activeConnections.some(c => c.status === "connected")}
          >
            <Radio size={14} /> {streamEnabled ? "Stop live" : "Live P&L"}
          </button>
          <button type="button" className="outline-btn" disabled={quoting || (!demoMode && !activeConnections.some(c => c.status === "connected"))} onClick={() => refreshQuotesOnce(undefined, true)}>
            <RefreshCw size={14} className={quoting ? "bp-spin" : ""} /> Refresh LTP
          </button>
          {!demoMode && (
            <button type="button" className="outline-btn" disabled={syncing || !activeConnections.length} onClick={() => syncAccounts()}>
              <RefreshCw size={14} className={syncing ? "bp-spin" : ""} /> {syncing ? "Syncing…" : "Sync holdings"}
            </button>
          )}
          <button type="button" className="primary-btn" onClick={() => setConnectOpen(true)}>
            <Link2 size={15} /> Connect Broker Account
          </button>
        </div>
      </div>

      {/* Banners */}
      {demoMode && (
        <div className="bp-banner demo">
          <Info size={16} />
          <div>
            <strong>Viewing sample multi-broker data (Upstox + Zerodha).</strong> All figures are illustrative for testing the dashboard, live P&amp;L simulator, charts, order book, FIFO realized P&amp;L, and mutual funds. {connected ? "Click Connect Broker Account to link your real trading account." : "Sign in to your Supabase account to connect your real broker via official OAuth/API tokens."}
          </div>
        </div>
      )}
      {expiredConns.length > 0 && (
        <div className="bp-banner warn">
          <AlertTriangle size={16} />
          <div>
            <strong>Session expired for {expiredConns.map(c => c.label).join(", ")}.</strong> Indian broker tokens expire daily per SEBI/exchange rules. Re-authorize to refresh holdings and live prices. Your last synced snapshot remains visible below.
          </div>
          <div className="bp-banner-actions">
            <button type="button" className="outline-btn" onClick={() => { setConnectBroker(expiredConns[0].brokerId); setConnectOpen(true); }}>Re-authorize</button>
          </div>
        </div>
      )}
      {merged.warnings.length > 0 && (
        <div className="bp-banner warn">
          <AlertTriangle size={16} />
          <div><strong>Partial sync notice:</strong> {merged.warnings.join(" · ")}</div>
        </div>
      )}

      {loading && !demoMode ? (
        <div className="bp-empty"><RefreshCw size={24} className="bp-spin" /><p>Loading your connected broker portfolio…</p></div>
      ) : !activeConnections.length && !demoMode ? (
        <div className="bp-empty">
          <div style={{ display: "flex", gap: 8 }}>{BROKER_CATALOG.map(b => <BrokerLogo key={b.id} id={b.id} size={36} />)}</div>
          <h3>Connect your Indian stockbroker account</h3>
          <p>Automatically sync your NSE/BSE equity holdings, mutual funds, SIPs, order book, executed trades, and real-time profit/loss from Upstox, Zerodha Kite, Angel One, FYERS, or Dhan — strictly read-only, with credentials encrypted server-side.</p>
          <div className="bp-empty-actions">
            <button type="button" className="primary-btn" onClick={() => setConnectOpen(true)}><Link2 size={15} /> Connect Broker Account</button>
            <button type="button" className="outline-btn" onClick={() => setDemoOverride(true)}><Sparkles size={14} /> Try sample portfolio</button>
          </div>
        </div>
      ) : (
        <>
          {/* 6 Portfolio Summary Cards */}
          <section className="bp-kpi-grid" aria-label="Portfolio summary">
            <div className="bp-kpi">
              <small>Total invested</small>
              <strong>{formatInr(summary.totalInvested, 0)}</strong>
              <span>Equity cost basis (Qty × Avg)</span>
            </div>
            <div className="bp-kpi hero">
              <small>Current portfolio value</small>
              <strong>{formatInr(summary.currentValue, 0)}</strong>
              <span>{activeConnections.length} broker account{activeConnections.length === 1 ? "" : "s"}</span>
            </div>
            <div className="bp-kpi">
              <small>Overall profit / loss</small>
              <strong className={`bp-${pnlTone(summary.overallPnl)}`}>{formatInr(summary.overallPnl, 0, true)}</strong>
              <span>
                {summary.brokerReportedPnlTotal !== null
                  ? `Broker: ${formatInr(summary.brokerReportedPnlTotal, 0, true)}`
                  : "Unrealized equity P&L"}
              </span>
            </div>
            <div className="bp-kpi">
              <small>Overall P&amp;L %</small>
              <strong className={`bp-${pnlTone(summary.overallPnlPct)}`}>{formatPct(summary.overallPnlPct)}</strong>
              <span>{summary.realizedPnl !== 0 ? `Realized: ${formatInr(summary.realizedPnl, 0, true)}` : "Return on invested"}</span>
            </div>
            <div className="bp-kpi">
              <small>Today&apos;s profit / loss</small>
              <strong className={`bp-${pnlTone(summary.dayPnl)}`}>{formatInr(summary.dayPnl, 0, true)}</strong>
              <span className={`bp-${pnlTone(summary.dayPnlPct)}`}>{formatPct(summary.dayPnlPct)} vs prev close</span>
            </div>
            <div className="bp-kpi">
              <small>Stocks held</small>
              <strong>{summary.stocksCount}</strong>
              <span>
                <b className="bp-pos">{summary.profitableCount} up</b> · <b className="bp-neg">{summary.lossCount} down</b>
                {summary.unchangedCount > 0 ? ` · ${summary.unchangedCount} flat` : ""}
              </span>
            </div>
          </section>

          {summary.mfCount > 0 && (
            <div className="bp-combined">
              <div>
                <span className="bp-tag broker">Combined Equity + Mutual Funds</span>
                <span><small>Invested:</small> <b>{formatInr(summary.combinedInvested, 0)}</b></span>
                <span><small>Current:</small> <b>{formatInr(summary.combinedCurrentValue, 0)}</b></span>
                <span><small>Total P&amp;L:</small> <b className={`bp-${pnlTone(summary.combinedPnl)}`}>{formatInr(summary.combinedPnl, 0, true)} ({formatPct(summary.combinedPnlPct)})</b></span>
              </div>
              <small>{summary.stocksCount} stocks · {summary.mfCount} mutual fund scheme{summary.mfCount === 1 ? "" : "s"}</small>
            </div>
          )}

          {/* Sub-navigation */}
          <div className="bp-subtabs" role="tablist" aria-label="Broker portfolio sections">
            <button type="button" role="tab" aria-selected={subTab === "holdings"} className={subTab === "holdings" ? "on" : ""} onClick={() => setSubTab("holdings")}><Briefcase size={14} /> Holdings <em>{enriched.length}</em></button>
            <button type="button" role="tab" aria-selected={subTab === "analytics"} className={subTab === "analytics" ? "on" : ""} onClick={() => setSubTab("analytics")}><BarChart3 size={14} /> Analytics</button>
            <button type="button" role="tab" aria-selected={subTab === "transactions"} className={subTab === "transactions" ? "on" : ""} onClick={() => setSubTab("transactions")}><ReceiptText size={14} /> Orders &amp; Trades <em>{merged.trades.length + equityOrders.length}</em></button>
            <button type="button" role="tab" aria-selected={subTab === "mf"} className={subTab === "mf" ? "on" : ""} onClick={() => setSubTab("mf")}><Layers size={14} /> Mutual Funds <em>{merged.mutualFunds.length}</em></button>
            <button type="button" role="tab" aria-selected={subTab === "brokers"} className={subTab === "brokers" ? "on" : ""} onClick={() => setSubTab("brokers")}><Link2 size={14} /> Brokers &amp; Capabilities <em>{activeConnections.length}</em></button>
          </div>

          {/* 1. HOLDINGS TAB */}
          {subTab === "holdings" && (
            <section className="bp-panel">
              <div className="bp-panel-head">
                <div>
                  <h3>Stock holdings</h3>
                  <p>Click any stock for full position details, broker-reported vs calculated comparison, historical chart, and trades. Quantities &amp; avg prices are <span className="bp-tag broker">Broker-reported</span>; values &amp; P&amp;L are <span className="bp-tag calc">Locally calculated</span> from latest LTP.</p>
                </div>
              </div>
              <div className="bp-filters">
                <label className="bp-search">
                  <Search size={14} />
                  <input placeholder="Search symbol, company, ISIN, sector…" value={search} onChange={e => setSearch(e.target.value)} />
                </label>
                <select className="bp-select" aria-label="Filter by broker" value={brokerFilter} onChange={e => setBrokerFilter(e.target.value)}>
                  <option value="all">All brokers</option>
                  {activeConnections.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}
                </select>
                <select className="bp-select" aria-label="Filter by exchange" value={exchangeFilter} onChange={e => setExchangeFilter(e.target.value)}>
                  <option value="all">All exchanges</option>
                  <option value="NSE">NSE</option>
                  <option value="BSE">BSE</option>
                </select>
                <div className="bp-seg" role="group" aria-label="Filter by profit or loss">
                  <button type="button" className={pnlFilter === "all" ? "on" : ""} onClick={() => setPnlFilter("all")}>All</button>
                  <button type="button" className={pnlFilter === "profit" ? "on" : ""} onClick={() => setPnlFilter("profit")}>Profit</button>
                  <button type="button" className={pnlFilter === "loss" ? "on" : ""} onClick={() => setPnlFilter("loss")}>Loss</button>
                </div>
              </div>

              {filteredHoldings.length ? (
                <div className="bp-tablewrap">
                  <table className="bp-table">
                    <thead>
                      <tr>
                        <th><button type="button" onClick={() => toggleSort("symbol")}>Stock <ArrowDownUp size={11} /></button></th>
                        <th className="left">Exchange</th>
                        <th>Qty</th>
                        <th>Avg. Price</th>
                        <th>LTP</th>
                        <th><button type="button" onClick={() => toggleSort("invested")}>Invested <ArrowDownUp size={11} /></button></th>
                        <th><button type="button" onClick={() => toggleSort("current")}>Current Value <ArrowDownUp size={11} /></button></th>
                        <th><button type="button" onClick={() => toggleSort("pnl")}>P&amp;L <ArrowDownUp size={11} /></button></th>
                        <th><button type="button" onClick={() => toggleSort("pnlPct")}>P&amp;L % <ArrowDownUp size={11} /></button></th>
                        <th><button type="button" onClick={() => toggleSort("dayPnl")}>Day P&amp;L <ArrowDownUp size={11} /></button></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHoldings.map(h => {
                        const tone = pnlTone(h.unrealizedPnl);
                        const dTone = pnlTone(h.dayPnl);
                        return (
                          <tr key={h.key} className="clickable" onClick={() => setSelectedKey(h.key)}>
                            <td>
                              <div className="bp-stock-cell">
                                <BrokerLogo id={h.brokerId} size={28} />
                                <div>
                                  <strong>{h.symbol}</strong>
                                  <small>{h.companyName}{h.isin ? ` · ${h.isin}` : ""}</small>
                                </div>
                              </div>
                            </td>
                            <td className="left">
                              <span className={`bp-exch ${h.exchange.toLowerCase()}`}>{h.exchange}</span>
                              <span className="bp-sub">{brokerMeta(h.brokerId).shortName}</span>
                            </td>
                            <td>
                              <b>{h.quantity}</b>
                              {(h.t1Quantity > 0 || h.pledgedQuantity > 0) && (
                                <span className="bp-sub">
                                  {h.t1Quantity > 0 ? `T1: ${h.t1Quantity}` : ""}
                                  {h.t1Quantity > 0 && h.pledgedQuantity > 0 ? " · " : ""}
                                  {h.pledgedQuantity > 0 ? `Pledged: ${h.pledgedQuantity}` : ""}
                                </span>
                              )}
                            </td>
                            <td>{formatInr(h.averagePrice)}</td>
                            <td>
                              <b>{formatInr(h.lastPrice)}</b>
                              <div><span className={`bp-fresh ${h.freshness}`}>{FRESHNESS_LABEL[h.freshness]}</span></div>
                            </td>
                            <td>{formatInr(h.investedValue)}</td>
                            <td><b>{formatInr(h.currentValue)}</b></td>
                            <td className={`bp-${tone}`}><b>{formatInr(h.unrealizedPnl, 2, true)}</b></td>
                            <td className={`bp-${tone}`}><b>{formatPct(h.unrealizedPnlPct)}</b></td>
                            <td className={`bp-${dTone}`}>
                              {formatInr(h.dayPnl, 2, true)}
                              <span className={`bp-sub bp-${dTone}`}>{formatPct(h.dayPnlPct)}</span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="form-hint">No holdings match the current filters. {enriched.length === 0 ? "Click Sync holdings after connecting your broker." : ""}</p>
              )}
            </section>
          )}

          {/* 2. ANALYTICS TAB */}
          {subTab === "analytics" && (
            <>
              <section className="bp-panel">
                <div className="bp-panel-head">
                  <div>
                    <h3>Portfolio performance ({perfPeriod})</h3>
                    <p>
                      Change over period: <b className={`bp-${pnlTone(perfDelta)}`}>{formatInr(perfDelta, 0, true)} ({formatPct(perfDeltaPct)})</b>
                      {" · "}Built from your synced daily portfolio snapshots and current live valuation.
                    </p>
                  </div>
                  <div className="bp-seg" style={{ height: 32 }}>
                    {(["1D", "1W", "1M", "1Y"] as PerfPeriod[]).map(p => (
                      <button key={p} type="button" className={perfPeriod === p ? "on" : ""} onClick={() => setPerfPeriod(p)}>{p}</button>
                    ))}
                  </div>
                </div>
                <div className="bp-chart-box">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={perfSeries} margin={{ top: 8, right: 10, left: -6, bottom: 0 }}>
                      <defs>
                        <linearGradient id="bpValFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--purple)" stopOpacity={0.22} />
                          <stop offset="100%" stopColor="var(--purple)" stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                      <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} minTickGap={20} />
                      <YAxis tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} tickFormatter={v => compactInr(Number(v))} />
                      <Tooltip formatter={(v, name) => [formatInr(Number(v), 0), String(name)]} contentStyle={tooltipStyle} />
                      <Area type="monotone" dataKey="value" name="Portfolio value" stroke="var(--purple)" strokeWidth={2.6} fill="url(#bpValFill)" />
                      <Area type="monotone" dataKey="invested" name="Invested" stroke="#94a3b8" strokeWidth={1.8} strokeDasharray="4 4" fill="transparent" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>

              <div className="bp-grid2">
                <section className="bp-panel">
                  <div className="bp-panel-head">
                    <div><h3><PieIcon size={15} /> Allocation by stock</h3><p>Share of current equity market value.</p></div>
                  </div>
                  {stockAlloc.length ? (
                    <div className="bp-alloc-wrap">
                      <div style={{ height: 210 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={stockAlloc} dataKey="value" innerRadius={58} outerRadius={84} paddingAngle={2} stroke="none">
                              {stockAlloc.map((s, i) => <Cell key={i} fill={s.color} />)}
                            </Pie>
                            <Tooltip formatter={v => formatInr(Number(v), 0)} contentStyle={tooltipStyle} />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="bp-alloc-list">
                        {stockAlloc.map(s => (
                          <div className="bp-alloc-row" key={s.name}>
                            <span><i style={{ background: s.color }} /><em>{s.name}</em></span>
                            <b>{s.pct.toFixed(1)}%</b>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : <p className="form-hint">No equity holdings yet.</p>}
                </section>

                <section className="bp-panel">
                  <div className="bp-panel-head">
                    <div><h3><PieIcon size={15} /> Allocation by sector</h3><p>Most broker APIs omit sector; marked sectors are mapped from standard NSE/BSE classifications.</p></div>
                  </div>
                  {sectorAlloc.length ? (
                    <div className="bp-alloc-wrap">
                      <div style={{ height: 210 }}>
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie data={sectorAlloc} dataKey="value" innerRadius={58} outerRadius={84} paddingAngle={2} stroke="none">
                              {sectorAlloc.map((s, i) => <Cell key={i} fill={s.color} />)}
                            </Pie>
                            <Tooltip formatter={v => formatInr(Number(v), 0)} contentStyle={tooltipStyle} />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="bp-alloc-list">
                        {sectorAlloc.map(s => (
                          <div className="bp-alloc-row" key={s.name}>
                            <span><i style={{ background: s.color }} /><em>{s.name}</em></span>
                            <b>{s.pct.toFixed(1)}%</b>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : <p className="form-hint">No sector data yet.</p>}
                </section>
              </div>

              <div className="bp-grid2">
                <section className="bp-panel">
                  <div className="bp-panel-head"><div><h3><TrendingUp size={15} className="bp-pos" /> Top performing stocks</h3><p>Ranked by unrealized P&amp;L %.</p></div></div>
                  <div className="bp-movers">
                    {movers.top.map(h => (
                      <button key={h.key} type="button" className="bp-mover" onClick={() => setSelectedKey(h.key)}>
                        <div><strong>{h.symbol}</strong><small>{h.exchange} · {brokerMeta(h.brokerId).shortName} · {h.quantity} shares</small></div>
                        <div><strong className={`bp-${pnlTone(h.unrealizedPnlPct)}`}>{formatPct(h.unrealizedPnlPct)}</strong><small className={`bp-${pnlTone(h.unrealizedPnl)}`}>{formatInr(h.unrealizedPnl, 0, true)}</small></div>
                      </button>
                    ))}
                  </div>
                </section>
                <section className="bp-panel">
                  <div className="bp-panel-head"><div><h3><TrendingDown size={15} className="bp-neg" /> Worst performing stocks</h3><p>Lowest unrealized P&amp;L % in your portfolio.</p></div></div>
                  <div className="bp-movers">
                    {movers.worst.map(h => (
                      <button key={h.key} type="button" className="bp-mover" onClick={() => setSelectedKey(h.key)}>
                        <div><strong>{h.symbol}</strong><small>{h.exchange} · {brokerMeta(h.brokerId).shortName} · {h.quantity} shares</small></div>
                        <div><strong className={`bp-${pnlTone(h.unrealizedPnlPct)}`}>{formatPct(h.unrealizedPnlPct)}</strong><small className={`bp-${pnlTone(h.unrealizedPnl)}`}>{formatInr(h.unrealizedPnl, 0, true)}</small></div>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}

          {/* 3. ORDERS & TRADES TAB */}
          {subTab === "transactions" && (
            <section className="bp-panel">
              <div className="bp-panel-head">
                <div>
                  <h3>Orders &amp; executed trades</h3>
                  <p>Order requests are kept strictly separate from executed trades. Only filled rows in the Trade Book represent actual transactions. Note: most broker APIs expose same-day orders/trades; synced trades are retained across syncs without duplicates.</p>
                </div>
                <div className="bp-filters">
                  <div className="bp-seg">
                    <button type="button" className={txView === "trades" ? "on" : ""} onClick={() => setTxView("trades")}>Executed trades ({filteredTrades.length})</button>
                    <button type="button" className={txView === "orders" ? "on" : ""} onClick={() => setTxView("orders")}>Order book ({equityOrders.length})</button>
                  </div>
                  <div className="bp-seg">
                    <button type="button" className={txSide === "all" ? "on" : ""} onClick={() => setTxSide("all")}>All</button>
                    <button type="button" className={txSide === "BUY" ? "on" : ""} onClick={() => setTxSide("BUY")}>Buy</button>
                    <button type="button" className={txSide === "SELL" ? "on" : ""} onClick={() => setTxSide("SELL")}>Sell</button>
                  </div>
                </div>
              </div>

              {txView === "trades" ? (
                filteredTrades.length ? (
                  <div className="bp-tablewrap">
                    <table className="bp-table compact">
                      <thead>
                        <tr>
                          <th>Executed at</th>
                          <th className="left">Symbol</th>
                          <th className="left">Broker</th>
                          <th className="left">Side</th>
                          <th>Qty</th>
                          <th>Exec. price</th>
                          <th>Trade value</th>
                          <th>Brokerage &amp; charges</th>
                          <th>Realized P&amp;L</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTrades.map(t => (
                          <tr key={t.key}>
                            <td>{new Date(t.executedAt).toLocaleString()}</td>
                            <td className="left"><b>{t.symbol}</b> <span className={`bp-exch ${t.exchange.toLowerCase()}`}>{t.exchange}</span></td>
                            <td className="left">{brokerMeta(t.brokerId).shortName}</td>
                            <td className="left"><span className={`bp-side ${t.side.toLowerCase()}`}>{t.side}</span></td>
                            <td>{t.quantity}</td>
                            <td>{formatInr(t.price)}</td>
                            <td>{formatInr(t.value)}</td>
                            <td>{typeof t.brokerage === "number" || typeof t.taxesAndCharges === "number" ? formatInr((t.brokerage || 0) + (t.taxesAndCharges || 0)) : "—"}</td>
                            <td className={typeof t.realizedPnl === "number" ? `bp-${pnlTone(t.realizedPnl)}` : ""}>
                              {typeof t.realizedPnl === "number" ? `${formatInr(t.realizedPnl, 2, true)}${t.realizedPnlSource === "fifo-estimate" ? " (FIFO)" : ""}` : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="form-hint">No executed trades in the synced trade book yet.</p>
              ) : (
                equityOrders.length ? (
                  <div className="bp-tablewrap">
                    <table className="bp-table compact">
                      <thead>
                        <tr>
                          <th>Placed at</th>
                          <th className="left">Symbol</th>
                          <th className="left">Broker</th>
                          <th className="left">Side / Type</th>
                          <th>Qty</th>
                          <th>Filled / Pending</th>
                          <th>Order price</th>
                          <th>Avg. exec</th>
                          <th className="left">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {equityOrders.map(o => (
                          <tr key={o.key}>
                            <td>{new Date(o.placedAt).toLocaleString()}</td>
                            <td className="left"><b>{o.symbol}</b> <span className={`bp-exch ${o.exchange.toLowerCase()}`}>{o.exchange}</span></td>
                            <td className="left">{brokerMeta(o.brokerId).shortName}</td>
                            <td className="left"><span className={`bp-side ${o.side.toLowerCase()}`}>{o.side}</span> <span className="bp-sub" style={{ display: "inline" }}>{o.orderType} · {o.product}</span></td>
                            <td>{o.quantity}</td>
                            <td>{o.filledQuantity} / {o.pendingQuantity}</td>
                            <td>{formatInr(o.price)}</td>
                            <td>{o.averagePrice > 0 ? formatInr(o.averagePrice) : "—"}</td>
                            <td className="left" title={o.statusMessage || o.rawStatus}>
                              <span className={`bp-status ${o.status}`}>{o.status.replace("_", " ")}</span>
                              {o.statusMessage && <span className="bp-sub">{o.statusMessage}</span>}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="form-hint">No orders in the synced order book.</p>
              )}
            </section>
          )}

          {/* 4. MUTUAL FUNDS TAB */}
          {subTab === "mf" && (
            <>
              {unsupportedMfConns.length > 0 && (
                <div className="bp-banner warn">
                  <Info size={16} />
                  <div>
                    <strong>Mutual fund API not supported by {unsupportedMfConns.map(c => brokerMeta(c.brokerId).shortName).join(", ")}.</strong> Only Upstox and Zerodha Kite (Coin) expose official MF holdings &amp; SIP endpoints. For other brokers (or direct AMC folios), add them under <strong>My assets</strong> with their <strong>MFAPI.in</strong> scheme code for automatic daily NAV updates.
                  </div>
                  {onAddManualMf && <button type="button" className="outline-btn" onClick={onAddManualMf}>Add via MFAPI.in <ArrowUpRight size={13} /></button>}
                </div>
              )}

              <section className="bp-panel">
                <div className="bp-panel-head">
                  <div>
                    <h3>Mutual fund holdings</h3>
                    <p>Invested: <b>{formatInr(summary.mfInvested, 0)}</b> · Current: <b>{formatInr(summary.mfCurrentValue, 0)}</b> · P&amp;L: <b className={`bp-${pnlTone(summary.mfPnl)}`}>{formatInr(summary.mfPnl, 0, true)} ({formatPct(summary.mfPnlPct)})</b></p>
                  </div>
                </div>
                {merged.mutualFunds.length ? (
                  <div className="bp-tablewrap">
                    <table className="bp-table compact">
                      <thead>
                        <tr>
                          <th>Scheme</th>
                          <th className="left">Folio</th>
                          <th>Units</th>
                          <th>Avg. NAV</th>
                          <th>Current NAV</th>
                          <th>Invested</th>
                          <th>Current Value</th>
                          <th>P&amp;L</th>
                        </tr>
                      </thead>
                      <tbody>
                        {merged.mutualFunds.map(mf => {
                          const tone = pnlTone(mf.pnl);
                          return (
                            <tr key={mf.key}>
                              <td>
                                <div className="bp-stock-cell">
                                  <BrokerLogo id={mf.brokerId} size={26} />
                                  <div>
                                    <strong>{mf.schemeName}</strong>
                                    <small>{mf.isin}{mf.category ? ` · ${mf.category}` : ""}</small>
                                  </div>
                                </div>
                              </td>
                              <td className="left">{mf.folio || "—"}</td>
                              <td>{mf.units.toFixed(3)}</td>
                              <td>{formatInr(mf.averageNav)}</td>
                              <td>{formatInr(mf.currentNav)}{mf.navDate && <span className="bp-sub">{mf.navDate}</span>}</td>
                              <td>{formatInr(mf.investedValue)}</td>
                              <td><b>{formatInr(mf.currentValue)}</b></td>
                              <td className={`bp-${tone}`}><b>{formatInr(mf.pnl, 2, true)}</b><span className={`bp-sub bp-${tone}`}>{formatPct(mf.pnlPct)}</span></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="form-hint">No broker-synced mutual funds yet. Connect Upstox or Zerodha Coin, or track schemes manually via MFAPI.in under My assets.</p>}
              </section>

              {merged.mfSips.length > 0 && (
                <section className="bp-panel">
                  <div className="bp-panel-head"><div><h3>Active &amp; recent SIPs</h3><p>Retrieved from supported broker MF SIP APIs.</p></div></div>
                  <div className="bp-tablewrap">
                    <table className="bp-table compact">
                      <thead>
                        <tr>
                          <th>Scheme</th>
                          <th className="left">Broker</th>
                          <th>Amount</th>
                          <th className="left">Frequency</th>
                          <th className="left">Next instalment</th>
                          <th>Completed</th>
                          <th className="left">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {merged.mfSips.map(s => (
                          <tr key={s.key}>
                            <td><b>{s.schemeName}</b></td>
                            <td className="left">{brokerMeta(s.brokerId).shortName}</td>
                            <td><b>{formatInr(s.amount, 0)}</b></td>
                            <td className="left">{s.frequency}</td>
                            <td className="left">{s.nextInstalmentDate || "—"}</td>
                            <td>{s.instalmentsCompleted ?? "—"}</td>
                            <td className="left"><span className={`bp-status ${s.status === "ACTIVE" ? "executed" : "accepted"}`}>{s.status}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {mfOrders.length > 0 && (
                <section className="bp-panel">
                  <div className="bp-panel-head"><div><h3>Mutual fund orders</h3></div></div>
                  <div className="bp-tablewrap">
                    <table className="bp-table compact">
                      <thead><tr><th>Date</th><th className="left">Scheme</th><th className="left">Side</th><th>Amount / NAV</th><th className="left">Status</th></tr></thead>
                      <tbody>
                        {mfOrders.map(o => (
                          <tr key={o.key}>
                            <td>{new Date(o.placedAt).toLocaleString()}</td>
                            <td className="left">{o.symbol}</td>
                            <td className="left"><span className={`bp-side ${o.side.toLowerCase()}`}>{o.side}</span></td>
                            <td>{formatInr(o.price)}</td>
                            <td className="left"><span className={`bp-status ${o.status}`}>{o.status.replace("_", " ")}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </>
          )}

          {/* 5. BROKERS & CAPABILITIES TAB */}
          {subTab === "brokers" && (
            <>
              <section className="bp-panel">
                <div className="bp-panel-head">
                  <div><h3>Connected accounts</h3><p>Manage connection status, last sync time, re-authorization, and multiple accounts per broker.</p></div>
                  <button type="button" className="primary-btn" onClick={() => setConnectOpen(true)}><Link2 size={14} /> Add / manage broker</button>
                </div>
                <div className="bp-conn-list">
                  {activeConnections.map(c => {
                    const tone = c.status === "connected" ? "live" : c.status === "token_expired" ? "warn" : c.status === "error" ? "danger" : "closed";
                    return (
                      <div className="bp-conn-row" key={c.id}>
                        <BrokerLogo id={c.brokerId} size={36} />
                        <div className="bp-conn-main">
                          <strong>
                            {c.label}
                            <span className={`bp-pill ${tone}`}>{c.status.replace("_", " ")}</span>
                            {c.sandbox && <span className="bp-pill demo">Sandbox</span>}
                          </strong>
                          <small>
                            {c.profile?.userName ? `${c.profile.userName} · ` : ""}
                            {c.profile?.userId ? `ID ${c.profile.userId} · ` : ""}
                            {c.lastSyncedAt ? `Last synced ${new Date(c.lastSyncedAt).toLocaleString()}` : "Never synced"}
                            {c.tokenExpiresAt ? ` · Token expires ${new Date(c.tokenExpiresAt).toLocaleString()}` : ""}
                          </small>
                        </div>
                        {!demoMode && (
                          <div className="bp-conn-actions">
                            <button type="button" className="outline-btn" disabled={syncing} onClick={() => syncAccounts({ brokerId: c.brokerId, accountKey: c.accountKey })}>
                              <RefreshCw size={13} className={syncing ? "bp-spin" : ""} /> Sync
                            </button>
                            <button type="button" className="outline-btn" onClick={() => { setConnectBroker(c.brokerId); setConnectOpen(true); }}>Manage</button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="bp-panel">
                <div className="bp-panel-head"><div><h3>Official broker capability map</h3><p>Not all brokers expose identical APIs. Unsupported capabilities are handled gracefully without scraping or unofficial endpoints.</p></div></div>
                <div className="bp-tablewrap">
                  <table className="bp-table compact">
                    <thead>
                      <tr>
                        <th>Broker</th>
                        <th className="left">Auth</th>
                        <th>Equity</th>
                        <th>MF &amp; SIP</th>
                        <th>Orders/Trades</th>
                        <th>History</th>
                        <th>Live WS (Browser-safe)</th>
                        <th>Token refresh</th>
                        <th>Sandbox</th>
                      </tr>
                    </thead>
                    <tbody>
                      {BROKER_CATALOG.map(b => {
                        const yes = <span className="bp-cap-yes"><Check size={14} /></span>;
                        const no = <span className="bp-cap-no"><Minus size={13} /></span>;
                        return (
                          <tr key={b.id}>
                            <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><BrokerLogo id={b.id} size={22} /><b>{b.shortName}</b></div></td>
                            <td className="left">{b.authFlow === "token" ? "Access Token" : b.authFlow === "oauth_or_pin_totp" ? "OAuth / TOTP" : b.authFlow === "oauth_or_token" ? "OAuth / Token" : "OAuth 2.0"}</td>
                            <td>{b.capabilities.equityHoldings ? yes : no}</td>
                            <td>{b.capabilities.mutualFundHoldings ? yes : no}</td>
                            <td>{b.capabilities.orderBook && b.capabilities.tradeBook ? yes : no}</td>
                            <td>{b.capabilities.historicalCandles ? yes : no}</td>
                            <td>{b.capabilities.browserSafeWebSocket ? <span className="bp-cap-yes">V3 WS</span> : <span className="bp-cap-no">Server quotes</span>}</td>
                            <td>{b.capabilities.tokenRefresh ? yes : no}</td>
                            <td>{b.capabilities.sandbox ? yes : no}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </>
      )}

      <div className="bp-disclaimer">
        <ShieldCheck size={16} />
        <span>
          <strong>Read-only portfolio monitor:</strong> dailywise never places, modifies, or cancels trades, never stores passwords/MPINs/OTPs, and never sends broker API secrets or access tokens to the browser. Upstox live streaming uses a single-use authorized Market Data Feed V3 WebSocket URL; other brokers use throttled server-side quote snapshots so tokens stay strictly server-side. Corporate actions (splits/bonuses) rely on broker-adjusted average purchase prices; realized P&amp;L on synced sells uses FIFO estimation when broker P&amp;L is unavailable. All market data is strictly for your personal tracking in compliance with SEBI, NSE/BSE, and broker API terms.
        </span>
      </div>

      {connectOpen && (
        <BrokerConnectModal
          connected={connected}
          encryptionReady={encryptionReady}
          callbacks={callbacks}
          connections={activeConnections}
          initialBroker={connectBroker}
          onChanged={async opts => {
            await loadState();
            if (opts?.autoSync) await syncAccounts(opts.autoSync);
          }}
          onClose={() => setConnectOpen(false)}
          say={say}
        />
      )}

      {selectedHolding && (
        <BrokerStockDetail
          holding={selectedHolding}
          orders={merged.orders}
          trades={merged.trades}
          demoMode={demoMode}
          onClose={() => setSelectedKey(null)}
        />
      )}
    </div>
  );
}
