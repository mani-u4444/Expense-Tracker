"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, BellRing, Check, CircleAlert, Info, Sparkles, X } from "lucide-react";

export type ToastKind = "success" | "error" | "info" | "warning";
export type ToastItem = { id: number; kind: ToastKind; message: string; createdAt: number };

const DURATION = 6_000;
const MAX_STACK = 4;

const SUCCESS_RE = /successfully|saved|added|recorded|enabled|disabled|imported|updated|refreshed|reversed|copied|synced|ready|signed out|signed in|welcome|deleted|moved|done|sent/i;
const ERROR_RE = /could not|cannot|can't|invalid|must |please|enter |choose|select |sign in|failed|error|not enough|exceed|first\.|already|unavailable|denied|expired|missing|remove|no longer|refresh and|unsupported|smaller|wrong/i;

/** Infers a tone from the message so every legacy `say("...")` call site keeps working unchanged. */
export function inferKind(message: string): ToastKind {
  if (ERROR_RE.test(message)) return "error";
  if (SUCCESS_RE.test(message)) return "success";
  return "info";
}

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const dismiss = useCallback((id: number) => setToasts(list => list.filter(item => item.id !== id)), []);
  const say = useCallback((message: string, kind?: ToastKind) => {
    const text = String(message || "").trim();
    if (!text) return;
    setToasts(list => {
      const tone = kind || inferKind(text);
      const duplicate = list.find(item => item.message === text);
      if (duplicate) return [...list.filter(item => item.id !== duplicate.id), { ...duplicate, createdAt: Date.now() }];
      const item: ToastItem = { id: nextId.current++, kind: tone, message: text, createdAt: Date.now() };
      return [...list.slice(-(MAX_STACK - 1)), item];
    });
  }, []);
  return { toasts, say, dismiss };
}

const meta: Record<ToastKind, { title: string; icon: typeof Check }> = {
  success: { title: "All set", icon: Check },
  error: { title: "Needs attention", icon: CircleAlert },
  info: { title: "Heads up", icon: Info },
  warning: { title: "Heads up", icon: AlertTriangle },
};

function ToastCard({ item, dismiss }: { item: ToastItem; dismiss: (id: number) => void }) {
  const [leaving, setLeaving] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setLeaving(true);
    window.setTimeout(() => dismiss(item.id), 260);
  }, [dismiss, item.id]);

  useEffect(() => {
    let timer: number;
    let tick: number;
    let started = Date.now() - elapsed;
    const arm = (remaining: number) => { timer = window.setTimeout(close, remaining); };
    const pause = () => {
      window.clearTimeout(timer);
      window.clearInterval(tick);
      setElapsed(Date.now() - started);
      if (barRef.current) barRef.current.style.animationPlayState = "paused";
    };
    const resume = () => {
      started = Date.now() - elapsed;
      const remaining = Math.max(400, DURATION - elapsed);
      arm(remaining);
      tick = window.setInterval(() => setElapsed(Date.now() - started), 250);
      if (barRef.current) barRef.current.style.animationPlayState = "running";
    };
    arm(Math.max(400, DURATION - elapsed));
    tick = window.setInterval(() => setElapsed(Date.now() - started), 250);
    const node = barRef.current?.closest(".toast-card");
    node?.addEventListener("mouseenter", pause);
    node?.addEventListener("mouseleave", resume);
    node?.addEventListener("focusin", pause);
    node?.addEventListener("focusout", resume);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(tick);
      node?.removeEventListener("mouseenter", pause);
      node?.removeEventListener("mouseleave", resume);
      node?.removeEventListener("focusin", pause);
      node?.removeEventListener("focusout", resume);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const Icon = meta[item.kind].icon;
  return (
    <div className={`toast-card toast-${item.kind} ${leaving ? "toast-leaving" : ""}`} role="status" aria-live="polite">
      <span className="toast-orb"><Icon size={17} strokeWidth={2.4} /></span>
      <div className="toast-text">
        <strong>{meta[item.kind].title}</strong>
        <p>{item.message}</p>
      </div>
      <button className="toast-close" aria-label="Dismiss notification" onClick={close}><X size={14} /></button>
      <div ref={barRef} className="toast-progress" style={{ animationDuration: `${DURATION}ms` }} />
    </div>
  );
}

export function ToastHost({ toasts, dismiss }: { toasts: ToastItem[]; dismiss: (id: number) => void }) {
  return (
    <div className="toast-stack" aria-label="Notifications">
      <div className="toast-stack-label"><BellRing size={12} /><span>dailywise</span><Sparkles size={11} /></div>
      {toasts.map(item => <ToastCard key={item.id} item={item} dismiss={dismiss} />)}
    </div>
  );
}
