import { db } from "@/db";
import { financeRecords } from "@/db/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!process.env.SUPABASE_DATABASE_URL) return Response.json({ error: "Supabase database URL is not configured." }, { status: 503 });
  try {
    await db.select({ id: financeRecords.recordId }).from(financeRecords).limit(1);
    return Response.json({ ok: true, checkedAt: new Date().toISOString() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ ok: false, error: "Database check failed." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
