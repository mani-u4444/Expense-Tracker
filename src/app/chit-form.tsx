"use client";

import { CalendarDays, Coins } from "lucide-react";
import { amount } from "@/lib/ledger";
import type { RecordItem } from "@/lib/finance";

const money = (value: number, currency: string) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(value || 0);
export default function ChitForm({ form, currency, onChange }: { form: RecordItem; currency: string; onChange: (field: string, value: string) => void }) {
  const months = amount(form.chitTotalMonths);
  const paid = amount(form.chitOpeningPaidMonths);
  return <div className="chit-setup"><div className="chit-setup-heading"><Coins size={18} /><div><strong>Chit fund schedule</strong><small>Manual tracking · no live quote API for chit funds</small></div></div><div className="form-row"><label className="form-field"><span>Monthly installment *</span><input type="number" min="0.01" step="0.01" placeholder="e.g. 2000" value={form.chitMonthlyInstallment || ""} onChange={e => onChange("chitMonthlyInstallment", e.target.value)} /></label><label className="form-field"><span>Total months / tenure *</span><input type="number" min="1" max="600" step="1" value={form.chitTotalMonths || ""} onChange={e => onChange("chitTotalMonths", e.target.value)} /></label></div><div className="form-row"><label className="form-field"><span>Paid months before tracking</span><input type="number" min="0" step="1" value={form.chitOpeningPaidMonths ?? 0} onChange={e => onChange("chitOpeningPaidMonths", e.target.value)} /></label><label className="form-field"><span>Due day each month</span><input type="number" min="1" max="31" step="1" value={form.chitDueDay || 5} onChange={e => onChange("chitDueDay", e.target.value)} /></label></div><label className="form-field"><span>Expected face value / payout *</span><input type="number" min="0.01" step="0.01" placeholder="e.g. 24000" value={form.chitFaceValue || ""} onChange={e => onChange("chitFaceValue", e.target.value)} /></label><div className="chit-schedule-preview"><span><CalendarDays size={14} /> {Math.max(0, months - paid)} months left before newly logged installments</span><strong>Scheduled total {money(months * amount(form.chitMonthlyInstallment), currency)}</strong></div><p>Face value is a target, not a guaranteed return. Enter the present estimated value separately and log each new installment after saving the fund.</p></div>;
}
