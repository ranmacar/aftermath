/**
 * Integrated farm benefits for one Aftermath tower: water cycle, earth tubes, food & embodied energy.
 * Pure maths, no DOM, no Babylon (node tests it).
 *
 * Geometry comes from stages.ts (Agrokruh 18 beds of Ø22 m on a 24 m hex lattice inside a 60 m farm circle).
 * Crop yields reference packages/sim/src/crops.ts (Sophia's Agrokruh catalog).
 * Earth tubes, cistern sizing, runoff shares and greywater rates are labelled engineering assumptions.
 */
import {
  DESIGN, MONTH_DAYS, climateOf, earthTubeProps, envelope, outdoor, simulate, soilTemp,
  type Config, type Result,
} from "./energy-model.ts";

/** From stages.ts (agrokruhBeds / AGRO_*) and docs/themes/tree-habitats-agroforestry.md. Tested against stages.ts. */
export const FARM_DESIGN = {
  /** AGRO_FARM_R: 60 m radius farm circle (~1.13 ha; full H3 r10 hex ≈ 1.5 ha). */
  farmRadius: 60,
  /** agrokruhBeds: 6 inner ring + 12 outer ring. */
  bedCount: 18,
  /** AGRO_BED_R: 11 m radius (Ø22 m discs). */
  bedRadius: 11,
  /** AGRO_CROP_INSET: 0.8 m diameter inset → 21.2 m cropped diameter. */
  cropInset: 0.8,
  /** AGRO_PIVOT_SPACING: 24 m hex lattice spacing. */
  pivotSpacing: 24,
  /** Docs: aiming to stay under 5 % sealed land (tower + paths + ponds). */
  sealedShare: 0.05,
  /** Normal Berlin household mains use (Berliner Wasserbetriebe / BDEW: ~115–125 L/person/day). */
  berlinMainsLpd: 120,
} as const;

export type FarmConfig = {
  /** Roof rain runoff coefficient (horizontal projection of the 20 m solar disc). */
  roofRunoff: number;
  /** Fraction of rain falling outside the tower roof gathered into the tower reservoir. */
  fieldCapture: number;
  /** Effective rainfall share that stays in the crop root zone. */
  effRainShare: number;
  /** Greywater generated per resident (showers, basins, laundry, L/person/day). */
  greywaterLpd: number;
  /** Usable share of greywater after filtering (0–1). */
  greyRecovery: number;
  /** Non-potable domestic demand (toilets, cleaning, L/person/day) that rainwater can replace. */
  nonPotableLpd: number;
  /** FAO-56 crop coefficient Kc for mixed market-garden beds. */
  kcBeds: number;
  /** FAO-56 crop coefficient Kc for mulched food forest. */
  kcForest: number;
  /** Share of food forest water deficit met by supplemental irrigation (0 = purely rain-fed). */
  forestIrrShare: number;
  /** Drip / subsurface irrigation application efficiency (0–1). */
  dripEff: number;
  /** Bed share planted to staples (potatoes, roots), vegetables, and legumes (normalised to 100 %). */
  bedStaplePct: number;
  bedVegPct: number;
  bedLegumePct: number;
  /** Edible annual yield (kg/m²·yr) — defaults grounded in packages/sim/src/crops.ts. */
  stapleYield: number;
  vegYield: number;
  legumeYield: number;
  forestYield: number;
  /** Modest transport & cold-chain energy avoided by growing on site (kWh/kg, Poore & Nemecek 2018). */
  foodTransportKwh: number;
};

export const FARM_DEFAULTS: FarmConfig = {
  roofRunoff: 0.85,
  fieldCapture: 0.15,
  effRainShare: 0.8,
  greywaterLpd: 70,
  greyRecovery: 0.85,
  nonPotableLpd: 40,
  kcBeds: 0.85,
  kcForest: 0.65,
  forestIrrShare: 0.2,
  dripEff: 0.85,
  bedStaplePct: 35,
  bedVegPct: 45,
  bedLegumePct: 20,
  stapleYield: 3.6,
  vegYield: 4.5,
  legumeYield: 1.5,
  forestYield: 1.2,
  foodTransportKwh: 0.5,
};

export type FarmGeometry = {
  farmArea: number;
  roofPlanArea: number;
  bedGrossArea: number;
  bedCropArea: number;
  forestArea: number;
  sealedArea: number;
  meanPivotRun: number;
};

/** Areas (m²) and mean distance from the 18 crop-circle centres to the tower outer wall (m). */
export function farmGeometry(): FarmGeometry {
  const farmArea = Math.PI * FARM_DESIGN.farmRadius ** 2;
  const roofPlanArea = Math.PI * (DESIGN.outerDiameter / 2) ** 2;
  const bedGrossArea = FARM_DESIGN.bedCount * Math.PI * FARM_DESIGN.bedRadius ** 2;
  const cropR = FARM_DESIGN.bedRadius - FARM_DESIGN.cropInset / 2;
  const bedCropArea = FARM_DESIGN.bedCount * Math.PI * cropR ** 2;
  const sealedArea = farmArea * FARM_DESIGN.sealedShare;
  const forestArea = Math.max(0, farmArea - bedGrossArea - sealedArea);
  // 6 inner pivots at spacing a; 6 outer at 2a; 6 outer at a√3. Subtract tower drum radius (7.5 m).
  const a = FARM_DESIGN.pivotSpacing;
  const rWall = DESIGN.wallDiameter / 2;
  const meanPivotRun = (6 * (a - rWall) + 6 * (a * Math.sqrt(3) - rWall) + 6 * (2 * a - rWall)) / 18;
  return { farmArea, roofPlanArea, bedGrossArea, bedCropArea, forestArea, sealedArea, meanPivotRun };
}

export type FarmMonth = {
  rainMm: number;
  et0Mm: number;
  rainRoofM3: number;
  rainSiteM3: number;
  greyM3: number;
  waterSupplyM3: number;
  irrM3: number;
  nonPotableM3: number;
  waterDemandM3: number;
  tubeHeatKWh: number;
  tubeCoolKWh: number;
};

export type FarmResult = {
  geo: FarmGeometry;
  months: FarmMonth[];
  water: {
    rainYearMm: number;
    et0YearMm: number;
    rainRoofM3: number;
    rainSiteM3: number;
    greyM3: number;
    supplyM3: number;
    irrM3: number;
    nonPotableM3: number;
    demandM3: number;
    netM3: number;
    coveredShare: number;
    cisternM3: number;
    berlinBaselineM3: number;
    domesticMainsSavedM3: number;
    domesticMainsSavedShare: number;
    totalOffMainsM3: number;
  };
  tubes: {
    enabled: boolean;
    toTower: boolean;
    eps: number;
    velocity: number;
    flowM3h: number;
    heatKWh: number;
    coolKWh: number;
    totalThermalKWh: number;
    peakLiftC: number;
    peakDropC: number;
    towerElecSavedKWh: number;
  };
  food: {
    seasonFactor: number;
    stapleKg: number;
    vegKg: number;
    legumeKg: number;
    forestKg: number;
    totalKg: number;
    vegFruitShare: number;
    kcalYear: number;
    kcalShare: number;
    transportEnergyKWh: number;
  };
};

const rad = Math.PI / 180;
const MID_DAYS = [17, 47, 75, 105, 135, 162, 198, 228, 258, 288, 318, 344] as const;

/** Daily extraterrestrial radiation Ra (MJ/m²/day, FAO-56 Eq. 21). */
export function extraterrestrialRa(latDeg: number, dayOfYear: number): number {
  const dec = 23.45 * rad * Math.sin((2 * Math.PI * (284 + dayOfYear)) / 365);
  const phi = latDeg * rad;
  const dr = 1 + 0.033 * Math.cos((2 * Math.PI * dayOfYear) / 365);
  const cosWs = Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(dec)));
  const ws = Math.acos(cosWs);
  return ((24 * 60) / Math.PI) * 0.082 * dr * (ws * Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.sin(ws));
}

export function simulateFarm(c: Config, fc: FarmConfig, towerWith?: Result): FarmResult {
  const geo = farmGeometry();
  const env = envelope(c);
  const cl = climateOf(c);
  const et = earthTubeProps(c, env.volume);
  const tMean = cl.t.reduce((a, b) => a + b, 0) / 12;
  const tAmp = (Math.max(...cl.t) - Math.min(...cl.t)) / 2;
  const n0 = cl.lat < 0 ? 196 : 15;

  const months: FarmMonth[] = [];
  let peakLiftC = 0, peakDropC = 0;
  let hour = 0;
  for (let m = 0; m < 12; m++) {
    const days = MONTH_DAYS[m]!;
    const rainMm = cl.rain[m]!;
    const T = cl.t[m]!;
    const Ra = extraterrestrialRa(cl.lat, MID_DAYS[m]!);
    // FAO-56 Hargreaves-Samani reference evapotranspiration (mm/month).
    const et0Mm = Math.max(0, 0.0023 * (T + 17.8) * Math.sqrt(Math.max(1, cl.swing)) * 0.408 * Ra) * days;
    const kcBed = T < 0 ? 0 : T < 5 ? 0.25 : fc.kcBeds;
    const effRain = rainMm * fc.effRainShare;
    const irrBedMm = Math.max(0, et0Mm * kcBed - effRain);
    const irrForestMm = T < 5 ? 0 : Math.max(0, et0Mm * fc.kcForest - effRain) * fc.forestIrrShare;
    const irrM3 = (irrBedMm * geo.bedCropArea + irrForestMm * geo.forestArea) / 1000 / Math.max(0.3, fc.dripEff);
    const nonPotableM3 = (c.residents * fc.nonPotableLpd * days) / 1000;
    const rainRoofM3 = (rainMm * geo.roofPlanArea * fc.roofRunoff) / 1000;
    const rainSiteM3 = (rainMm * (geo.farmArea - geo.roofPlanArea) * fc.fieldCapture) / 1000;
    const greyM3 = (c.residents * fc.greywaterLpd * fc.greyRecovery * days) / 1000;

    let tubeHeatKWh = 0, tubeCoolKWh = 0;
    for (let d = 0; d < days; d++) {
      const dayOfYear = Math.floor(hour / 24) + 1;
      const tSoil = soilTemp(tMean, tAmp, n0, c.tubeDepth, c.soilDiff, dayOfYear);
      for (let h = 0; h < 24; h++, hour++) {
        if (!c.earthTubes) continue;
        const To = outdoor(cl, hour);
        const dt = et.eps * (tSoil - To);
        // Smart bypass: pre-heat when outdoor air is below heating setpoint; pre-cool when warm (> tCool - 4 °C).
        if (To < c.tHeat && dt > 0) {
          tubeHeatKWh += 1.2 * et.flowM3s * dt;
          if (dt > peakLiftC) peakLiftC = dt;
        } else if (To > c.tCool - 4 && dt < 0) {
          tubeCoolKWh += 1.2 * et.flowM3s * (-dt);
          if (-dt > peakDropC) peakDropC = -dt;
        }
      }
    }
    months.push({
      rainMm, et0Mm, rainRoofM3, rainSiteM3, greyM3,
      waterSupplyM3: rainRoofM3 + rainSiteM3 + greyM3,
      irrM3, nonPotableM3,
      waterDemandM3: irrM3 + nonPotableM3,
      tubeHeatKWh, tubeCoolKWh,
    });
  }

  const sum = (k: keyof FarmMonth) => months.reduce((a, r) => a + r[k], 0);
  const rainRoofM3 = sum("rainRoofM3"), rainSiteM3 = sum("rainSiteM3"), greyM3 = sum("greyM3");
  const supplyM3 = rainRoofM3 + rainSiteM3 + greyM3;
  const irrM3 = sum("irrM3"), nonPotableM3 = sum("nonPotableM3");
  const demandM3 = irrM3 + nonPotableM3;
  // Cistern size to bridge dry months: largest drawdown of cumulative monthly net, capped by wet-season surplus.
  let cum = 0, peak = 0, draw = 0;
  for (let i = 0; i < 24; i++) {
    const r = months[i % 12]!;
    cum += r.waterSupplyM3 - r.waterDemandM3;
    if (cum > peak) peak = cum;
    if (peak - cum > draw) draw = peak - cum;
  }
  const wetSurplus = months.reduce((a, r) => a + Math.max(0, r.waterSupplyM3 - r.waterDemandM3), 0);
  const cisternM3 = Math.min(draw, wetSurplus);
  const berlinBaselineM3 = (c.residents * FARM_DESIGN.berlinMainsLpd * 365) / 1000;
  const rainTotalM3 = rainRoofM3 + rainSiteM3;
  const domesticMainsSavedM3 = Math.min(nonPotableM3, rainTotalM3);
  const irrCoveredM3 = Math.min(irrM3, Math.max(0, supplyM3 - domesticMainsSavedM3));
  const totalOffMainsM3 = domesticMainsSavedM3 + irrCoveredM3;

  // Net tower electricity saved by earth tubes when coupled to the tower.
  let towerElecSavedKWh = 0;
  if (c.earthTubes && c.earthTubeToTower) {
    const withEt = towerWith ?? simulate(c);
    const withoutEt = simulate({ ...c, earthTubes: false });
    towerElecSavedKWh = Math.max(0, withoutEt.year.demand - withEt.year.demand);
  }

  // Food & embodied energy: growing months (T >= 5 °C) relative to Berlin's 8 months, capped 0.5–1.3×.
  const growMonths = cl.t.filter((t) => t >= 5).length;
  const seasonFactor = Math.max(0.5, Math.min(1.3, growMonths / 8));
  const pctSum = Math.max(1, fc.bedStaplePct + fc.bedVegPct + fc.bedLegumePct);
  const stapleKg = geo.bedCropArea * (fc.bedStaplePct / pctSum) * fc.stapleYield * seasonFactor;
  const vegKg = geo.bedCropArea * (fc.bedVegPct / pctSum) * fc.vegYield * seasonFactor;
  const legumeKg = geo.bedCropArea * (fc.bedLegumePct / pctSum) * fc.legumeYield * seasonFactor;
  const forestKg = geo.forestArea * fc.forestYield * seasonFactor;
  const totalKg = stapleKg + vegKg + legumeKg + forestKg;
  // Energy densities (kcal/kg) from packages/sim/src/crops.ts (USDA FoodData Central): potato 770, veg ~350, legume ~750, fruit/nut forest ~650.
  const kcalYear = stapleKg * 770 + vegKg * 350 + legumeKg * 750 + forestKg * 650;
  const kcalNeed = Math.max(1, c.residents) * 2200 * 365;
  const vegFruitNeedKg = Math.max(1, c.residents) * 0.4 * 365; // WHO 400 g/person/day

  return {
    geo, months,
    water: {
      rainYearMm: sum("rainMm"), et0YearMm: sum("et0Mm"),
      rainRoofM3, rainSiteM3, greyM3, supplyM3, irrM3, nonPotableM3, demandM3,
      netM3: supplyM3 - demandM3,
      coveredShare: demandM3 > 0 ? Math.min(1, supplyM3 / demandM3) : 1,
      cisternM3,
      berlinBaselineM3,
      domesticMainsSavedM3,
      domesticMainsSavedShare: berlinBaselineM3 > 0 ? domesticMainsSavedM3 / berlinBaselineM3 : 0,
      totalOffMainsM3,
    },
    tubes: {
      enabled: c.earthTubes,
      toTower: c.earthTubeToTower,
      eps: et.eps,
      velocity: et.velocity,
      flowM3h: et.flowM3h,
      heatKWh: sum("tubeHeatKWh"),
      coolKWh: sum("tubeCoolKWh"),
      totalThermalKWh: sum("tubeHeatKWh") + sum("tubeCoolKWh"),
      peakLiftC,
      peakDropC,
      towerElecSavedKWh,
    },
    food: {
      seasonFactor, stapleKg, vegKg, legumeKg, forestKg, totalKg,
      vegFruitShare: (vegKg + forestKg) / vegFruitNeedKg,
      kcalYear,
      kcalShare: kcalYear / kcalNeed,
      transportEnergyKWh: totalKg * fc.foodTransportKwh,
    },
  };
}
