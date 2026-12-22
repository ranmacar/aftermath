/**
 * Energy tab: rough yearly energy budget of one tower (envelope from the design + hourly RC simulation).
 * Model in energy-model.ts. A full-screen, scrolling panel; all inputs sit in a collapsible configuration menu.
 */
import { CITIES, DEFAULTS, DESIGN, LEVELS, pickLevel, simulate, type Config, type Level, type Result } from "./energy-model";
import { getLang, t, type Key } from "./i18n";
import { mountLangSwitch } from "./i18n-dom";

const NB = "\u00a0";
const LOCALE: Record<string, string> = { en: "en-GB", de: "de-DE", sk: "sk-SK" };
const nf = (n: number, digits = 0): string =>
  new Intl.NumberFormat(LOCALE[getLang()] ?? "en-GB", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
const kwh = (n: number): string => (Math.abs(n) >= 10000 ? nf(n / 1000, 1) + NB + "MWh" : nf(n) + NB + "kWh");
const pct = (x: number): string => nf(x * 100) + NB + "%";

type Field =
  | { k: keyof Config; label: Key; kind: "num"; step: number; min?: number; max?: number; scale?: number; tag: "design" | "assumption" | "input" }
  | { k: keyof Config; label: Key; kind: "bool"; tag: "design" | "assumption" | "input" };

const GROUPS: { title: Key; fields: Field[] }[] = [
  { title: "energy.g.tower", fields: [
    { k: "floors", label: "energy.f.floors", kind: "num", step: 1, min: 1, max: 40, tag: "design" },
    { k: "residents", label: "energy.f.residents", kind: "num", step: 1, min: 1, max: 400, tag: "design" },
    { k: "doorGlass", label: "energy.f.doorGlass", kind: "num", step: 10, min: 0, max: 100, scale: 100, tag: "assumption" },
    { k: "atriumGlassH", label: "energy.f.atriumGlassH", kind: "num", step: 0.5, min: 0, max: 15, tag: "assumption" },
    { k: "atriumFactor", label: "energy.f.atriumFactor", kind: "num", step: 10, min: 0, max: 100, scale: 100, tag: "assumption" },
  ] },
  { title: "energy.g.envelope", fields: [
    { k: "uWall", label: "energy.f.uWall", kind: "num", step: 0.01, min: 0.05, max: 3, tag: "assumption" },
    { k: "uWin", label: "energy.f.uWin", kind: "num", step: 0.1, min: 0.4, max: 6, tag: "assumption" },
    { k: "uRoof", label: "energy.f.uRoof", kind: "num", step: 0.01, min: 0.05, max: 3, tag: "assumption" },
    { k: "uFloor", label: "energy.f.uFloor", kind: "num", step: 0.01, min: 0.05, max: 3, tag: "assumption" },
    { k: "leak", label: "energy.f.leak", kind: "num", step: 0.05, min: 0, max: 3, tag: "assumption" },
    { k: "ventAch", label: "energy.f.ventAch", kind: "num", step: 0.05, min: 0, max: 3, tag: "assumption" },
    { k: "hrv", label: "energy.f.hrv", kind: "num", step: 5, min: 0, max: 95, scale: 100, tag: "assumption" },
    { k: "gWin", label: "energy.f.gWin", kind: "num", step: 0.05, min: 0.1, max: 0.9, tag: "assumption" },
    { k: "summerShade", label: "energy.f.summerShade", kind: "num", step: 0.05, min: 0, max: 1, tag: "assumption" },
    { k: "heavyness", label: "energy.f.heavyness", kind: "num", step: 5, min: 10, max: 150, tag: "assumption" },
  ] },
  { title: "energy.g.use", fields: [
    { k: "tHeat", label: "energy.f.tHeat", kind: "num", step: 0.5, min: 15, max: 24, tag: "assumption" },
    { k: "tCool", label: "energy.f.tCool", kind: "num", step: 0.5, min: 22, max: 30, tag: "assumption" },
    { k: "gainPerson", label: "energy.f.gainPerson", kind: "num", step: 5, min: 0, max: 150, tag: "assumption" },
    { k: "elecPerson", label: "energy.f.elecPerson", kind: "num", step: 50, min: 0, max: 5000, tag: "assumption" },
    { k: "sharedPerM2", label: "energy.f.sharedPerM2", kind: "num", step: 0.5, min: 0, max: 30, tag: "assumption" },
    { k: "dhwLitres", label: "energy.f.dhwLitres", kind: "num", step: 5, min: 0, max: 100, tag: "assumption" },
  ] },
  { title: "energy.g.systems", fields: [
    { k: "roofPvShare", label: "energy.f.roofPvShare", kind: "num", step: 5, min: 0, max: 100, scale: 100, tag: "assumption" },
    { k: "balustradeH", label: "energy.f.balustradeH", kind: "num", step: 0.1, min: 0, max: 3.5, tag: "assumption" },
    { k: "facadePvShare", label: "energy.f.facadePvShare", kind: "num", step: 5, min: 0, max: 100, scale: 100, tag: "assumption" },
    { k: "pvEff", label: "energy.f.pvEff", kind: "num", step: 1, min: 5, max: 30, scale: 100, tag: "assumption" },
    { k: "solarThermal", label: "energy.f.solarThermal", kind: "bool", tag: "input" },
    { k: "stArea", label: "energy.f.stArea", kind: "num", step: 5, min: 0, max: 300, tag: "assumption" },
    { k: "cop", label: "energy.f.cop", kind: "num", step: 0.1, min: 1, max: 7, tag: "assumption" },
    { k: "copDhw", label: "energy.f.copDhw", kind: "num", step: 0.1, min: 1, max: 6, tag: "assumption" },
    { k: "eer", label: "energy.f.eer", kind: "num", step: 0.1, min: 1, max: 8, tag: "assumption" },
    { k: "coolToDhw", label: "energy.f.coolToDhw", kind: "bool", tag: "design" },
    { k: "storeKWh", label: "energy.f.storeKWh", kind: "num", step: 50, min: 0, max: 1000000, tag: "input" },
    { k: "storeEff", label: "energy.f.storeEff", kind: "num", step: 5, min: 30, max: 100, scale: 100, tag: "assumption" },
  ] },
];

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function tagLabel(tag: "design" | "assumption" | "input"): string {
  return tag === "design" ? t("energy.tag.design") : tag === "assumption" ? t("energy.tag.assumption") : "";
}

export function attachEnergy(opts: { onClose: () => void }): { open: () => void; close: () => void; isOpen: () => boolean } {
  const root = el("div", "energy");
  root.id = "energy";
  root.setAttribute("aria-hidden", "true");
  root.hidden = true;
  document.body.appendChild(root);
  const cfg: Config = { ...DEFAULTS };
  let built = false;
  const inputs = new Map<keyof Config, HTMLInputElement>();
  let out: HTMLElement;

  function build(): void {
    built = true;
    const top = el("div", "energy-top");
    top.appendChild(el("h1", "energy-title", t("energy.title")));
    const lang = el("div", "energy-lang");
    mountLangSwitch(lang);
    top.appendChild(lang);
    const close = el("button", "energy-close", t("mode.map"));
    close.type = "button";
    close.addEventListener("click", () => opts.onClose());
    top.appendChild(close);
    root.appendChild(top);
    root.appendChild(el("p", "energy-note", t("energy.rough")));

    // Quick inputs: location, floors, residents.
    const quick = el("div", "energy-quick");
    const citySel = el("select");
    for (const c of CITIES) { const o = el("option", undefined, c.name); o.value = c.id; citySel.appendChild(o); }
    const custom = el("option", undefined, t("energy.custom")); custom.value = "custom"; citySel.appendChild(custom);
    citySel.value = cfg.city;
    quick.appendChild(labelled(t("energy.f.location"), citySel));
    const customBox = el("div", "energy-custom");
    for (const [k, label, step] of [["lat", "energy.f.lat", 0.5], ["hdd", "energy.f.hdd", 100], ["cdd", "energy.f.cdd", 50], ["kt", "energy.f.kt", 0.01]] as const) {
      customBox.appendChild(numberField({ k, label, kind: "num", step, tag: "input" }));
    }
    citySel.addEventListener("change", () => { cfg.city = citySel.value; customBox.hidden = cfg.city !== "custom"; run(); });
    customBox.hidden = true;
    quick.appendChild(customBox);
    quick.appendChild(numberField(GROUPS[0]!.fields[0]!));
    quick.appendChild(numberField(GROUPS[0]!.fields[1]!));
    root.appendChild(quick);

    // Configuration menu.
    const menu = el("details", "energy-config");
    menu.appendChild(el("summary", undefined, t("energy.config")));
    const lvl = el("select");
    for (const l of Object.keys(LEVELS) as Level[]) { const o = el("option", undefined, t(("energy.level." + l) as Key)); o.value = l; lvl.appendChild(o); }
    lvl.value = cfg.level;
    lvl.addEventListener("change", () => {
      cfg.level = lvl.value as Level;
      Object.assign(cfg, pickLevel(cfg.level));
      for (const [k, inp] of inputs) syncInput(k, inp);
      run();
    });
    menu.appendChild(labelled(t("energy.f.level"), lvl, t("energy.tag.assumption")));
    for (const g of GROUPS) {
      const box = el("fieldset", "energy-group");
      box.appendChild(el("legend", undefined, t(g.title)));
      for (const f of g.fields) if (f.k !== "floors" && f.k !== "residents") box.appendChild(numberField(f));
      menu.appendChild(box);
    }
    const reset = el("button", "energy-reset", t("energy.reset"));
    reset.type = "button";
    reset.addEventListener("click", () => {
      Object.assign(cfg, DEFAULTS);
      citySel.value = cfg.city; lvl.value = cfg.level; customBox.hidden = true;
      for (const [k, inp] of inputs) syncInput(k, inp);
      run();
    });
    menu.appendChild(reset);
    root.appendChild(menu);

    out = el("div", "energy-out");
    root.appendChild(out);
  }

  function labelled(text: string, control: HTMLElement, tag = ""): HTMLElement {
    const l = el("label", "energy-field");
    const s = el("span", "energy-label", text);
    if (tag) s.appendChild(el("em", "energy-tag", tag));
    l.append(s, control);
    return l;
  }

  function syncInput(k: keyof Config, inp: HTMLInputElement): void {
    const v = cfg[k];
    if (typeof v === "boolean") inp.checked = v;
    else if (typeof v === "number") inp.value = String(+(v * Number(inp.dataset.scale ?? 1)).toFixed(3));
  }

  function numberField(f: Field): HTMLElement {
    const inp = el("input");
    if (f.kind === "bool") {
      inp.type = "checkbox";
      inp.addEventListener("change", () => { (cfg[f.k] as boolean) = inp.checked; run(); });
    } else {
      inp.type = "number";
      inp.inputMode = "decimal";
      inp.step = String(f.step);
      if (f.min != null) inp.min = String(f.min);
      if (f.max != null) inp.max = String(f.max);
      inp.dataset.scale = String(f.scale ?? 1);
      inp.addEventListener("input", () => {
        const v = Number(inp.value);
        if (!Number.isFinite(v) || inp.value === "") return;
        (cfg[f.k] as number) = v / (f.scale ?? 1);
        run();
      });
    }
    inputs.set(f.k, inp);
    syncInput(f.k, inp);
    return labelled(t(f.label), inp, tagLabel(f.tag));
  }

  let timer = 0;
  function run(): void {
    clearTimeout(timer);
    timer = window.setTimeout(() => render(simulate(cfg)), 120);
  }

  function rows(list: [string, string][], cls = "energy-rows"): HTMLElement {
    const dl = el("dl", cls);
    for (const [a, b] of list) { dl.appendChild(el("dt", undefined, a)); dl.appendChild(el("dd", undefined, b)); }
    return dl;
  }

  function section(title: string, ...kids: HTMLElement[]): HTMLElement {
    const s = el("section", "energy-section");
    s.appendChild(el("h2", undefined, title));
    s.append(...kids);
    return s;
  }

  function chart(r: Result): HTMLElement {
    const NS = "http://www.w3.org/2000/svg";
    const w = 360, h = 200, padL = 34, padB = 22, top = 8;
    const max = Math.max(...r.months.map((m) => Math.max(m.demand, m.pv)), 1);
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.setAttribute("class", "energy-chart");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", t("energy.chart"));
    const scale = (v: number) => ((h - padB - top) * v) / max;
    const step = (w - padL) / 12;
    const months = new Intl.DateTimeFormat(LOCALE[getLang()] ?? "en-GB", { month: "narrow" });
    for (let g = 0; g <= 2; g++) {
      const v = (max * g) / 2;
      const y = h - padB - scale(v);
      const line = document.createElementNS(NS, "line");
      line.setAttribute("x1", String(padL)); line.setAttribute("x2", String(w)); line.setAttribute("y1", String(y)); line.setAttribute("y2", String(y));
      line.setAttribute("class", "grid");
      svg.appendChild(line);
      const tx = document.createElementNS(NS, "text");
      tx.setAttribute("x", String(padL - 4)); tx.setAttribute("y", String(y + 3)); tx.setAttribute("text-anchor", "end");
      tx.textContent = nf(v / 1000, max < 3000 ? 1 : 0);
      svg.appendChild(tx);
    }
    r.months.forEach((m, i) => {
      const x = padL + i * step;
      const parts: [number, string][] = [[m.baseElec, "base"], [m.hpElec, "hp"], [m.coolElec, "cool"]];
      let y = h - padB;
      for (const [v, cls] of parts) {
        const hh = scale(v);
        const rect = document.createElementNS(NS, "rect");
        rect.setAttribute("x", String(x + step * 0.1)); rect.setAttribute("width", String(step * 0.38));
        rect.setAttribute("y", String(y - hh)); rect.setAttribute("height", String(Math.max(0, hh)));
        rect.setAttribute("class", cls);
        svg.appendChild(rect);
        y -= hh;
      }
      const pv = document.createElementNS(NS, "rect");
      const ph = scale(m.pv);
      pv.setAttribute("x", String(x + step * 0.52)); pv.setAttribute("width", String(step * 0.38));
      pv.setAttribute("y", String(h - padB - ph)); pv.setAttribute("height", String(ph));
      pv.setAttribute("class", "pv");
      svg.appendChild(pv);
      const tx = document.createElementNS(NS, "text");
      tx.setAttribute("x", String(x + step / 2)); tx.setAttribute("y", String(h - 6)); tx.setAttribute("text-anchor", "middle");
      tx.textContent = months.format(new Date(2026, i, 15));
      svg.appendChild(tx);
    });
    const wrap = el("div", "energy-chart-wrap");
    wrap.appendChild(svg as unknown as HTMLElement);
    const legend = el("p", "energy-legend");
    for (const [cls, key] of [["base", "energy.l.base"], ["hp", "energy.l.hp"], ["cool", "energy.l.cool"], ["pv", "energy.l.pv"]] as const) {
      const s = el("span");
      s.appendChild(el("i", "sw " + cls));
      s.appendChild(document.createTextNode(t(key)));
      legend.appendChild(s);
    }
    wrap.appendChild(legend);
    wrap.appendChild(el("p", "energy-small", t("energy.chartUnit")));
    return wrap;
  }

  function render(r: Result): void {
    out.replaceChildren();
    const e = r.env;
    const y = r.year;
    const head = el("div", "energy-cards");
    const card = (label: string, value: string, tone = "") => {
      const c = el("div", "energy-card" + (tone ? " " + tone : ""));
      c.append(el("b", undefined, value), el("span", undefined, label));
      head.appendChild(c);
    };
    card(t("energy.k.net"), (r.net >= 0 ? "+" : "−") + kwh(Math.abs(r.net)), r.net >= 0 ? "ok" : "bad");
    card(t("energy.k.self"), pct(r.selfSufficiency));
    card(t("energy.k.heat"), nf(r.heatPerM2, 1) + NB + "kWh/m²");
    card(t("energy.k.store"), kwh(r.seasonalStore));
    out.appendChild(head);

    out.appendChild(section(t("energy.s.budget"), rows([
      [t("energy.b.heat"), kwh(y.heat)],
      [t("energy.b.cool"), kwh(y.cool)],
      [t("energy.b.dhw"), kwh(y.dhw)],
      ...(y.solarHeat > 0 ? [[t("energy.b.solarHeat"), "−" + kwh(y.solarHeat)] as [string, string]] : []),
      ...(y.coolToDhw > 0 ? [[t("energy.b.coolToDhw"), "−" + kwh(y.coolToDhw)] as [string, string]] : []),
      [t("energy.b.hpElec"), kwh(y.hpElec)],
      [t("energy.b.coolElec"), kwh(y.coolElec)],
      [t("energy.b.baseElec"), kwh(y.baseElec)],
      [t("energy.b.demand"), kwh(y.demand)],
      [t("energy.b.pv"), kwh(y.pv)],
      [t("energy.b.import"), kwh(y.imported)],
      [t("energy.b.export"), kwh(y.exported)],
      [t("energy.b.direct"), pct(r.selfDirect)],
      [t("energy.b.perPerson"), kwh(y.demand / cfg.residents)],
    ])));
    out.appendChild(section(t("energy.s.monthly"), chart(r)));

    out.appendChild(section(t("energy.s.envelope"), rows([
      [t("energy.e.diam"), nf(DESIGN.wallDiameter) + NB + "m · " + nf(cfg.floors) + " × " + nf(DESIGN.floorH, 1) + NB + "m"],
      [t("energy.e.area"), nf(e.heatedArea) + NB + "m² (" + nf(e.floorArea) + NB + "m² × " + nf(cfg.floors) + ")"],
      [t("energy.e.facade"), nf(e.facadeGross) + NB + "m²"],
      [t("energy.e.orient"), nf(e.perOrientation) + NB + "m²"],
      [t("energy.e.glazing"), nf(e.glazing) + NB + "m² (" + pct(e.glazingRatio) + ")"],
      [t("energy.e.atrium"), nf(e.atriumGlass) + NB + "m²"],
      [t("energy.e.roof"), nf(e.roofDisc) + NB + "m²"],
      [t("energy.e.sv"), nf(e.sv, 2) + NB + "m⁻¹"],
      [t("energy.e.uaWall"), nf(e.ua.wall) + NB + "W/K"],
      [t("energy.e.uaWin"), nf(e.ua.win) + NB + "W/K"],
      [t("energy.e.uaAtrium"), nf(e.ua.atrium) + NB + "W/K"],
      [t("energy.e.uaFloor"), nf(e.ua.floor + e.ua.bridges) + NB + "W/K"],
      [t("energy.e.ua"), nf(e.ua.total) + NB + "W/K (" + nf(e.ua.total / e.surface, 2) + NB + "W/m²K)"],
      [t("energy.e.vent"), nf(e.hVent) + NB + "W/K"],
      [t("energy.e.climate"), "HDD " + nf(r.hdd) + " · CDD " + nf(r.cdd) + " · " + nf(r.climate.lat, 1) + "°"],
      [t("energy.e.pvArea"), nf(r.pvRoofArea) + NB + "m² + " + nf(r.pvFacadeArea) + NB + "m²"],
    ])));

    const how = el("div", "energy-how");
    for (const k of ["energy.h.geo", "energy.h.sim", "energy.h.sun", "energy.h.sys", "energy.h.store", "energy.h.bench", "energy.h.limits"] as const) { const para = el("p"); para.innerHTML = t(k); how.appendChild(para); } // trusted strings with <strong>
    out.appendChild(section(t("energy.s.how"), how));
  }

  return {
    open() {
      if (!built) build();
      root.hidden = false;
      root.setAttribute("aria-hidden", "false");
      render(simulate(cfg));
    },
    close() {
      root.hidden = true;
      root.setAttribute("aria-hidden", "true");
    },
    isOpen: () => !root.hidden,
  };
}
