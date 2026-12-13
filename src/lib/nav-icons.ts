/** Custom icons for the app's sections, stored in the synced home settings as JSON: { "transactions": "Receipt", ... }. */
export const NAV_ICON_IDS = ["overview", "transactions", "jars", "investments", "recurring", "reports", "budgets", "accounts", "goals", "debts", "money-lent", "credit-cards", "settings"];
export const ICON_NAME = /^[A-Za-z][A-Za-z0-9]{1,40}$/;

export function parseNavIcons(raw: unknown): Record<string, string> {
  let parsed: unknown;
  try { parsed = JSON.parse(String(raw || "{}")); } catch { return {}; }
  const out: Record<string, string> = {};
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const [id, name] of Object.entries(parsed as Record<string, unknown>)) if (NAV_ICON_IDS.includes(id) && typeof name === "string" && ICON_NAME.test(name)) out[id] = name;
  }
  return out;
}
