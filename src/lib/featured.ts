import { isJarsEnabled, type FinanceData, type RecordItem } from "./finance";
import { accountCash, amount, budgetRemaining, budgetSpent, jarAvailable, jarCash } from "./ledger";

/** The accounts or jars chosen for the Home "featured balance": `sourceIds` (JSON) when set, otherwise the single `sourceId`. */
export function featuredIds(home: RecordItem): string[] {
  const ids: string[] = [];
  try {
    const parsed: unknown = JSON.parse(String(home.sourceIds || "[]"));
    if (Array.isArray(parsed)) for (const id of parsed) if (typeof id === "string" && id && !ids.includes(id)) ids.push(id);
  } catch {
    /* fall back to sourceId */
  }
  if (!ids.length && home.sourceId) ids.push(String(home.sourceId));
  return ids;
}

const money = (value: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value || 0);
const joinNames = (names: string[], noun: string) => (names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} + ${names[1]}` : `${names.length} ${noun}`);

/** Value, label and hint for the featured balance card. One account / jar / budget behaves exactly as before. */
export function featuredSummary(data: FinanceData, home: RecordItem, month: string, currency: string) {
  const total = data.accounts.reduce((sum, account) => sum + accountCash(data, account), 0);
  const fallback = { value: total, label: "Cash balance", hint: `Across ${data.accounts.length} accounts`, title: "" };
  const useJars = isJarsEnabled(data);
  const type = String(home.sourceType || "all");
  if (type === "account") {
    const accounts = featuredIds(home).map(id => data.accounts.find(account => account.id === id)).filter((x): x is RecordItem => !!x);
    if (!accounts.length) return fallback;
    const jars = data.jars.filter(jar => accounts.some(account => account.id === jar.accountId)).length;
    const hint = useJars ? (accounts.length === 1 ? `Mapped to ${jars} jars` : `${accounts.length} accounts · ${jars} jars`) : (accounts.length === 1 ? "Selected account" : `${accounts.length} accounts`);
    return { value: accounts.reduce((sum, account) => sum + accountCash(data, account), 0), label: `${joinNames(accounts.map(a => String(a.name)), "accounts")} balance`, hint, title: accounts.map(a => String(a.name)).join(", ") };
  }
  if (type === "jar" && useJars) {
    const jars = featuredIds(home).map(id => data.jars.find(jar => jar.id === id)).filter((x): x is RecordItem => !!x);
    if (!jars.length) return fallback;
    const cash = jars.reduce((sum, jar) => sum + jarCash(data, String(jar.id)), 0);
    return { value: jars.reduce((sum, jar) => sum + jarAvailable(data, String(jar.id)), 0), label: `${joinNames(jars.map(j => String(j.name)), "jars")} available`, hint: `${money(cash, currency)} jar cash`, title: jars.map(j => String(j.name)).join(", ") };
  }
  if (type === "budget") {
    const budget = data.budgets.find(entry => entry.id === home.sourceId);
    if (!budget) return fallback;
    return { value: Math.max(0, amount(budget.amount) - budgetSpent(data, budget, month)), label: `${budget.category} budget left`, hint: useJars ? `${money(budgetRemaining(data, budget, month), currency)} funded & available` : `of ${money(amount(budget.amount), currency)} monthly limit`, title: "" };
  }
  return fallback;
}
