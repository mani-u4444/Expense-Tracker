import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { financeRecords, notificationDispatches, notificationPreferences, pushSubscriptions } from "@/db/schema";
import { blankData, entities, type Entity } from "@/lib/finance";
import { EXTRA_PREFS_ENTITY, EXTRA_PREFS_ID, parseExtraPrefs, planNotifications } from "@/lib/notification-planner";
import { pushConfigured, sendPush } from "@/lib/push";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET || request.headers.get("authorization") !== `Bearer ${process.env.CRON_SECRET}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.SUPABASE_DATABASE_URL) return Response.json({ error: "Supabase database URL is not configured." }, { status: 503 });
  if (!pushConfigured()) return Response.json({ ok: true, skipped: "VAPID is not configured." });
  try {
    const preferences = await db.select().from(notificationPreferences);
    let sent = 0, failed = 0, skipped = 0;
    for (const preference of preferences) {
      const subscriptions = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, preference.userId));
      if (!subscriptions.length) continue;
      const records = await db.select().from(financeRecords).where(eq(financeRecords.userId, preference.userId));
      const data = blankData();
      let extraRaw: unknown = null;
      for (const row of records) {
        if (row.entity === EXTRA_PREFS_ENTITY && row.recordId === EXTRA_PREFS_ID) extraRaw = row.payload;
        else if (entities.includes(row.entity as Entity)) data[row.entity as Entity].push(row.payload);
      }
      const planned = planNotifications(data, { ...preference, ...parseExtraPrefs(extraRaw) });
      for (const item of planned) {
        const fields = { userId: preference.userId, kind: item.kind, targetKey: item.targetKey, sentDate: item.sentDate };
        const inserted = await db.insert(notificationDispatches).values(fields).onConflictDoNothing().returning({ targetKey: notificationDispatches.targetKey });
        if (!inserted.length) { skipped++; continue; }
        const delivered = await Promise.all(subscriptions.map(subscription => sendPush(subscription, item.message)));
        if (delivered.some(Boolean)) sent++;
        else {
          failed++;
          await db.delete(notificationDispatches).where(and(eq(notificationDispatches.userId, preference.userId), eq(notificationDispatches.kind, item.kind), eq(notificationDispatches.targetKey, item.targetKey), eq(notificationDispatches.sentDate, item.sentDate)));
        }
      }
    }
    return Response.json({ ok: true, sent, failed, skipped, checkedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, error: "Notification dispatch failed. Check the deployment logs." }, { status: 503 });
  }
}
