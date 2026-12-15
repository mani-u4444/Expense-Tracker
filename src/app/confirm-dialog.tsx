"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, HelpCircle, LogOut, Trash2, X } from "lucide-react";

export type ConfirmTone = "danger" | "warning" | "primary" | "success";
export type ConfirmOptions = {
  title: string;
  message: string;
  detail?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: ConfirmTone;
  icon?: "trash" | "warn" | "logout" | "check" | "help";
};

export type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

export function useConfirm() {
  const [pending, setPending] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>(options => {
    // Resolve any prior dialog as cancelled before opening a new one.
    if (resolverRef.current) resolverRef.current(false);
    return new Promise<boolean>(resolve => {
      resolverRef.current = resolve;
      setPending(options);
    });
  }, []);

  const settle = useCallback((value: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setPending(null);
    resolve?.(value);
  }, []);

  useEffect(() => () => {
    if (resolverRef.current) {
      resolverRef.current(false);
      resolverRef.current = null;
    }
  }, []);

  return { pending, confirm, settle };
}

export function ConfirmDialog({ options, onSettle }: { options: ConfirmOptions | null; onSettle: (value: boolean) => void }) {
  const confirmBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!options) return;
    queueMicrotask(() => confirmBtnRef.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); onSettle(false); }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [options, onSettle]);

  if (!options) return null;
  const tone = options.tone || "danger";
  const Icon =
    options.icon === "logout" ? LogOut
    : options.icon === "check" ? CheckCircle2
    : options.icon === "warn" ? AlertTriangle
    : options.icon === "help" ? HelpCircle
    : tone === "danger" ? Trash2
    : tone === "warning" ? AlertTriangle
    : CheckCircle2;

  return (
    <div className="modal-backdrop cfd-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onSettle(false); }}>
      <div className={`cfd-card cfd-${tone}`} role="alertdialog" aria-modal="true" aria-labelledby="cfd-title" aria-describedby="cfd-desc">
        <button type="button" className="cfd-close" aria-label="Close" onClick={() => onSettle(false)}><X size={16} /></button>
        <div className={`cfd-icon cfd-icon-${tone}`}>
          <Icon size={22} strokeWidth={2.1} />
        </div>
        <h3 id="cfd-title">{options.title}</h3>
        <p id="cfd-desc">{options.message}</p>
        {options.detail && <div className="cfd-detail">{options.detail}</div>}
        <div className="cfd-actions">
          <button type="button" className="cancel-btn" onClick={() => onSettle(false)}>
            {options.cancelLabel || "Cancel"}
          </button>
          <button ref={confirmBtnRef} type="button" className={`cfd-confirm cfd-btn-${tone}`} onClick={() => onSettle(true)}>
            {options.confirmLabel || "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}
