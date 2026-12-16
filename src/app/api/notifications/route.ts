import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { financeRecords, notificationPreferences, pushSubscriptions } from "@/db/schema";
import { authenticatedUser } from "@/lib/supabase-server";
import { pushConfigured } from "@/lib/push";
import { DEFAULT_EXTRA_PREFS, EXTRA_PREFS_ENTITY, EXTRA_PREFS_ID, parseExtraPrefs } from "@/lib/notification-planner";
import type { RecordItem } from "@/lib/finance";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const defaultSettings = {
  recurringEnabled: true,
  digestEnabled: true,
  showAmounts: true,
  reminderDaysBefore: 1,
  currency: "USD",
  timeZone: "UTC",
  ...DEFAULT_EXTRA_PREFS,
};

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

async function loadExtraPrefs(userId: string) {
  const rows = await db
    .select({ payload: financeRecords.payload })
    .from(financeRecords)
    .where(and(eq(financeRecords.userId, userId), eq(financeRecords.entity, EXTRA_PREFS_ENTITY), eq(financeRecords.recordId, EXTRA_PREFS_ID)))
    .limit(1);
  return parseExtraPrefs(rows[0]?.payload);
}

export async function GET(request: Request) {
  try {
    const user = await authenticatedUser(request);
    const [settings, devices, extra] = await Promise.all([
      db.select().from(notificationPreferences).where(eq(notificationPreferences.userId, user.id)).limit(1),
      db.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id)),
      loadExtraPrefs(user.id),
    ]);
    const base = settings[0]
      ? {
          recurringEnabled: settings[0].recurringEnabled,
          digestEnabled: settings[0].digestEnabled,
          showAmounts: settings[0].showAmounts,
          reminderDaysBefore: settings[0].reminderDaysBefore,
          currency: settings[0].currency,
          timeZone: settings[0].timeZone,
        }
      : {
          recurringEnabled: defaultSettings.recurringEnabled,
          digestEnabled: defaultSettings.digestEnabled,
          showAmounts: defaultSettings.showAmounts,
          reminderDaysBefore: defaultSettings.reminderDaysBefore,
          currency: defaultSettings.currency,
          timeZone: defaultSettings.timeZone,
        };
    return NextResponse.json({
      preferences: { ...base, ...extra },
      endpoints: devices.map(device => device.endpoint),
      available: pushConfigured(),
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load notification preferences." }, { status: 401 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await authenticatedUser(request);
    if (!pushConfigured()) return NextResponse.json({ error: "Push notifications are not configured on this server yet." }, { status: 503 });
    const body = await request.json();
    const subscription = body.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
    if (!subscription || !validEndpoint(subscription.endpoint) || typeof subscription.keys?.p256dh !== "string" || typeof subscription.keys?.auth !== "string" || !/^[A-Za-z0-9_-]{40,200}$/.test(subscription.keys.p256dh) || !/^[A-Za-z0-9_-]{8,100}$/.test(subscription.keys.auth)) {
      return NextResponse.json({ error: "Invalid browser push subscription." }, { status: 400 });
    }
    const existing = await db.select({ endpoint: pushSubscriptions.endpoint }).from(pushSubscriptions).where(eq(pushSubscriptions.userId, user.id));
    if (existing.length >= 8 && !existing.some(device => device.endpoint === subscription.endpoint)) {
      return NextResponse.json({ error: "Device limit reached. Remove an old device from Settings first." }, { status: 400 });
    }
    await db.insert(pushSubscriptions).values({ userId: user.id, endpoint: subscription.endpoint, p256dh: subscription.keys.p256dh, auth: subscription.keys.auth }).onConflictDoUpdate({ target: [pushSubscriptions.userId, pushSubscriptions.endpoint], set: { p256dh: subscription.keys.p256dh, auth: subscription.keys.auth } });
    const currency = typeof body.currency === "string" && /^[A-Z]{3}$/.test(body.currency) ? body.currency : "USD";
    const timeZone = validTimeZone(body.timeZone) ? body.timeZone : "UTC";
    await db.insert(notificationPreferences).values({ userId: user.id, currency, timeZone }).onConflictDoNothing();
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save device subscription." }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await authenticatedUser(request);
    const body = await request.json();
    if (
      typeof body.recurringEnabled !== "boolean" ||
      typeof body.digestEnabled !== "boolean" ||
      typeof body.showAmounts !== "boolean" ||
      !Number.isInteger(body.reminderDaysBefore) ||
      body.reminderDaysBefore < 0 ||
      body.reminderDaysBefore > 7 ||
      typeof body.currency !== "string" ||
      !/^[A-Z]{3}$/.test(body.currency) ||
      !validTimeZone(body.timeZone)
    ) {
      return NextResponse.json({ error: "Invalid notification preferences." }, { status: 400 });
    }
    if (body.creditCardEnabled !== undefined && typeof body.creditCardEnabled !== "boolean") {
      return NextResponse.json({ error: "Invalid credit card reminder setting." }, { status: 400 });
    }
    if (body.highUtilizationEnabled !== undefined && typeof body.highUtilizationEnabled !== "boolean") {
      return NextResponse.json({ error: "Invalid utilization alert setting." }, { status: 400 });
    }
    if (body.creditCardDaysBefore !== undefined && (!Number.isInteger(body.creditCardDaysBefore) || body.creditCardDaysBefore < 0 || body.creditCardDaysBefore > 14)) {
      return NextResponse.json({ error: "Card reminder lead time must be between 0 and 14 days." }, { status: 400 });
    }

    const settings = {
      recurringEnabled: body.recurringEnabled,
      digestEnabled: body.digestEnabled,
      showAmounts: body.showAmounts,
      reminderDaysBefore: body.reminderDaysBefore,
      currency: body.currency,
      timeZone: body.timeZone,
      updatedAt: new Date(),
    };
    await db.insert(notificationPreferences).values({ userId: user.id, ...settings }).onConflictDoUpdate({ target: notificationPreferences.userId, set: settings });

    if (body.creditCardEnabled !== undefined || body.creditCardDaysBefore !== undefined || body.highUtilizationEnabled !== undefined) {
      const prevExtra = await loadExtraPrefs(user.id);
      const nextExtra = {
        creditCardEnabled: body.creditCardEnabled ?? prevExtra.creditCardEnabled,
        creditCardDaysBefore: body.creditCardDaysBefore ?? prevExtra.creditCardDaysBefore,
        highUtilizationEnabled: body.highUtilizationEnabled ?? prevExtra.highUtilizationEnabled,
      };
      // Stored in the existing `finance_records` jsonb table (unlisted entity, ignored by /api/data) — zero schema migration.
      const payload: RecordItem = {
        id: EXTRA_PREFS_ID,
        creditCardEnabled: nextExtra.creditCardEnabled ? "yes" : "no",
        creditCardDaysBefore: nextExtra.creditCardDaysBefore,
        highUtilizationEnabled: nextExtra.highUtilizationEnabled ? "yes" : "no",
      };
      await db
        .insert(financeRecords)
        .values({ userId: user.id, entity: EXTRA_PREFS_ENTITY, recordId: EXTRA_PREFS_ID, payload, updatedAt: new Date() })
        .onConflictDoUpdate({ target: [financeRecords.userId, financeRecords.entity, financeRecords.recordId], set: { payload, updatedAt: new Date() } });
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not update notification preferences." }, { status: 400 });
  }
}

export async function DELETE(request: Request) {
  try {
    const user = await authenticatedUser(request);
    const body = await request.json();
    if (!validEndpoint(body.endpoint)) return NextResponse.json({ error: "Invalid subscription." }, { status: 400 });
    await db.delete(pushSubscriptions).where(and(eq(pushSubscriptions.userId, user.id), eq(pushSubscriptions.endpoint, body.endpoint)));
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not remove subscription." }, { status: 400 });
  }
}
