import "server-only";
import * as webpush from "web-push";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { pushSubscriptions } from "@/db/schema";

export type PushAction = { action: string; title: string; url?: string };
export type PushMessage = {
  title: string;
  body: string;
  url: string;
  tag: string;
  kind?: "recurring" | "credit-card" | "credit-card-util" | "digest" | "test";
  urgency?: "very-low" | "low" | "normal" | "high";
  requireInteraction?: boolean;
  vibrate?: number[];
  timestamp?: number;
  actions?: PushAction[];
};

export const pushConfigured = () => Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT);

export async function sendPush(subscription: typeof pushSubscriptions.$inferSelect, message: PushMessage): Promise<boolean> {
  if (!pushConfigured()) throw new Error("Push notifications are not configured on this server.");
  webpush.setVapidDetails(process.env.VAPID_SUBJECT!, process.env.VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  try {
    await webpush.sendNotification(
      { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
      JSON.stringify(message),
      { TTL: 60 * 60 * 6, timeout: 8000, urgency: message.urgency || "normal" },
    );
    return true;
  } catch (error) {
    const status = (error as { statusCode?: number }).statusCode;
    if (status === 404 || status === 410) {
      await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, subscription.userId), eq(pushSubscriptions.endpoint, subscription.endpoint)));
    }
    return false;
  }
}
