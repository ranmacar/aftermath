/**
 * Tower & farm energy/ecology calculator (?mode=energy).
 * Desktop: 3 columns — Energy (left), live 3D view (centre), Food & ecology (right).
 * Phone: stacked — 3D view on top, then Energy, then Food & ecology.
 */
import { CITIES, DEFAULTS, DESIGN, LEVELS, pickLevel, simulate, type Config, type Level, type Result } from "./energy-model";
import { createEnergyScene, type EnergySceneHandle } from "./energy-scene";
import { FARM_DEFAULTS, FARM_DESIGN, simulateFarm, syncTubesWithLayout, type FarmConfig, type FarmLayout, type FarmResult } from "./farm-model";
import { ECON_DEFAULTS, simulateEconomics, type EconConfig, type EconResult } from "./econ-model";
import { COMPARE_DEFAULTS, simulateCompare, type CompareConfig, type CompareResult, type CompareScenario, type ScenarioSummary } from "./compare-model";
import { getLang, t, type Key } from "./i18n";
import { mountLangSwitch } from "./i18n-dom";

const NB = "\u00a0";
const LOCALE: Record<string, string> = { en: "en-GB", de: "de-DE", sk: "sk-SK" };
const nf = (n: number, digits = 0): string =>
  new Intl.NumberFormat(LOCALE[getLang()] ?? "en-GB", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
const kwh = (n: number): string => (Math.abs(n) >= 10000 ? nf(n / 1000, 1) + NB + "MWh" : nf(n) + NB + "kWh");
const m3 = (n: number): string => nf(n) + NB + "m³";
const kg = (n: number): string => (Math.abs(n) >= 10000 ? nf(n / 1000, 1) + NB + "t" : nf(n) + NB + "kg");
const pct = (x: number): string => nf(x * 100) + NB + "%";
const eur = (n: number, digits = 0): string => (n < 0 ? "−" : "") + "€" + nf(Math.abs(n), digits);
const eurK = (n: number): string => (Math.abs(n) >= 1_000_000 ? "€" + nf(n / 1_000_000, 2) + NB + "M" : eur(n));

type Field<T> =
  | { k: keyof T; label: Key; kind: "num"; step: number; min?: number; max?: number; scale?: number; tag: "design" | "assumption" | "input" }
  | { k: keyof T; label: Key; kind: "bool"; tag: "design" | "assumption" | "input" };

const TOWER_GROUPS: { title: Key; fields: Field<Config>[] }[] = [
  { title: "energy.g.tower", fields: [
    { k: "floors", label: "energy.f.floors", kind: "num", step: 1, min: 1, max: 40, tag: "design" },
    { k: "residents", label: "energy.f.residents", kind: "num", step: 1, min: 1, max: 400, tag: "design" },
    { k: "doorGlass", label: "energy.f.doorGlass", kind: "num", step: 10, min: 0, max: 100, scale: 100, tag: "assumption" },
    { k: "atriumGlassH", label: "energy.f.atriumGlassH", kind: "num", step: 0.5, min: 0, max: 15, tag: "assumption" },
    { k: "atriumFactor", label: "energy.f.atriumFactor", kind: "num", step: 10, min: 0, max: 100, scale: 100, tag: "assumption" },
    { k: "groundCommShare", label: "energy.f.groundComm", kind: "num", step: 5, min: 0, max: 100, scale: 100, tag: "assumption" },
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
    { k: "commElecPerM2", label: "energy.f.commElec", kind: "num", step: 5, min: 0, max: 100, tag: "assumption" },
    { k: "commonElecPerM2", label: "energy.f.commonElec", kind: "num", step: 2, min: 0, max: 50, tag: "assumption" },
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

const TUBE_FIELDS: Field<Config>[] = [
  { k: "earthTubes", label: "farm.f.earthTubes", kind: "bool", tag: "assumption" },
  { k: "earthTubeToTower", label: "farm.f.toTower", kind: "bool", tag: "assumption" },
  { k: "tubeCount", label: "farm.f.tubeCount", kind: "num", step: 1, min: 1, max: 60, tag: "assumption" },
  { k: "tubeLength", label: "farm.f.tubeLength", kind: "num", step: 2, min: 5, max: 100, tag: "assumption" },
  { k: "tubeDiam", label: "farm.f.tubeDiam", kind: "num", step: 0.01, min: 0.08, max: 0.6, tag: "assumption" },
  { k: "tubeDepth", label: "farm.f.tubeDepth", kind: "num", step: 0.25, min: 0.5, max: 6, tag: "assumption" },
  { k: "soilDiff", label: "farm.f.soilDiff", kind: "num", step: 0.005, min: 0.01, max: 0.12, tag: "assumption" },
  { k: "tubeAirflow", label: "farm.f.tubeAirflow", kind: "num", step: 100, min: 100, max: 10000, tag: "assumption" },
];

const FARM_GROUPS: { title: Key; fields: Field<FarmConfig>[] }[] = [
  { title: "farm.g.water", fields: [
    { k: "bedGap", label: "farm.f.bedGap", kind: "num", step: 0.5, min: 0, max: 10, tag: "design" },
    { k: "roofRunoff", label: "farm.f.roofRunoff", kind: "num", step: 5, min: 30, max: 98, scale: 100, tag: "assumption" },
    { k: "fieldCapture", label: "farm.f.fieldCapture", kind: "num", step: 5, min: 0, max: 60, scale: 100, tag: "assumption" },
    { k: "effRainShare", label: "farm.f.effRainShare", kind: "num", step: 5, min: 30, max: 95, scale: 100, tag: "assumption" },
    { k: "greywaterLpd", label: "farm.f.greywaterLpd", kind: "num", step: 5, min: 0, max: 120, tag: "assumption" },
    { k: "greyRecovery", label: "farm.f.greyRecovery", kind: "num", step: 5, min: 0, max: 95, scale: 100, tag: "assumption" },
    { k: "nonPotableLpd", label: "farm.f.nonPotableLpd", kind: "num", step: 5, min: 0, max: 80, tag: "assumption" },
    { k: "kcBeds", label: "farm.f.kcBeds", kind: "num", step: 0.05, min: 0.3, max: 1.3, tag: "assumption" },
    { k: "kcForest", label: "farm.f.kcForest", kind: "num", step: 0.05, min: 0.2, max: 1.1, tag: "assumption" },
    { k: "forestIrrShare", label: "farm.f.forestIrrShare", kind: "num", step: 5, min: 0, max: 100, scale: 100, tag: "assumption" },
    { k: "dripEff", label: "farm.f.dripEff", kind: "num", step: 5, min: 50, max: 98, scale: 100, tag: "assumption" },
  ] },
  { title: "farm.g.food", fields: [
    { k: "bedStaplePct", label: "farm.f.bedStaplePct", kind: "num", step: 5, min: 0, max: 100, tag: "assumption" },
    { k: "bedVegPct", label: "farm.f.bedVegPct", kind: "num", step: 5, min: 0, max: 100, tag: "assumption" },
    { k: "bedLegumePct", label: "farm.f.bedLegumePct", kind: "num", step: 5, min: 0, max: 100, tag: "assumption" },
    { k: "stapleYield", label: "farm.f.stapleYield", kind: "num", step: 0.2, min: 0.5, max: 10, tag: "assumption" },
    { k: "vegYield", label: "farm.f.vegYield", kind: "num", step: 0.2, min: 0.5, max: 12, tag: "assumption" },
    { k: "legumeYield", label: "farm.f.legumeYield", kind: "num", step: 0.1, min: 0.2, max: 5, tag: "assumption" },
    { k: "forestYield", label: "farm.f.forestYield", kind: "num", step: 0.1, min: 0.1, max: 6, tag: "assumption" },
    { k: "foodTransportKwh", label: "farm.f.foodTransportKwh", kind: "num", step: 0.1, min: 0, max: 3, tag: "assumption" },
  ] },
];


const ECON_GROUPS: { title: Key; fields: Field<EconConfig>[] }[] = [
  { title: "econ.g.energyWater", fields: [
    { k: "elecPrice", label: "econ.f.elecPrice", kind: "num", step: 0.01, min: 0.05, max: 1.5, tag: "assumption" },
    { k: "feedInPrice", label: "econ.f.feedInPrice", kind: "num", step: 0.005, min: 0, max: 0.5, tag: "assumption" },
    { k: "refHeatPrice", label: "econ.f.refHeatPrice", kind: "num", step: 0.01, min: 0.02, max: 0.5, tag: "assumption" },
    { k: "refHeatPerM2", label: "econ.f.refHeatPerM2", kind: "num", step: 10, min: 20, max: 250, tag: "assumption" },
    { k: "waterCombinedPrice", label: "econ.f.waterCombined", kind: "num", step: 0.1, min: 0.5, max: 15, tag: "assumption" },
    { k: "waterFreshPrice", label: "econ.f.waterFresh", kind: "num", step: 0.1, min: 0.2, max: 10, tag: "assumption" },
  ] },
  { title: "econ.g.food", fields: [
    { k: "foodRetailMode", label: "econ.f.foodRetail", kind: "bool", tag: "assumption" },
    { k: "retailMult", label: "econ.f.retailMult", kind: "num", step: 0.1, min: 1, max: 4, tag: "assumption" },
    { k: "priceStaple", label: "econ.f.priceStaple", kind: "num", step: 0.05, min: 0.1, max: 5, tag: "assumption" },
    { k: "priceVeg", label: "econ.f.priceVeg", kind: "num", step: 0.1, min: 0.2, max: 10, tag: "assumption" },
    { k: "priceLegume", label: "econ.f.priceLegume", kind: "num", step: 0.1, min: 0.2, max: 10, tag: "assumption" },
    { k: "priceForest", label: "econ.f.priceForest", kind: "num", step: 0.1, min: 0.2, max: 10, tag: "assumption" },
  ] },
  { title: "econ.g.housing", fields: [
    { k: "livingShare", label: "econ.f.livingShare", kind: "num", step: 2, min: 50, max: 95, scale: 100, tag: "assumption" },
    { k: "flatsPerFloor", label: "econ.f.flatsPerFloor", kind: "num", step: 1, min: 1, max: 12, tag: "assumption" },
    { k: "coldRentM2", label: "econ.f.coldRent", kind: "num", step: 0.5, min: 4, max: 40, tag: "assumption" },
    { k: "commRentM2", label: "econ.f.commRent", kind: "num", step: 0.5, min: 4, max: 60, tag: "assumption" },
    { k: "allInRentMode", label: "econ.f.allInMode", kind: "bool", tag: "assumption" },
    { k: "allInPremiumM2", label: "econ.f.allInPrem", kind: "num", step: 0.25, min: 0, max: 6, tag: "assumption" },
    { k: "rentMultiplier", label: "econ.f.multiplier", kind: "num", step: 0.5, min: 8, max: 40, tag: "assumption" },
    { k: "commMultiplier", label: "econ.f.commMult", kind: "num", step: 0.5, min: 8, max: 35, tag: "assumption" },
    { k: "buildCostM2", label: "econ.f.buildCost", kind: "num", step: 250, min: 1000, max: 8000, tag: "assumption" },
    { k: "farmLandM2", label: "econ.f.farmLand", kind: "num", step: 0.1, min: 0.2, max: 20, tag: "assumption" },
    { k: "buildLandM2", label: "econ.f.buildLand", kind: "num", step: 25, min: 10, max: 2000, tag: "assumption" },
  ] },
  { title: "econ.g.capex", fields: [
    { k: "capexPvKwp", label: "econ.f.capexPv", kind: "num", step: 100, min: 300, max: 3000, tag: "assumption" },
    { k: "capexStoreKwh", label: "econ.f.capexStore", kind: "num", step: 50, min: 100, max: 1500, tag: "assumption" },
    { k: "capexTubeM", label: "econ.f.capexTube", kind: "num", step: 10, min: 10, max: 300, tag: "assumption" },
    { k: "capexCisternM3", label: "econ.f.capexCistern", kind: "num", step: 50, min: 50, max: 1500, tag: "assumption" },
  ] },
];

const CMP_GROUPS: { title: Key; fields: Field<CompareConfig>[] }[] = [
  { title: "cmp.g.arable", fields: [
    { k: "arableYieldTHa", label: "cmp.f.yield", kind: "num", step: 0.5, min: 2, max: 12, tag: "assumption" },
    { k: "arablePriceT", label: "cmp.f.price", kind: "num", step: 10, min: 80, max: 600, tag: "assumption" },
    { k: "arableCapHa", label: "cmp.f.cap", kind: "num", step: 5, min: 0, max: 400, tag: "assumption" },
    { k: "arableCostHa", label: "cmp.f.cost", kind: "num", step: 50, min: 300, max: 2500, tag: "assumption" },
    { k: "arableNHa", label: "cmp.f.n", kind: "num", step: 10, min: 0, max: 250, tag: "assumption" },
    { k: "arableGhgHa", label: "cmp.f.ghg", kind: "num", step: 0.2, min: 0.5, max: 8, tag: "assumption" },
  ] },
  { title: "cmp.g.suburb", fields: [
    { k: "suburbUnitsHa", label: "cmp.f.units", kind: "num", step: 1, min: 6, max: 40, tag: "assumption" },
    { k: "suburbResPerUnit", label: "cmp.f.resUnit", kind: "num", step: 0.1, min: 1.2, max: 4.5, tag: "assumption" },
    { k: "suburbM2PerUnit", label: "cmp.f.m2Unit", kind: "num", step: 10, min: 70, max: 220, tag: "assumption" },
    { k: "suburbSealedShare", label: "cmp.f.sealed", kind: "num", step: 5, min: 20, max: 80, scale: 100, tag: "assumption" },
    { k: "suburbHeatM2", label: "cmp.f.heatM2", kind: "num", step: 5, min: 25, max: 160, tag: "assumption" },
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
  const fcfg: FarmConfig = { ...FARM_DEFAULTS };
  const ecfg: EconConfig = { ...ECON_DEFAULTS };
  const ccfg: CompareConfig = { ...COMPARE_DEFAULTS };
  let view: "phys" | "econ" | "cmp" = "phys";
  let built = false;
  const inputs = new Map<keyof Config, HTMLInputElement>();
  const finputs = new Map<keyof FarmConfig, HTMLInputElement>();
  const einputs = new Map<keyof EconConfig, HTMLInputElement>();
  const cinputs = new Map<keyof CompareConfig, HTMLInputElement>();
  let viewPhysBtn: HTMLButtonElement;
  let viewEconBtn: HTMLButtonElement;
  let viewCmpBtn: HTMLButtonElement;
  let colEnergy: HTMLElement;
  let colFarm: HTMLElement;
  let viewCaption: HTMLElement;
  let diamValEl: HTMLElement;
  let forestValEl: HTMLElement;
  let sceneHandle: EnergySceneHandle | null = null;

  function build(): void {
    built = true;
    const header = el("div", "energy-head");
    const top = el("div", "energy-top");
    top.appendChild(el("h1", "energy-title", t("energy.title")));
    const lang = el("div", "energy-lang");
    mountLangSwitch(lang);
    top.appendChild(lang);
    const close = el("button", "energy-close", t("mode.map"));
    close.type = "button";
    close.addEventListener("click", () => opts.onClose());
    top.appendChild(close);
    header.appendChild(top);
    header.appendChild(el("p", "energy-note", t("energy.rough")));
    const switchBar = el("div", "energy-tabs");
    switchBar.setAttribute("role", "tablist");
    viewPhysBtn = el("button", "energy-tab is-on", t("econ.view.phys"));
    viewPhysBtn.type = "button"; viewPhysBtn.setAttribute("role", "tab");
    viewEconBtn = el("button", "energy-tab", t("econ.view.econ"));
    viewEconBtn.type = "button"; viewEconBtn.setAttribute("role", "tab");
    viewCmpBtn = el("button", "energy-tab", t("cmp.view"));
    viewCmpBtn.type = "button"; viewCmpBtn.setAttribute("role", "tab");
    const setView = (next: "phys" | "econ" | "cmp") => {
      view = next;
      viewPhysBtn.classList.toggle("is-on", view === "phys");
      viewEconBtn.classList.toggle("is-on", view === "econ");
      viewCmpBtn.classList.toggle("is-on", view === "cmp");
      renderAll();
    };
    viewPhysBtn.addEventListener("click", () => setView("phys"));
    viewEconBtn.addEventListener("click", () => setView("econ"));
    viewCmpBtn.addEventListener("click", () => setView("cmp"));
    switchBar.append(viewPhysBtn, viewEconBtn, viewCmpBtn);
    header.appendChild(switchBar);

    // Quick controls bar (always reachable: location, layout, floors, residents, sliders).
    const quick = el("div", "energy-quick");
    const citySel = el("select");
    for (const c of CITIES) { const o = el("option", undefined, c.name); o.value = c.id; citySel.appendChild(o); }
    const custom = el("option", undefined, t("energy.custom")); custom.value = "custom"; citySel.appendChild(custom);
    citySel.value = cfg.city;
    quick.appendChild(labelled(t("energy.f.location"), citySel));

    const layoutSel = el("select");
    for (const [id, key] of [["circle", "farm.layout.circle"], ["hex", "farm.layout.hex"]] as const) {
      const o = el("option", undefined, t(key)); o.value = id; layoutSel.appendChild(o);
    }
    layoutSel.value = fcfg.layout;
    layoutSel.addEventListener("change", () => { fcfg.layout = layoutSel.value as FarmLayout; run(); });
    quick.appendChild(labelled(t("farm.f.layout"), layoutSel, t("energy.tag.design")));

    quick.appendChild(fieldEl(cfg, inputs, TOWER_GROUPS[0]!.fields[0]!));
    quick.appendChild(fieldEl(cfg, inputs, TOWER_GROUPS[0]!.fields[1]!));

    // Crop-circle diameter slider (10–40 m)
    const diamWrap = el("div", "energy-slider-wrap");
    const diamRange = el("input");
    diamRange.type = "range"; diamRange.min = "10"; diamRange.max = "40"; diamRange.step = "1";
    diamRange.value = String(fcfg.bedDiameter);
    diamValEl = el("span", "energy-slider-val", fcfg.bedDiameter + NB + "m");
    diamRange.addEventListener("input", () => { fcfg.bedDiameter = Number(diamRange.value); run(); });
    diamWrap.append(diamRange, diamValEl);
    quick.appendChild(labelled(t("farm.f.bedDiam"), diamWrap, t("energy.tag.design")));

    // Food forest share slider (0–100 %)
    const forestWrap = el("div", "energy-slider-wrap");
    const forestRange = el("input");
    forestRange.type = "range"; forestRange.min = "0"; forestRange.max = "100"; forestRange.step = "5";
    forestRange.value = String(Math.round(fcfg.forestShare * 100));
    forestValEl = el("span", "energy-slider-val", Math.round(fcfg.forestShare * 100) + NB + "%");
    forestRange.addEventListener("input", () => { fcfg.forestShare = Number(forestRange.value) / 100; run(); });
    forestWrap.append(forestRange, forestValEl);
    quick.appendChild(labelled(t("farm.f.forestShare"), forestWrap, t("energy.tag.assumption")));

    header.appendChild(quick);

    const customBox = el("div", "energy-custom");
    for (const [k, label, step] of [
      ["lat", "energy.f.lat", 0.5], ["hdd", "energy.f.hdd", 100], ["cdd", "energy.f.cdd", 50],
      ["kt", "energy.f.kt", 0.01], ["rainYear", "farm.f.rainYear", 20],
    ] as const) {
      customBox.appendChild(fieldEl(cfg, inputs, { k, label, kind: "num", step, tag: "input" }));
    }
    citySel.addEventListener("change", () => { cfg.city = citySel.value; customBox.hidden = cfg.city !== "custom"; run(); });
    customBox.hidden = true;
    header.appendChild(customBox);

    // Collapsible Configuration menu (Tower + Earth tubes + Water + Food assumptions).
    const menu = el("details", "energy-config");
    menu.appendChild(el("summary", undefined, t("energy.config")));
    const menuGrid = el("div", "energy-config-grid");

    const lvl = el("select");
    for (const l of Object.keys(LEVELS) as Level[]) { const o = el("option", undefined, t(("energy.level." + l) as Key)); o.value = l; lvl.appendChild(o); }
    lvl.value = cfg.level;
    lvl.addEventListener("change", () => {
      cfg.level = lvl.value as Level;
      Object.assign(cfg, pickLevel(cfg.level));
      for (const [k, inp] of inputs) syncInput(cfg, k, inp);
      run();
    });
    const lvlBox = el("fieldset", "energy-group");
    lvlBox.appendChild(el("legend", undefined, t("energy.f.level")));
    lvlBox.appendChild(labelled(t("energy.f.level"), lvl, t("energy.tag.assumption")));
    for (const f of TOWER_GROUPS[0]!.fields) if (f.k !== "floors" && f.k !== "residents") lvlBox.appendChild(fieldEl(cfg, inputs, f));
    menuGrid.appendChild(lvlBox);

    for (const g of TOWER_GROUPS.slice(1)) {
      const box = el("fieldset", "energy-group");
      box.appendChild(el("legend", undefined, t(g.title)));
      for (const f of g.fields) box.appendChild(fieldEl(cfg, inputs, f));
      menuGrid.appendChild(box);
    }
    const tubeBox = el("fieldset", "energy-group");
    tubeBox.appendChild(el("legend", undefined, t("farm.g.tubes")));
    for (const f of TUBE_FIELDS) {
      const wrap = fieldEl(cfg, inputs, f, () => {
        if (f.k === "tubeCount" || f.k === "tubeLength") fcfg.tubesFollowBeds = false;
      });
      tubeBox.appendChild(wrap);
    }
    menuGrid.appendChild(tubeBox);

    for (const g of FARM_GROUPS) {
      const box = el("fieldset", "energy-group");
      box.appendChild(el("legend", undefined, t(g.title)));
      for (const f of g.fields) box.appendChild(fieldEl(fcfg, finputs, f));
      menuGrid.appendChild(box);
    }
    for (const g of ECON_GROUPS) {
      const box = el("fieldset", "energy-group");
      box.appendChild(el("legend", undefined, t(g.title)));
      for (const f of g.fields) box.appendChild(fieldEl(ecfg, einputs, f));
      menuGrid.appendChild(box);
    }
    for (const g of CMP_GROUPS) {
      const box = el("fieldset", "energy-group");
      box.appendChild(el("legend", undefined, t(g.title)));
      for (const f of g.fields) box.appendChild(fieldEl(ccfg, cinputs, f));
      menuGrid.appendChild(box);
    }
    menu.appendChild(menuGrid);

    const reset = el("button", "energy-reset", t("energy.reset"));
    reset.type = "button";
    reset.addEventListener("click", () => {
      Object.assign(cfg, DEFAULTS);
      Object.assign(fcfg, FARM_DEFAULTS);
      Object.assign(ecfg, ECON_DEFAULTS);
      Object.assign(ccfg, COMPARE_DEFAULTS);
      citySel.value = cfg.city; lvl.value = cfg.level; layoutSel.value = fcfg.layout;
      diamRange.value = String(fcfg.bedDiameter);
      forestRange.value = String(Math.round(fcfg.forestShare * 100));
      customBox.hidden = true;
      for (const [k, inp] of inputs) syncInput(cfg, k, inp);
      for (const [k, inp] of finputs) syncInput(fcfg, k, inp);
      for (const [k, inp] of einputs) syncInput(ecfg, k, inp);
      for (const [k, inp] of cinputs) syncInput(ccfg, k, inp);
      run();
    });
    menu.appendChild(reset);
    header.appendChild(menu);
    root.appendChild(header);

    // 3-column workspace: Energy (left) | 3D view (centre; top on phone) | Food & ecology (right).
    const workspace = el("div", "energy-workspace");
    colEnergy = el("div", "energy-col energy-col-energy");
    const colView = el("div", "energy-col energy-col-view");
    const canvas = el("canvas", "energy-3d-canvas");
    viewCaption = el("p", "energy-3d-caption");
    colView.append(canvas, viewCaption);
    colFarm = el("div", "energy-col energy-col-farm");
    workspace.append(colEnergy, colView, colFarm);
    root.appendChild(workspace);

    sceneHandle = createEnergyScene(canvas);
  }

  function labelled(text: string, control: HTMLElement, tag = ""): HTMLElement {
    const l = el("label", "energy-field");
    const s = el("span", "energy-label", text);
    if (tag) s.appendChild(el("em", "energy-tag", tag));
    l.append(s, control);
    return l;
  }

  function syncInput<T>(obj: T, k: keyof T, inp: HTMLInputElement): void {
    const v = obj[k];
    if (typeof v === "boolean") inp.checked = v;
    else if (typeof v === "number") inp.value = String(+(v * Number(inp.dataset.scale ?? 1)).toFixed(3));
  }

  function fieldEl<T>(obj: T, map: Map<keyof T, HTMLInputElement>, f: Field<T>, onEdit?: () => void): HTMLElement {
    const inp = el("input");
    if (f.kind === "bool") {
      inp.type = "checkbox";
      inp.addEventListener("change", () => { (obj[f.k] as boolean) = inp.checked; onEdit?.(); run(); });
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
        (obj[f.k] as number) = v / (f.scale ?? 1);
        onEdit?.();
        run();
      });
    }
    map.set(f.k, inp);
    syncInput(obj, f.k, inp);
    return labelled(t(f.label), inp, tagLabel(f.tag));
  }

  let timer = 0;
  function run(): void {
    clearTimeout(timer);
    timer = window.setTimeout(() => renderAll(), 80);
  }

  function renderAll(): void {
    const effCfg = syncTubesWithLayout(cfg, fcfg);
    if (fcfg.tubesFollowBeds) {
      cfg.tubeCount = effCfg.tubeCount;
      cfg.tubeLength = effCfg.tubeLength;
      const tc = inputs.get("tubeCount"); if (tc) syncInput(cfg, "tubeCount", tc);
      const tl = inputs.get("tubeLength"); if (tl) syncInput(cfg, "tubeLength", tl);
    }
    const tower = simulate(effCfg);
    const farm = simulateFarm(effCfg, fcfg, tower);
    diamValEl.textContent = nf(fcfg.bedDiameter) + NB + "m · " + nf(farm.geo.bedCount);
    forestValEl.textContent = nf(fcfg.forestShare * 100) + NB + "%";
    const unsealed = 1 - farm.geo.sealedArea / farm.geo.siteArea;
    viewCaption.textContent =
      nf(cfg.floors) + NB + t("energy.3d.floors") + " · " +
      nf(farm.geo.bedCount) + NB + t("energy.3d.circles") + " · " +
      nf(farm.geo.bedCropArea) + NB + "m² · " +
      pct(unsealed) + NB + t("energy.3d.unsealed");
    if (view === "phys") {
      renderTower(tower, colEnergy);
      renderFarm(farm, colFarm);
    } else if (view === "econ") {
      const ec = simulateEconomics(effCfg, fcfg, ecfg, tower, farm);
      renderEconLeft(ec, colEnergy);
      renderEconRight(ec, colFarm);
    } else {
      const ec = simulateEconomics(effCfg, fcfg, ecfg, tower, farm);
      const cm = simulateCompare(effCfg, fcfg, ecfg, ccfg, tower, farm, ec);
      renderCompareLeft(cm, colEnergy);
      renderCompareRight(cm, colFarm);
    }
    sceneHandle?.update(effCfg, fcfg, farm.geo);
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

  function pairChart(
    ariaKey: Key,
    unitKey: Key,
    scaleDiv: number,
    leftBars: [number, string][][],
    rightBars: [number, string][][],
    legendItems: readonly (readonly [string, Key])[],
  ): HTMLElement {
    const NS = "http://www.w3.org/2000/svg";
    const w = 360, h = 190, padL = 34, padB = 22, top = 8;
    const sumArr = (a: [number, string][]) => a.reduce((s, x) => s + x[0], 0);
    const max = Math.max(...leftBars.map(sumArr), ...rightBars.map(sumArr), 1);
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 " + w + " " + h);
    svg.setAttribute("class", "energy-chart");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", t(ariaKey));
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
      tx.textContent = nf(v / scaleDiv, max / scaleDiv < 3 ? 1 : 0);
      svg.appendChild(tx);
    }
    const drawStack = (x: number, parts: [number, string][]) => {
      let y = h - padB;
      for (const [v, cls] of parts) {
        const hh = scale(v);
        const rect = document.createElementNS(NS, "rect");
        rect.setAttribute("x", String(x)); rect.setAttribute("width", String(step * 0.38));
        rect.setAttribute("y", String(y - hh)); rect.setAttribute("height", String(Math.max(0, hh)));
        rect.setAttribute("class", cls);
        svg.appendChild(rect);
        y -= hh;
      }
    };
    for (let i = 0; i < 12; i++) {
      const x = padL + i * step;
      drawStack(x + step * 0.1, leftBars[i]!);
      drawStack(x + step * 0.52, rightBars[i]!);
      const tx = document.createElementNS(NS, "text");
      tx.setAttribute("x", String(x + step / 2)); tx.setAttribute("y", String(h - 6)); tx.setAttribute("text-anchor", "middle");
      tx.textContent = months.format(new Date(2026, i, 15));
      svg.appendChild(tx);
    }
    const wrap = el("div", "energy-chart-wrap");
    wrap.appendChild(svg as unknown as HTMLElement);
    const legend = el("p", "energy-legend");
    for (const [cls, key] of legendItems) {
      const s = el("span");
      s.appendChild(el("i", "sw " + cls));
      s.appendChild(document.createTextNode(t(key)));
      legend.appendChild(s);
    }
    wrap.appendChild(legend);
    wrap.appendChild(el("p", "energy-small", t(unitKey)));
    return wrap;
  }

  function renderTower(r: Result, host: HTMLElement): void {
    host.replaceChildren();
    host.appendChild(el("h2", "energy-col-title", t("energy.col.energy")));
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
    host.appendChild(head);

    host.appendChild(section(t("energy.s.budget"), rows([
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

    host.appendChild(section(t("energy.s.monthly"), pairChart(
      "energy.chart", "energy.chartUnit", 1000,
      r.months.map((m) => [[m.baseElec, "base"], [m.hpElec, "hp"], [m.coolElec, "cool"]]),
      r.months.map((m) => [[m.pv, "pv"]]),
      [["base", "energy.l.base"], ["hp", "energy.l.hp"], ["cool", "energy.l.cool"], ["pv", "energy.l.pv"]],
    )));

    host.appendChild(section(t("energy.s.envelope"), rows([
      [t("energy.e.diam"), nf(DESIGN.wallDiameter) + NB + "m · " + nf(cfg.floors) + " × " + nf(DESIGN.floorH, 1) + NB + "m"],
      [t("energy.e.area"), nf(e.heatedArea) + NB + "m² (" + nf(e.floorArea) + NB + "m² × " + nf(cfg.floors) + ")"],
      [t("energy.e.floorUse"), nf(e.resGfa) + " / " + nf(e.commGfa) + " / " + nf(e.commonTotalGfa) + NB + "m²"],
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

    const how = el("details", "energy-how-details");
    how.appendChild(el("summary", undefined, t("energy.s.how")));
    const body = el("div", "energy-how");
    for (const k of ["energy.h.geo", "energy.h.sim", "energy.h.sun", "energy.h.sys", "energy.h.store", "energy.h.bench", "energy.h.limits"] as const) {
      const para = el("p"); para.innerHTML = t(k); body.appendChild(para);
    }
    how.appendChild(body);
    host.appendChild(how);
  }

  function renderFarm(f: FarmResult, host: HTMLElement): void {
    host.replaceChildren();
    host.appendChild(el("h2", "energy-col-title", t("energy.col.farm")));
    const w = f.water, tb = f.tubes, fd = f.food, g = f.geo;
    const unsealed = 1 - g.sealedArea / g.siteArea;
    const head = el("div", "energy-cards");
    const card = (label: string, value: string, tone = "") => {
      const c = el("div", "energy-card" + (tone ? " " + tone : ""));
      c.append(el("b", undefined, value), el("span", undefined, label));
      head.appendChild(c);
    };
    card(t("farm.k.water"), (w.netM3 >= 0 ? "+" : "−") + m3(Math.abs(w.netM3)), w.netM3 >= 0 ? "ok" : "bad");
    card(t("farm.k.tubes"), kwh(tb.totalThermalKWh), tb.totalThermalKWh > 0 ? "ok" : "");
    card(t("farm.k.veg"), pct(fd.vegFruitShare), fd.vegFruitShare >= 1 ? "ok" : "");
    card(t("farm.k.kcal"), pct(fd.kcalShare));
    host.appendChild(head);

    host.appendChild(section(t("farm.s.water"), rows([
      [t("farm.w.rain"), nf(w.rainYearMm) + NB + "mm · ET₀ " + nf(w.et0YearMm) + NB + "mm"],
      [t("farm.w.roof"), m3(w.rainRoofM3)],
      [t("farm.w.site"), m3(w.rainSiteM3)],
      [t("farm.w.grey"), m3(w.greyM3)],
      [t("farm.w.supply"), m3(w.supplyM3)],
      [t("farm.w.irr"), m3(w.irrM3)],
      [t("farm.w.nonPot"), m3(w.nonPotableM3)],
      [t("farm.w.demand"), m3(w.demandM3)],
      [t("farm.w.covered"), pct(w.coveredShare)],
      [t("farm.w.cistern"), m3(w.cisternM3)],
      [t("farm.w.domSaved"), m3(w.domesticMainsSavedM3) + " (" + pct(w.domesticMainsSavedShare) + ")"],
      [t("farm.w.offMains"), m3(w.totalOffMainsM3)],
    ])));

    host.appendChild(section(t("farm.s.waterChart"), pairChart(
      "farm.waterChart", "farm.waterChartUnit", 1,
      f.months.map((m) => [[m.rainRoofM3 + m.rainSiteM3, "cool"], [m.greyM3, "base"]]),
      f.months.map((m) => [[m.irrM3, "hp"], [m.nonPotableM3, "pv"]]),
      [["cool", "farm.l.rain"], ["base", "farm.l.grey"], ["hp", "farm.l.irr"], ["pv", "farm.l.nonPot"]],
    )));

    host.appendChild(section(t("farm.s.tubes"), rows([
      [t("farm.t.layout"), nf(tb.count) + " × " + nf(tb.lengthM) + NB + "m · Ø" + nf(cfg.tubeDiam * 100) + NB + "cm · " + nf(cfg.tubeDepth, 1) + NB + "m"],
      [t("farm.t.flow"), nf(tb.flowM3h) + NB + "m³/h · " + nf(tb.velocity, 2) + NB + "m/s · ε " + pct(tb.eps)],
      [t("farm.t.heat"), kwh(tb.heatKWh) + " (+" + nf(tb.peakLiftC, 1) + NB + "°C)"],
      [t("farm.t.cool"), kwh(tb.coolKWh) + " (−" + nf(tb.peakDropC, 1) + NB + "°C)"],
      [t("farm.t.elSaved"), tb.toTower && tb.enabled ? kwh(tb.towerElecSavedKWh) : t("farm.t.notLinked")],
    ])));

    host.appendChild(section(t("farm.s.tubeChart"), pairChart(
      "farm.tubeChart", "farm.tubeChartUnit", 1,
      f.months.map((m) => [[m.tubeHeatKWh, "hp"]]),
      f.months.map((m) => [[m.tubeCoolKWh, "cool"]]),
      [["hp", "farm.l.preheat"], ["cool", "farm.l.precool"]],
    )));

    host.appendChild(section(t("farm.s.food"), rows([
      [t("farm.fd.site"), nf(g.siteArea) + NB + "m² · " + pct(unsealed) + NB + t("energy.3d.unsealed")],
      [t("farm.fd.beds"), nf(g.bedCount) + " × Ø" + nf(fcfg.bedDiameter) + NB + "m (" + nf(g.bedCropArea) + NB + "m²)"],
      [t("farm.fd.forest"), nf(g.forestArea) + NB + "m² (" + pct(fcfg.forestShare) + ")"],
      [t("farm.fd.meadow"), nf(g.meadowArea) + NB + "m²"],
      [t("farm.fd.staple"), kg(fd.stapleKg)],
      [t("farm.fd.veg"), kg(fd.vegKg)],
      [t("farm.fd.legume"), kg(fd.legumeKg)],
      [t("farm.fd.forestKg"), kg(fd.forestKg)],
      [t("farm.fd.total"), kg(fd.totalKg)],
      [t("farm.fd.vegShare"), pct(fd.vegFruitShare)],
      [t("farm.fd.kcalShare"), pct(fd.kcalShare)],
      [t("farm.fd.transport"), kwh(fd.transportEnergyKWh)],
    ])));

    const how = el("details", "energy-how-details");
    how.appendChild(el("summary", undefined, t("energy.s.how")));
    const body = el("div", "energy-how");
    for (const k of ["farm.h.geo", "farm.h.water", "farm.h.tubes", "farm.h.food", "farm.h.limits"] as const) {
      const para = el("p"); para.innerHTML = t(k); body.appendChild(para);
    }
    how.appendChild(body);
    host.appendChild(how);
    void FARM_DESIGN;
  }


  function renderEconLeft(ec: EconResult, host: HTMLElement): void {
    host.replaceChildren();
    host.appendChild(el("h2", "energy-col-title", t("econ.col.left")));
    const head = el("div", "energy-cards");
    const card = (label: string, value: string, tone = "") => {
      const c = el("div", "energy-card" + (tone ? " " + tone : ""));
      c.append(el("b", undefined, value), el("span", undefined, label));
      head.appendChild(c);
    };
    card(t("econ.k.grand"), eur(ec.totals.grandTotalEur), "ok");
    card(t("econ.k.housing"), eur(ec.housing.totalRentYear));
    card(t("econ.k.enWater"), eur(ec.totals.energyAndWaterEur), "ok");
    card(t("econ.k.food"), eur(ec.food.totalEur), "ok");
    host.appendChild(head);
    host.appendChild(el("p", "energy-note", t("econ.note.dominates")));

    host.appendChild(section(t("econ.s.totals"), rows([
      [t("econ.t.housing"), eur(ec.housing.totalRentYear) + " (" + pct(ec.housing.totalRentYear / Math.max(1, ec.totals.grandTotalEur)) + ")"],
      [t("econ.t.enWater"), eur(ec.totals.energyAndWaterEur) + " (" + pct(ec.totals.energyAndWaterEur / Math.max(1, ec.totals.grandTotalEur)) + ")"],
      [t("econ.t.food"), eur(ec.food.totalEur) + " (" + pct(ec.food.totalEur / Math.max(1, ec.totals.grandTotalEur)) + ")"],
      [t("econ.t.nonHousing"), eur(ec.totals.nonHousingEur)],
      [t("econ.t.grand"), eur(ec.totals.grandTotalEur)],
      [t("econ.t.perRes"), eur(ec.totals.perResidentYear)],
      [t("econ.t.perFlat"), eur(ec.totals.perFlatMonth)],
      [t("econ.t.perM2"), eur(ec.totals.perM2Month, 2) + NB + "/m² (" + eur(ec.totals.nonHousingPerM2Month, 2) + ")"],
    ])));

    host.appendChild(section(t("econ.s.housing"), rows([
      [t("econ.h.area"), nf(ec.resLivingArea) + NB + "m² (" + nf(ec.flats) + " " + t("econ.h.flats") + ")"],
      [t("econ.h.commArea"), nf(ec.commArea) + NB + "m² (" + eur(ecfg.commRentM2, 2) + "/m²)"],
      [t("econ.h.commonArea"), nf(ec.commonArea) + NB + "m² (€0)"],
      [t("econ.h.rentRate"), eur(ec.housing.rentPerM2Month, 2) + NB + "/m²"],
      [t("econ.h.coldYear"), eur(ec.housing.resColdRentYear)],
      [t("econ.h.commYear"), eur(ec.housing.commRentYear)],
      ...(ec.housing.allInPremiumYear > 0 ? [[t("econ.h.allInPrem"), "+" + eur(ec.housing.allInPremiumYear)] as [string, string]] : []),
      [t("econ.h.asset"), eurK(ec.housing.assetValueMultiplier) + " (" + nf(ecfg.rentMultiplier, 1) + "× / " + nf(ecfg.commMultiplier, 1) + "×)"],
      [t("econ.h.build"), eurK(ec.housing.buildCostRough)],
      [t("econ.h.farmLand"), eurK(ec.housing.farmLandValue)],
      [t("econ.h.buildLand"), eurK(ec.housing.buildLandValue)],
    ])));

    host.appendChild(section(t("econ.s.capex"), rows([
      [t("econ.c.pv"), eurK(ec.capex.pvEur) + " (" + nf(ec.capex.pvKwp, 0) + NB + "kWp)"],
      [t("econ.c.store"), eurK(ec.capex.storeEur)],
      [t("econ.c.tubes"), eurK(ec.capex.tubesEur)],
      [t("econ.c.cistern"), eurK(ec.capex.cisternEur)],
      [t("econ.c.total"), eurK(ec.capex.totalEur)],
      [t("econ.c.payback"), ec.capex.simplePaybackYears != null ? nf(ec.capex.simplePaybackYears, 1) + NB + t("econ.c.years") : "—"],
    ])));
  }

  function renderEconRight(ec: EconResult, host: HTMLElement): void {
    host.replaceChildren();
    host.appendChild(el("h2", "energy-col-title", t("econ.col.right")));

    host.appendChild(section(t("econ.s.energy"), rows([
      [t("econ.e.gridAvoided"), eur(ec.energy.gridAvoidedEur)],
      [t("econ.e.feedIn"), eur(ec.energy.feedInEur)],
      [t("econ.e.refHeat"), eur(ec.energy.refHeatingEur)],
      [t("econ.e.earthTube"), eur(ec.energy.earthTubeEur)],
      [t("econ.e.gridImport"), "−" + eur(ec.energy.towerGridImportEur)],
      [t("econ.e.net"), eur(ec.energy.netBenefitEur)],
      [t("econ.e.importFlat"), eur(ec.energy.gridImportPerFlatMonth, 0) + NB + "/mo"],
      [t("econ.e.netM2"), eur(ec.energy.netEnergyCostM2Month, 2) + NB + "/m²·mo"],
      [t("econ.e.leukefeld"), t("econ.e.leukefeldVal")],
    ])));

    host.appendChild(section(t("econ.s.water"), rows([
      [t("econ.w.dom"), eur(ec.water.domesticSavedEur)],
      [t("econ.w.irr"), eur(ec.water.irrigationSavedEur)],
      [t("econ.w.total"), eur(ec.water.totalEur)],
    ])));

    host.appendChild(section(t("econ.s.food"), rows([
      [t("econ.fd.eaten"), eur(ec.food.eatenValueEur)],
      [t("econ.fd.surplus"), eur(ec.food.surplusSaleEur)],
      [t("econ.fd.total"), eur(ec.food.totalEur)],
      [t("econ.fd.wholesale"), eur(ec.food.wholesaleTotalEur)],
    ])));

    const how = el("details", "energy-how-details");
    how.appendChild(el("summary", undefined, t("energy.s.how")));
    const body = el("div", "energy-how");
    for (const k of ["econ.how.energy", "econ.how.water", "econ.how.food", "econ.how.housing", "econ.how.capex"] as const) {
      const para = el("p"); para.innerHTML = t(k); body.appendChild(para);
    }
    how.appendChild(body);
    host.appendChild(how);
  }


  function cmpBarGroup(title: string, items: { label: string; value: number; text: string; tone: string }[]): HTMLElement {
    const wrap = el("div", "cmp-bars");
    wrap.appendChild(el("div", "cmp-bars-title", title));
    const maxAbs = Math.max(1e-6, ...items.map((x) => Math.abs(x.value)));
    for (const it of items) {
      const row = el("div", "cmp-bar-row");
      const head = el("div", "cmp-bar-head");
      head.append(el("span", undefined, it.label), el("strong", undefined, it.text));
      const track = el("div", "cmp-bar-track");
      const fill = el("div", "cmp-bar-fill is-" + it.tone);
      fill.style.width = Math.max(3, Math.round((Math.abs(it.value) / maxAbs) * 100)) + "%";
      track.appendChild(fill);
      row.append(head, track);
      wrap.appendChild(row);
    }
    return wrap;
  }

  function scenarioName(id: ScenarioSummary["id"]): string {
    return t(id === "arbolis" ? "cmp.s.arbolis" : id === "arable" ? "cmp.s.arable" : "cmp.s.suburb");
  }

  function renderCompareLeft(cm: CompareResult, host: HTMLElement): void {
    host.innerHTML = "";
    host.appendChild(el("h2", "energy-col-title", t("cmp.col.left")));

    // Scenario preset switcher: Cautious (safe default) / Expected / Optimistic
    const scBar = el("div", "cmp-scenarios");
    scBar.setAttribute("role", "tablist");
    for (const sc of ["cautious", "expected", "optimistic"] as CompareScenario[]) {
      const btn = el("button", "cmp-sc-btn" + (ccfg.scenario === sc ? " is-on" : ""), t(sc === "cautious" ? "cmp.sc.cautious" : sc === "expected" ? "cmp.sc.expected" : "cmp.sc.optimistic"));
      btn.type = "button";
      btn.setAttribute("role", "tab");
      btn.addEventListener("click", () => { ccfg.scenario = sc; renderAll(); });
      scBar.appendChild(btn);
    }
    host.appendChild(scBar);

    // Computed plain-language verdict line (no hard-coded claims)
    const diffStr = nf(Math.abs(cm.yieldDiffPp), 1);
    const verdictKey: Key = cm.verdict === "par" ? "cmp.verdict.par" : cm.verdict === "above" ? "cmp.verdict.above" : "cmp.verdict.below";
    const vEl = el("div", "cmp-verdict is-" + cm.verdict, t(verdictKey, {
      diff: diffStr,
      arYield: nf(cm.arbolis.netYieldPct ?? 0, 1),
      subYield: nf(cm.suburb.netYieldPct ?? 0, 1),
    }));
    host.appendChild(vEl);

    host.appendChild(el("p", "energy-note", t("cmp.plotNote", {
      ha: nf(cm.siteHa, 2),
      m2: nf(cm.siteAreaM2),
    })));

    const list = [cm.arbolis, cm.arable, cm.suburb];
    const barsWrap = el("div", "energy-sec");
    barsWrap.appendChild(el("h3", undefined, t("cmp.s.bars")));
    barsWrap.appendChild(cmpBarGroup(t("cmp.m.capexRes"), [cm.arbolis, cm.suburb].map((s) => ({
      label: scenarioName(s.id), value: s.capexPerResidentEur ?? 0, text: s.capexPerResidentEur != null ? eurK(s.capexPerResidentEur) + "/res" : "—", tone: s.id,
    }))));
    barsWrap.appendChild(cmpBarGroup(t("cmp.m.netYield"), [cm.arbolis, cm.suburb].map((s) => ({
      label: scenarioName(s.id), value: Math.max(0, s.netYieldPct ?? 0), text: s.netYieldPct != null ? nf(s.netYieldPct, 1) + NB + "%/yr" : "—", tone: s.id,
    }))));
    barsWrap.appendChild(cmpBarGroup(t("cmp.m.sealed"), list.map((s) => ({
      label: scenarioName(s.id), value: s.sealedPct, text: pct(s.sealedPct), tone: s.id,
    }))));
    host.appendChild(barsWrap);

    for (const s of list) {
      const card = el("section", "energy-sec cmp-card is-" + s.id);
      card.appendChild(el("h3", undefined, scenarioName(s.id)));
      card.appendChild(el("p", "energy-note", t(
        s.id === "arbolis" ? "cmp.desc.arbolis" : s.id === "arable" ? "cmp.desc.arable" : "cmp.desc.suburb"
      )));
      const cardRows: [string, string][] = [
        [t("cmp.m.people"), nf(s.peopleHoused)],
        [t("cmp.m.upfront"), s.upfrontCostEur > 0 ? eurK(s.upfrontCostEur) : "€0"],
        [t("cmp.m.capexRes"), s.capexPerResidentEur != null ? eurK(s.capexPerResidentEur) : "—"],
        [t("cmp.m.revYear"), eur(s.yearlyRevenueEur)],
        [t("cmp.m.runYear"), "−" + eur(s.yearlyRunningCostEur)],
        ...(s.id === "arbolis" ? [[t("cmp.m.labour"), nf(s.farmLabourFte, 2) + NB + "FTE (−" + eur(s.farmLabourEur) + ")"] as [string, string]] : []),
        [t("cmp.m.netYear"), eur(s.netYearlyEur)],
        [t("cmp.m.netYield"), s.netYieldPct != null ? nf(s.netYieldPct, 2) + NB + "%/yr" : "—"],
      ];
      card.appendChild(rows(cardRows));
      host.appendChild(card);
    }
  }

  function renderCompareRight(cm: CompareResult, host: HTMLElement): void {
    host.innerHTML = "";
    host.appendChild(el("h2", "energy-col-title", t("cmp.col.right")));
    const list = [cm.arbolis, cm.arable, cm.suburb];
    const fmtSigned = (v: number, unit: string, d = 1) => (v > 0 ? "+" : v < 0 ? "−" : "") + nf(Math.abs(v), d) + NB + unit;

    for (const s of list) {
      const card = el("section", "energy-sec cmp-card is-" + s.id);
      card.appendChild(el("h3", undefined, scenarioName(s.id)));
      const foodVal = s.foodTonnes > 0
        ? nf(s.foodTonnes, 1) + NB + "t (" + nf(s.peopleFedKcal, 0) + NB + t("cmp.m.pplKcal") + ")"
        : "0" + NB + "t";
      const ecoRows: [string, string][] = [
        [t("cmp.m.food"), foodVal],
        [t("cmp.m.energy"), fmtSigned(s.netEnergyMWh, "MWh/yr", 1)],
        [t("cmp.m.sealedGreen"), pct(s.sealedPct) + " / " + pct(s.greenPct)],
        [t("cmp.m.rain"), pct(s.rainKeptPct) + " / " + pct(1 - s.rainKeptPct)],
        [t("cmp.m.opCo2"), fmtSigned(s.opCo2Tonnes, "t" + NB + "CO₂/yr", 1)],
        [t("cmp.m.embCo2"), s.embodiedCo2YrTonnes > 0 ? "~" + nf(s.embodiedCo2YrTonnes, 1) + NB + "t" + NB + "CO₂/yr" : "0" + NB + "t/yr"],
      ];
      if (s.id === "arable") {
        ecoRows.push([t("cmp.m.synthN"), nf(s.synthNKg, 0) + NB + "kg" + NB + "N/yr"]);
        ecoRows.push([t("cmp.m.bio"), t("cmp.bio.arable")]);
      } else if (s.id === "suburb") {
        ecoRows.push([t("cmp.m.bio"), t("cmp.bio.suburb")]);
        ecoRows.push([t("cmp.m.cars"), t("cmp.cars.suburb")]);
      } else {
        ecoRows.push([t("cmp.m.bio"), t("cmp.bio.arbolis")]);
      }
      card.appendChild(rows(ecoRows));
      host.appendChild(card);
    }

    const how = el("details", "energy-how-details");
    how.appendChild(el("summary", undefined, t("energy.s.how")));
    const body = el("div", "energy-how");
    for (const k of ["cmp.how.scenarios", "cmp.how.arable", "cmp.how.suburb", "cmp.how.co2"] as const) {
      const para = el("p"); para.innerHTML = t(k); body.appendChild(para);
    }
    how.appendChild(body);
    host.appendChild(how);
  }

  return {
    open() {
      if (!built) build();
      const vParam = new URLSearchParams(location.search).get("view");
      if (vParam === "economics" && view !== "econ") viewEconBtn.click();
      else if (vParam === "compare" && view !== "cmp") viewCmpBtn.click();
      root.hidden = false;
      root.setAttribute("aria-hidden", "false");
      renderAll();
      sceneHandle?.setActive(true);
    },
    close() {
      sceneHandle?.setActive(false);
      root.hidden = true;
      root.setAttribute("aria-hidden", "true");
    },
    isOpen: () => !root.hidden,
  };
}
