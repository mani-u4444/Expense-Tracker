import { NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/supabase-server";
import { quoteOne, type MarketProvider, type QuoteInput } from "@/lib/market-quotes";

export const dynamic = "force-dynamic";
const providers: MarketProvider[] = ["goldapi", "mfapi", "finnhub", "twelvedata"];

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const assets = body.assets as QuoteInput[];
    const currency = String(body.currency || "USD").toUpperCase();
    if (!Array.isArray(assets) || assets.length > 20 || !/^[A-Z]{3}$/.test(currency) || assets.some(a => !a || typeof a.id !== "string" || a.id.length > 100 || typeof a.symbol !== "string" || a.symbol.length > 32 || !providers.includes(a.provider))) return NextResponse.json({ error: "Enter up to 20 valid assets and a display currency." }, { status: 400 });
    const needsKey = assets.some(a => a.provider === "finnhub" || a.provider === "twelvedata");
    const user = needsKey ? await authenticatedUser(request).catch(() => null) : null;
    const results = await Promise.all(assets.map(asset => quoteOne(asset, currency, user?.id)));
    return NextResponse.json({ results, fetchedAt: new Date().toISOString() });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not fetch market prices." }, { status: 401 });
  }
}
