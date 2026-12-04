import { NextResponse } from "next/server";
import { authenticatedUser } from "@/lib/supabase-server";
import { replaceFinanceData } from "@/lib/finance-store";
import { blankData, defaultHomeSettings, entities, makeDefaultJars, sheets, starterData, type FinanceData, type RecordItem } from "@/lib/finance";

export async function POST(request: Request) {
  try {
    const user = await authenticatedUser(request);
    const body = await request.text();
    if (body.length > 3_000_000) return NextResponse.json({ error: "Workbook is too large. Import up to 3 MB of records." }, { status: 413 });
    const parsed = JSON.parse(body) as { data?: Record<string, unknown> };
    if (!parsed.data || typeof parsed.data !== "object") return NextResponse.json({ error: "Invalid workbook data." }, { status: 400 });
    const data: FinanceData = blankData();
    let count = 0;
    for (const entity of entities) {
      const rows = parsed.data[entity] ?? [];
      if (!Array.isArray(rows)) return NextResponse.json({ error: `Invalid ${entity} worksheet.` }, { status: 400 });
      const seen = new Set<string>();
      for (const raw of rows) {
        if (!raw || typeof raw !== "object" || typeof raw.id !== "string" && typeof raw.id !== "number") return NextResponse.json({ error: `A ${entity} row is missing an ID.` }, { status: 400 });
        const row = raw as RecordItem;
        const id = String(row.id).trim();
        if (!id || id.length > 100 || seen.has(id)) return NextResponse.json({ error: `Duplicate or invalid ID in ${entity}.` }, { status: 400 });
        seen.add(id);
        data[entity].push(Object.fromEntries(sheets[entity].columns.map(col => [col, col === "id" ? id : typeof row[col] === "string" || typeof row[col] === "number" ? row[col] : ""])) as RecordItem);
        if (++count > 2500) return NextResponse.json({ error: "Import supports at most 2,500 records." }, { status: 413 });
      }
    }
    if (!data.accounts.length) return NextResponse.json({ error: "The workbook needs at least one account." }, { status: 400 });
    if (!data.categories.length) data.categories = starterData().categories;
    if (!data.jars.length) data.jars = makeDefaultJars(String(data.accounts[0].id));
    if (!data.homeSettings.length) data.homeSettings = [defaultHomeSettings()];
    await replaceFinanceData(user.id, data);
    return NextResponse.json({ ok: true, count, data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Import failed. Existing data was not changed." }, { status: 400 });
  }
}
