import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { syncModeUrl } from "./demo-url.ts";
import {
  LANGS, TABLES, allRows, detectLang, dropInvalidLangParam, fmtNumFor, hasKey, langFromSearch, parseLang, pluralCat,
  syncLangUrl, tFor, tnFor, withLangParam, type Lang,
} from "./i18n.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, "../../..");
const read = (...p: string[]) => fs.readFileSync(path.join(...p), "utf8");
const keys = Object.keys(TABLES.en);
const others = LANGS.filter((l) => l !== "en");

test("every key exists in all three languages, with no extras", () => {
  for (const l of others) {
    const have = new Set(Object.keys(TABLES[l]));
    assert.deepEqual(keys.filter((k) => !have.has(k)), [], `${l} is missing keys`);
    assert.deepEqual([...have].filter((k) => !(k in TABLES.en)), [], `${l} has keys English lacks`);
  }
});

test("no empty strings in any language", () => {
  for (const l of LANGS) for (const [k, v] of Object.entries(TABLES[l])) {
    assert.equal(typeof v, "string", `${l}:${k}`);
    assert.ok(v.trim().length > 0, `${l}:${k} is empty`);
  }
});

test("placeholders and inline tags match English in every language", () => {
  const ph = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!).sort().join(",");
  const tags = (s: string) => [...s.matchAll(/<\/?(\w+)>/g)].map((m) => m[0]).sort().join(",");
  for (const l of others) for (const k of keys) {
    const en = (TABLES.en as Record<string, string>)[k]!, x = (TABLES[l] as Record<string, string>)[k]!;
    assert.equal(ph(x), ph(en), `${l}:${k} placeholders differ: ${x}`);
    assert.equal(tags(x), tags(en), `${l}:${k} tags differ: ${x}`);
  }
});

test("German and Slovak are really translated (only a short allowlist matches English)", () => {
  // Same word in all three on purpose: names of screens and universal tokens.
  const same = new Set(["mode.loop", "loop.card.ok", "chat.title" /* "Chat" in de and sk too */]);
  const sameDe = new Set([...same, "chat.live" /* "Live" is German too */, "mode.habitat", "loop.tuning" /* dev-only ?tuning= label, "Tuning" is German too */]);
  for (const l of others) {
    const allow = l === "de" ? sameDe : same;
    const untranslated = keys.filter((k) => (TABLES[l] as Record<string, string>)[k] === (TABLES.en as Record<string, string>)[k] && !allow.has(k));
    assert.deepEqual(untranslated, [], `${l} still English: ${untranslated.join(", ")}`);
  }
});

test("every key the code asks for exists (static t(\"…\") calls, index.html markup, sim message keys)", () => {
  const src = fs.readdirSync(here).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const used = new Set<string>();
  for (const f of src) {
    const txt = read(here, f);
    for (const m of txt.matchAll(/\bt\(\s*"([\w.-]+)"/g)) used.add(m[1]!);
    for (const m of txt.matchAll(/\bt\(\s*[^"]*?\?\s*"([\w.-]+)"\s*:\s*"([\w.-]+)"/g)) { used.add(m[1]!); used.add(m[2]!); }
    for (const m of txt.matchAll(/\btn\(\s*"([\w.-]+)"/g)) used.add(`${m[1]}.other`);
  }
  const html = read(here, "../index.html");
  for (const m of html.matchAll(/data-i18n(?:-aria|-title|-placeholder)?="([\w.-]+)"/g)) used.add(m[1]!);
  const missing = [...used].filter((k) => !hasKey(k));
  assert.deepEqual(missing, [], `keys used in code but not in the table: ${missing.join(", ")}`);

  // Families built at runtime: t(`quest.${id}.prompt`), t(`stage.${id}`), t(`hex.…`), t(`res.…`), t(`loop.stage.…`), ev.<sim key>.
  const fam: string[] = [];
  for (const q of ["solar", "dig", "rise"]) fam.push(`quest.${q}.prompt`);
  const stages = read(here, "stages.ts");
  for (const m of stages.matchAll(/\{ id: "([\w-]+)", label: /g)) fam.push(`stage.${m[1]}`);
  for (const h of ["forest", "field", "water", "ruin", "city"]) fam.push(`hex.${h}`, `hex.to.${h}`, `hex.from.${h}`, `hex.at.${h}`);
  for (const r of ["food", "wood", "stone", "scrap"]) fam.push(`res.${r}`);
  for (const s of ["solar", "dig", "floor1", "floor2", "floor3", "floor4"]) fam.push(`loop.stage.${s}`);
  const loop = read(repo, "packages/sim/src/loop/loop.ts");
  const simKeys = [...loop.matchAll(/\bk: (?:"(\w+)"|[^,}]*\? "(\w+)" : "(\w+)")/g)].flatMap((m) => [m[1], m[2], m[3]].filter(Boolean) as string[]);
  assert.ok(simKeys.length >= 20, `found only ${simKeys.length} sim message keys`);
  for (const k of simKeys) fam.push(`ev.${k}`);
  for (const k of ["moved-in", "soft-end"]) fam.push(`loop.over.${k}`);
  const gone = fam.filter((k) => !hasKey(k));
  assert.deepEqual(gone, [], `missing: ${gone.join(", ")}`);
  // The stage names in the sim and the keys here agree.
  const stageIds = [...loop.matchAll(/STAGE_LABEL: Record<StageId, string> = \{([^}]*)\}/g)][0]![1]!;
  for (const m of stageIds.matchAll(/(\w+): "/g)) assert.ok(hasKey(`loop.stage.${m[1]}`), `loop.stage.${m[1]}`);
});

test("parseLang accepts region tags and rejects everything else", () => {
  assert.equal(parseLang("de"), "de");
  assert.equal(parseLang("de-AT"), "de");
  assert.equal(parseLang("DE_de"), "de");
  assert.equal(parseLang(" sk-SK "), "sk");
  assert.equal(parseLang("en-GB"), "en");
  assert.equal(parseLang("cs"), null);
  assert.equal(parseLang("slovak"), null);
  assert.equal(parseLang(""), null);
  assert.equal(parseLang(null), null);
  assert.equal(parseLang(undefined), null);
});

test("detectLang: ?lang= beats saved choice beats navigator beats English", () => {
  assert.equal(detectLang(), "en");
  assert.equal(detectLang({ navigatorLangs: ["fr-FR", "de-DE", "sk"] }), "de");
  assert.equal(detectLang({ navigatorLangs: ["fr-FR"] }), "en");
  assert.equal(detectLang({ stored: "sk", navigatorLangs: ["de-DE"] }), "sk");
  assert.equal(detectLang({ search: "?lang=de", stored: "sk", navigatorLangs: ["sk"] }), "de");
  assert.equal(detectLang({ search: "?mode=walk&map=free&lang=SK" }), "sk");
  // Junk falls through to the next source instead of to English.
  assert.equal(detectLang({ search: "?lang=fr", stored: "sk" }), "sk");
  assert.equal(detectLang({ search: "?lang=fr", stored: "xx", navigatorLangs: ["de"] }), "de");
  assert.equal(detectLang({ search: "?lang=en", stored: "de", navigatorLangs: ["de"] }), "en");
  assert.equal(langFromSearch("?lang=de"), "de");
  assert.equal(langFromSearch("?mode=loop"), null);
});

function fakeHistory(): { calls: string[]; replaceState: History["replaceState"] } {
  const calls: string[] = [];
  return { calls, replaceState: ((_s, _t, url) => { calls.push(String(url)); }) as History["replaceState"] };
}

test("lang URL param: set, keep other params and hash, no-op when already right, drop junk", () => {
  const base = "https://ranmacar.github.io/aftermath/play/?mode=walk&map=free&procedural=1#x";
  assert.equal(withLangParam(base, "de"), "/aftermath/play/?mode=walk&map=free&procedural=1&lang=de#x");
  assert.equal(withLangParam("https://x.test/p/?lang=sk&mode=loop", "de"), "/p/?lang=de&mode=loop");
  const h = fakeHistory();
  assert.equal(syncLangUrl("sk", base, h), "/aftermath/play/?mode=walk&map=free&procedural=1&lang=sk#x");
  assert.deepEqual(h.calls, ["/aftermath/play/?mode=walk&map=free&procedural=1&lang=sk#x"]);
  const h2 = fakeHistory();
  syncLangUrl("de", "https://x.test/p/?lang=de", h2);
  assert.deepEqual(h2.calls, []);
  const h3 = fakeHistory();
  assert.equal(dropInvalidLangParam("https://x.test/p/?lang=fr&mode=loop", h3), "/p/?mode=loop");
  assert.deepEqual(h3.calls, ["/p/?mode=loop"]);
  const h4 = fakeHistory();
  dropInvalidLangParam("https://x.test/p/?lang=de&mode=loop", h4);
  assert.deepEqual(h4.calls, []);
});

test("mode sync keeps ?lang= and map=free (?mode= links still work in every language)", () => {
  for (const l of LANGS) {
    const h = fakeHistory();
    const next = syncModeUrl("habitat", `https://x.test/aftermath/play/?lang=${l}&mode=farm`, h);
    assert.equal(next, `/aftermath/play/?lang=${l}&mode=habitat&map=free`);
    const back = syncModeUrl("map", `https://x.test/aftermath/play/?lang=${l}&mode=walk&map=free`, fakeHistory());
    assert.equal(back, `/aftermath/play/?lang=${l}&map=free`);
  }
});

test("plural categories: English/German one vs other, Slovak one/few/other, fractions", () => {
  const cats = (l: Lang) => [0, 1, 2, 4, 5, 11, 1.5].map((n) => pluralCat(l, n));
  assert.deepEqual(cats("en"), ["other", "one", "other", "other", "other", "other", "frac"]);
  assert.deepEqual(cats("de"), ["other", "one", "other", "other", "other", "other", "frac"]);
  assert.deepEqual(cats("sk"), ["other", "one", "few", "few", "other", "other", "frac"]);
  assert.equal(tnFor("en", "n.day", 1), "1 day");
  assert.equal(tnFor("en", "n.day", 2), "2 days");
  assert.equal(tnFor("de", "n.day", 1), "1\u00a0Tag");
  assert.equal(tnFor("de", "n.day", 1.5), "1,5\u00a0Tage");
  assert.equal(tnFor("sk", "n.day", 1), "1\u00a0deň");
  assert.equal(tnFor("sk", "n.day", 3), "3\u00a0dni");
  assert.equal(tnFor("sk", "n.day", 5), "5\u00a0dní");
  assert.equal(tnFor("sk", "n.day", 1.5), "1,5\u00a0dňa");
  assert.equal(tnFor("sk", "loop.recap.storms", 3, {}), "<strong>3</strong> prečkané búrky");
  // Every counted noun has all four forms in every language.
  for (const l of LANGS) for (const base of ["n.day", "loop.recap.days", "loop.recap.collapses", "loop.recap.storms"])
    for (const f of ["one", "few", "other", "frac"]) assert.ok(`${base}.${f}` in TABLES[l], `${l}:${base}.${f}`);
});

test("t(): fills params, falls back to English and then to the key, formats numbers by language", () => {
  assert.equal(tFor("de", "cell.zoom", { res: 10 }), "Hineinzoomen · H3 r10");
  assert.equal(tFor("sk", "digout.signal", { pct: 42 }), "Signál kapsuly · 42\u00a0%");
  assert.equal(tFor("en", "loop.day", { d: 3 }), "Day 3");
  assert.equal(tFor("en", "loop.day"), "Day {d}"); // unknown params are left visible, not blanked
  assert.equal(tFor("de", "no.such.key" as never), "no.such.key");
  assert.equal(fmtNumFor("en", 1.5), "1.5");
  assert.equal(fmtNumFor("de", 1.5), "1,5");
  assert.equal(fmtNumFor("sk", "2.5"), "2,5");
  assert.equal(hasKey("mode.map"), true);
  assert.equal(hasKey("mode.nope"), false);
  assert.ok(allRows().length === keys.length && allRows().every((r) => r.length === 4));
});

test("English keeps the exact words the demo checks and the landing links rely on", () => {
  assert.equal(TABLES.en["unlock.free"], "Free maps only");
  assert.equal(TABLES.en["mode.habitat"], "Farm");
  assert.equal(TABLES.en["mode.walk"], "Build");
  assert.equal(TABLES.en["mode.loop"], "Loop");
});

// ---- docs/i18n: the translated landing sources keep the structure of the English ones
const THEME_IDS = ["README", "long-game", "open-design", "resilience-seed-pods", "sanctuary-not-conquest", "stewardship", "tree-habitats-agroforestry"];
const shape = (md: string) => {
  const lines = md.split("\n").filter((l) => !/^\s*<!--.*-->\s*$/.test(l));
  return {
    headings: lines.filter((l) => /^#{1,4}\s/.test(l)).map((l) => l.match(/^#+/)![0].length).join(""),
    bullets: lines.filter((l) => /^\s*(?:[-*]|\d+\.)\s/.test(l)).length,
    links: [...md.matchAll(/\]\(([^)]+)\)/g)].map((m) => m[1]!).sort().join(" "),
    bold: [...md.matchAll(/\*\*[^*]+\*\*/g)].length,
  };
};
test("docs/i18n: German and Slovak pages exist and mirror the English structure (headings, bullets, links)", () => {
  for (const l of others) {
    for (const id of THEME_IDS) {
      const f = path.join(repo, "docs/i18n", l, "themes", `${id}.md`);
      assert.ok(fs.existsSync(f), `missing ${f}`);
      const a = shape(read(repo, "docs/themes", `${id}.md`)), b = shape(read(f));
      assert.deepEqual(b, a, `${l}/themes/${id}.md differs in structure from the English page`);
    }
    // VISION: everything but the internal TODO line and the "Open questions for Martin" section.
    const en = read(repo, "docs/VISION.md").split(/^## Open questions for Martin/m)[0]!.split("\n").filter((x) => !/TODO Martin/.test(x)).join("\n");
    const tr = read(repo, "docs/i18n", l, "VISION.md");
    const [a, b] = [shape(en), shape(tr)];
    assert.equal(b.headings, a.headings, `${l}/VISION.md headings`);
    assert.equal(b.bullets, a.bullets, `${l}/VISION.md bullets`);
    assert.equal(b.links, a.links, `${l}/VISION.md links`);
    for (const word of ["Aftermath", "Agrokruh", "Arbolis"]) assert.ok(tr.includes(word), `${l}/VISION.md lost the name ${word}`);
  }
});

test("typography: German and Slovak put a non-breaking space between a number and its unit", () => {
  // Sophia's typography rule: NBSP between a number or placeholder and %, m, ha, T/d (and spelled-out day words).
  const unit = /(?<=[\d}]) (?=(%|m\b|ha\b|T\b|d\b|FPS\b|Et\.|posch\.|Tag|Tage|Tagen|deň|dni|dní|dňa))/u;
  for (const l of ["de", "sk"] as const) {
    for (const [k, v] of Object.entries(TABLES[l])) assert.ok(!unit.test(v), `${l}:${k} has a plain space before a unit: ${JSON.stringify(v)}`);
  }
});
