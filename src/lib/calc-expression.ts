/**
 * Safe arithmetic for the amount field's built-in calculator. No eval: a small tokenizer and recursive-descent parser.
 * Supports + - × ÷ ( ) % and decimals, e.g. "12+8×2", "(120+30)/3", "250-10%", "200*15%".
 * Percent works like a pocket calculator: "200+10%" = 220, "200-10%" = 180, "200*10%" = 20, "50%" = 0.5.
 */
export type CalcResult = { ok: true; value: number; isExpression: boolean } | { ok: false; error: string; empty: boolean };

const MAX_LENGTH = 80;
const MAX_DEPTH = 24;
const MAX_ABS = 1e12;
const HELP = "Enter a number, or a sum like 12+8×2";

type Token = { t: "num"; v: number } | { t: "op"; v: "+" | "-" | "*" | "/" } | { t: "(" | ")" | "%" };
class CalcError extends Error {}

/** Characters the amount field accepts while typing (anything else is dropped). */
export const allowedCalcChars = (text: string) => text.replace(/[^0-9.,+\-*/xX×÷−–—()%\s]/g, "");

function tokenize(source: string): Token[] {
  // "5 5" must not quietly become 55: a space between digits means a mistake, not a bigger number.
  if (/[\d.]\s+[\d.]/.test(source)) throw new CalcError("Check the sum — something is missing.");
  const text = source.replace(/[−–—]/g, "-").replace(/[×xX✕]/g, "*").replace(/÷/g, "/").replace(/[\s,]/g, "");
  const tokens: Token[] = [];
  for (let i = 0; i < text.length; ) {
    const c = text[i];
    if ((c >= "0" && c <= "9") || c === ".") {
      let j = i;
      let dots = 0;
      let digits = 0;
      while (j < text.length && ((text[j] >= "0" && text[j] <= "9") || text[j] === ".")) {
        if (text[j] === ".") dots++;
        else digits++;
        j++;
      }
      if (dots > 1 || digits === 0) throw new CalcError("That number has too many decimal points.");
      tokens.push({ t: "num", v: Number(text.slice(i, j)) });
      i = j;
    } else if (c === "+" || c === "-" || c === "*" || c === "/") {
      tokens.push({ t: "op", v: c });
      i++;
    } else if (c === "(" || c === ")" || c === "%") {
      tokens.push({ t: c });
      i++;
    } else throw new CalcError("Use only numbers and + − × ÷ ( ) %");
  }
  return tokens;
}

type Val = { v: number; pct: boolean };

function parse(tokens: Token[]): Val {
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (t: Token | undefined, ...ops: string[]) => t?.t === "op" && ops.includes(t.v);
  const guard = (n: number) => {
    if (!Number.isFinite(n) || Math.abs(n) > MAX_ABS) throw new CalcError("That number is too large.");
    return n;
  };
  function expr(depth: number): Val {
    let left = term(depth);
    while (isOp(peek(), "+", "-")) {
      const op = (tokens[pos++] as { v: string }).v;
      const right = term(depth);
      const delta = right.pct ? left.v * right.v : right.v; // "200+10%" adds 10% of 200
      left = { v: guard(op === "+" ? left.v + delta : left.v - delta), pct: false };
    }
    return left;
  }
  function term(depth: number): Val {
    let left = factor(depth);
    while (isOp(peek(), "*", "/")) {
      const op = (tokens[pos++] as { v: string }).v;
      const right = factor(depth);
      if (op === "/" && right.v === 0) throw new CalcError("You can't divide by zero.");
      left = { v: guard(op === "*" ? left.v * right.v : left.v / right.v), pct: false };
    }
    return left;
  }
  function factor(depth: number): Val {
    if (depth > MAX_DEPTH) throw new CalcError("That is too complicated.");
    if (isOp(peek(), "+", "-")) {
      const sign = (tokens[pos++] as { v: string }).v;
      const inner = factor(depth + 1);
      return { v: sign === "-" ? -inner.v : inner.v, pct: inner.pct };
    }
    let v = primary(depth);
    let pct = false;
    while (peek()?.t === "%") {
      pos++;
      v = guard(v / 100);
      pct = true;
    }
    return { v, pct };
  }
  function primary(depth: number): number {
    const token = tokens[pos];
    if (token?.t === "num") {
      pos++;
      return guard(token.v);
    }
    if (token?.t === "(") {
      pos++;
      const inner = expr(depth + 1);
      if (tokens[pos]?.t !== ")") throw new CalcError("Close the bracket with ).");
      pos++;
      return inner.v;
    }
    throw new CalcError(token ? "Check the sum — something is missing." : "Finish the sum — it ends with an operator.");
  }
  const result = expr(0);
  if (pos < tokens.length) throw new CalcError(tokens[pos].t === ")" ? "There is a ) without a matching (." : "Check the sum — something is missing.");
  return result;
}

export function evaluateExpression(input: string): CalcResult {
  const text = String(input ?? "");
  if (!text.trim()) return { ok: false, error: "", empty: true };
  if (text.length > MAX_LENGTH) return { ok: false, error: "That is too long for a quick sum.", empty: false };
  try {
    const tokens = tokenize(text);
    if (!tokens.length) return { ok: false, error: HELP, empty: false };
    const { v } = parse(tokens);
    const value = Math.round((v + Number.EPSILON) * 100) / 100;
    return { ok: true, value: Object.is(value, -0) ? 0 : value, isExpression: !(tokens.length === 1 && tokens[0].t === "num") };
  } catch (error) {
    return { ok: false, error: error instanceof CalcError ? error.message : HELP, empty: false };
  }
}

/** 28 -> "28", 12.5 -> "12.5", 3.1 -> "3.1" (what the amount field stores). */
export const formatAmount = (value: number) => String(Math.round((value + Number.EPSILON) * 100) / 100);
