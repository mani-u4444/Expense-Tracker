import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { and, eq, like } from "drizzle-orm";
import { SignJWT, jwtVerify } from "jose";
import { db } from "@/db";
import { userApiKeys } from "@/db/schema";
import { isBrokerId } from "./catalog";
import {
  BrokerApiError,
  type BrokerConnectionPublic,
  type BrokerId,
  type BrokerSnapshot,
  type StoredBrokerConnection,
} from "./types";

/**
 * Encrypted server-side persistence for broker connections & cached portfolio snapshots.
 *
 * Reuses the existing `user_api_keys` table (same AES-256-GCM pattern as `quote-keys.ts`
 * and `assistant-store.ts`). ZERO database schema changes or migrations required:
 *   provider = "broker:conn:<brokerId>:<accountKey>"  -> encrypted StoredBrokerConnection
 *   provider = "broker:snap:<brokerId>:<accountKey>"  -> encrypted BrokerSnapshot
 *
 * `user_api_keys` has RLS enabled and `REVOKE ALL FROM anon, authenticated` in Supabase,
 * so neither ciphertext nor plaintext is ever accessible to the browser or PostgREST.
 * Every query is strictly scoped to the verified `userId`.
 */

const CONN_PREFIX = "broker:conn:";
const SNAP_PREFIX = "broker:snap:";
const KEY_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

function encryptionKey(): Buffer {
  const secret = process.env.API_KEY_ENCRYPTION_SECRET;
  if (!secret || secret.length < 24) {
    throw new BrokerApiError(
      "upstox",
      "CONFIG_MISSING",
      "Set API_KEY_ENCRYPTION_SECRET in your environment (at least 24 random characters) to store broker credentials securely.",
    );
  }
  return createHash("sha256").update(secret).digest();
}

export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptJson<T>(value: string): T {
  const parts = value.split(".");
  if (parts.length !== 3) throw new Error("Malformed encrypted payload.");
  const [nonce, tag, payload] = parts;
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(nonce, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  const text = Buffer.concat([decipher.update(Buffer.from(payload, "base64url")), decipher.final()]).toString("utf8");
  return JSON.parse(text) as T;
}

export function encryptionConfigured(): boolean {
  const secret = process.env.API_KEY_ENCRYPTION_SECRET;
  return Boolean(secret && secret.length >= 24);
}

export function sanitizeAccountKey(raw: unknown): string {
  const cleaned = String(raw || "primary")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return KEY_RE.test(cleaned) ? cleaned : "primary";
}

export const connectionIdOf = (brokerId: BrokerId, accountKey: string) => `${brokerId}:${accountKey}`;
const connRow = (brokerId: BrokerId, accountKey: string) => `${CONN_PREFIX}${brokerId}:${accountKey}`;
const snapRow = (brokerId: BrokerId, accountKey: string) => `${SNAP_PREFIX}${brokerId}:${accountKey}`;

export function maskHint(value?: string): string | undefined {
  if (!value) return undefined;
  const t = value.trim();
  if (t.length <= 6) return "••••";
  return `${t.slice(0, 3)}…${t.slice(-3)}`;
}

/** Strips every secret/token before sending connection status to the client. */
export function toPublicConnection(conn: StoredBrokerConnection): BrokerConnectionPublic {
  return {
    id: connectionIdOf(conn.brokerId, conn.accountKey),
    brokerId: conn.brokerId,
    accountKey: conn.accountKey,
    label: conn.label,
    sandbox: Boolean(conn.sandbox),
    status: conn.status,
    hasApiKey: Boolean(conn.apiKey),
    hasApiSecret: Boolean(conn.apiSecret),
    hasAccessToken: Boolean(conn.accessToken),
    apiKeyHint: maskHint(conn.apiKey),
    clientIdHint: maskHint(conn.clientId),
    connectedAt: conn.connectedAt,
    lastSyncedAt: conn.lastSyncedAt,
    tokenExpiresAt: conn.tokenExpiresAt,
    lastError: conn.lastError,
    profile: conn.profile,
  };
}

export async function listBrokerConnections(userId: string): Promise<StoredBrokerConnection[]> {
  const rows = await db
    .select()
    .from(userApiKeys)
    .where(and(eq(userApiKeys.userId, userId), like(userApiKeys.provider, `${CONN_PREFIX}%`)));
  const out: StoredBrokerConnection[] = [];
  for (const row of rows) {
    try {
      const parsed = decryptJson<StoredBrokerConnection>(row.encryptedKey);
      if (parsed && isBrokerId(parsed.brokerId) && typeof parsed.accountKey === "string") {
        out.push(parsed);
      }
    } catch {
      const suffix = row.provider.slice(CONN_PREFIX.length);
      const [b, k] = suffix.split(":");
      if (isBrokerId(b) && k) {
        out.push({
          brokerId: b,
          accountKey: k,
          label: `${b} (${k})`,
          status: "error",
          lastError: "Saved credentials could not be decrypted. Reconnect this account.",
        });
      }
    }
  }
  return out.sort((a, b) => (a.connectedAt || "").localeCompare(b.connectedAt || ""));
}

export async function getBrokerConnection(userId: string, brokerId: BrokerId, accountKey: string): Promise<StoredBrokerConnection | null> {
  const key = sanitizeAccountKey(accountKey);
  const rows = await db
    .select()
    .from(userApiKeys)
    .where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, connRow(brokerId, key))))
    .limit(1);
  if (!rows.length) return null;
  try {
    return decryptJson<StoredBrokerConnection>(rows[0].encryptedKey);
  } catch {
    return null;
  }
}

export async function saveBrokerConnection(userId: string, conn: StoredBrokerConnection): Promise<void> {
  const key = sanitizeAccountKey(conn.accountKey);
  const safe: StoredBrokerConnection = { ...conn, accountKey: key };
  const encryptedKey = encryptJson(safe);
  const provider = connRow(safe.brokerId, key);
  await db
    .insert(userApiKeys)
    .values({ userId, provider, encryptedKey, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [userApiKeys.userId, userApiKeys.provider], set: { encryptedKey, updatedAt: new Date() } });
}

export async function deleteBrokerConnection(userId: string, brokerId: BrokerId, accountKey: string): Promise<void> {
  const key = sanitizeAccountKey(accountKey);
  await db.transaction(async tx => {
    await tx.delete(userApiKeys).where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, connRow(brokerId, key))));
    await tx.delete(userApiKeys).where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, snapRow(brokerId, key))));
  });
}

export async function listBrokerSnapshots(userId: string): Promise<BrokerSnapshot[]> {
  const rows = await db
    .select()
    .from(userApiKeys)
    .where(and(eq(userApiKeys.userId, userId), like(userApiKeys.provider, `${SNAP_PREFIX}%`)));
  const out: BrokerSnapshot[] = [];
  for (const row of rows) {
    try {
      const parsed = decryptJson<BrokerSnapshot>(row.encryptedKey);
      if (parsed && isBrokerId(parsed.brokerId) && Array.isArray(parsed.holdings)) out.push(parsed);
    } catch {
      /* ignore unreadable snapshot */
    }
  }
  return out;
}

export async function getBrokerSnapshot(userId: string, brokerId: BrokerId, accountKey: string): Promise<BrokerSnapshot | null> {
  const key = sanitizeAccountKey(accountKey);
  const rows = await db
    .select()
    .from(userApiKeys)
    .where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, snapRow(brokerId, key))))
    .limit(1);
  if (!rows.length) return null;
  try {
    return decryptJson<BrokerSnapshot>(rows[0].encryptedKey);
  } catch {
    return null;
  }
}

export async function saveBrokerSnapshot(userId: string, brokerId: BrokerId, accountKey: string, snapshot: BrokerSnapshot): Promise<void> {
  const key = sanitizeAccountKey(accountKey);
  const encryptedKey = encryptJson(snapshot);
  const provider = snapRow(brokerId, key);
  await db
    .insert(userApiKeys)
    .values({ userId, provider, encryptedKey, updatedAt: new Date() })
    .onConflictDoUpdate({ target: [userApiKeys.userId, userApiKeys.provider], set: { encryptedKey, updatedAt: new Date() } });
}

/* ---- Signed OAuth state JWT (10-minute lifetime, CSRF-protected) ---- */
export type OAuthStatePayload = {
  uid: string;
  brokerId: BrokerId;
  accountKey: string;
  nonce: string;
};

export async function signOAuthState(payload: Omit<OAuthStatePayload, "nonce">): Promise<string> {
  const secret = encryptionKey();
  const nonce = randomBytes(12).toString("base64url");
  return new SignJWT({ ...payload, nonce })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(secret);
}

export async function verifyOAuthState(token: string): Promise<OAuthStatePayload> {
  const secret = encryptionKey();
  const { payload } = await jwtVerify(token, secret, { algorithms: ["HS256"] });
  const uid = String(payload.uid || "");
  const brokerId = payload.brokerId;
  const accountKey = String(payload.accountKey || "");
  const nonce = String(payload.nonce || "");
  if (!uid || !isBrokerId(brokerId) || !accountKey || !nonce) {
    throw new Error("Invalid OAuth state payload.");
  }
  return { uid, brokerId, accountKey, nonce };
}

/* ---- Shared safe fetch helper for official broker APIs ---- */
export async function brokerFetch<T = Record<string, unknown>>(
  brokerId: BrokerId,
  url: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<T> {
  const { timeoutMs = 12_000, ...rest } = init;
  let response: Response;
  try {
    response = await fetch(url, {
      ...rest,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        Accept: "application/json",
        "User-Agent": "dailywise-portfolio/1.0",
        ...(rest.headers || {}),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network error";
    throw new BrokerApiError(brokerId, "UNAVAILABLE", `Could not reach ${brokerId} API (${msg}).`);
  }

  const text = await response.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  const obj = body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  const errMsg =
    (typeof obj?.message === "string" && obj.message) ||
    (typeof obj?.error_message === "string" && obj.error_message) ||
    (Array.isArray(obj?.errors) && typeof (obj.errors[0] as Record<string, unknown>)?.message === "string"
      ? String((obj.errors[0] as Record<string, unknown>).message)
      : "") ||
    (typeof obj?.error === "string" && obj.error) ||
    `HTTP ${response.status}`;

  if (response.status === 401 || response.status === 403) {
    throw new BrokerApiError(brokerId, "TOKEN_EXPIRED", `Session expired or unauthorized: ${errMsg}`, response.status);
  }
  if (response.status === 429) {
    throw new BrokerApiError(brokerId, "RATE_LIMITED", `Rate limit reached on ${brokerId}. Please wait a moment and retry.`, 429);
  }
  if (response.status >= 500) {
    throw new BrokerApiError(brokerId, "UNAVAILABLE", `${brokerId} server is temporarily unavailable (${response.status}).`, response.status);
  }
  if (!response.ok) {
    throw new BrokerApiError(brokerId, "BAD_RESPONSE", errMsg, response.status);
  }
  if (!body) {
    throw new BrokerApiError(brokerId, "BAD_RESPONSE", `Unexpected empty response from ${brokerId}.`, response.status);
  }
  return body as T;
}

export function callbackUrlFor(request: Request, brokerId: BrokerId): string {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  return `${proto}://${host}/api/brokers/callback/${brokerId}`;
}

export function appOriginFor(request: Request): string {
  const url = new URL(request.url);
  const proto = request.headers.get("x-forwarded-proto") || url.protocol.replace(":", "");
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || url.host;
  return `${proto}://${host}`;
}

export const num = (v: unknown, fallback = 0): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export const str = (v: unknown, fallback = ""): string => (typeof v === "string" ? v.trim() : v === numberOrNull(v) ? String(v) : fallback);
const numberOrNull = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Symbol());

export function normalizeExchange(raw: unknown): "NSE" | "BSE" | "NFO" | "BFO" | "MCX" | "CDS" | "MF" | "OTHER" {
  const s = String(raw || "").toUpperCase();
  if (s.startsWith("NSE_FO") || s === "NFO") return "NFO";
  if (s.startsWith("BSE_FO") || s === "BFO") return "BFO";
  if (s.startsWith("NSE")) return "NSE";
  if (s.startsWith("BSE")) return "BSE";
  if (s.startsWith("MCX")) return "MCX";
  if (s.startsWith("CDS") || s.startsWith("NSE_CD")) return "CDS";
  if (s === "MF" || s === "BSE_MF") return "MF";
  return "OTHER";
}

/** Next morning expiry helper in IST (e.g. 03:30 for Upstox, 06:00 for Zerodha, 06:30 for FYERS). */
export function nextIstExpiry(hour: number, minute: number): string {
  const now = new Date();
  const istOffsetMs = 5.5 * 3600_000;
  const istNow = new Date(now.getTime() + istOffsetMs);
  const target = new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate(), hour, minute, 0));
  if (target.getTime() <= istNow.getTime()) target.setUTCDate(target.getUTCDate() + 1);
  return new Date(target.getTime() - istOffsetMs).toISOString();
}
