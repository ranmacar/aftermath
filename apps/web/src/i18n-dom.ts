/**
 * Browser side of i18n: pick the language at startup, translate the static markup in index.html
 * (data-i18n="key", data-i18n-aria, data-i18n-title, data-i18n-placeholder), the language switcher,
 * and the MapLibre control titles. Changing language reloads the page (state lives in the URL).
 */
import {
  LANGS, LANG_KEY, LANG_NAMES, TABLES, dropInvalidLangParam, getLang, resolveLang, setLang, syncLangUrl, t,
  type Key, type Lang,
} from "./i18n.ts";

/** Resolve the language, set <html lang>, translate the static markup, and mount the switchers. Call once, first. */
export function initI18n(): Lang {
  dropInvalidLangParam();
  const lang = resolveLang();
  setLang(lang);
  document.documentElement.lang = lang;
  applyStatic(document);
  for (const host of document.querySelectorAll<HTMLElement>("[data-lang-switch]")) mountLangSwitch(host);
  return lang;
}

/** Translate everything marked with data-i18n* under `root`. Safe to call again. */
export function applyStatic(root: ParentNode): void {
  for (const n of root.querySelectorAll<HTMLElement>("[data-i18n]")) n.textContent = t(n.dataset.i18n as Key);
  for (const n of root.querySelectorAll<HTMLElement>("[data-i18n-aria]")) n.setAttribute("aria-label", t(n.dataset.i18nAria as Key));
  for (const n of root.querySelectorAll<HTMLElement>("[data-i18n-title]")) n.title = t(n.dataset.i18nTitle as Key);
  for (const n of root.querySelectorAll<HTMLInputElement>("[data-i18n-placeholder]")) n.placeholder = t(n.dataset.i18nPlaceholder as Key);
}

/** Save the choice, put ?lang= in the address bar (keeps ?mode= and the rest), and reload in that language. */
export function chooseLang(lang: Lang): void {
  if (lang === getLang()) return;
  try {
    localStorage.setItem(LANG_KEY, lang);
  } catch {
    /* private mode: the URL still carries it */
  }
  syncLangUrl(lang);
  window.location.reload();
}

/** EN | DE | SK buttons. Pass a container; returns the switcher element. */
export function mountLangSwitch(host: HTMLElement): HTMLElement {
  const group = document.createElement("div");
  group.className = "lang-switch";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", t("lang.label"));
  for (const lang of LANGS) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = lang.toUpperCase();
    b.lang = lang;
    b.title = LANG_NAMES[lang];
    b.dataset.lang = lang;
    const on = lang === getLang();
    b.classList.toggle("is-on", on);
    b.setAttribute("aria-pressed", String(on));
    b.addEventListener("click", () => chooseLang(lang));
    // Don't let a tap here start a look-drag or walk input underneath.
    b.addEventListener("pointerdown", (e) => e.stopPropagation());
    group.append(b);
  }
  host.append(group);
  return group;
}

/** MapLibre `locale` option: the control titles in the current language. */
export function mapLocale(lang: Lang = getLang()): Record<string, string> {
  const out: Record<string, string> = {};
  const table = TABLES[lang] as Record<string, string>;
  for (const k of Object.keys(TABLES.en)) {
    if (k.startsWith("maplibre.")) out[k.slice("maplibre.".length)] = table[k] ?? "";
  }
  return out;
}
