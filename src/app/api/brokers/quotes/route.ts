import { NextResponse } from "next/server";
import { authenticatedUser, supabaseConfigured } from "@/lib/supabase-server";
import { rateLimited } from "@/lib/assistant-limit";
import { getBrokerAdapter } from "@/lib/brokers/registry";
import { connectionIdOf, listBrokerConnections, listBrokerSnapshots } from "@/lib/brokers/store";
import type { QuoteTick } from "@/lib/brokers/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: "Account service is not available." }, { status: 503 });
  }
  try {
    const user = await authenticatedUser(request);
    // Max 20 quote refreshes per 5 minutes per user (prevents excessive polling).
    if (rateLimited("broker:quotes", user.id, 20, 300_000)) {
      return NextResponse.json({ error: "Quote refresh rate limit reached. Please wait briefly." }, { status: 429 });
    }
    const body = (await request.json().catch(() => ({}))) as { connectionIds?: unknown };
    const filterIds = Array.isArray(body.connectionIds) ? new Set(body.connectionIds.map(String)) : null;

    const [connections, snapshots] = await Promise.all([
      listBrokerConnections(user.id),
      listBrokerSnapshots(user.id),
    ]);
    const snapMap = new Map(snapshots.map(s => [s.connectionId, s]));
    const ticks: QuoteTick[] = [];
    const errors: Record<string, string> = {};

    for (const conn of connections) {
      const cid = connectionIdOf(conn.brokerId, conn.accountKey);
      if (filterIds && !filterIds.has(cid)) continue;
      if (conn.status !== "connected" || !conn.accessToken) continue;
      const snap = snapMap.get(cid);
      if (!snap?.holdings.length) continue;
      const adapter = getBrokerAdapter(conn.brokerId);
      if (!adapter.fetchQuotes) continue;
      try {
        const fetched = await adapter.fetchQuotes(conn, snap.holdings);
        ticks.push(...fetched);
      } catch (err) {
        errors[cid] = err instanceof Error ? err.message : "Quote unavailable";
      }
    }
    return NextResponse.json({ ok: true, ticks, errors, fetchedAt: new Date().toISOString() });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not refresh quotes." },
      { status: 401 },
    );
  }
}
