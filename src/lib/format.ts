/**
 * Shared, locale-aware formatting helpers used across dailywise.
 * Uses Indian lakh/crore grouping (`en-IN`) for INR and 0 fraction digits for JPY.
 */

export function formatMoney(value: number, currency: string, opts?: { digits?: number; sign?: boolean }): string {
  const safe = Number.isFinite(value) ? value : 0;
  const code = currency || "USD";
  const locale = code === "INR" ? "en-IN" : "en-US";
  const defaultDigits = code === "JPY" ? 0 : 2;
  const digits = opts?.digits !== undefined ? (code === "JPY" ? 0 : opts.digits) : defaultDigits;
  const text = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: code,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(safe);
  if (opts?.sign && safe > 0) return `+${text}`;
  return text;
}

export function formatCompactMoney(value: number, currency: string): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? "−" : "";
  if (currency === "INR") {
    if (abs >= 10_000_000) return `${sign}₹${(abs / 10_000_000).toFixed(1)}Cr`;
    if (abs >= 100_000) return `${sign}₹${(abs / 100_000).toFixed(1)}L`;
    if (abs >= 1_000) return `${sign}₹${Math.round(abs / 1_000)}k`;
    return `${sign}₹${Math.round(abs)}`;
  }
  const symbol = currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : "";
  if (abs >= 1_000_000) return `${sign}${symbol}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${symbol}${Math.round(abs / 1_000)}k`;
  return `${sign}${symbol}${Math.round(abs)}`;
}

export function formatDay(date: string, includeYear = true): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-US", includeYear ? { month: "short", day: "numeric", year: "numeric" } : { month: "short", day: "numeric" });
}

export function formatMonth(month: string): string {
  const parsed = new Date(`${month}-01T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return month;
  return parsed.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}

export function shiftYearMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function formatDayHeading(date: string, today: string): string {
  if (date === today) return "Today";
  const y = new Date(`${today}T12:00:00`);
  y.setDate(y.getDate() - 1);
  if (date === y.toISOString().slice(0, 10)) return "Yesterday";
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return parsed.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: date.slice(0, 4) !== today.slice(0, 4) ? "numeric" : undefined });
}
