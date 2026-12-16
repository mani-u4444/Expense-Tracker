"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Check, ExternalLink, KeyRound, Layers, LockKeyhole, LogIn, Mail, RefreshCw, ShieldCheck, Trash2, UserCheck, Wallet } from "lucide-react";
import { PENDING_JARS_KEY } from "@/lib/finance";
import { authHeaders, getSupabase } from "@/lib/supabase-browser";

type Props = { configured: boolean; connected: boolean; email?: string; recoveryMode?: boolean; onRecoveryComplete?: () => void; signOut: () => Promise<void>; say: (message: string) => void };
export function SupabaseAccountPanel({ configured, connected, email, recoveryMode = false, onRecoveryComplete, signOut, say }: Props) {
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [useJarsChoice, setUseJarsChoice] = useState(true);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [changingPassword, setChangingPassword] = useState(false);
  const [working, setWorking] = useState(false);
  const [hint, setHint] = useState("");
  const [googleLinked, setGoogleLinked] = useState(false);
  useEffect(() => {
    if (!connected) return;
    let active = true;
    getSupabase()?.auth.getUserIdentities().then(({ data }) => { if (active) setGoogleLinked(Boolean(data?.identities?.some(identity => identity.provider === "google"))); }).catch(() => {});
    return () => { active = false; };
  }, [connected]);
  const rememberJarsChoice = () => {
    try { localStorage.setItem(PENDING_JARS_KEY, useJarsChoice ? "yes" : "no"); } catch { /* ignore */ }
  };
  async function submit() {
    const supabase = getSupabase();
    if (!supabase) return say("Sign-in is not available in this environment.");
    if (!address.includes("@") || password.length < 6) return say("Enter a valid email and password (at least 6 characters).");
    setWorking(true); setHint("");
    try {
      if (mode === "signup") rememberJarsChoice();
      const result = mode === "signup"
        ? await supabase.auth.signUp({ email: address.trim(), password, options: { emailRedirectTo: window.location.origin, data: { use_jars: useJarsChoice } } })
        : await supabase.auth.signInWithPassword({ email: address.trim(), password });
      if (result.error) throw result.error;
      setPassword("");
      if (mode === "signup" && !result.data.session) setHint("Check your inbox for a confirmation link, then sign in.");
      else say("Signed in. Your workspace is loading.");
    } catch (error) { say(error instanceof Error ? error.message : "Authentication failed."); }
    finally { setWorking(false); }
  }
  async function googleSignIn() {
    const supabase = getSupabase();
    if (!supabase) return say("Sign-in is not available in this environment.");
    setWorking(true);
    try {
      if (mode === "signup") rememberJarsChoice();
      const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
      if (error) throw error;
    } catch (error) { say(error instanceof Error ? error.message : "Could not sign in with Google. Please try again."); setWorking(false); }
  }
  async function linkGoogle() {
    const supabase = getSupabase();
    if (!supabase) return;
    setWorking(true);
    try {
      const { error } = await supabase.auth.linkIdentity({ provider: "google", options: { redirectTo: window.location.origin } });
      if (error) throw error;
    } catch (error) { say(error instanceof Error ? error.message : "Could not link your Google account right now."); setWorking(false); }
  }
  async function requestReset() {
    const supabase = getSupabase();
    if (!supabase || !address.includes("@")) return say("Enter your account email address first.");
    setWorking(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(address.trim(), { redirectTo: `${window.location.origin}/?recovery=1` });
      if (error) throw error;
      setHint("If that email has a password account, a recovery link has been sent. Open it on this device, then set a new password in Settings.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not send a recovery link."); }
    finally { setWorking(false); }
  }
  async function updatePassword() {
    const supabase = getSupabase();
    if (!supabase || newPassword.length < 8 || newPassword !== confirmPassword) return say("Enter a new password of at least 8 characters and confirm it exactly.");
    setWorking(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword(""); setConfirmPassword(""); setChangingPassword(false); onRecoveryComplete?.();
      say("Password updated. You can use it for future email sign-ins.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not update your password."); }
    finally { setWorking(false); }
  }
  return <section className="panel settings-panel"><div className="settings-heading"><span className="settings-icon"><UserCheck size={21} /></span><div><h2>Account &amp; security</h2><p>Manage your sign-in method, password, and active session.</p></div></div><div className="connection-box"><span className={`connection-indicator ${connected ? "on" : ""}`} /><div><strong>{connected ? "Signed in" : configured ? "Not signed in" : "Demo workspace"}</strong><small>{connected ? `${email || "Personal account"} · Private workspace` : configured ? "Sign in on your phone and browser to access your workspace." : "Account sign-in is not enabled in this environment."}</small></div></div>
    {(recoveryMode || changingPassword) && configured ? <div className="auth-form"><div className="auth-reset-heading"><KeyRound size={17} /><strong>{recoveryMode ? "Set your new password" : "Change password"}</strong></div><p className="form-hint">{recoveryMode ? "Your recovery link signed you in temporarily. Choose a fresh password below." : "Choose a new password for email sign-in."}</p><label className="form-field"><span>New password</span><input type="password" autoComplete="new-password" placeholder="At least 8 characters" value={newPassword} onChange={event => setNewPassword(event.target.value)} /></label><label className="form-field"><span>Confirm new password</span><input type="password" autoComplete="new-password" placeholder="Repeat your password" value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} onKeyDown={event => { if (event.key === "Enter") void updatePassword(); }} /></label><button className="primary-btn auth-submit" onClick={updatePassword} disabled={working}>{working ? "Updating..." : "Update password"}</button>{!recoveryMode && <button className="auth-text-link" onClick={() => setChangingPassword(false)}>Cancel</button>}</div>
    : connected ? <div className="auth-connected-actions">{googleLinked ? <span className="google-linked"><Check size={14} /> Google linked</span> : <button className="outline-btn" disabled={working} onClick={linkGoogle}><span className="google-mark">G</span> Link Google account</button>}<button className="outline-btn" onClick={() => setChangingPassword(true)}><KeyRound size={15} /> Change password</button><button className="outline-btn" onClick={signOut}>Sign out</button><p>Link your Google account for faster sign-in, or update your password anytime.</p></div>
    : configured ? <div className="auth-form">{mode !== "forgot" && <div className="auth-tabs"><button className={mode === "signin" ? "active" : ""} onClick={() => { setMode("signin"); setHint(""); }}>Sign in</button><button className={mode === "signup" ? "active" : ""} onClick={() => { setMode("signup"); setHint(""); }}>Create account</button></div>}{mode === "forgot" && <button className="auth-back" onClick={() => { setMode("signin"); setHint(""); }}><ArrowLeft size={14} /> Back to sign in</button>}<label className="form-field"><span>Email address</span><input type="email" autoComplete="email" placeholder="you@example.com" value={address} onChange={event => setAddress(event.target.value)} /></label>{mode !== "forgot" && <label className="form-field"><span>Password</span><input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} placeholder="At least 6 characters" value={password} onChange={event => setPassword(event.target.value)} onKeyDown={event => { if (event.key === "Enter") void submit(); }} /></label>}{mode === "signup" && <div className="jars-opt-block"><span className="jars-opt-label">How would you like to budget?</span><div className="jars-opt-grid" role="radiogroup" aria-label="6-Jars budgeting method"><button type="button" role="radio" aria-checked={useJarsChoice} className={`jars-opt-card ${useJarsChoice ? "on" : ""}`} onClick={() => setUseJarsChoice(true)}><span className="jars-opt-icon"><Layers size={15} /></span><strong>6-Jars method</strong><small>Split income into 6 purpose-based jars</small></button><button type="button" role="radio" aria-checked={!useJarsChoice} className={`jars-opt-card ${!useJarsChoice ? "on" : ""}`} onClick={() => setUseJarsChoice(false)}><span className="jars-opt-icon"><Wallet size={15} /></span><strong>Simple tracking</strong><small>Track accounts &amp; budgets without jars</small></button></div><small className="jars-opt-hint">You can switch this anytime in Settings.</small></div>}{mode === "forgot" ? <button className="primary-btn auth-submit" disabled={working} onClick={requestReset}><Mail size={16} /> {working ? "Sending..." : "Email me a reset link"}</button> : <button className="primary-btn auth-submit" disabled={working} onClick={submit}><LogIn size={16} /> {working ? "Please wait..." : mode === "signup" ? "Create account" : "Sign in"}</button>}{mode === "signin" && <button className="auth-text-link" onClick={() => { setMode("forgot"); setHint(""); }}>Forgot password?</button>}{mode !== "forgot" && <><div className="auth-divider"><span>or continue with</span></div><button className="google-signin" disabled={working} onClick={googleSignIn}><span className="google-mark">G</span> Continue with Google</button></>}{hint && <p className="auth-hint"><Check size={15} /> {hint}</p>}</div>
    : <div className="setup-help"><strong>Demo mode active</strong><span>You are exploring dailywise with sample data saved locally in this browser. Account sign-in is unavailable in this preview.</span></div>}</section>;
}

export function QuoteKeysPanel({ connected, say }: Pick<Props, "connected" | "say">) {
  const [status, setStatus] = useState<Record<string, string>>({});
  const [keys, setKeys] = useState<Record<string, string>>({ finnhub: "", twelvedata: "" });
  const [busy, setBusy] = useState("");
  useEffect(() => {
    if (!connected) return;
    let active = true;
    authHeaders().then(headers => fetch("/api/keys", { headers, cache: "no-store" })).then(r => r.json()).then(result => { if (active && result.providers) setStatus(result.providers); }).catch(() => {});
    return () => { active = false; };
  }, [connected]);
  async function change(provider: "finnhub" | "twelvedata", remove = false) {
    if (!connected) return say("Sign in to save an API key securely.");
    if (!remove && !keys[provider].trim()) return say("Enter an API key first.");
    setBusy(provider);
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/keys", { method: remove ? "DELETE" : "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ provider, key: keys[provider] }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not save API key.");
      setStatus(result.providers); setKeys(current => ({ ...current, [provider]: "" })); say(remove ? "API key removed." : "API key encrypted and saved.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not update API key."); }
    finally { setBusy(""); }
  }
  return <section className="panel settings-panel quotes-settings"><div className="settings-heading"><span className="settings-icon violet"><KeyRound size={21} /></span><div><h2>Live market price APIs</h2><p>Use free data sources and your own free-tier keys.</p></div></div><div className="provider-info"><div><ShieldCheck size={17} /><span><strong>Gold-API.com</strong><small>Gold, silver, BTC and ETH · free, no key · spot prices</small></span><b>READY</b></div><div><ShieldCheck size={17} /><span><strong>MFAPI.in</strong><small>Indian mutual funds · free, no key · latest published NAV</small></span><b>READY</b></div></div>{([{"id":"finnhub","name":"Finnhub","url":"https://finnhub.io/register","help":"Stocks & ETFs · free-tier quote endpoint"},{"id":"twelvedata","name":"Twelve Data","url":"https://twelvedata.com/pricing","help":"Stocks, ETFs & more · free-tier latest price"}] as const).map(provider => <div className="provider-key" key={provider.id}><div className="provider-key-head"><div><strong>{provider.name}</strong><small>{provider.help}</small></div><span className={status[provider.id] === "saved" || status[provider.id] === "vercel" ? "key-status active" : "key-status"}>{status[provider.id] === "saved" ? "Encrypted key saved" : status[provider.id] === "vercel" ? "Default key active" : "Key needed"}</span></div><div className="provider-key-form"><input type="password" autoComplete="off" placeholder={status[provider.id] === "saved" ? "Enter a new key to replace saved key" : "Paste your free API key"} value={keys[provider.id]} onChange={e => setKeys(current => ({ ...current, [provider.id]: e.target.value }))} disabled={!connected} /><button className="outline-btn" disabled={!connected || !!busy} onClick={() => change(provider.id)}>{busy === provider.id ? "Saving..." : "Save key"}</button>{status[provider.id] === "saved" && <button title="Delete saved key" className="key-remove" onClick={() => change(provider.id, true)} disabled={!!busy}><Trash2 size={16} /></button>}</div><a href={provider.url} target="_blank" rel="noopener noreferrer">Get a free {provider.name} key <ExternalLink size={12} /></a></div>)}<div className="keys-note"><LockKeyhole size={16} /><span>Keys are encrypted securely before storage and never appear in exports or quote responses. Free plans and exchange delays vary by provider.</span></div>{connected && <button className="subtle-link" onClick={async () => { try { const headers = await authHeaders(); const r = await fetch("/api/keys", { headers, cache: "no-store" }); setStatus((await r.json()).providers || {}); } catch {} }}><RefreshCw size={14} /> Check key status</button>}</section>;
}
