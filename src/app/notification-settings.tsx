"use client";

import { useEffect, useState } from "react";
import { BellRing, Check, Clock3, Coins, Send, ShieldCheck, Smartphone, X, Zap } from "lucide-react";
import { authHeaders } from "@/lib/supabase-browser";

type Preferences = { recurringEnabled: boolean; digestEnabled: boolean; showAmounts: boolean; reminderDaysBefore: number; currency: string; timeZone: string };
const currencies = ["USD", "INR", "EUR", "GBP", "CAD", "AUD", "JPY", "AED"];
const detectedZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
function vapidBytes(key: string) {
  const padded = `${key.replace(/-/g, "+").replace(/_/g, "/")}${"=".repeat((4 - key.length % 4) % 4)}`;
  return Uint8Array.from(atob(padded), character => character.charCodeAt(0));
}
export default function NotificationSettings({ connected, currency, say }: { connected: boolean; currency: string; say: (message: string) => void }) {
  const [config, setConfig] = useState<{ available: boolean; publicKey: string | null; schedule: string }>({ available: false, publicKey: null, schedule: "08:00 UTC daily" });
  const [preferences, setPreferences] = useState<Preferences>({ recurringEnabled: true, digestEnabled: true, showAmounts: true, reminderDaysBefore: 1, currency, timeZone: detectedZone() });
  const [supported, setSupported] = useState(true);
  const [subscribed, setSubscribed] = useState(false);
  const [deviceEndpoint, setDeviceEndpoint] = useState("");
  const [busy, setBusy] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/notifications/config", { cache: "no-store" }).then(response => response.json()).then(result => { if (active) setConfig(result); }).catch(() => {});
    Promise.resolve().then(() => { if (active) setSupported(typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window); });
    if (connected) {
      authHeaders().then(headers => fetch("/api/notifications", { headers, cache: "no-store" })).then(response => response.json()).then(async result => {
        if (!active || !result.preferences) return;
        setPreferences(result.preferences);
        const registration = await navigator.serviceWorker?.getRegistration("/");
        const subscription = await registration?.pushManager.getSubscription();
        if (active && subscription) { setDeviceEndpoint(subscription.endpoint); setSubscribed(Boolean(result.endpoints?.includes(subscription.endpoint))); }
      }).catch(() => {});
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
      const subscription = await registration.pushManager.getSubscription() || await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: vapidBytes(config.publicKey!) });
      const headers = await authHeaders();
      const response = await fetch("/api/notifications", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ subscription: subscription.toJSON(), currency: preferences.currency || currency, timeZone: detectedZone() }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save this device.");
      setDeviceEndpoint(subscription.endpoint); setSubscribed(true); say("Notifications enabled on this device. Reminders and daily digests are scheduled.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not enable notifications."); }
    finally { setBusy(""); }
  }
  async function disable() {
    if (!connected || !deviceEndpoint) return;
    setBusy("disable");
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/notifications", { method: "DELETE", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: deviceEndpoint }) });
      if (!response.ok) throw new Error((await response.json()).error || "Could not remove this device.");
      const registration = await navigator.serviceWorker.getRegistration("/");
      await (await registration?.pushManager.getSubscription())?.unsubscribe();
      setDeviceEndpoint(""); setSubscribed(false); say("Push notifications disabled on this device.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not disable notifications."); }
    finally { setBusy(""); }
  }
  async function save() {
    if (!connected) return say("Sign in to save your notification preferences.");
    setBusy("save");
    try {
      const headers = await authHeaders();
      const next = { ...preferences, timeZone: detectedZone() };
      const response = await fetch("/api/notifications", { method: "PATCH", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify(next) });
      if (!response.ok) throw new Error((await response.json()).error || "Could not save preferences.");
      setPreferences(next); say("Notification preferences saved.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not save preferences."); }
    finally { setBusy(""); }
  }
  async function test() {
    try {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification("dailywise notifications are ready", { body: "This is a local test. Your scheduled reminders will be sent by the daily Vercel job.", icon: "/icons/dailywise-192.png", data: { url: "/?view=recurring" } });
    } catch { say("Could not show a test notification. Check browser permissions."); }
  }
  const statusTitle = subscribed ? "This device is subscribed" : !supported ? "Web Push not supported in this browser" : !config.available ? "VAPID keys not configured" : connected ? "Notifications are off on this device" : "Sign in to set up notifications";
  return <section className="panel settings-panel notification-settings">
    <div className="settings-heading"><span className="settings-icon violet"><BellRing size={21} /></span><div><h2>Payment reminders & daily updates</h2><p>Opt in to Web Push on each phone or computer.</p></div></div>
    <div className={`push-hero ${subscribed ? "live" : ""}`}>
      <span className="push-orb push-orb-a" /><span className="push-orb push-orb-b" />
      <span className="push-hero-icon"><BellRing size={23} /></span>
      <div className="push-hero-text">
        <span className={`push-pill ${subscribed ? "on" : ""}`}>{subscribed ? <Zap size={11} /> : null}{subscribed ? "Live on this device" : "Push channel"}</span>
        <strong>{statusTitle}</strong>
        <small>Daily job at {config.schedule} · {preferences.timeZone || detectedZone()} time zone</small>
      </div>
      <div className="push-hero-actions">
        {subscribed ? <>
          <button className="push-ghost" onClick={test}><Send size={15} /> Send test</button>
          <button className="push-ghost danger" disabled={!!busy} onClick={disable}><X size={15} /> {busy === "disable" ? "Disabling..." : "Disable"}</button>
        </> : <button className="push-enable" disabled={!connected || !supported || !config.available || !!busy} onClick={enable}><BellRing size={16} /> {busy === "enable" ? "Enabling..." : "Enable notifications"}</button>}
      </div>
    </div>
    <div className="notification-options">
      <label><span><strong>Recurring payment reminders</strong><small>Due day, one day overdue, and an optional advance reminder — for every schedule, weekly to yearly.</small></span><input type="checkbox" checked={preferences.recurringEnabled} onChange={event => update({ recurringEnabled: event.target.checked })} disabled={!connected} /></label>
      <label className="notification-select-row"><span><strong>Remind me before the due date</strong><small>You’ll also get a due-day reminder if the payment is still unpaid.</small></span><select value={preferences.reminderDaysBefore} onChange={event => update({ reminderDaysBefore: Number(event.target.value) })} disabled={!connected || !preferences.recurringEnabled}><option value={0}>On due date only</option><option value={1}>1 day before</option><option value={3}>3 days before</option><option value={7}>7 days before</option></select></label>
      <label><span><strong>Daily expense update</strong><small>Previous day’s recorded expenses, delivered at the daily job time.</small></span><input type="checkbox" checked={preferences.digestEnabled} onChange={event => update({ digestEnabled: event.target.checked })} disabled={!connected} /></label>
      <label><span><strong>Show amounts in notifications</strong><small>Turn off to hide financial amounts on the lock screen.</small></span><input type="checkbox" checked={preferences.showAmounts} onChange={event => update({ showAmounts: event.target.checked })} disabled={!connected} /></label>
      <label className="notification-select-row"><span><strong>Notification currency</strong><small>Formats amounts in reminders; it doesn’t convert your records.</small></span><select value={preferences.currency} onChange={event => update({ currency: event.target.value })} disabled={!connected}>{currencies.map(code => <option key={code} value={code}>{code}</option>)}</select></label>
    </div>
    <button className="outline-btn notification-save" onClick={save} disabled={!connected || !!busy}><Check size={15} /> {busy === "save" ? "Saving..." : "Save reminder preferences"}</button>
    <div className="push-facts">
      <span><Smartphone size={14} /><div><strong>Every device, its own opt-in</strong><small>Enable push separately on your phone and computer.</small></div></span>
      <span><Clock3 size={14} /><div><strong>Sent once a day</strong><small>The Vercel cron delivers due-day, advance and digest alerts.</small></div></span>
      <span><Coins size={14} /><div><strong>Amounts optional</strong><small>Hide figures from the lock screen any time.</small></div></span>
    </div>
    <div className="notification-foot"><ShieldCheck size={16} /><span>Permission is requested only when you press Enable. On iPhone/iPad (iOS 16.4+), add this PWA to the Home Screen and open it there before enabling push. Delivery requires HTTPS, VAPID setup, a working subscription and the production Vercel cron; no payment data ever leaves your account.</span></div>
  </section>;
}
