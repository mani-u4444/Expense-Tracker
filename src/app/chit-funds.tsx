"use client";

import { useState } from "react";
import { CalendarDays, Check, Coins, Landmark, Plus, Trash2, X } from "lucide-react";
import { accountCash, amount, investmentCostBasis, jarAvailable, jarAvailableAt, jarCash } from "@/lib/ledger";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import { formatMoney } from "@/lib/format";
import { ChitAdvice } from "./chit-intelligence";

const money = (value: number, currency: string) => formatMoney(value, currency);
const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
type Props = { data: FinanceData; currency: string; commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>; remove: (entity: Entity, item: RecordItem) => Promise<void>; say: (message: string) => void };

export default function ChitFunds({ data, currency, commit, remove, say }: Props) {
  const useJars = isJarsEnabled(data);
  const [selected, setSelected] = useState<RecordItem | null>(null);
  const [value, setValue] = useState("");
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const chits = data.investments.filter(asset => asset.assetType === "Chit fund");
  if (!chits.length) return null;
  const open = (asset: RecordItem) => { setSelected(asset); setValue(String(asset.chitMonthlyInstallment || "")); setDate(new Date().toISOString().slice(0, 10)); setNote(""); };
  const selectedJar = useJars && selected?.jarId ? data.jars.find(jar => jar.id === selected.jarId) : undefined;
  const selectedAccount = data.accounts.find(account => account.id === (selectedJar?.accountId || selected?.accountId));
  const free = selectedJar ? jarAvailableAt(data, String(selectedJar.id), date) : (selectedAccount ? accountCash(data, selectedAccount) : 0);

  async function add() {
    if (!selected || saving) return;
    if (useJars && selected.jarId && !selectedJar) return say("Map this chit fund to a jar with a bank account first.");
    if (!selectedAccount) return say(useJars ? "Map this chit fund to a jar with a bank account first." : "Link this chit fund to a bank account first.");
    if (!date || date < String(selected.purchaseDate) || date > new Date().toISOString().slice(0, 10)) return say("The installment date must be between the chit start date and today.");
    const paidMonths = amount(selected.chitOpeningPaidMonths) + data.chitContributions.filter(entry => entry.investmentId === selected.id).length;
    if (paidMonths >= amount(selected.chitTotalMonths)) return say("All scheduled installments are already recorded.");
    if (!Number.isFinite(Number(value)) || amount(value) <= 0 || (selectedJar && amount(value) > free + .001) || amount(value) > accountCash(data, selectedAccount) + .001) {
      return say(selectedJar ? `Enter an installment covered by both the jar (${money(free, currency)} free) and bank account.` : `Enter an installment covered by ${selectedAccount.name} (${money(accountCash(data, selectedAccount), currency)} available).`);
    }
    setSaving(true);
    try {
      await commit("chitContributions", "create", { id: crypto.randomUUID(), investmentId: selected.id, jarId: selectedJar ? selectedJar.id : "", accountId: selectedAccount.id, date, amount: Math.round(amount(value) * 100) / 100, note: note.trim(), createdAt: new Date().toISOString() });
      setSelected(null);
      say(`${money(amount(value), currency)} installment recorded from ${selectedJar ? `${selectedJar.name} / ` : ""}${selectedAccount.name}.`);
    } catch (error) { say(error instanceof Error ? error.message : "Could not record installment."); }
    finally { setSaving(false); }
  }

  return <section className="panel chit-panel"><div className="panel-title-row"><div><h2>Chit funds</h2><p>Track contributions, tenure and estimated payout separately from live market assets.</p></div><Coins size={21} className="chit-panel-icon" /></div><div className="chit-grid">{chits.map(asset => {
    const installments = data.chitContributions.filter(entry => entry.investmentId === asset.id).sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const paidMonths = amount(asset.chitOpeningPaidMonths) + installments.length;
    const totalMonths = amount(asset.chitTotalMonths);
    const paidOut = data.investmentSales.some(sale => sale.investmentId === asset.id);
    const lifetimeCost = amount(asset.invested) + installments.reduce((sum, entry) => sum + amount(entry.amount), 0);
    const jar = useJars && asset.jarId ? data.jars.find(entry => entry.id === asset.jarId) : undefined;
    const account = data.accounts.find(entry => entry.id === (jar?.accountId || asset.accountId));
    return <div className="chit-card" key={asset.id}>
      <div className="chit-card-top"><span className="chit-card-icon"><Coins size={20} /></span><div><strong>{asset.name}</strong><small>{jar ? `${jar.name} · ` : ""}{account?.name || "Unmapped account"} · due day {asset.chitDueDay}</small></div><span className="chit-status">{paidOut ? "Paid out" : `${Math.min(paidMonths, totalMonths)} / ${totalMonths} months`}</span></div>
      <div className="progress-track"><span style={{ width: `${totalMonths ? Math.min(100, paidMonths / totalMonths * 100) : 0}%`, background: "var(--purple)" }} /></div>
      <div className="chit-metrics"><div><small>LIFETIME CONTRIBUTED</small><strong>{money(lifetimeCost, currency)}</strong></div><div><small>MONTHLY INSTALLMENT</small><strong>{money(amount(asset.chitMonthlyInstallment), currency)}</strong></div><div><small>EXPECTED FACE VALUE</small><strong>{money(amount(asset.chitFaceValue), currency)}</strong></div></div>
      <div className="chit-funding-source"><Landmark size={15} /><span>{jar ? `From ${jar.name} · ${money(jarCash(data, String(jar.id)), currency)} cash · ${money(jarAvailable(data, String(jar.id)), currency)} free` : `From ${account?.name || "account"} · ${money(account ? accountCash(data, account) : 0, currency)} cash`}</span></div>
      <button className="funding-action" disabled={paidOut || paidMonths >= totalMonths || !account || (useJars && Boolean(asset.jarId) && !jar)} onClick={() => open(asset)}><Plus size={15} /> {paidOut ? "Payout recorded" : paidMonths >= totalMonths ? "Tenure complete" : "Add installment"}</button>
      <ChitAdvice asset={asset} data={data} currency={currency} commit={commit} say={say} />
      <div className="chit-history"><strong>INSTALLMENT HISTORY</strong>{installments.length ? installments.slice(0, 6).map(entry => <div key={entry.id}><span><CalendarDays size={13} /> {dayLabel(String(entry.date))} · {entry.note || "Installment"}</span><b>{money(amount(entry.amount), currency)}</b><button aria-label={`Remove installment from ${dayLabel(String(entry.date))}`} title={paidOut ? "Remove payout before editing installments" : "Remove installment"} disabled={paidOut} onClick={() => remove("chitContributions", entry)}><Trash2 size={14} /></button></div>) : <p>No new installments yet. Opening contributions are included in the invested total.</p>}</div>
    </div>;
  })}</div>
  {selected && <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setSelected(null); }}><div className="modal-card" role="dialog" aria-modal="true" aria-label={`Add installment for ${selected.name}`}><div className="modal-header"><div><span className="eyebrow">CHIT FUND CONTRIBUTION</span><h2>Add an installment</h2><p className="quote-subtitle">{selected.name} · {amount(selected.chitOpeningPaidMonths) + data.chitContributions.filter(entry => entry.investmentId === selected.id).length} of {selected.chitTotalMonths} months paid</p></div><button className="icon-button" aria-label="Close installment form" onClick={() => setSelected(null)}><X size={20} /></button></div><div className="modal-body"><div className="chit-source-preview">{selectedJar ? <><strong>{selectedJar.name}</strong><span>Jar cash: {money(jarCash(data, String(selectedJar.id)), currency)}</span><span>Available on {date ? dayLabel(date) : "selected date"}: {money(free, currency)}</span><span>Paid from {selectedAccount?.name || "an unmapped account"} · Bank cash {money(selectedAccount ? accountCash(data, selectedAccount) : 0, currency)}</span></> : <><strong>{selectedAccount?.name || "Account not found"}</strong><span>Available bank cash: {money(selectedAccount ? accountCash(data, selectedAccount) : 0, currency)}</span></>}</div><div className="form-row"><label className="form-field"><span>Installment amount *</span><input autoFocus type="number" min="0.01" step="0.01" value={value} onChange={event => setValue(event.target.value)} /></label><label className="form-field"><span>Date *</span><input type="date" min={String(selected.purchaseDate)} max={new Date().toISOString().slice(0, 10)} value={date} onChange={event => setDate(event.target.value)} /></label></div><label className="form-field"><span>Note (optional)</span><input placeholder="e.g. Auction discount adjusted installment" value={note} onChange={event => setNote(event.target.value)} /></label><div className="chit-after-preview"><span>{selectedJar ? "Jar free after installment" : "Account after installment"} <strong className={free - amount(value) < 0 ? "negative" : ""}>{money(free - amount(value), currency)}</strong></span><span>Total contributed after <strong>{money(investmentCostBasis(data, selected) + amount(value), currency)}</strong></span></div><p className="form-hint">This payment reduces {selectedJar ? "jar and bank cash" : "bank cash"} once, increases the chit contributed total, and does not count as an everyday expense. Update the estimated present value separately if it changes.</p></div><div className="modal-footer"><button className="cancel-btn" onClick={() => setSelected(null)}>Cancel</button><button className="primary-btn" disabled={saving} onClick={add}>{saving ? "Saving..." : <><Check size={16} /> Record installment</>}</button></div></div></div>}
  </section>;
}
