"use client";

import "./new-features.css";
import { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { authHeaders } from "@/lib/supabase-browser";

type Status = { configured: boolean; unreadable?: boolean; hint?: string; model?: string; share?: boolean; encryptionReady?: boolean };
const MODELS = ["gpt-4o-mini", "gpt-4.1-mini", "gpt-5-mini", "gpt-4o", "gpt-4.1", "gpt-5"];

export default function AssistantSettings({ connected, say }: { connected: boolean; say: (message: string) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [key, setKey] = useState("");
  const [model, setModel] = useState("gpt-4o-mini");
  const [share, setShare] = useState(true);
  const [busy, setBusy] = useState(false);

  async function call(method: "GET" | "PUT" | "DELETE", body?: unknown) {
    const headers = await authHeaders();
    const response = await fetch("/api/assistant", { method, headers: body ? { ...headers, "Content-Type": "application/json" } : headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Could not update the assistant.");
    return result as Status;
  }
  useEffect(() => {
    if (!connected) return;
    let active = true;
    call("GET").then(result => { if (!active) return; setStatus(result); setModel(result.model || "gpt-4o-mini"); setShare(result.share !== false); }).catch(() => undefined);
    return () => { active = false; };
  }, [connected]);

  async function save(removeKey = false) {
    if (!connected) return say("Sign in to save an API key securely.");
    if (!removeKey && !status?.configured && !key.trim()) return say("Enter your OpenAI API key first.");
    setBusy(true);
    try {
      const result = removeKey ? await call("DELETE") : await call("PUT", { apiKey: key, model, share });
      setStatus(current => ({ ...(current ?? { configured: false }), ...result, unreadable: false }));
      if (!removeKey) { setModel(result.model || model); setShare(result.share !== false); }
      setKey("");
      window.dispatchEvent(new Event("assistant-config-changed"));
      say(removeKey ? "OpenAI key removed." : key.trim() ? "OpenAI key verified, encrypted and saved." : "Assistant settings saved.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not update the assistant."); }
    finally { setBusy(false); }
  }

  const active = !!status?.configured && !status.unreadable;
  return <section className="panel settings-panel" id="assistant-settings">
    <div className="settings-heading"><span className="settings-icon violet"><Bot size={21} /></span><div><h2>AI assistant (ChatGPT)</h2><p>Use your own OpenAI key to ask about your money and the app from Home.</p></div></div>
    {!connected ? <p className="nf-note" style={{ marginTop: 12 }}>Sign in to your workspace to connect an OpenAI key. It is stored encrypted in your private Supabase workspace.</p> : <div className="provider-key" style={{ marginTop: 12 }}>
      <div className="provider-key-head"><div><strong>OpenAI API key</strong><small>Create one at platform.openai.com/api-keys. It is checked with OpenAI, then encrypted on the server and never sent back to the browser.</small></div><span className={active ? "key-status active" : "key-status"}>{status?.unreadable ? "Re-enter key" : active ? `Encrypted key saved${status?.hint ? ` · ${status.hint}` : ""}` : "Key needed"}</span></div>
      {status && status.encryptionReady === false && <p className="ai-error" role="alert">API_KEY_ENCRYPTION_SECRET is not set (or is shorter than 24 characters) on this deployment, so keys cannot be saved yet.</p>}
      <div className="provider-key-form"><input type="password" autoComplete="off" spellCheck={false} placeholder={active ? "Enter a new key to replace the saved key" : "sk-…"} value={key} onChange={e => setKey(e.target.value)} /></div>
      <div className="form-row" style={{ marginTop: 10 }}><label className="form-field"><span>Model</span><input list="assistant-models" value={model} onChange={e => setModel(e.target.value)} /><datalist id="assistant-models">{MODELS.map(m => <option key={m} value={m} />)}</datalist></label></div>
      <div className="settings-field"><div><strong>Let the assistant see my finances</strong><small>When you ask a question, a summary of your balances, jars, budgets, goals, chits and recent transactions is sent to OpenAI. Turn off for general answers only.</small></div><button className={`toggle ${share ? "toggled" : ""}`} aria-label="Let the assistant see my finances" aria-pressed={share} onClick={() => setShare(!share)}><span /></button></div>
      <div className="ai-keyrow"><button className="primary-btn" disabled={busy} onClick={() => void save()}>{busy ? "Checking with OpenAI…" : key.trim() ? "Verify & save key" : "Save settings"}</button>{active && <button className="outline-btn" disabled={busy} onClick={() => { if (window.confirm("Remove the saved OpenAI key? The chat stops working until you add one again.")) void save(true); }}>Remove key</button>}</div>
    </div>}
  </section>;
}
