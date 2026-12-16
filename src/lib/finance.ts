export type Entity = "transactions" | "accounts" | "categories" | "budgets" | "goals" | "debts" | "creditCards" | "jars" | "investments" | "recurring" | "budgetTransfers" | "goalTransfers" | "chitContributions" | "investmentSales" | "homeSettings" | "jarTransfers" | "chitPlans" | "chitAuctions";
export type RecordItem = { id: string; [key: string]: string | number };
export type FinanceData = Record<Entity, RecordItem[]>;

export const sheets: Record<Entity, { name: string; columns: string[] }> = {
  transactions: { name: "Transactions", columns: ["id", "date", "type", "amount", "category", "account", "note", "createdAt", "jarId", "allocations", "recurringId", "accountId", "loanId", "loanAction", "paymentMethod", "cardId", "splitJarIds"] },
  accounts: { name: "Accounts", columns: ["id", "name", "icon", "color", "openingBalance", "createdAt"] },
  categories: { name: "Categories", columns: ["id", "name", "type", "icon", "color", "createdAt"] },
  budgets: { name: "Budgets", columns: ["id", "category", "amount", "period", "createdAt", "jarId"] },
  goals: { name: "Goals", columns: ["id", "name", "target", "saved", "color", "deadline", "createdAt", "jarId"] },
  debts: { name: "Debts", columns: ["id", "name", "type", "total", "paid", "dueDate", "createdAt"] },
  creditCards: { name: "CreditCards", columns: ["id", "name", "limit", "openingBalance", "dueDay", "color", "createdAt"] },
  jars: { name: "Jars", columns: ["id", "name", "percent", "accountId", "color", "icon", "openingBalance", "createdAt"] },
  investments: { name: "Investments", columns: ["id", "name", "assetType", "jarId", "accountId", "quantity", "invested", "currentPrice", "purchaseDate", "priceDate", "priceHistory", "note", "createdAt", "quoteProvider", "symbol", "unit", "quoteCurrency", "valueMode", "chitMonthlyInstallment", "chitTotalMonths", "chitOpeningPaidMonths", "chitFaceValue", "chitDueDay"] },
  recurring: { name: "Recurring", columns: ["id", "name", "amount", "category", "jarId", "dayOfMonth", "startDate", "endDate", "active", "note", "createdAt", "frequency", "intervalDays", "accountId"] },
  budgetTransfers: { name: "BudgetFunding", columns: ["id", "date", "jarId", "budgetId", "amount", "note", "createdAt"] },
  goalTransfers: { name: "GoalFunding", columns: ["id", "date", "jarId", "goalId", "amount", "note", "createdAt"] },
  chitContributions: { name: "ChitInstallments", columns: ["id", "investmentId", "jarId", "accountId", "date", "amount", "note", "createdAt"] },
  investmentSales: { name: "InvestmentSales", columns: ["id", "investmentId", "date", "quantity", "proceeds", "fees", "jarId", "accountId", "note", "createdAt"] },
  jarTransfers: { name: "JarTransfers", columns: ["id", "date", "kind", "fromJarId", "toJarId", "fromAccountId", "toAccountId", "amount", "note", "createdAt"] },
  chitPlans: { name: "ChitPlans", columns: ["id", "investmentId", "commissionPct", "gstPct", "firstBidPct", "reinvestPct", "prizedPaysFull", "takenMonth", "createdAt"] },
  chitAuctions: { name: "ChitAuctions", columns: ["id", "investmentId", "month", "discount", "createdAt"] },
  homeSettings: { name: "HomeSettings", columns: ["id", "sourceType", "sourceId", "showIncome", "showExpenses", "showShortcuts", "showCashflow", "showSpending", "showRecent", "showBudgets", "createdAt", "navOrder", "showAlerts", "incomeSourceType", "incomeSourceId", "expenseSourceType", "expenseSourceId", "mobileNav", "sourceIds", "theme", "accent", "navIcons", "menuSide", "useJars"] },
};
export const defaultSidebarOrder = ["overview", "transactions", "jars", "investments", "recurring", "reports", "budgets", "accounts", "goals", "debts", "money-lent", "credit-cards"];
export const defaultMobileNav = ["overview", "jars", "add", "investments", "recurring"];
export const defaultMobileNavNoJars = ["overview", "transactions", "add", "investments", "recurring"];
export const PENDING_JARS_KEY = "dailywise-signup-use-jars";
export const defaultHomeSettings = (): RecordItem => ({ id: "home-main", sourceType: "all", sourceId: "", showIncome: "yes", showExpenses: "yes", showShortcuts: "yes", showCashflow: "yes", showSpending: "yes", showRecent: "yes", showBudgets: "yes", showAlerts: "yes", incomeSourceType: "all", incomeSourceId: "", expenseSourceType: "all", expenseSourceId: "", createdAt: new Date().toISOString(), navOrder: JSON.stringify(defaultSidebarOrder), mobileNav: JSON.stringify(defaultMobileNav), sourceIds: "", theme: "", accent: "", navIcons: "", menuSide: "", useJars: "" });
/** True unless the user has explicitly opted out of the 6-Jars method (`useJars === "no"`). */
export const isJarsEnabled = (data: FinanceData): boolean => data.homeSettings[0]?.useJars !== "no";

export const jarPresets = [
  { name: "Necessities", percent: 55, color: "#7466eb", icon: "home" },
  { name: "Financial freedom", percent: 10, color: "#34bfa5", icon: "trending" },
  { name: "Long-term savings", percent: 10, color: "#5fa9ef", icon: "piggy" },
  { name: "Play", percent: 10, color: "#f4a166", icon: "sparkles" },
  { name: "Education", percent: 10, color: "#af85ed", icon: "book" },
  { name: "Give", percent: 5, color: "#ed849c", icon: "heart" },
];
export const makeDefaultJars = (accountId: string): RecordItem[] => jarPresets.map((jar, i) => ({ id: `jar-${i + 1}-${crypto.randomUUID()}`, ...jar, accountId, openingBalance: 0, createdAt: new Date().toISOString() }));
export const entities = Object.keys(sheets) as Entity[];
export const isEntity = (value: unknown): value is Entity => typeof value === "string" && value in sheets;

const dateInMonth = (day: number, monthsBack = 0) => {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth() - monthsBack, monthsBack === 0 ? Math.min(day, d.getDate()) : day, 12).toISOString().slice(0, 10);
};
const makeTx = (id: string, day: number, type: string, amount: number, category: string, account: string, note: string, monthsBack = 0): RecordItem => ({ id, date: dateInMonth(day, monthsBack), type, amount, category, account, note, createdAt: new Date(Date.UTC(2000, 0, 1, 0, 0, Number(id.replace(/\D/g, "")) || 0)).toISOString(), jarId: "", allocations: "", recurringId: "" });
const demoJars: RecordItem[] = jarPresets.map((jar, i) => ({ id: `demo-jar-${i + 1}`, ...jar, accountId: i === 2 ? "a3" : "a1", openingBalance: 0, createdAt: "" }));

export const demoData: FinanceData = {
  accounts: [
    { id: "a1", name: "Main account", icon: "building", color: "#6b5ce7", openingBalance: 8750, createdAt: "" },
    { id: "a2", name: "Cash wallet", icon: "wallet", color: "#f2a54a", openingBalance: 1240, createdAt: "" },
    { id: "a3", name: "Savings", icon: "piggy", color: "#42bfa6", openingBalance: 4200, createdAt: "" },
  ],
  categories: [
    { id: "c1", name: "Food & drinks", type: "expense", icon: "utensils", color: "#ff9b75", createdAt: "" },
    { id: "c2", name: "Shopping", type: "expense", icon: "bag", color: "#a58cf2", createdAt: "" },
    { id: "c3", name: "Transport", type: "expense", icon: "car", color: "#76b9f7", createdAt: "" },
    { id: "c4", name: "Bills & utilities", type: "expense", icon: "receipt", color: "#f5bd67", createdAt: "" },
    { id: "c5", name: "Entertainment", type: "expense", icon: "sparkles", color: "#ef83aa", createdAt: "" },
    { id: "c6", name: "Health", type: "expense", icon: "heart", color: "#70ccb4", createdAt: "" },
    { id: "c7", name: "Salary", type: "income", icon: "briefcase", color: "#68c8a4", createdAt: "" },
    { id: "c8", name: "Freelance", type: "income", icon: "laptop", color: "#8c9cf6", createdAt: "" },
    { id: "c9", name: "Other", type: "expense", icon: "more", color: "#9ba7b7", createdAt: "" },
  ],
  transactions: [
    makeTx("t1", 20, "expense", 42.50, "Food & drinks", "Main account", "Lunch at The Greenhouse"),
    makeTx("t2", 19, "expense", 85, "Shopping", "Main account", "New running shoes"),
    makeTx("t3", 18, "income", 4250, "Salary", "Main account", "Monthly salary"),
    makeTx("t4", 17, "expense", 18.50, "Transport", "Cash wallet", "Metro card top-up"),
    makeTx("t5", 16, "expense", 120, "Bills & utilities", "Main account", "Internet & electricity"),
    makeTx("t6", 15, "income", 650, "Freelance", "Main account", "Design project"),
    makeTx("t7", 14, "expense", 32, "Entertainment", "Cash wallet", "Movie tickets"),
    makeTx("t8", 12, "expense", 64.80, "Food & drinks", "Main account", "Groceries"),
    makeTx("t9", 9, "expense", 38, "Health", "Main account", "Pharmacy"),
    makeTx("t10", 5, "expense", 74, "Shopping", "Main account", "Home essentials"),
    makeTx("t11", 22, "income", 4250, "Salary", "Main account", "Monthly salary", 1),
    makeTx("t12", 18, "expense", 245, "Food & drinks", "Main account", "Groceries and dining", 1),
    makeTx("t13", 13, "expense", 180, "Bills & utilities", "Main account", "Monthly bills", 1),
    makeTx("t14", 10, "expense", 96, "Transport", "Cash wallet", "Travel", 1),
    makeTx("t15", 20, "income", 4050, "Salary", "Main account", "Monthly salary", 2),
    makeTx("t16", 12, "expense", 470, "Shopping", "Main account", "Shopping", 2),
    makeTx("t17", 8, "expense", 210, "Food & drinks", "Main account", "Food", 2),
    makeTx("t18", 20, "income", 4050, "Salary", "Main account", "Monthly salary", 3),
    makeTx("t19", 9, "expense", 390, "Bills & utilities", "Main account", "Bills", 3),
    makeTx("t20", 20, "income", 3900, "Salary", "Main account", "Monthly salary", 4),
    makeTx("t21", 10, "expense", 680, "Shopping", "Main account", "Shopping", 4),
    makeTx("t22", 20, "income", 3900, "Salary", "Main account", "Monthly salary", 5),
    makeTx("t23", 11, "expense", 510, "Food & drinks", "Main account", "Food", 5),
    makeTx("t24", 10, "expense", 100, "Other", "Main account", "Money lent to Sam"),
    makeTx("t25", 12, "income", 25, "Freelance", "Main account", "Sam paid back"),
    makeTx("t26", 14, "expense", 50, "Bills & utilities", "Main account", "Credit card payment"),
  ].map(t => t.id === "t2" ? { ...t, jarId: "demo-jar-1", paymentMethod: "credit", cardId: "demo-card-1" } : t.id === "t24" ? { ...t, jarId: "demo-jar-4", loanAction: "lend", loanId: "d2" } : t.id === "t25" ? { ...t, jarId: "demo-jar-4", loanAction: "collect", loanId: "d2" } : t.id === "t26" ? { ...t, loanAction: "cardPayment", cardId: "demo-card-1", accountId: "a1", jarId: "" } : t.id === "t3" ? { ...t, account: "Multiple accounts", allocations: JSON.stringify(demoJars.map(j => ({ jarId: j.id, accountId: j.accountId, amount: Math.round(4250 * Number(j.percent)) / 100 }))) } : t.id === "t6" ? { ...t, jarId: "demo-jar-2" } : t.id === "t5" ? { ...t, jarId: "demo-jar-1", recurringId: "demo-rec-1" } : ["t1", "t2", "t8", "t9", "t10"].includes(String(t.id)) ? { ...t, jarId: "demo-jar-1" } : t),
  budgets: [
    { id: "b1", category: "Food & drinks", amount: 500, period: "monthly", jarId: "demo-jar-1", createdAt: "" },
    { id: "b2", category: "Shopping", amount: 350, period: "monthly", jarId: "demo-jar-1", createdAt: "" },
    { id: "b3", category: "Transport", amount: 200, period: "monthly", jarId: "demo-jar-1", createdAt: "" },
    { id: "b4", category: "Entertainment", amount: 150, period: "monthly", jarId: "demo-jar-4", createdAt: "" },
  ],
  goals: [
    { id: "g1", name: "Summer vacation", target: 3500, saved: 2140, color: "#7466eb", deadline: dateInMonth(1, -4), jarId: "demo-jar-3", createdAt: "" },
    { id: "g2", name: "Emergency fund", target: 10000, saved: 4200, color: "#40bda3", deadline: dateInMonth(1, -10), jarId: "demo-jar-3", createdAt: "" },
  ],
  debts: [
    { id: "d1", name: "Laptop installment", type: "owe", total: 1800, paid: 1200, dueDate: dateInMonth(1, -2), createdAt: "" },
    { id: "d2", name: "Sam's loan", type: "owed", total: 0, paid: 0, dueDate: "", createdAt: "" },
  ],
  creditCards: [{ id: "demo-card-1", name: "Everyday credit card", limit: 3000, openingBalance: 200, dueDay: 5, color: "#7466eb", createdAt: "" }],
  jars: demoJars,
  investments: [
    { id: "demo-investment-1", name: "Gold holdings", assetType: "Gold", jarId: "demo-jar-2", accountId: "a1", quantity: 2, invested: 200, currentPrice: 112, purchaseDate: dateInMonth(8, 2), priceDate: dateInMonth(20), priceHistory: JSON.stringify([{ date: dateInMonth(8, 2), price: 100 }, { date: dateInMonth(20), price: 112 }]), note: "Long-term investment", createdAt: "", quoteProvider: "goldapi", symbol: "XAU", unit: "g", quoteCurrency: "USD", valueMode: "dynamic" },
    { id: "demo-chit-1", name: "Community savings chit", assetType: "Chit fund", jarId: "demo-jar-3", accountId: "a3", quantity: 1, invested: 100, currentPrice: 215, purchaseDate: dateInMonth(1, 1), priceDate: dateInMonth(20), priceHistory: JSON.stringify([{ date: dateInMonth(1, 1), price: 100 }, { date: dateInMonth(20), price: 215 }]), note: "Illustrative monthly chit fund", createdAt: "", quoteProvider: "", symbol: "", unit: "share", quoteCurrency: "USD", valueMode: "manual", chitMonthlyInstallment: 100, chitTotalMonths: 12, chitOpeningPaidMonths: 1, chitFaceValue: 1200, chitDueDay: 10 },
  ],
  recurring: [
    { id: "demo-rec-1", name: "Internet & electricity", amount: 120, category: "Bills & utilities", jarId: "demo-jar-1", dayOfMonth: 16, startDate: dateInMonth(1, 3), endDate: "", active: "yes", note: "Monthly utilities", createdAt: "", frequency: "monthly", intervalDays: "" },
    { id: "demo-rec-2", name: "Streaming subscription", amount: 15, category: "Entertainment", jarId: "demo-jar-4", dayOfMonth: 25, startDate: dateInMonth(1, 2), endDate: "", active: "yes", note: "", createdAt: "", frequency: "monthly", intervalDays: "" },
    { id: "demo-rec-3", name: "House cleaning", amount: 40, category: "Bills & utilities", jarId: "demo-jar-1", dayOfMonth: "", startDate: dateInMonth(6, 1), endDate: "", active: "yes", note: "Every two weeks", createdAt: "", frequency: "fortnightly", intervalDays: "" },
    { id: "demo-rec-4", name: "Gym membership", amount: 11, category: "Health", jarId: "demo-jar-4", dayOfMonth: "", startDate: dateInMonth(4, 1), endDate: "", active: "yes", note: "Billed weekly", createdAt: "", frequency: "weekly", intervalDays: "" },
    { id: "demo-rec-5", name: "Vehicle insurance", amount: 310, category: "Transport", jarId: "demo-jar-1", dayOfMonth: 9, startDate: dateInMonth(9, 5), endDate: "", active: "yes", note: "Half-yearly premium", createdAt: "", frequency: "halfYearly", intervalDays: "" },
    { id: "demo-rec-6", name: "Cloud storage", amount: 30, category: "Bills & utilities", jarId: "demo-jar-4", dayOfMonth: 2, startDate: dateInMonth(2, 4), endDate: "", active: "yes", note: "Annual plan", createdAt: "", frequency: "yearly", intervalDays: "" },
  ],
  budgetTransfers: [
    { id: "demo-fund-1", date: dateInMonth(3), jarId: "demo-jar-1", budgetId: "b1", amount: 250, note: "Groceries & dining", createdAt: "" },
    { id: "demo-fund-2", date: dateInMonth(3), jarId: "demo-jar-1", budgetId: "b2", amount: 150, note: "Shopping allowance", createdAt: "" },
  ],
  goalTransfers: [{ id: "demo-goalfund-1", date: dateInMonth(3), jarId: "demo-jar-3", goalId: "g1", amount: 100, note: "Vacation savings", createdAt: "" }],
  chitContributions: [{ id: "demo-chit-payment-1", investmentId: "demo-chit-1", jarId: "demo-jar-3", accountId: "a3", date: dateInMonth(10), amount: 100, note: "Monthly installment", createdAt: "" }],
  investmentSales: [{ id: "demo-gold-sale-1", investmentId: "demo-investment-1", date: dateInMonth(21), quantity: 0.5, proceeds: 75, fees: 1, jarId: "demo-jar-2", accountId: "a1", note: "Partial gold sale", createdAt: "" }],
  homeSettings: [defaultHomeSettings()],
  jarTransfers: [],
  chitPlans: [],
  chitAuctions: [],
};

export const blankData = (): FinanceData => ({ transactions: [], accounts: [], categories: [], budgets: [], goals: [], debts: [], creditCards: [], jars: [], investments: [], recurring: [], budgetTransfers: [], goalTransfers: [], chitContributions: [], investmentSales: [], homeSettings: [], jarTransfers: [], chitPlans: [], chitAuctions: [] });
export const starterData = (options?: { useJars?: boolean }): FinanceData => {
  const accountId = crypto.randomUUID();
  const useJars = options?.useJars !== false;
  return {
    ...blankData(),
    accounts: [{ id: accountId, name: "Main account", icon: "building", color: "#6b5ce7", openingBalance: 0, createdAt: new Date().toISOString() }],
    categories: demoData.categories.map(c => ({ ...c, id: crypto.randomUUID() })),
    jars: useJars ? makeDefaultJars(accountId) : [],
    homeSettings: [{ ...defaultHomeSettings(), useJars: useJars ? "yes" : "no", mobileNav: JSON.stringify(useJars ? defaultMobileNav : defaultMobileNavNoJars) }],
  };
};
