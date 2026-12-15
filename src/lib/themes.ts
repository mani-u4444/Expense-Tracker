import raw from "./themes.json";

/**
 * Colour themes. A theme sets the accent colour (and a matching sidebar and page tint) for the whole app; light/dark
 * "appearance" is a separate, per-device choice. The preset values live in themes.json so the stylesheet generator
 * (scripts/gen-theme-css.mjs) and the app always agree.
 */
export type ThemePreset = { id: string; label: string; accent: string; sidebar: string; bg: string };
export const THEMES: ThemePreset[] = raw.themes;
export const DEFAULT_THEME: string = raw.default;
export const THEME_STORAGE_KEY = "dailywise-theme";
export const CUSTOM_THEME = "custom";

export const isHexColor = (value: unknown): value is string => typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
export const isThemeId = (value: unknown): value is string => typeof value === "string" && (value === CUSTOM_THEME || THEMES.some(theme => theme.id === value));

function channels(hex: string) {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
}
function luminance(hex: string) {
  const [r, g, b] = channels(hex).map(c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const toHex = (rgb: number[]) => `#${rgb.map(c => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("")}`;

/** Button text is white, so a custom accent that is too light is darkened until white text stays readable (contrast >= 3:1). */
export function readableAccent(hex: string): string {
  if (!isHexColor(hex)) return THEMES[0].accent;
  let color = hex.toLowerCase();
  for (let i = 0; i < 40 && 1.05 / (luminance(color) + 0.05) < 3; i++) color = toHex(channels(color).map(c => c * 0.93));
  return color;
}

/** Everything a theme needs, resolved. Presets come from themes.json; "custom" derives its sidebar from the chosen accent. */
export function resolveTheme(id: unknown, accent?: unknown) {
  if (id === CUSTOM_THEME && isHexColor(accent)) {
    const fixed = readableAccent(accent);
    return { id: CUSTOM_THEME, accent: fixed, sidebar: `color-mix(in srgb, ${fixed} 24%, #0b0f1a)`, bg: null as string | null };
  }
  const preset = THEMES.find(theme => theme.id === id) ?? THEMES[0];
  return { id: preset.id, accent: preset.accent, sidebar: preset.sidebar, bg: preset.bg };
}

/** Browser only: switches the whole app to a theme and remembers it on this device (so the next load has no flash). */
export function applyTheme(id: unknown, accent?: unknown) {
  if (typeof document === "undefined") return;
  const theme = resolveTheme(id, accent);
  const root = document.documentElement;
  if (theme.id === DEFAULT_THEME) {
    root.removeAttribute("data-accent");
    root.style.removeProperty("--purple");
    root.style.removeProperty("--sidebar-bg");
  } else {
    root.setAttribute("data-accent", theme.id);
    if (theme.id === CUSTOM_THEME) {
      root.style.setProperty("--purple", theme.accent);
      root.style.setProperty("--sidebar-bg", theme.sidebar);
    } else {
      root.style.removeProperty("--purple");
      root.style.removeProperty("--sidebar-bg");
    }
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify({ id: theme.id, accent: theme.id === CUSTOM_THEME ? theme.accent : "" }));
  } catch {
    /* storage unavailable */
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme.id === CUSTOM_THEME ? theme.accent : theme.sidebar);
}

export function readStoredTheme(): { id: string; accent: string } {
  try {
    const saved = JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) || "null");
    if (saved && isThemeId(saved.id)) return { id: saved.id, accent: isHexColor(saved.accent) ? saved.accent : "" };
  } catch {
    /* ignore */
  }
  return { id: DEFAULT_THEME, accent: "" };
}

/**
 * Runs in <head> before the page paints, so a saved theme / dark appearance shows immediately instead of flashing the
 * default colours first. Keep it tiny and dependency free.
 */
export const MENU_SIDE_STORAGE_KEY = "dailywise-menu-side";
export const THEME_BOOT_SCRIPT = `try{var d=document.documentElement,t=JSON.parse(localStorage.getItem("${THEME_STORAGE_KEY}")||"null");if(t&&t.id&&t.id!=="${DEFAULT_THEME}"){d.setAttribute("data-accent",t.id);if(t.id==="${CUSTOM_THEME}"&&/^#[0-9a-f]{6}$/i.test(t.accent)){d.style.setProperty("--purple",t.accent);d.style.setProperty("--sidebar-bg","color-mix(in srgb, "+t.accent+" 24%, #0b0f1a)")}}var a=localStorage.getItem("penny-appearance"),k=a==="dark"||(a==="system"&&window.matchMedia&&matchMedia("(prefers-color-scheme: dark)").matches)||(!a&&localStorage.getItem("penny-dark")==="true");if(k)d.setAttribute("data-appearance","dark");if(localStorage.getItem("${MENU_SIDE_STORAGE_KEY}")==="right")d.setAttribute("data-menu-side","right")}catch(e){}`;
