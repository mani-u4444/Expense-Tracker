"use client";

import { useEffect, useState } from "react";
import {
  BellRing,
  CalendarClock,
  Check,
  Clock3,
  Coins,
  CreditCard,
  EyeOff,
  Gauge,
  Repeat2,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  SunMedium,
  X,
  Zap,
} from "lucide-react";
import { authHeaders } from "@/lib/supabase-browser";
import type { ToastOptions } from "./toast";

type Preferences = {
  recurringEnabled: boolean;
  creditCardEnabled: boolean;
  creditCardDaysBefore: number;
  highUtilizationEnabled: boolean;
  digestEnabled: boolean;
  showAmounts: boolean;
  reminderDaysBefore: number;
  currency: string;
  timeZone: string;
};

const currencies = ["USD", "INR", "EUR", "GBP", "CAD", "AUD", "JPY", "AED"];
const detectedZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const fmt = (n: number, currency: string) =>
  new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: currency === "JPY" ? 0 : 0 }).format(n);

function vapidBytes(key: string) {
  const padded = `${key.replace(/-/g, "+").replace(/_/g, "/")}${"=".repeat((4 - (key.length % 4)) % 4)}`;
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
}

export default function NotificationSettings({
  connected,
  currency,
  say,
}: {
  connected: boolean;
  currency: string;
  say: (message: string, opts?: ToastOptions) => void;
}) {
  const [config, setConfig] = useState<{ available: boolean; publicKey: string | null; schedule: string }>({
    available: false,
    publicKey: null,
    schedule: "08:00 UTC daily",
  });
  const [preferences, setPreferences] = useState<Preferences>({
    recurringEnabled: true,
    creditCardEnabled: true,
    creditCardDaysBefore: 3,
    highUtilizationEnabled: true,
    digestEnabled: true,
    showAmounts: true,
    reminderDaysBefore: 1,
    currency,
    timeZone: detectedZone(),
  });
  const [supported, setSupported] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [deviceEndpoint, setDeviceEndpoint] = useState("");
  const [busy, setBusy] = useState("");
  const [previewKind, setPreviewKind] = useState<"card" | "bill" | "digest">("card");

  useEffect(() => {
    let active = true;
    fetch("/api/notifications/config", { cache: "no-store" })
      .then(response => response.json())
      .then(result => { if (active) setConfig(result); })
      .catch(() => {});
    Promise.resolve().then(() => {
      if (active) setSupported(typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window);
    });
    if (connected) {
      authHeaders()
        .then(headers => fetch("/api/notifications", { headers, cache: "no-store" }))
        .then(response => response.json())
        .then(async result => {
          if (!active || !result.preferences) return;
          setPreferences(prev => ({ ...prev, ...result.preferences }));
          const registration = await navigator.serviceWorker?.getRegistration("/");
          const subscription = await registration?.pushManager.getSubscription();
          if (active && subscription) {
            setDeviceEndpoint(subscription.endpoint);
            setSubscribed(Boolean(result.endpoints?.includes(subscription.endpoint)));
          }
        })
        .catch(() => {});
    }
    return () => { active = false; };
  }, [connected]);

  const update = (changes: Partial<Preferences>) => setPreferences(previous => ({ ...previous, ...changes }));

  async function enable() {
    if (!connected) return say("Sign in to Supabase before enabling notifications.");
    if (!config.available || !config.publicKey) return say("Add VAPID keys to Vercel and redeploy before enabling notifications.");
    if (!supported) return say("This browser does not support Web Push. On iPhone, install the app to your Home Screen first and open it there.");
    setBusy("enable");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Notifications were not allowed. Enable them in your browser or device settings and try again.");
      const registration = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      const subscription =
        (await registration.pushManager.getSubscription()) ||
        (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidBytes(config.publicKey!) }));
      const headers = await authHeaders();
      const response = await fetch("/api/notifications", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ subscription: subscription.toJSON(), currency: preferences.currency || currency, timeZone: detectedZone() }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this device.");
      setDeviceEndpoint(subscription.endpoint);
      setSubscribed(true);
      say("Notifications enabled on this device. Bill, credit card and daily digest reminders are active.", { kind: "success", title: "Push enabled" });
    } catch (error) {
      say(error instanceof Error ? error.message : "Could not enable notifications.");
    } finally {
      setBusy("");
    }
  }

  async function disable() {
    if (!connected || !deviceEndpoint) return;
    setBusy("disable");
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/notifications", {
        method: "DELETE",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: deviceEndpoint }),
      });
      if (!response.ok) throw new Error((await response.json()).error || "Could not remove this device.");
      const registration = await navigator.serviceWorker.getRegistration("/");
      await (await registration?.pushManager.getSubscription())?.unsubscribe();
      setDeviceEndpoint("");
      setSubscribed(false);
      say("Push notifications disabled on this device.");
    } catch (error) {
      say(error instanceof Error ? error.message : "Could not disable notifications.");
    } finally {
      setBusy("");
    }
  }

  async function save() {
    if (!connected) return say("Sign in to save your notification preferences.");
    setBusy("save");
    try {
      const headers = await authHeaders();
      const next = { ...preferences, timeZone: detectedZone() };
      const response = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (!response.ok) throw new Error((await response.json()).error || "Could not save preferences.");
      setPreferences(next);
      say("Notification preferences saved successfully.", { kind: "success", title: "Preferences saved" });
    } catch (error) {
      say(error instanceof Error ? error.message : "Could not save preferences.");
    } finally {
      setBusy("");
    }
  }

  async function testPush() {
    try {
      const registration = await navigator.serviceWorker.ready;
      const sampleAmt = preferences.showAmounts ? ` · ${fmt(preferences.currency === "INR" ? 12450 : 240, preferences.currency)} owed` : "";
      await registration.showNotification("Card due in 3d — Everyday card", {
        body: `Sample reminder${sampleAmt}. Your scheduled bill & card alerts arrive via the daily job.`,
        icon: "/icons/dailywise-192.png",
        badge: "/icons/dailywise-badge.png",
        tag: "dailywise-test",
        renotify: true,
        data: { url: "/?view=credit-cards" },
      } as NotificationOptions);
      say("Test push notification sent to your device.", { kind: "success", title: "Test sent" });
    } catch {
      say("Could not show a test notification. Check browser permissions.");
    }
  }

  function previewToast() {
    const sampleAmt = preferences.showAmounts ? ` · ${fmt(preferences.currency === "INR" ? 12450 : 240, preferences.currency)} owed` : "";
    if (previewKind === "card") {
      say(`Everyday credit card is due ${preferences.creditCardDaysBefore === 0 ? "today" : `in ${preferences.creditCardDaysBefore} day${preferences.creditCardDaysBefore === 1 ? "" : "s"}`}${sampleAmt}. Pay early to stay interest-free.`, {
        kind: "reminder",
        title: "Credit card reminder",
      });
    } else if (previewKind === "bill") {
      const billAmt = preferences.showAmounts ? ` · ${fmt(preferences.currency === "INR" ? 1499 : 120, preferences.currency)}` : "";
      say(`Internet & electricity is due ${preferences.reminderDaysBefore === 0 ? "today" : `in ${preferences.reminderDaysBefore} day${preferences.reminderDaysBefore === 1 ? "" : "s"}`}${billAmt} (Every month).`, {
        kind: "warning",
        title: "Upcoming bill",
      });
    } else {
      const digAmt = preferences.showAmounts ? `${fmt(preferences.currency === "INR" ? 1840 : 64, preferences.currency)} across ` : "";
      say(`${digAmt}3 expenses logged yesterday. Tap the bell icon anytime for your full summary.`, {
        kind: "info",
        title: "Daily spending recap",
      });
    }
  }

  const statusTitle = subscribed
    ? "This device is subscribed"
    : !supported
      ? "Web Push not supported in this browser"
      : !config.available
        ? "VAPID keys not configured"
        : connected
          ? "Notifications are off on this device"
          : "Sign in to set up push notifications";

  const previewCard = (() => {
    const c = preferences.currency;
    if (previewKind === "card") {
      const amt = preferences.showAmounts ? ` · ${fmt(c === "INR" ? 12450 : 240, c)} owed` : "";
      const d = preferences.creditCardDaysBefore;
      return {
        title: d === 0 ? "Card bill due today — Everyday card" : `Card due in ${d}d — Everyday card`,
        body: `Due ${d === 0 ? "today" : `in ${d} day${d === 1 ? "" : "s"}`}${amt} · 42% used. Pay before cut-off to protect your grace period.`,
        actions: ["Pay card", "Dismiss"],
      };
    }
    if (previewKind === "bill") {
      const amt = preferences.showAmounts ? ` · ${fmt(c === "INR" ? 1499 : 120, c)}` : "";
      const d = preferences.reminderDaysBefore;
      return {
        title: d === 0 ? "Due today — Internet & electricity" : `Upcoming bill in ${d}d — Internet & electricity`,
        body: `${d === 0 ? "Scheduled for today" : `Due in ${d} day${d === 1 ? "" : "s"}`}${amt} (Every month). Tap to record payment.`,
        actions: ["Mark paid", "Dismiss"],
      };
    }
    return {
      title: "Daily spending recap · dailywise",
      body: preferences.showAmounts
        ? `${fmt(c === "INR" ? 1840 : 64, c)} across 3 expenses yesterday. Tap for your breakdown.`
        : "3 expenses logged yesterday. Open dailywise to review.",
      actions: ["Review activity", "Dismiss"],
    };
  })();

  return (
    <section className="panel settings-panel notification-settings">
      <div className="settings-heading">
        <span className="settings-icon violet"><BellRing size={21} /></span>
        <div>
          <h2>Payment reminders &amp; daily updates</h2>
          <p>Smart alerts for credit cards, recurring bills and daily spending — in-app and via Web Push.</p>
        </div>
      </div>

      {/* Hero status banner */}
      <div className={`push-hero ${subscribed ? "live" : ""}`}>
        <span className="push-orb push-orb-a" /><span className="push-orb push-orb-b" />
        <span className="push-hero-icon"><BellRing size={23} /></span>
        <div className="push-hero-text">
          <span className={`push-pill ${subscribed ? "on" : ""}`}>{subscribed ? <Zap size={11} /> : null}{subscribed ? "Live on this device" : "Push channel"}</span>
          <strong>{statusTitle}</strong>
          <small>Daily job at {config.schedule} · {preferences.timeZone || detectedZone()} time zone</small>
        </div>
        <div className="push-hero-actions">
          <button type="button" className="push-ghost" onClick={previewToast}><Sparkles size={14} /> Preview toast</button>
          {subscribed ? (
            <>
              <button type="button" className="push-ghost" onClick={testPush}><Send size={14} /> Send test push</button>
              <button type="button" className="push-ghost danger" disabled={!!busy} onClick={disable}><X size={14} /> {busy === "disable" ? "Disabling..." : "Disable"}</button>
            </>
          ) : (
            <button type="button" className="push-enable" disabled={!connected || !supported || !config.available || !!busy} onClick={enable}>
              <BellRing size={15} /> {busy === "enable" ? "Enabling..." : "Enable push"}
            </button>
          )}
        </div>
      </div>

      {/* Grouped preference cards */}
      <div className="notif-section-label">Payment reminders</div>
      <div className="notification-options">
        <label className="notif-opt">
          <span className="notif-opt-icon card"><CreditCard size={16} /></span>
          <span>
            <strong>Credit card payment reminders</strong>
            <small>Advance, due-day and 1-day-overdue alerts whenever a card has an unpaid balance.</small>
          </span>
          <input type="checkbox" checked={preferences.creditCardEnabled} onChange={e => update({ creditCardEnabled: e.target.checked })} disabled={!connected} />
        </label>
        <label className="notif-opt notification-select-row">
          <span className="notif-opt-icon card"><CalendarClock size={16} /></span>
          <span>
            <strong>Card reminder lead time</strong>
            <small>Give yourself time to pay before the due date and keep your grace period.</small>
          </span>
          <select value={preferences.creditCardDaysBefore} onChange={e => update({ creditCardDaysBefore: Number(e.target.value) })} disabled={!connected || !preferences.creditCardEnabled}>
            <option value={0}>On due date only</option>
            <option value={1}>1 day before</option>
            <option value={3}>3 days before</option>
            <option value={5}>5 days before</option>
            <option value={7}>7 days before</option>
          </select>
        </label>
        <label className="notif-opt">
          <span className="notif-opt-icon util"><Gauge size={16} /></span>
          <span>
            <strong>High credit utilization alerts</strong>
            <small>Monthly heads-up when any credit card crosses 80% of its limit.</small>
          </span>
          <input type="checkbox" checked={preferences.highUtilizationEnabled} onChange={e => update({ highUtilizationEnabled: e.target.checked })} disabled={!connected || !preferences.creditCardEnabled} />
        </label>
        <label className="notif-opt">
          <span className="notif-opt-icon bill"><Repeat2 size={16} /></span>
          <span>
            <strong>Recurring payment reminders</strong>
            <small>Due day, 1 day overdue, and an advance reminder — weekly to yearly schedules.</small>
          </span>
          <input type="checkbox" checked={preferences.recurringEnabled} onChange={e => update({ recurringEnabled: e.target.checked })} disabled={!connected} />
        </label>
        <label className="notif-opt notification-select-row">
          <span className="notif-opt-icon bill"><Clock3 size={16} /></span>
          <span>
            <strong>Bill reminder lead time</strong>
            <small>You’ll also receive a due-day reminder if the bill is still unpaid.</small>
          </span>
          <select value={preferences.reminderDaysBefore} onChange={e => update({ reminderDaysBefore: Number(e.target.value) })} disabled={!connected || !preferences.recurringEnabled}>
            <option value={0}>On due date only</option>
            <option value={1}>1 day before</option>
            <option value={3}>3 days before</option>
            <option value={7}>7 days before</option>
          </select>
        </label>
      </div>

      <div className="notif-section-label">Digest &amp; privacy</div>
      <div className="notification-options">
        <label className="notif-opt">
          <span className="notif-opt-icon digest"><SunMedium size={16} /></span>
          <span>
            <strong>Daily expense recap</strong>
            <small>Previous day’s recorded expenses (or a no-spend cheer), delivered once daily.</small>
          </span>
          <input type="checkbox" checked={preferences.digestEnabled} onChange={e => update({ digestEnabled: e.target.checked })} disabled={!connected} />
        </label>
        <label className="notif-opt">
          <span className="notif-opt-icon privacy"><EyeOff size={16} /></span>
          <span>
            <strong>Show amounts in notifications</strong>
            <small>Turn off to hide balances and spending figures on your lock screen.</small>
          </span>
          <input type="checkbox" checked={preferences.showAmounts} onChange={e => update({ showAmounts: e.target.checked })} disabled={!connected} />
        </label>
        <label className="notif-opt notification-select-row">
          <span className="notif-opt-icon privacy"><Coins size={16} /></span>
          <span>
            <strong>Notification currency</strong>
            <small>Formats amounts inside reminders; does not convert your records.</small>
          </span>
          <select value={preferences.currency} onChange={e => update({ currency: e.target.value })} disabled={!connected}>
            {currencies.map(code => <option key={code} value={code}>{code}</option>)}
          </select>
        </label>
      </div>

      <div className="notif-save-row">
        <button type="button" className="primary-btn notification-save" onClick={save} disabled={!connected || !!busy}>
          <Check size={15} /> {busy === "save" ? "Saving..." : "Save reminder preferences"}
        </button>
        {!connected && <small className="notif-save-hint">In-app reminders work in Demo Mode; sign in to save push settings.</small>}
      </div>

      {/* Live stylish OS-style notification preview */}
      <div className="notif-preview-wrap">
        <div className="notif-preview-head">
          <div>
            <strong>Live notification preview</strong>
            <small>Updates as you adjust lead time, currency and lock-screen privacy.</small>
          </div>
          <div className="notif-preview-tabs" role="tablist" aria-label="Preview notification type">
            <button type="button" role="tab" aria-selected={previewKind === "card"} className={previewKind === "card" ? "on" : ""} onClick={() => setPreviewKind("card")}>Card</button>
            <button type="button" role="tab" aria-selected={previewKind === "bill"} className={previewKind === "bill" ? "on" : ""} onClick={() => setPreviewKind("bill")}>Bill</button>
            <button type="button" role="tab" aria-selected={previewKind === "digest"} className={previewKind === "digest" ? "on" : ""} onClick={() => setPreviewKind("digest")}>Digest</button>
          </div>
        </div>
        <div className="notif-lockscreen">
          <div className="notif-os-card">
            <span className="notif-os-appicon" aria-hidden>✦</span>
            <div className="notif-os-body">
              <div className="notif-os-meta">
                <span>DAILYWISE</span>
                <span>now</span>
              </div>
              <strong>{previewCard.title}</strong>
              <p>{previewCard.body}</p>
              <div className="notif-os-actions">
                {previewCard.actions.map(label => <span key={label}>{label}</span>)}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="push-facts">
        <span><Smartphone size={14} /><div><strong>Per-device opt-in</strong><small>Enable push separately on each phone or computer.</small></div></span>
        <span><CreditCard size={14} /><div><strong>Cards &amp; bills covered</strong><small>Never miss a credit card due date or recurring bill.</small></div></span>
        <span><Coins size={14} /><div><strong>Lock-screen privacy</strong><small>Hide financial figures from notifications any time.</small></div></span>
      </div>
      <div className="notification-foot">
        <ShieldCheck size={16} />
        <span>Permission is requested only when you press Enable. On iPhone/iPad (iOS 16.4+), add this PWA to your Home Screen and open it there before enabling push. Delivery requires HTTPS, VAPID setup, an active subscription and the production Vercel cron; no payment data ever leaves your account.</span>
      </div>
    </section>
  );
}
