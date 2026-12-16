"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, BellRing, Check, Cloud, Gem, Goal, HandCoins, Layers, LogIn, Mail, PiggyBank, Repeat2, ShieldCheck, Sparkles, TrendingUp, Wallet } from "lucide-react";
import { PENDING_JARS_KEY } from "@/lib/finance";
import { getSupabase } from "@/lib/supabase-browser";

type Props = { configured: boolean; onDemo: () => void; say: (message: string) => void };

const highlights = [
  { icon: Wallet, title: "Flexible budgeting", text: "6-Jars method or simple tracking" },
  { icon: Repeat2, title: "Any schedule", text: "Weekly to yearly recurring payments" },
  { icon: Gem, title: "Investments & chits", text: "Live quotes and chit intelligence" },
  { icon: BellRing, title: "Smart reminders", text: "Push alerts before every due date" },
  { icon: Goal, title: "Goals & budgets", text: "Fund what matters from each jar" },
  { icon: HandCoins, title: "Loans & cards", text: "Track lending, borrowing and credit" },
];

export default function Landing({ configured, onDemo, say }: Props) {
  const [mode, setMode] = useState<"signin" | "signup" | "forgot">("signin");
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [useJarsChoice, setUseJarsChoice] = useState(true);
  const [working, setWorking] = useState(false);
  const [hint, setHint] = useState("");

  const rememberJarsChoice = () => {
    try { localStorage.setItem(PENDING_JARS_KEY, useJarsChoice ? "yes" : "no"); } catch { /* ignore */ }
  };

  async function submit() {
    const supabase = getSupabase();
    if (!supabase) return say("Sign-in is not available right now — continue with the demo instead.");
    if (!address.includes("@") || password.length < 6) return say("Enter a valid email and password (at least 6 characters).");
    setWorking(true); setHint("");
    try {
      if (mode === "signup") rememberJarsChoice();
      const result = mode === "signup"
        ? await supabase.auth.signUp({ email: address.trim(), password, options: { emailRedirectTo: window.location.origin, data: { use_jars: useJarsChoice } } })
        : await supabase.auth.signInWithPassword({ email: address.trim(), password });
      if (result.error) throw result.error;
      setPassword("");
      if (mode === "signup" && !result.data.session) setHint("Account created. Check your inbox for a confirmation link, then sign in.");
      else say("Signed in. Your workspace is loading.");
    } catch (error) { say(error instanceof Error ? error.message : "Authentication failed."); }
    finally { setWorking(false); }
  }
  async function googleSignIn() {
    const supabase = getSupabase();
    if (!supabase) return say("Sign-in is not available right now — continue with the demo instead.");
    setWorking(true);
    try {
      if (mode === "signup") rememberJarsChoice();
      const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
      if (error) throw error;
    } catch (error) { say(error instanceof Error ? error.message : "Could not sign in with Google. Please try again."); setWorking(false); }
  }
  async function requestReset() {
    const supabase = getSupabase();
    if (!supabase || !address.includes("@")) return say("Enter your account email address first.");
    setWorking(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(address.trim(), { redirectTo: `${window.location.origin}/?recovery=1` });
      if (error) throw error;
      setHint("If that email has a password account, a recovery link is on its way. Open it on this device.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not send a recovery link."); }
    finally { setWorking(false); }
  }

  return (
    <div className="landing">
      <div className="landing-orb landing-orb-one" /><div className="landing-orb landing-orb-two" /><div className="landing-orb landing-orb-three" />
      <section className="landing-story">
        <div className="landing-brand"><span className="brand-mark"><span>✦</span></span><span className="brand-name">daily<span>wise</span><small>YOUR MONEY, MADE SIMPLE</small></span></div>
        <h1>Every rupee,<br />beautifully <em>accounted for.</em></h1>
        <p className="landing-lede">Accounts, budgets, goals, investments, chit funds, recurring bills, and optional 6-jars budgeting — one calm, private workspace built around you.</p>
        <div className="landing-highlights">{highlights.map(({ icon: Icon, title, text }) => <div key={title}><span><Icon size={16} /></span><div><strong>{title}</strong><small>{text}</small></div></div>)}</div>
        <div className="landing-assurance"><span><ShieldCheck size={14} /> Private &amp; encrypted</span><span><Cloud size={14} /> Access on any device</span><span><TrendingUp size={14} /> PWA · installable</span></div>
      </section>
      <section className="landing-access">
        <div className="landing-card">
          <div className="landing-card-head"><span className="landing-spark"><Sparkles size={17} /></span><h2>Welcome</h2><p>{configured ? "Sign in to your workspace, create an account, or look around with demo data." : "Explore the full app with demo data — no account needed."}</p></div>
          {configured && <>
            {mode !== "forgot" && <div className="auth-tabs landing-tabs"><button className={mode === "signin" ? "active" : ""} onClick={() => { setMode("signin"); setHint(""); }}>Sign in</button><button className={mode === "signup" ? "active" : ""} onClick={() => { setMode("signup"); setHint(""); }}>Create account</button></div>}
            {mode === "forgot" && <button className="auth-back" onClick={() => { setMode("signin"); setHint(""); }}><ArrowLeft size={14} /> Back to sign in</button>}
            <label className="form-field"><span>Email address</span><input type="email" autoComplete="email" placeholder="you@example.com" value={address} onChange={event => setAddress(event.target.value)} /></label>
            {mode !== "forgot" && <label className="form-field"><span>Password</span><input type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} placeholder="At least 6 characters" value={password} onChange={event => setPassword(event.target.value)} onKeyDown={event => { if (event.key === "Enter") void submit(); }} /></label>}
            {mode === "signup" && (
              <div className="jars-opt-block">
                <span className="jars-opt-label">How would you like to budget?</span>
                <div className="jars-opt-grid" role="radiogroup" aria-label="6-Jars budgeting method">
                  <button type="button" role="radio" aria-checked={useJarsChoice} className={`jars-opt-card ${useJarsChoice ? "on" : ""}`} onClick={() => setUseJarsChoice(true)}>
                    <span className="jars-opt-icon"><Layers size={15} /></span>
                    <strong>6-Jars method</strong>
                    <small>Split income into 6 purpose-based jars</small>
                  </button>
                  <button type="button" role="radio" aria-checked={!useJarsChoice} className={`jars-opt-card ${!useJarsChoice ? "on" : ""}`} onClick={() => setUseJarsChoice(false)}>
                    <span className="jars-opt-icon"><Wallet size={15} /></span>
                    <strong>Simple tracking</strong>
                    <small>Track accounts &amp; budgets without jars</small>
                  </button>
                </div>
                <small className="jars-opt-hint">You can switch this anytime in Settings.</small>
              </div>
            )}
            {mode === "forgot"
              ? <button className="primary-btn auth-submit" disabled={working} onClick={requestReset}><Mail size={16} /> {working ? "Sending..." : "Email me a reset link"}</button>
              : <button className="primary-btn auth-submit" disabled={working} onClick={submit}><LogIn size={16} /> {working ? "Please wait..." : mode === "signup" ? "Create account" : "Sign in"}</button>}
            {mode === "signin" && <button className="auth-text-link" onClick={() => { setMode("forgot"); setHint(""); }}>Forgot password?</button>}
            {mode !== "forgot" && <><div className="auth-divider"><span>or continue with</span></div><button className="google-signin" disabled={working} onClick={googleSignIn}><span className="google-mark">G</span> Continue with Google</button></>}
            {hint && <p className="auth-hint"><Check size={15} /> {hint}</p>}
          </>}
          {!configured && <p className="landing-note"><Cloud size={15} /> Sign-in isn’t available in this preview, but the complete app is ready to explore.</p>}
          <button className="landing-demo" onClick={onDemo}>
            <span className="landing-demo-icon"><PiggyBank size={19} /></span>
            <span><strong>Continue with demo data</strong><small>Full app · sample records · saved only in this browser</small></span>
            <ArrowRight size={17} />
          </button>
        </div>
        <p className="landing-foot">Demo data stays in this browser. Your account records are private to you and never shared.</p>
      </section>
    </div>
  );
}
