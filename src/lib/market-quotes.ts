import "server-only";
import { getQuoteKey } from "@/lib/quote-keys";

export type MarketProvider = "goldapi" | "mfapi" | "finnhub" | "twelvedata";
export type QuoteInput = { id: string; provider: MarketProvider; symbol: string; unit?: string; quoteCurrency?: string };
export type QuoteResult = { id: string; provider: MarketProvider; symbol: string; price?: number; currency?: string; sourceCurrency?: string; asOf?: string; fetchedAt?: string; fxRate?: number; error?: string };
type RawQuote = { price: number; currency: string; asOf: string };
const cache = new Map<string, { until: number; value: RawQuote }>();
const validSymbol = /^[A-Za-z0-9._:\/-]{1,32}$/;
const validCurrency = /^[A-Z]{3}$/;
const TROY_OUNCE_GRAMS = 31.1034768;

async function json(url: string, ttl = 60) {
  const response = await fetch(url, { next: { revalidate: ttl }, signal: AbortSignal.timeout(8000), headers: { Accept: "application/json", "User-Agent": "dailywise-finance/1.0" } });
  if (!response.ok) throw new Error(`Price provider is unavailable (${response.status}).`);
  return response.json() as Promise<Record<string, unknown>>;
}
function isoDate(value: unknown): string {
  if (typeof value === "number" && value > 1_000_000_000) return new Date(value * 1000).toISOString();
  if (typeof value === "string" && /^\d{2}-\d{2}-\d{4}$/.test(value)) { const [day, month, year] = value.split("-"); return `${year}-${month}-${day}T00:00:00.000Z`; }
  if (typeof value === "string" && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  return new Date().toISOString();
}
async function rawQuote(input: QuoteInput, userId?: string): Promise<RawQuote> {
  const symbol = input.symbol.trim().toUpperCase();
  if (!validSymbol.test(symbol)) throw new Error("Enter a valid ticker, metal symbol, or mutual fund scheme code.");
  const native = input.provider === "mfapi" ? "INR" : input.provider === "goldapi" ? "USD" : (input.quoteCurrency || "USD").toUpperCase();
  if (!validCurrency.test(native)) throw new Error("Select the ticker's trading currency.");
  const key = `${input.provider}:${symbol}:${input.unit || ""}:${native}`;
  const cached = cache.get(key);
  if (cached && cached.until > Date.now()) return cached.value;
  let result: RawQuote;
  if (input.provider === "goldapi") {
    if (!["XAU", "XAG", "BTC", "ETH", "XPT", "XPD"].includes(symbol)) throw new Error("Use XAU, XAG, BTC, ETH, XPT, or XPD for the free metals/crypto feed.");
    const data = await json(`https://api.gold-api.com/price/${symbol}`, 60);
    let price = Number(data.price);
    if (symbol.startsWith("XA") || symbol === "XPT" || symbol === "XPD") {
      const unit = input.unit || "oz";
      if (unit === "g") price /= TROY_OUNCE_GRAMS;
      else if (unit === "kg") price *= 1000 / TROY_OUNCE_GRAMS;
      else if (unit !== "oz") throw new Error("Metal unit must be a troy ounce, gram, or kilogram.");
    }
    result = { price, currency: "USD", asOf: isoDate(data.updatedAt || data.updated_at) };
  } else if (input.provider === "mfapi") {
    if (!/^\d{4,8}$/.test(symbol)) throw new Error("Enter an Indian mutual fund scheme code, for example 125497.");
    const data = await json(`https://api.mfapi.in/mf/${symbol}/latest`, 3600);
    const rows = data.data as { date?: string; nav?: string }[] | undefined;
    result = { price: Number(rows?.[0]?.nav), currency: "INR", asOf: isoDate(rows?.[0]?.date) };
  } else if (input.provider === "finnhub") {
    const token = userId ? await getQuoteKey(userId, "finnhub") : null;
    if (!token) throw new Error("Add your free Finnhub API key in Settings to enable stock quotes.");
    const data = await json(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${encodeURIComponent(token)}`, 60);
    result = { price: Number(data.c), currency: native, asOf: isoDate(data.t) };
  } else if (input.provider === "twelvedata") {
    const token = userId ? await getQuoteKey(userId, "twelvedata") : null;
    if (!token) throw new Error("Add your free Twelve Data API key in Settings to enable this quote.");
    const data = await json(`https://api.twelvedata.com/price?symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(token)}`, 60);
    if (data.status === "error") throw new Error("Twelve Data could not price that symbol. Check its exchange coverage or free-tier limit.");
    result = { price: Number(data.price), currency: native, asOf: new Date().toISOString() };
  } else throw new Error("Unsupported price provider.");
  if (!Number.isFinite(result.price) || result.price <= 0) throw new Error("No valid quote was returned. Check the symbol, market hours, and API key.");
  if (cache.size > 200) cache.clear();
  cache.set(key, { value: result, until: Date.now() + (input.provider === "mfapi" ? 30 * 60_000 : 60_000) });
  return result;
}
export async function quoteOne(input: QuoteInput, targetCurrency: string, userId?: string): Promise<QuoteResult> {
  try {
    const quote = await rawQuote(input, userId);
    const target = targetCurrency.toUpperCase();
    if (!validCurrency.test(target)) throw new Error("Choose a valid display currency.");
    let fxRate = 1;
    if (quote.currency !== target) {
      const fx = await json(`https://open.er-api.com/v6/latest/${quote.currency}`, 3600);
      const rates = fx.rates as Record<string, number> | undefined;
      fxRate = Number(rates?.[target]);
      if (!Number.isFinite(fxRate) || fxRate <= 0) throw new Error(`No ${quote.currency}/${target} conversion is available. The quote was not applied.`);
    }
    return { id: input.id, provider: input.provider, symbol: input.symbol, price: Math.round(quote.price * fxRate * 1_000_000) / 1_000_000, currency: target, sourceCurrency: quote.currency, asOf: quote.asOf, fetchedAt: new Date().toISOString(), fxRate };
  } catch (error) {
    return { id: input.id, provider: input.provider, symbol: input.symbol, error: error instanceof Error ? error.message : "Quote unavailable." };
  }
}
