"use client";

import "./new-features.css";
import { useState } from "react";
import { AlertTriangle, ArrowLeftRight, Trash2, X } from "lucide-react";
import { accountCash, amount, jarAvailable, jarCash } from "@/lib/ledger";
import { reverseProblem, transferProblem } from "@/lib/transfers";
import { formatMoney } from "@/lib/format";
import type { Entity, FinanceData, RecordItem } from "@/lib/finance";

type Commit = (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>;
type Common = { data: FinanceData; currency: string; commit: Commit; say: (message: string) => void };
const money = (value: number, currency: string) => formatMoney(value, currency);
const dayLabel = (date: string) => { const d = new Date(`${date}T12:00:00`); return isNaN(d.getTime()) ? date : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const iso = () => new Date().toISOString().slice(0, 10);

/** Builds the record that moves a jar's whole balance from its old account to its new one (null when there is nothing to move). */
export function jarMoveRecord(data: FinanceData, jar: RecordItem, fromAccountId: string, toAccountId: string): RecordItem | null {
  const balance = Math.round(jarCash(data, String(jar.id)) * 100) / 100;
  if (balance <= 0.004 || fromAccountId === toAccountId) return null;
  return { id: crypto.randomUUID(), date: iso(), kind: "accountMove", fromJarId: jar.id, toJarId: jar.id, fromAccountId, toAccountId, amount: balance, note: `${jar.name} balance moved to a new account`, createdAt: new Date().toISOString() };
}

export function TransferDialog({ data, currency, commit, say, fromJarId, onClose }: Common & { fromJarId?: string; onClose: () => void }) {
  const [fromId, setFromId] = useState(fromJarId || String(data.jars[0]?.id || ""));
  const [toId, setToId] = useState(String(data.jars.find(jar => jar.id !== (fromJarId || data.jars[0]?.id))?.id || ""));
  const [value, setValue] = useState("");
  const [date, setDate] = useState(iso());
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const from = data.jars.find(jar => jar.id === fromId);
  const to = data.jars.find(jar => jar.id === toId);
  const fromAccount = data.accounts.find(account => account.id === from?.accountId);
  const toAccount = data.accounts.find(account => account.id === to?.accountId);
  const cross = !!fromAccount && !!toAccount && fromAccount.id !== toAccount.id;
  const free = from ? jarAvailable(data, String(from.id)) : 0;
  const parsed = Math.round(amount(value) * 100) / 100;
  async function submit() {
    if (!from || !to || !fromAccount || !toAccount || saving) return;
    const item: RecordItem = { id: crypto.randomUUID(), date, kind: "transfer", fromJarId: from.id, toJarId: to.id, fromAccountId: fromAccount.id, toAccountId: toAccount.id, amount: parsed, note: note.trim(), createdAt: new Date().toISOString() };
    const problem = transferProblem(data, item);
    if (problem) return say(problem);
    setSaving(true);
    try { await commit("jarTransfers", "create", item); say(`${money(parsed, currency)} moved from ${from.name} to ${to.name}.`); onClose(); }
    catch (error) { say(error instanceof Error ? error.message : "Could not record the transfer."); }
    finally { setSaving(false); }
  }
  const options = data.jars.map(jar => <option key={jar.id} value={String(jar.id)}>{jar.name} · {money(jarCash(data, String(jar.id)), currency)}</option>);
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !saving) onClose(); }}><div className="modal-card" role="dialog" aria-modal="true" aria-label="Transfer between jars">
    <div className="modal-header"><div><span className="eyebrow">MOVE MONEY</span><h2>Transfer between jars</h2></div><button className="icon-button" aria-label="Close" onClick={onClose}><X size={21} /></button></div>
    <div className="modal-body">
      {data.jars.length < 2 ? <p className="nf-note">You need at least two jars to transfer money between them.</p> : <>
        <div className="nf-swap">
          <label className="form-field"><span>From jar</span><select value={fromId} onChange={event => setFromId(event.target.value)}>{options}</select></label>
          <button type="button" aria-label="Swap jars" title="Swap" onClick={() => { setFromId(toId); setToId(fromId); }}><ArrowLeftRight size={17} /></button>
          <label className="form-field"><span>To jar</span><select value={toId} onChange={event => setToId(event.target.value)}>{options}</select></label>
        </div>
        <div className="form-row">
          <label className="form-field"><span>Amount *</span><input type="number" min="0" step="0.01" inputMode="decimal" autoFocus placeholder="0.00" value={value} onChange={event => setValue(event.target.value)} /></label>
          <label className="form-field"><span>Date</span><input type="date" max={iso()} value={date} onChange={event => setDate(event.target.value)} /></label>
        </div>
        {free > 0 && <div className="nf-quick"><button type="button" onClick={() => setValue(String(Math.floor(free * 100) / 100))}>All free cash · {money(free, currency)}</button><button type="button" onClick={() => setValue(String(Math.floor(free * 50) / 100))}>Half</button></div>}
        {from && to && from.id !== to.id && <div className="nf-box">
          <div><span>{from.name}</span><span><b>{money(jarCash(data, String(from.id)), currency)}</b> → <b>{money(jarCash(data, String(from.id)) - parsed, currency)}</b></span></div>
          <div><span>{to.name}</span><span><b>{money(jarCash(data, String(to.id)), currency)}</b> → <b>{money(jarCash(data, String(to.id)) + parsed, currency)}</b></span></div>
          <span className="nf-sub">{cross ? `These jars are in different accounts, so ${money(parsed, currency)} also moves from ${fromAccount?.name} (${money(fromAccount ? accountCash(data, fromAccount) : 0, currency)}) to ${toAccount?.name} (${money(toAccount ? accountCash(data, toAccount) : 0, currency)}).` : `Both jars are in ${fromAccount?.name}, so only the jar balances change.`} Transfers are not income or spending.</span>
        </div>}
        <label className="form-field"><span>Note (optional)</span><input placeholder="Why are you moving this money?" value={note} onChange={event => setNote(event.target.value)} /></label>
      </>}
    </div>
    <div className="modal-footer"><button className="cancel-btn" onClick={onClose} disabled={saving}>Cancel</button><button className="primary-btn" onClick={submit} disabled={saving || data.jars.length < 2}>{saving ? "Saving..." : "Transfer"}</button></div>
  </div></div>;
}

export function JarTransferButton(props: Common) {
  const [open, setOpen] = useState(false);
  return <><button className="outline-btn" disabled={props.data.jars.length < 2} onClick={() => setOpen(true)}><ArrowLeftRight size={16} /> Transfer</button>{open && <TransferDialog {...props} onClose={() => setOpen(false)} />}</>;
}

/** Confirmation modal for deleting a jar-to-jar transfer or account balance move, with live balance preview. */
export function DeleteTransferDialog({ data, currency, commit, say, transfer, onClose }: Common & { transfer: RecordItem; onClose: () => void }) {
  const [deleting, setDeleting] = useState(false);
  const isMove = transfer.kind === "accountMove";
  const value = amount(transfer.amount);
  const fromJar = data.jars.find(jar => jar.id === transfer.fromJarId);
  const toJar = data.jars.find(jar => jar.id === transfer.toJarId);
  const fromAccount = data.accounts.find(account => account.id === transfer.fromAccountId);
  const toAccount = data.accounts.find(account => account.id === transfer.toAccountId);
  const cross = transfer.fromAccountId !== transfer.toAccountId;
  const warning = reverseProblem(data, transfer);
  const without: FinanceData = { ...data, jarTransfers: (data.jarTransfers ?? []).filter(row => row.id !== transfer.id) };

  async function confirmDelete() {
    if (deleting) return;
    setDeleting(true);
    try {
      await commit("jarTransfers", "delete", transfer);
      say(`${isMove ? "Balance move" : "Jar transfer"} of ${money(value, currency)} deleted successfully.`);
      onClose();
    } catch (error) {
      say(error instanceof Error ? error.message : "Could not delete the transfer.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !deleting) onClose(); }}>
      <div className="modal-card" role="dialog" aria-modal="true" aria-label={`Delete ${isMove ? "balance move" : "jar transfer"}`}>
        <div className="modal-header">
          <div>
            <span className="eyebrow">DELETE {isMove ? "BALANCE MOVE" : "TRANSFER"}</span>
            <h2>Delete this {isMove ? "balance move" : "transfer"}?</h2>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose} disabled={deleting}><X size={21} /></button>
        </div>
        <div className="modal-body">
          <div className="nf-box">
            <div>
              <span>{isMove ? "Jar" : "Route"}</span>
              <b>{isMove ? `${fromJar?.name || "Jar"} (${fromAccount?.name || "Account"} → ${toAccount?.name || "Account"})` : `${fromJar?.name || "Jar"} → ${toJar?.name || "Jar"}`}</b>
            </div>
            <div><span>Amount</span><b>{money(value, currency)}</b></div>
            <div><span>Date</span><b>{dayLabel(String(transfer.date))}</b></div>
            {transfer.note && <div><span>Note</span><b>{String(transfer.note)}</b></div>}
          </div>

          <div className="nf-box" aria-label="Updated balances after deletion">
            <span className="nf-sub" style={{ borderTop: 0, paddingTop: 0, fontWeight: 700, color: "var(--text)" }}>Balances after deleting</span>
            {!isMove && fromJar && (
              <div>
                <span>{fromJar.name} (jar)</span>
                <span><b>{money(jarCash(data, String(fromJar.id)), currency)}</b> → <b className="ci-pos">{money(jarCash(without, String(fromJar.id)), currency)}</b></span>
              </div>
            )}
            {!isMove && toJar && (
              <div>
                <span>{toJar.name} (jar)</span>
                <span><b>{money(jarCash(data, String(toJar.id)), currency)}</b> → <b className={jarCash(without, String(toJar.id)) < 0 ? "ci-neg" : ""}>{money(jarCash(without, String(toJar.id)), currency)}</b></span>
              </div>
            )}
            {cross && fromAccount && (
              <div>
                <span>{fromAccount.name} (account)</span>
                <span><b>{money(accountCash(data, fromAccount), currency)}</b> → <b className="ci-pos">{money(accountCash(without, fromAccount), currency)}</b></span>
              </div>
            )}
            {cross && toAccount && (
              <div>
                <span>{toAccount.name} (account)</span>
                <span><b>{money(accountCash(data, toAccount), currency)}</b> → <b className={accountCash(without, toAccount) < 0 ? "ci-neg" : ""}>{money(accountCash(without, toAccount), currency)}</b></span>
              </div>
            )}
          </div>

          {warning && (
            <div className="nf-warn-box" role="alert">
              <AlertTriangle size={16} />
              <span>{warning}</span>
            </div>
          )}
          <p className="nf-note">This permanently removes the transfer record and restores the affected balances. It does not touch your income or expense history.</p>
        </div>
        <div className="modal-footer">
          <button className="cancel-btn" onClick={onClose} disabled={deleting}>Cancel</button>
          <button className="nf-danger-btn" onClick={confirmDelete} disabled={deleting}>
            <Trash2 size={15} /> {deleting ? "Deleting..." : warning ? "Delete anyway" : "Delete transfer"}
          </button>
        </div>
      </div>
    </div>
  );
}

export function JarTransfersPanel({ data, currency, commit, say }: Common) {
  const [showAll, setShowAll] = useState(false);
  const [target, setTarget] = useState<RecordItem | null>(null);
  const allRows = [...(data.jarTransfers ?? [])].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  if (!allRows.length) return null;
  const rows = showAll ? allRows : allRows.slice(0, 8);
  const jarName = (id: unknown) => data.jars.find(jar => jar.id === id)?.name || "jar";
  const accountName = (id: unknown) => data.accounts.find(account => account.id === id)?.name || "account";
  return (
    <>
      <section className="panel settings-panel" aria-label="Jar transfers">
        <div className="nf-panel-head">
          <div>
            <h2>Jar transfers <span className="nf-count-pill">{allRows.length}</span></h2>
            <p>Money moved between jars, and jar balances moved to a new account. Delete any entry to undo it.</p>
          </div>
          {allRows.length > 8 && (
            <button type="button" className="subtle-link" onClick={() => setShowAll(v => !v)}>
              {showAll ? "Show recent" : `Show all (${allRows.length})`}
            </button>
          )}
        </div>
        <div className="nf-list">
          {rows.map(row => (
            <div className="nf-row" key={row.id}>
              <span className="nf-ico"><ArrowLeftRight size={16} /></span>
              <div className="nf-main">
                <strong>{row.kind === "accountMove" ? `${jarName(row.fromJarId)}: ${accountName(row.fromAccountId)} → ${accountName(row.toAccountId)}` : `${jarName(row.fromJarId)} → ${jarName(row.toJarId)}`}</strong>
                <small>{dayLabel(String(row.date))}{row.kind !== "accountMove" && row.fromAccountId !== row.toAccountId ? " · moved between accounts" : ""}{row.note ? ` · ${row.note}` : ""}</small>
              </div>
              <b style={{ fontVariantNumeric: "tabular-nums" }}>{money(amount(row.amount), currency)}</b>
              <button
                type="button"
                className="nf-delete-btn"
                title={`Delete ${row.kind === "accountMove" ? "balance move" : "transfer"}`}
                aria-label={`Delete ${row.kind === "accountMove" ? "balance move" : "transfer"} of ${money(amount(row.amount), currency)}`}
                onClick={() => setTarget(row)}
              >
                <Trash2 size={14} /> <span>Delete</span>
              </button>
            </div>
          ))}
        </div>
      </section>
      {target && <DeleteTransferDialog data={data} currency={currency} commit={commit} say={say} transfer={target} onClose={() => setTarget(null)} />}
    </>
  );
}

/** Yes/No question shown in the jar form when its mapped account is changed. */
export function MoveBalanceChoice({ data, currency, jar, originalAccountId, value, onChange }: { data: FinanceData; currency: string; jar: RecordItem; originalAccountId: string; value: string; onChange: (value: "yes" | "no") => void }) {
  const from = data.accounts.find(account => account.id === originalAccountId);
  const to = data.accounts.find(account => account.id === jar.accountId);
  if (!from || !to || from.id === to.id) return null;
  const balance = jarCash(data, String(jar.id));
  if (balance <= 0.004) return <p className="nf-note">This jar holds no cash, so only the account mapping changes.</p>;
  return <div className="nf-callout" role="group" aria-label="Move this jar's balance to the new account">
    <strong>Move this jar&apos;s balance to {to.name}?</strong>
    <span className="nf-note">{jar.name || "This jar"} holds {money(balance, currency)}, currently counted in {from.name}.</span>
    <div className="nf-choice"><button type="button" className={value === "yes" ? "on" : ""} aria-pressed={value === "yes"} onClick={() => onChange("yes")}>Yes, move the money</button><button type="button" className={value === "no" ? "on" : ""} aria-pressed={value === "no"} onClick={() => onChange("no")}>No, only change the mapping</button></div>
    {value === "yes" && <div className="nf-box"><div><span>{from.name}</span><span><b>{money(accountCash(data, from), currency)}</b> → <b>{money(accountCash(data, from) - balance, currency)}</b></span></div><div><span>{to.name}</span><span><b>{money(accountCash(data, to), currency)}</b> → <b>{money(accountCash(data, to) + balance, currency)}</b></span></div></div>}
    {value === "no" && <span className="nf-note">No money moves. Past movements stay in {from.name}; new income and spending for this jar use {to.name}.</span>}
    {!value && <span className="nf-note">Choose Yes or No to continue.</span>}
  </div>;
}
