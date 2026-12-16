import { NextResponse } from "next/server";
import { authenticatedUser, supabaseConfigured } from "@/lib/supabase-server";
import { rateLimited } from "@/lib/assistant-limit";
import { BROKER_CATALOG, brokerMeta, isBrokerId } from "@/lib/brokers/catalog";
import { getBrokerAdapter } from "@/lib/brokers/registry";
import {
  callbackUrlFor,
  deleteBrokerConnection,
  encryptionConfigured,
  getBrokerConnection,
  listBrokerConnections,
  listBrokerSnapshots,
  sanitizeAccountKey,
  saveBrokerConnection,
  signOAuthState,
  toPublicConnection,
} from "@/lib/brokers/store";
import { BrokerApiError, type StoredBrokerConnection } from "@/lib/brokers/types";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const callbacks = Object.fromEntries(BROKER_CATALOG.map(b => [b.id, callbackUrlFor(request, b.id)]));
  if (!supabaseConfigured()) {
    return NextResponse.json({
      configured: false,
      encryptionReady: encryptionConfigured(),
      catalog: BROKER_CATALOG,
      callbacks,
      connections: [],
      snapshots: [],
    });
  }
  try {
    const user = await authenticatedUser(request);
    const [connections, snapshots] = await Promise.all([
      listBrokerConnections(user.id),
      listBrokerSnapshots(user.id),
    ]);
    return NextResponse.json({
      configured: true,
      encryptionReady: encryptionConfigured(),
      catalog: BROKER_CATALOG,
      callbacks,
      connections: connections.map(toPublicConnection),
      snapshots,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not load broker connections." },
      { status: 401 },
    );
  }
}

export async function POST(request: Request) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: "Sign in to your account to connect a real broker. You can still explore the sample portfolio in Demo Mode." }, { status: 503 });
  }
  try {
    const user = await authenticatedUser(request);
    if (rateLimited("broker:connect", user.id, 20, 300_000)) {
      return NextResponse.json({ error: "Too many connection attempts. Please wait a few minutes." }, { status: 429 });
    }
    const body = (await request.json()) as Record<string, unknown>;
    const brokerId = body.brokerId;
    if (!isBrokerId(brokerId)) {
      return NextResponse.json({ error: "Choose a supported broker." }, { status: 400 });
    }
    const meta = brokerMeta(brokerId);
    const adapter = getBrokerAdapter(brokerId);
    const accountKey = sanitizeAccountKey(body.accountKey || "primary");
    const label = String(body.label || "").trim().slice(0, 60) || (accountKey === "primary" ? meta.shortName : `${meta.shortName} (${accountKey})`);
    const mode = String(body.mode || (meta.authFlow === "token" ? "direct" : "oauth"));
    const existing = await getBrokerConnection(user.id, brokerId, accountKey);

    const apiKey = typeof body.apiKey === "string" && body.apiKey.trim() ? body.apiKey.trim() : existing?.apiKey;
    const apiSecret = typeof body.apiSecret === "string" && body.apiSecret.trim() ? body.apiSecret.trim() : existing?.apiSecret;
    const clientId = typeof body.clientId === "string" && body.clientId.trim() ? body.clientId.trim() : existing?.clientId;
    const sandbox = Boolean(body.sandbox);

    if (mode === "oauth") {
      if (!adapter.buildAuthUrl) {
        return NextResponse.json({ error: `${meta.name} does not use OAuth redirect. Use direct token connection.` }, { status: 400 });
      }
      if (!apiKey) {
        return NextResponse.json({ error: `Enter your ${meta.shortName} API Key / App ID.` }, { status: 400 });
      }
      if ((brokerId === "upstox" || brokerId === "zerodha" || brokerId === "fyers") && !apiSecret) {
        return NextResponse.json({ error: `Enter your ${meta.shortName} API Secret.` }, { status: 400 });
      }
      const pending: StoredBrokerConnection = {
        ...existing,
        brokerId,
        accountKey,
        label,
        apiKey,
        apiSecret,
        clientId,
        sandbox,
        status: existing?.accessToken ? existing.status : "pending_oauth",
        lastError: undefined,
      };
      await saveBrokerConnection(user.id, pending);
      const redirectUri = callbackUrlFor(request, brokerId);
      const state = await signOAuthState({ uid: user.id, brokerId, accountKey });
      const authUrl = adapter.buildAuthUrl(pending, redirectUri, state);

      const response = NextResponse.json({
        ok: true,
        mode: "oauth",
        authUrl,
        redirectUri,
        connection: toPublicConnection(pending),
      });
      // Short-lived HttpOnly cookie as CSRF binding & fallback for brokers that omit state on redirect.
      const isHttps = redirectUri.startsWith("https://");
      response.cookies.set("dw_broker_state", state, {
        httpOnly: true,
        sameSite: "lax",
        secure: isHttps,
        path: "/api/brokers/callback",
        maxAge: 600,
      });
      return response;
    }

    // Direct token / ephemeral MPIN+TOTP login (PIN/TOTP are NEVER saved)
    if (!adapter.connectDirect) {
      return NextResponse.json({ error: `${meta.name} requires OAuth login.` }, { status: 400 });
    }
    const result = await adapter.connectDirect({
      apiKey,
      apiSecret,
      clientId,
      accessToken: typeof body.accessToken === "string" ? body.accessToken.trim() : undefined,
      pin: typeof body.pin === "string" ? body.pin.trim() : undefined,
      totp: typeof body.totp === "string" ? body.totp.trim() : undefined,
      sandbox,
    });
    const connected: StoredBrokerConnection = {
      brokerId,
      accountKey,
      label,
      apiKey,
      apiSecret,
      clientId,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      feedToken: result.feedToken,
      tokenExpiresAt: result.tokenExpiresAt,
      sandbox,
      status: "connected",
      connectedAt: existing?.connectedAt || new Date().toISOString(),
      lastSyncedAt: existing?.lastSyncedAt,
      lastError: undefined,
      profile: result.profile || existing?.profile,
    };
    await saveBrokerConnection(user.id, connected);
    return NextResponse.json({ ok: true, mode: "direct", connection: toPublicConnection(connected) });
  } catch (error) {
    const status = error instanceof BrokerApiError
      ? error.code === "RATE_LIMITED" ? 429 : error.code === "UNAVAILABLE" ? 502 : 400
      : 400;
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not connect broker account." },
      { status },
    );
  }
}

export async function DELETE(request: Request) {
  if (!supabaseConfigured()) {
    return NextResponse.json({ error: "Account service is not available." }, { status: 503 });
  }
  try {
    const user = await authenticatedUser(request);
    const body = (await request.json()) as Record<string, unknown>;
    const brokerId = body.brokerId;
    const accountKey = sanitizeAccountKey(body.accountKey || "primary");
    if (!isBrokerId(brokerId)) {
      return NextResponse.json({ error: "Invalid broker." }, { status: 400 });
    }
    const existing = await getBrokerConnection(user.id, brokerId, accountKey);
    if (existing?.accessToken && body.revoke !== false) {
      const adapter = getBrokerAdapter(brokerId);
      await adapter.revokeSession?.(existing).catch(() => undefined);
    }
    await deleteBrokerConnection(user.id, brokerId, accountKey);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not disconnect broker account." },
      { status: 400 },
    );
  }
}
