"use client";

import { CircleHelp, Cloud, ExternalLink, HeartPulse, Info, Keyboard, ShieldCheck, Sparkles } from "lucide-react";

const APP_VERSION = "2.3.0";

const shortcuts = [
  { label: "Quick search & commands", keys: "⌘K / Ctrl+K" },
  { label: "New transaction", keys: "N" },
  { label: "Close modal / menu", keys: "Esc" },
  { label: "Navigate search results", keys: "↑ ↓ ↵" },
];

export default function AboutSettings() {
  return (
    <section className="panel settings-panel about-panel">
      <div className="settings-heading"><span className="settings-icon violet"><Info size={21} /></span><div><h2>About &amp; support</h2><p>What dailywise is made of.</p></div></div>
      <div className="about-version-card">
        <span className="brand-mark"><span>✦</span></span>
        <div><strong>dailywise</strong><small>Version {APP_VERSION} · personal finance workspace</small></div>
        <span className="about-badge"><Sparkles size={12} /> up to date</span>
      </div>
      <div className="about-rows">
        <div><strong>About dailywise</strong><small>A calm, private personal-finance workspace designed for everyday clarity — with optional 6-Jars budgeting or simple account-based tracking.</small></div>
        <div><strong>Workspace modules</strong><small>Accounts, optional 6-Jars &amp; transfers, budgets with rollover, savings goals, flexible recurring schedules, investments &amp; multi-broker live P&amp;L, Chit Intelligence, credit cards &amp; Smart Payment Advisor, net worth &amp; financial health insights, AI assistant, and push reminders.</small></div>
        <div><strong>Privacy &amp; security</strong><small>Every record belongs strictly to your account and is never shared with other users. Sensitive API keys are encrypted at rest. Use Discreet Mode (eye icon) to blur balances in public.</small></div>
        <div>
          <strong style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Keyboard size={13} /> Keyboard shortcuts</strong>
          <div className="about-shortcuts">
            {shortcuts.map(s => <div key={s.label}><span>{s.label}</span><kbd>{s.keys}</kbd></div>)}
          </div>
        </div>
      </div>
      <div className="about-links">
        <a className="outline-btn" href="/api/health" target="_blank" rel="noreferrer"><HeartPulse size={15} /> Service status <ExternalLink size={12} /></a>
        <span className="about-secure"><ShieldCheck size={14} /> Private &amp; encrypted</span>
        <span className="about-secure"><Cloud size={14} /> Multi-device access</span>
        <span className="about-secure"><CircleHelp size={14} /> Personal finance</span>
      </div>
    </section>
  );
}
