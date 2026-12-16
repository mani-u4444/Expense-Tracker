import { NextResponse } from "next/server";
import { authenticatedUser, supabaseConfigured } from "@/lib/supabase-server";
import { rateLimited } from "@/lib/assistant-limit";
import { isBrokerId } from "@/lib/brokers/catalog";
import { getBrokerAdapter } from "@/lib/brokers/registry";
import { getBrokerConnection, getBrokerSnapshot, sanitizeAccountKey } from "@/lib/brokers/store";
import type { HistoryRange } from "@/lib/brokers/types";

export const dynamic = "force-dynamic";

const RANGES: HistoryRange[] = ["1W", "1M", "3M", "1Y"];

export async function GET(request: Request) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: "Account service is not available." }, { status: 503 });
  }
  try {
    const user = await authenticatedUser(request);
    if (rateLimited("broker:history", user.id, 40, 300_000)) {
      return NextResponse.json({ error: "Too many chart requests. Please wait a moment." }, { status: 429 });
    }
    const url = new URL(request.url);
    const brokerId = url.searchParams.get("brokerId");
    const accountKey = sanitizeAccountKey(url.searchParams.get("accountKey") || "primary");
    const holdingKey = url.searchParams.get("holdingKey") || "";
    const rawRange = (url.searchParams.get("range") || "1M").toUpperCase();
    const range: HistoryRange = RANGES.includes(rawRange as HistoryRange) ? (rawRange as HistoryRange) : "1M";

    if (!isBrokerId(brokerId) || !holdingKey) {
      return NextResponse.json({ error: "Missing brokerId or holdingKey." }, { status: 400 });
    }
    const [conn, snap] = await Promise.all([
      getBrokerConnection(user.id, brokerId, accountKey),
      getBrokerSnapshot(user.id, brokerId, accountKey),
    ]);
    if (!conn || !conn.accessToken) {
      return NextResponse.json({ error: "Broker account is not connected." }, { status: 400 });
    }
    const holding = snap?.holdings.find(h => h.key === holdingKey);
    if (!holding) {
      return NextResponse.json({ error: "Holding not found in synced snapshot." }, { status: 404 });
    }
    const adapter = getBrokerAdapter(brokerId);
    if (!adapter.fetchHistory) {
      return NextResponse.json({ error: `${adapter.meta.name} does not support historical candles.` }, { status: 400 });
    }
    const candles = await adapter.fetchHistory(conn, holding, range);
    return NextResponse.json({ ok: true, range, candles });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not load historical chart." },
      { status: 400 },
    );
  }
}
