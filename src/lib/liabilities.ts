import type { FinanceData, RecordItem } from "./finance";

const value = (input: unknown) => Number(input) || 0;
export const isOperatingTransaction = (transaction: RecordItem) => !transaction.loanAction;
export const isCreditPurchase = (transaction: RecordItem) => transaction.type === "expense" && transaction.paymentMethod === "credit" && Boolean(transaction.cardId) && !transaction.loanAction;

export function debtOutstanding(data: FinanceData, debt: RecordItem, asOf = new Date().toISOString().slice(0, 10)): number {
  const movement = data.transactions.filter(t => t.loanId === debt.id && String(t.date) <= asOf).reduce((sum, t) => {
    if (t.loanAction === "borrow" || t.loanAction === "lend") return sum + value(t.amount);
    if (t.loanAction === "repay" || t.loanAction === "collect") return sum - value(t.amount);
    return sum;
  }, 0);
  return Math.round((value(debt.total) - value(debt.paid) + movement) * 100) / 100;
}
export function cardOutstanding(data: FinanceData, card: RecordItem, asOf = new Date().toISOString().slice(0, 10)): number {
  const movements = data.transactions.filter(t => t.cardId === card.id && String(t.date) <= asOf).reduce((sum, t) => sum + (isCreditPurchase(t) ? value(t.amount) : t.loanAction === "cardPayment" ? -value(t.amount) : 0), 0);
  return Math.round((value(card.openingBalance) + movements) * 100) / 100;
}
export const cardAvailable = (data: FinanceData, card: RecordItem) => Math.max(0, Math.round((value(card.limit) - cardOutstanding(data, card)) * 100) / 100);
