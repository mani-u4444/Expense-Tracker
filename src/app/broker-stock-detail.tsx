"use client";

import { useEffect, useMemo, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Info, RefreshCw, X } from "lucide-react";
import { buildDemoCandles } from "@/lib/brokers/demo-data";
import { formatInr, formatPct, FRESHNESS_LABEL, pnlTone } from "@/lib/brokers/pnl";
import type { BrokerOrder, BrokerTrade, CandlePoint, EnrichedHolding, HistoryRange } from "@/lib/brokers/types";
import { authHeaders } from "@/lib/supabase-browser";
import { BrokerLogo } from "./broker-logos";

type Props = {
  holding: EnrichedHolding;
  orders: BrokerOrder[];
  trades: BrokerTrade[];
  demoMode: boolean;
  onClose: () => void;
};

const RANGES: HistoryRange[] = ["1W", "1M", "3M", "1Y"];

export default function BrokerStockDetail({ holding, orders, trades, demoMode, onClose }: Props) {
  const [range, setRange] = useState<HistoryRange>("3M");
  const [liveCandles, setLiveCandles] = useState<CandlePoint[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const demoCandles = useMemo(
    () => (demoMode ? buildDemoCandles(holding, range) : []),
    [demoMode, holding, range],
  );

  useEffect(() => {
    if (demoMode) return;
    let active = true;
    const [, accountKey = "primary"] = holding.connectionId.split(":");
    queueMicrotask(() => { if (active) { setLoading(true); setError(""); } });
    authHeaders()
      .then(headers => {
        const qs = new URLSearchParams({
          brokerId: holding.brokerId,
          accountKey,
          holdingKey: holding.key,
          range,
        });
        return fetch(`/api/brokers/history?${qs.toString()}`, { headers, cache: "no-store" });
      })
      .then(async res => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Could not load chart.");
        if (active) setLiveCandles(Array.isArray(data.candles) ? data.candles : []);
      })
      .catch(err => {
        if (active) { setLiveCandles([]); setError(err instanceof Error ? err.message : "Chart unavailable."); }
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [demoMode, holding.brokerId, holding.connectionId, holding.key, range]);

  const candles = demoMode ? demoCandles : liveCandles;
  const stockTrades = trades.filter(t => t.symbol === holding.symbol || (holding.isin && t.isin === holding.isin));
  const stockOrders = orders.filter(o => o.symbol === holding.symbol);
  const tone = pnlTone(holding.unrealizedPnl);
  const dayTone = pnlTone(holding.dayPnl);
  const chartColor = candles.length >= 2 && candles[candles.length - 1].close < candles[0].close ? "#d4534f" : "#27b48f";

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal-card bp-modal" role="dialog" aria-modal="true" aria-label={`${holding.symbol} details`}>
        <div className="modal-header">
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <BrokerLogo id={holding.brokerId} size={40} />
            <div>
              <span className="eyebrow">{holding.exchange} · {holding.isin || holding.instrumentKey} · {holding.brokerLabel}</span>
              <h2>{holding.symbol} <span style={{ fontWeight: 600, fontSize: 14, color: "var(--muted)" }}>{holding.companyName !== holding.symbol ? `— ${holding.companyName}` : ""}</span></h2>
            </div>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}><X size={21} /></button>
        </div>

        <div className="modal-body">
          <div className="bp-detail-kpis">
            <div className="bp-kpi">
              <small>LTP (Market Price)</small>
              <strong>{formatInr(holding.lastPrice)}</strong>
              <span className={`bp-fresh ${holding.freshness}`}>{FRESHNESS_LABEL[holding.freshness]} · Prev {formatInr(holding.previousClose)}</span>
            </div>
            <div className="bp-kpi">
              <small>Current Value</small>
              <strong>{formatInr(holding.currentValue)}</strong>
              <span>Invested {formatInr(holding.investedValue)}</span>
            </div>
            <div className="bp-kpi">
              <small>Unrealized P&amp;L</small>
              <strong className={`bp-${tone}`}>{formatInr(holding.unrealizedPnl, 2, true)}</strong>
              <span className={`bp-${tone}`}>{formatPct(holding.unrealizedPnlPct)}</span>
            </div>
            <div className="bp-kpi">
              <small>Day&apos;s P&amp;L</small>
              <strong className={`bp-${dayTone}`}>{formatInr(holding.dayPnl, 2, true)}</strong>
              <span className={`bp-${dayTone}`}>{formatPct(holding.dayPnlPct)} vs prev close</span>
            </div>
          </div>

          {holding.corporateActionNote && (
            <div className="bp-banner demo">
              <Info size={16} />
              <div><strong>Corporate action note:</strong> {holding.corporateActionNote}</div>
            </div>
          )}

          {/* Historical price chart */}
          <section className="bp-panel" style={{ padding: 15 }}>
            <div className="bp-panel-head">
              <div>
                <h3>Historical price chart</h3>
                <p>{demoMode ? "Simulated sample OHLC curve for preview." : `Fetched directly from ${holding.brokerLabel} historical candle API.`}</p>
              </div>
              <div className="bp-seg" style={{ height: 32 }}>
                {RANGES.map(r => (
                  <button key={r} type="button" className={range === r ? "on" : ""} onClick={() => setRange(r)}>{r}</button>
                ))}
              </div>
            </div>
            {loading ? (
              <div style={{ height: 220, display: "grid", placeItems: "center", color: "var(--muted)", fontSize: 12 }}>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><RefreshCw size={15} className="bp-spin" /> Loading candles…</span>
              </div>
            ) : error ? (
              <div className="bp-banner warn"><Info size={15} /><div>{error}</div></div>
            ) : candles.length >= 2 ? (
              <div className="bp-chart-box" style={{ height: 230 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={candles} margin={{ top: 8, right: 10, left: -8, bottom: 0 }}>
                    <defs>
                      <linearGradient id="bpStockFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={chartColor} stopOpacity={0.22} />
                        <stop offset="100%" stopColor={chartColor} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                    <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 10.5 }} tickFormatter={d => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric" })} minTickGap={24} />
                    <YAxis domain={["auto", "auto"]} tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 10.5 }} tickFormatter={v => `₹${Math.round(Number(v))}`} />
                    <Tooltip formatter={v => [formatInr(Number(v)), "Close"]} contentStyle={{ border: "1px solid var(--line)", borderRadius: 10, background: "var(--surface)", color: "var(--text)", fontSize: 12 }} />
                    <Area type="monotone" dataKey="close" stroke={chartColor} strokeWidth={2.4} fill="url(#bpStockFill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="form-hint">No historical candles returned for this range.</p>
            )}
          </section>

          {/* Breakdown: position + broker-reported vs calculated */}
          <div className="bp-grid2">
            <div className="bp-kv">
              <h4>Position &amp; quantities <span className="bp-tag broker">Broker-reported</span></h4>
              <div><span>Total quantity held</span><b>{holding.quantity}</b></div>
              <div><span>Available (free) qty</span><b>{holding.availableQuantity}</b></div>
              <div><span>T1 (unsettled) qty</span><b>{holding.t1Quantity}</b></div>
              <div><span>Pledged / collateral qty</span><b>{holding.pledgedQuantity}</b></div>
              <div><span>Average purchase price</span><b>{formatInr(holding.averagePrice)}</b></div>
              <div><span>Sector</span><b>{holding.sector || "Unclassified"}{holding.sectorSource === "estimated" ? " (est.)" : ""}</b></div>
              <div><span>Instrument ID</span><b style={{ fontSize: 11 }}>{holding.instrumentKey}</b></div>
            </div>
            <div className="bp-kv">
              <h4>Valuation check <span className="bp-tag calc">Locally calculated</span></h4>
              <div><span>Invested (Qty × Avg)</span><b>{formatInr(holding.investedValue)}</b></div>
              <div><span>Current value (Qty × LTP)</span><b>{formatInr(holding.currentValue)}</b></div>
              <div><span>Calculated unrealized P&amp;L</span><b className={`bp-${tone}`}>{formatInr(holding.unrealizedPnl, 2, true)}</b></div>
              <div><span>Broker-reported P&amp;L</span><b>{typeof holding.brokerReported.pnl === "number" ? formatInr(holding.brokerReported.pnl, 2, true) : "Not provided"}</b></div>
              {holding.pnlVariance !== null && (
                <div><span>Variance (live tick / rounding)</span><b>{formatInr(holding.pnlVariance, 2, true)}</b></div>
              )}
              <div><span>Price updated</span><b>{new Date(holding.priceUpdatedAt).toLocaleString()}</b></div>
              <div><span>Price source</span><b style={{ textTransform: "capitalize" }}>{holding.priceSource.replace("-", " ")}</b></div>
            </div>
          </div>

          {/* Stock-specific trades & orders */}
          <section className="bp-panel" style={{ padding: 15 }}>
            <div className="bp-panel-head">
              <div>
                <h3>Transaction history for {holding.symbol}</h3>
                <p>Executed trades from the synced trade book, plus any active/recent orders. (Most broker APIs return same-day trades; dailywise preserves previously synced trades across syncs.)</p>
              </div>
            </div>
            {stockTrades.length > 0 ? (
              <div className="bp-tablewrap">
                <table className="bp-table compact">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="left">Side</th>
                      <th>Qty</th>
                      <th>Exec. price</th>
                      <th>Value</th>
                      <th>Charges</th>
                      <th>Realized P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stockTrades.map(t => (
                      <tr key={t.key}>
                        <td>{new Date(t.executedAt).toLocaleString()}</td>
                        <td className="left"><span className={`bp-side ${t.side.toLowerCase()}`}>{t.side}</span></td>
                        <td>{t.quantity}</td>
                        <td>{formatInr(t.price)}</td>
                        <td>{formatInr(t.value)}</td>
                        <td>{formatInr((t.brokerage || 0) + (t.taxesAndCharges || 0))}</td>
                        <td className={typeof t.realizedPnl === "number" ? `bp-${pnlTone(t.realizedPnl)}` : ""}>
                          {typeof t.realizedPnl === "number" ? `${formatInr(t.realizedPnl, 2, true)}${t.realizedPnlSource === "fifo-estimate" ? " (FIFO)" : ""}` : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="form-hint">No executed trades recorded for {holding.symbol} in the synced trade book yet.</p>
            )}
            {stockOrders.length > 0 && (
              <div style={{ display: "grid", gap: 6, marginTop: 4 }}>
                <span className="eyebrow">RECENT ORDERS (NOT NECESSARILY EXECUTED)</span>
                <div className="bp-tablewrap">
                  <table className="bp-table compact">
                    <thead>
                      <tr>
                        <th>Placed</th>
                        <th className="left">Side</th>
                        <th>Qty (Filled)</th>
                        <th>Price</th>
                        <th className="left">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stockOrders.map(o => (
                        <tr key={o.key}>
                          <td>{new Date(o.placedAt).toLocaleString()}</td>
                          <td className="left"><span className={`bp-side ${o.side.toLowerCase()}`}>{o.side}</span></td>
                          <td>{o.quantity} ({o.filledQuantity})</td>
                          <td>{formatInr(o.averagePrice || o.price)}</td>
                          <td className="left"><span className={`bp-status ${o.status}`}>{o.status.replace("_", " ")}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </section>
        </div>

        <div className="modal-footer">
          <button className="cancel-btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
