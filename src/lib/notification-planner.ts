import { cardOutstanding, isOperatingTransaction } from "./liabilities";
import { frequencyLabel, occurrencePaid, occurrencesInRange } from "./recurrence";
import type { FinanceData, RecordItem } from "./finance";
import type { PushMessage } from "./push";

export const EXTRA_PREFS_ENTITY = "notificationSettings";
export const EXTRA_PREFS_ID = "prefs";

export type ExtraNotificationPrefs = {
  creditCardEnabled: boolean;
  creditCardDaysBefore: number;
  highUtilizationEnabled: boolean;
};

export const DEFAULT_EXTRA_PREFS: ExtraNotificationPrefs = {
  creditCardEnabled: true,
  creditCardDaysBefore: 3,
  highUtilizationEnabled: true,
};

export function parseExtraPrefs(raw: unknown): ExtraNotificationPrefs {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_EXTRA_PREFS };
  const obj = raw as Record<string, unknown>;
  const days = Number(obj.creditCardDaysBefore);
  return {
    creditCardEnabled: obj.creditCardEnabled === false || obj.creditCardEnabled === "no" ? false : true,
    creditCardDaysBefore: Number.isInteger(days) && days >= 0 && days <= 14 ? days : DEFAULT_EXTRA_PREFS.creditCardDaysBefore,
    highUtilizationEnabled: obj.highUtilizationEnabled === false || obj.highUtilizationEnabled === "no" ? false : true,
  };
}

export type NotificationPreferencesInput = {
  recurringEnabled: boolean;
  digestEnabled: boolean;
  showAmounts?: boolean;
  reminderDaysBefore: number;
  currency: string;
  timeZone: string;
  creditCardEnabled?: boolean;
  creditCardDaysBefore?: number;
  highUtilizationEnabled?: boolean;
};

export type PlannedNotification = {
  kind: "recurring" | "credit-card" | "credit-card-util" | "digest";
  targetKey: string;
  sentDate: string;
  message: PushMessage;
};

export type CardReminder = {
  card: RecordItem;
  due: string;
  daysAway: number; // negative = overdue, 0 = due today, positive = upcoming
  owed: number;
  limit: number;
  utilizationPct: number;
  paidThisCycle: number;
  overdue: boolean;
  dueToday: boolean;
};

export function dateInZone(now: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const part = (type: string) => parts.find(item => item.type === type)?.value || "00";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export const addDays = (date: string, days: number) => {
  const result = new Date(`${date}T12:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
};

export const shiftYearMonth = (month: string, delta: number) => {
  const [year, m] = month.split("-").map(Number);
  return new Date(Date.UTC(year, m - 1 + delta, 1)).toISOString().slice(0, 7);
};

export function cardDueDateForMonth(card: RecordItem, month: string): string {
  const [year, m] = month.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const raw = Math.round(Number(card.dueDay) || 5);
  const day = Math.max(1, Math.min(lastDay, raw));
  return `${month}-${String(day).padStart(2, "0")}`;
}

const formatMoney = (n: number, currency: string) => {
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: currency === "JPY" ? 0 : 2 }).format(n || 0);
};

const shortDate = (date: string) => {
  const d = new Date(`${date}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? date : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
};

/**
 * Finds credit card payment reminders within [-overdueWindowDays, +horizonDays] around `today`.
 * Shared between the push cron planner, the Home alerts panel, and the in-app Notification Center.
 */
export function upcomingCardReminders(
  data: FinanceData,
  today: string,
  horizonDays = 10,
  overdueWindowDays = 7,
): CardReminder[] {
  const month = today.slice(0, 7);
  const months = [shiftYearMonth(month, -1), month, shiftYearMonth(month, 1)];
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const out: CardReminder[] = [];

  for (const card of data.creditCards) {
    const owed = Math.max(0, cardOutstanding(data, card, today));
    if (owed <= 0.01) continue;
    const limit = Math.max(0, Number(card.limit) || 0);
    const utilizationPct = limit > 0 ? Math.round((owed / limit) * 100) : 0;

    // Pick the single most relevant due date in the window (prefer overdue/due-today, else nearest upcoming).
    let chosen: { due: string; daysAway: number; paidThisCycle: number } | null = null;
    for (const period of months) {
      const due = cardDueDateForMonth(card, period);
      const daysAway = Math.round((Date.parse(`${due}T00:00:00Z`) - todayMs) / 86_400_000);
      if (daysAway < -overdueWindowDays || daysAway > horizonDays) continue;

      const cycleStart = addDays(due, -20);
      const paidThisCycle = data.transactions
        .filter(t => t.cardId === card.id && t.loanAction === "cardPayment" && String(t.date) >= cycleStart && String(t.date) <= today)
        .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

      // If past due, only flag overdue if the card actually carried a balance on the due date itself
      // (so a brand-new purchase made *after* paying off the statement isn't falsely marked overdue).
      if (daysAway < 0 && cardOutstanding(data, card, due) <= 0.01) continue;

      if (!chosen || (daysAway <= 0 && chosen.daysAway > 0) || (daysAway > 0 && chosen.daysAway > 0 && daysAway < chosen.daysAway) || (daysAway <= 0 && chosen.daysAway <= 0 && daysAway > chosen.daysAway)) {
        chosen = { due, daysAway, paidThisCycle: Math.round(paidThisCycle * 100) / 100 };
      }
    }

    if (chosen) {
      out.push({
        card,
        due: chosen.due,
        daysAway: chosen.daysAway,
        owed,
        limit,
        utilizationPct,
        paidThisCycle: chosen.paidThisCycle,
        overdue: chosen.daysAway < 0,
        dueToday: chosen.daysAway === 0,
      });
    }
  }

  return out.sort((a, b) => a.daysAway - b.daysAway || b.owed - a.owed);
}

export function planNotifications(data: FinanceData, preferences: NotificationPreferencesInput, now = new Date()): PlannedNotification[] {
  const today = dateInZone(now, preferences.timeZone);
  const month = today.slice(0, 7);
  const timestamp = now.getTime();
  const planned: PlannedNotification[] = [];
  const showAmounts = preferences.showAmounts !== false;
  const reminderDays = Math.max(0, Math.min(30, Number(preferences.reminderDaysBefore) || 0));
  const cardEnabled = preferences.creditCardEnabled !== false;
  const cardDays = Math.max(0, Math.min(14, Number.isFinite(Number(preferences.creditCardDaysBefore)) ? Number(preferences.creditCardDaysBefore) : DEFAULT_EXTRA_PREFS.creditCardDaysBefore));
  const utilEnabled = preferences.highUtilizationEnabled !== false;

  // 1. Recurring payment reminders
  if (preferences.recurringEnabled) {
    for (const recurring of data.recurring) {
      if (recurring.active === "no") continue;
      for (const due of occurrencesInRange(recurring, addDays(today, -1), addDays(today, reminderDays))) {
        const daysAway = Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
        if (daysAway !== 0 && daysAway !== reminderDays && daysAway !== -1) continue;
        if (occurrencePaid(recurring, data, due)) continue;
        const amountText = showAmounts ? ` · ${formatMoney(Number(recurring.amount), preferences.currency)}` : "";
        const schedule = frequencyLabel(recurring);
        const url = `/?view=recurring&month=${due.slice(0, 7)}`;
        const title = daysAway < 0
          ? `Overdue bill — ${recurring.name}`
          : daysAway === 0
            ? `Due today — ${recurring.name}`
            : `Upcoming bill in ${daysAway}d — ${recurring.name}`;
        const body = daysAway < 0
          ? `Was due ${shortDate(due)}${amountText} (${schedule}). Tap to mark paid when settled.`
          : daysAway === 0
            ? `Scheduled for today${amountText} (${schedule}). Tap to record your payment.`
            : `Due ${shortDate(due)}${amountText} (${schedule}). Heads up from dailywise.`;
        planned.push({
          kind: "recurring",
          targetKey: `${recurring.id}:${due}:${daysAway}`,
          sentDate: today,
          message: {
            kind: "recurring",
            title,
            body,
            url,
            tag: `bill-${recurring.id}-${due}`.slice(0, 60),
            urgency: daysAway <= 0 ? "high" : "normal",
            requireInteraction: daysAway <= 0,
            vibrate: daysAway <= 0 ? [160, 80, 160] : [100],
            timestamp,
            actions: [
              { action: "open", title: daysAway <= 0 ? "Mark paid" : "View bill", url },
              { action: "dismiss", title: "Dismiss" },
            ],
          },
        });
      }
    }
  }

  // 2. Credit card payment reminders
  if (cardEnabled) {
    const reminders = upcomingCardReminders(data, today, Math.max(cardDays, 1), 1);
    for (const item of reminders) {
      const { card, due, daysAway, owed, utilizationPct, paidThisCycle } = item;
      if (daysAway !== 0 && daysAway !== cardDays && daysAway !== -1) continue;
      const amountText = showAmounts ? ` · ${formatMoney(owed, preferences.currency)} owed` : "";
      const utilText = utilizationPct >= 30 ? ` · ${utilizationPct}% used` : "";
      const partialNote = paidThisCycle > 0 && showAmounts ? ` (${formatMoney(paidThisCycle, preferences.currency)} paid this cycle)` : "";
      const url = "/?view=credit-cards";
      const title = daysAway < 0
        ? `Card payment overdue — ${card.name}`
        : daysAway === 0
          ? `Card bill due today — ${card.name}`
          : `Card due in ${daysAway}d — ${card.name}`;
      const body = daysAway < 0
        ? `Was due ${shortDate(due)}${amountText}${partialNote}. Pay promptly to avoid late fees & interest.`
        : daysAway === 0
          ? `Due today${amountText}${utilText}. Pay before cut-off to protect your grace period.`
          : `Due ${shortDate(due)}${amountText}${utilText}. Plan your payment early to stay interest-free.`;
      planned.push({
        kind: "credit-card",
        targetKey: `${card.id}:${due}:${daysAway}`,
        sentDate: today,
        message: {
          kind: "credit-card",
          title,
          body,
          url,
          tag: `card-${card.id}-${due}`.slice(0, 60),
          urgency: daysAway <= 0 ? "high" : "normal",
          requireInteraction: daysAway <= 0,
          vibrate: daysAway <= 0 ? [180, 90, 180] : [110, 60, 110],
          timestamp,
          actions: [
            { action: "open", title: "Pay card", url },
            { action: "dismiss", title: "Dismiss" },
          ],
        },
      });
    }
  }

  // 3. High credit-card utilization alert (at most once per card per calendar month)
  if (cardEnabled && utilEnabled) {
    for (const card of data.creditCards) {
      const limit = Number(card.limit) || 0;
      if (limit <= 0) continue;
      const owed = Math.max(0, cardOutstanding(data, card, today));
      const pct = Math.round((owed / limit) * 100);
      if (pct < 80) continue;
      const amountText = showAmounts ? ` (${formatMoney(owed, preferences.currency)} of ${formatMoney(limit, preferences.currency)})` : "";
      planned.push({
        kind: "credit-card-util",
        targetKey: `${card.id}:util`,
        sentDate: month, // deduplicated once per calendar month
        message: {
          kind: "credit-card-util",
          title: `High utilization · ${pct}% on ${card.name}`,
          body: `Your card is at ${pct}% of its limit${amountText}. Paying down below 30% helps protect your credit score.`,
          url: "/?view=credit-cards",
          tag: `card-util-${card.id}-${month}`.slice(0, 60),
          urgency: "normal",
          vibrate: [100, 60, 100],
          timestamp,
          actions: [
            { action: "open", title: "Open card", url: "/?view=credit-cards" },
            { action: "dismiss", title: "Dismiss" },
          ],
        },
      });
    }
  }

  // 4. Daily expense digest
  if (preferences.digestEnabled) {
    const yesterday = addDays(today, -1);
    const expenses = data.transactions.filter(t => t.type === "expense" && isOperatingTransaction(t) && String(t.date) === yesterday);
    const spent = expenses.reduce((total, t) => total + (Number(t.amount) || 0), 0);
    const url = `/?view=transactions&month=${yesterday.slice(0, 7)}`;
    const body = expenses.length
      ? showAmounts
        ? `${formatMoney(spent, preferences.currency)} across ${expenses.length} expense${expenses.length === 1 ? "" : "s"} on ${shortDate(yesterday)}. Tap for your breakdown.`
        : `${expenses.length} expense${expenses.length === 1 ? "" : "s"} logged on ${shortDate(yesterday)}. Open dailywise to review.`
      : `Zero expenses logged on ${shortDate(yesterday)}. Nice calm spending day — keep it up!`;
    planned.push({
      kind: "digest",
      targetKey: yesterday,
      sentDate: today,
      message: {
        kind: "digest",
        title: expenses.length ? "Daily spending recap · dailywise" : "No-spend day · dailywise",
        body,
        url,
        tag: `digest-${yesterday}`,
        urgency: "low",
        timestamp,
        actions: [
          { action: "open", title: "Review activity", url },
          { action: "dismiss", title: "Dismiss" },
        ],
      },
    });
  }

  return planned;
}
