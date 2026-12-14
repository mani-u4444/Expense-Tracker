"use client";

import { CircleHelp, Cloud, ExternalLink, HeartPulse, Info, ShieldCheck, Sparkles } from "lucide-react";

const APP_VERSION = "2.2.0";

export default function AboutSettings() {
  return (
    <section className="panel settings-panel about-panel">
      <div className="settings-heading"><span className="settings-icon violet"><Info size={21} /></span><div><h2>About & support</h2><p>What dailywise is made of.</p></div></div>
      <div className="about-version-card">
        <span className="brand-mark"><span>✦</span></span>
        <div><strong>dailywise</strong><small>Version {APP_VERSION} · personal finance workspace</small></div>
        <span className="about-badge"><Sparkles size={12} /> up to date</span>
      </div>
      <div className="about-rows">
        <div><strong>Stack</strong><small>Next.js 16 · React 19 · TypeScript · Supabase (Auth + Postgres) · Drizzle ORM · hosted on Vercel</small></div>
        <div><strong>Your data</strong><small>Every record lives in your own private database, scoped to your account and protected by row-level security. Nothing is shared with other users.</small></div>
        <div><strong>Help</strong><small>Setup guides for Supabase, notifications and market data live in the project README and docs folder.</small></div>
      </div>
      <div className="about-links">
        <a className="outline-btn" href="/api/health" target="_blank" rel="noreferrer"><HeartPulse size={15} /> Service status <ExternalLink size={12} /></a>
        <span className="about-secure"><ShieldCheck size={14} /> RLS protected</span>
        <span className="about-secure"><Cloud size={14} /> Supabase synced</span>
        <span className="about-secure"><CircleHelp size={14} /> Help in README</span>
      </div>
    </section>
  );
}
