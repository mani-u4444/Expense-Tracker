import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { notificationPreferences, pushSubscriptions } from "@/db/schema";
import { authenticatedUser } from "@/lib/supabase-server";
import { pushConfigured } from "@/lib/push";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const defaultSettings = { recurringEnabled: true, digestEnabled: true, showAmounts: true, reminderDaysBefore: 1, currency: "USD", timeZone: "UTC" };
function validEndpoint(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1600) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === "https:" && (host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com" || host === "web.push.apple.com" || host.endsWith(".push.apple.com") || host.endsWith(".notify.windows.com"));
  } catch { return false; }
}
function validTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 64 || !/^[A-Za-z0-9_+/-]+$/.test(value)) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: value }); return true; } catch { return false; }
}
export async function GET(request: Request) {
  try {
    const user = await authenticatedUser(request);
    const [settings, devices] = await Promise.all([
      db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, user.id)).limit(1),
      db.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id)),
    ]);
    return NextResponse.json({ preferences: settings[0] ? { recurringEnabled: settings[0].recurringEnabled, digestEnabled: settings[0].digestEnabled, showAmounts: settings[0].showAmounts, reminderDaysBefore: settings[0].reminderDaysBefore, currency: settings[0].currency, timeZone: settings[0].timeZone } : defaultSettings, endpoints: devices.map(device => device.endpoint), available: pushConfigured() });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load notification preferences." }, { status: 401 }); }
}
export async function POST(request: Request) {
  try {
    const user = await authenticatedUser(request);
    if (!pushConfigured()) return NextResponse.json({ error: "Set VAPID keys on Vercel before enabling notifications." }, { status: 503 });
    const body = await request.json();
    const subscription = body.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
    if (!subscription || !validEndpoint(subscription.endpoint) || typeof subscription.keys?.p256dh !== "string" || typeof subscription.keys?.auth !== "string" || !/^[A-Za-z0-9_-]{40,200}$/.test(subscription.keys.p256dh) || !/^[A-Za-z0-9_-]{8,100}$/.test(subscription.keys.auth)) return NextResponse.json({ error: "Invalid browser push subscription." }, { status: 400 });
    const existing = await db.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
    if (existing.length >= 8 && !existing.some(device => device.endpoint === subscription.endpoint)) return NextResponse.json({ error: "Device limit reached. Remove an old device from Settings first." }, { status: 400 });
    await db.insert(pushSubscriptions).values({ userId: user.id, endpoint: subscription.endpoint, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth }).onConflictDoUpdate({ target: [pushSubscriptions.userId, pushSubscriptions.endpoint], set: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth } });
    const currency = typeof body.currency === "string" && /^[A-Z]{3}$/.test(body.currency) ? body.currency : "USD";
    const timeZone = validTimeZone(body.timeZone) ? body.timeZone : "UTC";
    await db.insert(notificationPreferences).values({ userId: user.id, currency, timeZone }).onConflictDoNothing();
    return NextResponse.json({ ok: true });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save device subscription." }, { status: 400 }); }
}
export async function PATCH(request: Request) {
  try {
    const user = await authenticatedUser(request);
    const body = await request.json();
    if (typeof body.recurringEnabled !== "boolean" || typeof body.digestEnabled !== "boolean" || typeof body.showAmounts !== "boolean" || !Number.isInteger(body.reminderDaysBefore) || body.reminderDaysBefore < 0 || body.reminderDaysBefore > 7 || typeof body.currency !== "string" || !/^[A-Z]{3}$/.test(body.currency) || !validTimeZone(body.timeZone)) return NextResponse.json({ error: "Invalid notification preferences." }, { status: 400 });
    const settings = { recurringEnabled: body.recurringEnabled, digestEnabled: body.digestEnabled, showAmounts: body.showAmounts, reminderDaysBefore: body.reminderDaysBefore, currency: body.currency, timeZone: body.timeZone, updatedAt: new Date() };
    await db.insert(notificationPreferences).values({ userId: user.id, ...settings }).onConflictDoUpdate({ target: notificationPreferences.userId, set: settings });
    return NextResponse.json({ ok: true });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not update notification preferences." }, { status: 400 }); }
}
export async function DELETE(request: Request) {
  try {
    const user = await authenticatedUser(request);
    const body = await request.json();
    if (!validEndpoint(body.endpoint)) return NextResponse.json({ error: "Invalid subscription." }, { status: 400 });
    await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, user.id), eq(pushSubscriptions.endpoint, body.endpoint)));
    return NextResponse.json({ ok: true });
  } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : "Could not remove subscription." }, { status: 400 }); }
}
