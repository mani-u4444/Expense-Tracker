import { NextResponse } from "next/server";
import { authenticatedUser, supabaseConfigured } from "@/lib/supabase-server";
import { loadFinanceData, saveFinanceRecord } from "@/lib/finance-store";
import { defaultSidebarOrder, isEntity, isJarsEnabled, sheets, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import { accountCash, allocationsFor, amount, budgetCarryIn, budgetFunded, budgetRemaining, budgetSpent, goalSaved, investmentRemainingQuantity, jarAvailableAt, jarCash } from "@/lib/ledger";
import { cardOutstanding, debtOutstanding, isCreditPurchase } from "@/lib/liabilities";
import { transferProblem } from "@/lib/transfers";
import { featuredIds } from "@/lib/featured";
import { isHexColor, isThemeId } from "@/lib/themes";
import { ICON_NAME, NAV_ICON_IDS } from "@/lib/nav-icons";
import { FREQUENCIES } from "@/lib/recurrence";

export const dynamic = "force-dynamic";

function validate(data: FinanceData, entity: Entity, action: string, item: RecordItem) {
  const useJars = isJarsEnabled(data);
  const old = data[entity].find(row => row.id === item.id);
  if (action === "create" && old) throw new Error("This record already exists. Refresh and try again.");
  if (action !== "create" && !old) throw new Error("This record no longer exists. Refresh and try again.");
  if (action === "delete") {
    if (entity === "jars" && data.jarTransfers.some(t => t.fromJarId === item.id || t.toJarId === item.id)) throw new Error("This jar has transfers. Delete them before deleting the jar.");
    if (entity === "accounts" && data.jarTransfers.some(t => t.fromAccountId === item.id || t.toAccountId === item.id)) throw new Error("This account has jar transfers or balance moves. Delete them before deleting the account.");
    if (entity === "jars" && (data.transactions.some(t => t.jarId === item.id || allocationsFor(t).some(a => a.jarId === item.id)) || data.investments.some(i => i.jarId === item.id) || data.recurring.some(r => r.jarId === item.id) || data.budgets.some(b => b.jarId === item.id) || data.goals.some(g => g.jarId === item.id) || data.budgetTransfers.some(t => t.jarId === item.id) || data.goalTransfers.some(t => t.jarId === item.id) || data.investmentSales.some(sale => sale.jarId === item.id))) throw new Error("This jar has linked records. Move or delete its budgets, goals, payments, and history first.");
    if (entity === "budgets" && data.budgetTransfers.some(t => t.budgetId === item.id)) throw new Error("Delete this budget's funding entries before deleting it.");
    if (entity === "goals" && data.goalTransfers.some(t => t.goalId === item.id)) throw new Error("Delete this goal's funding entries before deleting it.");
    if (entity === "debts" && data.transactions.some(t => t.loanId === item.id)) throw new Error("This loan has linked transactions. Delete those entries before removing it.");
    if (entity === "creditCards" && data.transactions.some(t => t.cardId === item.id)) throw new Error("This credit card has purchases or payments. Delete those entries first.");
    if (entity === "investments" && (data.chitContributions.some(entry => entry.investmentId === item.id) || data.investmentSales.some(sale => sale.investmentId === item.id))) throw new Error("Remove linked installments and sale records before deleting this investment.");
    if (entity === "chitContributions" && data.investmentSales.some(sale => sale.investmentId === item.investmentId)) throw new Error("Remove the chit payout before changing its contribution history.");
    if (entity === "accounts" && (data.jars.some(j => j.accountId === item.id) || data.investments.some(i => i.accountId === item.id) || data.recurring.some(r => r.accountId === item.id) || data.transactions.some(t => t.accountId === item.id || (!t.accountId && t.account === item.name) || allocationsFor(t).some(a => a.accountId === item.id)) || data.investmentSales.some(sale => sale.accountId === item.id))) throw new Error("This account is in use. Move its linked records before deleting it.");
    return;
  }
  if (entity === "jarTransfers") {
    if (action !== "create") throw new Error("Transfers cannot be edited. Delete it and enter a new one.");
    const problem = transferProblem(data, item);
    if (problem) throw new Error(problem);
    return;
  }
  if (entity === "chitPlans" || entity === "chitAuctions") {
    const chit = data.investments.find(asset => asset.id === item.investmentId && asset.assetType === "Chit fund");
    if (!chit) throw new Error("Choose a chit fund.");
    const tenure = amount(chit.chitTotalMonths);
    if (entity === "chitPlans") {
      for (const [key, label, low, high] of [["commissionPct", "Commission", 0, 20], ["gstPct", "GST", 0, 100], ["firstBidPct", "First auction discount", 0, 100], ["reinvestPct", "Reinvestment return", -50, 200]] as const) {
        const value = Number(item[key]);
        if (!Number.isFinite(value) || value < low || value > high) throw new Error(`${label} must be between ${low} and ${high}.`);
      }
      if (!["yes", "no"].includes(String(item.prizedPaysFull))) throw new Error("Invalid chit assumption.");
      if (item.takenMonth !== "" && (!Number.isInteger(Number(item.takenMonth)) || Number(item.takenMonth) < 1 || Number(item.takenMonth) > tenure)) throw new Error(`The month you took the chit must be between 1 and ${tenure}.`);
      if (data.chitPlans.some(plan => plan.investmentId === chit.id && plan.id !== item.id)) throw new Error("This chit already has saved assumptions. Refresh and try again.");
    } else {
      const month = Number(item.month), discount = Number(item.discount);
      if (!Number.isInteger(month) || month < 1 || month > tenure) throw new Error(`Choose a month between 1 and ${tenure}.`);
      if (!Number.isFinite(discount) || discount < 0 || discount > amount(chit.chitMonthlyInstallment) * tenure) throw new Error("Enter a winning discount between zero and the chit value.");
      if (data.chitAuctions.some(entry => entry.investmentId === chit.id && Number(entry.month) === month && entry.id !== item.id)) throw new Error("This month's auction result already exists. Refresh and try again.");
    }
    return;
  }
  if (entity === "categories") {
    const name = String(item.name || "").trim();
    if (!name || !["income", "expense"].includes(String(item.type))) throw new Error("Enter a name and choose Income or Expense.");
    if (data.categories.some(category => category.id !== item.id && String(category.name).trim().toLowerCase() === name.toLowerCase())) throw new Error("A category with this name already exists.");
  }
  if (entity === "accounts") {
    if (!String(item.name || "").trim()) throw new Error("Enter an account name.");
    if (data.accounts.some(a => a.id !== item.id && a.name === item.name)) throw new Error("Account names must be unique.");
    if (old && old.name !== item.name && data.transactions.some(t => !t.accountId && t.account === old.name)) throw new Error("This account has older transactions linked by name. Keep its name to preserve their balances.");
  }
  if (entity === "jars") {
    if (!String(item.name || "").trim() || !data.accounts.some(a => a.id === item.accountId)) throw new Error("Give the jar a name and a valid destination account.");
    if (!Number.isFinite(Number(item.percent)) || amount(item.percent) < 0 || amount(item.percent) > 100) throw new Error("Jar percentage must be between 0 and 100.");
    if (amount(item.openingBalance) < 0) throw new Error("Opening jar cash cannot be negative.");
  }
  if (entity === "transactions") {
    if (!Number.isFinite(Number(item.amount)) || amount(item.amount) <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(item.date)) || !["income", "expense"].includes(String(item.type))) throw new Error("Enter a valid date, type, and amount.");
    if (item.loanAction !== "cardPayment" && !data.categories.some(category => category.type === item.type && category.name === item.category) && (action === "create" || old?.category !== item.category || old?.type !== item.type)) throw new Error("Choose or create a category for this transaction type.");
    const loanAction = String(item.loanAction || "");
    if (!["", "borrow", "repay", "lend", "collect", "cardPayment"].includes(loanAction)) throw new Error("Invalid loan or card action.");
    if (loanAction && loanAction !== "cardPayment") {
      const debt = data.debts.find(d => d.id === item.loanId);
      const expectedType = loanAction === "borrow" || loanAction === "repay" ? "owe" : "owed";
      if (!debt || debt.type !== expectedType) throw new Error("Choose a matching debt or money-lent record.");
      if ((loanAction === "borrow" || loanAction === "collect") !== (item.type === "income")) throw new Error("Choose the correct income or expense direction for this loan action.");
      if (item.paymentMethod === "credit" || item.cardId) throw new Error("Loan principal cannot be charged to a credit card.");
      const prior = old?.loanId === item.loanId && old?.loanAction === item.loanAction ? amount(old.amount) : 0;
      if ((loanAction === "repay" || loanAction === "collect") && amount(item.amount) > debtOutstanding(data, debt) + prior + .001) throw new Error("Repayment exceeds the outstanding balance.");
    }
    if (loanAction === "cardPayment") {
      const card = data.creditCards.find(c => c.id === item.cardId);
      const account = data.accounts.find(a => a.id === item.accountId);
      if (item.type !== "expense" || !card || !account || item.account !== account.name || item.jarId || item.loanId) throw new Error("Choose a card and a valid paying bank account.");
      const previous = old?.cardId === card.id && old?.loanAction === "cardPayment" ? amount(old.amount) : 0;
      if (amount(item.amount) > cardOutstanding(data, card) + previous + .001) throw new Error("Payment exceeds the credit card's outstanding balance.");
    } else if (item.paymentMethod === "credit") {
      const card = data.creditCards.find(c => c.id === item.cardId);
      const previous = old && isCreditPurchase(old) && old.cardId === item.cardId ? amount(old.amount) : 0;
      if (item.type !== "expense" || loanAction || !card) throw new Error("Choose a valid credit card for this purchase.");
      if (cardOutstanding(data, card) - previous + amount(item.amount) > amount(card.limit) + .001) throw new Error("This purchase would exceed the credit card limit.");
    } else if (item.cardId) throw new Error("Remove the linked card when paying from a bank account.");
    if ((loanAction === "cardPayment" || item.paymentMethod === "credit") && String(item.date) > new Date().toISOString().slice(0, 10)) throw new Error("Credit card transactions cannot be dated in the future.");
    const parts = allocationsFor(item);
    if (!parts.length && item.splitJarIds) throw new Error("Clear selected split jars when depositing into one jar.");
    if (item.allocations && !parts.length) throw new Error("Invalid jar split. Review your allocations.");
    if (parts.length) {
      if (item.type !== "income" || item.jarId) throw new Error("Only income can be split between jars.");
      const total = parts.reduce((s, p) => s + p.amount, 0);
      if (Math.abs(total - amount(item.amount)) > 0.005 || parts.some(p => p.amount < 0 || !data.jars.some(j => j.id === p.jarId && j.accountId === p.accountId))) throw new Error("Split amounts must match the income total and every jar's mapped account.");
      if (new Set(parts.map(part => part.jarId)).size !== parts.length) throw new Error("Each selected jar may appear only once in a split.");
      if (item.splitJarIds) {
        let selected: unknown;
        try { selected = JSON.parse(String(item.splitJarIds)); } catch { throw new Error("Invalid selected jars for this income."); }
        if (!Array.isArray(selected) || selected.length !== parts.length || selected.some(id => typeof id !== "string" || !parts.some(part => part.jarId === id))) throw new Error("Selected jars must match the saved income allocations.");
      }
    } else if (item.jarId) {
      const jar = data.jars.find(j => j.id === item.jarId);
      const account = data.accounts.find(a => a.id === jar?.accountId);
      if (!jar || !account || item.accountId !== account.id || item.account !== account.name) throw new Error("The transaction's account must match the jar's mapped account.");
    } else {
      if (action === "create" && useJars && data.jars.length && loanAction !== "cardPayment") throw new Error("Choose a jar for this transaction.");
      if (item.paymentMethod !== "credit" && !data.accounts.some(a => item.accountId ? a.id === item.accountId : a.name === item.account)) throw new Error("Choose a valid account.");
    }
    if (item.recurringId) {
      const schedule = data.recurring.find(entry => entry.id === item.recurringId);
      const monthly = !schedule || String(schedule.frequency || "monthly") === "monthly";
      const clash = data.transactions.some(t => t.id !== item.id && t.recurringId === item.recurringId && (monthly ? String(t.date).slice(0, 7) === String(item.date).slice(0, 7) : String(t.date) === String(item.date)));
      if (clash) throw new Error(monthly ? "This recurring payment was already recorded for that month." : "This recurring payment was already recorded for that date.");
    }
  }
  if (entity === "debts") {
    if (!String(item.name || "").trim() || !["owe", "owed"].includes(String(item.type)) || amount(item.total) < 0 || amount(item.paid) < 0 || amount(item.paid) > amount(item.total)) throw new Error("Enter a name, direction and valid opening loan balance.");
    if (old && old.type !== item.type && data.transactions.some(t => t.loanId === item.id)) throw new Error("A loan with transactions cannot change direction.");
  }
  if (entity === "creditCards") {
    if (!String(item.name || "").trim() || amount(item.limit) <= 0 || amount(item.openingBalance) < 0 || amount(item.openingBalance) > amount(item.limit) || amount(item.dueDay) < 1 || amount(item.dueDay) > 31) throw new Error("Enter a card name, positive limit, opening owed balance within the limit, and due day (1–31).");
    if (old && cardOutstanding(data, old) - amount(old.openingBalance) + amount(item.openingBalance) > amount(item.limit) + .001) throw new Error("The new limit is lower than the card's current outstanding balance.");
  }
  if (entity === "budgets") {
    if (amount(item.amount) <= 0 || !data.categories.some(c => c.name === item.category && c.type === "expense")) throw new Error("Select an expense category and a positive monthly limit.");
    if (item.jarId && !data.jars.some(j => j.id === item.jarId)) throw new Error("Choose a valid jar for this budget.");
    if (old && data.budgetTransfers.some(t => t.budgetId === old.id) && (old.jarId !== item.jarId || old.category !== item.category)) throw new Error("A funded budget's jar and category cannot change. Remove its funding entries first.");
    if (data.budgets.some(b => b.id !== item.id && b.category === item.category && b.jarId === item.jarId)) throw new Error(item.jarId ? "This category already has a budget for that jar." : "This category already has a budget.");
  }
  if (entity === "goals") {
    if (!String(item.name || "").trim() || amount(item.target) <= 0) throw new Error("Enter a name and a positive savings target.");
    if (item.jarId && !data.jars.some(j => j.id === item.jarId)) throw new Error("Choose a valid jar for this goal.");
    if (old && old.jarId !== item.jarId && data.goalTransfers.some(t => t.goalId === item.id)) throw new Error("Remove goal funding before changing its jar.");
  }
  if (entity === "budgetTransfers" || entity === "goalTransfers") {
    const jar = data.jars.find(j => j.id === item.jarId);
    if (!jar || amount(item.amount) <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(String(item.date)) || String(item.date) > new Date().toISOString().slice(0, 10)) throw new Error("Choose a jar, positive amount, and a date no later than today.");
    const oldAmount = old && old.jarId === item.jarId ? amount(old.amount) : 0;
    let requiredAvailable = amount(item.amount);
    if (entity === "budgetTransfers") {
      const budget = data.budgets.find(b => b.id === item.budgetId && b.jarId === item.jarId);
      if (!budget) throw new Error("Map the budget to this jar before funding it.");
      const funded = budgetFunded(data, String(budget.id), String(item.date).slice(0, 7));
      const previous = old && String(old.date).slice(0, 7) === String(item.date).slice(0, 7) ? amount(old.amount) : 0;
      if (funded - previous + amount(item.amount) > amount(budget.amount) + .001) throw new Error("This would fund more than the budget's monthly recurring limit.");
      const month = String(item.date).slice(0, 7);
      const fundedAtDate = budgetFunded(data, String(budget.id), month, String(item.date));
      const priorAtDate = old && old.jarId === item.jarId && String(old.date) <= String(item.date) && String(old.date).slice(0, 7) === month ? amount(old.amount) : 0;
      const projected = Math.max(0, fundedAtDate - priorAtDate + amount(item.amount) - budgetCarryIn(data, budget, month) - budgetSpent(data, budget, month, String(item.date)));
      requiredAvailable = Math.max(0, projected - budgetRemaining(data, budget, month, String(item.date)));
    } else {
      const goal = data.goals.find(g => g.id === item.goalId && g.jarId === item.jarId);
      if (!goal) throw new Error("Map the savings goal to this jar before funding it.");
      if (goalSaved(data, goal) - (old ? amount(old.amount) : 0) + amount(item.amount) > amount(goal.target) + .001) throw new Error("This would exceed the goal's target amount.");
    }
    if (jarAvailableAt(data, String(jar.id), String(item.date)) + (entity === "goalTransfers" ? oldAmount : 0) + .001 < requiredAvailable) throw new Error("Not enough unreserved cash in this jar for the new allocation.");
  }
  if (entity === "homeSettings") {
    if (!["all", "account", "jar", "budget"].includes(String(item.sourceType))) throw new Error("Choose a valid home balance source.");
    if (item.sourceType === "account" || item.sourceType === "jar") {
      const pool = item.sourceType === "account" ? data.accounts : data.jars;
      const ids = featuredIds(item);
      if (item.sourceIds && String(item.sourceIds).length > 4000) throw new Error("Too many accounts or jars selected.");
      if (!ids.length || ids.length > 100 || ids.some(id => !pool.some(entry => entry.id === id))) throw new Error(ids.length > 1 ? `One of the selected ${item.sourceType}s no longer exists.` : `The selected ${item.sourceType} no longer exists.`);
      if (item.sourceIds && String(item.sourceId) !== ids[0]) throw new Error("The featured balance selection is inconsistent. Please try again.");
    }
    if (item.sourceType === "budget" && !data.budgets.some(b => b.id === item.sourceId)) throw new Error("The selected budget no longer exists.");
    if (action === "create" && data.homeSettings.length) throw new Error("Home settings already exist. Update them instead.");
    if (item.theme !== "" && !isThemeId(item.theme)) throw new Error("Choose one of the available colour themes.");
    if (item.theme === "custom" ? !isHexColor(item.accent) : item.accent !== "") throw new Error("Choose a valid accent colour.");
    if (item.navIcons) {
      let icons: unknown;
      try { icons = JSON.parse(String(item.navIcons)); } catch { throw new Error("Invalid section icons."); }
      if (String(item.navIcons).length > 2000 || !icons || typeof icons !== "object" || Array.isArray(icons) || Object.entries(icons).some(([id, name]) => !NAV_ICON_IDS.includes(id) || typeof name !== "string" || !ICON_NAME.test(name))) throw new Error("Invalid section icons.");
    }
    for (const kind of ["income", "expense"] as const) {
      const source = String(item[`${kind}SourceType`] || "all");
      const id = item[`${kind}SourceId`];
      if (!["all", "account", "jar", "category"].includes(source)) throw new Error(`Invalid ${kind} total source.`);
      const choices = source === "account" ? data.accounts : source === "jar" ? data.jars : source === "category" ? data.categories.filter(category => category.type === kind) : [];
      if (source !== "all" && !choices.some(choice => choice.id === id)) throw new Error(`Choose a valid ${kind} ${source}.`);
    }
    if (item.mobileNav) {
      let tabs: unknown;
      try { tabs = JSON.parse(String(item.mobileNav)); } catch { throw new Error("Invalid mobile navigation preferences."); }
      if (!Array.isArray(tabs) || !(tabs.length === 5 || (tabs.length === 4 && !tabs.includes("add"))) || new Set(tabs).size !== tabs.length || tabs.some(id => typeof id !== "string" || id !== "add" && !defaultSidebarOrder.includes(id))) throw new Error("Choose five different mobile tabs.");
    }
    if (item.navOrder) {
      let ids: unknown;
      try { ids = JSON.parse(String(item.navOrder)); } catch { throw new Error("Invalid sidebar order."); }
      if (!Array.isArray(ids) || ids.length > defaultSidebarOrder.length || new Set(ids).size !== ids.length || ids.some(id => typeof id !== "string" || !defaultSidebarOrder.includes(id))) throw new Error("Sidebar order contains invalid or duplicate sections.");
    }
    if (item.menuSide !== "" && item.menuSide !== undefined && item.menuSide !== "left" && item.menuSide !== "right") {
      throw new Error("Menu position must be left or right.");
    }
    if (item.useJars !== "" && item.useJars !== undefined && item.useJars !== "yes" && item.useJars !== "no") {
      throw new Error("Invalid 6-jars preference.");
    }
  }
  if (entity === "investments") {
    const jar = item.jarId ? data.jars.find(j => j.id === item.jarId) : undefined;
    const allowJarless = !useJars || Boolean(old && !old.jarId);
    const account = jar ? data.accounts.find(a => a.id === jar.accountId) : allowJarless ? data.accounts.find(a => a.id === item.accountId) : undefined;
    if (item.jarId && (!jar || !account || account.id !== item.accountId)) throw new Error("Choose an investment jar with a mapped account.");
    if (!item.jarId && (!allowJarless || !account)) throw new Error(useJars ? "Choose an investment jar with a mapped account." : "Choose a funding account for this investment.");
    if (old && (old.jarId !== item.jarId || old.accountId !== item.accountId)) throw new Error("An existing asset's funding source cannot be changed. Create a new asset for a different source.");
    if (old && data.investmentSales.some(sale => sale.investmentId === item.id) && (amount(old.quantity) !== amount(item.quantity) || amount(old.invested) !== amount(item.invested) || old.purchaseDate !== item.purchaseDate || old.assetType !== item.assetType)) throw new Error("An investment with sales cannot change its original quantity, cost, date or type.");
    if (!String(item.name || "").trim() || amount(item.quantity) <= 0 || !item.purchaseDate) throw new Error("Enter an asset name, quantity, and start or purchase date.");
    if (item.assetType === "Chit fund") {
      if (amount(item.quantity) !== 1 || amount(item.invested) < 0 || amount(item.currentPrice) < 0 || item.valueMode !== "manual" || item.quoteProvider) throw new Error("Chit funds use one manual-valued holding with a nonnegative opening contribution.");
      if (amount(item.chitMonthlyInstallment) <= 0 || !Number.isInteger(Number(item.chitTotalMonths)) || amount(item.chitTotalMonths) < 1 || amount(item.chitTotalMonths) > 600 || !Number.isInteger(Number(item.chitOpeningPaidMonths)) || amount(item.chitOpeningPaidMonths) < 0 || amount(item.chitFaceValue) <= 0 || !Number.isInteger(Number(item.chitDueDay)) || amount(item.chitDueDay) < 1 || amount(item.chitDueDay) > 31) throw new Error("Enter a monthly installment, tenure, opening paid months, face value and due day.");
      if (amount(item.chitOpeningPaidMonths) + data.chitContributions.filter(entry => entry.investmentId === item.id).length > amount(item.chitTotalMonths)) throw new Error("Paid installments cannot exceed the chit fund tenure.");
    } else if (amount(item.invested) <= 0 || amount(item.currentPrice) <= 0) throw new Error("Enter an invested amount and unit price above zero.");
    if (old?.assetType === "Chit fund" && item.assetType !== "Chit fund" && data.chitContributions.some(entry => entry.investmentId === item.id)) throw new Error("Remove chit installments before changing this asset type.");
    if (String(item.purchaseDate) > new Date().toISOString().slice(0, 10)) throw new Error("Purchase date cannot be in the future.");
    if (item.valueMode === "dynamic" && (!["goldapi", "mfapi", "finnhub", "twelvedata"].includes(String(item.quoteProvider)) || !/^[A-Za-z0-9._:\/-]{1,32}$/.test(String(item.symbol)))) throw new Error("Dynamic assets need a supported quote provider and symbol.");
    const additional = amount(item.invested) - (old ? amount(old.invested) : 0);
    if (additional > 0 && jar && useJars && jarAvailableAt(data, String(jar.id), new Date().toISOString().slice(0, 10)) + 0.001 < additional) throw new Error("Not enough unreserved cash in this jar. Add income or opening jar cash first.");
    if (additional > 0 && account && accountCash(data, account) + 0.001 < additional) throw new Error("Not enough available cash in the selected account.");
  }
  if (entity === "investmentSales") {
    const asset = data.investments.find(investment => investment.id === item.investmentId);
    const jar = item.jarId ? data.jars.find(entry => entry.id === item.jarId) : undefined;
    const account = jar ? data.accounts.find(entry => entry.id === jar.accountId) : (!useJars ? data.accounts.find(entry => entry.id === item.accountId) : undefined);
    if (!asset || !account || item.accountId !== account.id || (item.jarId && !jar) || (!item.jarId && useJars)) throw new Error(useJars ? "Choose an investment and a valid destination jar with a mapped bank account." : "Choose an investment and a valid destination bank account.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.date)) || String(item.date) < String(asset.purchaseDate) || String(item.date) > new Date().toISOString().slice(0, 10)) throw new Error("Sale date must be between the purchase date and today.");
    if (!Number.isFinite(Number(item.quantity)) || amount(item.quantity) <= 0 || !Number.isFinite(Number(item.proceeds)) || amount(item.proceeds) <= 0 || amount(item.fees) < 0 || amount(item.fees) >= amount(item.proceeds)) throw new Error("Enter a valid sold quantity, gross proceeds, and fees below proceeds.");
    const previous = old?.investmentId === asset.id ? amount(old.quantity) : 0;
    if (amount(item.quantity) > investmentRemainingQuantity(data, asset) + previous + .00000001) throw new Error("You cannot sell more units than you currently hold.");
    if (asset.assetType === "Chit fund" && (amount(item.quantity) !== 1 || data.chitContributions.some(entry => entry.investmentId === asset.id && String(entry.date) > String(item.date)))) throw new Error("A chit fund payout redeems the full subscription after its last recorded installment.");
  }
  if (entity === "chitContributions") {
    const chit = data.investments.find(asset => asset.id === item.investmentId && asset.assetType === "Chit fund");
    const jar = chit?.jarId ? data.jars.find(entry => entry.id === chit.jarId) : undefined;
    const account = jar ? data.accounts.find(entry => entry.id === jar.accountId) : data.accounts.find(entry => entry.id === chit?.accountId);
    const jarOk = jar ? (item.jarId === jar.id || (!useJars && !item.jarId)) : (!item.jarId && (!useJars || !chit?.jarId));
    if (!chit || !account || !jarOk || item.accountId !== account.id) throw new Error(useJars ? "Choose a chit fund funded by a valid jar and account." : "Choose a chit fund funded by a valid bank account.");
    if (data.investmentSales.some(sale => sale.investmentId === chit.id)) throw new Error("This chit fund has been paid out. Remove the payout before adding installments.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(item.date)) || String(item.date) < String(chit.purchaseDate) || String(item.date) > new Date().toISOString().slice(0, 10) || amount(item.amount) <= 0) throw new Error("Enter a positive installment with a date after the chit start date and no later than today.");
    if (amount(chit.chitOpeningPaidMonths) + data.chitContributions.filter(entry => entry.investmentId === chit.id && entry.id !== item.id).length + 1 > amount(chit.chitTotalMonths)) throw new Error("All installments for this chit fund have already been recorded.");
    if (jar && useJars) {
      const previousAtDate = old && old.jarId === jar.id && String(old.date) <= String(item.date) ? amount(old.amount) : 0;
      if (jarAvailableAt(data, String(jar.id), String(item.date)) + previousAtDate + .001 < amount(item.amount)) throw new Error("Not enough available jar cash for this installment.");
    }
    if (accountCash(data, account) + (old ? amount(old.amount) : 0) + .001 < amount(item.amount)) throw new Error("Not enough cash in the bank account for this installment.");
  }
  if (entity === "recurring") {
    const meta = FREQUENCIES.find(entry => entry.id === String(item.frequency || "monthly")) || null;
    if (!meta) throw new Error("Choose a valid payment schedule.");
    if (!String(item.name || "").trim() || amount(item.amount) <= 0) throw new Error("Enter a name and amount for this payment.");
    if (meta.kind === "months" && (amount(item.dayOfMonth) < 1 || amount(item.dayOfMonth) > 31 || !Number.isInteger(Number(item.dayOfMonth)))) throw new Error("Enter a name, amount, and day of month (1–31).");
    if (meta.id === "customDays" && (!Number.isInteger(Number(item.intervalDays)) || Number(item.intervalDays) < 1 || Number(item.intervalDays) > 3650)) throw new Error("Choose an interval between 1 and 3650 days.");
    if (meta.kind === "days" && !/^\d{4}-\d{2}-\d{2}$/.test(String(item.startDate || ""))) throw new Error("Choose the date of the first payment.");
    if (useJars) {
      if (!data.jars.some(j => j.id === item.jarId) && !(old && !old.jarId && data.accounts.some(a => a.id === item.accountId))) throw new Error("Choose a jar with a mapped account for this payment.");
    } else {
      const hasAccount = data.accounts.some(a => a.id === item.accountId);
      const hasLegacyJar = Boolean(item.jarId && data.jars.some(j => j.id === item.jarId));
      if (!hasAccount && !hasLegacyJar) throw new Error("Choose an account for this payment.");
    }
  }
}

export async function GET(request: Request) {
  if (!supabaseConfigured()) return NextResponse.json({ configured: false, connected: false });
  try {
    const user = await authenticatedUser(request);
    // Optional initial preference sent by the client right after sign-up (e.g. Google OAuth).
    // Only used by loadFinanceData when seeding a brand-new empty workspace; ignored for existing users.
    const headerPref = request.headers.get("x-initial-use-jars");
    const initialUseJars = user.useJarsPreference !== undefined
      ? user.useJarsPreference
      : headerPref === "no" ? false : headerPref === "yes" ? true : undefined;
    const data = await loadFinanceData(user.id, initialUseJars === undefined ? undefined : { useJars: initialUseJars });
    return NextResponse.json({ configured: true, connected: true, user: { name: user.email?.split("@")[0] || "Your workspace", email: user.email }, data });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not load data." }, { status: 401 });
  }
}

export async function POST(request: Request) {
  if (!supabaseConfigured()) return NextResponse.json({ error: "Account service is not available." }, { status: 503 });
  try {
    const user = await authenticatedUser(request);
    const input = await request.json();
    const { entity, action, item } = input as { entity: unknown; action: unknown; item: RecordItem };
    if (!isEntity(entity) || !["create", "update", "delete"].includes(String(action)) || !item || typeof item.id !== "string") return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    const data = await loadFinanceData(user.id);
    const normalized = Object.fromEntries(sheets[entity].columns.map(key => [key, item[key] ?? ""])) as RecordItem;
    validate(data, entity, String(action), normalized);
    await saveFinanceRecord(user.id, entity, action as "create" | "update" | "delete", normalized);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Could not save changes." }, { status: 400 });
  }
}
