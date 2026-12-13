import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { financeRecords, userApiKeys } from "@/db/schema";
import { blankData, entities, type Entity, type FinanceData } from "@/lib/finance";

/**
 * Per-user storage for the AI assistant. It reuses the existing `user_api_keys` table (provider = "openai") and the
 * same AES-256-GCM scheme and API_KEY_ENCRYPTION_SECRET as the market-price keys, so no database change is needed.
 * The encrypted value is a small JSON document { key, model, share }. Every query is scoped to the authenticated user.
 */
export const ASSISTANT_PROVIDER = "openai";
export const DEFAULT_MODEL = "gpt-4o-mini";
export type AssistantConfig = { key: string; model: string; share: boolean };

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

export type StoredConfig = { config: AssistantConfig } | { unreadable: true } | null;

export async function readAssistantConfig(userId: string): Promise<StoredConfig> {
  const rows = await db.select().from(userApiKeys).where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, ASSISTANT_PROVIDER))).limit(1);
  if (!rows.length) return null;
  try {
    const parsed = JSON.parse(decrypt(rows[0].encryptedKey)) as Partial<AssistantConfig>;
    if (typeof parsed.key !== "string" || !parsed.key) return { unreadable: true };
    return { config: { key: parsed.key, model: typeof parsed.model === "string" && parsed.model ? parsed.model : DEFAULT_MODEL, share: parsed.share !== false } };
  } catch {
    return { unreadable: true };
  }
}

export async function saveAssistantConfig(userId: string, config: AssistantConfig) {
  const encryptedKey = encrypt(JSON.stringify(config));
  await db.insert(userApiKeys).values({ userId, provider: ASSISTANT_PROVIDER, encryptedKey, updatedAt: new Date() }).onConflictDoUpdate({ target: [userApiKeys.userId, userApiKeys.provider], set: { encryptedKey, updatedAt: new Date() } });
}

export async function deleteAssistantConfig(userId: string) {
  await db.delete(userApiKeys).where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, ASSISTANT_PROVIDER)));
}

/** Read-only load of the signed-in user's records (unlike loadFinanceData it never seeds starter data). */
export async function loadFinanceForAssistant(userId: string): Promise<FinanceData> {
  const rows = await db.select().from(financeRecords).where(eq(financeRecords.userId, userId));
  const data = blankData();
  for (const row of rows) if (entities.includes(row.entity as Entity)) data[row.entity as Entity].push(row.payload);
  return data;
}

export const keyHint = (key: string) => (key.length > 8 ? `${key.slice(0, 3)}…${key.slice(-4)}` : "••••");
