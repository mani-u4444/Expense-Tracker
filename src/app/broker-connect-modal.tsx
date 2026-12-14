"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, KeyRound, Link2, Lock, RefreshCw, ShieldCheck, Trash2, X } from "lucide-react";
import { BROKER_CATALOG, brokerMeta } from "@/lib/brokers/catalog";
import type { BrokerConnectionPublic, BrokerId } from "@/lib/brokers/types";
import { authHeaders } from "@/lib/supabase-browser";
import { BrokerLogo } from "./broker-logos";

type Props = {
  connected: boolean;
  encryptionReady: boolean;
  callbacks: Record<string, string>;
  connections: BrokerConnectionPublic[];
  initialBroker?: BrokerId;
  onChanged: (opts?: { autoSync?: { brokerId: BrokerId; accountKey: string } }) => Promise<void>;
  onClose: () => void;
  say: (message: string) => void;
};

export default function BrokerConnectModal({
  connected,
  encryptionReady,
  callbacks,
  connections,
  initialBroker = "upstox",
  onChanged,
  onClose,
  say,
}: Props) {
  const [brokerId, setBrokerId] = useState<BrokerId>(initialBroker);
  const meta = brokerMeta(brokerId);
  const [mode, setMode] = useState<"oauth" | "direct">(meta.authFlow === "token" ? "direct" : "oauth");
  const [accountKey, setAccountKey] = useState("primary");
  const [label, setLabel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiSecret, setApiSecret] = useState("");
  const [clientId, setClientId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [pin, setPin] = useState("");
  const [totp, setTotp] = useState("");
  const [sandbox, setSandbox] = useState(false);
  const [busy, setBusy] = useState("");
  const [copied, setCopied] = useState(false);

  const redirectUri = callbacks[brokerId] || (typeof window !== "undefined" ? `${window.location.origin}/api/brokers/callback/${brokerId}` : "");
  const existing = connections.find(c => c.brokerId === brokerId && c.accountKey === (accountKey.trim().toLowerCase() || "primary"));

  function pickBroker(next: BrokerId) {
    setBrokerId(next);
    const m = brokerMeta(next);
    setMode(m.authFlow === "token" ? "direct" : "oauth");
    setApiKey("");
    setApiSecret("");
    setClientId("");
    setAccessToken("");
    setPin("");
    setTotp("");
    setSandbox(false);
    setLabel("");
  }

  async function copyRedirect() {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      say("Redirect URI copied to clipboard.");
    } catch {
      say("Could not copy. Select the URL manually.");
    }
  }

  async function submit() {
    if (!connected) return say("Sign in to your Supabase account to connect a live broker. In Demo Mode, explore the sample portfolio.");
    if (!encryptionReady) return say("Set API_KEY_ENCRYPTION_SECRET (24+ chars) in your server environment to store broker tokens securely.");
    setBusy("connect");
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/brokers", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({
          brokerId,
          mode,
          accountKey: accountKey.trim() || "primary",
          label: label.trim() || undefined,
          apiKey: apiKey.trim() || undefined,
          apiSecret: apiSecret.trim() || undefined,
          clientId: clientId.trim() || undefined,
          accessToken: accessToken.trim() || undefined,
          pin: pin.trim() || undefined,
          totp: totp.trim() || undefined,
          sandbox,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not connect broker.");
      // Clear ephemeral secrets immediately from component state.
      setApiSecret("");
      setAccessToken("");
      setPin("");
      setTotp("");
      if (data.mode === "oauth" && data.authUrl) {
        say(`Redirecting to ${meta.shortName} official login…`);
        window.location.assign(data.authUrl);
        return;
      }
      say(`${meta.shortName} connected successfully. Syncing holdings…`);
      await onChanged({ autoSync: { brokerId, accountKey: data.connection?.accountKey || "primary" } });
      onClose();
    } catch (err) {
      say(err instanceof Error ? err.message : "Could not connect broker.");
    } finally {
      setBusy("");
    }
  }

  async function disconnect(conn: BrokerConnectionPublic) {
    if (!window.confirm(`Disconnect ${conn.label}? Your encrypted credentials and cached snapshot will be removed from dailywise. No trades or broker account settings are affected.`)) return;
    setBusy(`del:${conn.id}`);
    try {
      const headers = await authHeaders();
      const res = await fetch("/api/brokers", {
        method: "DELETE",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ brokerId: conn.brokerId, accountKey: conn.accountKey }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not disconnect.");
      say(`${conn.label} disconnected.`);
      await onChanged();
    } catch (err) {
      say(err instanceof Error ? err.message : "Could not disconnect broker.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="modal-card bp-modal" role="dialog" aria-modal="true" aria-label="Connect Broker Account">
        <div className="modal-header">
          <div>
            <span className="eyebrow">OFFICIAL BROKER APIS · READ-ONLY</span>
            <h2>Connect Broker Account</h2>
            <p className="quote-subtitle">Link your Indian trading account to sync holdings, orders, trades, mutual funds and live P&amp;L.</p>
          </div>
          <button className="icon-button" aria-label="Close" onClick={onClose}><X size={21} /></button>
        </div>

        <div className="modal-body">
          {!connected && (
            <div className="bp-banner warn">
              <Lock size={16} />
              <div><strong>Sign in required for live broker connections.</strong> Broker credentials and tokens are stored encrypted server-side per Supabase user. You can still inspect the full workflow below or explore the sample portfolio in Demo Mode.</div>
            </div>
          )}
          {connected && !encryptionReady && (
            <div className="bp-banner danger">
              <KeyRound size={16} />
              <div><strong>Encryption secret not configured.</strong> Set <code>API_KEY_ENCRYPTION_SECRET</code> (at least 24 random characters) in your Vercel / server environment before connecting a broker — the same variable already used by market-price and AI keys.</div>
            </div>
          )}

          {/* Connected accounts */}
          {connections.length > 0 && (
            <div style={{ display: "grid", gap: 8 }}>
              <span className="eyebrow">CONNECTED ACCOUNTS ({connections.length})</span>
              <div className="bp-conn-list">
                {connections.map(c => {
                  const statusTone = c.status === "connected" ? "live" : c.status === "token_expired" ? "warn" : c.status === "error" ? "danger" : "closed";
                  return (
                    <div className="bp-conn-row" key={c.id}>
                      <BrokerLogo id={c.brokerId} size={34} />
                      <div className="bp-conn-main">
                        <strong>
                          {c.label}
                          <span className={`bp-pill ${statusTone}`}>{c.status.replace("_", " ")}</span>
                          {c.sandbox && <span className="bp-pill demo">Sandbox</span>}
                        </strong>
                        <small>
                          {c.profile?.userId ? `ID: ${c.profile.userId} · ` : ""}
                          {c.apiKeyHint ? `Key ${c.apiKeyHint} · ` : ""}
                          {c.lastSyncedAt ? `Synced ${new Date(c.lastSyncedAt).toLocaleString()}` : "Not synced yet"}
                          {c.lastError ? ` · Error: ${c.lastError}` : ""}
                        </small>
                      </div>
                      <div className="bp-conn-actions">
                        <button
                          type="button"
                          className="outline-btn"
                          onClick={() => { pickBroker(c.brokerId); setAccountKey(c.accountKey); setLabel(c.label); setSandbox(c.sandbox); }}
                        >
                          <RefreshCw size={13} /> {c.status === "token_expired" ? "Re-authorize" : "Update"}
                        </button>
                        {!c.id.endsWith(":demo") && (
                          <button type="button" className="outline-btn" disabled={busy === `del:${c.id}`} onClick={() => disconnect(c)}>
                            <Trash2 size={13} /> Disconnect
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Broker picker */}
          <div style={{ display: "grid", gap: 9 }}>
            <span className="eyebrow">1. SELECT YOUR BROKER</span>
            <div className="bp-broker-grid">
              {BROKER_CATALOG.map(b => (
                <button key={b.id} type="button" className={`bp-broker-card ${brokerId === b.id ? "on" : ""}`} onClick={() => pickBroker(b.id)}>
                  <div className="bp-broker-top">
                    <BrokerLogo id={b.id} size={34} />
                    <div>
                      <strong>{b.shortName}</strong>
                      <small>{b.authFlow === "token" ? "Access Token" : "OAuth 2.0"}</small>
                    </div>
                  </div>
                  <div className="bp-broker-caps">
                    <span className="ok">Equity</span>
                    {b.capabilities.mutualFundHoldings && <span className="ok">MF &amp; SIP</span>}
                    {b.capabilities.browserSafeWebSocket ? <span className="ok">Live WS</span> : <span>Quotes</span>}
                    {b.capabilities.sandbox && <span>Sandbox</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {/* Setup form */}
          <div className="bp-panel" style={{ padding: 16 }}>
            <div className="bp-panel-head">
              <div>
                <h3><BrokerLogo id={meta.id} size={24} /> {meta.name}</h3>
                <p>{meta.tagline}</p>
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <a className="outline-btn" href={meta.developerPortalUrl} target="_blank" rel="noreferrer">Developer portal <ExternalLink size={12} /></a>
                <a className="outline-btn" href={meta.docsUrl} target="_blank" rel="noreferrer">API docs <ExternalLink size={12} /></a>
              </div>
            </div>

            {(meta.authFlow === "oauth_or_token" || meta.authFlow === "oauth_or_pin_totp") && (
              <div className="bp-seg" role="group" aria-label="Authentication method" style={{ alignSelf: "flex-start" }}>
                <button type="button" className={mode === "oauth" ? "on" : ""} onClick={() => setMode("oauth")}>Official OAuth login</button>
                <button type="button" className={mode === "direct" ? "on" : ""} onClick={() => setMode("direct")}>
                  {meta.id === "angelone" ? "MPIN + TOTP (not stored)" : "Paste Access / Analytics Token"}
                </button>
              </div>
            )}

            {mode === "oauth" && (
              <div style={{ display: "grid", gap: 6 }}>
                <span style={{ fontSize: 11, fontWeight: 800, color: "var(--muted)" }}>Register this exact Redirect URI in your {meta.shortName} developer app:</span>
                <div className="bp-copy-box">
                  <code>{redirectUri}</code>
                  <button type="button" onClick={copyRedirect}>{copied ? <><Check size={12} /> Copied</> : <><Copy size={12} /> Copy</>}</button>
                </div>
              </div>
            )}

            <div className="form-row">
              <label className="form-field">
                <span>Account label (optional)</span>
                <input placeholder={`e.g. ${meta.shortName} Personal`} value={label} onChange={e => setLabel(e.target.value)} />
              </label>
              <label className="form-field">
                <span>Account slot (for multiple accounts)</span>
                <input placeholder="primary" value={accountKey} onChange={e => setAccountKey(e.target.value)} />
              </label>
            </div>

            {mode === "oauth" && (
              <div className="form-row">
                <label className="form-field">
                  <span>{brokerId === "fyers" ? "App ID (client_id) *" : "API Key (client_id) *"}</span>
                  <input
                    placeholder={existing?.hasApiKey ? `Saved (${existing.apiKeyHint}) — leave blank to keep` : `Enter ${meta.shortName} API Key`}
                    value={apiKey}
                    onChange={e => setApiKey(e.target.value)}
                  />
                </label>
                {brokerId !== "angelone" && (
                  <label className="form-field">
                    <span>{brokerId === "fyers" ? "Secret ID *" : "API Secret *"}</span>
                    <input
                      type="password"
                      autoComplete="off"
                      placeholder={existing?.hasApiSecret ? "Saved & encrypted — leave blank to keep" : `Enter ${meta.shortName} API Secret`}
                      value={apiSecret}
                      onChange={e => setApiSecret(e.target.value)}
                    />
                  </label>
                )}
              </div>
            )}

            {mode === "direct" && brokerId === "dhan" && (
              <>
                <div className="form-row">
                  <label className="form-field">
                    <span>Dhan Client ID *</span>
                    <input placeholder="e.g. 1000000001" value={clientId} onChange={e => setClientId(e.target.value)} />
                  </label>
                  <label className="form-field">
                    <span>Access Token (JWT) *</span>
                    <input type="password" autoComplete="off" placeholder="Generated from web.dhan.co" value={accessToken} onChange={e => setAccessToken(e.target.value)} />
                  </label>
                </div>
                <label className="cci-check" style={{ fontSize: 12, display: "flex", gap: 8, alignItems: "center" }}>
                  <input type="checkbox" checked={sandbox} onChange={e => setSandbox(e.target.checked)} />
                  <span>Use Dhan Sandbox environment (<code>sandbox.dhan.co/v2</code>)</span>
                </label>
              </>
            )}

            {mode === "direct" && brokerId === "upstox" && (
              <label className="form-field">
                <span>Upstox Access Token or Read-Only Analytics Token *</span>
                <input type="password" autoComplete="off" placeholder="Paste your token from Upstox Developer Console" value={accessToken} onChange={e => setAccessToken(e.target.value)} />
              </label>
            )}

            {mode === "direct" && brokerId === "angelone" && (
              <>
                <div className="form-row">
                  <label className="form-field">
                    <span>SmartAPI Key *</span>
                    <input placeholder={existing?.hasApiKey ? `Saved (${existing.apiKeyHint})` : "Your SmartAPI Key"} value={apiKey} onChange={e => setApiKey(e.target.value)} />
                  </label>
                  <label className="form-field">
                    <span>Client Code *</span>
                    <input placeholder="e.g. A123456" value={clientId} onChange={e => setClientId(e.target.value)} />
                  </label>
                </div>
                <div className="form-row">
                  <label className="form-field">
                    <span>Trading MPIN * (never stored)</span>
                    <input type="password" autoComplete="off" inputMode="numeric" placeholder="4-digit MPIN" value={pin} onChange={e => setPin(e.target.value)} />
                  </label>
                  <label className="form-field">
                    <span>Current 6-digit TOTP * (never stored)</span>
                    <input type="password" autoComplete="one-time-code" inputMode="numeric" placeholder="From authenticator app" value={totp} onChange={e => setTotp(e.target.value)} />
                  </label>
                </div>
                <p className="form-hint">Your MPIN and TOTP are sent directly to Angel One once to obtain a session JWT and are <strong>immediately discarded</strong> — never saved.</p>
              </>
            )}

            <p className="form-hint">{meta.tokenExpiryNote}{meta.staticIpNote ? ` ${meta.staticIpNote}` : ""}</p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 9 }}>
              <button type="button" className="primary-btn" disabled={busy === "connect" || !connected || !encryptionReady} onClick={submit}>
                <Link2 size={15} />
                {busy === "connect" ? "Connecting…" : mode === "oauth" ? `Continue to ${meta.shortName} login` : `Verify & connect ${meta.shortName}`}
              </button>
            </div>
          </div>

          <div className="bp-disclaimer">
            <ShieldCheck size={16} />
            <span>
              <strong>Security &amp; compliance:</strong> API secrets, access tokens and refresh tokens are encrypted at rest with AES-256-GCM inside your private server-only store and <strong>never</strong> returned to the browser. Passwords, MPINs and OTPs are never stored. This integration is strictly <strong>read-only</strong> for personal portfolio monitoring — it cannot place, modify, or cancel orders. Market data is for your personal use only and is not redistributed, in line with SEBI, exchange and broker API terms.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
