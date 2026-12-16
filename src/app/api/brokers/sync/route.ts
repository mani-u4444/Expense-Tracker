import { NextResponse } from "next/server";
import { authenticatedUser, supabaseConfigured } from "@/lib/supabase-server";
import { rateLimited } from "@/lib/assistant-limit";
import { isBrokerId } from "@/lib/brokers/catalog";
import { appendSnapshotHistory, dedupeByKey, dedupeHoldings, round2 } from "@/lib/brokers/pnl";
import { getBrokerAdapter } from "@/lib/brokers/registry";
import {
  connectionIdOf,
  getBrokerSnapshot,
  listBrokerConnections,
  listBrokerSnapshots,
  sanitizeAccountKey,
  saveBrokerConnection,
  saveBrokerSnapshot,
  toPublicConnection,
} from "@/lib/brokers/store";
import {
  BrokerApiError,
  type BrokerOrder,
  type BrokerSnapshot,
  type BrokerTrade,
  type MutualFundHolding,
  type MutualFundSip,
  type StoredBrokerConnection,
} from "@/lib/brokers/types";

export const dynamic = "force-dynamic";

async function syncOne(userId: string, initialConn: StoredBrokerConnection): Promise<{ ok: boolean; error?: string; code?: string }> {
  const adapter = getBrokerAdapter(initialConn.brokerId);
  const connectionId = connectionIdOf(initialConn.brokerId, initialConn.accountKey);
  let conn = initialConn;

  const runFetch = async (active: StoredBrokerConnection) => {
    const warnings: string[] = [];
    const holdings = dedupeHoldings(await adapter.fetchHoldings(active, connectionId));

    let mutualFunds: MutualFundHolding[] = [];
    let mfSips: MutualFundSip[] = [];
    let mfOrders: BrokerOrder[] = [];
    if (adapter.meta.capabilities.mutualFundHoldings && adapter.fetchMutualFunds) {
      try {
        const mf = await adapter.fetchMutualFunds(active, connectionId);
        mutualFunds = dedupeByKey(mf.holdings);
        mfSips = dedupeByKey(mf.sips);
        mfOrders = dedupeByKey(mf.orders);
      } catch (err) {
        warnings.push(`Mutual funds: ${err instanceof Error ? err.message : "unavailable"}`);
      }
    }

    let orders: BrokerOrder[] = [];
    if (adapter.meta.capabilities.orderBook && adapter.fetchOrders) {
      try {
        orders = dedupeByKey([...(await adapter.fetchOrders(active, connectionId)), ...mfOrders]);
      } catch (err) {
        warnings.push(`Order book: ${err instanceof Error ? err.message : "unavailable"}`);
      }
    } else if (mfOrders.length) {
      orders = mfOrders;
    }

    let trades: BrokerTrade[] = [];
    if (adapter.meta.capabilities.tradeBook && adapter.fetchTrades) {
      try {
        trades = dedupeByKey(await adapter.fetchTrades(active, connectionId));
      } catch (err) {
        warnings.push(`Trade book: ${err instanceof Error ? err.message : "unavailable"}`);
      }
    }

    const prev = await getBrokerSnapshot(userId, active.brokerId, active.accountKey);
    // Merge previously observed executed trades so multi-day trade history accumulates without duplicates.
    const mergedTrades = dedupeByKey([...(prev?.trades || []), ...trades]).slice(0, 500);
    const syncedAt = new Date().toISOString();
    const invested = round2(holdings.reduce((s, h) => s + h.quantity * h.averagePrice, 0));
    const value = round2(holdings.reduce((s, h) => s + h.quantity * h.lastPrice, 0));

    const snapshot: BrokerSnapshot = {
      connectionId,
      brokerId: active.brokerId,
      brokerLabel: active.label,
      syncedAt,
      holdings,
      mutualFunds,
      mfSips,
      orders,
      trades: mergedTrades,
      warnings,
      history: appendSnapshotHistory(prev?.history, syncedAt, invested, value),
    };
    await saveBrokerSnapshot(userId, active.brokerId, active.accountKey, snapshot);
    await saveBrokerConnection(userId, { ...active, status: "connected", lastSyncedAt: syncedAt, lastError: undefined });
  };

  try {
    await runFetch(conn);
    return { ok: true };
  } catch (err) {
    if (err instanceof BrokerApiError && err.code === "TOKEN_EXPIRED" && adapter.refreshSession && conn.refreshToken) {
      try {
        const renewed = await adapter.refreshSession(conn);
        conn = {
          ...conn,
          accessToken: renewed.accessToken,
          refreshToken: renewed.refreshToken ?? conn.refreshToken,
          feedToken: renewed.feedToken ?? conn.feedToken,
          tokenExpiresAt: renewed.tokenExpiresAt ?? conn.tokenExpiresAt,
        };
        await runFetch(conn);
        return { ok: true };
      } catch {
        /* fall through to mark expired */
      }
    }
    const code = err instanceof BrokerApiError ? err.code : "UNAVAILABLE";
    const message = err instanceof Error ? err.message : "Sync failed.";
    await saveBrokerConnection(userId, {
      ...conn,
      status: code === "TOKEN_EXPIRED" ? "token_expired" : "error",
      lastError: message,
    });
    return { ok: false, error: message, code };
  }
}

export async function POST(request: Request) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: "Account service is not available." }, { status: 503 });
  }
  try {
    const user = await authenticatedUser(request);
    if (rateLimited("broker:sync", user.id, 30, 300_000)) {
      return NextResponse.json({ error: "Sync rate limit reached. Please wait a minute before syncing again." }, { status: 429 });
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const all = await listBrokerConnections(user.id);
    let targets = all.filter(c => Boolean(c.accessToken));
    if (isBrokerId(body.brokerId)) {
      const key = body.accountKey ? sanitizeAccountKey(body.accountKey) : null;
      targets = all.filter(c => c.brokerId === body.brokerId && (!key || c.accountKey === key));
    }
    if (!targets.length) {
      return NextResponse.json({ error: "No connected broker account to synchronize." }, { status: 400 });
    }
    const results: Record<string, { ok: boolean; error?: string; code?: string }> = {};
    for (const conn of targets) {
      results[connectionIdOf(conn.brokerId, conn.accountKey)] = await syncOne(user.id, conn);
    }
    const [connections, snapshots] = await Promise.all([
      listBrokerConnections(user.id),
      listBrokerSnapshots(user.id),
    ]);
    return NextResponse.json({
      ok: Object.values(results).some(r => r.ok),
      results,
      connections: connections.map(toPublicConnection),
      snapshots,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not sync broker portfolio." },
      { status: 401 },
    );
  }
}
