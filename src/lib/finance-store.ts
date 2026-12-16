import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { financeRecords } from "@/db/schema";
import { blankData, entities, starterData, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";

export async function loadFinanceData(userId: string, options?: { useJars?: boolean }): Promise<FinanceData> {
  let rows = await db.select().from(financeRecords).where(eq(financeRecords.userId, userId));
  if (!rows.length) {
    const initial = starterData(options);
    const values = entities.flatMap(entity => initial[entity].map(item => ({ userId, entity, recordId: String(item.id), payload: item })));
    if (values.length) await db.insert(financeRecords).values(values).onConflictDoNothing();
    rows = await db.select().from(financeRecords).where(eq(financeRecords.userId, userId));
  }
  const data = blankData();
  for (const row of rows) if (entities.includes(row.entity as Entity)) data[row.entity as Entity].push(row.payload);
  return data;
}

export async function replaceFinanceData(userId: string, data: FinanceData): Promise<void> {
  const values = entities.flatMap(entity => data[entity].map(item => ({ userId, entity, recordId: String(item.id), payload: item })));
  await db.transaction(async transaction => {
    await transaction.delete(financeRecords).where(eq(financeRecords.userId, userId));
    for (let i = 0; i < values.length; i += 100) await transaction.insert(financeRecords).values(values.slice(i, i + 100));
  });
}

export async function saveFinanceRecord(userId: string, entity: Entity, action: "create" | "update" | "delete", item: RecordItem): Promise<void> {
  const condition = and(eq(financeRecords.userId, userId), eq(financeRecords.entity, entity), eq(financeRecords.recordId, String(item.id)));
  if (action === "delete") { await db.delete(financeRecords).where(condition); return; }
  await db.insert(financeRecords).values({ userId, entity, recordId: String(item.id), payload: item, updatedAt: new Date() }).onConflictDoUpdate({ target: [financeRecords.userId, financeRecords.entity, financeRecords.recordId], set: { payload: item, updatedAt: new Date() } });
}
