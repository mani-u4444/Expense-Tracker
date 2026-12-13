"use client";

import "./new-features.css";
import { useEffect, useState } from "react";
import { Bot } from "lucide-react";
import { authHeaders } from "@/lib/supabase-browser";
import { PROVIDERS, providerById, type ProviderId } from "@/lib/ai-providers";

type ProviderStatus = { id: ProviderId; label: string; saved: boolean; unreadable?: boolean; hint?: string; model?: string; baseUrl?: string };
type Status = { configured: boolean; unreadable?: boolean; provider?: ProviderId | null; providerLabel?: string | null; hint?: string; model?: string; baseUrl?: string; share?: boolean; encryptionReady?: boolean; providers?: ProviderStatus[] };

async function call<T>(method: "GET" | "PUT" | "DELETE" | "POST", body?: unknown, path = "/api/assistant"): Promise<T> {
  const headers = await authHeaders();
  const response = await fetch(path, { method, headers: body ? { ...headers, "Content-Type": "application/json" } : headers, body: body ? JSON.stringify(body) : undefined, cache: "no-store" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Could not update the assistant.");
  return result as T;
}

export default function AssistantSettings({ connected, say }: { connected: boolean; say: (message: string) => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [selected, setSelected] = useState<ProviderId>("openai");
  const [key, setKey] = useState("");
  const [model, setModel] = useState(providerById("openai").defaultModel);
  const [baseUrl, setBaseUrl] = useState("");
  const [share, setShare] = useState(true);
  const [models, setModels] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  // The provider buttons stay disabled until the saved status has arrived, so a late reply can never undo a click.
  const [loaded, setLoaded] = useState(false);

  const savedFor = (id: ProviderId, s: Status | null = status) => s?.providers?.find(p => p.id === id && p.saved);
  function show(id: ProviderId, s: Status | null) {
    const saved = savedFor(id, s);
    setSelected(id);
    setModel(saved?.model || providerById(id).defaultModel);
    setBaseUrl(saved?.baseUrl || "");
    setKey("");
    setModels([]);
  }
  function apply(result: Status, keepSelection = false) {
    setStatus(result);
    setShare(result.share !== false);
    show(keepSelection ? selected : result.provider || "openai", result);
  }

  useEffect(() => {
    if (!connected) return;
    let active = true;
    call<Status>("GET").then(result => { if (active) apply(result); }).catch(() => undefined).finally(() => { if (active) setLoaded(true); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected]);

  async function save() {
    const preset = providerById(selected);
    if (!connected) return say("Sign in to save an API key securely.");
    if (!savedFor(selected) && !key.trim()) return say(`Enter your ${preset.label} API key first.`);
    if (selected === "custom" && !baseUrl.trim() && !savedFor("custom")) return say("Enter the base URL of your provider.");
    setBusy(true);
    try {
      const typed = !!key.trim();
      const result = await call<Status>("PUT", { provider: selected, apiKey: key, model, share, ...(selected === "custom" ? { baseUrl } : {}) });
      apply(result, true);
      window.dispatchEvent(new Event("assistant-config-changed"));
      say(typed ? `${preset.label} key verified, encrypted and saved. The assistant now uses ${preset.label}.` : `The assistant now uses ${preset.label} · ${result.model}.`);
    } catch (error) { say(error instanceof Error ? error.message : "Could not update the assistant."); }
    finally { setBusy(false); }
  }

  async function remove() {
    setBusy(true);
    try {
      const result = await call<Status>("DELETE", { provider: selected });
      apply(result, true);
      window.dispatchEvent(new Event("assistant-config-changed"));
      say(`${providerById(selected).label} key removed.`);
    } catch (error) { say(error instanceof Error ? error.message : "Could not remove the key."); }
    finally { setBusy(false); }
  }

  async function loadModels() {
    if (!savedFor(selected) && !key.trim() && selected !== "openrouter") return say(`Enter your ${providerById(selected).label} API key first, then load the models.`);
    setLoadingModels(true);
    try {
      const result = await call<{ models: string[] }>("POST", { provider: selected, apiKey: key || undefined, ...(selected === "custom" ? { baseUrl } : {}) }, "/api/assistant/models");
      setModels(result.models);
      say(result.models.length ? `${result.models.length} models loaded. Pick one from the Model box.` : "The provider did not list any models. You can still type a model name.");
    } catch (error) { say(error instanceof Error ? error.message : "Could not load the models."); }
    finally { setLoadingModels(false); }
  }

  const preset = providerById(selected);
  const saved = savedFor(selected);
  const inUse = status?.provider === selected && !!status?.configured;
  const active = !!status?.configured && !status.unreadable;
  const options = models.length ? models : preset.models;

  return <section className="panel settings-panel" id="assistant-settings">
    <div className="settings-heading"><span className="settings-icon violet"><Bot size={21} /></span><div><h2>AI assistant</h2><p>Use your own API key from OpenAI, OpenRouter, Google AI Studio or any other provider to ask about your money and the app from Home.</p></div></div>
    {!connected ? <p className="nf-note" style={{ marginTop: 12 }}>Sign in to your workspace to connect an API key. It is stored encrypted in your private Supabase workspace.</p> : <div style={{ marginTop: 12 }}>
      <p className="nf-note">{!loaded ? "Loading your saved keys…" : active ? <>Answering with <strong>{status?.providerLabel}</strong> · {status?.model}. Saved keys for other providers stay available; pick one below and save to switch.</> : "Not set up yet. Choose a provider, paste its API key and save."}</p>
      <div className="ai-providers" role="radiogroup" aria-label="AI provider">{PROVIDERS.map(p => { const s = savedFor(p.id); const using = status?.provider === p.id && !!status?.configured; return <button key={p.id} type="button" role="radio" aria-checked={selected === p.id} disabled={!loaded} className={`ai-pchip ${selected === p.id ? "on" : ""}`} onClick={() => show(p.id, status)}><span>{p.label}</span>{using ? <em>In use</em> : s ? <em className="saved">Key saved</em> : null}</button>; })}</div>
      <div className="provider-key">
        <div className="provider-key-head"><div><strong>{preset.label}</strong><small>{preset.hint}{preset.keyUrl && <> <a href={preset.keyUrl} target="_blank" rel="noopener noreferrer">Get an API key ↗</a></>}</small></div><span className={saved && !saved.unreadable ? "key-status active" : "key-status"}>{saved?.unreadable ? "Re-enter key" : saved ? `Encrypted key saved${saved.hint ? ` · ${saved.hint}` : ""}` : "Key needed"}</span></div>
        {status && status.encryptionReady === false && <p className="ai-error" role="alert">API_KEY_ENCRYPTION_SECRET is not set (or is shorter than 24 characters) on this deployment, so keys cannot be saved yet.</p>}
        <div className="provider-key-form"><input type="password" autoComplete="off" spellCheck={false} aria-label={`${preset.label} API key`} placeholder={saved ? "Enter a new key to replace the saved key" : selected === "custom" ? "API key for your provider" : `${preset.label} API key`} value={key} onChange={e => setKey(e.target.value)} /></div>
        {selected === "custom" && <label className="form-field" style={{ marginTop: 10 }}><span>Base URL</span><input aria-label="Base URL" placeholder="https://api.example.com/v1" value={baseUrl} onChange={e => setBaseUrl(e.target.value)} /><small className="form-hint">The address that ends right before /chat/completions. It must be a public https address (not localhost or a private network).</small></label>}
        <div className="ai-modelrow"><label className="form-field"><span>Model</span><input list="assistant-models" aria-label="Model" value={model} onChange={e => setModel(e.target.value)} placeholder={selected === "custom" ? "model name your provider uses" : preset.defaultModel} /><datalist id="assistant-models">{options.map(m => <option key={m} value={m} />)}</datalist></label><button type="button" className="outline-btn" disabled={loadingModels || busy || !loaded} onClick={() => void loadModels()}>{loadingModels ? "Loading…" : "Load models"}</button></div>
        {models.length > 0 && <small className="form-hint">{models.length} models available from {preset.label}. Click the Model box to choose.</small>}
      </div>
      <div className="settings-field"><div><strong>Let the assistant see my finances</strong><small>When you ask a question, a summary of your balances, jars, budgets, goals, chits and recent transactions is sent to the provider you chose. Turn off for general answers only.</small></div><button className={`toggle ${share ? "toggled" : ""}`} aria-label="Let the assistant see my finances" aria-pressed={share} onClick={() => setShare(!share)}><span /></button></div>
      <div className="ai-keyrow"><button className="primary-btn" disabled={busy || !loaded} onClick={() => void save()}>{busy ? "Checking with the provider…" : key.trim() ? `Verify & save · use ${preset.label}` : inUse ? "Save settings" : saved ? `Use ${preset.label}` : "Verify & save"}</button>{saved && <button className="outline-btn" disabled={busy} onClick={() => { if (window.confirm(`Remove the saved ${preset.label} key?${inUse ? " The chat stops working until you add a key again (or switch to another saved provider)." : ""}`)) void remove(); }}>Remove key</button>}</div>
    </div>}
  </section>;
}
