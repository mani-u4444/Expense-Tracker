import type { FinanceData, RecordItem } from "./finance";
import { accountCash, amount, jarAvailableAt, jarCashAt } from "./ledger";

const isDate = (value: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(value));
const todayIso = () => new Date().toISOString().slice(0, 10);

/**
 * Validates a new `jarTransfers` record (a jar-to-jar transfer or a jar account change).
 * Returns a human readable problem, or null when the record is valid. Used by the browser before saving and
 * by /api/data on the server, so both always agree.
 */
export function transferProblem(data: FinanceData, item: RecordItem): string | null {
  const kind = String(item.kind || "transfer");
  if (kind !== "transfer" && kind !== "accountMove") return "Unknown transfer type.";
  const value = amount(item.amount);
  if (!Number.isFinite(Number(item.amount)) || value <= 0) return "Enter an amount greater than zero.";
  if (!isDate(item.date) || String(item.date) > todayIso()) return "Choose a transfer date that is not in the future.";
  const fromJar = data.jars.find(jar => jar.id === item.fromJarId);
  const toJar = data.jars.find(jar => jar.id === item.toJarId);
  const fromAccount = data.accounts.find(account => account.id === item.fromAccountId);
  const toAccount = data.accounts.find(account => account.id === item.toAccountId);
  if (!fromJar || !toJar || !fromAccount || !toAccount) return "Choose valid jars and accounts.";
  const date = String(item.date);
  const today = todayIso();
  if (kind === "transfer") {
    if (fromJar.id === toJar.id) return "Choose two different jars.";
    if (fromJar.accountId !== fromAccount.id || toJar.accountId !== toAccount.id) return "The transfer's accounts must match the jars' mapped accounts. Refresh and try again.";
    if (Math.min(jarAvailableAt(data, String(fromJar.id), date), jarAvailableAt(data, String(fromJar.id), today)) + 0.001 < value) return `Not enough unreserved cash in ${fromJar.name}.`;
    if (fromAccount.id !== toAccount.id && accountCash(data, fromAccount) + 0.001 < value) return `Not enough cash in ${fromAccount.name} to move to ${toAccount.name}.`;
    return null;
  }
  if (fromJar.id !== toJar.id) return "An account change moves the balance of one jar.";
  if (fromAccount.id === toAccount.id) return "Choose a different account.";
  if (jarCashAt(data, String(fromJar.id), date) + 0.001 < value) return `${fromJar.name} holds less cash than that.`;
  if (accountCash(data, fromAccount) + 0.001 < value) return `Not enough cash in ${fromAccount.name} to move ${fromJar.name}'s balance.`;
  return null;
}

/** Checks whether deleting a transfer would leave the receiving jar or account below zero (shown as a warning before deletion). */
export function reverseProblem(data: FinanceData, item: RecordItem): string | null {
  const without: FinanceData = { ...data, jarTransfers: (data.jarTransfers ?? []).filter(row => row.id !== item.id) };
  const today = todayIso();
  const receivingJar = data.jars.find(jar => jar.id === item.toJarId);
  if (item.kind !== "accountMove" && receivingJar && jarAvailableAt(without, String(receivingJar.id), today) < -0.001) return `Deleting this transfer will leave ${receivingJar.name}'s available balance negative because some of this money was already spent or reserved.`;
  const receivingAccount = data.accounts.find(account => account.id === item.toAccountId);
  if (receivingAccount && item.fromAccountId !== item.toAccountId && accountCash(without, receivingAccount) < -0.001) return `Deleting this transfer will leave ${receivingAccount.name}'s cash balance negative because some of this money has already left that account.`;
  return null;
}
