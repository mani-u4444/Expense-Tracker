"use client";

import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  CreditCard,
  Gauge,
  Gem,
  HandCoins,
  Landmark,
  ReceiptText,
  Scale,
  Sparkles,
} from "lucide-react";
import { formatCompactMoney, formatDay, formatMoney, shiftYearMonth } from "@/lib/format";
import { accountCashAt, amount, budgetCarryIn, budgetSpent, investmentValueAt } from "@/lib/ledger";
import { cardOutstanding, debtOutstanding, isOperatingTransaction } from "@/lib/liabilities";
import type { FinanceData } from "@/lib/finance";

type Props = {
  data: FinanceData;
  month: string;
  currency: string;
  navigate: (view: string) => void;
};

function monthEndDate(month: string, today: string): string {
  const [y, m] = month.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  const full = `${month}-${String(last).padStart(2, "0")}`;
  return full > today && month === today.slice(0, 7) ? today : full;
}

function deltaPct(curr: number, prev: number): number | null {
  if (prev <= 0 && curr <= 0) return 0;
  if (prev <= 0) return null;
  return Math.round(((curr - prev) / prev) * 100);
}

export default function ReportsInsights({ data, month, currency, navigate }: Props) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [trendMode, setTrendMode] = useState<"networth" | "savings">("networth");

  const stats = useMemo(() => {
    const asOf = monthEndDate(month, today);
    const prevMonth = shiftYearMonth(month, -1);

    // Balance sheet as of selected month
    const cash = data.accounts.reduce((s, a) => s + accountCashAt(data, a, asOf), 0);
    const investments = data.investments.reduce((s, i) => s + investmentValueAt(data, i, asOf), 0);
    const lent = data.debts.filter(d => d.type === "owed").reduce((s, d) => s + Math.max(0, debtOutstanding(data, d, asOf)), 0);
    const debtsOwed = data.debts.filter(d => d.type === "owe").reduce((s, d) => s + Math.max(0, debtOutstanding(data, d, asOf)), 0);
    const cardDebt = data.creditCards.reduce((s, c) => s + Math.max(0, cardOutstanding(data, c, asOf)), 0);
    const cardLimit = data.creditCards.reduce((s, c) => s + Math.max(0, amount(c.limit)), 0);

    const totalAssets = Math.round((Math.max(0, cash) + investments + lent) * 100) / 100;
    const totalLiabilities = Math.round((debtsOwed + cardDebt + Math.max(0, -cash)) * 100) / 100;
    const netWorth = Math.round((cash + investments + lent - debtsOwed - cardDebt) * 100) / 100;

    // Operating flows: current vs previous month
    const flow = (m: string) => {
      const rows = data.transactions.filter(t => String(t.date).startsWith(m) && isOperatingTransaction(t));
      const inc = rows.filter(t => t.type === "income").reduce((s, t) => s + amount(t.amount), 0);
      const exp = rows.filter(t => t.type === "expense").reduce((s, t) => s + amount(t.amount), 0);
      return { inc, exp, rows };
    };
    const cur = flow(month);
    const prev = flow(prevMonth);
    const savingsRate = cur.inc > 0 ? Math.round(((cur.inc - cur.exp) / cur.inc) * 100) : 0;
    const prevSavingsRate = prev.inc > 0 ? Math.round(((prev.inc - prev.exp) / prev.inc) * 100) : 0;

    // Daily spending curve for the selected month
    const [y, mNum] = month.split("-").map(Number);
    const daysInMonth = new Date(y, mNum, 0).getDate();
    const isCurrentMonth = month === today.slice(0, 7);
    const elapsedDays = isCurrentMonth ? Math.max(1, Number(today.slice(8, 10))) : daysInMonth;
    const byDay = new Map<number, number>();
    for (const t of cur.rows) {
      if (t.type !== "expense") continue;
      const day = Number(String(t.date).slice(8, 10));
      if (day >= 1 && day <= daysInMonth) byDay.set(day, (byDay.get(day) || 0) + amount(t.amount));
    }
    const dailySeries = Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      const spent = Math.round((byDay.get(day) || 0) * 100) / 100;
      return { day: String(day), date: `${month}-${String(day).padStart(2, "0")}`, spent };
    });
    const avgDailySpend = elapsedDays > 0 ? cur.exp / elapsedDays : 0;
    const projectedSpend = isCurrentMonth ? avgDailySpend * daysInMonth : cur.exp;
    const peakDay = dailySeries.reduce((best, d) => (d.spent > best.spent ? d : best), { day: "1", date: `${month}-01`, spent: 0 });
    const noSpendDays = dailySeries.slice(0, elapsedDays).filter(d => d.spent <= 0).length;

    // 6-month Net Worth & Savings trend
    const trend = Array.from({ length: 6 }, (_, i) => {
      const m = shiftYearMonth(month, i - 5);
      const end = monthEndDate(m, today);
      const mCash = data.accounts.reduce((s, a) => s + accountCashAt(data, a, end), 0);
      const mInv = data.investments.reduce((s, inv) => s + investmentValueAt(data, inv, end), 0);
      const mLent = data.debts.filter(d => d.type === "owed").reduce((s, d) => s + Math.max(0, debtOutstanding(data, d, end)), 0);
      const mOwe = data.debts.filter(d => d.type === "owe").reduce((s, d) => s + Math.max(0, debtOutstanding(data, d, end)), 0);
      const mCard = data.creditCards.reduce((s, c) => s + Math.max(0, cardOutstanding(data, c, end)), 0);
      const f = flow(m);
      return {
        label: new Date(`${m}-01T12:00:00`).toLocaleDateString("en-US", { month: "short" }),
        netWorth: Math.round((mCash + mInv + mLent - mOwe - mCard) * 100) / 100,
        assets: Math.round((Math.max(0, mCash) + mInv + mLent) * 100) / 100,
        liabilities: Math.round((mOwe + mCard) * 100) / 100,
        savings: Math.round((f.inc - f.exp) * 100) / 100,
        savingsRate: f.inc > 0 ? Math.round(((f.inc - f.exp) / f.inc) * 100) : 0,
      };
    });
    const prevNw = trend[trend.length - 2]?.netWorth ?? netWorth;
    const nwDelta = Math.round((netWorth - prevNw) * 100) / 100;

    // Transparent Financial Health Score (0–100, 4 pillars × 25 pts)
    // 1. Savings rate (25 pts): 20%+ = 25, 0% = 5, negative = 0
    const sSavings = cur.inc <= 0 ? (cur.exp === 0 ? 15 : 8) : Math.max(0, Math.min(25, Math.round((savingsRate / 25) * 25)));
    // 2. Credit utilization (25 pts): <=10% = 25, <=30% = 22, <=50% = 15, <=75% = 8, >75% = 3 (no cards = 22)
    const utilPct = cardLimit > 0 ? (cardDebt / cardLimit) * 100 : 0;
    const sCredit = cardLimit <= 0 ? 22 : utilPct <= 10 ? 25 : utilPct <= 30 ? 22 : utilPct <= 50 ? 15 : utilPct <= 75 ? 8 : 3;
    // 3. Budget discipline (25 pts): % of budgets within adjusted limit
    const activeBudgets = data.budgets.filter(b => amount(b.amount) > 0);
    const onTrackBudgets = activeBudgets.filter(b => {
      const adj = Math.max(0, amount(b.amount) - budgetCarryIn(data, b, month));
      return budgetSpent(data, b, month, asOf) <= adj + 0.01;
    }).length;
    const sBudget = activeBudgets.length ? Math.round((onTrackBudgets / activeBudgets.length) * 25) : 16;
    // 4. Solvency / Debt-to-Asset ratio (25 pts)
    const debtRatio = totalAssets > 0 ? totalLiabilities / totalAssets : totalLiabilities > 0 ? 1 : 0;
    const sSolvency = totalLiabilities <= 0 ? 25 : debtRatio <= 0.2 ? 23 : debtRatio <= 0.4 ? 18 : debtRatio <= 0.6 ? 12 : debtRatio <= 0.9 ? 6 : 2;

    const score = sSavings + sCredit + sBudget + sSolvency;
    const grade = score >= 85 ? "Excellent" : score >= 70 ? "Healthy" : score >= 50 ? "Steady" : "Needs focus";
    const gradeTone = score >= 85 ? "good" : score >= 70 ? "smart" : score >= 50 ? "warn" : "danger";

    return {
      asOf,
      cash,
      investments,
      lent,
      debtsOwed,
      cardDebt,
      cardLimit,
      utilPct,
      totalAssets,
      totalLiabilities,
      netWorth,
      nwDelta,
      incDelta: deltaPct(cur.inc, prev.inc),
      expDelta: deltaPct(cur.exp, prev.exp),
      savingsRate,
      savingsRateDelta: savingsRate - prevSavingsRate,
      avgDailySpend,
      projectedSpend,
      isCurrentMonth,
      peakDay,
      noSpendDays,
      elapsedDays,
      dailySeries,
      trend,
      score,
      grade,
      gradeTone,
      pillars: [
        { label: "Savings rate", pts: sSavings, note: cur.inc > 0 ? `${savingsRate}% saved` : "No income logged" },
        { label: "Credit usage", pts: sCredit, note: cardLimit > 0 ? `${utilPct.toFixed(0)}% of limit` : "No cards" },
        { label: "Budgets", pts: sBudget, note: activeBudgets.length ? `${onTrackBudgets}/${activeBudgets.length} on track` : "None set" },
        { label: "Solvency", pts: sSolvency, note: totalAssets > 0 ? `${Math.round(debtRatio * 100)}% debt/assets` : totalLiabilities > 0 ? "Add assets" : "Debt-free" },
      ],
    };
  }, [data, month, today]);

  const gross = Math.max(1, stats.totalAssets + stats.totalLiabilities);
  const assetShare = Math.round((stats.totalAssets / gross) * 100);
  const ringRadius = 42;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - stats.score / 100);
  const ringColor = stats.gradeTone === "good" ? "#10b981" : stats.gradeTone === "smart" ? "#7466eb" : stats.gradeTone === "warn" ? "#f59e0b" : "#e11d48";

  const tooltipStyle = {
    border: "1px solid var(--line)",
    borderRadius: 12,
    background: "var(--surface)",
    color: "var(--text)",
    boxShadow: "0 10px 28px rgba(20,26,56,.14)",
    fontSize: 12,
  };

  return (
    <div className="ri-root">
      {/* Top row: Net Worth Balance Sheet + Financial Health Score */}
      <div className="ri-top-grid">
        <section className="panel ri-networth" aria-label="Net worth summary">
          <div className="ri-nw-head">
            <div>
              <span className="ri-kicker"><Scale size={13} /> NET WORTH · AS OF {formatDay(stats.asOf).toUpperCase()}</span>
              <strong className="ri-nw-value sensitive">{formatMoney(stats.netWorth, currency)}</strong>
              <span className={`ri-nw-delta ${stats.nwDelta >= 0 ? "pos" : "neg"}`}>
                {stats.nwDelta >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}
                <span className="sensitive">{formatMoney(Math.abs(stats.nwDelta), currency)}</span> vs prior month
              </span>
            </div>
            <div className="ri-nw-totals">
              <div><small>Assets</small><b className="positive sensitive">{formatMoney(stats.totalAssets, currency)}</b></div>
              <div><small>Liabilities</small><b className="negative sensitive">{formatMoney(stats.totalLiabilities, currency)}</b></div>
            </div>
          </div>

          <div className="ri-ratio-bar" aria-label={`Assets ${assetShare}%, Liabilities ${100 - assetShare}%`}>
            <span className="ri-bar-assets" style={{ width: `${assetShare}%` }} />
            <span className="ri-bar-liab" style={{ width: `${100 - assetShare}%` }} />
          </div>

          <div className="ri-nw-pills">
            <button type="button" onClick={() => navigate("accounts")}>
              <Landmark size={14} className="ri-ico-a" />
              <span><small>Cash</small><b className="sensitive">{formatMoney(stats.cash, currency, { digits: 0 })}</b></span>
            </button>
            <button type="button" onClick={() => navigate("investments")}>
              <Gem size={14} className="ri-ico-a" />
              <span><small>Investments</small><b className="sensitive">{formatMoney(stats.investments, currency, { digits: 0 })}</b></span>
            </button>
            <button type="button" onClick={() => navigate("money-lent")}>
              <HandCoins size={14} className="ri-ico-a" />
              <span><small>Money lent</small><b className="sensitive">{formatMoney(stats.lent, currency, { digits: 0 })}</b></span>
            </button>
            <button type="button" onClick={() => navigate("credit-cards")}>
              <CreditCard size={14} className="ri-ico-l" />
              <span><small>Card debt</small><b className="sensitive">{formatMoney(stats.cardDebt, currency, { digits: 0 })}</b></span>
            </button>
            <button type="button" onClick={() => navigate("debts")}>
              <ReceiptText size={14} className="ri-ico-l" />
              <span><small>Debts owed</small><b className="sensitive">{formatMoney(stats.debtsOwed, currency, { digits: 0 })}</b></span>
            </button>
          </div>
        </section>

        <section className="panel ri-health" aria-label="Financial health score">
          <div className="ri-health-head">
            <div>
              <span className="ri-kicker"><Gauge size={13} /> FINANCIAL HEALTH</span>
              <h3>{stats.grade}</h3>
              <p>Based on 4 real signals from your workspace</p>
            </div>
            <div className="ri-ring">
              <svg viewBox="0 0 100 100" width="96" height="96" aria-hidden>
                <circle cx="50" cy="50" r={ringRadius} fill="none" stroke="var(--line)" strokeWidth="8" />
                <circle
                  cx="50"
                  cy="50"
                  r={ringRadius}
                  fill="none"
                  stroke={ringColor}
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                  transform="rotate(-90 50 50)"
                  style={{ transition: "stroke-dashoffset .5s ease" }}
                />
              </svg>
              <div className="ri-ring-label">
                <strong style={{ color: ringColor }}>{stats.score}</strong>
                <small>/ 100</small>
              </div>
            </div>
          </div>
          <div className="ri-pillars">
            {stats.pillars.map(p => (
              <div key={p.label} className="ri-pillar">
                <div><span>{p.label}</span><b>{p.pts}/25</b></div>
                <div className="ri-pillar-bar"><i style={{ width: `${(p.pts / 25) * 100}%`, background: p.pts >= 20 ? "#10b981" : p.pts >= 13 ? "#7466eb" : "#f59e0b" }} /></div>
                <small>{p.note}</small>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Velocity & MoM strip */}
      <div className="ri-velocity">
        <div>
          <small>Income vs last month</small>
          <strong className={stats.incDelta === null ? "" : stats.incDelta >= 0 ? "positive" : "negative"}>
            {stats.incDelta === null ? "New" : `${stats.incDelta > 0 ? "+" : ""}${stats.incDelta}%`}
          </strong>
          <span>Savings rate {stats.savingsRateDelta >= 0 ? `+${stats.savingsRateDelta}` : stats.savingsRateDelta} pts</span>
        </div>
        <div>
          <small>Spending vs last month</small>
          <strong className={stats.expDelta === null ? "" : stats.expDelta <= 0 ? "positive" : "negative"}>
            {stats.expDelta === null ? "New" : `${stats.expDelta > 0 ? "+" : ""}${stats.expDelta}%`}
          </strong>
          <span>{stats.expDelta !== null && stats.expDelta <= 0 ? "Lower than last month" : "Watch discretionary spend"}</span>
        </div>
        <div>
          <small>Avg. daily spend</small>
          <strong className="sensitive">{formatMoney(stats.avgDailySpend, currency)}</strong>
          <span>{stats.noSpendDays} no-spend day{stats.noSpendDays === 1 ? "" : "s"} of {stats.elapsedDays}</span>
        </div>
        <div>
          <small>{stats.isCurrentMonth ? "Projected month spend" : "Peak spending day"}</small>
          <strong className="sensitive">
            {stats.isCurrentMonth ? formatMoney(stats.projectedSpend, currency) : formatMoney(stats.peakDay.spent, currency)}
          </strong>
          <span>
            {stats.isCurrentMonth
              ? stats.peakDay.spent > 0 ? `Peak: ${formatDay(stats.peakDay.date, false)} (${formatCompactMoney(stats.peakDay.spent, currency)})` : "At current pace"
              : stats.peakDay.spent > 0 ? formatDay(stats.peakDay.date, false) : "No expenses"}
          </span>
        </div>
      </div>

      {/* Trend + Daily spending charts */}
      <div className="ri-charts">
        <section className="panel ri-chart-panel">
          <div className="panel-title-row">
            <div>
              <h2><Sparkles size={14} style={{ verticalAlign: -2, marginRight: 5, color: "var(--purple)" }} />{trendMode === "networth" ? "Net worth trend" : "Monthly net savings"}</h2>
              <p>{trendMode === "networth" ? "Assets minus liabilities over the last 6 months" : "Income minus operating expenses each month"}</p>
            </div>
            <div className="ri-seg">
              <button type="button" className={trendMode === "networth" ? "on" : ""} onClick={() => setTrendMode("networth")}>Net worth</button>
              <button type="button" className={trendMode === "savings" ? "on" : ""} onClick={() => setTrendMode("savings")}>Savings</button>
            </div>
          </div>
          <div className="ri-chart-box">
            <ResponsiveContainer width="100%" height="100%">
              {trendMode === "networth" ? (
                <AreaChart data={stats.trend} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                  <defs>
                    <linearGradient id="riNwFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#10b981" stopOpacity={0.24} />
                      <stop offset="100%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} tickFormatter={v => formatCompactMoney(Number(v), currency)} />
                  <Tooltip formatter={(v, name) => [formatMoney(Number(v), currency), String(name)]} contentStyle={tooltipStyle} />
                  <Area type="monotone" dataKey="netWorth" name="Net worth" stroke="#10b981" strokeWidth={2.6} fill="url(#riNwFill)" />
                  <Area type="monotone" dataKey="liabilities" name="Liabilities" stroke="#e98276" strokeWidth={1.8} strokeDasharray="4 4" fill="transparent" />
                </AreaChart>
              ) : (
                <BarChart data={stats.trend} margin={{ top: 10, right: 10, left: -12, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} />
                  <YAxis tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} tickFormatter={v => formatCompactMoney(Number(v), currency)} />
                  <Tooltip formatter={v => [formatMoney(Number(v), currency), "Net savings"]} contentStyle={tooltipStyle} />
                  <Bar dataKey="savings" name="Net savings" fill="var(--purple)" radius={[6, 6, 0, 0]} />
                </BarChart>
              )}
            </ResponsiveContainer>
          </div>
        </section>

        <section className="panel ri-chart-panel">
          <div className="panel-title-row">
            <div>
              <h2><Activity size={14} style={{ verticalAlign: -2, marginRight: 5, color: "#f09572" }} />Daily spending rhythm</h2>
              <p>Spot high-spend days across the selected month</p>
            </div>
          </div>
          <div className="ri-chart-box">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.dailySeries} margin={{ top: 10, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" />
                <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 10 }} interval={4} />
                <YAxis tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 10.5 }} tickFormatter={v => formatCompactMoney(Number(v), currency)} />
                <Tooltip
                  labelFormatter={(_, payload) => payload?.[0]?.payload?.date ? formatDay(String(payload[0].payload.date)) : ""}
                  formatter={v => [formatMoney(Number(v), currency), "Spent"]}
                  contentStyle={tooltipStyle}
                />
                <Bar dataKey="spent" name="Spent" fill="#f09572" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>
    </div>
  );
}
