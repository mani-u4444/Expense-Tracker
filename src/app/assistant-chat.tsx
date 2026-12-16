"use client";

import "./new-features.css";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Bot, Settings2, Sparkles, X } from "lucide-react";
import { authHeaders } from "@/lib/supabase-browser";

type Msg = { role: "user" | "assistant"; content: string };
type Status = { configured: boolean; unreadable?: boolean; model?: string; providerLabel?: string | null; share?: boolean; encryptionReady?: boolean };
const STORE = "dailywise-assistant-chat";

/* A small, safe markdown renderer (bold, inline code, lists, headings). It never renders raw HTML. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={i}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) return <code key={i}>{part.slice(1, -1)}</code>;
    return <Fragment key={i}>{part}</Fragment>;
  });
}
export function Markdown({ text }: { text: string }) {
  type Block = { kind: "p" | "ul" | "ol" | "h"; lines: string[] };
  const blocks: Block[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line), numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line), heading = /^#{1,6}\s+(.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (!line.trim()) blocks.push({ kind: "p", lines: [] });
    else if (bullet) { if (last?.kind === "ul") last.lines.push(bullet[1]); else blocks.push({ kind: "ul", lines: [bullet[1]] }); }
    else if (numbered) { if (last?.kind === "ol") last.lines.push(numbered[1]); else blocks.push({ kind: "ol", lines: [numbered[1]] }); }
    else if (heading) blocks.push({ kind: "h", lines: [heading[1]] });
    else if (last?.kind === "p") last.lines.push(line);
    else blocks.push({ kind: "p", lines: [line] });
  }
  return <>{blocks.filter(b => b.lines.length).map((b, i) => b.kind === "ul" ? <ul key={i}>{b.lines.map((l, j) => <li key={j}>{inline(l)}</li>)}</ul> : b.kind === "ol" ? <ol key={i}>{b.lines.map((l, j) => <li key={j}>{inline(l)}</li>)}</ol> : b.kind === "h" ? <p key={i}><strong>{inline(b.lines[0])}</strong></p> : <p key={i}>{b.lines.map((l, j) => <Fragment key={j}>{j > 0 && <br />}{inline(l)}</Fragment>)}</p>)}</>;
}

export default function AssistantChat({ connected, currency, hasChit, useJars = true, onOpenSettings }: { connected: boolean; currency: string; hasChit: boolean; useJars?: boolean; onOpenSettings?: () => void }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const restored = useRef(false);
  const openRef = useRef(false);

  // Restore this tab's conversation (kept in sessionStorage only; never sent anywhere except with your next question).
  useEffect(() => {
    queueMicrotask(() => {
      try { const saved = JSON.parse(sessionStorage.getItem(STORE) || "[]"); if (Array.isArray(saved)) setMessages(saved.filter((m): m is Msg => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string").slice(-30)); } catch { /* ignore a corrupt value */ }
      restored.current = true;
    });
  }, []);
  useEffect(() => {
    if (!restored.current) return;
    try { sessionStorage.setItem(STORE, JSON.stringify(messages.slice(-30))); } catch { /* storage unavailable */ }
  }, [messages]);
  useEffect(() => { if (open && scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight; }, [messages, open]);

  useEffect(() => {
    openRef.current = open;
    if (open) {
      queueMicrotask(() => setUnread(false));
      const t = setTimeout(() => textRef.current?.focus(), 80);
      return () => clearTimeout(t);
    }
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeWindow(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  function closeWindow() {
    if (windowRef.current?.contains(document.activeElement)) fabRef.current?.focus();
    setOpen(false);
  }

  useEffect(() => {
    if (!connected) return;
    let active = true;
    const load = async () => {
      try {
        const headers = await authHeaders();
        const response = await fetch("/api/assistant", { headers, cache: "no-store" });
        const result = await response.json();
        if (active) setStatus(response.ok ? result : null);
      } catch { if (active) setStatus(null); }
    };
    void load();
    window.addEventListener("assistant-config-changed", load);
    return () => { active = false; window.removeEventListener("assistant-config-changed", load); abortRef.current?.abort(); };
  }, [connected]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || loading) return;
    setError(""); setInput("");
    const history: Msg[] = [...messages, { role: "user", content: question }];
    setMessages([...history, { role: "assistant", content: "" }]);
    setLoading(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let answer = "";
    try {
      const headers = await authHeaders();
      const response = await fetch("/api/assistant", { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ messages: history, today: new Date().toISOString().slice(0, 10), currency }), signal: controller.signal });
      if (!response.ok || !response.body) { const result = await response.json().catch(() => ({})); throw new Error(result.error || "The assistant could not answer right now."); }
      const reader = response.body.getReader(); const decoder = new TextDecoder();
      for (;;) { const { done, value } = await reader.read(); if (done) break; answer += decoder.decode(value, { stream: true }); setMessages([...history, { role: "assistant", content: answer }]); }
      answer += decoder.decode();
      setMessages([...history, { role: "assistant", content: answer.trim() ? answer : "I couldn't come up with an answer. Try rephrasing your question." }]);
      if (!openRef.current) setUnread(true);
    } catch (e) {
      if (controller.signal.aborted) setMessages(answer ? [...history, { role: "assistant", content: answer }] : history);
      else { setMessages(history); setError(e instanceof Error ? e.message : "The assistant could not answer right now."); if (!openRef.current) setUnread(true); }
    } finally { setLoading(false); abortRef.current = null; }
  }

  const suggestions = useJars
    ? ["How much did I spend this month, and on what?", "Which jar has the most free cash?", "What bills are due soon?", hasChit ? "Should I take my chit now or wait?" : "How do I transfer money between jars?", "How do I change a jar's account?"]
    : ["How much did I spend this month, and on what?", "How are my budgets looking this month?", "What bills are due soon?", hasChit ? "Should I take my chit now or wait?" : "What is my savings rate?", "How is my credit card utilization?"];
  const ready = connected && status?.configured && !status.unreadable;
  return <div className={`ai-fab-root ${open ? "is-open" : ""}`}>
    <section id="ai-window" ref={windowRef} className={`ai-window ${ready ? "" : "compact"}`} role="dialog" aria-label="Ask dailywise AI" aria-hidden={!open} inert={!open}>
      <header className="ai-window-head">
        <span className="ai-window-logo"><Sparkles size={17} /></span>
        <div><strong>Ask dailywise AI</strong><small>{ready && status?.model ? `${status.providerLabel ? `${status.providerLabel} · ` : ""}${status.model}` : "Questions about your money or the app"}</small></div>
        {messages.length > 0 && <button type="button" className="ai-head-btn" onClick={() => { abortRef.current?.abort(); setMessages([]); setError(""); }}>Clear</button>}
        <button type="button" className="ai-head-close" aria-label="Close the assistant" title="Close" onClick={closeWindow}><X size={18} /></button>
      </header>
      <div className="ai-window-body">
        {!connected ? <div className="ai-empty"><span>Sign in to your account (Settings → Account) to use the assistant. It answers from your own private workspace.</span></div>
          : !status ? <div className="ai-empty"><span>Loading the assistant…</span></div>
          : !status.configured || status.unreadable ? <div className="ai-empty"><span>{status.unreadable ? "Your saved API key can no longer be read. Enter it again in Settings → AI assistant." : "Add an API key (OpenAI, OpenRouter, Google AI Studio or another provider) in Settings → AI assistant to ask questions about your spending, budgets, jars, chits, or how to use the app."}</span>{onOpenSettings && <button type="button" className="primary-btn" onClick={() => { closeWindow(); onOpenSettings(); }}><Settings2 size={15} /> Open AI settings</button>}</div>
          : <>
            {messages.length > 0 ? <div ref={scrollRef} className="ai-msgs" aria-live="polite">{messages.map((m, i) => <div key={i} className={`ai-msg ${m.role}`}><div className="ai-bubble">{m.role === "assistant" ? m.content ? <Markdown text={m.content} /> : <span className="ai-thinking">Thinking…</span> : m.content}</div></div>)}</div>
              : <div className="ai-welcome"><p>Hi! Ask me about your money, or how to do something in dailywise.</p><div className="ai-suggest">{suggestions.map(q => <button key={q} type="button" disabled={loading} onClick={() => void send(q)}>{q}</button>)}</div></div>}
            {error && <p className="ai-error" role="alert">{error}</p>}
            <form className="ai-form" onSubmit={e => { e.preventDefault(); void send(input); }}>
              <textarea ref={textRef} rows={1} maxLength={2000} placeholder="Ask about your money or the app…" aria-label="Your question" value={input} onChange={e => setInput(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }} />
              {loading ? <button type="button" className="outline-btn" onClick={() => abortRef.current?.abort()}>Stop</button> : <button type="submit" className="primary-btn" disabled={!input.trim()}>Send</button>}
            </form>
            <p className="ai-foot">{status.share === false ? "Data sharing is off, so answers are general." : "A summary of your finances is sent to your AI provider to answer."} AI can make mistakes; check important numbers.</p>
          </>}
      </div>
    </section>
    <button ref={fabRef} type="button" className={`ai-fab ${loading ? "busy" : ""}`} aria-label={open ? "Close the dailywise AI assistant" : "Open the dailywise AI assistant"} aria-expanded={open} aria-controls="ai-window" title="Ask dailywise AI" onClick={() => (open ? closeWindow() : setOpen(true))}>
      {open ? <X size={24} /> : <Bot size={26} />}
      {unread && !open && <i className="ai-fab-dot" aria-label="New answer" />}
      {!open && <span className="ai-fab-tip" aria-hidden>Ask AI</span>}
    </button>
  </div>;
}
