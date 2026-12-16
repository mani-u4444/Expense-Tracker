"use client";

import { useState } from "react";
import { ArrowDownLeft, ArrowRight, CalendarDays, Check, Coins, Landmark, ReceiptText, Trash2, X } from "lucide-react";
import { accountCash, amount, investmentCostBasis, investmentRemainingQuantity, investmentSaleCost, investmentSaleNet, investmentRealizedProfit, jarCash } from "@/lib/ledger";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import { formatMoney } from "@/lib/format";

const money = (n: number, currency: string) => formatMoney(n, currency);
const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
type Common = { data: FinanceData; currency: string; say: (message: string) => void };

export function InvestmentSaleDialog({ asset, data, currency, close, commit, say }: Common & { asset: RecordItem; close: () => void; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void> }) {
  const useJars = isJarsEnabled(data);
  const remaining = investmentRemainingQuantity(data, asset);
  const isChit = asset.assetType === "Chit fund";
  const [quantity, setQuantity] = useState(String(remaining));
  const [proceeds, setProceeds] = useState("");
  const [fees, setFees] = useState("0");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [jarId, setJarId] = useState(useJars ? String(asset.jarId || data.jars[0]?.id || "") : "");
  const [accountId, setAccountId] = useState(String(asset.accountId || data.accounts[0]?.id || ""));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const jar = useJars ? data.jars.find(entry => entry.id === jarId) : undefined;
  const account = useJars ? data.accounts.find(entry => entry.id === jar?.accountId) : data.accounts.find(entry => entry.id === accountId);
  const net = Math.round((amount(proceeds) - amount(fees)) * 100) / 100;
  const remainingCost = investmentCostBasis(data, asset);
  const estimatedCost = isChit ? remainingCost : remaining > 0 ? Math.min(remainingCost, Math.round(amount(asset.invested) * amount(quantity) / amount(asset.quantity) * 100) / 100) : 0;
  const gain = net - estimatedCost;

  async function save() {
    if (busy) return;
    if (useJars && (!jar || !account)) return say("Choose a destination jar linked to a bank account.");
    if (!useJars && !account) return say("Choose a destination bank account.");
    if (!date || date < String(asset.purchaseDate) || date > new Date().toISOString().slice(0, 10)) return say("Sale date must be between the purchase date and today.");
    if (!Number.isFinite(Number(quantity)) || amount(quantity) <= 0 || amount(quantity) > remaining + .00000001 || isChit && amount(quantity) !== 1) return say("Enter a valid quantity no greater than your remaining holding.");
    if (!Number.isFinite(Number(proceeds)) || amount(proceeds) <= 0 || !Number.isFinite(Number(fees)) || amount(fees) < 0 || amount(fees) >= amount(proceeds)) return say("Enter positive sale proceeds and fees below the proceeds.");
    if (isChit && data.chitContributions.some(entry => entry.investmentId === asset.id && String(entry.date) > date)) return say("Payout date cannot be before a recorded chit installment.");
    setBusy(true);
    try {
      await commit("investmentSales", "create", { id: crypto.randomUUID(), investmentId: asset.id, date, quantity: amount(quantity), proceeds: Math.round(amount(proceeds) * 100) / 100, fees: Math.round(amount(fees) * 100) / 100, jarId: jar ? jar.id : "", accountId: account!.id, note: note.trim(), createdAt: new Date().toISOString() });
      close();
      say(`${money(net, currency)} ${isChit ? "payout" : "sale proceeds"} credited to ${account!.name}${jar ? ` via ${jar.name}` : ""}.`);
    } catch (error) { say(error instanceof Error ? error.message : "Could not record the sale."); }
    finally { setBusy(false); }
  }

  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !busy) close(); }}><div className="modal-card sale-dialog" role="dialog" aria-modal="true" aria-label={`Sell ${asset.name}`}><div className="modal-header"><div><span className="eyebrow">{isChit ? "CHIT PAYOUT" : "INVESTMENT SALE"}</span><h2>{isChit ? "Record payout" : "Sell holdings"}</h2><p className="quote-subtitle">{asset.name} · {remaining} {isChit ? "subscription" : "units"} held</p></div><button className="icon-button" aria-label="Close sale form" onClick={close}><X size={20} /></button></div><div className="modal-body"><div className="sale-explainer">{isChit ? "Redeem the entire chit subscription when its payout reaches your bank." : "Sell some or all units. Only the units sold leave your portfolio."} Enter the amount actually received before fees and choose which {useJars ? "bank-linked jar" : "bank account"} gets the proceeds.</div><div className="form-row"><label className="form-field"><span>{isChit ? "Subscriptions redeemed" : "Units to sell"} *</span><input type="number" min="0.00000001" step="any" max={remaining} value={quantity} disabled={isChit} onChange={event => setQuantity(event.target.value)} /></label><label className="form-field"><span>Sale / payout date *</span><input type="date" min={String(asset.purchaseDate)} max={new Date().toISOString().slice(0, 10)} value={date} onChange={event => setDate(event.target.value)} /></label></div><div className="form-row"><label className="form-field"><span>Gross proceeds *</span><input autoFocus type="number" min="0.01" step="0.01" placeholder="Amount received" value={proceeds} onChange={event => setProceeds(event.target.value)} /></label><label className="form-field"><span>Fees / charges</span><input type="number" min="0" step="0.01" value={fees} onChange={event => setFees(event.target.value)} /></label></div>
    {useJars ? <>
      <label className="form-field"><span>Deposit proceeds into jar *</span><select value={jarId} onChange={event => setJarId(event.target.value)}><option value="">Choose a destination jar</option>{data.jars.map(entry => <option value={String(entry.id)} key={entry.id}>{entry.name} → {data.accounts.find(bank => bank.id === entry.accountId)?.name || "Unmapped account"}</option>)}</select></label>
      <div className="sale-account"><Landmark size={16} /><span>Bank account credited: <strong>{account?.name || "Choose a mapped jar"}</strong></span></div>
    </> : (
      <label className="form-field"><span>Deposit proceeds into account *</span><select value={accountId} onChange={event => setAccountId(event.target.value)}><option value="">Choose a bank account</option>{data.accounts.map(bank => <option value={String(bank.id)} key={bank.id}>{bank.name} · {money(accountCash(data, bank), currency)}</option>)}</select></label>
    )}
    <label className="form-field"><span>Note (optional)</span><input placeholder={isChit ? "e.g. Final chit payout" : "e.g. Sold at market price"} value={note} onChange={event => setNote(event.target.value)} /></label><div className="sale-preview"><div><small>NET BANK DEPOSIT</small><strong className="positive">+{money(Math.max(0, net), currency)}</strong></div><ArrowRight size={18} /><div><small>{useJars ? "DESTINATION JAR CASH" : "ACCOUNT AFTER DEPOSIT"}</small><strong>{money((useJars ? (jar ? jarCash(data, String(jar.id)) : 0) : (account ? accountCash(data, account) : 0)) + Math.max(0, net), currency)}</strong></div></div><div className="sale-preview-details"><span>Cost basis sold <b>{money(estimatedCost, currency)}</b></span><span>Estimated realized {gain >= 0 ? "gain" : "loss"} <b className={gain >= 0 ? "positive" : "negative"}>{gain >= 0 ? "+" : "−"}{money(Math.abs(gain), currency)}</b></span><span>Holding left <b>{Math.max(0, Math.round((remaining - amount(quantity)) * 100_000_000) / 100_000_000)} {isChit ? "subscriptions" : "units"}</b></span><span>Bank after deposit <b>{money((account ? accountCash(data, account) : 0) + Math.max(0, net), currency)}</b></span></div><p className="form-hint">Proceeds minus fees credit the destination {useJars ? "account and jar" : "account"}. Only gain or loss is a return; the full sale proceeds are not treated as salary or everyday income.</p></div><div className="modal-footer"><button className="cancel-btn" onClick={close}>Cancel</button><button className="primary-btn" disabled={busy || remaining <= 0} onClick={save}>{busy ? "Saving..." : <><Check size={16} /> {isChit ? "Record payout" : "Record sale"}</>}</button></div></div></div>;
}

export function InvestmentSalesHistory({ data, currency, remove }: Pick<Common, "data" | "currency"> & { remove: (entity: Entity, item: RecordItem) => Promise<void> }) {
  if (!data.investmentSales.length) return null;
  const useJars = isJarsEnabled(data);
  const sales = [...data.investmentSales].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const netTotal = sales.reduce((sum, sale) => sum + investmentSaleNet(sale), 0);
  const realized = data.investments.reduce((sum, asset) => sum + investmentRealizedProfit(data, asset), 0);
  return <section className="panel investment-sales-panel"><div className="panel-title-row"><div><h2>Sales &amp; payouts</h2><p>{useJars ? "Net money returned to your jars and their mapped bank accounts." : "Net money returned to your bank accounts."}</p></div><span className="sale-count">{sales.length} recorded</span></div><div className="sales-totals"><span>Proceeds credited <strong className="positive">{money(netTotal, currency)}</strong></span><span>Realized gain / loss <strong className={realized >= 0 ? "positive" : "negative"}>{realized >= 0 ? "+" : "−"}{money(Math.abs(realized), currency)}</strong></span></div><div className="sales-history">{sales.map(sale => { const asset = data.investments.find(item => item.id === sale.investmentId); const jar = useJars ? data.jars.find(item => item.id === sale.jarId) : undefined; const account = data.accounts.find(item => item.id === sale.accountId); const profit = asset ? investmentSaleNet(sale) - investmentSaleCost(data, asset, sale) : 0; return <div className="sale-row" key={sale.id}><span className="sale-icon">{asset?.assetType === "Chit fund" ? <Coins size={19} /> : <ArrowDownLeft size={19} />}</span><div className="sale-description"><strong>{asset?.assetType === "Chit fund" ? "Chit payout" : "Sold"} · {asset?.name || "Investment"}</strong><small><CalendarDays size={12} /> {dayLabel(String(sale.date))} · {sale.quantity} {asset?.assetType === "Chit fund" ? "subscription" : "units"} · {jar ? `${jar.name} → ` : ""}{account?.name || "Bank account"}</small></div><div className="sale-figures"><strong className="positive">+{money(investmentSaleNet(sale), currency)}</strong><small className={profit >= 0 ? "positive" : "negative"}>{profit >= 0 ? "+" : "−"}{money(Math.abs(profit), currency)} realized</small></div><button className="sale-remove" title="Delete sale and restore units" aria-label={`Delete sale for ${asset?.name || "investment"}`} onClick={() => remove("investmentSales", sale)}><Trash2 size={16} /></button></div>; })}</div><p className="sales-footnote"><ReceiptText size={14} /> Deleting a sale restores its sold units and reverses the linked {useJars ? "bank/jar" : "bank"} deposit. It does not initiate a real trade or bank transfer.</p></section>;
}
