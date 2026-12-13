import type { FinanceData, RecordItem } from "./finance";

/** Categories of one type, most used first (ties keep their original order), so the likeliest choice is always first. */
export function categoriesByUse(data: FinanceData, type: "income" | "expense"): RecordItem[] {
  const counts = new Map<string, number>();
  for (const t of data.transactions) if (t.type === type && t.category) counts.set(String(t.category), (counts.get(String(t.category)) || 0) + 1);
  return data.categories.filter(c => c.type === type).map((c, index) => ({ c, index, n: counts.get(String(c.name)) || 0 })).sort((a, b) => b.n - a.n || a.index - b.index).map(x => x.c);
}
export const topCategory = (data: FinanceData, type: "income" | "expense") => categoriesByUse(data, type)[0];

/** The jar of the most recently added transaction (people tend to repeat it), otherwise the first jar. */
export function preferredJar(data: FinanceData): RecordItem | undefined {
  const latest = [...data.transactions].filter(t => t.jarId && data.jars.some(j => j.id === t.jarId)).sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")) || String(b.date).localeCompare(String(a.date)))[0];
  return data.jars.find(j => j.id === latest?.jarId) || data.jars[0];
}
