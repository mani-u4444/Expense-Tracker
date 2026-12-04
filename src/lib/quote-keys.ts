import "server-only";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { userApiKeys } from "@/db/schema";

export type KeyProvider = "finnhub" | "twelvedata";
export const keyProviders: KeyProvider[] = ["finnhub", "twelvedata"];
const envKey = (provider: KeyProvider) => provider === "finnhub" ? process.env.FINNHUB_API_KEY : process.env.TWELVEDATA_API_KEY;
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
export async function getQuoteKey(userId: string, provider: KeyProvider) {
  const rows = await db.select().from(userApiKeys).where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, provider))).limit(1);
  if (rows.length) return decrypt(rows[0].encryptedKey);
  return envKey(provider) || null;
}
export async function quoteKeyStatus(userId: string) {
  const rows = await db.select({ provider: userApiKeys.provider }).from(userApiKeys).where(eq(userApiKeys.userId, userId));
  return Object.fromEntries(keyProviders.map(provider => [provider, rows.some(row => row.provider === provider) ? "saved" : envKey(provider) ? "vercel" : "missing"]));
}
export async function saveQuoteKey(userId: string, provider: KeyProvider, value: string) {
  const encryptedKey = encrypt(value);
  await db.insert(userApiKeys).values({ userId, provider, encryptedKey, updatedAt: new Date() }).onConflictDoUpdate({ target: [userApiKeys.userId, userApiKeys.provider], set: { encryptedKey, updatedAt: new Date() } });
}
export async function deleteQuoteKey(userId: string, provider: KeyProvider) {
  await db.delete(userApiKeys).where(and(eq(userApiKeys.userId, userId), eq(userApiKeys.provider, provider)));
}
