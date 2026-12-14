import type { FinanceData, RecordItem } from "./finance";

/* --------------------------------------------------------------------------------------------------
 * Flexible recurring-payment schedules.
 *
 * Existing recurring records only have `dayOfMonth` (monthly). This module adds an optional
 * `frequency` + `intervalDays` pair to the same payload, so weekly, fortnightly, quarterly,
 * 4-monthly, half-yearly, yearly and "every N days" payments work without any database migration:
 * records saved before this release have no `frequency` and are treated exactly as monthly.
 * ----------------------------------------------------------------------------------------------- */

export type RecurringFrequency = "weekly" | "fortnightly" | "monthly" | "quarterly" | "fourMonthly" | "customDays" | "halfYearly" | "yearly";

export type FrequencyMeta = { id: RecurringFrequency; label: string; chip: string; kind: "days" | "months"; step: number };

export const FREQUENCIES: FrequencyMeta[] = [
  { id: "weekly", label: "Weekly", chip: "Every week", kind: "days", step: 7 },
  { id: "fortnightly", label: "Fortnightly", chip: "Every 2 weeks", kind: "days", step: 14 },
  { id: "monthly", label: "Monthly", chip: "Every month", kind: "months", step: 1 },
  { id: "quarterly", label: "Every 3 months", chip: "Every 3 months", kind: "months", step: 3 },
  { id: "fourMonthly", label: "Every 4 months", chip: "Every 4 months", kind: "months", step: 4 },
  { id: "customDays", label: "Every N days", chip: "Custom interval", kind: "days", step: 0 },
  { id: "halfYearly", label: "Half-yearly", chip: "Every 6 months", kind: "months", step: 6 },
  { id: "yearly", label: "Yearly", chip: "Once a year", kind: "months", step: 12 },
];

const DAY_MS = 86_400_000;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const parseDay = (value: unknown): number => {
  const text = String(value || "");
  if (!DATE_RE.test(text)) return NaN;
  const time = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(time) ? Math.round(time / DAY_MS) : NaN;
};
const toDate = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);
const monthIndexOf = (day: number): number => { const d = new Date(day * DAY_MS); return d.getUTCFullYear() * 12 + d.getUTCMonth(); };
const daysInMonthIndex = (index: number): number => new Date(Date.UTC(Math.floor(index / 12), index % 12 + 1, 0)).getUTCDate();
const clampInt = (value: unknown, low: number, high: number, fallback: number): number => {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(low, Math.min(high, Math.round(n)));
};

export function frequencyOf(recurring: RecordItem): RecurringFrequency {
  const raw = String(recurring.frequency || "monthly");
  return (FREQUENCIES.find(entry => entry.id === raw)?.id || "monthly") as RecurringFrequency;
}
export function frequencyMeta(recurring: RecordItem): FrequencyMeta {
  return FREQUENCIES.find(entry => entry.id === frequencyOf(recurring)) || FREQUENCIES[2];
}
export function intervalDaysOf(recurring: RecordItem): number {
  const meta = frequencyMeta(recurring);
  if (meta.kind === "months") return 0;
  if (meta.id === "customDays") return clampInt(recurring.intervalDays, 1, 3_650, 30);
  return meta.step;
}
/** Human label, e.g. "Monthly", "Every 2 weeks", "Every 45 days". */
export function frequencyLabel(recurring: RecordItem): string {
  const meta = frequencyMeta(recurring);
  if (meta.id === "customDays") return `Every ${intervalDaysOf(recurring)} days`;
  return meta.chip;
}
export function isMonthBased(recurring: RecordItem): boolean {
  return frequencyMeta(recurring).kind === "months";
}
/** Anchor day: the date the schedule starts counting from. Falls back to a distant past for legacy rows. */
function anchorDayOf(recurring: RecordItem): number {
  const start = parseDay(recurring.startDate);
  return Number.isFinite(start) ? start : parseDay("2000-01-01");
}
function dueDayOf(recurring: RecordItem): number {
  const anchor = anchorDayOf(recurring);
  const anchorDate = new Date(anchor * DAY_MS);
  return clampInt(recurring.dayOfMonth, 1, 31, anchorDate.getUTCDate() || 1);
}
function endDayOf(recurring: RecordItem): number | null {
  const end = parseDay(recurring.endDate);
  return Number.isFinite(end) ? end : null;
}

/**
 * Every due date of a payment inside [from, to] (inclusive, YYYY-MM-DD), respecting the anchor
 * (start date) and optional end date. For legacy monthly records this returns exactly one date
 * per month — the same value `dueDateForMonth` always produced — so existing data is unchanged.
 */
export function occurrencesInRange(recurring: RecordItem, from: string, to: string): string[] {
  const fromDay = parseDay(from);
  const toDay = parseDay(to);
  if (!Number.isFinite(fromDay) || !Number.isFinite(toDay) || fromDay > toDay) return [];
  const endLimit = endDayOf(recurring);
  const last = endLimit !== null && endLimit < toDay ? endLimit : toDay;
  if (last < fromDay) return [];
  const anchor = anchorDayOf(recurring);
  const out: string[] = [];
  const meta = frequencyMeta(recurring);
  if (meta.kind === "days") {
    const step = intervalDaysOf(recurring);
    if (step < 1) return [];
    const firstK = Math.max(0, Math.ceil((fromDay - anchor) / step));
    for (let k = firstK, guard = 0; guard < 4_000; k++, guard++) {
      const day = anchor + k * step;
      if (day > last) break;
      out.push(toDate(day));
    }
    return out;
  }
  const step = Math.max(1, meta.step);
  const anchorIdx = monthIndexOf(anchor);
  const fromIdx = monthIndexOf(fromDay);
  const toIdx = monthIndexOf(last);
  if (toIdx < anchorIdx) return [];
  const offset = Math.max(0, fromIdx - anchorIdx);
  const firstIdx = anchorIdx + Math.ceil(offset / step) * step;
  const dueDay = dueDayOf(recurring);
  for (let idx = firstIdx, guard = 0; idx <= toIdx && guard < 1_200; idx += step, guard++) {
    const date = new Date(Date.UTC(Math.floor(idx / 12), idx % 12, Math.min(dueDay, daysInMonthIndex(idx))));
    const day = Math.round(date.getTime() / DAY_MS);
    if (day < fromDay || day > last) continue;
    if (day < anchor) continue; // a start date later than this month's due day defers the first run
    out.push(toDate(day));
  }
  return out;
}

export function occurrencesInMonth(recurring: RecordItem, month: string): string[] {
  const first = parseDay(`${month}-01`);
  if (!Number.isFinite(first)) return [];
  const idx = monthIndexOf(first);
  return occurrencesInRange(recurring, `${month}-01`, toDate(first + daysInMonthIndex(idx) - 1));
}

/** First occurrence strictly after (`inclusive = false`) or on/after (`true`) the given date. */
export function nextOccurrence(recurring: RecordItem, date: string, inclusive = true): string | null {
  const day = parseDay(date);
  if (!Number.isFinite(day)) return null;
  const matches = occurrencesInRange(recurring, toDate(day), toDate(day + 3_700));
  return matches.find(entry => (inclusive ? entry >= date : entry > date)) || null;
}

/** A payment occurrence counts as paid when a transaction linked to it lands inside its own period. */
export function occurrencePaid(recurring: RecordItem, data: FinanceData, occurrence: string): boolean {
  const linked = data.transactions.filter(entry => entry.recurringId === recurring.id);
  if (frequencyOf(recurring) === "monthly") {
    // Legacy behaviour: any linked transaction inside the calendar month settles the month.
    return linked.some(entry => String(entry.date).startsWith(occurrence.slice(0, 7)));
  }
  const next = nextOccurrence(recurring, occurrence, false) || "9999-12-31";
  return linked.some(entry => String(entry.date) >= occurrence && String(entry.date) < next);
}

export type OccurrenceStatus = "paid" | "upcoming" | "due" | "overdue" | "inactive";
export function occurrenceStatus(recurring: RecordItem, data: FinanceData, occurrence: string, today = new Date().toISOString().slice(0, 10)): OccurrenceStatus {
  if (recurring.active === "no") return "inactive";
  if (occurrencePaid(recurring, data, occurrence)) return "paid";
  return occurrence < today ? "overdue" : occurrence === today ? "due" : "upcoming";
}

export type MonthSummary = { occurrences: string[]; paidOccurrences: number; status: OccurrenceStatus; due: string | null; nextAfter: string | null };
/** Rolls all of a payment's occurrences in one month into the single status the UI used to compute. */
export function recurringMonthSummary(recurring: RecordItem, data: FinanceData, month: string, today = new Date().toISOString().slice(0, 10)): MonthSummary {
  const occurrences = occurrencesInMonth(recurring, month);
  const nextAfter = nextOccurrence(recurring, `${month}-28`, false);
  if (recurring.active === "no") return { occurrences, paidOccurrences: 0, status: "inactive", due: occurrences[0] || null, nextAfter };
  if (!occurrences.length) return { occurrences, paidOccurrences: 0, status: "inactive", due: null, nextAfter };
  const states = occurrences.map(date => ({ date, paid: occurrencePaid(recurring, data, date) }));
  const paidOccurrences = states.filter(entry => entry.paid).length;
  const open = states.find(entry => !entry.paid);
  if (!open) return { occurrences, paidOccurrences, status: "paid", due: occurrences[occurrences.length - 1], nextAfter };
  const status: OccurrenceStatus = open.date < today ? "overdue" : open.date === today ? "due" : "upcoming";
  return { occurrences, paidOccurrences, status, due: open.date, nextAfter };
}
