"use client";

import { createElement, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownLeft, ArrowDownRight, ArrowLeftRight, ArrowRight, ArrowUpDown, ArrowUpRight, Bell, BellRing, BookOpen, BriefcaseBusiness, CalendarCheck, CalendarClock, CalendarDays, CalendarFold, CalendarHeart, CalendarRange, CalendarSync, Car, Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Cloud, CreditCard, Database, Download, Ellipsis, Eye, EyeOff, FileSpreadsheet, Filter, Gem, Goal, HandCoins, Heart, Home, Layers, LayoutDashboard, LogOut, Menu, Moon, MoreHorizontal, Palette, PanelLeft, PanelRight, Pencil, PiggyBank, Plus, ReceiptText, RefreshCw, Repeat2, Search, Settings2, Shapes, ShoppingBag, Sparkles, Sun, TimerReset, Trash2, TrendingUp, UserRound, UtensilsCrossed, Wallet, Wand2, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { blankData, defaultHomeSettings, defaultMobileNavNoJars, demoData, entities, isJarsEnabled, makeDefaultJars, PENDING_JARS_KEY, sheets, type Entity, type FinanceData, type RecordItem } from "@/lib/finance";
import { accountCash, allocationsFor, amount, budgetCarryIn, budgetFunded, budgetRemaining, budgetSpent, flowTotal, goalSaved, investmentValueAt, jarAvailable, jarCash, pricePoints, selectedJarsForSplit, splitIncome, type FlowSource } from "@/lib/ledger";
import FinanceFeatures from "./finance-features";
import FundingDialog, { type FundingRequest } from "./funding-dialog";
import HomeEditor from "./home-editor";
import { BudgetView, GoalsView } from "./funding-views";
import { DashboardProvider, Empty, Period, TransactionRows } from "./dashboard-pieces";
import { authHeaders, getSupabase } from "@/lib/supabase-browser";
import { QuoteKeysPanel, SupabaseAccountPanel } from "./supabase-settings";
import WorkbookImport from "./workbook-import";
import IconPicker from "./icon-picker";
import { iconMap, resolveIcon } from "@/lib/icon-catalog";
import { cardAvailable, cardOutstanding, debtOutstanding, isCreditPurchase, isOperatingTransaction } from "@/lib/liabilities";
import CategoryDetails from "./category-details";
import FinancialAlerts from "./financial-alerts";
import SidebarOrder, { sidebarOrderFromSettings } from "./sidebar-order";
import { CreditCardsView, LoansView } from "./liabilities-view";
import NotificationSettings from "./notification-settings";
import MobileNavigationSettings, { mobileLabel, mobileNavFromSettings } from "./mobile-navigation";
import IncomeSplitPicker from "./income-split-picker";
import AccountDetails from "./account-details";
import ChitForm from "./chit-form";
import AssistantChat from "./assistant-chat";
import TransactionForm from "./transaction-form";
import ThemeSettings from "./theme-settings";
import NavIconSettings from "./nav-icon-settings";
import { useAppearance, useMenuSide, useThemeFromSettings, type MenuSide } from "./use-theme";
import { featuredSummary } from "@/lib/featured";
import { parseNavIcons } from "@/lib/nav-icons";
import { preferredJar, topCategory } from "@/lib/tx-defaults";
import AssistantSettings from "./assistant-settings";
import { DeleteTransferDialog, MoveBalanceChoice, jarMoveRecord } from "./jar-transfers";
import { ToastHost, useToasts } from "./toast";
import NotificationCenter from "./notification-center";
import { SettingsGroup, SettingsNavigator, type SettingsGroupInfo } from "./settings-groups";
import Landing from "./landing";
import ProfileMenu, { type ProfileInfo } from "./profile-menu";
import ProfileSettings from "./profile-settings";
import AboutSettings from "./about-settings";
import CommandPalette from "./command-palette";
import { ConfirmDialog, useConfirm } from "./confirm-dialog";
import ReportsInsights from "./reports-insights";
import { formatMoney } from "@/lib/format";
import { FREQUENCIES, frequencyLabel, frequencyMeta, occurrencesInRange } from "@/lib/recurrence";

const icons: Record<string, LucideIcon> = iconMap;
const frequencyIcons: Record<string, LucideIcon> = { weekly: CalendarDays, fortnightly: CalendarRange, monthly: CalendarCheck, quarterly: CalendarClock, fourMonthly: CalendarSync, customDays: TimerReset, halfYearly: CalendarFold, yearly: CalendarHeart };
const settingsGroups: SettingsGroupInfo[] = [
  { id: "appearance", name: "Appearance & display", blurb: "Themes, colors, currency and layout.", icon: Palette, tint: "#7466eb" },
  { id: "account", name: "Account & profile", blurb: "Personal details, password and security.", icon: UserRound, tint: "#27b48f" },
  { id: "notifications", name: "Notifications", blurb: "Card bills, recurring reminders & daily updates.", icon: BellRing, tint: "#ef8f43" },
  { id: "intelligence", name: "AI & integrations", blurb: "Assistant providers and live market data.", icon: Wand2, tint: "#a58cf2" },
  { id: "data", name: "Data & storage", blurb: "Import, export and protect your records.", icon: Database, tint: "#e0699c" },
  { id: "categories", name: "Categories", blurb: "Organise income and spending groups.", icon: Shapes, tint: "#5fa9ef" },
  { id: "about", name: "About & support", blurb: "Version, stack and help resources.", icon: CircleHelp, tint: "#8f98ad" },
];
const nav: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard }, { id: "transactions", label: "Transactions", icon: ArrowLeftRight }, { id: "jars", label: "Money jars", icon: Wallet }, { id: "investments", label: "Investments", icon: Gem }, { id: "recurring", label: "Recurring payments", icon: Repeat2 }, { id: "reports", label: "Reports & insights", icon: TrendingUp },
  { id: "budgets", label: "Budgets", icon: Wallet }, { id: "accounts", label: "Accounts", icon: CreditCard }, { id: "goals", label: "Savings goals", icon: Goal }, { id: "debts", label: "Debts I owe", icon: ReceiptText }, { id: "money-lent", label: "Money lent", icon: HandCoins }, { id: "credit-cards", label: "Credit cards", icon: CreditCard },
];
const nowMonth = () => new Date().toISOString().slice(0, 7);
const money = (n: number, currency: string) => formatMoney(n, currency);
const num = (v: unknown) => Number(v) || 0;
const pct = (a: number, b: number) => b ? Math.min(100, Math.round(a / b * 100)) : 0;
const monthLabel = (m: string) => new Date(`${m}-01T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const dayLabel = (d: string) => { const date = new Date(`${d}T12:00:00`); return isNaN(date.getTime()) ? d : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }); };
const shiftMonth = (month: string, delta: number) => { const [y, m] = month.split("-").map(Number); const d = new Date(y, m - 1 + delta, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const defaultRecord = (entity: Entity, data: FinanceData): RecordItem => {
  const base = { id: crypto.randomUUID(), createdAt: new Date().toISOString() };
  const useJars = isJarsEnabled(data);
  const firstJar = useJars ? data.jars[0] : undefined;
  const firstAccount = data.accounts[0];
  const mappedAccount = (firstJar && data.accounts.find(a => a.id === firstJar.accountId)) || firstAccount;
  if (entity === "transactions") { const usual = useJars ? (preferredJar(data) || firstJar) : undefined; const usualAccount = (usual && data.accounts.find(a => a.id === usual.accountId)) || mappedAccount; return { ...base, date: new Date().toISOString().slice(0, 10), type: "expense", amount: "", category: topCategory(data, "expense")?.name || "Other", account: usualAccount?.name || "", accountId: usualAccount?.id || "", jarId: usual?.id || "", allocations: "", recurringId: "", loanId: "", loanAction: "", paymentMethod: "bank", cardId: "", splitJarIds: "", note: "" }; }
  if (entity === "accounts") return { ...base, name: "", icon: "wallet", color: "#7466eb", openingBalance: 0 };
  if (entity === "categories") return { ...base, name: "", type: "expense", icon: "more", color: "#a58cf2" };
  if (entity === "budgets") return { ...base, category: data.categories.find(x => x.type === "expense")?.name || "Other", amount: "", period: "monthly", jarId: firstJar?.id || "" };
  if (entity === "goals") return { ...base, name: "", target: "", saved: 0, color: "#7466eb", deadline: "", jarId: firstJar?.id || "" };
  if (entity === "jars") return { ...base, name: "", percent: 0, accountId: firstAccount?.id || "", color: "#7466eb", icon: "wallet", openingBalance: 0 };
  if (entity === "investments") { const jar = useJars ? (data.jars.find(j => String(j.name).toLowerCase().includes("financial freedom")) || firstJar) : undefined; return { ...base, name: "", assetType: "Gold", jarId: jar?.id || "", accountId: jar?.accountId || firstAccount?.id || "", quantity: 1, invested: "", currentPrice: "", purchaseDate: new Date().toISOString().slice(0, 10), priceDate: new Date().toISOString().slice(0, 10), priceHistory: "[]", note: "", quoteProvider: "goldapi", symbol: "XAU", unit: "g", quoteCurrency: "USD", valueMode: "dynamic" }; }
  if (entity === "recurring") return { ...base, name: "", amount: "", category: data.categories.find(x => x.type === "expense")?.name || "Other", jarId: firstJar?.id || "", accountId: firstJar?.accountId || firstAccount?.id || "", dayOfMonth: new Date().getDate(), startDate: `${new Date().toISOString().slice(0, 7)}-01`, endDate: "", active: "yes", note: "", frequency: "monthly", intervalDays: 30 };
  if (entity === "creditCards") return { ...base, name: "", limit: "", openingBalance: 0, dueDay: 5, color: "#7466eb" };
  return { ...base, name: "", type: "owe", total: 0, paid: 0, dueDate: "" };
};

function readLocalDemoData(): FinanceData {
  try {
    const saved = localStorage.getItem("penny-demo-data");
    if (!saved) return demoData;
    const parsed = JSON.parse(saved) as Partial<FinanceData>;
    return {
      ...demoData,
      ...parsed,
      jars: parsed.jars || makeDefaultJars(String(parsed.accounts?.[0]?.id || "a1")),
      investments: parsed.investments || [],
      recurring: parsed.recurring || [],
      creditCards: parsed.creditCards || [],
      budgetTransfers: parsed.budgetTransfers || [],
      goalTransfers: parsed.goalTransfers || [],
      chitContributions: parsed.chitContributions || [],
      investmentSales: parsed.investmentSales || [],
      jarTransfers: parsed.jarTransfers || [],
      chitPlans: parsed.chitPlans || [],
      chitAuctions: parsed.chitAuctions || [],
      homeSettings: parsed.homeSettings || [defaultHomeSettings()],
    };
  } catch {
    return demoData;
  }
}

export default function HomePage() {
  const [data, setData] = useState<FinanceData>(blankData);
  const [connected, setConnected] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [user, setUser] = useState<{ name?: string; email?: string } | null>(null);
  const [view, setView] = useState("overview");
  const [month, setMonth] = useState(nowMonth());
  const [currency, setCurrency] = useState("USD");
  const { appearance, dark, setAppearance } = useAppearance();
  const [modal, setModal] = useState<{ entity: Entity; item: RecordItem; edit: boolean } | null>(null);
  const [form, setForm] = useState<RecordItem | null>(null);
  const [returnToTransaction, setReturnToTransaction] = useState<{ modal: { entity: Entity; item: RecordItem; edit: boolean }; form: RecordItem } | null>(null);
  const [categoryDetails, setCategoryDetails] = useState<{ category: RecordItem; from?: string; to?: string; reportMonth?: string } | null>(null);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [deletingTransfer, setDeletingTransfer] = useState<RecordItem | null>(null);
  const [saving, setSaving] = useState(false);
  const { toasts, history: toastHistory, say, dismiss: dismissToast, dismissAll: dismissAllToasts, clearHistory: clearToastHistory } = useToasts();
  const { pending: confirmOptions, confirm, settle: settleConfirm } = useConfirm();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [jarFilter, setJarFilter] = useState("all");
  const [txSort, setTxSort] = useState<"newest" | "oldest" | "highest" | "lowest">("newest");
  const [allMonths, setAllMonths] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [funding, setFunding] = useState<FundingRequest | null>(null);
  const [editingHome, setEditingHome] = useState(false);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [entry, setEntry] = useState<"loading" | "landing" | "app">("loading");
  const [bootStatus, setBootStatus] = useState("Checking your session…");
  const [bootError, setBootError] = useState("");
  const [profile, setProfile] = useState<ProfileInfo>({ name: "", email: "", phone: "", avatar: "" });
  const [settingsSection, setSettingsSection] = useState("appearance");
  const syncVersionRef = useRef(0);
  const mutationCountRef = useRef(0);
  const cloudLoadedUserRef = useRef<string | null>(null);
  const retryPullRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    queueMicrotask(() => {
      try {
        // Load only UI preferences here — never demo financial data until we know the user chose Demo Mode.
        const c = localStorage.getItem("penny-currency"); if (c) setCurrency(c);
        if (localStorage.getItem("dailywise-privacy") === "1") setPrivacy(true);
        const link = new URLSearchParams(window.location.search);
        const target = link.get("view");
        const targetMonth = link.get("month");
        if (target && (nav.some(item => item.id === target) || target === "settings" || target === "profile")) setView(target);
        if (targetMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(targetMonth)) setMonth(targetMonth);
      } catch { /* ignore malformed local preferences */ }
    });
    const supabase = getSupabase();
    if (!supabase) {
      queueMicrotask(() => {
        setConfigured(false);
        const wantsDemo = (() => { try { return localStorage.getItem("dailywise-entry") === "demo"; } catch { return false; } })();
        if (wantsDemo) setData(readLocalDemoData());
        setEntry(wantsDemo ? "app" : "landing");
      });
      return;
    }
    queueMicrotask(() => setConfigured(true));
    let active = true;
    let inFlightUserId: string | null = null;
    let recoveryRedirect = new URLSearchParams(window.location.search).get("recovery") === "1" || window.location.hash.includes("type=recovery");
    const applyUserMeta = (u: { email?: string; user_metadata?: Record<string, unknown> } | null | undefined) => {
      if (!u || !active) return;
      const meta = (u.user_metadata || {}) as Record<string, unknown>;
      setProfile({ name: String(meta.full_name || ""), email: u.email || "", phone: String(meta.phone || ""), avatar: String(meta.avatar_url || "") });
    };
    const loadProfile = async () => {
      const { data: userRes } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }));
      if (active && userRes.user) applyUserMeta(userRes.user);
    };
    const pull = async (token: string, quiet: boolean, userId: string, force = false) => {
      if (!active || mutationCountRef.current > 0) return;
      if (!force && inFlightUserId === userId) return;
      if (force || (inFlightUserId && inFlightUserId !== userId)) syncVersionRef.current++;
      const version = syncVersionRef.current;
      inFlightUserId = userId;
      try {
        const pendingJars = (() => { try { return localStorage.getItem(PENDING_JARS_KEY); } catch { return null; } })();
        const reqHeaders: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (pendingJars === "yes" || pendingJars === "no") reqHeaders["x-initial-use-jars"] = pendingJars;
        const response = await fetch("/api/data", {
          headers: reqHeaders,
          cache: "no-store",
          signal: AbortSignal.timeout(20_000),
        });
        const result = await response.json().catch(() => ({}));
        if (!active || version !== syncVersionRef.current) return;
        if (response.status === 401 && !quiet) {
          if (!force) {
            const refreshed = await supabase.auth.refreshSession().catch(() => ({ data: { session: null } }));
            const fresh = refreshed.data.session;
            if (active && fresh && fresh.access_token !== token) {
              void pull(fresh.access_token, false, fresh.user.id, true);
              return;
            }
          }
          cloudLoadedUserRef.current = null;
          setConnected(false); setUser(null); setBootError("");
          setData(blankData());
          await supabase.auth.signOut().catch(() => undefined);
          if (active) {
            setEntry("landing");
            say(result.error || "Your session has expired. Please sign in again.");
          }
          return;
        }
        if (!response.ok) throw new Error(result.error || "Could not load your workspace.");
        if (!result.connected || !result.data) throw new Error(result.error || "Your workspace is temporarily unavailable. Please try again shortly.");
        if (mutationCountRef.current === 0) {
          try { localStorage.removeItem(PENDING_JARS_KEY); } catch { /* ignore */ }
          cloudLoadedUserRef.current = userId;
          setData(result.data);
          setUser(result.user);
          setConnected(true);
          setBootError("");
          setEntry("app");
        }
      } catch (error) {
        if (!active || version !== syncVersionRef.current || quiet) return;
        const message = error instanceof Error && error.name === "TimeoutError"
          ? "Loading your workspace took too long. Check your connection and try again."
          : error instanceof Error ? error.message : "Could not load your workspace.";
        if (cloudLoadedUserRef.current !== userId) {
          setBootError(message);
          setEntry("loading");
        } else {
          say(message);
        }
      } finally {
        if (version === syncVersionRef.current) inFlightUserId = null;
      }
    };
    retryPullRef.current = () => {
      if (!active) return;
      setBootError("");
      setBootStatus("Loading your workspace…");
      setEntry("loading");
      void supabase.auth.getSession().then(({ data: { session } }) => {
        if (!active) return;
        if (session) {
          void pull(session.access_token, false, session.user.id, true);
        } else {
          setEntry("landing");
        }
      });
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setTimeout(() => {
        if (!active) return;
        if (event === "PASSWORD_RECOVERY" || (recoveryRedirect && session)) {
          recoveryRedirect = false;
          setPasswordRecovery(true); setView("settings"); setSettingsSection("account");
          window.history.replaceState(null, "", window.location.pathname);
        }
        if (session) {
          try { localStorage.removeItem("dailywise-entry"); } catch { /* ignore */ }
          applyUserMeta(session.user);
          const alreadyLoaded = cloudLoadedUserRef.current === session.user.id;
          if (!alreadyLoaded) {
            // Keep the boot splash up with empty state until real database records finish loading.
            setBootError("");
            setBootStatus("Loading your workspace…");
            setConnected(false);
            setData(blankData());
            setEntry("loading");
            void loadProfile();
            void pull(session.access_token, false, session.user.id, event === "TOKEN_REFRESHED");
          } else {
            // Silent background refresh on token renewal / user update without flashing the splash.
            void loadProfile();
            void pull(session.access_token, true, session.user.id);
          }
        } else {
          cloudLoadedUserRef.current = null;
          syncVersionRef.current++;
          inFlightUserId = null;
          setConnected(false); setUser(null); setBootError("");
          setProfile({ name: "", email: "", phone: "", avatar: "" });
          const wantsDemo = (() => { try { return localStorage.getItem("dailywise-entry") === "demo"; } catch { return false; } })();
          if (wantsDemo) {
            setData(readLocalDemoData());
            setEntry("app");
          } else {
            setData(blankData());
            setEntry("landing");
          }
        }
      }, 0);
    });
    const poll = async () => {
      if (!active || !cloudLoadedUserRef.current || document.visibilityState !== "visible" || !navigator.onLine) return;
      const { data: { session } } = await supabase.auth.getSession();
      if (session) await pull(session.access_token, true, session.user.id);
    };
    const interval = window.setInterval(() => { void poll(); }, 10_000);
    const onVisible = () => { if (document.visibilityState === "visible") void poll(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { active = false; retryPullRef.current = null; subscription.unsubscribe(); window.clearInterval(interval); document.removeEventListener("visibilitychange", onVisible); };
  }, [say]);

  const tx = useMemo(() => [...data.transactions].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt))), [data.transactions]);
  const monthTx = tx.filter(t => String(t.date).startsWith(month));
  const operatingMonthTx = monthTx.filter(isOperatingTransaction);
  const income = operatingMonthTx.filter(t => t.type === "income").reduce((s, t) => s + num(t.amount), 0);
  const expenses = operatingMonthTx.filter(t => t.type === "expense").reduce((s, t) => s + num(t.amount), 0);
  const balance = data.accounts.reduce((s, a) => s + accountCash(data, a), 0);
  const home = data.homeSettings[0] || defaultHomeSettings();
  const useJars = isJarsEnabled(data);
  useThemeFromSettings(String(home.theme || ""), String(home.accent || ""));
  const { menuSide, setMenuSideLocal } = useMenuSide(home.menuSide);
  const customIcons = parseNavIcons(home.navIcons);
  const visibleNav = useMemo(() => (useJars ? nav : nav.filter(item => item.id !== "jars")), [useJars]);
  const navItems = visibleNav.map(item => customIcons[item.id] ? { ...item, icon: resolveIcon(customIcons[item.id]) } : item);
  const effIncomeSrc = (!useJars && home.incomeSourceType === "jar" ? "all" : String(home.incomeSourceType || "all")) as FlowSource;
  const effExpenseSrc = (!useJars && home.expenseSourceType === "jar" ? "all" : String(home.expenseSourceType || "all")) as FlowSource;
  const homeIncome = flowTotal(data, month, "income", effIncomeSrc, String(home.incomeSourceId || ""));
  const homeExpenses = flowTotal(data, month, "expense", effExpenseSrc, String(home.expenseSourceId || ""));
  const flowSourceLabel = (source: unknown, id: unknown) => source === "jar" && useJars ? String(data.jars.find(jar => jar.id === id)?.name || "Selected jar") : source === "account" ? String(data.accounts.find(account => account.id === id)?.name || "Selected account") : source === "category" ? String(data.categories.find(category => category.id === id)?.name || "Selected category") : "All transactions";
  const sidebarIds = sidebarOrderFromSettings(home.navOrder, visibleNav.map(item => item.id));
  const orderedNav = [...navItems].sort((a, b) => sidebarIds.indexOf(a.id) - sidebarIds.indexOf(b.id));
  const mobileIds = mobileNavFromSettings(home.mobileNav, visibleNav.map(item => item.id));
  const mobileTabs = mobileIds.map(id => ({ id, icon: id === "add" ? Plus : navItems.find(item => item.id === id)?.icon || Plus, label: mobileLabel(id) }));
  const chosenAccount = data.accounts.find(a => a.id === home.sourceId);
  const chosenJar = data.jars.find(j => j.id === home.sourceId);
  const chosenBudget = data.budgets.find(b => b.id === home.sourceId);
  const featured = featuredSummary(data, home, month, currency);
  const featuredValue = featured.value;
  const featuredLabel = featured.label;
  const featuredHint = featured.hint;
  const selectedAccount = data.accounts.find(account => account.id === selectedAccountId);
  const categories = data.categories.filter(c => c.type === "expense");
  const [previewAnchor] = useState(() => new Date().toISOString().slice(0, 10));
  const [previewRangeEnd] = useState(() => new Date(Date.now() + 420 * 86_400_000).toISOString().slice(0, 10));
  const recurringPreview: string[] = modal?.entity === "recurring" && form ? occurrencesInRange(form, previewAnchor, previewRangeEnd).slice(0, 4) : [];
  const spending = categories.map(c => ({ name: String(c.name), value: operatingMonthTx.filter(t => t.type === "expense" && t.category === c.name).reduce((s, t) => s + num(t.amount), 0), color: String(c.color || "#9d9fb2") })).filter(c => c.value > 0).sort((a, b) => b.value - a.value);
  const chartData = Array.from({ length: 6 }, (_, i) => { const m = shiftMonth(month, i - 5); const rows = tx.filter(t => String(t.date).startsWith(m) && isOperatingTransaction(t)); return { name: new Date(`${m}-01T12:00:00`).toLocaleString("en-US", { month: "short" }), income: rows.filter(t => t.type === "income").reduce((s, t) => s + num(t.amount), 0), expenses: rows.filter(t => t.type === "expense").reduce((s, t) => s + num(t.amount), 0) }; });
  const spentFor = (category: string) => monthTx.filter(t => t.type === "expense" && t.category === category).reduce((s, t) => s + num(t.amount), 0);
  const prevMonthKey = shiftMonth(month, -1);
  const prevHomeIncome = flowTotal(data, prevMonthKey, "income", effIncomeSrc, String(home.incomeSourceId || ""));
  const prevHomeExpenses = flowTotal(data, prevMonthKey, "expense", effExpenseSrc, String(home.expenseSourceId || ""));
  const momLabel = (curr: number, prev: number) => prev > 0 ? `${curr >= prev ? "+" : ""}${Math.round(((curr - prev) / prev) * 100)}% vs last mo` : "This month";
  const hasTxFilters = Boolean(search.trim() || typeFilter !== "all" || categoryFilter !== "all" || jarFilter !== "all" || allMonths || txSort !== "newest");
  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = tx.filter(t => {
      if (!allMonths && !String(t.date).startsWith(month)) return false;
      if (typeFilter !== "all" && t.type !== typeFilter) return false;
      if (categoryFilter !== "all" && String(t.category) !== categoryFilter) return false;
      if (jarFilter !== "all" && String(t.jarId) !== jarFilter && !allocationsFor(t).some(a => a.jarId === jarFilter)) return false;
      if (q && !`${t.note} ${t.category} ${t.account} ${t.date} ${t.amount}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (txSort === "oldest") return [...list].reverse();
    if (txSort === "highest") return [...list].sort((a, b) => num(b.amount) - num(a.amount));
    if (txSort === "lowest") return [...list].sort((a, b) => num(a.amount) - num(b.amount));
    return list;
  }, [tx, allMonths, month, typeFilter, categoryFilter, jarFilter, search, txSort]);
  const filteredIn = filteredTx.filter(t => t.type === "income").reduce((s, t) => s + num(t.amount), 0);
  const filteredOut = filteredTx.filter(t => t.type === "expense").reduce((s, t) => s + num(t.amount), 0);
  const togglePrivacy = useCallback(() => {
    setPrivacy(prev => {
      const next = !prev;
      try { localStorage.setItem("dailywise-privacy", next ? "1" : "0"); } catch { /* ignore */ }
      return next;
    });
  }, []);

  const open = useCallback((entity: Entity, item?: RecordItem) => { const entry = item || defaultRecord(entity, data); setReturnToTransaction(null); setForm({ ...entry }); setModal({ entity, item: entry, edit: !!item }); }, [data]);
  const duplicateTransaction = (source: RecordItem) => {
    const copy: RecordItem = { ...source, id: crypto.randomUUID(), date: new Date().toISOString().slice(0, 10), createdAt: new Date().toISOString(), recurringId: "" };
    setReturnToTransaction(null);
    setForm(copy);
    setModal({ entity: "transactions", item: copy, edit: false });
    say("Transaction copied to today — review and save.", { kind: "info", title: "Duplicate draft" });
  };
  const openReportCategory = (name: string) => {
    const category = data.categories.find(item => item.type === "expense" && item.name === name);
    if (!category) return;
    const [year, selectedMonth] = month.split("-").map(Number);
    const lastDay = new Date(year, selectedMonth, 0).getDate();
    setCategoryDetails({ category, from: `${month}-01`, to: `${month}-${String(lastDay).padStart(2, "0")}`, reportMonth: month });
  };
  const addTransactionForCategory = (category: RecordItem) => {
    const entry = { ...defaultRecord("transactions", data), type: category.type, category: category.name };
    setCategoryDetails(null);
    setForm(entry);
    setModal({ entity: "transactions", item: entry, edit: false });
  };
  const addLoan = (kind: "owe" | "owed") => { const entry = { ...defaultRecord("debts", data), type: kind }; setForm(entry); setModal({ entity: "debts", item: entry, edit: false }); };
  const logLoan = (loan: RecordItem, action: "borrow" | "repay" | "lend" | "collect") => {
    const type = action === "borrow" || action === "collect" ? "income" : "expense";
    const earlier = data.transactions.find(transaction => transaction.loanId === loan.id && (transaction.loanAction === "lend" || transaction.loanAction === "borrow"));
    const prefJar = useJars ? (data.jars.find(jar => jar.id === earlier?.jarId) || data.jars[0]) : undefined;
    const prefAccount = data.accounts.find(account => account.id === (prefJar?.accountId || earlier?.accountId)) || data.accounts[0];
    const entry = { ...defaultRecord("transactions", data), type, category: data.categories.find(category => category.type === type)?.name || "", jarId: prefJar?.id || "", accountId: prefAccount?.id || "", account: prefAccount?.name || "", loanAction: action, loanId: loan.id, paymentMethod: "bank", cardId: "", note: action === "borrow" ? `Borrowed from ${loan.name}` : action === "lend" ? `Lent to ${loan.name}` : action === "repay" ? `Paid back ${loan.name}` : `Received from ${loan.name}` };
    setForm(entry); setModal({ entity: "transactions", item: entry, edit: false });
  };
  const openCardPurchase = (card: RecordItem) => { const entry = { ...defaultRecord("transactions", data), paymentMethod: "credit", cardId: card.id }; setForm(entry); setModal({ entity: "transactions", item: entry, edit: false }); };
  const openBudgetTransaction = (budget: RecordItem) => { const jar = useJars ? data.jars.find(item => item.id === budget.jarId) : undefined; const account = data.accounts.find(item => item.id === jar?.accountId) || data.accounts[0]; const entry = { ...defaultRecord("transactions", data), type: "expense", category: budget.category, jarId: jar?.id || "", accountId: account?.id || "", account: account?.name || "", paymentMethod: "bank", loanAction: "", cardId: "" }; setForm(entry); setModal({ entity: "transactions", item: entry, edit: false }); };
  const addLinkedFromTransaction = (entity: "debts" | "creditCards") => {
    if (!modal || modal.entity !== "transactions" || !form) return;
    setReturnToTransaction({ modal, form: { ...form } });
    const entry = { ...defaultRecord(entity, data), ...(entity === "debts" ? { type: form.loanAction === "lend" || form.loanAction === "collect" ? "owed" : "owe" } : {}) };
    setForm(entry); setModal({ entity, item: entry, edit: false });
  };
  const addCategoryFromTransaction = () => {
    if (!modal || modal.entity !== "transactions" || !form) return;
    setReturnToTransaction({ modal, form: { ...form } });
    const entry = { ...defaultRecord("categories", data), type: form.type, icon: form.type === "income" ? "BriefcaseBusiness" : "ShoppingBag", color: form.type === "income" ? "#37b892" : "#a58cf2" };
    setForm(entry);
    setModal({ entity: "categories", item: entry, edit: false });
  };
  const closeModal = () => {
    if (returnToTransaction && ["categories", "debts", "creditCards"].includes(String(modal?.entity))) { setModal(returnToTransaction.modal); setForm(returnToTransaction.form); setReturnToTransaction(null); }
    else { setModal(null); setForm(null); setReturnToTransaction(null); }
  };
  const openForJar = (entity: "recurring" | "budgets" | "goals", jarId: string) => { const entry = { ...defaultRecord(entity, data), jarId }; setForm(entry); setModal({ entity, item: entry, edit: false }); };
  const updateForm = (field: string, value: string | number) => setForm(f => f ? { ...f, [field]: value } : f);
  const commit = async (entity: Entity, action: "create" | "update" | "delete", item: RecordItem) => {
    const cloud = connected;
    if (cloud) { mutationCountRef.current++; syncVersionRef.current++; }
    try {
      if (cloud) {
        const headers = await authHeaders();
        const res = await fetch("/api/data", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ entity, action, item }) });
        const result = await res.json();
        if (!res.ok) throw new Error(result.error || "Could not save changes");
      }
      setData(prev => {
        const next = { ...prev, [entity]: action === "delete" ? prev[entity].filter(x => x.id !== item.id) : action === "update" ? prev[entity].map(x => x.id === item.id ? item : x) : [item, ...prev[entity]] };
        if (!cloud) localStorage.setItem("penny-demo-data", JSON.stringify(next));
        return next;
      });
    } finally {
      if (cloud) { mutationCountRef.current = Math.max(0, mutationCountRef.current - 1); syncVersionRef.current++; }
    }
  };
  const save = async (again = false) => {
    if (!modal || !form) return;
    const entity = modal.entity;
    const item = { ...form, name: form.name ? String(form.name).trim() : form.name, note: form.note ? String(form.note).trim() : form.note } as RecordItem;
    if (entity === "transactions") {
      if (num(item.amount) <= 0 || !item.date) return say("Enter a valid amount and date.");
      const action = String(item.loanAction || "");
      item.loanAction = action;
      item.paymentMethod = String(item.paymentMethod || "bank");
      if (action !== "cardPayment" && !data.categories.some(category => category.type === item.type && category.name === item.category) && (!modal.edit || item.category !== modal.item.category)) return say(`Choose or add an ${item.type === "income" ? "income" : "expense"} category.`);
      if (action === "cardPayment") {
        const card = data.creditCards.find(c => c.id === item.cardId);
        const account = data.accounts.find(a => a.id === item.accountId);
        const previous = modal.edit && modal.item.loanAction === "cardPayment" && modal.item.cardId === card?.id ? num(modal.item.amount) : 0;
        if (!card || !account || num(item.amount) > cardOutstanding(data, card) + previous + .001) return say("Choose a card, paying account and amount within the outstanding balance.");
        item.type = "expense"; item.category = "Credit card payment"; item.account = account.name; item.accountId = account.id; item.jarId = ""; item.allocations = ""; item.splitJarIds = ""; item.loanId = ""; item.paymentMethod = "bank";
      } else {
        if (action) {
          const debt = data.debts.find(d => d.id === item.loanId);
          const expected = action === "borrow" || action === "repay" ? "owe" : "owed";
          if (!debt || debt.type !== expected) return say("Choose or create the matching loan record.");
          if (item.paymentMethod === "credit") return say("Loan principal cannot be charged to a credit card.");
          const previous = modal.edit && modal.item.loanId === debt.id && modal.item.loanAction === action ? num(modal.item.amount) : 0;
          if ((action === "repay" || action === "collect") && num(item.amount) > debtOutstanding(data, debt) + previous + .001) return say("That repayment exceeds the outstanding loan balance.");
        } else item.loanId = "";
        if (item.type === "expense" && item.paymentMethod === "credit") {
          const card = data.creditCards.find(c => c.id === item.cardId);
          const previous = modal.edit && isCreditPurchase(modal.item) && modal.item.cardId === card?.id ? num(modal.item.amount) : 0;
          if (!card || num(item.amount) > (card ? cardAvailable(data, card) : 0) + previous + .001) return say("Choose a credit card with enough available limit.");
        } else { item.paymentMethod = "bank"; item.cardId = ""; }
        if (useJars && item.type === "income" && (item.allocations === "split" || allocationsFor(item).length > 0)) {
          const selected = selectedJarsForSplit(data.jars, item.splitJarIds, String(item.allocations || ""));
          if (!selected.length) return say("Choose at least one jar for this income split.");
          if (selected.some(jar => !data.accounts.some(account => account.id === jar.accountId))) return say("Map each selected jar to an account before splitting income.");
          item.splitJarIds = JSON.stringify(selected.map(jar => String(jar.id)));
          item.allocations = JSON.stringify(splitIncome(num(item.amount), selected)); item.jarId = ""; item.account = "Multiple accounts"; item.accountId = "";
        } else if (!useJars && modal.edit && item.type === "income" && allocationsFor(item).length > 0 && !item.accountId) {
          // Preserve an untouched historical split-income record while editing non-routing fields.
        } else {
          item.allocations = ""; item.splitJarIds = "";
          const jar = useJars ? data.jars.find(j => j.id === item.jarId) : undefined;
          if (!useJars) item.jarId = "";
          if (useJars && data.jars.length && !jar && (!modal.edit || modal.item.jarId)) return say("Choose a jar for this transaction.");
          if (jar) { const account = data.accounts.find(a => a.id === jar.accountId); if (!account) return say("This jar needs a mapped account."); item.account = account.name; item.accountId = account.id; }
          else {
            const account = data.accounts.find(a => item.accountId ? a.id === item.accountId : a.name === item.account);
            if (account) { item.account = account.name; item.accountId = account.id; }
            else if (item.paymentMethod !== "credit") return say("Choose an account.");
          }
        }
      }
    }
    if (["accounts", "categories", "goals", "debts", "jars", "investments", "recurring"].includes(entity) && !String(item.name || "").trim()) return say("Please enter a name.");
    if (entity === "categories") {
      if (!["income", "expense"].includes(String(item.type))) return say("Choose Income or Expense for this category.");
      if (data.categories.some(category => category.id !== item.id && String(category.name).trim().toLowerCase() === String(item.name).trim().toLowerCase())) return say("A category with this name already exists. Choose a different name.");
    }
    if (["budgets", "goals"].includes(entity) && num(item.amount ?? item.target) <= 0) return say("Please enter an amount greater than zero.");
    if (entity === "debts" && (num(item.total) < 0 || num(item.paid) < 0 || num(item.paid) > num(item.total))) return say("Opening loan balance and already-paid amount must be valid.");
    if (entity === "creditCards" && (!String(item.name || "").trim() || num(item.limit) <= 0 || num(item.openingBalance) < 0 || num(item.openingBalance) > num(item.limit) || num(item.dueDay) < 1 || num(item.dueDay) > 31)) return say("Enter a card name, limit, opening owed balance and due day.");
    if ((entity === "budgets" || entity === "goals") && useJars && !data.jars.some(j => j.id === item.jarId)) return say("Map this item to a jar first.");
    if (entity === "budgets" && modal.edit && data.budgetTransfers.some(t => t.budgetId === item.id) && (modal.item.jarId !== item.jarId || modal.item.category !== item.category)) return say("Remove this budget's funding entries before changing its jar or category.");
    if (entity === "goals" && modal.edit && data.goalTransfers.some(t => t.goalId === item.id) && modal.item.jarId !== item.jarId) return say("Remove goal funding before changing its jar.");
    let jarMove: RecordItem | null = null;
    if (entity === "jars") {
      if (num(item.percent) < 0 || num(item.percent) > 100) return say("Percentage must be between 0 and 100.");
      if (num(item.openingBalance) < 0) return say("Opening jar cash cannot be negative.");
      if (!data.accounts.some(a => a.id === item.accountId)) return say("Choose a valid account for this jar.");
      const moveChoice = String(item.moveBalance || "");
      delete item.moveBalance;
      if (modal.edit && String(item.accountId) !== String(modal.item.accountId) && jarCash(data, String(item.id)) > 0.004) {
        if (moveChoice !== "yes" && moveChoice !== "no") return say("Choose whether to move this jar's balance to the new account.");
        if (moveChoice === "yes") jarMove = jarMoveRecord(data, item, String(modal.item.accountId), String(item.accountId));
      }
    }
    if (entity === "investments") {
      const jar = item.jarId ? data.jars.find(j => j.id === item.jarId) : undefined;
      const allowJarless = !useJars || (modal.edit && !modal.item.jarId);
      const account = jar ? data.accounts.find(a => a.id === jar.accountId) : (allowJarless ? data.accounts.find(a => a.id === item.accountId) : undefined);
      if (useJars && !(modal.edit && !modal.item.jarId) && (!jar || !account)) return say("Choose an investment jar with a mapped account.");
      if (!account) return say("Choose a funding account for this investment.");
      if (!jar && !modal.edit) item.jarId = "";
      item.accountId = account.id;
      if (modal.edit && data.investmentSales.some(sale => sale.investmentId === item.id) && (num(modal.item.quantity) !== num(item.quantity) || num(modal.item.invested) !== num(item.invested) || modal.item.purchaseDate !== item.purchaseDate || modal.item.assetType !== item.assetType)) return say("An asset with sales cannot change its original quantity, cost, date or type.");
      if (!item.purchaseDate || num(item.quantity) <= 0) return say("Enter a valid start date and quantity.");
      if (String(item.purchaseDate) > new Date().toISOString().slice(0, 10)) return say("Start date cannot be in the future.");
      if (item.assetType === "Chit fund") {
        item.quantity = 1; item.valueMode = "manual"; item.quoteProvider = ""; item.symbol = "";
        if (num(item.invested) < 0 || num(item.currentPrice) < 0 || num(item.chitMonthlyInstallment) <= 0 || !Number.isInteger(Number(item.chitTotalMonths)) || num(item.chitTotalMonths) < 1 || num(item.chitFaceValue) <= 0 || !Number.isInteger(Number(item.chitOpeningPaidMonths)) || num(item.chitOpeningPaidMonths) < 0 || !Number.isInteger(Number(item.chitDueDay)) || num(item.chitDueDay) < 1 || num(item.chitDueDay) > 31) return say("Enter a monthly installment, tenure, paid months, expected face value and due day.");
        if (num(item.chitOpeningPaidMonths) + data.chitContributions.filter(entry => entry.investmentId === item.id).length > num(item.chitTotalMonths)) return say("The number of paid months exceeds the chit tenure.");
        item.currentPrice = num(item.currentPrice);
      } else {
        if (num(item.invested) <= 0) return say("Enter an invested amount greater than zero.");
        if (item.valueMode !== "manual" && !item.quoteProvider) return say("Choose a live quote source, or switch to Manual value.");
        if (item.valueMode !== "manual" && item.quoteProvider && (!item.symbol || !/^[A-Za-z0-9._:\/-]{1,32}$/.test(String(item.symbol)))) return say("Enter a valid market ticker or mutual fund scheme code.");
        if (item.quoteProvider === "mfapi") item.quoteCurrency = "INR";
        if (num(item.currentPrice) <= 0) item.currentPrice = Math.round(num(item.invested) / num(item.quantity) * 10000) / 10000;
      }
      if (item.priceDate && String(item.priceDate) < String(item.purchaseDate)) return say("Price date cannot be before the purchase date.");
      const additional = num(item.invested) - (modal.edit ? num(modal.item.invested) : 0);
      if (additional > 0 && jar && useJars && jarAvailable(data, String(jar.id)) + .001 < additional) return say("Not enough unreserved cash in this jar. Add income or opening jar cash first.");
      if (additional > 0 && accountCash(data, account) + .001 < additional) return say("Not enough available cash in the selected account.");
      const points = pricePoints(item).filter(p => p.date !== item.purchaseDate && p.date !== item.priceDate);
      points.push({ date: String(item.purchaseDate), price: Math.round(num(item.invested) / num(item.quantity) * 10000) / 10000 });
      points.push({ date: String(item.priceDate || item.purchaseDate), price: num(item.currentPrice) });
      item.priceHistory = JSON.stringify(points.filter((p, i, all) => all.findLastIndex(x => x.date === p.date) === i).sort((a, b) => a.date.localeCompare(b.date)));
    }
    if (entity === "recurring") {
      const meta = frequencyMeta(item);
      if (num(item.amount) <= 0) return say("Enter an amount greater than zero.");
      if (meta.kind === "months" && (!Number.isInteger(Number(item.dayOfMonth)) || num(item.dayOfMonth) < 1 || num(item.dayOfMonth) > 31)) return say("Enter a day between 1 and 31 for this schedule.");
      if (meta.id === "customDays" && (!Number.isInteger(Number(item.intervalDays)) || num(item.intervalDays) < 1 || num(item.intervalDays) > 3650)) return say("Enter an interval between 1 and 3650 days.");
      if (meta.kind === "days" && !/^\d{4}-\d{2}-\d{2}$/.test(String(item.startDate || ""))) return say("Choose the date of the first payment.");
      if (useJars) {
        const chosenJar = data.jars.find(j => j.id === item.jarId);
        if (!chosenJar) return say("Choose a jar for this payment.");
        item.accountId = chosenJar.accountId || item.accountId || "";
      } else {
        const fallbackAcctId = item.accountId || data.jars.find(j => j.id === item.jarId)?.accountId || "";
        const chosenAcct = data.accounts.find(a => a.id === fallbackAcctId);
        if (!chosenAcct) return say("Choose an account for this payment.");
        item.accountId = chosenAcct.id;
        item.jarId = "";
      }
      if (meta.kind === "days") item.dayOfMonth = "";
      if (meta.id !== "customDays") item.intervalDays = "";
    }
    setSaving(true);
    try {
      if (jarMove) await commit("jarTransfers", "create", jarMove);
      try { await commit(entity, modal.edit ? "update" : "create", item); }
      catch (jarError) { if (jarMove) await commit("jarTransfers", "delete", jarMove).catch(() => undefined); throw jarError; }
      if (returnToTransaction && ["categories", "debts", "creditCards"].includes(entity)) {
        setModal(returnToTransaction.modal);
        setForm({ ...returnToTransaction.form, ...(entity === "categories" ? { category: String(item.name) } : entity === "debts" ? { loanId: item.id } : { cardId: item.id, paymentMethod: "credit" }) });
        setReturnToTransaction(null);
        say(`${entity === "categories" ? "Category" : entity === "debts" ? "Loan" : "Credit card"} added and selected.`);
      } else if (again === true && entity === "transactions" && !modal.edit) {
        const base = defaultRecord("transactions", data);
        const jarId = useJars ? (item.jarId || base.jarId) : "";
        const jar = useJars ? data.jars.find(j => j.id === jarId) : undefined;
        const account = data.accounts.find(a => a.id === (jar?.accountId || item.accountId));
        const type = item.type === "income" ? "income" : "expense";
        const next = { ...base, type, category: topCategory(data, type)?.name || (type === "income" ? "Salary" : "Other"), date: item.date, jarId, accountId: account?.id || base.accountId, account: account?.name || base.account };
        setForm(next); setModal({ entity: "transactions", item: next, edit: false });
        say(`Saved ${money(num(item.amount), currency)}. Add the next one.`);
      } else { setModal(null); setForm(null); say(modal.edit ? "Changes saved successfully" : "Added successfully"); }
    }
    catch (e) { say(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setSaving(false); }
  };
  const remove = async (entity: Entity, item: RecordItem) => {
    const label = entity === "recurring" ? "payment" : entity === "jarTransfers" ? "transfer" : entity === "budgetTransfers" ? "budget funding entry" : entity === "goalTransfers" ? "goal funding entry" : entity === "creditCards" ? "credit card" : entity === "categories" ? "category" : entity.slice(0, -1);
    const itemName = String(item.name || item.note || item.category || "").trim();
    const ok = await confirm({
      title: `Delete this ${label}?`,
      message: "This permanently removes the record from your workspace and cannot be undone.",
      detail: itemName || undefined,
      confirmLabel: `Delete ${label}`,
      tone: "danger",
      icon: "trash",
    });
    if (!ok) return;
    try {
      if (entity === "jars" && (data.jarTransfers ?? []).some(t => t.fromJarId === item.id || t.toJarId === item.id)) throw new Error("This jar has transfers. Delete them before deleting the jar.");
      if (entity === "jars" && (data.transactions.some(t => t.jarId === item.id || allocationsFor(t).some(p => p.jarId === item.id)) || data.investments.some(i => i.jarId === item.id) || data.recurring.some(r => r.jarId === item.id) || data.budgets.some(b => b.jarId === item.id) || data.goals.some(g => g.jarId === item.id) || data.budgetTransfers.some(t => t.jarId === item.id) || data.goalTransfers.some(t => t.jarId === item.id) || data.investmentSales.some(sale => sale.jarId === item.id))) throw new Error("This jar has linked records. Move or delete its budgets, goals, and history first.");
      if (entity === "budgets" && data.budgetTransfers.some(t => t.budgetId === item.id)) throw new Error("Remove the budget's funding history first.");
      if (entity === "goals" && data.goalTransfers.some(t => t.goalId === item.id)) throw new Error("Remove the goal's funding history first.");
      if (entity === "debts" && data.transactions.some(t => t.loanId === item.id)) throw new Error("Delete linked loan transactions first.");
      if (entity === "creditCards" && data.transactions.some(t => t.cardId === item.id)) throw new Error("Delete linked card purchases and payments first.");
      if (entity === "investments" && (data.chitContributions.some(entry => entry.investmentId === item.id) || data.investmentSales.some(sale => sale.investmentId === item.id))) throw new Error("Remove linked installments and sales before deleting this investment.");
      if (entity === "chitContributions" && data.investmentSales.some(sale => sale.investmentId === item.investmentId)) throw new Error("Remove the chit payout before deleting installments.");
      if (entity === "accounts" && (data.jars.some(j => j.accountId === item.id) || data.recurring.some(r => r.accountId === item.id) || data.investmentSales.some(sale => sale.accountId === item.id))) throw new Error(useJars ? "Move linked jars and records before deleting this account." : "Move linked records before deleting this account.");
      await commit(entity, "delete", item);
      if (modal?.entity === entity && modal.item.id === item.id) { setModal(null); setForm(null); }
      say("Deleted successfully");
    } catch (e) { say(e instanceof Error ? e.message : "Could not delete item"); }
  };
  const exportData = async (format: "csv" | "xlsx") => {
    const sheetData = Object.fromEntries(entities.map(entity => [entity, [sheets[entity].columns, ...data[entity].map(row => sheets[entity].columns.map(col => row[col] ?? ""))]])) as Record<Entity, (string | number)[][]>;
    if (format === "xlsx") { const XLSX = await import("xlsx"); const book = XLSX.utils.book_new(); entities.forEach(entity => XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(sheetData[entity]), sheets[entity].name)); XLSX.writeFile(book, "daily-expenses.xlsx"); }
    else { const rows = sheetData.transactions.map(row => row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n"); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([rows], { type: "text/csv;charset=utf-8" })); a.download = "transactions.csv"; a.click(); URL.revokeObjectURL(a.href); }
    say(`${format.toUpperCase()} export downloaded`);
  };
  const exportFilteredCsv = () => {
    const cols = sheets.transactions.columns;
    const rows = [cols, ...filteredTx.map(row => cols.map(col => row[col] ?? ""))].map(row => row.map(cell => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([rows], { type: "text/csv;charset=utf-8" }));
    a.download = allMonths ? "transactions-filtered.csv" : `transactions-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    say(`Exported ${filteredTx.length} transaction${filteredTx.length === 1 ? "" : "s"} to CSV.`);
  };
  const signOut = async () => {
    try { localStorage.removeItem("dailywise-entry"); } catch { /* ignore */ }
    cloudLoadedUserRef.current = null;
    syncVersionRef.current++;
    await getSupabase()?.auth.signOut();
    setConnected(false);
    setUser(null);
    setPasswordRecovery(false);
    setBootError("");
    setProfile({ name: "", email: "", phone: "", avatar: "" });
    setData(blankData());
    setEntry("landing");
    say("You have been signed out.");
  };
  const resetDemo = async () => {
    const ok = await confirm({ title: "Reset demo data?", message: "All sample records stored in this browser will be restored to their original state.", confirmLabel: "Reset demo", tone: "warning", icon: "warn" });
    if (!ok) return;
    localStorage.removeItem("penny-demo-data");
    setData(demoData);
    say("Demo data reset");
  };
  const enterDemo = () => {
    try { localStorage.setItem("dailywise-entry", "demo"); } catch { /* ignore */ }
    cloudLoadedUserRef.current = null;
    setConnected(false);
    setUser(null);
    setBootError("");
    setData(readLocalDemoData());
    setEntry("app");
  };
  const exitDemo = () => {
    try { localStorage.removeItem("dailywise-entry"); } catch { /* ignore */ }
    setData(blankData());
    setEntry("landing");
  };
  const logOut = async () => {
    const ok = await confirm({ title: "Log out of dailywise?", message: "You'll return to the welcome page. Your records remain safely saved to your account.", confirmLabel: "Log out", tone: "warning", icon: "logout" });
    if (!ok) return;
    await signOut();
    setEntry("landing");
  };
  const clearTxFilters = () => { setSearch(""); setTypeFilter("all"); setCategoryFilter("all"); setJarFilter("all"); setTxSort("newest"); setAllMonths(false); };
  const selectView = (v: string) => { setView(v); setMenuOpen(false); clearTxFilters(); setShowAll(false); };
  const changeMenuSide = async (next: MenuSide) => {
    if (next === menuSide) return;
    setMenuSideLocal(next);
    const existing = data.homeSettings[0];
    try {
      await commit("homeSettings", existing ? "update" : "create", { ...defaultHomeSettings(), ...existing, menuSide: next });
      say(next === "right" ? "Menu moved to the right side. Profile, notifications & AI assistant moved to the left." : "Menu moved to the left side. Profile, notifications & AI assistant moved to the right.", { kind: "success", title: "Layout updated" });
    } catch (error) {
      say(`Layout updated on this device, but could not be saved: ${error instanceof Error ? error.message : "try again"}`);
    }
  };
  const changeUseJars = async (enable: boolean) => {
    if (enable === useJars) return;
    const existing = data.homeSettings[0];
    const base: RecordItem = { ...defaultHomeSettings(), ...existing, useJars: enable ? "yes" : "no" };
    if (!enable) {
      if (base.sourceType === "jar") { base.sourceType = "all"; base.sourceId = ""; base.sourceIds = ""; }
      if (base.incomeSourceType === "jar") { base.incomeSourceType = "all"; base.incomeSourceId = ""; }
      if (base.expenseSourceType === "jar") { base.expenseSourceType = "all"; base.expenseSourceId = ""; }
      try {
        const tabs = JSON.parse(String(base.mobileNav || "[]"));
        if (Array.isArray(tabs) && tabs.includes("jars")) {
          const replacement = ["transactions", "budgets", "accounts", "goals", "reports"].find(id => !tabs.includes(id)) || "transactions";
          base.mobileNav = JSON.stringify(tabs.map(id => id === "jars" ? replacement : id));
        }
      } catch {
        base.mobileNav = JSON.stringify(defaultMobileNavNoJars);
      }
    }
    try {
      await commit("homeSettings", existing ? "update" : "create", base);
      if (!enable && view === "jars") setView("overview");
      if (enable && data.jars.length === 0 && data.accounts.length > 0) {
        const seed = await confirm({
          title: "Create the 6 default jars?",
          message: "We can set up the classic 6 jars (Necessities 55%, Financial freedom 10%, Long-term savings 10%, Play 10%, Education 10%, Give 5%) linked to your first account.",
          detail: `Account: ${data.accounts[0].name}`,
          confirmLabel: "Create 6 jars",
          cancelLabel: "I'll add my own",
          tone: "primary",
          icon: "check",
        });
        if (seed) {
          for (const jar of [...makeDefaultJars(String(data.accounts[0].id))].reverse()) {
            await commit("jars", "create", jar);
          }
          say("6-Jars method enabled and your 6 default jars are ready.", { kind: "success", title: "6-Jars enabled" });
          return;
        }
      }
      say(enable ? "6-Jars method enabled. Money jars is now in your menu." : "6-Jars method turned off. Your existing records are kept safely — switch back anytime.", { kind: "success", title: "Budgeting method updated" });
    } catch (error) {
      say(error instanceof Error ? error.message : "Could not update budgeting method.");
    }
  };
  useEffect(() => {
    if (entry === "app" && !useJars && view === "jars") queueMicrotask(() => setView("overview"));
  }, [entry, useJars, view]);

  // Global keyboard shortcuts: Cmd/Ctrl+K (search), N (new transaction), Esc (close top modal)
  useEffect(() => {
    if (entry !== "app") return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen(v => !v);
        return;
      }
      if (e.key === "Escape") {
        if (confirmOptions || cmdOpen) return; // handled by their own capture listeners
        if (deletingTransfer) { setDeletingTransfer(null); return; }
        if (modal && !saving) {
          if (returnToTransaction && ["categories", "debts", "creditCards"].includes(String(modal.entity))) {
            setModal(returnToTransaction.modal); setForm(returnToTransaction.form); setReturnToTransaction(null);
          } else { setModal(null); setForm(null); setReturnToTransaction(null); }
          return;
        }
        if (funding) { setFunding(null); return; }
        if (editingHome) { setEditingHome(false); return; }
        if (categoryDetails) { setCategoryDetails(null); return; }
        if (selectedAccountId) { setSelectedAccountId(""); return; }
        if (menuOpen) { setMenuOpen(false); return; }
      }
      if (e.key.toLowerCase() === "n" && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        const editable = (e.target as HTMLElement | null)?.isContentEditable;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || editable) return;
        if (modal || cmdOpen || confirmOptions || funding || editingHome || deletingTransfer) return;
        e.preventDefault();
        open("transactions");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [entry, confirmOptions, cmdOpen, deletingTransfer, modal, saving, returnToTransaction, funding, editingHome, categoryDetails, selectedAccountId, menuOpen, open]);
  const displayProfile: ProfileInfo = { name: profile.name || user?.name || "", email: profile.email || user?.email || "", phone: profile.phone, avatar: profile.avatar };
  const categoryFor = (name: string) => data.categories.find(c => c.name === name);
  const lockedInvestment = Boolean(modal?.entity === "investments" && modal.edit && data.investmentSales.some(sale => sale.investmentId === modal.item.id));
  if (entry === "loading") return (
    <div className="boot-splash" role="status" aria-live="polite">
      <span className="brand-mark"><span>✦</span></span>
      <span className="boot-name">daily<span>wise</span></span>
      {bootError ? (
        <div className="boot-error" role="alert">
          <strong>Couldn&apos;t load your workspace</strong>
          <p>{bootError}</p>
          <div className="boot-error-actions">
            <button type="button" className="primary-btn" onClick={() => retryPullRef.current?.()}><RefreshCw size={14} /> Retry</button>
            {passwordRecovery && <button type="button" className="boot-ghost-btn" onClick={() => { setBootError(""); setConnected(true); setView("settings"); setSettingsSection("account"); setEntry("app"); }}>Reset password</button>}
            <button type="button" className="boot-ghost-btn" onClick={() => { void signOut(); }}><LogOut size={14} /> Sign out</button>
          </div>
        </div>
      ) : (
        <>
          <span className="boot-bar"><span /></span>
          <span className="boot-status">{bootStatus}</span>
        </>
      )}
    </div>
  );
  if (entry === "landing") return <><Landing configured={configured} onDemo={enterDemo} say={say} /><ToastHost toasts={toasts} dismiss={dismissToast} dismissAll={dismissAllToasts} dark /></>;
  return <DashboardProvider value={{ data, month, setMonth, currency, open }}><div className={`app-shell ${dark ? "dark-app" : ""} ${privacy ? "privacy-mode" : ""} ${menuSide === "right" ? "menu-right" : ""}`}>
    <a className="skip-link" href="#main-content">Skip to main content</a>
    <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
      <div className="brand"><span className="brand-mark"><span>✦</span></span><span className="brand-name">daily<span>wise</span><small>YOUR MONEY, MADE SIMPLE</small></span><button className="mobile-close" aria-label="Close navigation menu" onClick={() => setMenuOpen(false)}><X size={19} /></button></div>
      <div className="sidebar-label">WORKSPACE</div><nav className="side-nav">{orderedNav.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${view === id ? "active" : ""}`} aria-label={label} aria-current={view === id ? "page" : undefined} title={label} onClick={() => selectView(id)}><Icon size={19} strokeWidth={1.9} /><span>{label}</span>{id === "transactions" && <span className="nav-count">{data.transactions.length}</span>}</button>)}</nav>
      <div className="sidebar-label sidebar-label-bottom">PREFERENCES</div><nav className="side-nav"><button className={`nav-item ${view === "settings" ? "active" : ""}`} aria-label="Settings" aria-current={view === "settings" ? "page" : undefined} title="Settings" onClick={() => selectView("settings")}>{createElement(customIcons.settings ? resolveIcon(customIcons.settings) : Settings2, { size: 19, strokeWidth: 1.9 })}<span>Settings</span></button></nav>
      <div className="sidebar-spacer" />
      <div className="side-promo"><div className="promo-art"><span>✦</span><span>✧</span></div><strong>Take control of your money</strong><p>Every little step adds up to a brighter financial future.</p><button onClick={() => selectView("reports")}>View insights <ArrowRight size={15} /></button></div>
      <div className="sidebar-user">{displayProfile.avatar ? <span className="avatar avatar-photo" style={{ backgroundImage: `url(${displayProfile.avatar})` }} /> : <span className="avatar">{(displayProfile.name || "D")[0].toUpperCase()}</span>}<span><strong>{connected ? displayProfile.name || displayProfile.email || "My account" : "Demo workspace"}</strong><small>{connected ? (displayProfile.email || "Personal workspace") : "Sample workspace"}</small></span><button title="Settings" onClick={() => selectView("settings")}><Ellipsis size={18} /></button></div>
    </aside>
    {menuOpen && <button className="mobile-backdrop" onClick={() => setMenuOpen(false)} aria-label="Close menu" />}
    <main id="main-content" tabIndex={-1} className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="menu-toggle icon-button" aria-label="Open navigation menu" onClick={() => setMenuOpen(true)}><Menu size={22} /></button><span className="breadcrumb">Workspace</span><ChevronRight size={14} className="breadcrumb-arrow" /><strong>{view === "overview" ? "Overview" : view === "profile" ? "My profile" : nav.find(x => x.id === view)?.label || "Settings"}</strong></div><div className="topbar-right"><button type="button" className="cmd-trigger" aria-label="Quick search and commands" title="Quick search (⌘K / Ctrl+K)" onClick={() => setCmdOpen(true)}><Search size={15} /><span>Search…</span><kbd>⌘K</kbd></button>{!connected && <span className="sync-pill">Demo mode</span>}<button type="button" className={`top-icon ${privacy ? "privacy-on" : ""}`} title={privacy ? "Show balances" : "Hide balances (discreet mode)"} aria-label={privacy ? "Show balances" : "Hide balances"} aria-pressed={privacy} onClick={togglePrivacy}>{privacy ? <EyeOff size={19} /> : <Eye size={19} />}</button><button type="button" className="top-icon" title={dark ? "Switch to light mode" : "Switch to dark mode"} aria-label="Toggle light or dark appearance" onClick={() => setAppearance(dark ? "light" : "dark")}>{dark ? <Sun size={19} /> : <Moon size={19} />}</button><button type="button" className="top-icon" title="Settings" aria-label="Open settings" onClick={() => selectView("settings")}><Settings2 size={19} /></button><NotificationCenter data={data} currency={currency} history={toastHistory} onClearHistory={clearToastHistory} commit={commit} navigate={(section, targetMonth) => { if (targetMonth) setMonth(targetMonth); selectView(section); }} openSettings={() => { setSettingsSection("notifications"); selectView("settings"); }} say={say} confirm={confirm} /><ProfileMenu connected={connected} profile={displayProfile} onProfile={() => selectView("profile")} onSettings={() => selectView("settings")} onLogout={() => { if (connected) void logOut(); else exitDemo(); }} /></div></header>
      <div className={`page-content ${view === "overview" ? "home-screen" : ""}`}>
        {view === "overview" && <>
          <div className="home-compact-toolbar"><h1 className="sr-only">Home</h1><Period /><div className="home-heading-actions"><button className="outline-btn" onClick={() => setEditingHome(true)}><Settings2 size={16} /> Edit home</button><button className="primary-btn" onClick={() => open("transactions")}><Plus size={18} /> Add transaction</button></div></div>
          <div className={`summary-grid ${home.showIncome === "no" || home.showExpenses === "no" ? "compact-summary" : ""}`}>
            <div className="balance-card"><div className="balance-orb orb-one" /><div className="balance-orb orb-two" /><div className="balance-content"><div className="balance-top"><button className="featured-source" onClick={() => setEditingHome(true)} title="Choose which balance appears here">{featuredLabel} <ChevronDown size={15} /></button><span className="balance-card-icon"><Wallet size={20} /></span></div><strong>{money(featuredValue, currency)}</strong><div className="balance-footer"><span>{featuredHint}</span></div></div></div>
            {home.showIncome !== "no" && <div className="stat-card"><div className="stat-top"><span>Total income</span><span className="stat-icon income-icon"><ArrowDownLeft size={20} /></span></div><strong>{money(homeIncome, currency)}</strong><div className="stat-bottom"><span className={`stat-mini ${prevHomeIncome > 0 && homeIncome < prevHomeIncome ? "negative" : "positive"}`}>{prevHomeIncome > 0 && homeIncome < prevHomeIncome ? <ArrowDownRight size={14} /> : <ArrowUpRight size={14} />} {momLabel(homeIncome, prevHomeIncome)}</span><span className="stat-source-label" title={flowSourceLabel(home.incomeSourceType, home.incomeSourceId)}>{flowSourceLabel(home.incomeSourceType, home.incomeSourceId)}</span></div></div>}
            {home.showExpenses !== "no" && <div className="stat-card"><div className="stat-top"><span>Total expenses</span><span className="stat-icon expense-icon"><ArrowUpRight size={20} /></span></div><strong>{money(homeExpenses, currency)}</strong><div className="stat-bottom"><span className={`stat-mini ${prevHomeExpenses > 0 && homeExpenses <= prevHomeExpenses ? "positive" : "expense-mini"}`}>{prevHomeExpenses > 0 && homeExpenses > prevHomeExpenses ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />} {momLabel(homeExpenses, prevHomeExpenses)}</span><span className="stat-source-label" title={flowSourceLabel(home.expenseSourceType, home.expenseSourceId)}>{flowSourceLabel(home.expenseSourceType, home.expenseSourceId)}</span></div></div>}
          </div>
          {home.showShortcuts !== "no" && <div className="feature-shortcuts">{useJars ? <button onClick={() => selectView("jars")}><span className="shortcut-icon purple-shortcut"><Wallet size={19} /></span><span><strong>Money jars</strong><small>{data.jars.length} jars · {data.jars.reduce((s, j) => s + num(j.percent), 0)}% allocated</small></span><ArrowRight size={16} /></button> : <button onClick={() => selectView("budgets")}><span className="shortcut-icon purple-shortcut"><Wallet size={19} /></span><span><strong>Budgets</strong><small>{data.budgets.length} {data.budgets.length === 1 ? "category" : "categories"} · {money(data.budgets.reduce((s, b) => s + num(b.amount), 0), currency)} limit</small></span><ArrowRight size={16} /></button>}<button onClick={() => selectView("investments")}><span className="shortcut-icon green-shortcut"><Gem size={19} /></span><span><strong>Investments</strong><small>{data.investments.length} assets · {money(data.investments.reduce((s, i) => s + investmentValueAt(data, i, new Date().toISOString().slice(0, 10)), 0), currency)} value</small></span><ArrowRight size={16} /></button><button onClick={() => selectView("recurring")}><span className="shortcut-icon peach-shortcut"><Repeat2 size={19} /></span><span><strong>Recurring bills</strong><small>{data.recurring.length} scheduled payments</small></span><ArrowRight size={16} /></button></div>}
          {home.showAlerts !== "no" && <FinancialAlerts data={data} currency={currency} commit={commit} navigate={(section, targetMonth) => { if (targetMonth) setMonth(targetMonth); selectView(section); }} say={say} confirm={confirm} />}
          <div className={`dashboard-grid ${home.showCashflow === "no" || home.showSpending === "no" ? "single-panel" : ""}`} style={home.showCashflow === "no" && home.showSpending === "no" ? { display: "none" } : undefined}><section hidden={home.showCashflow === "no"} className="panel cashflow-panel"><div className="panel-title-row"><div><h2>Cash flow</h2><p>Your income and expenses over time</p></div><button className="subtle-link" onClick={() => selectView("reports")}>View report <ArrowRight size={16} /></button></div><div className="chart-legend"><span><i className="legend-dot purple" /> Income</span><span><i className="legend-dot peach" /> Expenses</span></div><div className="chart-wrap"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 8, right: 5, left: -24, bottom: 0 }}><defs><linearGradient id="incomeFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--purple)" stopOpacity={0.23} /><stop offset="100%" stopColor="var(--purple)" stopOpacity={0} /></linearGradient><linearGradient id="expenseFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ffac8e" stopOpacity={0.2} /><stop offset="100%" stopColor="#ffac8e" stopOpacity={0} /></linearGradient></defs><CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" /><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 12 }} dy={12} /><YAxis tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} tickFormatter={v => v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)} /><Tooltip formatter={(value, name) => [money(Number(value), currency), name]} contentStyle={{ border: "1px solid var(--line)", borderRadius: 14, background: "var(--surface)", color: "var(--text)", boxShadow: "0 10px 30px rgba(20,26,56,.14)" }} /><Area type="monotone" dataKey="income" stroke="var(--purple)" strokeWidth={3} fill="url(#incomeFill)" /><Area type="monotone" dataKey="expenses" stroke="#ffac8e" strokeWidth={3} fill="url(#expenseFill)" /></AreaChart></ResponsiveContainer></div></section>
          <section hidden={home.showSpending === "no"} className="panel spending-panel"><div className="panel-title-row"><div><h2>Spending breakdown</h2><p>Where your money went this month</p></div><button className="small-more" onClick={() => selectView("reports")}><MoreHorizontal size={20} /></button></div>{spending.length ? <><div className="donut-wrap"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={spending} dataKey="value" innerRadius={72} outerRadius={92} paddingAngle={3} stroke="none">{spending.map((entry, i) => <Cell key={i} fill={entry.color} />)}</Pie><Tooltip formatter={value => money(Number(value), currency)} contentStyle={{ border: "1px solid var(--line)", borderRadius: 12, background: "var(--surface)", color: "var(--text)" }} /></PieChart></ResponsiveContainer><div className="donut-center"><small>Total spent</small><strong>{money(expenses, currency)}</strong></div></div><div className="spending-legend">{spending.slice(0, 4).map(c => <div key={c.name}><span><i style={{ background: c.color }} />{c.name}</span><strong>{Math.round(c.value / expenses * 100)}%</strong></div>)}</div></> : <Empty title="No spending yet" detail="Expenses for this month will appear here." />}</section></div>
          <div className={`dashboard-grid lower-grid ${home.showRecent === "no" || home.showBudgets === "no" ? "single-panel" : ""}`} style={home.showRecent === "no" && home.showBudgets === "no" ? { display: "none" } : undefined}><section hidden={home.showRecent === "no"} className="panel recent-panel"><div className="panel-title-row"><div><h2>Recent transactions</h2><p>Your latest money movements</p></div><button className="subtle-link" onClick={() => selectView("transactions")}>View all <ArrowRight size={16} /></button></div><TransactionRows rows={monthTx.slice(0, 5)} /></section><section hidden={home.showBudgets === "no"} className="panel budget-panel"><div className="panel-title-row"><div><h2>Monthly budgets</h2><p>Stay on top of your spending</p></div><button className="small-more" onClick={() => selectView("budgets")}><MoreHorizontal size={20} /></button></div><div className="mini-budgets">{data.budgets.slice(0, 4).map(b => { const spent = budgetSpent(data, b, month); const carry = budgetCarryIn(data, b, month); const category = categoryFor(String(b.category)); return <div className="mini-budget" key={b.id}><div className="mini-budget-top"><span>{b.category}</span><strong>{money(spent, currency)} <em>/ {money(num(b.amount), currency)}</em></strong></div><div className="mini-budget-funding">{useJars ? `${money(budgetFunded(data, String(b.id), month), currency)} allotted · ${money(budgetRemaining(data, b, month), currency)} left` : `${money(Math.max(0, num(b.amount) - carry - spent), currency)} left`}{carry > 0 ? ` · ${money(carry, currency)} carry` : ""}</div><div className="progress-track"><span style={{ width: `${pct(spent, Math.max(1, num(b.amount) - carry))}%`, background: spent > Math.max(0, num(b.amount) - carry) ? "#ed7474" : String(category?.color || "#7466eb") }} /></div></div>; })}{!data.budgets.length && <Empty title="No budgets yet" detail="Create a budget to keep spending in check." entity="budgets" />}</div><button className="budget-view-link" onClick={() => selectView("budgets")}>Manage budgets <ArrowRight size={16} /></button></section></div>
        </>}
        {["jars", "investments", "recurring"].includes(view) && <FinanceFeatures view={view} data={data} month={month} setMonth={setMonth} currency={currency} connected={connected} open={open} openForJar={openForJar} fund={setFunding} navigate={selectView} remove={remove} commit={commit} say={say} />}
        {view === "transactions" && <><div className="page-heading"><div><div className="eyebrow">YOUR MONEY MOVEMENTS</div><h1>Transactions</h1><p>Every little detail, all in one place.</p></div><button className="primary-btn heading-btn" onClick={() => open("transactions")}><Plus size={19} /> Add transaction</button></div><div className="compact-stats"><div><span>Income this month</span><strong className="positive">+{money(income, currency)}</strong></div><div><span>Expenses this month</span><strong className="negative">−{money(expenses, currency)}</strong></div><div><span>Net savings</span><strong className={income - expenses >= 0 ? "positive" : "negative"}>{money(income - expenses, currency)}</strong></div></div><section className="panel full-panel"><div className="panel-title-row"><div><h2>{allMonths ? "All-time transactions" : "Transactions"} <span className="title-count">{filteredTx.length}</span></h2><p>Filter, sort, duplicate, and export your activity</p></div><div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}><button type="button" className={`tx-scope-btn ${allMonths ? "on" : ""}`} onClick={() => setAllMonths(v => !v)}>{allMonths ? "All months ✓" : "All months"}</button>{!allMonths && <Period />}</div></div><div className="filters-row tx-filters-rich"><label className="search-box"><Search size={17} /><input placeholder="Search note, category, amount..." value={search} onChange={e => setSearch(e.target.value)} /></label><div className="filter-select"><Filter size={15} /><select aria-label="Filter by type" value={typeFilter} onChange={e => setTypeFilter(e.target.value)}><option value="all">All types</option><option value="expense">Expenses</option><option value="income">Income</option></select><ChevronDown size={14} /></div><div className="filter-select"><select aria-label="Filter by category" value={categoryFilter} onChange={e => setCategoryFilter(e.target.value)}><option value="all">All categories</option>{data.categories.map(c => <option key={c.id} value={String(c.name)}>{c.name}</option>)}</select><ChevronDown size={14} /></div>{useJars && <div className="filter-select"><select aria-label="Filter by jar" value={jarFilter} onChange={e => setJarFilter(e.target.value)}><option value="all">All jars</option>{data.jars.map(j => <option key={j.id} value={String(j.id)}>{j.name}</option>)}</select><ChevronDown size={14} /></div>}<div className="filter-select"><ArrowUpDown size={14} /><select aria-label="Sort transactions" value={txSort} onChange={e => setTxSort(e.target.value as typeof txSort)}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="highest">Highest amount</option><option value="lowest">Lowest amount</option></select><ChevronDown size={14} /></div><button type="button" className="outline-btn" disabled={!filteredTx.length} onClick={exportFilteredCsv}><Download size={15} /> Export CSV</button></div>{hasTxFilters && <div className="tx-summary-strip"><div><span>Showing <b>{filteredTx.length}</b></span><span>In: <b className="positive sensitive">+{money(filteredIn, currency)}</b></span><span>Out: <b className="negative sensitive">−{money(filteredOut, currency)}</b></span><span>Net: <b className="sensitive">{money(filteredIn - filteredOut, currency)}</b></span></div><button type="button" className="tx-clear-filters" onClick={clearTxFilters}>Clear filters</button></div>}<TransactionRows rows={filteredTx} grouped={txSort === "newest" || txSort === "oldest"} onDuplicate={duplicateTransaction} /></section></>}
        {view === "reports" && <><div className="page-heading"><div><div className="eyebrow">KNOW YOUR NUMBERS</div><h1>Reports & insights</h1><p>Net worth, financial health, spending velocity, and category trends.</p></div><Period /></div><ReportsInsights data={data} month={month} currency={currency} navigate={selectView} /><div className="compact-stats"><div><span>Monthly income</span><strong className="positive">{money(income, currency)}</strong></div><div><span>Monthly expenses</span><strong className="negative">{money(expenses, currency)}</strong></div><div><span>Savings rate</span><strong>{income ? Math.round((income - expenses) / income * 100) : 0}%</strong></div></div><div className="dashboard-grid reports-grid"><section className="panel cashflow-panel"><div className="panel-title-row"><div><h2>Income vs. expenses</h2><p>A look at your last six months</p></div></div><div className="chart-legend"><span><i className="legend-dot purple" /> Income</span><span><i className="legend-dot peach" /> Expenses</span></div><div className="chart-wrap tall-chart"><ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{ top: 10, right: 15, left: -15, bottom: 0 }}><CartesianGrid vertical={false} stroke="var(--line)" strokeDasharray="4 4" /><XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 12 }} dy={12} /><YAxis tickLine={false} axisLine={false} tick={{ fill: "#9aa3b4", fontSize: 11 }} /><Tooltip formatter={value => money(Number(value), currency)} contentStyle={{ border: "1px solid var(--line)", borderRadius: 12, background: "var(--surface)", color: "var(--text)", boxShadow: "0 10px 28px rgba(20,26,56,.14)" }} /><Area type="monotone" dataKey="income" stroke="var(--purple)" strokeWidth={3} fill="var(--purple)" fillOpacity={0.125} /><Area type="monotone" dataKey="expenses" stroke="#ffac8e" strokeWidth={3} fill="#ffac8e18" /></AreaChart></ResponsiveContainer></div></section><section className="panel spending-panel"><div className="panel-title-row"><div><h2>By category</h2><p>Your spending distribution</p></div></div>{spending.length ? <><div className="donut-wrap report-donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={spending} dataKey="value" innerRadius={70} outerRadius={93} paddingAngle={3} stroke="none">{spending.map((c, i) => <Cell key={i} fill={c.color} cursor="pointer" onClick={() => openReportCategory(c.name)} />)}</Pie><Tooltip formatter={value => money(Number(value), currency)} contentStyle={{ border: "1px solid var(--line)", borderRadius: 12, background: "var(--surface)", color: "var(--text)" }} /></PieChart></ResponsiveContainer><div className="donut-center"><small>Total spent</small><strong>{money(expenses, currency)}</strong></div></div><div className="spending-legend spending-legend-clickable">{spending.map(c => <button type="button" key={c.name} onClick={() => openReportCategory(c.name)} title={`View ${c.name} transactions for ${monthLabel(month)}`}><span><i style={{ background: c.color }} />{c.name}</span><strong>{money(c.value, currency)}</strong></button>)}</div></> : <Empty title="No data to show" detail="Add expenses to see your spending insights." />}</section></div><section className="panel full-panel category-report"><div className="panel-title-row"><div><h2>Category details</h2><p>Tap a category to see its transactions for {monthLabel(month)}</p></div></div>{spending.length ? spending.map(c => <button type="button" className="report-row report-row-button" key={c.name} onClick={() => openReportCategory(c.name)} title={`View ${c.name} transactions for ${monthLabel(month)}`}><span className="report-color" style={{ background: c.color }} /><strong>{c.name}</strong><div className="progress-track"><span style={{ width: `${pct(c.value, expenses)}%`, background: c.color }} /></div><span>{Math.round(c.value / expenses * 100)}%</span><b>{money(c.value, currency)}</b></button>) : <p className="muted-copy">No expenses recorded for this month.</p>}</section></>}
        {view === "budgets" && <BudgetView data={data} currency={currency} month={month} setMonth={setMonth} open={open} remove={remove} fund={setFunding} openBudgetTransaction={openBudgetTransaction} />}
        {view === "accounts" && <><div className="page-heading"><div><div className="eyebrow">ALL YOUR MONEY IN ONE PLACE</div><h1>Accounts</h1><p>Keep an eye on every account and wallet.</p></div><button className="primary-btn heading-btn" onClick={() => open("accounts")}><Plus size={19} /> Add account</button></div><div className="account-total"><div><span>Cash across all accounts</span><strong>{money(balance, currency)}</strong><small>{data.accounts.length} active account{data.accounts.length !== 1 ? "s" : ""}</small></div><Wallet size={46} strokeWidth={1.3} /></div><div className="section-toolbar"><h2>Your accounts</h2></div>{data.accounts.length ? <div className="tile-grid">{data.accounts.map(a => { const sum = accountCash(data, a); const Icon = icons[String(a.icon)] || Wallet; return <div className="tile account-tile account-tile-open" key={a.id} role="button" tabIndex={0} aria-label={`View ${a.name} account transactions`} onClick={() => setSelectedAccountId(String(a.id))} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setSelectedAccountId(String(a.id)); } }}><div className="tile-top"><span className="tile-icon" style={{ background: `${a.color}1e`, color: String(a.color) }}><Icon size={22} /></span><div className="tile-actions"><button title="Edit account" aria-label={`Edit ${a.name}`} onKeyDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); open("accounts", a); }}><Pencil size={16} /></button><button title="Delete account" aria-label={`Delete ${a.name}`} onKeyDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); remove("accounts", a); }}><Trash2 size={16} /></button></div></div><h3>{a.name}</h3><span className="account-type">{a.icon === "wallet" || a.icon === "Wallet" ? "Cash wallet" : a.icon === "piggy" || a.icon === "PiggyBank" ? "Savings account" : a.icon === "building" || a.icon === "Landmark" ? "Bank account" : "Account"}</span><strong>{money(sum, currency)}</strong>{useJars && <div className="account-jar-mappings"><span>{data.jars.filter(j => j.accountId === a.id).length} mapped jars</span>{data.jars.filter(j => j.accountId === a.id).map(j => <div key={j.id}><i style={{ background: String(j.color) }} />{j.name}<b>{money(jarCash(data, String(j.id)), currency)}</b></div>)}{!data.jars.some(j => j.accountId === a.id) && <small>No jars mapped to this account yet.</small>}</div>}<div className="account-open-hint">View transactions <ArrowRight size={14} /></div></div>; })}</div> : <Empty title="No accounts yet" detail="Add an account to start organizing your money." entity="accounts" />}</>}
        {view === "goals" && <GoalsView data={data} currency={currency} month={month} setMonth={setMonth} open={open} remove={remove} fund={setFunding} />}
        {view === "debts" && <LoansView kind="owe" data={data} currency={currency} addLoan={addLoan} logLoan={logLoan} editLoan={loan => open("debts", loan)} editTransaction={transaction => open("transactions", transaction)} remove={remove} say={say} />}
        {view === "money-lent" && <LoansView kind="owed" data={data} currency={currency} addLoan={addLoan} logLoan={logLoan} editLoan={loan => open("debts", loan)} editTransaction={transaction => open("transactions", transaction)} remove={remove} say={say} />}
        {view === "credit-cards" && <CreditCardsView data={data} currency={currency} addCard={() => open("creditCards")} editCard={card => open("creditCards", card)} addPurchase={openCardPurchase} editTransaction={transaction => open("transactions", transaction)} remove={remove} commit={commit} say={say} />}
        {view === "profile" && <><div className="page-heading"><div><div className="eyebrow">YOUR IDENTITY</div><h1>My profile</h1><p>Your photo, name and contact details — shown across dailywise.</p></div></div><div className="profile-view"><ProfileSettings key={`${displayProfile.name}|${displayProfile.phone}|${displayProfile.avatar.length}`} connected={connected} profile={displayProfile} onSaved={setProfile} say={say} /></div></>}
        {view === "settings" && <><div className="page-heading"><div><div className="eyebrow">MAKE IT YOURS</div><h1>Settings</h1><p>Everything has its place — pick a section.</p></div></div><div className="settings-layout"><SettingsNavigator groups={settingsGroups} activeId={settingsSection} onSelect={setSettingsSection} /><div className="settings-content" key={settingsSection}>
          {settingsSection === "appearance" && <SettingsGroup group={settingsGroups[0]}><ThemeSettings key={String(home.theme || "") + String(home.accent || "")} data={data} commit={commit} say={say} appearance={appearance} setAppearance={setAppearance} /><section className="panel settings-panel"><div className="settings-heading"><span className="settings-icon violet"><Settings2 size={21} /></span><div><h2>Preferences</h2><p>A few ways to make dailywise feel like yours.</p></div></div><div className="settings-field"><div><strong>Display currency</strong><small>Amounts are displayed in this currency. No conversion is applied.</small></div><select value={currency} onChange={e => { setCurrency(e.target.value); localStorage.setItem("penny-currency", e.target.value); }}>{["USD", "INR", "EUR", "GBP", "CAD", "AUD", "JPY", "AED"].map(c => <option key={c} value={c}>{c}</option>)}</select></div><div className="settings-field"><div><strong>Dark appearance</strong><small>Give the dashboard a darker look.</small></div><button className={`toggle ${dark ? "toggled" : ""}`} onClick={() => setAppearance(dark ? "light" : "dark")} aria-label="Toggle dark appearance"><span /></button></div><div className="settings-field"><div><strong>Discreet mode (hide balances)</strong><small>Blur monetary amounts across the app. Hover any figure to peek.</small></div><button className={`toggle ${privacy ? "toggled" : ""}`} onClick={togglePrivacy} aria-label="Toggle discreet mode"><span /></button></div><div className="settings-field jars-opt-field"><div><strong>Budgeting method</strong><small>Use the 6-Jars envelope system to split income by purpose, or keep it simple with direct account &amp; category tracking. Switching never deletes your existing records.</small></div><div className="jars-opt-grid" role="radiogroup" aria-label="Budgeting method"><button type="button" role="radio" aria-checked={useJars} className={`jars-opt-card ${useJars ? "on" : ""}`} onClick={() => { void changeUseJars(true); }}><span className="jars-opt-icon"><Layers size={15} /></span><strong>6-Jars method</strong><small>Split income into purpose-based jars</small></button><button type="button" role="radio" aria-checked={!useJars} className={`jars-opt-card ${!useJars ? "on" : ""}`} onClick={() => { void changeUseJars(false); }}><span className="jars-opt-icon"><Wallet size={15} /></span><strong>Simple tracking</strong><small>Track accounts &amp; budgets without jars</small></button></div></div><div className="settings-field menu-side-field"><div><strong>Menu position</strong><small>Choose which side holds the navigation menu. Profile, notifications, toasts, and the AI assistant flip to the opposite side automatically.</small></div><div className="menu-side-grid" role="radiogroup" aria-label="Menu position">{([["left", "Left side", "Default", "Profile & AI on the right", PanelLeft], ["right", "Right side", "Mirrored", "Profile & AI on the left", PanelRight]] as const).map(([side, label, badge, hint, Icon]) => <button key={side} type="button" role="radio" aria-checked={menuSide === side} className={`menu-side-card ${menuSide === side ? "on" : ""}`} onClick={() => { void changeMenuSide(side); }}><span className={`menu-side-wire ${side === "right" ? "right" : ""}`} aria-hidden><span className="msw-rail"><i /><i /><i /><i /></span><span className="msw-main"><span className="msw-top"><span className="msw-crumb" /><span className="msw-avatar" /></span><span className="msw-bar" /><span className="msw-line" /><span className="msw-bot" /></span></span><span className="menu-side-meta"><span><Icon size={14} /> {label}</span><em>{badge}</em></span><small>{hint}</small></button>)}</div></div></section><SidebarOrder key={`${String(home.navOrder || "default")}-${useJars}`} items={navItems} data={data} commit={commit} say={say} /><MobileNavigationSettings key={`${String(home.mobileNav || "default")}-${useJars}`} items={navItems} data={data} commit={commit} say={say} /><NavIconSettings key={`${String(home.navIcons || "default")}-${useJars}`} items={[...visibleNav, { id: "settings", label: "Settings", icon: Settings2 }]} data={data} commit={commit} say={say} /></SettingsGroup>}
          {settingsSection === "account" && <SettingsGroup group={settingsGroups[1]}><ProfileSettings key={`${displayProfile.name}|${displayProfile.phone}|${displayProfile.avatar.length}`} connected={connected} profile={displayProfile} onSaved={setProfile} say={say} /><SupabaseAccountPanel configured={configured} connected={connected} email={user?.email} recoveryMode={passwordRecovery} onRecoveryComplete={() => setPasswordRecovery(false)} signOut={signOut} say={say} /></SettingsGroup>}
          {settingsSection === "notifications" && <SettingsGroup group={settingsGroups[2]}><NotificationSettings connected={connected} currency={currency} say={say} /></SettingsGroup>}
          {settingsSection === "intelligence" && <SettingsGroup group={settingsGroups[3]}><AssistantSettings connected={connected} say={say} /><QuoteKeysPanel connected={connected} say={say} /></SettingsGroup>}
          {settingsSection === "data" && <SettingsGroup group={settingsGroups[4]}><WorkbookImport connected={connected} onImported={imported => { syncVersionRef.current++; setData(imported); }} say={say} /><section className="panel settings-panel"><div className="settings-heading"><span className="settings-icon peach-icon"><Download size={21} /></span><div><h2>Export your data</h2><p>Take a copy of your records whenever you want.</p></div></div><div className="export-actions"><button className="outline-btn" onClick={() => exportData("xlsx")}><FileSpreadsheet size={17} /> Download Excel (.xlsx)</button><button className="outline-btn" onClick={() => exportData("csv")}><Download size={17} /> Transactions CSV</button></div></section>{!connected && <section className="panel settings-panel"><div className="settings-heading"><span className="settings-icon peach-icon"><CircleHelp size={21} /></span><div><h2>Demo workspace</h2><p>Your demo records live only in this browser.</p></div></div><button className="outline-btn" onClick={resetDemo}>Reset demo data</button></section>}</SettingsGroup>}
          {settingsSection === "categories" && <SettingsGroup group={settingsGroups[5]}><section className="panel settings-panel"><div className="settings-heading"><span className="settings-icon green-icon"><ShoppingBag size={21} /></span><div><h2>Categories</h2><p>Tap a category to view its transactions and filter by date.</p></div></div><div className="category-settings">{data.categories.map(c => { const Icon = icons[String(c.icon)] || MoreHorizontal; return <div key={c.id}><button className="category-detail-trigger" title={`View ${c.name} transactions`} onClick={() => setCategoryDetails({ category: c })}><span className="tiny-cat-icon" style={{ background: `${c.color}20`, color: String(c.color) }}><Icon size={15} /></span><span>{c.name}<small>{c.type}</small></span></button><button title="Edit category" onClick={() => open("categories", c)}><Pencil size={14} /></button><button title="Delete category" onClick={() => remove("categories", c)}><Trash2 size={14} /></button></div>; })}</div><button className="subtle-link" onClick={() => open("categories")}><Plus size={16} /> Add category</button></section></SettingsGroup>}
          {settingsSection === "about" && <SettingsGroup group={settingsGroups[6]}><AboutSettings /></SettingsGroup>}
        </div></div></>}
      </div>
    </main>
    {selectedAccount && <AccountDetails key={String(selectedAccount.id)} account={selectedAccount} data={data} currency={currency} onClose={() => setSelectedAccountId("")} onEdit={() => { setSelectedAccountId(""); open("accounts", selectedAccount); }} onTransaction={transaction => { setSelectedAccountId(""); open("transactions", transaction); }} onInvestment={asset => { setSelectedAccountId(""); open("investments", asset); }} onDeleteTransfer={transfer => setDeletingTransfer(transfer)} />}
    {deletingTransfer && <DeleteTransferDialog data={data} currency={currency} commit={commit} say={say} transfer={deletingTransfer} onClose={() => setDeletingTransfer(null)} />}
    {categoryDetails && <CategoryDetails key={`${categoryDetails.category.id}-${categoryDetails.reportMonth || "all"}`} category={categoryDetails.category} data={data} currency={currency} initialFrom={categoryDetails.from} initialTo={categoryDetails.to} reportMonth={categoryDetails.reportMonth} onClose={() => setCategoryDetails(null)} onEdit={() => { const selected = categoryDetails.category; setCategoryDetails(null); open("categories", selected); }} onAdd={() => addTransactionForCategory(categoryDetails.category)} onTransaction={item => { setCategoryDetails(null); open("transactions", item); }} />}
    {modal && form && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !saving) closeModal(); }}><div className="modal-card" role="dialog" aria-modal="true" aria-label={`${modal.edit ? "Edit" : "Add"} ${modal.entity}`}><div className="modal-header"><div><span className="eyebrow">{modal.edit ? "UPDATE DETAILS" : "NEW ENTRY"}</span><h2>{modal.edit ? "Edit" : modal.entity === "budgets" ? "Create" : "Add"} {modal.entity === "recurring" ? "payment" : modal.entity === "creditCards" ? "credit card" : modal.entity === "categories" ? "category" : modal.entity.slice(0, -1)}</h2></div><button className="icon-button" onClick={closeModal}><X size={21} /></button></div><div className="modal-body">
      {modal.entity === "transactions" && <TransactionForm key={String(form.id)} data={data} form={form} setForm={setForm} updateForm={updateForm} currency={currency} editing={modal.edit} onAddCategory={addCategoryFromTransaction} onAddLinked={addLinkedFromTransaction} onSubmit={() => save()} />}
      {modal.entity === "accounts" && <><label className="form-field"><span>Account name *</span><input autoFocus placeholder="e.g. Checking account" value={form.name} onChange={e => updateForm("name", e.target.value)} /></label><label className="form-field"><span>Opening balance</span><input type="number" step="0.01" value={form.openingBalance} onChange={e => updateForm("openingBalance", e.target.value)} /></label><div className="form-row"><label className="form-field"><span>Account icon</span><IconPicker value={String(form.icon || "Wallet")} onChange={value => updateForm("icon", value)} /></label><label className="form-field"><span>Color</span><input type="color" value={form.color} onChange={e => updateForm("color", e.target.value)} /></label></div></>}
      {modal.entity === "categories" && <><label className="form-field"><span>Category name *</span><input autoFocus placeholder="e.g. Groceries" value={form.name} onChange={e => updateForm("name", e.target.value)} /></label><div className="form-row"><label className="form-field"><span>Type</span><select value={form.type} disabled={Boolean(returnToTransaction)} onChange={e => updateForm("type", e.target.value)}><option value="expense">Expense</option><option value="income">Income</option></select></label><label className="form-field"><span>Icon · 186 choices</span><IconPicker value={String(form.icon || "MoreHorizontal")} onChange={value => updateForm("icon", value)} /></label></div><label className="form-field"><span>Color</span><input type="color" value={form.color} onChange={e => updateForm("color", e.target.value)} /></label></>}
      {modal.entity === "categories" && returnToTransaction && <p className="category-return-hint">Your {returnToTransaction.form.type === "income" ? "income" : "expense"} transaction is saved as a draft here. Save or cancel to return to it.</p>}
      {modal.entity === "budgets" && <><label className="form-field"><span>Category</span><select value={form.category} onChange={e => updateForm("category", e.target.value)}>{data.categories.filter(c => c.type === "expense").map(c => <option key={c.id} value={String(c.name)}>{c.name}</option>)}</select></label><label className="form-field"><span>Recurring monthly limit *</span><div className="amount-input"><span>{currency}</span><input autoFocus type="number" min="0.01" step="0.01" placeholder="0.00" value={form.amount} onChange={e => updateForm("amount", e.target.value)} /></div></label>{useJars && <><label className="form-field"><span>Fund from jar *</span><select value={form.jarId || ""} onChange={e => updateForm("jarId", e.target.value)}><option value="">Choose a jar</option>{data.jars.map(j => <option key={j.id} value={String(j.id)}>{j.name} · {data.accounts.find(a => a.id === j.accountId)?.name || "Unmapped"}</option>)}</select></label><div className="mapped-account"><Wallet size={15} /> Available to reserve: <strong>{money(jarAvailable(data, String(form.jarId || "")), currency)}</strong></div></>}<p className="form-hint">{useJars ? "This limit repeats each month. If spending exceeds its allotment, the overage is covered by the next month’s allotment first. Use “Fund from jar” to reserve cash; this does not debit the bank account again." : "This limit repeats each month across all accounts. If spending exceeds the limit, the overage carries forward to next month’s allowance."}</p></>}
      {modal.entity === "goals" && <><label className="form-field"><span>Goal name *</span><input autoFocus placeholder="e.g. Dream vacation" value={form.name} onChange={e => updateForm("name", e.target.value)} /></label><div className="form-row"><label className="form-field"><span>Target amount *</span><input type="number" min="0" step="0.01" value={form.target} onChange={e => updateForm("target", e.target.value)} /></label><label className="form-field"><span>{useJars ? "Existing savings (opening balance only)" : "Saved so far"}</span><input type="number" min="0" step="0.01" value={form.saved} onChange={e => updateForm("saved", e.target.value)} /></label></div>{useJars && <><label className="form-field"><span>Save from jar *</span><select value={form.jarId || ""} onChange={e => updateForm("jarId", e.target.value)}><option value="">Choose a jar</option>{data.jars.map(j => <option key={j.id} value={String(j.id)}>{j.name} · {money(jarCash(data, String(j.id)), currency)} cash · {money(jarAvailable(data, String(j.id)), currency)} free · {data.accounts.find(a => a.id === j.accountId)?.name || "Unmapped"}</option>)}</select></label>{data.jars.find(j => j.id === form.jarId) && <div className="goal-form-balance"><div><span>Jar cash</span><strong>{money(jarCash(data, String(form.jarId)), currency)}</strong></div><div><span>Already reserved</span><strong>{money(Math.max(0, jarCash(data, String(form.jarId)) - jarAvailable(data, String(form.jarId))), currency)}</strong></div><div><span>Free to save</span><strong className="positive">{money(jarAvailable(data, String(form.jarId)), currency)}</strong></div><p>Saving for <b>{form.name || "this goal"}</b> stays in <b>{data.accounts.find(account => account.id === data.jars.find(j => j.id === form.jarId)?.accountId)?.name || "the mapped account"}</b>. Fund the goal after saving it to reserve money from this jar.</p></div>}</>}<div className="form-row"><label className="form-field"><span>Target date</span><input type="date" value={form.deadline} onChange={e => updateForm("deadline", e.target.value)} /></label><label className="form-field"><span>Color</span><input type="color" value={form.color} onChange={e => updateForm("color", e.target.value)} /></label></div><p className="form-hint">{useJars ? "Existing savings is an opening figure; editing it does not move or reserve jar cash. Save this goal, then tap Fund from jar on its card to add an amount from the selected jar." : "Update “Saved so far” whenever you put money aside toward this goal. It does not change your bank account balances."}</p></>}
      {modal.entity === "debts" && <><label className="form-field"><span>Name *</span><input autoFocus placeholder="e.g. Car loan" value={form.name} onChange={e => updateForm("name", e.target.value)} /></label><label className="form-field"><span>Direction</span><select value={form.type} disabled={Boolean(returnToTransaction && modal?.entity === "debts")} onChange={e => updateForm("type", e.target.value)}><option value="owe">I owe someone</option><option value="owed">Someone owes me</option></select></label><div className="form-row"><label className="form-field"><span>Opening loan balance (0 for a new transaction)</span><input type="number" min="0" step="0.01" value={form.total} onChange={e => updateForm("total", e.target.value)} /></label><label className="form-field"><span>Paid so far</span><input type="number" min="0" step="0.01" value={form.paid} onChange={e => updateForm("paid", e.target.value)} /></label></div><label className="form-field"><span>Due date</span><input type="date" value={form.dueDate} onChange={e => updateForm("dueDate", e.target.value)} /></label><p className="form-hint">Use zero opening balance when you will record the borrowing or lending as a transaction. Existing loans can start with an outstanding balance here.</p></>}
      {modal.entity === "creditCards" && <><label className="form-field"><span>Card name *</span><input autoFocus placeholder="e.g. Everyday Visa" value={form.name} onChange={e => updateForm("name", e.target.value)} /></label><div className="form-row"><label className="form-field"><span>Credit limit *</span><input type="number" min="0.01" step="0.01" value={form.limit} onChange={e => updateForm("limit", e.target.value)} /></label><label className="form-field"><span>Already owed on this card</span><input type="number" min="0" step="0.01" value={form.openingBalance} onChange={e => updateForm("openingBalance", e.target.value)} /></label></div><div className="form-row"><label className="form-field"><span>Monthly due day</span><input type="number" min="1" max="31" step="1" value={form.dueDay} onChange={e => updateForm("dueDay", e.target.value)} /></label><label className="form-field"><span>Card color</span><input type="color" value={form.color} onChange={e => updateForm("color", e.target.value)} /></label></div><p className="form-hint">Purchases use this credit limit. The bank account is charged only when you record a card payment.</p></>}
      {modal.entity === "jars" && <><label className="form-field"><span>Jar name *</span><input autoFocus placeholder="e.g. Financial freedom" value={form.name} onChange={e => updateForm("name", e.target.value)} /></label><div className="form-row"><label className="form-field"><span>Income allocation (%)</span><input type="number" min="0" max="100" step="0.01" value={form.percent} onChange={e => updateForm("percent", e.target.value)} /></label><label className="form-field"><span>Opening jar cash</span><input type="number" min="0" step="0.01" value={form.openingBalance ?? 0} onChange={e => updateForm("openingBalance", e.target.value)} /></label></div><label className="form-field"><span>Mapped account *</span><select value={form.accountId} onChange={e => updateForm("accountId", e.target.value)}><option value="">Choose an account</option>{data.accounts.map(a => <option key={a.id} value={String(a.id)}>{a.name}</option>)}</select></label>{modal.edit && String(form.accountId) !== String(modal.item.accountId) && <MoveBalanceChoice data={data} currency={currency} jar={form} originalAccountId={String(modal.item.accountId)} value={String(form.moveBalance || "")} onChange={choice => updateForm("moveBalance", choice)} />}<div className="form-row"><label className="form-field"><span>Jar icon</span><IconPicker value={String(form.icon || "Wallet")} onChange={value => updateForm("icon", value)} /></label><label className="form-field"><span>Color</span><input type="color" value={form.color} onChange={e => updateForm("color", e.target.value)} /></label></div><p className="form-hint">Opening jar cash is a virtual allocation of money already in the mapped account. It does not add money to that account.</p></>}
      {modal.entity === "investments" && <><label className="form-field"><span>Asset name *</span><input autoFocus placeholder="e.g. S&P 500 index fund" value={form.name} onChange={e => updateForm("name", e.target.value)} /></label><div className="form-row"><label className="form-field"><span>Asset type</span><select value={form.assetType} disabled={lockedInvestment} onChange={e => { const type = e.target.value; const source = type === "Gold" || type === "Silver" || type === "Crypto" ? "goldapi" : type === "Mutual fund" ? "mfapi" : type === "Stocks" || type === "ETF" ? "finnhub" : ""; setForm(f => f ? { ...f, assetType: type, valueMode: source ? "dynamic" : "manual", quoteProvider: source, symbol: type === "Gold" ? "XAU" : type === "Silver" ? "XAG" : type === "Crypto" ? "BTC" : "", unit: type === "Chit fund" ? "share" : type === "Gold" || type === "Silver" ? "g" : "unit", quoteCurrency: type === "Mutual fund" ? "INR" : "USD", quantity: type === "Chit fund" ? 1 : f.quantity, invested: type === "Chit fund" && f.assetType !== "Chit fund" ? 0 : f.invested, currentPrice: type === "Chit fund" && f.assetType !== "Chit fund" ? 0 : f.currentPrice, chitMonthlyInstallment: f.chitMonthlyInstallment || "", chitTotalMonths: f.chitTotalMonths || 12, chitOpeningPaidMonths: f.chitOpeningPaidMonths || 0, chitFaceValue: f.chitFaceValue || "", chitDueDay: f.chitDueDay || 5 } : f); }}>{["Gold", "Silver", "Mutual fund", "Stocks", "ETF", "Crypto", "Chit fund", "Property", "Other"].map(type => <option key={type} value={type}>{type}</option>)}</select></label>{form.assetType === "Chit fund" ? <div className="chit-one-share">One chit subscription · value entered manually</div> : <label className="form-field"><span>Quantity / units *</span><input type="number" min="0.000001" step="any" disabled={lockedInvestment} value={form.quantity} onChange={e => updateForm("quantity", e.target.value)} /></label>}</div>{form.assetType !== "Chit fund" && <><div className="type-toggle"><button type="button" className={form.valueMode !== "manual" ? "selected income-selected" : ""} onClick={() => updateForm("valueMode", "dynamic")}><TrendingUp size={16} /> Dynamic / live</button><button type="button" className={form.valueMode === "manual" ? "selected expense-selected" : ""} onClick={() => updateForm("valueMode", "manual")}><Pencil size={16} /> Manual value</button></div><p className="form-hint">Dynamic uses the latest available provider quote today and falls back to your saved price. Manual always uses the price you enter.</p></>}{form.valueMode !== "manual" && <><label className="form-field"><span>Live quote source</span><select value={form.quoteProvider || ""} onChange={e => updateForm("quoteProvider", e.target.value)}><option value="">Manual prices only</option><option value="goldapi">Gold-API.com · metals & crypto (no key)</option><option value="mfapi">MFAPI.in · Indian mutual funds (no key)</option><option value="finnhub">Finnhub · stocks & ETFs (free key)</option><option value="twelvedata">Twelve Data · stocks & ETFs (free key)</option></select></label>{form.quoteProvider && <><div className="form-row"><label className="form-field"><span>{form.quoteProvider === "mfapi" ? "MF scheme code *" : "Market symbol *"}</span><input placeholder={form.quoteProvider === "mfapi" ? "e.g. 125497" : form.quoteProvider === "goldapi" ? "XAU, XAG, BTC, ETH" : "e.g. AAPL"} value={form.symbol || ""} onChange={e => updateForm("symbol", e.target.value)} /></label>{form.quoteProvider === "goldapi" ? <label className="form-field"><span>Metal quantity unit</span><select value={form.unit || "g"} onChange={e => updateForm("unit", e.target.value)}><option value="g">Gram (g)</option><option value="oz">Troy ounce (oz)</option><option value="kg">Kilogram (kg)</option><option value="unit">Coin (BTC / ETH)</option></select></label> : <label className="form-field"><span>Trading currency</span><select value={form.quoteProvider === "mfapi" ? "INR" : form.quoteCurrency || "USD"} disabled={form.quoteProvider === "mfapi"} onChange={e => updateForm("quoteCurrency", e.target.value)}>{["USD", "INR", "EUR", "GBP", "CAD", "AUD", "JPY", "AED"].map(c => <option key={c} value={c}>{c}</option>)}</select></label>}</div><p className="form-hint">{form.quoteProvider === "mfapi" ? "MFAPI publishes the latest available NAV, usually once per business day." : form.quoteProvider === "goldapi" ? "Spot metal prices are per selected weight; BTC and ETH are per coin. Quotes are converted into your display currency." : "Use the ticker's actual trading currency. Set your free API key in Settings; provider coverage and delay depend on its plan."}</p></>}
      </>}{form.assetType === "Chit fund" && <ChitForm form={form} currency={currency} onChange={updateForm} />}{useJars && !(modal.edit && !form.jarId) ? <label className="form-field"><span>Fund from jar *</span><select value={form.jarId} disabled={modal.edit} onChange={e => { const jar = data.jars.find(j => j.id === e.target.value); setForm(f => f ? { ...f, jarId: e.target.value, accountId: jar?.accountId || "" } : f); }}><option value="">Choose a jar</option>{data.jars.map(j => <option key={j.id} value={String(j.id)}>{j.name} · {money(jarAvailable(data, String(j.id)) + (modal.edit && j.id === modal.item.jarId ? num(modal.item.invested) : 0), currency)} available</option>)}</select><div className="mapped-account"><CreditCard size={15} /> Funded from <strong>{data.accounts.find(a => a.id === data.jars.find(j => j.id === form.jarId)?.accountId)?.name || "No account mapped"}</strong></div></label> : <label className="form-field"><span>Fund from account *</span><select value={String(form.accountId || "")} disabled={modal.edit} onChange={e => setForm(f => f ? { ...f, accountId: e.target.value, jarId: "" } : f)}><option value="">Choose an account</option>{data.accounts.map(a => <option key={a.id} value={String(a.id)}>{a.name} · {money(accountCash(data, a) + (modal.edit && a.id === modal.item.accountId ? num(modal.item.invested) : 0), currency)} available</option>)}</select></label>}<div className="form-row"><label className="form-field"><span>{form.assetType === "Chit fund" ? "Opening amount already contributed" : "Amount invested *"}</span><input type="number" min={form.assetType === "Chit fund" ? "0" : "0.01"} step="0.01" disabled={lockedInvestment} value={form.invested} onChange={e => updateForm("invested", e.target.value)} /></label><label className="form-field"><span>{form.assetType === "Chit fund" ? "Chit start date *" : "Purchase date *"}</span><input type="date" value={form.purchaseDate} disabled={lockedInvestment} onChange={e => updateForm("purchaseDate", e.target.value)} /></label></div><div className="form-row"><label className="form-field"><span>{form.assetType === "Chit fund" ? "Estimated current value (manual)" : form.valueMode === "manual" ? "Current manual price per unit" : "Fallback price per unit"}</span><input type="number" min="0.0001" step="any" placeholder="Defaults to cost per unit" value={form.currentPrice} onChange={e => updateForm("currentPrice", e.target.value)} /></label><label className="form-field"><span>{form.assetType === "Chit fund" ? "Estimate as of" : "Price date"}</span><input type="date" value={form.priceDate} onChange={e => updateForm("priceDate", e.target.value)} /></label></div>{lockedInvestment && <p className="form-hint">Original quantity, cost, type and start date are locked after a sale to preserve realized gain. Delete recorded sales first if you need to correct the purchase.</p>}<label className="form-field"><span>Notes</span><input placeholder="Optional details" value={form.note} onChange={e => updateForm("note", e.target.value)} /></label><p className="form-hint">{form.assetType === "Chit fund" ? `Opening contributions reduce the selected ${useJars ? "jar and account" : "account"} once. After saving, use Add installment to record each future payment; set the estimated value manually as the chit changes.` : `Adding this asset deducts the invested amount from your ${useJars ? "jar and account" : "account"}. It is not counted as an expense. Add more dated prices from the Investments page.`}</p></>}
      {modal.entity === "recurring" && <><label className="form-field"><span>Payment name *</span><input autoFocus placeholder="e.g. Rent, internet, insurance" value={form.name} onChange={e => updateForm("name", e.target.value)} /></label>
      <div className="form-field"><span>Repeats *</span><div className="freq-grid">{FREQUENCIES.map(freq => { const FIcon = frequencyIcons[freq.id] || Repeat2; return <button type="button" key={freq.id} className={`freq-option ${frequencyMeta(form).id === freq.id ? "active" : ""}`} onClick={() => updateForm("frequency", freq.id)}><FIcon size={17} />{freq.label}<small>{freq.id === "customDays" ? "your rhythm" : freq.kind === "days" ? "day-based" : "month-based"}</small></button>; })}</div></div>
      <div className="form-row"><label className="form-field"><span>Amount per payment *</span><input type="number" min="0.01" step="0.01" value={form.amount} onChange={e => updateForm("amount", e.target.value)} /></label>
      {frequencyMeta(form).kind === "months" && <label className="form-field"><span>Due on day *</span><input type="number" min="1" max="31" step="1" value={form.dayOfMonth} onChange={e => updateForm("dayOfMonth", e.target.value)} /></label>}
      {frequencyMeta(form).id === "customDays" && <label className="form-field"><span>Every how many days? *</span><input type="number" min="1" max="3650" step="1" value={form.intervalDays} onChange={e => updateForm("intervalDays", e.target.value)} /></label>}</div>
      {recurringPreview.length > 0 && <div className="schedule-preview"><CalendarDays size={16} /><div><strong>{frequencyLabel(form)}</strong> — upcoming due dates:<div className="schedule-dates">{recurringPreview.map(d => <span key={d}>{dayLabel(d)}</span>)}</div></div></div>}
      {useJars ? <label className="form-field"><span>Pay from jar *</span><select value={form.jarId} onChange={e => { const j = data.jars.find(x => x.id === e.target.value); setForm(f => f ? { ...f, jarId: e.target.value, accountId: j?.accountId || f.accountId || "" } : f); }}><option value="">Choose a jar</option>{data.jars.map(j => <option key={j.id} value={String(j.id)}>{j.name} · {data.accounts.find(a => a.id === j.accountId)?.name || "No account"}</option>)}</select></label> : <label className="form-field"><span>Pay from account *</span><select value={String(form.accountId || data.jars.find(j => j.id === form.jarId)?.accountId || "")} onChange={e => setForm(f => f ? { ...f, accountId: e.target.value, jarId: "" } : f)}><option value="">Choose an account</option>{data.accounts.map(a => <option key={a.id} value={String(a.id)}>{a.name} · {money(accountCash(data, a), currency)}</option>)}</select></label>}<label className="form-field"><span>Expense category</span><select value={form.category} onChange={e => updateForm("category", e.target.value)}>{data.categories.filter(c => c.type === "expense").map(c => <option key={c.id} value={String(c.name)}>{c.name}</option>)}</select></label><div className="form-row"><label className="form-field"><span>{frequencyMeta(form).kind === "days" ? "First payment on *" : "Starts"}</span><input type="date" value={form.startDate} onChange={e => updateForm("startDate", e.target.value)} /></label><label className="form-field"><span>Ends (optional)</span><input type="date" value={form.endDate} onChange={e => updateForm("endDate", e.target.value)} /></label></div><label className="form-field"><span>Status</span><select value={form.active} onChange={e => updateForm("active", e.target.value)}><option value="yes">Active</option><option value="no">Paused</option></select></label><label className="form-field"><span>Notes</span><input placeholder="Optional details" value={form.note} onChange={e => updateForm("note", e.target.value)} /></label><p className="form-hint">Payments are reminders until you mark them paid. Then an expense is recorded on each due date from the selected {useJars ? "jar and its mapped account" : "account"}.</p></>}
    </div><div className="modal-footer">{modal.edit && <button className="delete-btn" disabled={saving} onClick={() => { const e = modal.entity, i = modal.item; void remove(e, i); }}><Trash2 size={16} /> Delete</button>}<button className="cancel-btn" onClick={closeModal} disabled={saving}>Cancel</button>{modal.entity === "transactions" && !modal.edit && <button className="outline-btn" onClick={() => save(true)} disabled={saving}>Save &amp; add another</button>}<button className="primary-btn" onClick={() => save()} disabled={saving}>{saving ? "Saving..." : <><Check size={17} /> {modal.edit ? "Save changes" : "Add " + (modal.entity === "recurring" ? "payment" : modal.entity === "creditCards" ? "credit card" : modal.entity === "categories" ? "category" : modal.entity.slice(0, -1))}</>}</button></div></div></div>}
    {funding && <FundingDialog key={`${funding.kind}-${funding.jarId || ""}-${funding.targetId || ""}`} request={funding} data={data} currency={currency} close={() => setFunding(null)} commit={commit} say={say} />}
    {editingHome && <HomeEditor data={data} close={() => setEditingHome(false)} commit={commit} say={say} />}
    <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} data={data} currency={currency} dark={dark} privacy={privacy} menuSide={menuSide} navItems={orderedNav} onNavigate={(v, m) => { if (m) setMonth(m); selectView(v); }} onOpenSettings={section => { setSettingsSection(section); selectView("settings"); }} onOpenEntity={open} onOpenAccount={id => setSelectedAccountId(id)} onToggleDark={() => setAppearance(dark ? "light" : "dark")} onTogglePrivacy={togglePrivacy} onToggleMenuSide={() => { void changeMenuSide(menuSide === "right" ? "left" : "right"); }} onExport={fmt => { void exportData(fmt); }} />
    <ConfirmDialog options={confirmOptions} onSettle={settleConfirm} />
    <ToastHost toasts={toasts} dismiss={dismissToast} dismissAll={dismissAllToasts} dark={dark} side={menuSide === "right" ? "left" : "right"} />
    <nav className="mobile-bottom-nav">{mobileTabs.map(n => <button key={n.id} className={`${view === n.id ? "active" : ""} ${n.id === "add" ? "mobile-add-tab" : ""}`} aria-label={n.id === "add" ? "Add transaction" : nav.find(item => item.id === n.id)?.label || n.label} aria-current={view === n.id ? "page" : undefined} title={n.id === "add" ? "Add transaction" : n.label} onClick={() => n.id === "add" ? open("transactions") : selectView(n.id)}><n.icon size={21} /><small>{n.label}</small></button>)}</nav>
    {view === "overview" && <AssistantChat connected={connected} currency={currency} hasChit={data.investments.some(asset => asset.assetType === "Chit fund")} useJars={useJars} onOpenSettings={() => { setSettingsSection("intelligence"); selectView("settings"); setTimeout(() => document.getElementById("assistant-settings")?.scrollIntoView({ behavior: "smooth", block: "start" }), 150); }} />}
  </div></DashboardProvider>;
}
