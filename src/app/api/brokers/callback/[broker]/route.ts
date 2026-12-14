import { NextResponse } from "next/server";
import { isBrokerId } from "@/lib/brokers/catalog";
import { getBrokerAdapter } from "@/lib/brokers/registry";
import {
  appOriginFor,
  callbackUrlFor,
  getBrokerConnection,
  saveBrokerConnection,
  verifyOAuthState,
} from "@/lib/brokers/store";

export const dynamic = "force-dynamic";

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

function redirectToApp(origin: string, params: Record<string, string>) {
  const url = new URL("/", origin);
  url.searchParams.set("view", "investments");
  url.searchParams.set("broker_tab", "portfolio");
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = NextResponse.redirect(url.toString(), { status: 302 });
  res.cookies.set("dw_broker_state", "", { httpOnly: true, sameSite: "lax", path: "/api/brokers/callback", maxAge: 0 });
  return res;
}

export async function GET(request: Request, context: { params: Promise<{ broker: string }> }) {
  const origin = appOriginFor(request);
  const { broker } = await context.params;
  if (!isBrokerId(broker)) {
    return redirectToApp(origin, { broker_error: "Unknown broker callback." });
  }
  const url = new URL(request.url);
  const brokerError = url.searchParams.get("error") || url.searchParams.get("error_description");
  if (brokerError) {
    return redirectToApp(origin, { broker_error: `${broker}: ${brokerError.slice(0, 140)}` });
  }

  const queryState = url.searchParams.get("state");
  const cookieState = readCookie(request, "dw_broker_state");
  const stateToken = queryState || cookieState;
  if (!stateToken) {
    return redirectToApp(origin, { broker_error: "Missing OAuth state. Please start the connection again from Investments." });
  }
  // If both query and cookie state are present, they must match (CSRF binding).
  if (queryState && cookieState && queryState !== cookieState) {
    return redirectToApp(origin, { broker_error: "OAuth state mismatch. Please retry connecting your broker." });
  }

  try {
    const state = await verifyOAuthState(stateToken);
    if (state.brokerId !== broker) {
      return redirectToApp(origin, { broker_error: "OAuth callback broker mismatch." });
    }
    const conn = await getBrokerConnection(state.uid, state.brokerId, state.accountKey);
    if (!conn) {
      return redirectToApp(origin, { broker_error: "Saved broker setup not found. Please start again." });
    }
    const adapter = getBrokerAdapter(broker);
    if (!adapter.exchangeCallback) {
      return redirectToApp(origin, { broker_error: `${adapter.meta.name} does not support OAuth callback.` });
    }
    const redirectUri = callbackUrlFor(request, broker);
    const result = await adapter.exchangeCallback(conn, {
      code: url.searchParams.get("code") || undefined,
      requestToken: url.searchParams.get("request_token") || undefined,
      authCode: url.searchParams.get("auth_code") || undefined,
      authToken: url.searchParams.get("auth_token") || undefined,
      feedToken: url.searchParams.get("feed_token") || undefined,
      refreshToken: url.searchParams.get("refresh_token") || undefined,
      redirectUri,
    });

    await saveBrokerConnection(state.uid, {
      ...conn,
      accessToken: result.accessToken,
      refreshToken: result.refreshToken ?? conn.refreshToken,
      feedToken: result.feedToken ?? conn.feedToken,
      tokenExpiresAt: result.tokenExpiresAt,
      profile: result.profile || conn.profile,
      status: "connected",
      connectedAt: conn.connectedAt || new Date().toISOString(),
      lastError: undefined,
    });

    return redirectToApp(origin, { broker_connected: `${broker}:${state.accountKey}` });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Could not complete broker login.";
    return redirectToApp(origin, { broker_error: msg.slice(0, 180) });
  }
}
