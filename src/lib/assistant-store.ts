import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { financeRecords, userApiKeys } from "@/db/schema";
import { blankData, entities, type Entity, type FinanceData } from "@/lib/finance";
import { ACTIVE_ROW, PROVIDERS, providerById, rowName, isProviderId, type ProviderId } from "@/lib/ai-providers";

/**
 * Per-user storage for the AI assistant. It reuses the existing `user_api_keys` table, so no database change is needed:
 *   provider = "openai"        OpenAI key (the row name earlier versions used)   {key, model, share}
 *   provider = "ai:<id>"       one row per other provider                        {key, model, baseUrl?}
 *   provider = "ai:active"     which provider is in use + whether data is shared {active, share}
 * Each value is encrypted with AES-256-GCM using API_KEY_ENCRYPTION_SECRET, exactly like the market-price keys.
 * Every query is scoped to the authenticated user.
 */
export const DEFAULT_MODEL = "gpt-4o-mini";
export type Entry = { key: string; model: string; baseUrl?: string };
export type EntryState = { entry: Entry } | { unreadable: true };
export type AssistantState = { active: ProviderId | null; share: boolean; entries: Partial<Record<ProviderId, EntryState>> };

function encryptionKey() {
  const secret = process.env.API_KEY_ENCRYPTION_SECRET;
  if (!secret || secret.length < 24) throw new Error("Set API_KEY_ENCRYPTION_SECRET in Vercel (at least 24 random characters) to save your API keys securely.");
  return createHash("sha256").update(secret).digest();
}
function encrypt(value: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${encrypted.toString("base64url")}`;
}
function decrypt(value: string) {
  const [nonce, tag, payload] = value.split(".");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(nonce, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(payload, "base64url")), decipher.final()]).toString("utf8");
}

const ROWS = [...PROVIDERS.map(p => rowName(p.id)), ACTIVE_ROW];

export async function readAssistantState(userId: string): Promise<AssistantState> {
  const rows = await db.select().from(userApiKeys).where(and(eq(userApiKeys.userId, userId), inArray(userApiKeys.provider, ROWS)));
  const entries: AssistantState["entries"] = {};
  const updated: Partial<Record<ProviderId, number>> = {};
  let legacyShare: boolean | undefined;
  let pointer: { active?: unknown; share?: unknown } | null = null;
  for (const row of rows) {
    if (row.provider === ACTIVE_ROW) {
      try {
        pointer = JSON.parse(decrypt(row.encryptedKey));
      } catch {
        pointer = null;
      }
      continue;
    }
    const preset = PROVIDERS.find(p => rowName(p.id) === row.provider);
    if (!preset) continue;
    updated[preset.id] = row.updatedAt.getTime();
    try {
      const parsed = JSON.parse(decrypt(row.encryptedKey)) as { key?: unknown; model?: unknown; baseUrl?: unknown; share?: unknown };
      if (typeof parsed.key !== "string" || !parsed.key) {
        entries[preset.id] = { unreadable: true };
        continue;
      }
      entries[preset.id] = { entry: { key: parsed.key, model: typeof parsed.model === "string" && parsed.model ? parsed.model : preset.defaultModel || DEFAULT_MODEL, ...(typeof parsed.baseUrl === "string" && parsed.baseUrl ? { baseUrl: parsed.baseUrl } : {}) } };
      if (preset.id === "openai" && typeof parsed.share === "boolean") legacyShare = parsed.share;
    } catch {
      entries[preset.id] = { unreadable: true };
    }
  }
  const saved = (Object.keys(entries) as ProviderId[]).sort((a, b) => (updated[b] ?? 0) - (updated[a] ?? 0));
  const wanted = pointer && isProviderId(pointer.active) ? pointer.active : null;
  const active = wanted && entries[wanted] ? wanted : entries.openai ? "openai" : (saved[0] ?? null);
  const share = typeof pointer?.share === "boolean" ? pointer.share : (legacyShare ?? true);
  return { active, share, entries };
}

/** Saves one provider's key and makes it the one in use. */
export async function saveEntry(userId: string, id: ProviderId, entry: Entry, share: boolean) {
  const payload = id === "openai" ? { key: entry.key, model: entry.model, share } : { key: entry.key, model: entry.model, ...(entry.baseUrl ? { baseUrl: entry.baseUrl } : {}) };
  const encryptedKey = encrypt(JSON.stringify(payload));
  const pointerKey = encrypt(JSON.stringify({ active: id, share }));
  const now = new Date();
  await db.transaction(async tx => {
    await tx.insert(userApiKeys).values({ userId, provider: rowName(id), encryptedKey, updatedAt: now }).onConflictDoUpdate({ target: [userApiKeys.userId, userApiKeys.provider], set: { encryptedKey, updatedAt: now } });
    await tx.insert(userApiKeys).values({ userId, provider: ACTIVE_ROW, encryptedKey: pointerKey, updatedAt: now }).onConflictDoUpdate({ target: [userApiKeys.userId, userApiKeys.provider], set: { encryptedKey: pointerKey, updatedAt: now } });
  });
}

/** Removes one provider's key; another saved provider (if any) takes over as the one in use. */
export async function removeEntry(userId: string, id: ProviderId) {
  await db.delete(userApiKeys).where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, rowName(id))));
  const state = await readAssistantState(userId);
  if (!state.active) {
    await db.delete(userApiKeys).where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, ACTIVE_ROW)));
    return;
  }
  const encryptedKey = encrypt(JSON.stringify({ active: state.active, share: state.share }));
  await db.insert(userApiKeys).values({ userId, provider: ACTIVE_ROW, encryptedKey, updatedAt: new Date() }).onConflictDoUpdate({ target: [userApiKeys.userId, userApiKeys.provider], set: { encryptedKey, updatedAt: new Date() } });
}

export const keyHint = (key: string) => (key.length > 8 ? `${key.slice(0, 3)}…${key.slice(-4)}` : "••••");

/** What the browser may know: which providers have a key, hints and settings, never a key. */
export function publicStatus(state: AssistantState) {
  const active = state.active;
  const current = active ? state.entries[active] : undefined;
  const providers = PROVIDERS.map(p => {
    const s = state.entries[p.id];
    return { id: p.id, label: p.label, saved: !!s, ...(s && "unreadable" in s ? { unreadable: true } : {}), ...(s && "entry" in s ? { hint: keyHint(s.entry.key), model: s.entry.model, ...(s.entry.baseUrl ? { baseUrl: s.entry.baseUrl } : {}) } : {}) };
  });
  const base = { configured: !!current, provider: active, providerLabel: active ? providerById(active).label : null, share: state.share, providers };
  if (!current) return { ...base, model: DEFAULT_MODEL };
  if ("unreadable" in current) return { ...base, unreadable: true, model: DEFAULT_MODEL };
  return { ...base, hint: keyHint(current.entry.key), model: current.entry.model, ...(current.entry.baseUrl ? { baseUrl: current.entry.baseUrl } : {}) };
}

/** Read-only load of the signed-in user's records (unlike loadFinanceData it never seeds starter data). */
export async function loadFinanceForAssistant(userId: string): Promise<FinanceData> {
  const rows = await db.select().from(financeRecords).where(eq(financeRecords.userId, userId));
  const data = blankData();
  for (const row of rows) if (entities.includes(row.entity as Entity)) data[row.entity as Entity].push(row.payload);
  return data;
}
