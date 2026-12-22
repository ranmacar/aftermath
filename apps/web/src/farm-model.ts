/**
 * Integrated farm benefits for one Aftermath tower: layout variants, water cycle, earth tubes, food & embodied energy.
 * Pure maths, no DOM, no Babylon (node tests it).
 *
 * Geometry comes from stages.ts (Agrokruh 22 m beds on a 24 m hex lattice inside a 60 m circle) and h3-js res10 hexes.
 * Crop yields reference packages/sim/src/crops.ts (Sophia's Agrokruh catalog).
 * Earth tubes, cistern sizing, runoff shares, greywater rates, and meadow/forest split are labelled assumptions.
 */
import {
  DESIGN, MONTH_DAYS, climateOf, earthTubeProps, envelope, outdoor, simulate, soilTemp,
  type Config, type Result,
} from "./energy-model.ts";

/** From stages.ts (agrokruhBeds / AGRO_*), h3-js res10 averages, and docs/themes/tree-habitats-agroforestry.md. */
export const FARM_DESIGN = {
  /** AGRO_FARM_R: 60 m radius farm circle (~1.13 ha). */
  farmRadius: 60,
  /** h3-js getHexagonAreaAvg(10, UNITS.m2) ≈ 15,047.5 m². */
  hexArea: 15047.5,
  /** h3-js getHexagonEdgeLengthAvg(10, UNITS.m) ≈ 75.864 m (apothem ≈ 65.70 m). */
  hexEdge: 75.864,
  /** agrokruhBeds default: 18 beds (6 inner + 12 outer) at Ø22 m, 24 m spacing. */
  bedCount: 18,
  /** AGRO_BED_R: 11 m radius (Ø22 m discs). */
  bedRadius: 11,
  /** AGRO_CROP_INSET: 0.8 m diameter inset → 21.2 m cropped diameter at Ø22 m. */
  cropInset: 0.8,
  /** AGRO_PIVOT_SPACING: 24 m hex lattice spacing (= 22 m diameter + 2 m path gap). */
  pivotSpacing: 24,
  /** Docs: aiming to stay under 5 % sealed land (tower + paths + ponds). */
  sealedShare: 0.05,
  /** Normal Berlin household mains use (Berliner Wasserbetriebe / BDEW: ~115–125 L/person/day). */
  berlinMainsLpd: 120,
} as const;

export type FarmLayout = "circle" | "hex";

export type PlacedCircle = { x: number; z: number; r: number; dist: number };

export type FarmConfig = {
  /** Layout variant: ~1 ha circle (R = 60 m) or H3 resolution-10 hex (~1.5 ha). */
  layout: FarmLayout;
  /** Crop-circle outer diameter (m); lattice spacing = bedDiameter + bedGap. */
  bedDiameter: number;
  /** Path gap between adjacent crop circles (m); 2 m keeps the 24 m spacing at Ø22 m. */
  bedGap: number;
  /** Share of interspace between circles planted as food forest (0–1); rest is meadow/grass/paths. */
  forestShare: number;
  /** Scale earth-tube count and mean run length automatically with placed crop circles. */
  tubesFollowBeds: boolean;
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
  layout: "circle",
  bedDiameter: FARM_DESIGN.bedRadius * 2,
  bedGap: FARM_DESIGN.pivotSpacing - FARM_DESIGN.bedRadius * 2,
  forestShare: 0.75,
  tubesFollowBeds: true,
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

/**
 * Place crop circles on the Agrokruh hex lattice (pointy-top axial, matching stages.ts agrokruhBeds/h3AgroYaw),
 * clear of the 20 m tower disc and completely inside the chosen site boundary.
 */
export function placeFarmCircles(layout: FarmLayout, bedDiameter: number, bedGap = 2): PlacedCircle[] {
  const r = Math.max(2, bedDiameter / 2);
  const a = bedDiameter + Math.max(0, bedGap);
  const towerClear = DESIGN.outerDiameter / 2 + r;
  const apothem = (FARM_DESIGN.hexEdge * Math.sqrt(3)) / 2;
  const maxBound = layout === "circle" ? FARM_DESIGN.farmRadius : FARM_DESIGN.hexEdge;
  const maxRing = Math.ceil(maxBound / a) + 2;
  // Hex vertices at 0, 60, 120° (matching h3AgroYaw: beds toward vertices) → edge normals at 30, 90, 150°.
  const normals = [Math.PI / 6, Math.PI / 2, (5 * Math.PI) / 6];
  const out: PlacedCircle[] = [];
  for (let q = -maxRing; q <= maxRing; q++) {
    for (let s = -maxRing; s <= maxRing; s++) {
      if (q === 0 && s === 0) continue;
      const x = a * (q + s / 2);
      const z = a * (Math.sqrt(3) / 2) * s;
      const dist = Math.hypot(x, z);
      if (dist < towerClear) continue;
      if (layout === "circle") {
        if (dist + r > FARM_DESIGN.farmRadius) continue;
      } else {
        let inside = true;
        for (const ang of normals) {
          if (Math.abs(x * Math.cos(ang) + z * Math.sin(ang)) + r > apothem) { inside = false; break; }
        }
        if (!inside) continue;
      }
      out.push({ x, z, r, dist });
    }
  }
  return out;
}

export type FarmGeometry = {
  layout: FarmLayout;
  siteArea: number;
  roofPlanArea: number;
  circles: PlacedCircle[];
  bedCount: number;
  bedGrossArea: number;
  bedCropArea: number;
  sealedArea: number;
  interspaceArea: number;
  forestArea: number;
  meadowArea: number;
  meanPivotRun: number;
};

/** Areas (m²), placed circles, and mean distance from circle centres to the tower outer wall (m). */
export function farmGeometry(fc: FarmConfig = FARM_DEFAULTS): FarmGeometry {
  const siteArea = fc.layout === "circle" ? Math.PI * FARM_DESIGN.farmRadius ** 2 : FARM_DESIGN.hexArea;
  const roofPlanArea = Math.PI * (DESIGN.outerDiameter / 2) ** 2;
  const circles = placeFarmCircles(fc.layout, fc.bedDiameter, fc.bedGap);
  const bedCount = circles.length;
  const r = Math.max(2, fc.bedDiameter / 2);
  const bedGrossArea = bedCount * Math.PI * r ** 2;
  const cropR = Math.max(0.5, r - FARM_DESIGN.cropInset / 2);
  const bedCropArea = bedCount * Math.PI * cropR ** 2;
  const sealedArea = Math.max(roofPlanArea, siteArea * FARM_DESIGN.sealedShare);
  const interspaceArea = Math.max(0, siteArea - bedGrossArea - sealedArea);
  const fs = Math.max(0, Math.min(1, fc.forestShare));
  const forestArea = interspaceArea * fs;
  const meadowArea = interspaceArea * (1 - fs);
  const rWall = DESIGN.wallDiameter / 2;
  const meanPivotRun = bedCount > 0
    ? circles.reduce((s, p) => s + Math.max(5, p.dist - rWall), 0) / bedCount
    : 30;
  return {
    layout: fc.layout, siteArea, roofPlanArea, circles, bedCount,
    bedGrossArea, bedCropArea, sealedArea, interspaceArea, forestArea, meadowArea, meanPivotRun,
  };
}

/** Return Config with earth-tube count and run length matched to the layout's circles when enabled. */
export function syncTubesWithLayout(c: Config, fc: FarmConfig): Config {
  if (!fc.tubesFollowBeds) return c;
  const g = farmGeometry(fc);
  return { ...c, tubeCount: Math.max(1, g.bedCount), tubeLength: Math.round(g.meanPivotRun) };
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
    count: number;
    lengthM: number;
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

export function simulateFarm(cIn: Config, fc: FarmConfig, towerWith?: Result): FarmResult {
  const geo = farmGeometry(fc);
  const c = syncTubesWithLayout(cIn, fc);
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
    const et0Mm = Math.max(0, 0.0023 * (T + 17.8) * Math.sqrt(Math.max(1, cl.swing)) * 0.408 * Ra) * days;
    const kcBed = T < 0 ? 0 : T < 5 ? 0.25 : fc.kcBeds;
    const effRain = rainMm * fc.effRainShare;
    const irrBedMm = Math.max(0, et0Mm * kcBed - effRain);
    // Food forest gets supplemental irrigation; meadow/grass/paths are rain-fed (0 irrigation).
    const irrForestMm = T < 5 ? 0 : Math.max(0, et0Mm * fc.kcForest - effRain) * fc.forestIrrShare;
    const irrM3 = (irrBedMm * geo.bedCropArea + irrForestMm * geo.forestArea) / 1000 / Math.max(0.3, fc.dripEff);
    const nonPotableM3 = (c.residents * fc.nonPotableLpd * days) / 1000;
    const rainRoofM3 = (rainMm * geo.roofPlanArea * fc.roofRunoff) / 1000;
    const rainSiteM3 = (rainMm * (geo.siteArea - geo.roofPlanArea) * fc.fieldCapture) / 1000;
    const greyM3 = (c.residents * fc.greywaterLpd * fc.greyRecovery * days) / 1000;

    let tubeHeatKWh = 0, tubeCoolKWh = 0;
    for (let d = 0; d < days; d++) {
      const dayOfYear = Math.floor(hour / 24) + 1;
      const tSoil = soilTemp(tMean, tAmp, n0, c.tubeDepth, c.soilDiff, dayOfYear);
      for (let h = 0; h < 24; h++, hour++) {
        if (!c.earthTubes) continue;
        const To = outdoor(cl, hour);
        const dt = et.eps * (tSoil - To);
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

  let towerElecSavedKWh = 0;
  if (c.earthTubes && c.earthTubeToTower) {
    const withEt = towerWith ?? simulate(c);
    const withoutEt = simulate({ ...c, earthTubes: false });
    towerElecSavedKWh = Math.max(0, withoutEt.year.demand - withEt.year.demand);
  }

  const growMonths = cl.t.filter((t) => t >= 5).length;
  const seasonFactor = Math.max(0.5, Math.min(1.3, growMonths / 8));
  const pctSum = Math.max(1, fc.bedStaplePct + fc.bedVegPct + fc.bedLegumePct);
  const stapleKg = geo.bedCropArea * (fc.bedStaplePct / pctSum) * fc.stapleYield * seasonFactor;
  const vegKg = geo.bedCropArea * (fc.bedVegPct / pctSum) * fc.vegYield * seasonFactor;
  const legumeKg = geo.bedCropArea * (fc.bedLegumePct / pctSum) * fc.legumeYield * seasonFactor;
  const forestKg = geo.forestArea * fc.forestYield * seasonFactor;
  const totalKg = stapleKg + vegKg + legumeKg + forestKg;
  const kcalYear = stapleKg * 770 + vegKg * 350 + legumeKg * 750 + forestKg * 650;
  const kcalNeed = Math.max(1, c.residents) * 2200 * 365;
  const vegFruitNeedKg = Math.max(1, c.residents) * 0.4 * 365;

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
      count: c.tubeCount,
      lengthM: c.tubeLength,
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
