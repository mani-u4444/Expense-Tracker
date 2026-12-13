"use client";

import "./new-features.css";
import { useMemo, useState } from "react";
import { Brain, X } from "lucide-react";
import { amount } from "@/lib/ledger";
import { analyze, chitInputsFromData, PLAN_DEFAULTS, quickVerdict, type ChitInputs, type Scenario } from "@/lib/chit";
import type { Entity, FinanceData, RecordItem } from "@/lib/finance";

type Commit = (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>;
type Common = { data: FinanceData; currency: string; commit: Commit; say: (message: string) => void };
const num = (value: string) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const pct = (value: number, digits = 1) => `${value.toFixed(digits)}%`;
const rateText = (s: Scenario) => (s.rate === null ? "—" : s.rate > 5 ? ">500%" : pct(s.rate * 100));

export function ChitIntelligenceDialog({ data, asset, currency, commit, say, onClose }: Partial<Common> & { data: FinanceData; currency: string; asset?: RecordItem; onClose: () => void }) {
  const money = (value: number, sign = false) => { const text = new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value || 0); return sign && value > 0 ? `+${text}` : text; };
  const plan = asset ? (data.chitPlans ?? []).find(entry => entry.investmentId === asset.id) : undefined;
  const base = useMemo(() => (asset ? chitInputsFromData(data, asset) : null), [data, asset]);
  const [basic, setBasic] = useState({ installment: "5000", months: "20", paid: "0" });
  const [a, setA] = useState({
    commissionPct: String(base?.commissionPct ?? PLAN_DEFAULTS.commissionPct),
    gstPct: String(base?.gstPct ?? PLAN_DEFAULTS.gstPct),
    firstBidPct: String(base?.firstBidPct ?? PLAN_DEFAULTS.firstBidPct),
    reinvestPct: String(base?.reinvestPct ?? PLAN_DEFAULTS.reinvestPct),
    prizedPaysFull: base?.prizedPaysFull ?? PLAN_DEFAULTS.prizedPaysFull,
    takenMonth: plan && amount(plan.takenMonth) >= 1 ? String(amount(plan.takenMonth)) : "",
  });
  const [rec, setRec] = useState({ month: "", discount: "" });
  const [saving, setSaving] = useState(false);

  const inputs: ChitInputs = useMemo(() => {
    const shared = { commissionPct: num(a.commissionPct), gstPct: num(a.gstPct), firstBidPct: num(a.firstBidPct), reinvestPct: num(a.reinvestPct), prizedPaysFull: a.prizedPaysFull };
    if (base) return { ...base, ...shared, takenMonth: a.takenMonth ? Number(a.takenMonth) : base.takenMonth && !plan ? base.takenMonth : null };
    const installment = num(basic.installment); const paid = num(basic.paid);
    return { installment, months: num(basic.months), paid, paidSoFar: paid * installment, recorded: {}, takenMonth: null, ...shared };
  }, [a, basic, base, plan]);
  const r = useMemo(() => analyze(inputs), [inputs]);
  const reinvest = num(a.reinvestPct);
  const auctions = asset ? (data.chitAuctions ?? []).filter(entry => entry.investmentId === asset.id).sort((x, y) => amount(x.month) - amount(y.month)) : [];
  const recordedMonths = new Set(auctions.map(entry => Math.round(amount(entry.month))));
  const defaultMonth = (() => { for (let m = Math.min(r.N, r.p + 1); m >= 2; m--) if (!recordedMonths.has(m)) return m; return Math.min(r.N, Math.max(1, r.p + 1)); })();
  const recMonth = Number(rec.month || defaultMonth);
  const recDiscount = num(rec.discount);

  async function run(task: () => Promise<void>, done: string) {
    if (saving) return;
    setSaving(true);
    try { await task(); say?.(done); } catch (error) { say?.(error instanceof Error ? error.message : "Could not save."); } finally { setSaving(false); }
  }
  const savePlan = () => asset && commit && run(async () => {
    const item: RecordItem = { id: plan?.id ?? crypto.randomUUID(), investmentId: asset.id, commissionPct: num(a.commissionPct), gstPct: num(a.gstPct), firstBidPct: num(a.firstBidPct), reinvestPct: num(a.reinvestPct), prizedPaysFull: a.prizedPaysFull ? "yes" : "no", takenMonth: a.takenMonth ? Number(a.takenMonth) : "", createdAt: String(plan?.createdAt || new Date().toISOString()) };
    await commit("chitPlans", plan ? "update" : "create", item);
  }, "Assumptions saved.");
  const saveAuction = () => asset && commit && run(async () => {
    const existing = auctions.find(entry => Math.round(amount(entry.month)) === recMonth);
    const item: RecordItem = { id: existing?.id ?? crypto.randomUUID(), investmentId: asset.id, month: recMonth, discount: Math.round(recDiscount * 100) / 100, createdAt: String(existing?.createdAt || new Date().toISOString()) };
    await commit("chitAuctions", existing ? "update" : "create", item);
    setRec({ month: "", discount: "" });
  }, `Month ${recMonth} auction recorded.`);

  /* ---- the plain-language verdict ---- */
  let verdict: { tone: "take" | "wait" | "info"; title: string; lines: string[] } | null = null;
  if (r.valid) {
    if (r.taken !== null && r.takenSummary) {
      const t = r.takenSummary;
      verdict = { tone: "info", title: `You took this chit in month ${t.month}`, lines: [`You received ${money(t.received)} and still have ${money(t.remaining)} of instalments to pay (${r.N - r.p} left). Total paid over the chit: ${money(t.totalPaid)}.`, `Final result: ${t.profit >= 0 ? "profit" : "cost"} of ${money(Math.abs(t.profit))} before reinvestment.`, `Keep paying every month, and put the payout to work above your ${reinvest}% benchmark.`] };
    } else if (r.done) {
      verdict = { tone: "info", title: "This chit has run its full term", lines: [`All ${r.N} instalments are paid. Record the payout under Investments if you have not yet.`] };
    } else if (r.best && r.next) {
      const w = r.walkAway; const next = r.next;
      const walk = w && (w.state === "never" ? `Even winning month ${r.t0} with almost no discount does not beat waiting at ${reinvest}%, so do not give up extra discount to win early.` : w.state === "any" ? `At ${reinvest}% reinvestment, taking month ${r.t0} beats waiting even at a very large discount (up to ${money(w.amount)}).` : `Walk-away bid for month ${r.t0}: offer a discount of up to ${money(w.amount)} (${pct(w.pct)} of the chit). Beyond that, waiting for a later month is better.`);
      if (r.best.month === next.month) verdict = { tone: "take", title: `Take the chit as soon as you can: month ${next.month} (next auction)`, lines: [`Month ${next.month} gives the best total outcome: ${money(next.total)} (${money(next.profit, true)} profit/loss plus ${money(next.reinvestGain)} from reinvesting the ${money(next.receive)} payout at ${reinvest}% a year).`, ...(walk ? [walk] : []), `This works because you can earn more than the ${next.rate === null ? "cost" : pct(next.rate * 100)} a year the discount effectively costs you.`] };
      else verdict = { tone: "wait", title: `Wait: month ${r.best.month} is the best time to take the chit`, lines: [`Month ${r.best.month} improves your total outcome by ${money(r.best.total - next.total)} compared with the next auction (${money(r.best.total)} vs ${money(next.total)}), assuming ${reinvest}% reinvestment.`, ...(walk ? [walk] : []), `If you need cash urgently, month ${next.month} works like a loan costing about ${next.rate === null ? "—" : pct(next.rate * 100)} a year.${next.breakEven !== null && next.breakEven > 0 ? ` Early taking pays off only if you can reinvest at ${pct(next.breakEven * 100)} a year or more.` : ""}`] };
    }
  }
  const cards: { month: number; labels: string[]; s: Scenario }[] = [];
  const push = (label: string, s: Scenario | null) => { if (!s) return; const f = cards.find(c => c.month === s.month); if (f) f.labels.push(label); else cards.push({ month: s.month, labels: [label], s }); };
  push("Next auction", r.next); push("Best month", r.best); push("Wait till the end", r.last);
  const maxAbs = Math.max(1, ...r.scenarios.map(s => Math.abs(s.total)));
  const months = Array.from({ length: Math.max(0, r.N) }, (_, i) => i + 1);

  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !saving) onClose(); }}><div className="modal-card nf-wide" role="dialog" aria-modal="true" aria-label="Chit Intelligence">
    <div className="modal-header"><div><span className="eyebrow">CHIT INTELLIGENCE</span><h2>{asset ? String(asset.name) : "Chit fund calculator"}</h2><p className="quote-subtitle">Which month should you take the chit? Estimates from your numbers; not financial advice.</p></div><button className="icon-button" aria-label="Close" onClick={onClose}><X size={21} /></button></div>
    <div className="modal-body">
      <details className="ci-details"><summary>How this works</summary><p className="nf-note">Each month every member pays the subscription and one member takes the pot by giving up a discount (the bid). The foreman keeps a commission and the rest is shared as a dividend that lowers everyone&apos;s instalment. Future bids are unknown, so they are assumed to fall steadily from your first-auction discount to the commission.{asset ? " Record each real auction below and the forecast gets sharper." : ""}</p></details>
      {!asset && <div className="nf-grid3"><label className="form-field"><span>Monthly instalment</span><input type="number" min="0" step="any" value={basic.installment} onChange={e => setBasic({ ...basic, installment: e.target.value })} /></label><label className="form-field"><span>Months (= members)</span><input type="number" min="2" value={basic.months} onChange={e => setBasic({ ...basic, months: e.target.value })} /></label><label className="form-field"><span>Instalments paid</span><input type="number" min="0" value={basic.paid} onChange={e => setBasic({ ...basic, paid: e.target.value })} /></label></div>}
      {!r.valid ? <div className="ci-warn">Enter a monthly instalment and the number of months{asset ? " (edit the chit under Investments)" : ""} to see your numbers.</div> : <>
        {verdict && <section className={`ci-verdict ${verdict.tone}`} aria-label="What to do"><small>WHAT TO DO</small><h3>{verdict.title}</h3><ul>{verdict.lines.map((line, i) => <li key={i}>{line}</li>)}</ul></section>}
        <div className="ci-facts"><div><small>Chit value</small><b>{money(r.V)}</b></div><div><small>Instalment</small><b>{money(r.S)}</b></div><div><small>Progress</small><b>{r.p} / {r.N}</b></div><div><small>Commission</small><b>{money(r.C)}</b></div><div><small>Next auction</small><b>{r.done ? "—" : `Month ${Math.max(2, r.p + 1)}`}</b></div></div>
        {asset && amount(asset.chitFaceValue) > 0 && Math.abs(amount(asset.chitFaceValue) - r.V) > 0.5 && <p className="nf-note">Calculations use instalment × months = {money(r.V)} as the chit value (your saved expected face value is {money(amount(asset.chitFaceValue))}).</p>}
        {cards.length > 0 && <section className="ci-section"><h3>Compare scenarios side by side</h3><div className="ci-cards">{cards.map(c => <div key={c.month} className={`ci-card ${r.best?.month === c.month ? "best" : ""}`}><h4>Month {c.month}{c.labels.map(l => <em key={l} className={l === "Best month" ? "best" : ""}>{l}</em>)}</h4>
          <div><span>You receive</span><b>{money(c.s.receive)}</b></div><div><span>Total you pay</span><b>{money(c.s.totalPaid)}</b></div>
          <div><span>Profit / loss</span><b className={c.s.profit >= 0 ? "ci-pos" : "ci-neg"}>{money(c.s.profit, true)}</b></div><div><span>Reinvest @ {reinvest}%</span><b className="ci-pos">{money(c.s.reinvestGain, true)}</b></div>
          <div className="total"><span>Total outcome</span><b className={c.s.total >= 0 ? "ci-pos" : "ci-neg"}>{money(c.s.total, true)}</b></div><div><span>{c.s.rateKind === "cost" ? "Cost of the money" : "Return on money"}</span><b>{rateText(c.s)} / yr</b></div></div>)}</div></section>}
        {r.scenarios.length > 0 && <section className="ci-section"><h3>Total outcome if you take it in…</h3><p className="nf-note">Profit/loss plus what the payout earns at {reinvest}% a year. The purple bar is the best month.</p>
          <div className="ci-bars">{r.scenarios.map(s => <div key={s.month} title={`Month ${s.month}: ${money(s.total)}`}><div className="up"><i className={r.best?.month === s.month ? "best" : ""} style={{ height: s.total > 0 ? `${(s.total / maxAbs) * 100}%` : 0 }} /></div><div className="down"><i className="neg" style={{ height: s.total < 0 ? `${(-s.total / maxAbs) * 100}%` : 0 }} /></div></div>)}</div>
          <div className="ci-axis">{r.scenarios.map(s => <span key={s.month} className={r.best?.month === s.month ? "best" : ""}>{s.month}</span>)}</div></section>}
        {r.scenarios.length > 0 && <section className="ci-section"><h3>Month-by-month profit &amp; loss</h3><div className="ci-tablewrap"><table className="ci-table"><thead><tr><th>Month</th><th>Exp. bid</th><th>You pay</th><th>You receive</th><th>Profit / loss</th><th>Reinvest gain</th><th>Total</th><th>Rate / yr</th><th title="Yearly return you must earn on the payout for this month to beat waiting until the end">Break-even</th></tr></thead><tbody>{r.scenarios.map(s => <tr key={s.month} className={r.best?.month === s.month ? "best" : ""}><td>{s.month}{s.month === r.t0 ? " · next" : ""}{r.best?.month === s.month ? " · best" : ""}</td><td>{money(s.bid)}</td><td>{money(s.instalment)}</td><td>{money(s.receive)}</td><td className={s.profit >= 0 ? "ci-pos" : "ci-neg"}>{money(s.profit, true)}</td><td>{money(s.reinvestGain)}</td><td className={s.total >= 0 ? "ci-pos" : "ci-neg"}>{money(s.total, true)}</td><td>{rateText(s)} {s.rateKind === "cost" ? "cost" : "return"}</td><td>{s.breakEven === null ? "—" : s.breakEven <= 0 ? "any" : pct(s.breakEven * 100)}</td></tr>)}</tbody></table></div>
          <p className="nf-note">&ldquo;Cost&rdquo;: taking early works like a loan at that yearly rate. &ldquo;Return&rdquo;: what your instalments earn if you wait. &ldquo;Break-even&rdquo;: the return you must earn on the payout for that month to beat waiting until the end.</p></section>}
      </>}
      <details className="ci-details" open={!asset}><summary>Assumptions{asset ? " (saved per chit)" : ""}</summary>
        <div className="nf-grid2"><label className="form-field"><span>Commission % of chit value</span><input type="number" min="0" max="20" step="0.1" value={a.commissionPct} onChange={e => setA({ ...a, commissionPct: e.target.value })} /></label><label className="form-field"><span>GST on commission %</span><input type="number" min="0" max="100" step="0.1" value={a.gstPct} onChange={e => setA({ ...a, gstPct: e.target.value })} /></label><label className="form-field"><span>First auction discount %</span><input type="number" min="0" max="100" step="0.5" value={a.firstBidPct} onChange={e => setA({ ...a, firstBidPct: e.target.value })} /></label><label className="form-field"><span>Reinvestment return % / year</span><input type="number" min="-50" max="200" step="0.5" value={a.reinvestPct} onChange={e => setA({ ...a, reinvestPct: e.target.value })} /></label></div>
        <label className="ci-check"><input type="checkbox" checked={a.prizedPaysFull} onChange={e => setA({ ...a, prizedPaysFull: e.target.checked })} /><span>After I take the chit I pay the full subscription (no more dividends). Check your chit agreement.</span></label>
        {asset && commit && <div className="form-row" style={{ marginTop: 12, alignItems: "end" }}><label className="form-field"><span>I already took the chit in month</span><select value={a.takenMonth} onChange={e => setA({ ...a, takenMonth: e.target.value })}><option value="">Not yet</option>{months.map(m => <option key={m} value={m}>Month {m}</option>)}</select></label><button className="primary-btn" disabled={saving} onClick={savePlan}>{saving ? "Saving..." : "Save assumptions"}</button></div>}
      </details>
      {asset && commit && r.valid && <section className="ci-details" style={{ display: "grid", gap: 10 }}><strong>Auction results</strong><p className="nf-note">Enter the discount the winner gave up each month (ask your foreman). Real results replace the assumed bids.</p>
        <div className="form-row" style={{ alignItems: "end" }}><label className="form-field"><span>Month</span><select value={rec.month || String(defaultMonth)} onChange={e => setRec({ ...rec, month: e.target.value })}>{months.map(m => <option key={m} value={m}>{m}{recordedMonths.has(m) ? " ✓" : ""}</option>)}</select></label><label className="form-field"><span>Winning discount</span><input type="number" min="0" step="any" placeholder="e.g. 1200" value={rec.discount} onChange={e => setRec({ ...rec, discount: e.target.value })} /></label><button className="outline-btn" disabled={saving || !(recDiscount >= 0) || rec.discount === ""} onClick={saveAuction}>Record</button></div>
        {recDiscount > 0 && <span className="nf-note">{pct((recDiscount / r.V) * 100)} of the chit · dividend {money(Math.max(0, recDiscount - r.C) / r.N)} per member</span>}
        {auctions.length > 0 && <div className="nf-list">{auctions.map(entry => <div className="nf-row" key={entry.id}><div className="nf-main"><strong>Month {Math.round(amount(entry.month))}</strong><small>{money(amount(entry.discount))} · {pct((amount(entry.discount) / r.V) * 100)} of chit · dividend {money(Math.max(0, amount(entry.discount) - r.C) / r.N)}</small></div><button className="nf-link" onClick={() => { if (window.confirm(`Delete the month ${Math.round(amount(entry.month))} auction result?`)) void run(() => commit("chitAuctions", "delete", entry), "Result deleted."); }}>Delete</button></div>)}</div>}
      </section>}
      <p className="nf-note">Chit Intelligence is an independent estimate. Actual bids, commission and dividend rules depend on your chit agreement. It does not move any money.</p>
    </div>
    <div className="modal-footer"><button className="cancel-btn" onClick={onClose}>Close</button></div>
  </div></div>;
}

/** Advice strip + button shown on each chit fund card. */
export function ChitAdvice({ asset, data, currency, commit, say }: Common & { asset: RecordItem }) {
  const [open, setOpen] = useState(false);
  const analysis = useMemo(() => analyze(chitInputsFromData(data, asset)), [data, asset]);
  const v = quickVerdict(analysis);
  const money = (value: number) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value || 0);
  const text = v.kind === "take" ? `Take it at the next auction (month ${v.month})` : v.kind === "wait" ? `Wait: best month to take is ${v.month} (${money(v.gain)} better than the next auction)` : v.kind === "taken" ? "Chit taken: see your final result" : v.kind === "done" ? "Chit completed" : "Set the instalment and tenure to get advice";
  return <><button type="button" className={`ci-advice ${v.kind === "take" ? "take" : v.kind === "wait" ? "wait" : ""}`} onClick={() => setOpen(true)}><Brain size={16} /><span>{text}</span><span aria-hidden>→</span></button>{open && <ChitIntelligenceDialog data={data} asset={asset} currency={currency} commit={commit} say={say} onClose={() => setOpen(false)} />}</>;
}

/** Stand-alone calculator for a chit you have not joined (nothing is saved). */
export function ChitCalculatorButton({ data, currency }: { data: FinanceData; currency: string }) {
  const [open, setOpen] = useState(false);
  return <><button className="outline-btn" onClick={() => setOpen(true)}><Brain size={16} /> Chit calculator</button>{open && <ChitIntelligenceDialog data={data} currency={currency} onClose={() => setOpen(false)} />}</>;
}
