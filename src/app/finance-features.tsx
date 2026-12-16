"use client";

import { useCallback, useEffect, useState } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { ArrowDownLeft, ArrowRight, ArrowUpRight, CalendarDays, Check, ChevronLeft, ChevronRight, CircleDollarSign, Clock3, Coins, CreditCard, Gem, Landmark, Plus, Pencil, Repeat2, ShieldCheck, Sparkles, Trash2, TrendingUp, Wallet, X } from "lucide-react";
import { assetValueAt, amount, investmentCostBasis, investmentRealizedProfit, investmentRemainingQuantity, investmentValueAt, jarCash, pricePoints, splitIncome } from "@/lib/ledger";
import { frequencyLabel, occurrencePaid, occurrenceStatus, recurringMonthSummary } from "@/lib/recurrence";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import JarWorkspace from "./jar-workspace";
import type { FundingRequest } from "./funding-dialog";
import ChitFunds from "./chit-funds";
import { ChitCalculatorButton } from "./chit-intelligence";
import { InvestmentSaleDialog, InvestmentSalesHistory } from "./investment-sales";
import { authHeaders } from "@/lib/supabase-browser";
import type { QuoteResult, QuoteInput, MarketProvider } from "@/lib/market-quotes";
import { Link2, RefreshCw } from "lucide-react";
import { formatMoney } from "@/lib/format";
import BrokerPortfolioWorkspace from "./broker-portfolio";

type Props = { view: string; data: FinanceData; month: string; setMonth: (value: string) => void; currency: string; connected?: boolean; open: (entity: Entity, item?: RecordItem) => void; openForJar: (entity: "recurring" | "budgets" | "goals", jarId: string) => void; fund: (request: FundingRequest) => void; navigate: (view: string) => void; remove: (entity: Entity, item: RecordItem) => Promise<void>; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>; say: (message: string) => void };
const format = (n: number, currency: string) => formatMoney(n, currency);
const dateLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
const monthName = (month: string) => new Date(`${month}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const moveMonth = (month: string, by: number) => { const [y, m] = month.split("-").map(Number); const d = new Date(y, m - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

export default function FinanceFeatures({ view, data, month, setMonth, currency, connected = false, open, openForJar, fund, navigate, remove, commit, say }: Props) {
  const [asOf, setAsOf] = useState(new Date().toISOString().slice(0, 10));
  const [invTab, setInvTab] = useState<"assets" | "brokers">("assets");
  const [brokerConnectSignal, setBrokerConnectSignal] = useState(0);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("broker_tab") === "portfolio" || params.get("broker_connected") || params.get("broker_error")) {
      queueMicrotask(() => setInvTab("brokers"));
    }
  }, []);
  const [quoteAsset, setQuoteAsset] = useState<RecordItem | null>(null);
  const [saleAsset, setSaleAsset] = useState<RecordItem | null>(null);
  const [quoteDate, setQuoteDate] = useState(new Date().toISOString().slice(0, 10));
  const [quotePrice, setQuotePrice] = useState("");
  const [quoteSaving, setQuoteSaving] = useState(false);
  const [paying, setPaying] = useState("");
  const [quotes, setQuotes] = useState<Record<string, QuoteResult>>({});
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState("");
  const quoteKey = JSON.stringify(data.investments.filter(i => investmentRemainingQuantity(data, i) > 0 && i.valueMode !== "manual" && i.quoteProvider && i.symbol).map(i => ({ id: String(i.id), provider: String(i.quoteProvider) as MarketProvider, symbol: String(i.symbol), unit: String(i.unit || "oz"), quoteCurrency: String(i.quoteCurrency || "USD") })));
  const refreshQuotes = useCallback(async (notify = false) => {
    const assets = JSON.parse(quoteKey) as QuoteInput[];
    if (!assets.length) { if (notify) say("Add a quote source and symbol to an asset first."); return; }
    setRefreshing(true);
    try {
      const headers = await authHeaders().catch(() => ({}));
      const response = await fetch("/api/quotes", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ assets, currency }), cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Price feeds are unavailable.");
      const next = Object.fromEntries((result.results as QuoteResult[]).map(q => [q.id, q]));
      setQuotes(next); setLastRefreshed(new Date().toISOString());
      if (notify) say(`${(result.results as QuoteResult[]).filter(q => q.price).length} of ${assets.length} market quotes refreshed.`);
    } catch (error) { if (notify) say(error instanceof Error ? error.message : "Could not refresh quotes."); }
    finally { setRefreshing(false); }
  }, [quoteKey, currency, say]);
  useEffect(() => {
    if (view !== "investments") return;
    const first = setTimeout(() => { void refreshQuotes(); }, 0);
    const interval = setInterval(() => { void refreshQuotes(); }, 120_000);
    return () => { clearTimeout(first); clearInterval(interval); };
  }, [view, refreshQuotes]);
  const useJars = isJarsEnabled(data);
  const jarName = (id: unknown) => String(data.jars.find(j => j.id === id)?.name || "Unassigned jar");
  const accountName = (id: unknown) => String(data.accounts.find(a => a.id === id)?.name || "Choose an account");
  const totalPercent = data.jars.reduce((sum, jar) => sum + amount(jar.percent), 0);
  const investments = data.investments.filter(i => !i.purchaseDate || String(i.purchaseDate) <= asOf);
  const currentValue = (asset: RecordItem) => asset.valueMode !== "manual" && asOf === new Date().toISOString().slice(0, 10) && quotes[String(asset.id)]?.price ? Math.round(investmentRemainingQuantity(data, asset, asOf) * Number(quotes[String(asset.id)].price) * 100) / 100 : investmentValueAt(data, asset, asOf);
  const totalInvested = investments.reduce((sum, i) => sum + investmentCostBasis(data, i, asOf), 0);
  const presentValue = investments.reduce((sum, i) => sum + currentValue(i), 0);
  const change = presentValue - totalInvested;
  const realized = data.investments.reduce((sum, asset) => sum + investmentRealizedProfit(data, asset, asOf), 0);
  const todayDate = new Date().toISOString().slice(0, 10);
  const summaries = data.recurring.map(payment => ({ payment, summary: recurringMonthSummary(payment, data, month) })).sort((a, b) => String(a.summary.due || a.summary.nextAfter || "9999-12-31").localeCompare(String(b.summary.due || b.summary.nextAfter || "9999-12-31")));
  const totalOccurrences = summaries.reduce((sum, entry) => sum + entry.summary.occurrences.length, 0);
  const recurringTotal = summaries.reduce((sum, entry) => sum + amount(entry.payment.amount) * entry.summary.occurrences.length, 0);
  const paidTotal = summaries.reduce((sum, entry) => sum + amount(entry.payment.amount) * entry.summary.paidOccurrences, 0);
  const dueCount = summaries.reduce((sum, entry) => sum + entry.summary.occurrences.filter(date => !occurrencePaid(entry.payment, data, date) && date <= todayDate).length, 0);
  const historyDates = Array.from(new Set(data.investments.flatMap(i => [String(i.purchaseDate || ""), ...pricePoints(i).map(p => p.date), ...data.investmentSales.filter(sale => sale.investmentId === i.id).map(sale => String(sale.date))]) )).filter(d => d && d <= asOf).sort();
  if (!historyDates.includes(asOf)) historyDates.push(asOf);
  const historyChart = historyDates.slice(-10).map(d => ({ date: new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }), value: Math.round(data.investments.reduce((s, i) => s + (d === asOf ? currentValue(i) : investmentValueAt(data, i, d)), 0) * 100) / 100 }));

  async function saveQuote() {
    if (!quoteAsset || !quoteDate || amount(quotePrice) <= 0) return say("Enter a valid date and price per unit.");
    if (quoteAsset.purchaseDate && quoteDate < String(quoteAsset.purchaseDate)) return say("Price date cannot be before the purchase date.");
    setQuoteSaving(true);
    try {
      const points = pricePoints(quoteAsset).filter(p => p.date !== quoteDate);
      points.push({ date: quoteDate, price: amount(quotePrice) });
      points.sort((a, b) => a.date.localeCompare(b.date));
      const latest = points[points.length - 1];
      await commit("investments", "update", { ...quoteAsset, priceHistory: JSON.stringify(points), currentPrice: latest.price, priceDate: latest.date });
      setQuoteAsset(null); setQuotePrice(""); say("Price snapshot saved in your investment history.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not save price."); }
    finally { setQuoteSaving(false); }
  }

  async function markPaid(recurring: RecordItem, occurrence: string) {
    if (paying) return;
    const currentMonthEnd = new Date(); currentMonthEnd.setMonth(currentMonthEnd.getMonth() + 1, 0);
    const lastDayThisMonth = currentMonthEnd.toISOString().slice(0, 10);
    if (occurrence > lastDayThisMonth) return say("Future-month payments cannot be recorded yet.");
    const linkedJar = data.jars.find(j => j.id === recurring.jarId);
    const jar = useJars ? linkedJar : undefined;
    const account = data.accounts.find(a => a.id === (jar?.accountId || recurring.accountId || linkedJar?.accountId));
    if (useJars && (!jar || !account)) return say("Map this recurring payment to a jar with an account first.");
    if (!account) return say("Choose a bank account for this recurring payment first.");
    if (occurrencePaid(recurring, data, occurrence)) return say("This payment was already recorded.");
    setPaying(`${recurring.id}:${occurrence}`);
    try {
      await commit("transactions", "create", { id: crypto.randomUUID(), date: occurrence, type: "expense", amount: amount(recurring.amount), category: recurring.category, account: account.name, accountId: account.id, note: recurring.name, createdAt: new Date().toISOString(), jarId: jar ? jar.id : "", allocations: "", recurringId: recurring.id });
      say(`${recurring.name} recorded for ${dateLabel(occurrence)}. ${format(amount(recurring.amount), currency)} deducted from ${jar ? `${jar.name} / ` : ""}${account.name}.`);
    } catch (error) { say(error instanceof Error ? error.message : "Could not record payment."); }
    finally { setPaying(""); }
  }

  return <>
    {view === "jars" && <JarWorkspace data={data} currency={currency} month={month} open={open} openForJar={openForJar} remove={remove} fund={fund} navigate={navigate} say={say} commit={commit} />}
    {view === "investments" && <>
      <div className="page-heading"><div><div className="eyebrow">{invTab === "brokers" ? "MULTI-BROKER LIVE PORTFOLIO" : "YOUR PORTFOLIO, AT A GLANCE"}</div><h1>{invTab === "brokers" ? "Broker portfolio" : "Investments"}</h1><p>{invTab === "brokers" ? "Sync Indian stockbroker holdings, mutual funds, orders & real-time profit/loss (read-only)." : "Track gold, silver, mutual funds, stocks, chit funds and more in one portfolio."}</p></div><div className="home-heading-actions"><button type="button" className="outline-btn" onClick={() => { setInvTab("brokers"); setBrokerConnectSignal(s => s + 1); }}><Link2 size={16} /> Connect Broker Account</button>{invTab === "assets" && <button className="outline-btn" onClick={() => refreshQuotes(true)} disabled={refreshing}><RefreshCw size={16} className={refreshing ? "quote-spinning" : ""} /> {refreshing ? "Refreshing..." : "Refresh prices"}</button>}<ChitCalculatorButton data={data} currency={currency} /><button className="primary-btn heading-btn" onClick={() => open("investments")}><Plus size={18} /> Add asset</button></div></div>
      <div className="bp-view-tabs" role="tablist" aria-label="Investment views"><button type="button" role="tab" aria-selected={invTab === "assets"} className={invTab === "assets" ? "on" : ""} onClick={() => setInvTab("assets")}><Gem size={15} /> My assets ({data.investments.length})</button><button type="button" role="tab" aria-selected={invTab === "brokers"} className={invTab === "brokers" ? "on" : ""} onClick={() => { setBrokerConnectSignal(0); setInvTab("brokers"); }}><TrendingUp size={15} /> Broker portfolio &amp; live P&amp;L</button></div>
      {invTab === "brokers" ? <BrokerPortfolioWorkspace connected={connected} say={say} openConnectSignal={brokerConnectSignal} onAddManualMf={() => { setInvTab("assets"); open("investments"); }} /> : <>
      <div className="feature-stats investment-stats"><div><span>Remaining invested</span><strong>{format(totalInvested, currency)}</strong><small>Cost basis of holdings as of date</small></div><div><span>Value on {dateLabel(asOf)}</span><strong>{format(presentValue, currency)}</strong><small>Based on your latest saved prices</small></div><div><span>{asOf === new Date().toISOString().slice(0, 10) && Object.values(quotes).some(q => q.price) ? "Live profit / loss" : "Unrealized gain / loss"}</span><strong className={change >= 0 ? "positive" : "negative"}>{change >= 0 ? "+" : "−"}{format(Math.abs(change), currency)}</strong><small>{totalInvested ? `${((change / totalInvested) * 100).toFixed(1)}% return` : "No holdings yet"}</small></div><div><span>Realized profit / loss</span><strong className={realized >= 0 ? "positive" : "negative"}>{realized >= 0 ? "+" : "−"}{format(Math.abs(realized), currency)}</strong><small>From recorded sales and payouts</small></div></div>
      <div className="feature-toolbar"><div><h2>Your assets</h2><p>{lastRefreshed ? `Price check ${new Date(lastRefreshed).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })} · refreshes every 2 minutes` : "Live market quotes where available · manual fallback"} · Mutual fund NAVs update daily</p></div><label className="asof-control"><CalendarDays size={17} /> Value as of <input type="date" value={asOf} onChange={e => setAsOf(e.target.value)} /></label></div>
      {data.investments.length ? <><div className="investment-list">{data.investments.map(asset => { const value = currentValue(asset); const live = asset.valueMode !== "manual" && asOf === new Date().toISOString().slice(0, 10) ? quotes[String(asset.id)] : undefined; const visible = !asset.purchaseDate || String(asset.purchaseDate) <= asOf; const remaining = investmentRemainingQuantity(data, asset, asOf); const cost = investmentCostBasis(data, asset, asOf); const delta = value - cost; const lastPrice = pricePoints(asset).filter(p => p.date <= asOf).at(-1); return <div className={`investment-row ${!visible ? "future-asset" : ""}`} key={asset.id}><span className="investment-icon">{asset.assetType === "Gold" ? <Gem size={22} /> : asset.assetType === "Silver" ? <Coins size={22} /> : asset.assetType === "Stocks" ? <TrendingUp size={22} /> : asset.assetType === "Chit fund" ? <Coins size={22} /> : <Landmark size={22} />}</span><div className="investment-name"><strong>{asset.name}</strong><small>{asset.assetType === "Chit fund" ? `${remaining === 0 ? "Paid out · " : ""}${amount(asset.chitOpeningPaidMonths) + data.chitContributions.filter(entry => entry.investmentId === asset.id && String(entry.date) <= asOf).length} / ${asset.chitTotalMonths} installments · ${useJars && asset.jarId ? jarName(asset.jarId) : accountName(asset.accountId)}` : `${asset.assetType} · ${remaining} / ${asset.quantity} units held · ${useJars && asset.jarId ? jarName(asset.jarId) : accountName(asset.accountId)}`}</small><span className={`asset-mode ${asset.valueMode === "manual" || !asset.quoteProvider ? "manual" : "dynamic"}`}>{asset.valueMode === "manual" || !asset.quoteProvider ? "Manual" : `Dynamic · ${asset.symbol}`}</span></div><div className="investment-figure"><span>{asset.assetType === "Chit fund" ? "Total contributed" : "Invested"}</span><strong>{format(cost, currency)}</strong></div><div className="investment-figure"><span>{live?.price ? "Live / latest value" : "Value as of date"}</span><strong>{visible ? format(value, currency) : "Not purchased yet"}</strong></div><div className="investment-figure gain-figure"><span>Gain / loss</span><strong className={delta >= 0 ? "positive" : "negative"}>{visible ? `${delta >= 0 ? "+" : "−"}${format(Math.abs(delta), currency)} (${cost ? (delta / cost * 100).toFixed(1) : "0.0"}%)` : "—"}</strong></div><div className="investment-actions">{investmentRemainingQuantity(data, asset) > 0 && <button className="sale-action" title={asset.assetType === "Chit fund" ? "Record chit fund payout" : "Sell investment units"} onClick={() => setSaleAsset(asset)}><ArrowDownLeft size={15} /> {asset.assetType === "Chit fund" ? "Payout" : "Sell"}</button>}<button title={asset.assetType === "Chit fund" ? "Update dated estimated value" : "Add dated price"} onClick={() => { setQuoteAsset(asset); setQuoteDate(new Date().toISOString().slice(0, 10)); setQuotePrice(""); }}><Plus size={15} /> {asset.assetType === "Chit fund" ? "Value" : "Price"}</button><button title="Edit asset" onClick={() => open("investments", asset)}><Pencil size={16} /></button><button title="Delete asset" onClick={() => remove("investments", asset)}><Trash2 size={16} /></button></div><div className="investment-foot">{remaining === 0 ? <span>Fully sold / redeemed · </span> : live?.price ? <span className="quote-live">● {live.provider === "mfapi" ? "Latest published NAV" : "Market quote"} from {live.provider === "goldapi" ? "Gold-API.com" : live.provider === "mfapi" ? "MFAPI.in" : live.provider === "finnhub" ? "Finnhub" : "Twelve Data"}: {format(live.price, currency)} / unit · quote {live.asOf ? new Date(live.asOf).toLocaleString() : "latest"}{live.fxRate && live.fxRate !== 1 ? ` · FX ${live.fxRate.toFixed(4)}` : ""} · </span> : live?.error ? <span className="quote-error">Quote unavailable: {live.error} · manual snapshot shown · </span> : asset.valueMode !== "manual" && asset.quoteProvider ? <span>Checking {asset.quoteProvider}… · </span> : <span>Manual tracking · </span>}Purchased {dateLabel(String(asset.purchaseDate))} · {lastPrice ? asset.assetType === "Chit fund" ? `Saved estimate: ${format(lastPrice.price, currency)} on ${dateLabel(lastPrice.date)}` : `Saved price: ${format(lastPrice.price, currency)} / unit on ${dateLabel(lastPrice.date)}` : "No saved value before selected date"} · Paid from {accountName(asset.accountId)}{data.investmentSales.some(sale => sale.investmentId === asset.id) && <> · Realized <strong className={investmentRealizedProfit(data, asset, asOf) >= 0 ? "positive" : "negative"}>{format(investmentRealizedProfit(data, asset, asOf), currency)}</strong></>}</div></div>; })}</div><section className="panel portfolio-history"><div className="panel-title-row"><div><h2>Portfolio value over time</h2><p>Based on the price snapshots you’ve entered</p></div></div><div className="portfolio-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={historyChart}><defs><linearGradient id="portfolioFill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--purple)" stopOpacity={0.2}/><stop offset="100%" stopColor="var(--purple)" stopOpacity={0}/></linearGradient></defs><CartesianGrid vertical={false} stroke="#edf0f5" strokeDasharray="3 4" /><XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: "#a1a9b6" }} /><Tooltip formatter={value => format(Number(value), currency)} /><Area type="monotone" dataKey="value" stroke="var(--purple)" strokeWidth={3} fill="url(#portfolioFill)" /></AreaChart></ResponsiveContainer></div></section></> : <div className="feature-empty"><Gem size={30} /><h3>Your portfolio starts here</h3><p>Record an asset to track invested capital and its value over time.</p><button className="primary-btn" onClick={() => open("investments")}><Plus size={16} /> Add an asset</button></div>}
      <ChitFunds data={data} currency={currency} commit={commit} remove={remove} say={say} />
      <InvestmentSalesHistory data={data} currency={currency} remove={remove} />
      <div className="feature-tip"><ShieldCheck size={20} /><p><strong>About valuations</strong><br />Dynamic holdings use the latest available provider quote today; Manual holdings always use your entered price. Metals and crypto use Gold-API.com; Indian mutual funds use the latest published MFAPI NAV; stock quotes need your Finnhub or Twelve Data key in Settings. Market hours, free-plan delays and daily FX rates apply. Earlier dates use your saved price snapshots. {useJars ? "Purchases debit the source bank and jar; selling credits net proceeds to the selected destination bank and jar." : "Purchases debit the source bank account; selling credits net proceeds to the selected destination bank account."} Realized profit is separate from the value of units you still hold. No real trade or bank transfer is initiated.</p></div>
      </>}
    </>}
    {view === "recurring" && <>
      <div className="page-heading"><div><div className="eyebrow">NEVER LOSE TRACK OF A BILL</div><h1>Recurring payments</h1><p>Weekly, fortnightly, monthly, yearly or any custom rhythm — every payment on its own schedule.</p></div><button className="primary-btn heading-btn" onClick={() => open("recurring")}><Plus size={18} /> Add payment</button></div>
      <div className="feature-toolbar"><div><h2>{monthName(month)} payments</h2><p>Payments are not charged automatically. Mark them paid when you make them.</p></div><div className="period-control"><button aria-label="Previous month" onClick={() => setMonth(moveMonth(month, -1))}><ChevronLeft size={17} /></button><span><CalendarDays size={15} /> {monthName(month)}</span><button aria-label="Next month" onClick={() => setMonth(moveMonth(month, 1))}><ChevronRight size={17} /></button></div></div>
      <div className="feature-stats"><div><span>Planned this month</span><strong>{format(recurringTotal, currency)}</strong><small>{totalOccurrences} due date{totalOccurrences === 1 ? "" : "s"} · {summaries.filter(entry => entry.summary.occurrences.length > 0).length} active payments</small></div><div><span>Already paid</span><strong className="positive">{format(paidTotal, currency)}</strong><small>Recorded as expenses</small></div><div><span>Due or overdue</span><strong>{dueCount}</strong><small>{format(recurringTotal - paidTotal, currency)} not yet recorded</small></div></div>
      {data.recurring.length ? <div className="recurring-list">{summaries.map(({ payment: r, summary }) => { const jar = data.jars.find(j => j.id === r.jarId); const paused = r.active === "no"; return <div className={`recurring-card ${paused ? "paused" : ""}`} key={r.id}>
        <div className="recurring-card-head">
          <div className="recurring-info"><strong>{r.name}</strong><small><span style={{ background: String((useJars ? jar?.color : data.accounts.find(a => a.id === (r.accountId || jar?.accountId))?.color) || "#aeb5c2") }} />{useJars && r.jarId ? <>{jarName(r.jarId)} <i>·</i> </> : null}{accountName(r.accountId || jar?.accountId)} <i>·</i> {r.category}</small></div>
          <span className="freq-chip"><Repeat2 size={11} />{frequencyLabel(r)}</span>
          <div className="recurring-card-amount"><strong>{format(amount(r.amount), currency)}</strong><small>per payment</small></div>
          <div className="recurring-actions"><button title="Edit payment" onClick={() => open("recurring", r)}><Pencil size={16} /></button><button title="Delete payment" onClick={() => remove("recurring", r)}><Trash2 size={16} /></button></div>
        </div>
        <div className="recurring-occurrences">
          {paused ? <div className="occurrence-empty"><Clock3 size={16} /><span>This payment is <strong>paused</strong> — resume it from the edit form to schedule due dates again.</span></div>
            : summary.occurrences.length ? summary.occurrences.map(date => { const status = occurrenceStatus(r, data, date); const dayDiff = Math.round((Date.parse(`${date}T00:00:00Z`) - Date.parse(`${todayDate}T00:00:00Z`)) / 86_400_000); const hint = status === "paid" ? "Recorded as an expense" : dayDiff < 0 ? `Overdue by ${-dayDiff} day${dayDiff === -1 ? "" : "s"}` : dayDiff === 0 ? "Due today" : `Due in ${dayDiff} day${dayDiff === 1 ? "" : "s"}`; return <div className="recurring-occurrence" key={date}>
              <span className={`recurring-date ${status === "overdue" ? "late" : ""}`}><small>{new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short" }).toUpperCase()}</small><strong>{date.slice(-2)}</strong></span>
              <div className="occurrence-label"><strong>{dateLabel(date)}</strong><small>{hint}{summary.occurrences.length > 1 ? ` · ${summary.paidOccurrences} of ${summary.occurrences.length} paid this month` : ""}</small></div>
              <span className={`recurring-badge ${status}`}>{status === "paid" ? <Check size={13} /> : status === "overdue" ? <Clock3 size={13} /> : null}{status}</span>
              <strong>{format(amount(r.amount), currency)}</strong>
              {status !== "paid" && date <= new Date(new Date().setMonth(new Date().getMonth() + 1, 0)).toISOString().slice(0, 10) && <div className="recurring-actions"><button className="pay-btn" disabled={!!paying} onClick={() => markPaid(r, date)}>{paying === `${r.id}:${date}` ? "Saving..." : "Mark paid"}</button></div>}
            </div>; })
            : <div className="occurrence-empty"><CalendarDays size={16} /><span>Nothing due in {monthName(month)}.{summary.nextAfter ? <> Next payment <strong>{dateLabel(summary.nextAfter)}</strong>.</> : " This schedule has ended."}</span></div>}
        </div>
      </div>; })}</div> : <div className="feature-empty"><Repeat2 size={30} /><h3>Nothing scheduled yet</h3><p>Add subscriptions, bills, or any expense that repeats — weekly, monthly, yearly or on your own rhythm.</p><button className="primary-btn" onClick={() => open("recurring")}><Plus size={16} /> Add payment</button></div>}
      <div className="feature-tip"><CreditCard size={20} /><p><strong>How payments work</strong><br />Every payment repeats on its own schedule — weekly, fortnightly, monthly, every 3 or 4 months, every N days, half-yearly or yearly. Each due date is a reminder until you choose “Mark paid”, which records the expense on that date and deducts it from the linked {useJars ? "jar and account" : "account"}. Editing or deleting that expense updates the payment status.</p></div>
    </>}
    {saleAsset && <InvestmentSaleDialog asset={saleAsset} data={data} currency={currency} close={() => setSaleAsset(null)} commit={commit} say={say} />}
    {quoteAsset && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setQuoteAsset(null); }}><div className="modal-card quote-modal" role="dialog" aria-modal="true" aria-label="Add price snapshot"><div className="modal-header"><div><span className="eyebrow">{quoteAsset.assetType === "Chit fund" ? "CHIT VALUE HISTORY" : "PRICE HISTORY"}</span><h2>{quoteAsset.assetType === "Chit fund" ? "Update estimated value" : "Add a price snapshot"}</h2><p className="quote-subtitle">{quoteAsset.name} · {quoteAsset.quantity} units</p></div><button className="icon-button" onClick={() => setQuoteAsset(null)}><X size={20} /></button></div><div className="modal-body"><label className="form-field"><span>Price date</span><input type="date" value={quoteDate} onChange={e => setQuoteDate(e.target.value)} /></label><label className="form-field"><span>{quoteAsset.assetType === "Chit fund" ? `Estimated present value (${currency})` : `Price per unit (${currency})`}</span><input type="number" min="0.0001" step="any" placeholder="0.00" value={quotePrice} onChange={e => setQuotePrice(e.target.value)} /></label><div className="quote-preview"><span>{quoteAsset.assetType === "Chit fund" ? "Estimated chit value" : "Holding value at this price"}</span><strong>{format(amount(quotePrice) * amount(quoteAsset.quantity), currency)}</strong></div><p className="form-hint">If a price already exists for this date, it will be replaced. The latest dated price is shown as the current price.</p></div><div className="modal-footer"><button className="cancel-btn" onClick={() => setQuoteAsset(null)}>Cancel</button><button className="primary-btn" disabled={quoteSaving} onClick={saveQuote}>{quoteSaving ? "Saving..." : <><Check size={16} /> Save price</>}</button></div></div></div>}
  </>;
}
