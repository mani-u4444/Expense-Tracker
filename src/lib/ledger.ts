import type { FinanceData, RecordItem } from "./finance";
import { isCreditPurchase, isOperatingTransaction } from "./liabilities";

export const amount = (value: unknown) => Number(value) || 0;
export type Allocation = { jarId: string; accountId: string; amount: number };
export type PricePoint = { date: string; price: number };

export function allocationsFor(transaction: RecordItem): Allocation[] {
  if (!transaction.allocations) return [];
  try {
    const parsed: unknown = JSON.parse(String(transaction.allocations));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((a): a is Allocation => !!a && typeof a.jarId === "string" && typeof a.accountId === "string" && Number.isFinite(Number(a.amount))).map(a => ({ jarId: a.jarId, accountId: a.accountId, amount: Number(a.amount) }));
  } catch { return []; }
}
export function selectedJarsForSplit(jars: RecordItem[], raw: unknown, allocations = ""): RecordItem[] {
  let ids: string[] | null = null;
  if (typeof raw === "string" && raw.trim()) {
    try { const parsed: unknown = JSON.parse(raw); if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === "string"); } catch { /* Fall back to saved allocation rows. */ }
  }
  if (ids === null && allocations && allocations !== "split") ids = allocationsFor({ id: "selection", allocations }).map(part => part.jarId);
  return ids === null ? jars : jars.filter(jar => ids!.includes(String(jar.id)));
}
export function pricePoints(asset: RecordItem): PricePoint[] {
  try {
    const parsed: unknown = JSON.parse(String(asset.priceHistory || "[]"));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p): p is PricePoint => !!p && typeof p.date === "string" && Number.isFinite(Number(p.price))).map(p => ({ date: p.date, price: Number(p.price) })).sort((a, b) => a.date.localeCompare(b.date));
  } catch { return []; }
}
export function assetValueAt(asset: RecordItem, date: string): number {
  if (asset.purchaseDate && String(asset.purchaseDate) > date) return 0;
  const history = pricePoints(asset).filter(p => p.date <= date);
  const price = history.length ? history[history.length - 1].price : (asset.priceDate && String(asset.priceDate) <= date ? amount(asset.currentPrice) : amount(asset.invested) / (amount(asset.quantity) || 1));
  return Math.round(amount(asset.quantity) * price * 100) / 100;
}
export const investmentSaleNet = (sale: RecordItem) => Math.round((amount(sale.proceeds) - amount(sale.fees)) * 100) / 100;
export function investmentRemainingQuantity(data: FinanceData, asset: RecordItem, date = "9999-12-31"): number {
  if (asset.purchaseDate && String(asset.purchaseDate) > date) return 0;
  const sold = data.investmentSales.filter(sale => sale.investmentId === asset.id && String(sale.date) <= date).reduce((sum, sale) => sum + amount(sale.quantity), 0);
  return Math.max(0, Math.round((amount(asset.quantity) - sold) * 100_000_000) / 100_000_000);
}
export function investmentValueAt(data: FinanceData, asset: RecordItem, date: string): number {
  const original = amount(asset.quantity);
  return original ? Math.round(assetValueAt(asset, date) * investmentRemainingQuantity(data, asset, date) / original * 100) / 100 : 0;
}
export function investmentCostBasis(data: FinanceData, asset: RecordItem, date = "9999-12-31"): number {
  if (asset.purchaseDate && String(asset.purchaseDate) > date) return 0;
  const installments = asset.assetType === "Chit fund" ? data.chitContributions.filter(entry => entry.investmentId === asset.id && String(entry.date) <= date).reduce((sum, entry) => sum + amount(entry.amount), 0) : 0;
  if (asset.assetType === "Chit fund") return investmentRemainingQuantity(data, asset, date) > 0 ? Math.round((amount(asset.invested) + installments) * 100) / 100 : 0;
  const original = amount(asset.quantity);
  return original ? Math.max(0, Math.round((amount(asset.invested) - Math.round(amount(asset.invested) * (original - investmentRemainingQuantity(data, asset, date)) / original * 100) / 100) * 100) / 100) : 0;
}
export function investmentSaleCost(data: FinanceData, asset: RecordItem, sale: RecordItem): number {
  if (asset.assetType === "Chit fund") return Math.round((amount(asset.invested) + data.chitContributions.filter(entry => entry.investmentId === asset.id && String(entry.date) <= String(sale.date)).reduce((sum, entry) => sum + amount(entry.amount), 0)) * 100) / 100;
  const original = amount(asset.quantity);
  if (!original) return 0;
  const earlier = data.investmentSales.filter(entry => entry.investmentId === asset.id && (String(entry.date) < String(sale.date) || String(entry.date) === String(sale.date) && String(entry.id) < String(sale.id))).reduce((sum, entry) => sum + amount(entry.quantity), 0);
  const before = Math.round(amount(asset.invested) * earlier / original * 100) / 100;
  const after = Math.round(amount(asset.invested) * (earlier + amount(sale.quantity)) / original * 100) / 100;
  return Math.max(0, Math.round((after - before) * 100) / 100);
}
export function investmentRealizedProfit(data: FinanceData, asset: RecordItem, date = "9999-12-31"): number {
  const profit = data.investmentSales.filter(sale => sale.investmentId === asset.id && String(sale.date) <= date).reduce((sum, sale) => sum + investmentSaleNet(sale) - investmentSaleCost(data, asset, sale), 0);
  return Math.round(profit * 100) / 100;
}
export type FlowSource = "all" | "jar" | "account" | "category";
export function flowTotal(data: FinanceData, month: string, type: "income" | "expense", source: FlowSource, sourceId = ""): number {
  const account = source === "account" ? data.accounts.find(item => item.id === sourceId) : undefined;
  const category = source === "category" ? data.categories.find(item => item.id === sourceId && item.type === type) : undefined;
  const total = data.transactions.filter(item => item.type === type && isOperatingTransaction(item) && String(item.date).startsWith(month)).reduce((sum, item) => {
    if (source === "all") return sum + amount(item.amount);
    if (source === "category") return sum + (category && item.category === category.name ? amount(item.amount) : 0);
    const allocations = allocationsFor(item);
    if (source === "jar") return sum + (allocations.length ? allocations.filter(part => part.jarId === sourceId).reduce((value, part) => value + part.amount, 0) : item.jarId === sourceId ? amount(item.amount) : 0);
    if (!account) return sum;
    return sum + (allocations.length ? allocations.filter(part => part.accountId === account.id).reduce((value, part) => value + part.amount, 0) : item.accountId ? item.accountId === account.id ? amount(item.amount) : 0 : item.account === account.name ? amount(item.amount) : 0);
  }, 0);
  return Math.round(total * 100) / 100;
}
export function accountCash(data: FinanceData, account: RecordItem): number {
  const today = new Date().toISOString().slice(0, 10);
  const delta = data.transactions.filter(t => String(t.date || "") <= today && !isCreditPurchase(t)).reduce((sum, t) => {
    const direction = t.type === "income" ? 1 : -1;
    const parts = allocationsFor(t);
    if (parts.length) return sum + direction * parts.filter(p => p.accountId === account.id).reduce((s, p) => s + p.amount, 0);
    const belongs = t.accountId ? t.accountId === account.id : t.account === account.name;
    return sum + (belongs ? direction * amount(t.amount) : 0);
  }, 0);
  const invested = data.investments.filter(i => i.accountId === account.id && String(i.purchaseDate || "") <= today).reduce((sum, i) => sum + amount(i.invested), 0);
  const chitPayments = data.chitContributions.filter(entry => entry.accountId === account.id && String(entry.date) <= today).reduce((sum, entry) => sum + amount(entry.amount), 0);
  const saleProceeds = data.investmentSales.filter(sale => sale.accountId === account.id && String(sale.date) <= today).reduce((sum, sale) => sum + investmentSaleNet(sale), 0);
  return Math.round((amount(account.openingBalance) + delta - invested - chitPayments + saleProceeds + accountTransferDelta(data, String(account.id), today)) * 100) / 100;
}
export type AccountActivity = { id: string; date: string; kind: "income" | "expense" | "investment"; label: string; amount: number; category: string; jarId: string; source: RecordItem; entity: "transactions" | "investments" | "jarTransfers" };
export function accountActivity(data: FinanceData, account: RecordItem): AccountActivity[] {
  const transactions: AccountActivity[] = data.transactions.flatMap(transaction => {
    if (isCreditPurchase(transaction)) return [];
    const portions = allocationsFor(transaction);
    const allocated = portions.filter(part => part.accountId === account.id).reduce((sum, part) => sum + part.amount, 0);
    const belongs = transaction.accountId ? transaction.accountId === account.id : transaction.account === account.name;
    const value = portions.length ? allocated : belongs ? amount(transaction.amount) : 0;
    if (!value) return [];
    return [{ id: String(transaction.id), date: String(transaction.date), kind: transaction.type === "income" ? "income" : "expense", label: String(transaction.note || transaction.category), amount: transaction.type === "income" ? value : -value, category: String(transaction.category || ""), jarId: String(transaction.jarId || ""), source: transaction, entity: "transactions" }];
  });
  const assets: AccountActivity[] = data.investments.filter(asset => asset.accountId === account.id && amount(asset.invested) > 0).map(asset => ({ id: String(asset.id), date: String(asset.purchaseDate), kind: "investment", label: `Bought ${asset.name}`, amount: -amount(asset.invested), category: String(asset.assetType || "Investment"), jarId: String(asset.jarId || ""), source: asset, entity: "investments" }));
  const installments: AccountActivity[] = data.chitContributions.filter(entry => entry.accountId === account.id).flatMap(entry => { const chit = data.investments.find(asset => asset.id === entry.investmentId); return chit ? [{ id: String(entry.id), date: String(entry.date), kind: "investment" as const, label: `Chit installment · ${chit.name}`, amount: -amount(entry.amount), category: "Chit fund", jarId: String(entry.jarId || ""), source: chit, entity: "investments" as const }] : []; });
  const sales: AccountActivity[] = data.investmentSales.filter(sale => sale.accountId === account.id).flatMap(sale => { const asset = data.investments.find(entry => entry.id === sale.investmentId); return asset ? [{ id: String(sale.id), date: String(sale.date), kind: "income" as const, label: `${asset.assetType === "Chit fund" ? "Chit payout" : "Sold"} · ${asset.name}`, amount: investmentSaleNet(sale), category: "Investment sale", jarId: String(sale.jarId || ""), source: asset, entity: "investments" as const }] : []; });
  return [...transactions, ...assets, ...installments, ...sales, ...accountTransferActivity(data, account)].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}
export function accountCashAt(data: FinanceData, account: RecordItem, date: string): number {
  if (account.createdAt && String(account.createdAt).slice(0, 10) > date) return 0;
  const movements = accountActivity(data, account).filter(event => event.date <= date).reduce((sum, event) => sum + event.amount, 0);
  return Math.round((amount(account.openingBalance) + movements) * 100) / 100;
}
export function jarCash(data: FinanceData, jarId: string): number {
  return jarCashAt(data, jarId, new Date().toISOString().slice(0, 10));
}
export function jarCashAt(data: FinanceData, jarId: string, date: string): number {
  const opening = amount(data.jars.find(j => j.id === jarId)?.openingBalance);
  const transactions = data.transactions.filter(t => String(t.date || "") <= date).reduce((sum, t) => {
    const portion = allocationsFor(t).filter(a => a.jarId === jarId).reduce((s, a) => s + a.amount, 0);
    const value = portion || (t.jarId === jarId ? amount(t.amount) : 0);
    return sum + (t.type === "income" ? value : -value);
  }, 0);
  const invested = data.investments.filter(i => i.jarId === jarId && String(i.purchaseDate || "") <= date).reduce((sum, i) => sum + amount(i.invested), 0);
  const chitPayments = data.chitContributions.filter(entry => entry.jarId === jarId && String(entry.date) <= date).reduce((sum, entry) => sum + amount(entry.amount), 0);
  const saleProceeds = data.investmentSales.filter(sale => sale.jarId === jarId && String(sale.date) <= date).reduce((sum, sale) => sum + investmentSaleNet(sale), 0);
  return Math.round((opening + transactions - invested - chitPayments + saleProceeds + jarTransferDelta(data, jarId, date)) * 100) / 100;
}
export function budgetSpent(data: FinanceData, budget: RecordItem, month: string, date = `${month}-31`): number {
  return data.transactions.filter(t => t.type === "expense" && isOperatingTransaction(t) && t.category === budget.category && (!budget.jarId || t.jarId === budget.jarId) && String(t.date).startsWith(month) && String(t.date) <= date).reduce((sum, t) => sum + amount(t.amount), 0);
}
export function budgetFunded(data: FinanceData, budgetId: string, month: string, date = `${month}-31`): number {
  return data.budgetTransfers.filter(t => t.budgetId === budgetId && String(t.date).startsWith(month) && String(t.date) <= date).reduce((sum, t) => sum + amount(t.amount), 0);
}
const monthNumber = (month: string) => { const [year, value] = month.split("-").map(Number); return year * 12 + value - 1; };
const monthFromNumber = (value: number) => `${Math.floor(value / 12)}-${String(value % 12 + 1).padStart(2, "0")}`;
export function budgetCarryIn(data: FinanceData, budget: RecordItem, month: string): number {
  const target = monthNumber(month);
  if (!Number.isFinite(target)) return 0;
  const relevant = [String(budget.createdAt || "").slice(0, 7), ...data.budgetTransfers.filter(t => t.budgetId === budget.id).map(t => String(t.date).slice(0, 7)), ...data.transactions.filter(t => t.type === "expense" && isOperatingTransaction(t) && t.category === budget.category && (!budget.jarId || t.jarId === budget.jarId)).map(t => String(t.date).slice(0, 7))].filter(value => /^\d{4}-\d{2}$/.test(value)).map(monthNumber).filter(value => value <= target);
  if (!relevant.length) return 0;
  const createdMonth = String(budget.createdAt || "").slice(0, 7);
  const first = Math.max(target - 120, /^\d{4}-\d{2}$/.test(createdMonth) ? monthNumber(createdMonth) : Math.min(...relevant));
  let carry = 0;
  for (let index = first; index < target; index++) {
    const priorMonth = monthFromNumber(index);
    const funded = budgetFunded(data, String(budget.id), priorMonth);
    const allowance = funded > 0 ? funded : amount(budget.amount);
    carry = Math.max(0, Math.round((carry + budgetSpent(data, budget, priorMonth) - allowance) * 100) / 100);
  }
  return carry;
}
export function budgetCarryOut(data: FinanceData, budget: RecordItem, month: string): number {
  const funded = budgetFunded(data, String(budget.id), month);
  return Math.max(0, Math.round((budgetCarryIn(data, budget, month) + budgetSpent(data, budget, month) - (funded > 0 ? funded : amount(budget.amount))) * 100) / 100);
}
export function budgetRemaining(data: FinanceData, budget: RecordItem, month: string, date = `${month}-31`): number {
  return Math.max(0, Math.round((budgetFunded(data, String(budget.id), month, date) - budgetCarryIn(data, budget, month) - budgetSpent(data, budget, month, date)) * 100) / 100);
}
export function goalSaved(data: FinanceData, goal: RecordItem, date = "9999-12-31"): number {
  return amount(goal.saved) + data.goalTransfers.filter(t => t.goalId === goal.id && String(t.date) <= date).reduce((sum, t) => sum + amount(t.amount), 0);
}
export function jarAvailableAt(data: FinanceData, jarId: string, date: string): number {
  const month = date.slice(0, 7);
  const budgetReserved = data.budgets.filter(b => b.jarId === jarId).reduce((sum, b) => sum + budgetRemaining(data, b, month, date), 0);
  const goalReserved = data.goalTransfers.filter(t => t.jarId === jarId && String(t.date) <= date).reduce((sum, t) => sum + amount(t.amount), 0);
  return Math.round((jarCashAt(data, jarId, date) - budgetReserved - goalReserved) * 100) / 100;
}
export const jarAvailable = (data: FinanceData, jarId: string) => jarAvailableAt(data, jarId, new Date().toISOString().slice(0, 10));
export type JarActivity = { id: string; date: string; kind: "income" | "expense" | "investment" | "budget" | "goal" | "transfer"; label: string; cashChange: number; reservedChange: number };
export function jarActivity(data: FinanceData, jarId: string): JarActivity[] {
  const transactions: JarActivity[] = data.transactions.flatMap(t => {
    const portion = allocationsFor(t).filter(a => a.jarId === jarId).reduce((sum, a) => sum + a.amount, 0);
    const value = portion || (t.jarId === jarId ? amount(t.amount) : 0);
    if (!value) return [];
    return [{ id: String(t.id), date: String(t.date), kind: t.type === "income" ? "income" : "expense", label: String(t.note || t.category), cashChange: t.type === "income" ? value : -value, reservedChange: 0 }];
  });
  const assets: JarActivity[] = data.investments.filter(i => i.jarId === jarId && amount(i.invested) > 0).map(i => ({ id: String(i.id), date: String(i.purchaseDate), kind: "investment", label: `Started ${i.name}`, cashChange: -amount(i.invested), reservedChange: 0 }));
  const installments: JarActivity[] = data.chitContributions.filter(entry => entry.jarId === jarId).map(entry => ({ id: String(entry.id), date: String(entry.date), kind: "investment", label: `Chit installment · ${data.investments.find(asset => asset.id === entry.investmentId)?.name || "Chit fund"}`, cashChange: -amount(entry.amount), reservedChange: 0 }));
  const sales: JarActivity[] = data.investmentSales.filter(sale => sale.jarId === jarId).map(sale => ({ id: String(sale.id), date: String(sale.date), kind: "investment", label: `${data.investments.find(asset => asset.id === sale.investmentId)?.assetType === "Chit fund" ? "Chit payout" : "Sold"} · ${data.investments.find(asset => asset.id === sale.investmentId)?.name || "Asset"}`, cashChange: investmentSaleNet(sale), reservedChange: 0 }));
  const budgets: JarActivity[] = data.budgetTransfers.filter(t => t.jarId === jarId).map(t => ({ id: String(t.id), date: String(t.date), kind: "budget", label: `Funded ${data.budgets.find(b => b.id === t.budgetId)?.category || "budget"}`, cashChange: 0, reservedChange: -amount(t.amount) }));
  const goals: JarActivity[] = data.goalTransfers.filter(t => t.jarId === jarId).map(t => ({ id: String(t.id), date: String(t.date), kind: "goal", label: `Saved for ${data.goals.find(g => g.id === t.goalId)?.name || "goal"}`, cashChange: 0, reservedChange: -amount(t.amount) }));
  return [...transactions, ...assets, ...installments, ...sales, ...budgets, ...goals, ...jarTransferActivity(data, jarId)].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}
export function dueDateForMonth(recurring: RecordItem, month: string): string {
  const [year, m] = month.split("-").map(Number);
  const lastDay = new Date(year, m, 0).getDate();
  return `${month}-${String(Math.max(1, Math.min(lastDay, amount(recurring.dayOfMonth) || 1))).padStart(2, "0")}`;
}
export function recurringStatus(recurring: RecordItem, data: FinanceData, month: string): "paid" | "upcoming" | "due" | "overdue" | "inactive" {
  const due = dueDateForMonth(recurring, month);
  if (recurring.active === "no" || (recurring.startDate && String(recurring.startDate) > due) || (recurring.endDate && String(recurring.endDate) < due)) return "inactive";
  if (data.transactions.some(t => t.recurringId === recurring.id && String(t.date).startsWith(month))) return "paid";
  const today = new Date().toISOString().slice(0, 10);
  return due < today ? "overdue" : due === today ? "due" : "upcoming";
}
export function splitIncome(total: number, jars: RecordItem[]): Allocation[] {
  if (!jars.length) return [];
  const cents = Math.max(0, Math.round(total * 100));
  const configured = jars.map(jar => { const value = Number(jar.percent); return Number.isFinite(value) && value > 0 ? value : 0; });
  const weights = configured.some(Boolean) ? configured : jars.map(() => 1);
  const sum = weights.reduce((value, weight) => value + weight, 0);
  const exact = weights.map(weight => cents * weight / sum);
  const portions = exact.map(Math.floor);
  let unassigned = cents - portions.reduce((value, portion) => value + portion, 0);
  const byRemainder = exact.map((value, index) => ({ index, fraction: value - Math.floor(value) })).sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let index = 0; index < byRemainder.length && unassigned > 0; index++, unassigned--) portions[byRemainder[index].index]++;
  return jars.map((jar, index) => ({ jarId: String(jar.id), accountId: String(jar.accountId), amount: portions[index] / 100 }));
}

/* ---- Jar transfers and jar account changes (added) -------------------------------------------------------------
 * A `jarTransfers` record is one of:
 *   "transfer"    money moves from one jar to another. When the two jars are mapped to different accounts the cash
 *                 moves between those accounts as well (fromAccountId -> toAccountId).
 *   "accountMove" the balance of one jar is moved from its old account to its new account after the jar was
 *                 re-mapped. The jar balance itself does not change (fromJarId === toJarId).
 * Both are pure cash movements: they are never counted as income or spending. With no records every helper below
 * returns 0 / [], so all existing balances are unchanged. */
const transferRows = (data: FinanceData): RecordItem[] => data.jarTransfers ?? [];
const isAccountMove = (row: RecordItem) => row.kind === "accountMove";

export function jarTransferDelta(data: FinanceData, jarId: string, date: string): number {
  return transferRows(data).filter(row => !isAccountMove(row) && String(row.date) <= date).reduce((sum, row) => sum + (row.toJarId === jarId ? amount(row.amount) : 0) - (row.fromJarId === jarId ? amount(row.amount) : 0), 0);
}
export function accountTransferDelta(data: FinanceData, accountId: string, date: string): number {
  return transferRows(data).filter(row => String(row.date) <= date && row.fromAccountId !== row.toAccountId).reduce((sum, row) => sum + (row.toAccountId === accountId ? amount(row.amount) : 0) - (row.fromAccountId === accountId ? amount(row.amount) : 0), 0);
}
function accountTransferActivity(data: FinanceData, account: RecordItem): AccountActivity[] {
  return transferRows(data).flatMap((row): AccountActivity[] => {
    if (row.fromAccountId === row.toAccountId) return [];
    const incoming = row.toAccountId === account.id;
    if (!incoming && row.fromAccountId !== account.id) return [];
    const fromJar = data.jars.find(jar => jar.id === row.fromJarId)?.name || "jar";
    const toJar = data.jars.find(jar => jar.id === row.toJarId)?.name || "jar";
    const otherAccount = data.accounts.find(entry => entry.id === (incoming ? row.fromAccountId : row.toAccountId))?.name || "account";
    const label = isAccountMove(row) ? `${fromJar} balance ${incoming ? "moved here from" : "moved to"} ${otherAccount}` : incoming ? `Transfer from ${fromJar}` : `Transfer to ${toJar}`;
    return [{ id: String(row.id), date: String(row.date), kind: incoming ? "income" : "expense", label, amount: incoming ? amount(row.amount) : -amount(row.amount), category: isAccountMove(row) ? "Jar account change" : "Jar transfer", jarId: String(incoming ? row.toJarId : row.fromJarId), source: row, entity: "jarTransfers" }];
  });
}
function jarTransferActivity(data: FinanceData, jarId: string): JarActivity[] {
  return transferRows(data).filter(row => !isAccountMove(row) && (row.fromJarId === jarId || row.toJarId === jarId)).map((row): JarActivity => {
    const incoming = row.toJarId === jarId;
    const other = data.jars.find(jar => jar.id === (incoming ? row.fromJarId : row.toJarId))?.name || "jar";
    const label = `${incoming ? "Transfer from" : "Transfer to"} ${other}`;
    return { id: String(row.id), date: String(row.date), kind: "transfer", label: row.note ? `${label} · ${row.note}` : label, cashChange: incoming ? amount(row.amount) : -amount(row.amount), reservedChange: 0 };
  });
}
