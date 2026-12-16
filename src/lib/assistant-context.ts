import type { FinanceData, RecordItem } from "./finance";
import { accountCash, amount, budgetCarryIn, budgetRemaining, budgetSpent, flowTotal, goalSaved, investmentCostBasis, investmentRealizedProfit, investmentValueAt, jarAvailable, jarCash, recurringStatus } from "./ledger";
import { cardOutstanding, debtOutstanding, isOperatingTransaction } from "./liabilities";
import { analyze, chitInputsFromData, quickVerdict } from "./chit";
import { frequencyLabel, nextOccurrence } from "./recurrence";

/** What the assistant knows about the app itself. Keep in sync with the real screens. */
export const APP_GUIDE = `dailywise is a personal-finance web app: accounts, optional 6-Jars budgeting, budgets, savings goals, loans, credit cards, investments, chit funds and recurring bills. The user's data is stored privately in their personal account. Never mention internal backend vendors or database technology.

NAVIGATION: desktop = side menu (left by default; switchable to the right side in Settings -> Appearance & display -> Menu position, which also flips the profile menu, notifications, toasts, and AI assistant to the opposite side); mobile = bottom bar plus the slide-out menu. Sections: Overview (Home), Transactions, Money jars, Investments, Recurring payments, Reports, Budgets, Accounts, Savings goals, Debts I owe, Money lent, Credit cards, Settings.

ADD A TRANSACTION: "Add transaction" on Home/Transactions (or the + button on mobile). Choose Income or Expense, a category (you can add one in the form), amount, date and note. Loans: choose I borrowed / I lent / Pay back / Money lent was returned and select or create the loan record. Credit card: choose the credit-card payment method for a purchase, or "Pay a credit card" to pay it from a bank account (card payments are not spending). Income can go to one jar or be split across the jars you select; their percentages are re-weighted to 100% for that entry. Tap a transaction to edit or delete it.

MONEY JARS (optional — users can turn the 6-Jars method on or off during sign-up or in Settings -> Appearance & display -> Preferences; when off, transactions, budgets, goals, recurring bills and investments link directly to accounts): each jar maps to a real account and has a % share of income. The Money jars page shows each jar's cash and free (unreserved) cash; tap a jar for its log with date filters.
- Transfer between jars: Money jars -> "Transfer". If both jars are in the same account only the jar balances change; if they are in different accounts the cash moves between those accounts too. Transfers are not income or spending. Delete any transfer from the "Jar transfers" panel (with "Show all" for older ones), from a jar's activity log, or from an account's activity modal — a confirmation dialog previews the restored balances before deleting.
- Change a jar's mapped account: Money jars -> open the jar's Edit form -> pick another account. You are asked Yes/No: Yes moves the jar's whole current balance from the old account to the new one (the jar balance itself does not change); No only changes the mapping, so past money stays in the old account and new income/spending use the new one.
ACCOUNTS: places money lives. Tap an account for its dated activity, date filters and CSV export.
BUDGETS: monthly limits per expense category; overspending carries into next month. "Fund from jar" reserves cash inside a jar (not an expense).
SAVINGS GOALS: a target; "Fund from jar" reserves jar cash for it (no bank transfer).
DEBTS I OWE / MONEY LENT: loan records; principal is never counted as income or spending.
CREDIT CARDS: limit, outstanding balance, due day; pay a card from a bank account. Includes an Intelligent Credit Card Calculator and automatic due-date & high-utilization reminder notifications (in-app via the topbar bell and Home alerts, plus Web Push configured in Settings -> Notifications).
INVESTMENTS: gold, silver, mutual funds, stocks, crypto and more with manual or live prices (Gold-API, MFAPI.in, Finnhub/Twelve Data with your own free key under Settings). Sell records proceeds and realised gain. Purchases debit a jar and its account.
CHIT FUNDS (Investments, asset type "Chit fund"): add monthly installments, record the payout, and use "Chit Intelligence" on a chit card to see which month to take an auction chit, profit/loss per month, reinvestment value, a walk-away bid and to record real auction results. The "Chit calculator" button works for a chit you have not joined.
RECURRING PAYMENTS: bills/subscriptions with reminders; "Mark paid" creates the expense. Nothing is paid automatically. Each payment has a schedule: weekly, fortnightly (every 2 weeks), monthly, every 3 months, every 4 months, every N days (custom), half-yearly or yearly. Month-based schedules use the "due on day" of the month; day-based schedules count from the start date.
REPORTS: income/expense, spending by category, cash flow.
SETTINGS: account and security, 6-Jars method toggle, notifications (push reminders), live price API keys, Excel import/export, display currency, dark mode, menu position, sidebar and mobile navigation order, and this AI assistant (choose a provider such as OpenAI, OpenRouter, Google AI Studio (Gemini), Groq, Mistral, DeepSeek, xAI, Together, Anthropic or any OpenAI-compatible service, paste its API key, pick a model, and choose whether your numbers are shared; keys for several providers can be saved and switched between).

RULES OF THE MODEL: loan principal, credit-card payments, transfers and investment purchases are not counted as income or spending. A jar's cash is a virtual allocation of money held in its mapped account. Free cash = jar cash minus budget and goal reservations.`;

const round = (n: number) => Math.round(n * 100) / 100;
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export function financialContext(data: FinanceData, today: string, currency: string): string {
  const f = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(round(n));
  const ym = today.slice(0, 7);
  const prev = (() => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 2, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })();
  const jarName = (id: unknown) => data.jars.find(j => j.id === id)?.name || "";
  const out: string[] = [];
  out.push(`TODAY: ${today}. CURRENCY: ${currency}.`);
  const cash = sum(data.accounts.map(a => accountCash(data, a)));
  const invested = sum(data.investments.map(i => investmentValueAt(data, i, today)));
  const owedToMe = sum(data.debts.filter(d => d.type === "owed").map(d => debtOutstanding(data, d)));
  const iOwe = sum(data.debts.filter(d => d.type === "owe").map(d => debtOutstanding(data, d)));
  const cards = sum(data.creditCards.map(c => cardOutstanding(data, c)));
  out.push(`NET WORTH: ${f(cash + invested + owedToMe - iOwe - cards)} = account cash ${f(cash)} + investments ${f(invested)} + money lent ${f(owedToMe)} - debts owed ${f(iOwe)} - card balances ${f(cards)}`);
  out.push(`ACCOUNTS: ${data.accounts.map(a => `${a.name} ${f(accountCash(data, a))}`).join("; ") || "none"}`);
  out.push("JARS (name | % of income | cash | free after reservations | account):\n" + (data.jars.map(j => `- ${j.name} | ${amount(j.percent)}% | ${f(jarCash(data, String(j.id)))} | ${f(jarAvailable(data, String(j.id)))} | ${data.accounts.find(a => a.id === j.accountId)?.name || "?"}`).join("\n") || "- none"));
  const inc = flowTotal(data, ym, "income", "all"), exp = flowTotal(data, ym, "expense", "all");
  const pInc = flowTotal(data, prev, "income", "all"), pExp = flowTotal(data, prev, "expense", "all");
  out.push(`THIS MONTH (${ym}): income ${f(inc)}, expenses ${f(exp)}, saved ${f(inc - exp)}. LAST MONTH (${prev}): income ${f(pInc)}, expenses ${f(pExp)}, saved ${f(pInc - pExp)}.`);
  const byCategory = (month: string) => {
    const totals = new Map<string, number>();
    for (const t of data.transactions) if (t.type === "expense" && isOperatingTransaction(t) && String(t.date).startsWith(month)) totals.set(String(t.category || "Uncategorized"), (totals.get(String(t.category || "Uncategorized")) || 0) + amount(t.amount));
    return Array.from(totals.entries()).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([name, total]) => `${name} ${f(total)}`).join("; ") || "none";
  };
  out.push(`EXPENSES BY CATEGORY ${ym}: ${byCategory(ym)}`);
  out.push(`EXPENSES BY CATEGORY ${prev}: ${byCategory(prev)}`);
  const months = Array.from({ length: 12 }, (_, i) => { const [y, m] = ym.split("-").map(Number); const d = new Date(y, m - 1 - (11 - i), 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
  out.push(`MONTHLY TOTALS, oldest first (month: income / expenses): ${months.map(m => `${m}: ${Math.round(flowTotal(data, m, "income", "all"))} / ${Math.round(flowTotal(data, m, "expense", "all"))}`).join("; ")}`);
  if (data.budgets.length) out.push(`BUDGETS ${ym} (category | monthly limit | carried in | spent | remaining):\n` + data.budgets.map(b => `- ${b.category} | ${f(amount(b.amount))} | ${f(budgetCarryIn(data, b, ym))} | ${f(budgetSpent(data, b, ym))} | ${f(budgetRemaining(data, b, ym))}`).join("\n"));
  if (data.goals.length) out.push(`GOALS: ${data.goals.map(g => `${g.name} ${f(goalSaved(data, g))} of ${f(amount(g.target))}${g.deadline ? ` by ${g.deadline}` : ""}`).join("; ")}`);
  const owe = data.debts.filter(d => d.type === "owe"), owed = data.debts.filter(d => d.type === "owed");
  if (owe.length) out.push(`DEBTS I OWE: ${owe.map(d => `${d.name} ${f(debtOutstanding(data, d))}`).join("; ")}`);
  if (owed.length) out.push(`MONEY LENT TO OTHERS: ${owed.map(d => `${d.name} ${f(debtOutstanding(data, d))}`).join("; ")}`);
  if (data.creditCards.length) out.push(`CREDIT CARDS: ${data.creditCards.map(c => `${c.name} owes ${f(cardOutstanding(data, c))} of ${f(amount(c.limit))} limit, due day ${c.dueDay}`).join("; ")}`);
  const holdings = data.investments.filter(i => investmentValueAt(data, i, today) > 0 || i.assetType === "Chit fund");
  if (holdings.length) {
    out.push(`INVESTMENTS (realised gains to date ${f(sum(data.investments.map(i => investmentRealizedProfit(data, i))))}):`);
    for (const i of holdings) {
      const value = investmentValueAt(data, i, today), cost = investmentCostBasis(data, i);
      let line = `- ${i.name} (${i.assetType}): value ${f(value)}, cost ${f(cost)}, unrealised ${f(value - cost)}`;
      if (i.assetType === "Chit fund") {
        const a = analyze(chitInputsFromData(data, i)); const v = quickVerdict(a);
        line += `; instalment ${f(amount(i.chitMonthlyInstallment))}, ${a.p}/${amount(i.chitTotalMonths)} paid`;
        if (v.kind === "take") line += `; Chit Intelligence: take it at the next auction (month ${v.month})`;
        else if (v.kind === "wait") line += `; Chit Intelligence: wait, best month is ${v.month} (${f(v.gain)} better than the next auction)`;
        else if (v.kind === "taken") line += "; chit already taken";
        if (a.walkAway && a.walkAway.state === "limit") line += `; walk-away bid about ${f(a.walkAway.amount)} (${a.walkAway.pct.toFixed(1)}% of chit)`;
      }
      out.push(line);
    }
  }
  const bills = data.recurring.filter(r => r.active !== "no").map(r => { const next = nextOccurrence(r, today); return `${r.name} ${f(amount(r.amount))} ${frequencyLabel(r)}${next ? `, next due ${next}` : ""} (${recurringStatus(r, data, ym)})`; });
  if (bills.length) out.push(`RECURRING PAYMENTS ${ym}: ${bills.join("; ")}`);
  const recent: RecordItem[] = [...data.transactions].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 40);
  out.push("RECENT TRANSACTIONS (date | type | amount | category | jar | note):\n" + (recent.map(t => `- ${t.date} | ${t.loanAction ? `${t.type}/${t.loanAction}` : t.type} | ${f(amount(t.amount))} | ${t.category || ""} | ${jarName(t.jarId)} | ${t.note || ""}`).join("\n") || "- none"));
  const moves = [...(data.jarTransfers ?? [])].sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 5);
  if (moves.length) out.push(`RECENT JAR TRANSFERS: ${moves.map(m => m.kind === "accountMove" ? `${m.date} ${jarName(m.fromJarId)} balance moved between accounts ${f(amount(m.amount))}` : `${m.date} ${jarName(m.fromJarId)} -> ${jarName(m.toJarId)} ${f(amount(m.amount))}`).join("; ")}`);
  out.push(`TRANSACTION COUNT: ${data.transactions.length} in total.`);
  return out.join("\n");
}

export function buildSystemPrompt(opts: { data: FinanceData | null; today: string; currency: string }): string {
  const head = `You are "dailywise AI", the built-in assistant of the dailywise personal-finance app.
You help with (1) the user's own money, answering from the DATA section below, and (2) how to use the app, answering from the APP GUIDE.

How to answer:
- Be concise and friendly. Use short paragraphs or bullet points, the user's currency, and put key numbers in **bold**.
- Only state numbers that appear in the data or that you calculate from it (show the arithmetic briefly when it helps). If the data does not contain what is needed, say so and say where in the app to find or record it. Never invent transactions, balances or prices.
- For "how do I..." questions give numbered steps using the exact page and button names from the APP GUIDE.
- For decisions (can I afford it, should I invest, which chit month) give a reasoned view based on their numbers, mention the main assumption, and remind them it is a general estimate and not professional financial advice.
- Stay on personal finance and this app. For anything unrelated, politely say you can only help with money and dailywise and offer an example question.
- You can only read data. You cannot change anything; tell the user which screen to use to make a change.

TODAY: ${opts.today}

=== APP GUIDE ===
${APP_GUIDE}`;
  if (!opts.data) return `${head}

=== DATA ===
The user has switched off "share my financial data" in Settings > AI assistant, so you cannot see any of their numbers. Answer general finance and app-usage questions, and if they ask about their own figures, tell them they can turn data sharing on in Settings > AI assistant.`;
  return `${head}

=== DATA (the user's current finances, a snapshot taken when they sent this message) ===
${financialContext(opts.data, opts.today, opts.currency)}`;
}
