/**
 * Tiny i18n for the demo: English, German, Slovak. No dependencies, no DOM at import time (so node can test it).
 *
 * Language order: ?lang= in the URL, else the saved choice (localStorage), else navigator.language(s), else English.
 * Missing keys fall back to English, then to the key itself, so a gap never shows blank text.
 * DOM helpers (static markup, switcher) live in i18n-dom.ts.
 */
import { en, type Key, type Strings } from "./strings/en.ts";
import { de } from "./strings/de.ts";
import { sk } from "./strings/sk.ts";

export type { Key };
export const LANGS = ["en", "de", "sk"] as const;
export type Lang = (typeof LANGS)[number];
export const DEFAULT_LANG: Lang = "en";
export const LANG_KEY = "aftermath:lang";
/** Endonyms for the switcher's tooltips; the buttons show the codes. */
export const LANG_NAMES: Record<Lang, string> = { en: "English", de: "Deutsch", sk: "Slovenčina" };

export const TABLES: Record<Lang, Strings> = { en, de, sk };

/** "de", "de-AT", "DE_de", " sk-SK " → the supported language, anything else → null. */
export function parseLang(raw: string | null | undefined): Lang | null {
  if (!raw) return null;
  const base = raw.trim().toLowerCase().split(/[-_]/)[0];
  return (LANGS as readonly string[]).includes(base!) ? (base as Lang) : null;
}

export function langFromSearch(search: string): Lang | null {
  return parseLang(new URLSearchParams(search).get("lang"));
}

export type DetectEnv = {
  search?: string;
  /** Saved choice, e.g. localStorage.getItem(LANG_KEY). */
  stored?: string | null;
  /** navigator.languages (preferred) or [navigator.language]. */
  navigatorLangs?: readonly string[];
};

export function detectLang(env: DetectEnv = {}): Lang {
  const fromUrl = langFromSearch(env.search ?? "");
  if (fromUrl) return fromUrl;
  const fromStore = parseLang(env.stored);
  if (fromStore) return fromStore;
  for (const l of env.navigatorLangs ?? []) {
    const p = parseLang(l);
    if (p) return p;
  }
  return DEFAULT_LANG;
}

const relative = (u: URL): string => `${u.pathname}${u.search}${u.hash}`;

/** The path + query + hash with ?lang= set (other params and the hash untouched). */
export function withLangParam(href: string, lang: Lang): string {
  const u = new URL(href);
  u.searchParams.set("lang", lang);
  return relative(u);
}

/** Remove a ?lang= we don't support (like dropInvalidModeParam). Returns the resulting relative URL. */
export function dropInvalidLangParam(
  href: string = location.href,
  historyApi: Pick<History, "replaceState"> = history,
): string {
  const u = new URL(href);
  if (!u.searchParams.has("lang") || parseLang(u.searchParams.get("lang"))) return relative(u);
  u.searchParams.delete("lang");
  historyApi.replaceState(null, "", relative(u));
  return relative(u);
}

/** Write ?lang= into the address bar without adding a history entry. Keeps ?mode=, map=free and everything else. */
export function syncLangUrl(
  lang: Lang,
  href: string = location.href,
  historyApi: Pick<History, "replaceState"> = history,
): string {
  const next = withLangParam(href, lang);
  if (next !== relative(new URL(href))) historyApi.replaceState(null, "", next);
  return next;
}

let current: Lang = DEFAULT_LANG;
export const getLang = (): Lang => current;
export function setLang(lang: Lang): void {
  current = lang;
}

const fill = (s: string, params?: Record<string, string | number>): string =>
  params ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s;

/** Translate a key for a given language (English, then the key, if it is missing). */
export function tFor(lang: Lang, key: Key, params?: Record<string, string | number>): string {
  const table = TABLES[lang] as Record<string, string>;
  const s = table[key] ?? (en as Record<string, string>)[key] ?? key;
  return fill(s, params);
}

/** Is this a key we know (e.g. a message key that came out of a saved game)? */
export const hasKey = (key: string): key is Key => key in en;

/** Translate a key for the current language. */
export function t(key: Key, params?: Record<string, string | number>): string {
  return tFor(current, key, params);
}

export type PluralCat = "one" | "few" | "other" | "frac";
/** English/German: 1 → one. Slovak: 1 → one, 2-4 → few, 0 and 5+ → other. Non-integers → frac (Slovak: "1,5 dňa"). */
export function pluralCat(lang: Lang, n: number): PluralCat {
  if (!Number.isInteger(n)) return "frac";
  if (n === 1) return "one";
  if (lang === "sk" && n >= 2 && n <= 4) return "few";
  return "other";
}

/** Counted noun: looks up `${base}.one|few|other|frac`; `{n}` is the formatted number. */
export function tnFor(lang: Lang, base: string, n: number, params: Record<string, string | number> = {}): string {
  const cat = pluralCat(lang, n);
  const table = TABLES[lang] as Record<string, string>;
  const key = (table[`${base}.${cat}`] !== undefined ? `${base}.${cat}` : `${base}.other`) as Key;
  return tFor(lang, key, { ...params, n: fmtNumFor(lang, n) });
}
export const tn = (base: string, n: number, params?: Record<string, string | number>): string => tnFor(current, base, n, params);

/** 1.5 → "1.5" (en) or "1,5" (de, sk). Strings pass through with the same rule. */
export function fmtNumFor(lang: Lang, n: number | string): string {
  const s = String(n);
  return lang === "en" ? s : s.replace(".", ",");
}
export const fmtNum = (n: number | string): string => fmtNumFor(current, n);

/** Rows of the readable list for the review pack: [key, en, de, sk]. */
export function allRows(): [string, string, string, string][] {
  return (Object.keys(en) as Key[]).map((k) => [k, en[k], de[k], sk[k]]);
}

/** Read the choice the page should use right now (browser only). Falls back to English where storage is blocked. */
export function resolveLang(): Lang {
  let stored: string | null = null;
  try {
    stored = localStorage.getItem(LANG_KEY);
  } catch {
    /* private mode */
  }
  const navLangs = typeof navigator !== "undefined" ? (navigator.languages?.length ? navigator.languages : [navigator.language]) : [];
  return detectLang({ search: window.location.search, stored, navigatorLangs: navLangs });
}
