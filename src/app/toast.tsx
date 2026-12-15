"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { AlertTriangle, BellRing, Check, CircleAlert, Info, Sparkles, X } from "lucide-react";

export type ToastKind = "success" | "error" | "info" | "warning" | "reminder";
export type ToastAction = { label: string; onClick: () => void };
export type ToastOptions = { kind?: ToastKind; title?: string; action?: ToastAction; duration?: number };
export type ToastItem = {
  id: number;
  kind: ToastKind;
  title?: string;
  message: string;
  createdAt: number;
  duration: number;
  action?: ToastAction;
};

const DEFAULT_DURATION = 5_500;
const MAX_STACK = 4;
const MAX_HISTORY = 18;

const EXPLICIT_SUCCESS_RE = /\b(successfully|saved|added|recorded|enabled|disabled|imported|updated|refreshed|reversed|copied|synced|ready|signed out|signed in|welcome|deleted|moved|done|sent|downloaded|disconnected|connected|authorized|reset|paid)\b/i;
const ERROR_RE = /\b(could not|cannot|can't|invalid|failed|error|not enough|exceeds?|unavailable|denied|expired|missing|no longer|unsupported|wrong|mismatch|unauthorized)\b|first\.$|^please\b|^enter\b|^choose\b|^select\b|^sign in\b/i;
const WARNING_RE = /\b(overdue|due today|paused|limit reached|partial sync|high utilization|already recorded)\b/i;

/** Infers a tone from the message so every legacy `say("...")` call site keeps working unchanged. */
export function inferKind(message: string): ToastKind {
  if (ERROR_RE.test(message)) return "error";
  if (WARNING_RE.test(message)) return "warning";
  if (EXPLICIT_SUCCESS_RE.test(message)) return "success";
  return "info";
}

export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [history, setHistory] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setToasts(list => list.filter(item => item.id !== id)), []);
  const dismissAll = useCallback(() => setToasts([]), []);
  const clearHistory = useCallback(() => setHistory([]), []);

  const say = useCallback((message: string, kindOrOpts?: ToastKind | ToastOptions) => {
    const text = String(message || "").trim();
    if (!text) return;
    const opts: ToastOptions = typeof kindOrOpts === "string" ? { kind: kindOrOpts } : (kindOrOpts || {});
    const tone = opts.kind || inferKind(text);
    const now = Date.now();
    const id = nextId.current++;
    const item: ToastItem = {
      id,
      kind: tone,
      title: opts.title,
      message: text,
      createdAt: now,
      duration: opts.duration ?? (tone === "error" ? 7_000 : DEFAULT_DURATION),
      action: opts.action,
    };
    setToasts(list => {
      const deduped = list.filter(entry => entry.message !== text);
      return [...deduped.slice(-(MAX_STACK - 1)), item];
    });
    setHistory(list => [item, ...list.filter(entry => entry.message !== text || now - entry.createdAt > 2_000)].slice(0, MAX_HISTORY));
  }, []);

  return { toasts, history, say, dismiss, dismissAll, clearHistory };
}

const meta: Record<ToastKind, { title: string; icon: typeof Check }> = {
  success: { title: "Done", icon: Check },
  error: { title: "Needs attention", icon: CircleAlert },
  info: { title: "Notice", icon: Info },
  warning: { title: "Heads up", icon: AlertTriangle },
  reminder: { title: "Reminder", icon: BellRing },
};

function ToastCard({ item, dismiss, side = "right" }: { item: ToastItem; dismiss: (id: number) => void; side?: "left" | "right" }) {
  const [leaving, setLeaving] = useState(false);
  const [dragX, setDragX] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const elapsedRef = useRef(0);
  const dragStartRef = useRef<number | null>(null);
  const closingRef = useRef(false);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setLeaving(true);
    window.setTimeout(() => dismiss(item.id), 240);
  }, [dismiss, item.id]);

  useEffect(() => {
    let timer: number | undefined;
    let started = Date.now();
    const arm = () => {
      const remaining = Math.max(250, item.duration - elapsedRef.current);
      started = Date.now();
      timer = window.setTimeout(close, remaining);
    };
    const pause = () => {
      if (timer !== undefined) window.clearTimeout(timer);
      elapsedRef.current += Date.now() - started;
      if (barRef.current) barRef.current.style.animationPlayState = "paused";
    };
    const resume = () => {
      if (closingRef.current) return;
      arm();
      if (barRef.current) barRef.current.style.animationPlayState = "running";
    };
    arm();
    const node = cardRef.current;
    node?.addEventListener("mouseenter", pause);
    node?.addEventListener("mouseleave", resume);
    node?.addEventListener("focusin", pause);
    node?.addEventListener("focusout", resume);
    return () => {
      if (timer !== undefined) window.clearTimeout(timer);
      node?.removeEventListener("mouseenter", pause);
      node?.removeEventListener("mouseleave", resume);
      node?.removeEventListener("focusin", pause);
      node?.removeEventListener("focusout", resume);
    };
  }, [close, item.duration]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    dragStartRef.current = e.clientX;
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current === null) return;
    const raw = e.clientX - dragStartRef.current;
    const dx = side === "left" ? Math.min(0, raw) : Math.max(0, raw);
    setDragX(dx);
  };
  const onPointerUp = () => {
    if (dragStartRef.current === null) return;
    if (Math.abs(dragX) > 90) close();
    else setDragX(0);
    dragStartRef.current = null;
  };

  const Icon = meta[item.kind].icon;
  const heading = item.title || meta[item.kind].title;

  return (
    <div
      ref={cardRef}
      className={`toast-card toast-${item.kind} ${leaving ? "toast-leaving" : ""}`}
      role={item.kind === "error" ? "alert" : "status"}
      aria-live={item.kind === "error" ? "assertive" : "polite"}
      style={dragX !== 0 ? { transform: `translateX(${dragX}px)`, opacity: Math.max(0.25, 1 - Math.abs(dragX) / 220), transition: "none" } : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <span className="toast-glow" aria-hidden />
      <span className="toast-orb"><Icon size={17} strokeWidth={2.4} /></span>
      <div className="toast-text">
        <div className="toast-head">
          <strong>{heading}</strong>
          <span className="toast-time">now</span>
        </div>
        <p>{item.message}</p>
        {item.action && (
          <button
            type="button"
            className="toast-action"
            onClick={() => { item.action?.onClick(); close(); }}
          >
            {item.action.label}
          </button>
        )}
      </div>
      <button type="button" className="toast-close" aria-label="Dismiss notification" onClick={close}><X size={14} /></button>
      <div className="toast-track" aria-hidden>
        <div ref={barRef} className="toast-progress" style={{ animationDuration: `${item.duration}ms` }} />
      </div>
    </div>
  );
}

export function ToastHost({
  toasts,
  dismiss,
  dismissAll,
  dark = false,
  side = "right",
}: {
  toasts: ToastItem[];
  dismiss: (id: number) => void;
  dismissAll?: () => void;
  dark?: boolean;
  side?: "left" | "right";
}) {
  if (!toasts.length) return null;
  return (
    <div className={`toast-stack ${dark ? "toast-dark" : ""} ${side === "left" ? "toast-left" : ""}`} aria-label="Notifications">
      {toasts.length >= 2 && dismissAll && (
        <div className="toast-stack-bar">
          <span className="toast-stack-label"><Sparkles size={11} /> {toasts.length} notifications</span>
          <button type="button" className="toast-clear-all" onClick={dismissAll}>Clear all</button>
        </div>
      )}
      {toasts.map(item => <ToastCard key={item.id} item={item} dismiss={dismiss} side={side} />)}
    </div>
  );
}
