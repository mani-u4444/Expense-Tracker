"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  CornerDownLeft,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Gem,
  Goal,
  HandCoins,
  Moon,
  PanelLeft,
  PanelRight,
  Plus,
  ReceiptText,
  Repeat2,
  Search,
  Settings2,
  Sun,
  TrendingUp,
  UserRound,
  Wallet,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatDay, formatMoney } from "@/lib/format";
import { accountCash, amount, goalSaved, investmentValueAt, jarCash } from "@/lib/ledger";
import { cardOutstanding, debtOutstanding } from "@/lib/liabilities";
import { frequencyLabel } from "@/lib/recurrence";
import { isJarsEnabled, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";

type NavEntry = { id: string; label: string; icon: LucideIcon };

type Props = {
  open: boolean;
  onClose: () => void;
  data: FinanceData;
  currency: string;
  dark: boolean;
  privacy: boolean;
  menuSide: "left" | "right";
  navItems: NavEntry[];
  onNavigate: (view: string, month?: string) => void;
  onOpenSettings: (section: string) => void;
  onOpenEntity: (entity: Entity, item?: RecordItem) => void;
  onOpenAccount: (accountId: string) => void;
  onToggleDark: () => void;
  onTogglePrivacy: () => void;
  onToggleMenuSide: () => void;
  onExport: (format: "csv" | "xlsx") => void;
};

type CmdItem = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  meta?: string;
  metaTone?: "pos" | "neg" | "muted";
  keywords: string;
  icon: LucideIcon;
  color?: string;
  run: () => void;
};

export default function CommandPalette({
  open,
  onClose,
  data,
  currency,
  dark,
  privacy,
  menuSide,
  navItems,
  onNavigate,
  onOpenSettings,
  onOpenEntity,
  onOpenAccount,
  onToggleDark,
  onTogglePrivacy,
  onToggleMenuSide,
  onExport,
}: Props) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [today] = useState(() => new Date().toISOString().slice(0, 10));

  useEffect(() => {
    if (!open) return;
    queueMicrotask(() => {
      setQuery("");
      setActiveIndex(0);
      inputRef.current?.focus();
    });
  }, [open]);

  const items = useMemo<CmdItem[]>(() => {
    const out: CmdItem[] = [];
    const useJars = isJarsEnabled(data);
    const go = (fn: () => void) => () => { onClose(); fn(); };

    // Quick actions
    out.push(
      { id: "act:tx", group: "Quick actions", label: "Add transaction", hint: "Record an income or expense", meta: "N", keywords: "new add expense income transaction spend log", icon: Plus, color: "#7466eb", run: go(() => onOpenEntity("transactions")) },
      { id: "act:rec", group: "Quick actions", label: "Add recurring payment", hint: "Weekly, monthly, yearly or custom days", keywords: "new bill subscription recurring schedule", icon: Repeat2, color: "#f4a166", run: go(() => onOpenEntity("recurring")) },
      { id: "act:inv", group: "Quick actions", label: "Add investment or chit fund", hint: "Track stocks, gold, mutual funds, chits", keywords: "new asset investment gold stock mutual fund chit", icon: Gem, color: "#27b48f", run: go(() => onOpenEntity("investments")) },
      { id: "act:card", group: "Quick actions", label: "Add credit card", hint: "Track limit, spending and due reminders", keywords: "new credit card limit", icon: CreditCard, color: "#5fa9ef", run: go(() => onOpenEntity("creditCards")) },
      { id: "act:goal", group: "Quick actions", label: "Create savings goal", hint: useJars ? "Set a target funded from a jar" : "Set a savings target and track progress", keywords: "new goal save target", icon: Goal, color: "#27b48f", run: go(() => onOpenEntity("goals")) },
      { id: "act:budget", group: "Quick actions", label: "Create budget", hint: "Set a monthly category limit", keywords: "new budget limit category", icon: Wallet, color: "#a58cf2", run: go(() => onOpenEntity("budgets")) },
      { id: "act:privacy", group: "Quick actions", label: privacy ? "Show balances (exit discreet mode)" : "Hide balances (discreet mode)", hint: "Blur monetary amounts on screen", keywords: "privacy hide blur mask discreet sensitive balances", icon: privacy ? Eye : EyeOff, color: "#64748b", run: go(onTogglePrivacy) },
      { id: "act:theme", group: "Quick actions", label: dark ? "Switch to light appearance" : "Switch to dark appearance", hint: "Toggle theme brightness", keywords: "dark light mode theme appearance", icon: dark ? Sun : Moon, color: "#f59e0b", run: go(onToggleDark) },
      { id: "act:menuside", group: "Quick actions", label: menuSide === "right" ? "Move menu to left side" : "Move menu to right side", hint: "Flips sidebar, profile, notifications & AI bot", keywords: "sidebar menu left right side flip layout position mirror", icon: menuSide === "right" ? PanelLeft : PanelRight, color: "#7466eb", run: go(onToggleMenuSide) },
      { id: "act:xlsx", group: "Quick actions", label: "Export Excel workbook (.xlsx)", hint: "Full backup of all sheets", keywords: "export download backup excel xlsx", icon: FileSpreadsheet, color: "#10b981", run: go(() => onExport("xlsx")) },
      { id: "act:csv", group: "Quick actions", label: "Export transactions CSV", hint: "Download all transactions", keywords: "export download csv transactions", icon: Download, color: "#3b82f6", run: go(() => onExport("csv")) },
    );

    // Navigation
    for (const n of navItems) {
      out.push({
        id: `nav:${n.id}`,
        group: "Navigate",
        label: n.label,
        hint: "Open workspace section",
        keywords: `go to open page view ${n.label} ${n.id}`,
        icon: n.icon,
        run: go(() => onNavigate(n.id)),
      });
    }
    out.push(
      { id: "nav:profile", group: "Navigate", label: "My profile", hint: "Photo, name and contact details", keywords: "profile account avatar user", icon: UserRound, run: go(() => onNavigate("profile")) },
      { id: "nav:settings", group: "Navigate", label: "Settings", hint: "Appearance, notifications, data, AI", keywords: "settings preferences config", icon: Settings2, run: go(() => onNavigate("settings")) },
      { id: "nav:set-notif", group: "Navigate", label: "Notification settings", hint: "Card & bill reminders, push setup", keywords: "notifications reminders alerts push", icon: Settings2, run: go(() => onOpenSettings("notifications")) },
      { id: "nav:set-ai", group: "Navigate", label: "AI & integrations settings", hint: "Assistant providers & market API keys", keywords: "ai assistant openai gemini finnhub keys", icon: Settings2, run: go(() => onOpenSettings("intelligence")) },
    );

    // Accounts
    for (const a of data.accounts) {
      out.push({
        id: `acc:${a.id}`,
        group: "Accounts",
        label: String(a.name),
        hint: "Bank account / wallet",
        meta: formatMoney(accountCash(data, a), currency),
        keywords: `account bank wallet ${a.name}`,
        icon: Wallet,
        color: String(a.color || "#7466eb"),
        run: go(() => { onNavigate("accounts"); onOpenAccount(String(a.id)); }),
      });
    }

    // Jars (only when 6-Jars method is enabled)
    if (useJars) for (const j of data.jars) {
      out.push({
        id: `jar:${j.id}`,
        group: "Money jars",
        label: String(j.name),
        hint: `${j.percent}% allocation`,
        meta: formatMoney(jarCash(data, String(j.id)), currency),
        keywords: `jar bucket envelope ${j.name}`,
        icon: ArrowLeftRight,
        color: String(j.color || "#7466eb"),
        run: go(() => onNavigate("jars")),
      });
    }

    // Credit cards
    for (const c of data.creditCards) {
      const owed = cardOutstanding(data, c);
      out.push({
        id: `card:${c.id}`,
        group: "Credit cards",
        label: String(c.name),
        hint: `Due day ${c.dueDay || "—"} · Limit ${formatMoney(amount(c.limit), currency)}`,
        meta: formatMoney(owed, currency),
        metaTone: owed > 0 ? "neg" : "pos",
        keywords: `credit card visa mastercard ${c.name}`,
        icon: CreditCard,
        color: String(c.color || "#7466eb"),
        run: go(() => onNavigate("credit-cards")),
      });
    }

    // Investments
    for (const inv of data.investments) {
      out.push({
        id: `inv:${inv.id}`,
        group: "Investments",
        label: String(inv.name),
        hint: `${inv.assetType}${inv.symbol ? ` · ${inv.symbol}` : ""}`,
        meta: formatMoney(investmentValueAt(data, inv, today), currency),
        keywords: `investment asset ${inv.assetType} ${inv.symbol || ""} ${inv.name}`,
        icon: Gem,
        color: "#27b48f",
        run: go(() => onNavigate("investments")),
      });
    }

    // Recurring
    for (const r of data.recurring) {
      out.push({
        id: `rec:${r.id}`,
        group: "Recurring payments",
        label: String(r.name),
        hint: `${frequencyLabel(r)} · ${r.category}${r.active === "no" ? " · Paused" : ""}`,
        meta: formatMoney(amount(r.amount), currency),
        keywords: `recurring bill subscription ${r.name} ${r.category}`,
        icon: Repeat2,
        color: "#f4a166",
        run: go(() => onOpenEntity("recurring", r)),
      });
    }

    // Goals
    for (const g of data.goals) {
      out.push({
        id: `goal:${g.id}`,
        group: "Savings goals",
        label: String(g.name),
        hint: `Target ${formatMoney(amount(g.target), currency)}`,
        meta: formatMoney(goalSaved(data, g), currency),
        keywords: `goal saving target ${g.name}`,
        icon: Goal,
        color: String(g.color || "#27b48f"),
        run: go(() => onNavigate("goals")),
      });
    }

    // Debts & Money lent
    for (const d of data.debts) {
      const owed = Math.max(0, debtOutstanding(data, d));
      out.push({
        id: `debt:${d.id}`,
        group: d.type === "owe" ? "Debts I owe" : "Money lent",
        label: String(d.name),
        hint: d.type === "owe" ? "Remaining to repay" : "Remaining to collect",
        meta: formatMoney(owed, currency),
        metaTone: d.type === "owe" ? "neg" : "pos",
        keywords: `debt loan lent borrow ${d.name}`,
        icon: d.type === "owe" ? ReceiptText : HandCoins,
        run: go(() => onNavigate(d.type === "owe" ? "debts" : "money-lent")),
      });
    }

    // Transactions (all months, newest first — capped during display)
    const sortedTx = [...data.transactions].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    for (const t of sortedTx) {
      const isInc = t.type === "income";
      out.push({
        id: `tx:${t.id}`,
        group: "Transactions",
        label: String(t.note || t.category || "Transaction"),
        hint: `${formatDay(String(t.date))} · ${t.category}${t.account ? ` · ${t.account}` : ""}`,
        meta: `${isInc ? "+" : "−"}${formatMoney(amount(t.amount), currency)}`,
        metaTone: isInc ? "pos" : "neg",
        keywords: `transaction ${t.type} ${t.note || ""} ${t.category || ""} ${t.account || ""} ${t.date || ""} ${t.amount}`,
        icon: isInc ? ArrowDownLeft : ArrowUpRight,
        color: isInc ? "#27b48f" : "#e98276",
        run: go(() => onOpenEntity("transactions", t)),
      });
    }

    return out;
  }, [data, currency, dark, privacy, menuSide, navItems, onClose, onNavigate, onOpenSettings, onOpenEntity, onOpenAccount, onToggleDark, onTogglePrivacy, onToggleMenuSide, onExport, today]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show a crisp, focused default list when empty
      return [
        ...items.filter(i => i.group === "Quick actions").slice(0, 6),
        ...items.filter(i => i.group === "Navigate").slice(0, 6),
      ];
    }
    const terms = q.split(/\s+/).filter(Boolean);
    const scored = items
      .map(item => {
        const hay = `${item.label} ${item.hint || ""} ${item.keywords}`.toLowerCase();
        if (!terms.every(t => hay.includes(t))) return null;
        const labelLow = item.label.toLowerCase();
        let score = 0;
        if (labelLow === q) score += 100;
        else if (labelLow.startsWith(q)) score += 60;
        else if (labelLow.includes(q)) score += 30;
        if (item.group === "Quick actions") score += 12;
        if (item.group === "Navigate") score += 8;
        if (item.group === "Transactions") score -= 4;
        return { item, score };
      })
      .filter((x): x is { item: CmdItem; score: number } => x !== null)
      .sort((a, b) => b.score - a.score);
    return scored.slice(0, 28).map(x => x.item);
  }, [items, query]);

  const safeIndex = filtered.length ? Math.min(activeIndex, filtered.length - 1) : 0;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onClose(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); setActiveIndex(i => (filtered.length ? (i + 1) % filtered.length : 0)); }
      else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIndex(i => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0)); }
      else if (e.key === "Enter" && filtered[safeIndex]) { e.preventDefault(); filtered[safeIndex].run(); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, filtered, safeIndex, onClose]);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-cmd-idx="${safeIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [open, safeIndex]);

  if (!open) return null;

  const grouped: { group: string; entries: { item: CmdItem; index: number }[] }[] = [];
  filtered.forEach((item, index) => {
    const last = grouped[grouped.length - 1];
    if (last && last.group === item.group) last.entries.push({ item, index });
    else grouped.push({ group: item.group, entries: [{ item, index }] });
  });

  return (
    <div className="modal-backdrop cmd-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="cmd-dialog" role="dialog" aria-modal="true" aria-label="Quick search and commands">
        <div className="cmd-input-row">
          <Search size={18} className="cmd-search-icon" />
          <input
            ref={inputRef}
            type="text"
            placeholder={isJarsEnabled(data) ? "Search transactions, jars, cards, actions, or jump to a page…" : "Search transactions, accounts, cards, actions, or jump to a page…"}
            value={query}
            onChange={e => { setQuery(e.target.value); setActiveIndex(0); }}
            aria-label="Search workspace"
          />
          {query && (
            <button type="button" className="cmd-clear" aria-label="Clear search" onClick={() => { setQuery(""); inputRef.current?.focus(); }}>
              <X size={14} />
            </button>
          )}
          <kbd className="cmd-kbd">ESC</kbd>
        </div>

        <div className="cmd-body" ref={listRef}>
          {grouped.length ? grouped.map(section => (
            <div key={section.group} className="cmd-group">
              <div className="cmd-group-label">{section.group}</div>
              {section.entries.map(({ item, index }) => {
                const Icon = item.icon;
                const active = index === safeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-cmd-idx={index}
                    className={`cmd-item ${active ? "active" : ""}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={item.run}
                  >
                    <span className="cmd-item-icon" style={item.color ? { background: `${item.color}1e`, color: item.color } : undefined}>
                      <Icon size={16} />
                    </span>
                    <span className="cmd-item-main">
                      <strong>{item.label}</strong>
                      {item.hint && <small>{item.hint}</small>}
                    </span>
                    {item.meta && (
                      <span className={`cmd-item-meta ${item.metaTone ? `cmd-${item.metaTone}` : ""}`}>{item.meta}</span>
                    )}
                    {active && <CornerDownLeft size={14} className="cmd-enter" />}
                  </button>
                );
              })}
            </div>
          )) : (
            <div className="cmd-empty">
              <TrendingUp size={22} />
              <strong>No matches for &ldquo;{query}&rdquo;</strong>
              <span>Try a transaction note, category, account, card name, or action like &ldquo;export&rdquo;.</span>
            </div>
          )}
        </div>

        <div className="cmd-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
          <span><kbd>N</kbd> new transaction</span>
          <span><kbd>ESC</kbd> close</span>
        </div>
      </div>
    </div>
  );
}
