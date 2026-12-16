"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarDays,
  Check,
  CheckCheck,
  CreditCard,
  RotateCcw,
  Settings2,
  Sparkles,
  Wallet,
  X,
} from "lucide-react";
import { amount, budgetCarryIn, budgetSpent } from "@/lib/ledger";
import { cardOutstanding } from "@/lib/liabilities";
import { addDays, upcomingCardReminders } from "@/lib/notification-planner";
import { frequencyLabel, occurrencePaid, occurrencesInRange } from "@/lib/recurrence";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import type { ToastItem } from "./toast";
import type { ConfirmFn } from "./confirm-dialog";

type Props = {
  data: FinanceData;
  currency: string;
  history: ToastItem[];
  onClearHistory: () => void;
  commit: (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => Promise<void>;
  navigate: (section: string, month?: string) => void;
  openSettings: () => void;
  say: (message: string) => void;
  confirm?: ConfirmFn;
};

type Tab = "all" | "cards" | "bills" | "budgets" | "activity";
type AlertItem = {
  id: string;
  category: "cards" | "bills" | "budgets";
  tone: "danger" | "warn" | "info";
  badge: string;
  title: string;
  subtitle: string;
  amountText?: string;
  sortRank: number;
  targetView: string;
  targetMonth?: string;
  recurring?: { record: RecordItem; due: string };
  actionLabel: string;
};

const STORAGE_KEY = "dailywise-notif-state-v1";

const formatMoney = (n: number, currency: string) => {
  const locale = currency === "INR" ? "en-IN" : "en-US";
  return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: currency === "JPY" ? 0 : 2 }).format(n || 0);
};
const shortDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const relTime = (ts: number, now: number) => {
  const sec = Math.max(0, Math.round((now - ts) / 1000));
  if (sec < 45) return "Just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  return `${Math.floor(hr / 24)}d ago`;
};

function readStoredState(today: string): { read: string[]; dismissed: string[] } {
  if (typeof window === "undefined") return { read: [], dismissed: [] };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { read: [], dismissed: [] };
    const parsed = JSON.parse(raw) as { day?: string; read?: unknown; dismissed?: unknown };
    // Reset dismissed/read daily so upcoming/overdue reminders resurface freshly each morning.
    if (parsed.day !== today) return { read: [], dismissed: [] };
    return {
      read: Array.isArray(parsed.read) ? parsed.read.map(String) : [],
      dismissed: Array.isArray(parsed.dismissed) ? parsed.dismissed.map(String) : [],
    };
  } catch {
    return { read: [], dismissed: [] };
  }
}

function writeStoredState(today: string, read: string[], dismissed: string[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ day: today, read, dismissed }));
  } catch {
    /* ignore quota errors */
  }
}

export default function NotificationCenter({ data, currency, history, onClearHistory, commit, navigate, openSettings, say, confirm }: Props) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [now, setNow] = useState(() => Date.now());
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [state, setState] = useState<{ read: string[]; dismissed: string[] }>(() => readStoredState(today));
  const [payingKey, setPayingKey] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    queueMicrotask(() => setNow(Date.now()));
    const onPointer = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const allAlerts = useMemo<AlertItem[]>(() => {
    const items: AlertItem[] = [];
    const thisMonth = today.slice(0, 7);

    // 1. Credit card payment reminders (overdue up to 14d, upcoming 10d)
    const cardReminders = upcomingCardReminders(data, today, 10, 14);
    for (const r of cardReminders) {
      const tone = r.overdue ? "danger" : r.dueToday ? "danger" : r.daysAway <= 3 ? "warn" : "info";
      const badge = r.overdue ? `${Math.abs(r.daysAway)}d overdue` : r.dueToday ? "Due today" : `In ${r.daysAway}d`;
      const utilNote = r.limit > 0 ? ` · ${r.utilizationPct}% used` : "";
      const paidNote = r.paidThisCycle > 0 ? ` · ${formatMoney(r.paidThisCycle, currency)} paid` : "";
      items.push({
        id: `card:${r.card.id}:${r.due}`,
        category: "cards",
        tone,
        badge,
        title: String(r.card.name),
        subtitle: `Card bill due ${shortDate(r.due)}${utilNote}${paidNote}`,
        amountText: formatMoney(r.owed, currency),
        sortRank: r.overdue ? r.daysAway : r.dueToday ? 0 : 10 + r.daysAway,
        targetView: "credit-cards",
        actionLabel: "Pay card",
      });
    }

    // 2. High credit utilization (even if due date is further away)
    for (const card of data.creditCards) {
      const limit = amount(card.limit);
      if (limit <= 0) continue;
      const owed = Math.max(0, cardOutstanding(data, card, today));
      const pct = Math.round((owed / limit) * 100);
      if (pct < 75) continue;
      items.push({
        id: `card-util:${card.id}:${thisMonth}`,
        category: "cards",
        tone: pct >= 90 ? "danger" : "warn",
        badge: `${pct}% used`,
        title: `High utilization · ${card.name}`,
        subtitle: `${formatMoney(owed, currency)} of ${formatMoney(limit, currency)} limit. Aim under 30%.`,
        amountText: formatMoney(owed, currency),
        sortRank: pct >= 90 ? 5 : 25,
        targetView: "credit-cards",
        actionLabel: "Review",
      });
    }

    // 3. Recurring payment reminders (occurrence-aware: past 14d to next 7d)
    const from = addDays(today, -14);
    const to = addDays(today, 7);
    const todayMs = Date.parse(`${today}T00:00:00Z`);
    for (const recurring of data.recurring) {
      if (recurring.active === "no") continue;
      const useJars = isJarsEnabled(data);
      const jar = data.jars.find(j => j.id === recurring.jarId);
      const acct = data.accounts.find(a => a.id === (recurring.accountId || jar?.accountId));
      for (const due of occurrencesInRange(recurring, from, to)) {
        if (occurrencePaid(recurring, data, due)) continue;
        const daysAway = Math.round((Date.parse(`${due}T00:00:00Z`) - todayMs) / 86_400_000);
        const overdue = daysAway < 0;
        const dueToday = daysAway === 0;
        items.push({
          id: `bill:${recurring.id}:${due}`,
          category: "bills",
          tone: overdue || dueToday ? "danger" : daysAway <= 2 ? "warn" : "info",
          badge: overdue ? `${Math.abs(daysAway)}d overdue` : dueToday ? "Due today" : `In ${daysAway}d`,
          title: String(recurring.name),
          subtitle: `${shortDate(due)} · ${frequencyLabel(recurring)} · ${useJars ? (jar?.name || "Unmapped jar") : (acct?.name || "Account")}`,
          amountText: formatMoney(amount(recurring.amount), currency),
          sortRank: overdue ? daysAway : dueToday ? 1 : 12 + daysAway,
          targetView: "recurring",
          targetMonth: due.slice(0, 7),
          recurring: due <= today ? { record: recurring, due } : undefined,
          actionLabel: due <= today ? "Mark paid" : "View",
        });
      }
    }

    // 4. Budget alerts (≥ 80% or carry-over)
    for (const budget of data.budgets) {
      const limit = amount(budget.amount);
      if (limit <= 0) continue;
      const spent = budgetSpent(data, budget, thisMonth, today);
      const carry = budgetCarryIn(data, budget, thisMonth);
      const adjusted = Math.max(0, limit - carry);
      const pct = adjusted ? Math.round((spent / adjusted) * 100) : carry > 0 ? 100 : 0;
      if (pct < 80 && carry <= 0) continue;
      items.push({
        id: `budget:${budget.id}:${thisMonth}`,
        category: "budgets",
        tone: pct >= 100 ? "danger" : "warn",
        badge: pct >= 100 ? "Over limit" : `${pct}% used`,
        title: String(budget.category),
        subtitle: carry > 0
          ? `${formatMoney(carry, currency)} carried over · ${formatMoney(Math.max(0, adjusted - spent), currency)} left`
          : `${formatMoney(spent, currency)} of ${formatMoney(adjusted, currency)} spent`,
        amountText: `${pct}%`,
        sortRank: pct >= 100 ? 6 : 30,
        targetView: "budgets",
        targetMonth: thisMonth,
        actionLabel: "View",
      });
    }

    return items.sort((a, b) => a.sortRank - b.sortRank);
  }, [data, today, currency]);

  const dismissedSet = useMemo(() => new Set(state.dismissed), [state.dismissed]);
  const readSet = useMemo(() => new Set(state.read), [state.read]);
  const visibleAlerts = useMemo(() => allAlerts.filter(a => !dismissedSet.has(a.id)), [allAlerts, dismissedSet]);
  const unreadCount = visibleAlerts.filter(a => !readSet.has(a.id)).length;
  const hasUrgent = visibleAlerts.some(a => a.tone === "danger" && !readSet.has(a.id));

  const updateState = (nextRead: string[], nextDismissed: string[]) => {
    setState({ read: nextRead, dismissed: nextDismissed });
    writeStoredState(today, nextRead, nextDismissed);
  };

  const markRead = (id: string) => {
    if (readSet.has(id)) return;
    updateState([...state.read, id], state.dismissed);
  };
  const markAllRead = () => {
    const merged = Array.from(new Set([...state.read, ...visibleAlerts.map(a => a.id)]));
    updateState(merged, state.dismissed);
  };
  const dismissItem = (id: string) => {
    updateState(state.read, Array.from(new Set([...state.dismissed, id])));
  };
  const restoreDismissed = () => updateState(state.read, []);

  async function handleAction(item: AlertItem) {
    markRead(item.id);
    if (item.recurring) {
      const { record, due } = item.recurring;
      const useJars = isJarsEnabled(data);
      const linkedJar = data.jars.find(j => j.id === record.jarId);
      const jar = useJars ? linkedJar : undefined;
      const account = data.accounts.find(a => a.id === (jar?.accountId || record.accountId || linkedJar?.accountId));
      if ((useJars && !jar) || !account) {
        say(useJars ? "Map this payment to a jar with an account before recording it." : "Link this payment to an account before recording it.");
        return;
      }
      const sourceLabel = jar ? `${jar.name} · ${account.name}` : String(account.name);
      const ok = confirm
        ? await confirm({
            title: `Mark ${record.name} as paid?`,
            message: `Record ${formatMoney(amount(record.amount), currency)} for ${shortDate(due)} as an expense.`,
            detail: `From ${sourceLabel}`,
            confirmLabel: "Record payment",
            tone: "success",
            icon: "check",
          })
        : window.confirm(`Mark ${record.name} (${formatMoney(amount(record.amount), currency)}) as paid for ${shortDate(due)}?`);
      if (!ok) return;
      setPayingKey(item.id);
      try {
        await commit("transactions", "create", {
          id: crypto.randomUUID(),
          date: due,
          type: "expense",
          amount: amount(record.amount),
          category: record.category,
          account: account.name,
          accountId: account.id,
          note: record.name,
          createdAt: new Date().toISOString(),
          jarId: jar ? jar.id : "",
          allocations: "",
          recurringId: record.id,
        });
        say(`${record.name} recorded as paid for ${shortDate(due)}.`);
      } catch (error) {
        say(error instanceof Error ? error.message : "Could not record this payment.");
      } finally {
        setPayingKey("");
      }
      return;
    }
    setOpen(false);
    navigate(item.targetView, item.targetMonth);
  }

  const counts = {
    all: visibleAlerts.length,
    cards: visibleAlerts.filter(a => a.category === "cards").length,
    bills: visibleAlerts.filter(a => a.category === "bills").length,
    budgets: visibleAlerts.filter(a => a.category === "budgets").length,
    activity: history.length,
  };
  const filtered = tab === "all" ? visibleAlerts : tab === "activity" ? [] : visibleAlerts.filter(a => a.category === tab);

  return (
    <div className="nc-root" ref={rootRef}>
      <button
        type="button"
        className={`nc-bell ${open ? "open" : ""} ${hasUrgent ? "urgent" : ""}`}
        aria-label={`Notifications${unreadCount ? ` (${unreadCount} unread)` : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Notifications"
        onClick={() => setOpen(v => !v)}
      >
        <Bell size={18} strokeWidth={2} />
        {unreadCount > 0 && <span className={`nc-badge ${hasUrgent ? "urgent" : ""}`}>{unreadCount > 9 ? "9+" : unreadCount}</span>}
      </button>

      {open && (
        <>
          <div className="nc-mobile-backdrop" onClick={() => setOpen(false)} aria-hidden />
          <div className="nc-popover" role="dialog" aria-label="Notification center">
            <header className="nc-head">
              <div>
                <h3>Notifications</h3>
                <p>{unreadCount ? `${unreadCount} unread reminder${unreadCount === 1 ? "" : "s"}` : "You're all caught up"}</p>
              </div>
              <div className="nc-head-actions">
                {unreadCount > 0 && (
                  <button type="button" className="nc-icon-btn" title="Mark all read" onClick={markAllRead}>
                    <CheckCheck size={15} />
                  </button>
                )}
                <button type="button" className="nc-icon-btn" title="Close" aria-label="Close notifications" onClick={() => setOpen(false)}>
                  <X size={15} />
                </button>
              </div>
            </header>

            <div className="nc-tabs" role="tablist">
              {([
                ["all", "All"],
                ["cards", "Cards"],
                ["bills", "Bills"],
                ["budgets", "Budgets"],
                ["activity", "Activity"],
              ] as [Tab, string][]).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={tab === id}
                  className={tab === id ? "on" : ""}
                  onClick={() => setTab(id)}
                >
                  {label}
                  {counts[id] > 0 && <em>{counts[id]}</em>}
                </button>
              ))}
            </div>

            <div className="nc-body">
              {tab === "activity" ? (
                history.length ? (
                  <div className="nc-list">
                    {history.map(entry => (
                      <div key={entry.id} className={`nc-item nc-act nc-act-${entry.kind}`}>
                        <span className="nc-item-dot" />
                        <div className="nc-item-main">
                          <strong>{entry.title || (entry.kind === "success" ? "Done" : entry.kind === "error" ? "Needs attention" : entry.kind === "warning" ? "Heads up" : "Notice")}</strong>
                          <p>{entry.message}</p>
                        </div>
                        <span className="nc-item-time">{relTime(entry.createdAt, now)}</span>
                      </div>
                    ))}
                    <button type="button" className="nc-restore" onClick={onClearHistory}>Clear activity log</button>
                  </div>
                ) : (
                  <div className="nc-empty">
                    <span className="nc-empty-orb"><Sparkles size={20} /></span>
                    <strong>No recent activity</strong>
                    <p>Actions you take during this session will appear here.</p>
                  </div>
                )
              ) : filtered.length ? (
                <div className="nc-list">
                  {filtered.map(item => {
                    const isRead = readSet.has(item.id);
                    const Icon = item.category === "cards" ? CreditCard : item.category === "bills" ? CalendarDays : Wallet;
                    return (
                      <div key={item.id} className={`nc-item nc-${item.tone} ${isRead ? "read" : "unread"}`} onClick={() => markRead(item.id)}>
                        <span className={`nc-item-icon nc-icon-${item.tone}`}>
                          {item.tone === "danger" && item.category !== "cards" ? <AlertTriangle size={16} /> : <Icon size={16} />}
                        </span>
                        <div className="nc-item-main">
                          <div className="nc-item-top">
                            <strong>{item.title}</strong>
                            <span className={`nc-pill nc-pill-${item.tone}`}>{item.badge}</span>
                          </div>
                          <p>{item.subtitle}</p>
                          <div className="nc-item-foot">
                            {item.amountText && <b className="nc-item-amt">{item.amountText}</b>}
                            <button
                              type="button"
                              className="nc-cta"
                              disabled={payingKey === item.id}
                              onClick={e => { e.stopPropagation(); void handleAction(item); }}
                            >
                              {payingKey === item.id ? "Saving…" : <>{item.recurring ? <Check size={12} /> : null}{item.actionLabel} <ArrowRight size={11} /></>}
                            </button>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="nc-dismiss"
                          title="Dismiss for today"
                          aria-label={`Dismiss ${item.title}`}
                          onClick={e => { e.stopPropagation(); dismissItem(item.id); }}
                        >
                          <X size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="nc-empty">
                  <span className="nc-empty-orb"><Check size={20} /></span>
                  <strong>All clear here</strong>
                  <p>{tab === "cards" ? "No upcoming or overdue credit card bills." : tab === "bills" ? "No recurring bills need attention right now." : tab === "budgets" ? "All your budgets are comfortably on track." : "No pending bills, card dues, or budget warnings."}</p>
                  {state.dismissed.length > 0 && (
                    <button type="button" className="nc-restore" onClick={restoreDismissed}>
                      <RotateCcw size={12} /> Restore {state.dismissed.length} dismissed
                    </button>
                  )}
                </div>
              )}
            </div>

            <footer className="nc-foot">
              {state.dismissed.length > 0 && filtered.length > 0 ? (
                <button type="button" className="nc-foot-link" onClick={restoreDismissed}>
                  <RotateCcw size={12} /> Restore ({state.dismissed.length})
                </button>
              ) : (
                <span className="nc-foot-hint">Resets daily · never auto-charges</span>
              )}
              <button type="button" className="nc-foot-btn" onClick={() => { setOpen(false); openSettings(); }}>
                <Settings2 size={13} /> Notification settings
              </button>
            </footer>
          </div>
        </>
      )}
    </div>
  );
}
