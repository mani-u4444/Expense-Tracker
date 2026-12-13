// Generates src/app/themes.css from the app's existing stylesheets and src/lib/themes.json.
//   node scripts/gen-theme-css.mjs
// The app's brand colour is a violet that appears, in ~200 slightly different shades, in ~300 declarations. For every such
// declaration this writes an override that derives the same shade from the theme's accent (var(--purple)), so one variable
// recolours the whole UI. Overrides use :where(...) so they add NO specificity: they follow the original cascade (including
// the .dark-app rules) and only apply when a non-default theme is active. The Classic theme adds nothing: it is byte-identical
// to the app as it was. Re-run this whenever a stylesheet changes; commit the result.
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, "src/app");
const themes = JSON.parse(fs.readFileSync(path.join(root, "src/lib/themes.json"), "utf8"));
const BASE = [0x74, 0x66, 0xeb]; // #7466eb, the default accent
const PREFIX = ':where(html[data-accent]:not([data-accent="violet"]))';

// Cascade order = the @import order in globals.css, then globals.css itself.
const globals = fs.readFileSync(path.join(dir, "globals.css"), "utf8");
const order = [...[...globals.matchAll(/@import\s+"\.\/([^"]+\.css)"/g)].map(m => m[1]).filter(f => !["themes.css", "new-features.css"].includes(f)), "globals.css"];
const all = fs.readdirSync(dir).filter(f => f.endsWith(".css") && !["themes.css", "new-features.css"].includes(f));
const missing = all.filter(f => !order.includes(f));
if (missing.length) console.warn("note: stylesheets not imported by globals.css (their rules are not themed):", missing.join(", "));

const hsl = ([r, g, b]) => {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s, l];
};
const isAccent = rgb => { const [h, s] = hsl(rgb); return h >= 235 && h <= 285 && s >= 0.2; };
const TOKEN = /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})(?![0-9a-fA-F])|rgba?\(\s*\d+\s*[, ]\s*\d+\s*[, ]\s*\d+\s*(?:[,/]\s*[\d.]+%?\s*)?\)/g;

function parseColor(text) {
  if (text[0] === "#") {
    let h = text.slice(1);
    if (h.length <= 4) h = h.split("").map(c => c + c).join("");
    return { rgb: [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  const m = /rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)\s*(?:[,/]\s*([\d.]+)(%?)\s*)?\)/.exec(text);
  if (!m) return null;
  return { rgb: [+m[1], +m[2], +m[3]], a: m[4] === undefined ? 1 : m[5] ? +m[4] / 100 : +m[4] };
}

const cache = new Map();
function fit(rgb) {
  const key = rgb.join(",");
  if (cache.has(key)) return cache.get(key);
  let expr;
  if (Math.hypot(rgb[0] - BASE[0], rgb[1] - BASE[1], rgb[2] - BASE[2]) < 7) expr = "var(--purple)";
  else {
    const luma = Math.round(0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]);
    let best = { err: Infinity, T: "white", t: 0, u: 0 };
    for (const [name, T] of [["white", 255], ["black", 0]]) {
      for (let t = 0; t <= 100; t++) {
        const base = BASE.map(x => x * (1 - t / 100) + T * (t / 100));
        for (let u = 0; u <= 90; u++) {
          const err = base.reduce((s, x, i) => s + (x * (1 - u / 100) + luma * (u / 100) - rgb[i]) ** 2, 0);
          if (err < best.err - 1e-9) best = { err, T: name, t, u };
        }
      }
    }
    expr = "var(--purple)";
    if (best.t > 0) expr = `color-mix(in srgb, ${expr} ${100 - best.t}%, ${best.T})`;
    if (best.u > 0) { const gray = luma.toString(16).padStart(2, "0"); expr = `color-mix(in srgb, ${expr} ${100 - best.u}%, #${gray}${gray}${gray})`; }
  }
  cache.set(key, expr);
  return expr;
}

function recolor(value) {
  let changed = false;
  const out = value.replace(TOKEN, token => {
    const c = parseColor(token);
    if (!c || c.a === 0 || !isAccent(c.rgb)) return token;
    changed = true;
    const expr = fit(c.rgb);
    return c.a < 0.999 ? `color-mix(in srgb, ${expr} ${Math.round(c.a * 1000) / 10}%, transparent)` : expr;
  });
  return changed ? out : null;
}

// Pass 1: every declaration, in cascade order.
const records = [];
for (const file of order) {
  postcss.parse(fs.readFileSync(path.join(dir, file), "utf8"), { from: file }).walkRules(rule => {
    const chain = [];
    for (let p = rule.parent; p && p.type === "atrule"; p = p.parent) chain.unshift(p);
    if (chain.some(a => /keyframes$/i.test(a.name) || a.name === "font-face")) return;
    const ctx = chain.map(a => `@${a.name} ${a.params}`).join(" > ");
    rule.each(node => {
      if (node.type !== "decl") return;
      records.push({ rule, chain, key: `${ctx}||${rule.selector}||${node.prop}`, decl: node, next: node.prop.startsWith("--") ? null : recolor(node.value) });
    });
  });
}
// A later, non-accent declaration of the same property on the same selector wins in the original cascade: do not override it.
const lastPlain = new Map();
records.forEach((r, i) => { if (r.next === null) lastPlain.set(r.key, i); });
const wanted = records.map((r, i) => r.next !== null && !(lastPlain.get(r.key) > i));

// Pass 2: emit one override rule per source rule, wrapped in the same at-rules.
const out = [];
let count = 0;
const done = new Set();
records.forEach((r, i) => {
  if (!wanted[i] || done.has(r.rule)) return;
  done.add(r.rule);
  const selectors = r.rule.selectors.map(s => s.trim()).filter(s => !/^(:root|html)(?![\w-])/.test(s));
  if (!selectors.length) return;
  const rule = postcss.rule({ selectors: selectors.map(s => `${PREFIX} ${s}`) });
  records.forEach((q, j) => { if (q.rule === r.rule && wanted[j]) { rule.append(postcss.decl({ prop: q.decl.prop, value: q.next, important: q.decl.important })); count++; } });
  let node = rule;
  for (let k = r.chain.length - 1; k >= 0; k--) { const wrap = r.chain[k].clone({ nodes: [] }); wrap.append(node); node = wrap; }
  out.push(node.toString());
});

const presets = themes.themes.filter(t => t.id !== themes.default).map(t => `html[data-accent="${t.id}"]{--purple:${t.accent};--sidebar-bg:${t.sidebar};--bg:${t.bg}}`).join("\n");
const css = `/* GENERATED by scripts/gen-theme-css.mjs from the app's stylesheets and src/lib/themes.json. Do not edit by hand. */
/* Theme variables. Classic (violet) is the default and adds nothing. A "custom" accent sets --purple/--sidebar-bg inline. */
${presets}
/* Sidebar tone follows the theme. */
:where(html[data-accent]:not([data-accent="violet"])) .sidebar{background:var(--sidebar-bg)}
:where(html[data-accent]:not([data-accent="violet"])) .dark-app .sidebar{background:color-mix(in srgb, var(--sidebar-bg) 72%, black)}
/* Dark appearance: no white flash before the app mounts. */
html[data-appearance="dark"] body{background:#111625}
/* Recoloured violet shades (${count} declarations in ${out.length} rules). */
${out.join("\n")}
`;
fs.writeFileSync(path.join(dir, "themes.css"), css);
console.log(`themes.css: ${out.length} rules, ${count} declarations, ${cache.size} distinct violet shades mapped, ${(css.length / 1024).toFixed(1)} KB`);
