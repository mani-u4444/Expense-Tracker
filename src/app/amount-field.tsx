"use client";

import "./new-features.css";
import { useLayoutEffect, useRef, useState } from "react";
import { Calculator, X } from "lucide-react";
import { allowedCalcChars, evaluateExpression, formatAmount } from "@/lib/calc-expression";

const KEYS = [["C", "(", ")", "÷"], ["7", "8", "9", "×"], ["4", "5", "6", "−"], ["1", "2", "3", "+"], ["0", ".", "⌫", "%"]];
const OPERATORS = "+−×÷";

/**
 * Amount input with a built-in calculator. Type a number, or a sum such as 12+8×2 or (120+30)/3; the result is what the
 * form receives (live), so Save always uses the calculated amount. The keypad button opens an on-screen calculator.
 */
export default function AmountField({ value, onChange, currency, autoFocus = false }: { value: string; onChange: (value: string) => void; currency: string; autoFocus?: boolean }) {
  const [text, setText] = useState(String(value ?? ""));
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const caret = useRef<number | null>(null);
  const result = evaluateExpression(text);
  const money = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency }).format(n);

  // If the form changes the amount from outside (a different transaction, or "add another"), follow it.
  const [seen, setSeen] = useState(String(value ?? ""));
  const incoming = String(value ?? "");
  if (incoming !== seen) {
    setSeen(incoming);
    const mine = result.ok ? formatAmount(result.value) : "";
    if (incoming !== mine && !(!result.ok && incoming === "")) setText(incoming);
  }

  useLayoutEffect(() => {
    const el = inputRef.current;
    if (caret.current !== null && el) {
      try { el.setSelectionRange(caret.current, caret.current); } catch { /* not focusable */ }
      caret.current = null;
    }
  });

  const update = (raw: string) => {
    const next = allowedCalcChars(raw);
    setText(next);
    const r = evaluateExpression(next);
    onChange(r.ok ? formatAmount(r.value) : "");
  };
  const finish = () => { if (result.ok && result.isExpression) { update(formatAmount(result.value)); caret.current = null; } };

  function press(key: string) {
    const el = inputRef.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    if (key === "C") { update(""); caret.current = 0; return; }
    if (key === "⌫") {
      const from = start === end ? Math.max(0, start - 1) : start;
      update(text.slice(0, from) + text.slice(end));
      caret.current = from;
      return;
    }
    let before = text.slice(0, start);
    const after = text.slice(end);
    if (OPERATORS.includes(key) && before && OPERATORS.includes(before.slice(-1)) && !after) before = before.slice(0, -1); // a new operator replaces the last one
    update(before + key + after);
    caret.current = before.length + key.length;
  }

  return <div className="tx-amount">
    <div className="amount-input tx-amount-input">
      <span>{currency}</span>
      <input
        ref={inputRef}
        type="text"
        aria-label="Amount"
        autoComplete="off"
        autoFocus={autoFocus}
        inputMode={open ? "none" : "decimal"}
        placeholder="0.00"
        value={text}
        onChange={event => update(event.target.value)}
        onBlur={finish}
        onKeyDown={event => {
          if (event.key === "Enter") { event.preventDefault(); finish(); }
          if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); }
        }}
      />
      <button type="button" className={`calc-toggle ${open ? "on" : ""}`} aria-label={open ? "Close calculator" : "Open calculator"} aria-expanded={open} title="Calculator" onMouseDown={event => event.preventDefault()} onClick={() => { setOpen(v => !v); inputRef.current?.focus(); }}>
        {open ? <X size={18} /> : <Calculator size={18} />}
      </button>
    </div>
    <div className="amount-hint" aria-live="polite">
      {!text.trim() ? <span>Type the amount, or tap the calculator to add things up (like 12+8×2)</span>
        : result.ok ? (result.isExpression ? <strong>= {money(result.value)}</strong> : result.value <= 0 ? <span className="warn">The amount must be more than zero</span> : null)
        : <span className="warn">{result.error}</span>}
    </div>
    {open && <div className="calc-pad" role="group" aria-label="Calculator">
      <div className="calc-display"><span>{text || "0"}</span><strong>{result.ok ? `= ${money(result.value)}` : ""}</strong></div>
      <div className="calc-grid">
        {KEYS.flat().map(key => <button key={key} type="button" aria-label={key === "⌫" ? "Backspace" : key === "C" ? "Clear" : key} className={`${OPERATORS.includes(key) ? "op" : ""} ${key === "C" || key === "⌫" ? "fn" : ""}`} onMouseDown={event => event.preventDefault()} onClick={() => press(key)}>{key}</button>)}
      </div>
      <button type="button" className="calc-equals" onMouseDown={event => event.preventDefault()} onClick={() => { finish(); setOpen(false); }}>{result.ok && result.isExpression ? `Use ${money(result.value)}` : "Done"}</button>
    </div>}
  </div>;
}
