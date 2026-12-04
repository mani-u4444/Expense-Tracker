import { dueDateForMonth } from "./ledger";
import { isOperatingTransaction } from "./liabilities";
import type { FinanceData } from "./finance";
import type { PushMessage } from "./push";

type Preferences = { recurringEnabled: boolean; digestEnabled: boolean; showAmounts?: boolean; reminderDaysBefore: number; currency: string; timeZone: string };
export type PlannedNotification = { kind: "recurring" | "digest"; targetKey: string; sentDate: string; message: PushMessage };
export function dateInZone(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find(item => item.type === type)?.value || "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}
const addDays = (date: string, days: number) => { const result = new Date(`${date}T12:00:00Z`); result.setUTCDate(result.getUTCDate() + days); return result.toISOString().slice(0, 10); };
const monthAfter = (month: string) => { const [year, m] = month.split("-").map(Number); const date = new Date(Date.UTC(year, m, 1)); return date.toISOString().slice(0, 7); };
const monthBefore = (month: string) => { const [year, m] = month.split("-").map(Number); const date = new Date(Date.UTC(year, m - 2, 1)); return date.toISOString().slice(0, 7); };
const money = (n: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n || 0);

export function planNotifications(data: FinanceData, preferences: Preferences, now = new Date()): PlannedNotification[] {
  const today = dateInZone(now, preferences.timeZone);
  const month = today.slice(0, 7);
  const planned: PlannedNotification[] = [];
  if (preferences.recurringEnabled) for (const recurring of data.recurring) {
    if (recurring.active === "no") continue;
    for (const period of [monthBefore(month), month, monthAfter(month)]) {
      const due = dueDateForMonth(recurring, period);
      if ((recurring.startDate && String(recurring.startDate) > due) || (recurring.endDate && String(recurring.endDate) < due)) continue;
      if (data.transactions.some(transaction => transaction.recurringId === recurring.id && String(transaction.date).startsWith(period))) continue;
      const daysAway = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
      if (daysAway !== 0 && daysAway !== preferences.reminderDaysBefore && daysAway !== -1) continue;
      const amountText = preferences.showAmounts === false ? "" : ` (${money(Number(recurring.amount), preferences.currency)})`;
      const body = daysAway < 0 ? `Overdue since yesterday: ${recurring.name}${amountText}. Open the app to record it when paid.` : daysAway === 0 ? `${recurring.name} is due today${amountText}. Open the app to record payment.` : `${recurring.name} is due in ${daysAway} day${daysAway === 1 ? "" : "s"}${amountText}.`;
      planned.push({ kind: "recurring", targetKey: `${recurring.id}:${due}:${daysAway}`, sentDate: today, message: { title: daysAway < 0 ? "Overdue payment · dailywise" : daysAway === 0 ? "Payment due today · dailywise" : "Upcoming payment · dailywise", body, url: `/?view=recurring&month=${period}`, tag: `bill-${recurring.id}-${due}`.slice(0, 60) } });
    }
  }
  if (preferences.digestEnabled) {
    const yesterday = addDays(today, -1);
    const expenses = data.transactions.filter(t => t.type === "expense" && isOperatingTransaction(t) && String(t.date) === yesterday);
    const spent = expenses.reduce((total, t) => total + (Number(t.amount) || 0), 0);
    planned.push({ kind: "digest", targetKey: yesterday, sentDate: today, message: { title: "Your daily expense update · dailywise", body: expenses.length ? preferences.showAmounts === false ? `Yesterday: ${expenses.length} expense${expenses.length === 1 ? "" : "s"} recorded. Open dailywise to review your activity.` : `Yesterday: ${money(spent, preferences.currency)} across ${expenses.length} expense${expenses.length === 1 ? "" : "s"}. Open dailywise to review your activity.` : "No expenses were recorded yesterday. Open dailywise to stay on top of your money.", url: `/?view=transactions&month=${yesterday.slice(0, 7)}`, tag: `digest-${yesterday}` } });
  }
  return planned;
}
