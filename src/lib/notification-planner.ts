import { isOperatingTransaction } from "./liabilities";
import { frequencyLabel, occurrencePaid, occurrencesInRange } from "./recurrence";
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
const money = (n: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n || 0);

export function planNotifications(data: FinanceData, preferences: Preferences, now = new Date()): PlannedNotification[] {
  const today = dateInZone(now, preferences.timeZone);
  const planned: PlannedNotification[] = [];
  const reminderDays = Math.max(0, Math.min(30, Number(preferences.reminderDaysBefore) || 0));
  if (preferences.recurringEnabled) for (const recurring of data.recurring) {
    if (recurring.active === "no") continue;
    // Every occurrence in the window [yesterday, today + reminderDays] is a notification candidate,
    // so weekly / fortnightly / N-day schedules get the same due-day, advance and overdue coverage
    // that monthly payments always had.
    for (const due of occurrencesInRange(recurring, addDays(today, -1), addDays(today, reminderDays))) {
      const daysAway = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
      if (daysAway !== 0 && daysAway !== reminderDays && daysAway !== -1) continue;
      if (occurrencePaid(recurring, data, due)) continue;
      const amountText = preferences.showAmounts === false ? "" : ` (${money(Number(recurring.amount), preferences.currency)})`;
      const schedule = frequencyLabel(recurring);
      const body = daysAway < 0 ? `Overdue since yesterday: ${recurring.name}${amountText} · ${schedule}. Open the app to record it when paid.` : daysAway === 0 ? `${recurring.name} is due today${amountText} · ${schedule}. Open the app to record payment.` : `${recurring.name} is due in ${daysAway} day${daysAway === 1 ? "" : "s"}${amountText} · ${schedule}.`;
      planned.push({ kind: "recurring", targetKey: `${recurring.id}:${due}:${daysAway}`, sentDate: today, message: { title: daysAway < 0 ? "Overdue payment · dailywise" : daysAway === 0 ? "Payment due today · dailywise" : "Upcoming payment · dailywise", body, url: `/?view=recurring&month=${due.slice(0, 7)}`, tag: `bill-${recurring.id}-${due}`.slice(0, 60) } });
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
