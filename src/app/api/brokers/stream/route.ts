import { NextResponse } from "next/server";
import { authenticatedUser, supabaseConfigured } from "@/lib/supabase-server";
import { rateLimited } from "@/lib/assistant-limit";
import { isBrokerId } from "@/lib/brokers/catalog";
import { getBrokerAdapter } from "@/lib/brokers/registry";
import { getBrokerConnection, getBrokerSnapshot, sanitizeAccountKey } from "@/lib/brokers/store";

export const dynamic = "force-dynamic";

/**
 * Authorizes a live market-data stream for one connected broker account.
 * - For Upstox: returns the single-use `authorized_redirect_uri` (ephemeral code only;
 *   the user's access token is NEVER returned to the browser).
 * - For brokers whose WebSocket requires sending the access token directly, returns
 *   `{ mode: "quote-refresh" }` so the client uses rate-limited server-side quotes instead.
 */
export async function POST(request: Request) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: "Account service is not available." }, { status: 503 });
  }
  try {
    const user = await authenticatedUser(request);
    if (rateLimited("broker:stream", user.id, 20, 300_000)) {
      return NextResponse.json({ error: "Too many stream authorization requests. Please wait." }, { status: 429 });
    }
    const body = (await request.json()) as Record<string, unknown>;
    const brokerId = body.brokerId;
    const accountKey = sanitizeAccountKey(body.accountKey || "primary");
    if (!isBrokerId(brokerId)) {
      return NextResponse.json({ error: "Invalid broker." }, { status: 400 });
    }
    const [conn, snap] = await Promise.all([
      getBrokerConnection(user.id, brokerId, accountKey),
      getBrokerSnapshot(user.id, brokerId, accountKey),
    ]);
    if (!conn || !conn.accessToken || conn.status !== "connected") {
      return NextResponse.json({ error: "Broker account is not connected or its session has expired." }, { status: 400 });
    }
    const adapter = getBrokerAdapter(brokerId);
    const holdings = snap?.holdings || [];
    const auth = adapter.authorizeStream
      ? await adapter.authorizeStream(conn, holdings)
      : { mode: "quote-refresh" as const, reason: "Streaming is unavailable for this broker.", recommendedIntervalSec: 30 };
    return NextResponse.json({ ok: true, stream: auth });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not authorize live stream." },
      { status: 400 },
    );
  }
}
