/**
 * Rough energy balance of one Aftermath tower: envelope from the design, plus a quick hourly simulation.
 * Pure maths, no DOM, no Babylon (node tests it).
 *
 * Geometry comes from the construction demo (placements.ts TOWER_SPEC, stages.ts window layout).
 * Everything else is a labelled engineering assumption, editable in the Energy tab.
 *
 * Simulation: one-node RC model (1R1C, like ISO 13790's simple hourly method without the 5R1C split),
 * 8760 hourly steps over a synthetic year: monthly mean temperatures interpolated + a daily sine swing,
 * sun position from latitude, hourly global irradiance = monthly clearness index × extraterrestrial
 * (Duffie & Beckman), diffuse split by Erbs, isotropic sky (Liu & Jordan). No weather noise, no humidity.
 */

export const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

/** From the construction demo. Kept here (not imported) so node can test without Babylon; a test checks they match. */
export const DESIGN = {
  /** TOWER_SPEC.innerDiameter: the heated drum (outer wall, 15 m). */
  wallDiameter: 15,
  /** TOWER_SPEC.outerDiameter: roof disc and balcony edge (20 m). */
  outerDiameter: 20,
  /** TOWER_SPEC.floorH */
  floorH: 3.5,
  /** TOWER_SPEC.floorsFull */
  floors: 7,
  /** stages.ts CORE_D: lift/stair core. */
  coreDiameter: 3,
  /** POD.solarPitchDeg: the pitched solar disc on top. */
  roofPitchDeg: 35,
  /** stages.ts: windows per floor (bedroom 3, living 3, four small rooms 2 each), WINDOW_WIDTH × WINDOW_HEIGHT. */
  windowsPerFloor: 14,
  windowW: 1.13,
  windowH: 1.4,
  /** stages.ts: five room doors (DOOR_WIDTH × DOOR_HEIGHT) and one double main door per floor on the facade. */
  doorsPerFloor: 5,
  doorW: 0.885,
  doorH: 1.985,
  doubleDoorW: 1.77,
  /** Docs: about 20 people per hectare on about 1.5 ha. */
  residents: 30,
} as const;

export type City = { id: string; name: string; lat: number; kt: number; swing: number; t: number[]; rain: number[] };

/** Monthly mean air temperature (°C) and precipitation (mm/month, WMO/national normals, rounded), clearness index, daily swing (K). */
export const CITIES: City[] = [
  { id: "berlin", name: "Berlin", lat: 52.5, kt: 0.42, swing: 8, t: [0.6, 1.4, 4.8, 9.4, 14.2, 17.4, 19.6, 19.1, 15.0, 9.8, 5.0, 1.8], rain: [42, 33, 39, 34, 52, 62, 60, 58, 46, 40, 44, 50] },
  { id: "nitra", name: "Nitra", lat: 48.3, kt: 0.46, swing: 10, t: [-0.5, 1.5, 6, 11.5, 16.5, 19.8, 21.7, 21.3, 16.6, 11, 5.3, 0.8], rain: [31, 29, 33, 38, 59, 64, 57, 52, 46, 40, 47, 44] },
  { id: "stockholm", name: "Stockholm", lat: 59.3, kt: 0.43, swing: 6, t: [-1.6, -2, 0.9, 5.8, 11.2, 15.6, 18.6, 17.6, 12.9, 7.5, 3, -0.2], rain: [37, 29, 27, 29, 34, 62, 62, 66, 53, 51, 48, 48] },
  { id: "madrid", name: "Madrid", lat: 40.4, kt: 0.58, swing: 12, t: [6.3, 7.9, 11.2, 12.9, 16.7, 22.2, 25.6, 25.1, 20.9, 15.1, 9.9, 6.9], rain: [33, 35, 26, 45, 51, 21, 12, 10, 22, 60, 58, 48] },
  { id: "cairo", name: "Cairo", lat: 30.0, kt: 0.63, swing: 11, t: [14, 15.3, 17.8, 21.5, 25, 27.3, 28.1, 28, 26.4, 23.5, 19.3, 15.5], rain: [5, 4, 4, 1, 1, 0, 0, 0, 0, 1, 3, 6] },
  { id: "singapore", name: "Singapore", lat: 1.35, kt: 0.45, swing: 6, t: [26.5, 27.1, 27.5, 28, 28.3, 28.3, 27.9, 27.9, 27.6, 27.6, 27, 26.4], rain: [222, 105, 152, 155, 171, 131, 146, 152, 156, 155, 250, 319] },
  { id: "denver", name: "Denver", lat: 39.7, kt: 0.6, swing: 15, t: [-0.4, 0.6, 4.6, 8.7, 14, 19.5, 23, 21.9, 17.3, 10.4, 4.1, -0.6], rain: [10, 11, 23, 43, 55, 49, 55, 40, 34, 25, 16, 9] },
];

export type Level = "passive" | "good" | "standard" | "old";
/** U-values in W/m²K and air change per hour of leakage. Assumptions: the design does not specify the wall build-up. */
export const LEVELS: Record<Level, { wall: number; win: number; roof: number; floor: number; leak: number }> = {
  passive: { wall: 0.12, win: 0.8, roof: 0.1, floor: 0.15, leak: 0.05 },
  good: { wall: 0.2, win: 1.1, roof: 0.15, floor: 0.25, leak: 0.1 },
  standard: { wall: 0.35, win: 1.4, roof: 0.25, floor: 0.35, leak: 0.2 },
  old: { wall: 1.2, win: 2.8, roof: 0.9, floor: 0.8, leak: 0.5 },
};

export type Config = {
  city: string;
  lat: number; kt: number; hdd: number; cdd: number; rainYear: number; // custom location
  floors: number;
  residents: number;
  level: Level;
  uWall: number; uWin: number; uRoof: number; uFloor: number; leak: number;
  /** Share of each door that is glass. */
  doorGlass: number;
  /** Average height of the atrium glass ring under the pitched roof (m). */
  atriumGlassH: number;
  /** 0 = atrium as cold as outside, 1 = fully heated. */
  atriumFactor: number;
  ventAch: number; hrv: number; purgeAch: number;
  gWin: number; summerShade: number;
  heavyness: number; // thermal capacity, Wh/m²K of floor area
  tHeat: number; tCool: number;
  elecPerson: number; sharedPerM2: number; dhwLitres: number; gainPerson: number;
  /** Ground floor commercial share (0–1); rest of ground floor + atrium is common space. */
  groundCommShare: number; commElecPerM2: number; commonElecPerM2: number;
  roofPvShare: number; balustradeH: number; facadePvShare: number; pvEff: number;
  solarThermal: boolean; stArea: number; stEff: number;
  cop: number; copDhw: number; eer: number; coolToDhw: boolean;
  storeKWh: number; storeEff: number;
  /** Earth tubes at crop-circle centres (assumption, not in CAD yet). */
  earthTubes: boolean; earthTubeToTower: boolean;
  tubeCount: number; tubeLength: number; tubeDiam: number; tubeDepth: number; soilDiff: number; tubeAirflow: number;
};

export const DEFAULTS: Config = {
  city: "berlin", lat: 52.5, kt: 0.42, hdd: 3000, cdd: 100, rainYear: 560,
  floors: DESIGN.floors, residents: DESIGN.residents,
  level: "passive", ...pickLevel("passive"),
  doorGlass: 0.5, atriumGlassH: 6, atriumFactor: 0.5,
  ventAch: 0.4, hrv: 0.8, purgeAch: 2,
  gWin: 0.5, summerShade: 0.3,
  heavyness: 60, tHeat: 20, tCool: 26,
  elecPerson: 1000, sharedPerM2: 4, dhwLitres: 30, gainPerson: 70,
  groundCommShare: 0.6, commElecPerM2: 25, commonElecPerM2: 10,
  roofPvShare: 0.8, balustradeH: 1.1, facadePvShare: 0.5, pvEff: 0.21,
  solarThermal: false, stArea: 40, stEff: 0.5,
  cop: 3.5, copDhw: 2.8, eer: 4, coolToDhw: true,
  storeKWh: 200, storeEff: 0.85,
  earthTubes: true, earthTubeToTower: true,
  tubeCount: 18, tubeLength: 30, tubeDiam: 0.15, tubeDepth: 2.5, soilDiff: 0.043, tubeAirflow: 1800,
};

export function pickLevel(l: Level): Pick<Config, "uWall" | "uWin" | "uRoof" | "uFloor" | "leak"> {
  const v = LEVELS[l];
  return { uWall: v.wall, uWin: v.win, uRoof: v.roof, uFloor: v.floor, leak: v.leak };
}

const rad = Math.PI / 180;

export type Envelope = {
  floorArea: number; heatedArea: number; tfa: number; volume: number;
  resFloors: number; resGfa: number; commGfa: number; groundCommonGfa: number; atriumFloorArea: number; commonTotalGfa: number;
  facadeGross: number; glazing: number; opaque: number; perOrientation: number;
  glazingRatio: number; atriumGlass: number; roofDisc: number; groundSlab: number;
  surface: number; sv: number;
  ua: { wall: number; win: number; atrium: number; floor: number; bridges: number; total: number };
  hVent: number; hTotal: number;
  balconyDepth: number;
};

/** Areas (m²), UA (W/K), ventilation conductance (W/K) of the tower as designed. */
export function envelope(c: Config): Envelope {
  const r = DESIGN.wallDiameter / 2;
  const floorArea = Math.PI * r * r;
  const heatedArea = floorArea * c.floors;
  const resFloors = Math.max(0, Math.round(c.floors) - 1);
  const resGfa = resFloors * floorArea;
  const commShare = Math.max(0, Math.min(1, c.groundCommShare));
  const commGfa = floorArea * commShare;
  const groundCommonGfa = floorArea * (1 - commShare);
  const atriumFloorArea = floorArea;
  const commonTotalGfa = groundCommonGfa + atriumFloorArea;
  const tfa = heatedArea * 0.8; // treated floor area: walls, core and shafts take ~20 % (assumption)
  const volume = heatedArea * DESIGN.floorH;
  const facadeGross = 2 * Math.PI * r * DESIGN.floorH * c.floors;
  const win = DESIGN.windowsPerFloor * DESIGN.windowW * DESIGN.windowH;
  const doors = DESIGN.doorsPerFloor * DESIGN.doorW * DESIGN.doorH + DESIGN.doubleDoorW * DESIGN.doorH;
  const glazing = (win + doors * c.doorGlass) * c.floors;
  const opaque = facadeGross - glazing;
  const atriumGlass = 2 * Math.PI * r * c.atriumGlassH;
  const roofDisc = Math.PI * (DESIGN.outerDiameter / 2) ** 2 / Math.cos(DESIGN.roofPitchDeg * rad);
  const groundSlab = floorArea;
  const surface = facadeGross + atriumGlass + roofDisc + groundSlab;
  const uaWall = c.uWall * opaque;
  const uaWin = c.uWin * glazing;
  // The atrium sits on the top floor: its glass ring and the roof disc lose heat, scaled by how warm the atrium is kept.
  const uaAtrium = c.atriumFactor * (c.uWin * atriumGlass + c.uRoof * roofDisc);
  const uaFloor = 0.5 * c.uFloor * groundSlab; // ground temperature factor 0.5 (EN ISO 13370, rough)
  const bridges = 0.03 * (facadeGross + atriumGlass); // ΔU 0.03 W/m²K for thermal bridges (assumption)
  const total = uaWall + uaWin + uaAtrium + uaFloor + bridges;
  const hVent = 0.34 * volume * (c.ventAch * (1 - c.hrv) + c.leak);
  return {
    floorArea, heatedArea, tfa, volume,
    resFloors, resGfa, commGfa, groundCommonGfa, atriumFloorArea, commonTotalGfa,
    facadeGross, glazing, opaque, perOrientation: facadeGross / 4,
    glazingRatio: glazing / facadeGross, atriumGlass, roofDisc, groundSlab, surface,
    sv: (facadeGross + atriumGlass + floorArea + groundSlab) / volume,
    ua: { wall: uaWall, win: uaWin, atrium: uaAtrium, floor: uaFloor, bridges, total },
    hVent, hTotal: total + hVent, balconyDepth: (DESIGN.outerDiameter - DESIGN.wallDiameter) / 2,
  };
}

export function degreeDays(t: readonly number[], base: number, heating: boolean): number {
  let s = 0;
  for (let m = 0; m < 12; m++) { const d = heating ? base - t[m]! : t[m]! - base; if (d > 0) s += d * MONTH_DAYS[m]!; }
  return s;
}

/** Monthly means of a cosine year that reproduces given HDD and CDD (base 18 °C). */
export function fitTemps(hdd: number, cdd: number, lat: number): number[] {
  let best: number[] = [], err = Infinity;
  const shift = lat < 0 ? 6 : 0;
  for (let mean = -15; mean <= 32; mean += 0.25) for (let amp = 0; amp <= 25; amp += 0.25) {
    const t: number[] = [];
    for (let m = 0; m < 12; m++) t.push(mean - amp * Math.cos((2 * Math.PI * (m - shift + 0.5 - 0.5)) / 12));
    const e = (degreeDays(t, 18, true) - hdd) ** 2 + (degreeDays(t, 18, false) - cdd) ** 2;
    if (e < err) { err = e; best = t; }
  }
  return best;
}

export function climateOf(c: Config): City {
  const preset = CITIES.find((x) => x.id === c.city);
  if (preset) return preset;
  return { id: "custom", name: "", lat: c.lat, kt: c.kt, swing: 8, t: fitTemps(c.hdd, c.cdd, c.lat), rain: MONTH_DAYS.map((d) => (c.rainYear * d) / 365) };
}

export type Sun = { alt: number; az: number; ghi: number; dhi: number; dni: number };

/** Sun and irradiance (W/m²) at solar hour h (0..24) of day-of-year n. Azimuth from south, west positive. */
export function sunAt(lat: number, kt: number, n: number, h: number): Sun {
  const dec = 23.45 * rad * Math.sin((2 * Math.PI * (284 + n)) / 365);
  const w = (h - 12) * 15 * rad;
  const phi = lat * rad;
  const s = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(w);
  if (s <= 0) return { alt: 0, az: 0, ghi: 0, dhi: 0, dni: 0 };
  const alt = Math.asin(s);
  const cosAz = (s * Math.sin(phi) - Math.sin(dec)) / (Math.cos(alt) * Math.cos(phi) || 1e-9);
  const az = Math.sign(w) * Math.acos(Math.max(-1, Math.min(1, cosAz)));
  const g0 = 1367 * (1 + 0.033 * Math.cos((2 * Math.PI * n) / 365)) * s;
  const ghi = kt * g0;
  // Erbs et al. (1982) diffuse fraction
  const kd = kt <= 0.22 ? 1 - 0.09 * kt : kt <= 0.8 ? 0.9511 - 0.1604 * kt + 4.388 * kt ** 2 - 16.638 * kt ** 3 + 12.336 * kt ** 4 : 0.165;
  const dhi = kd * ghi;
  const dni = s > 0.05 ? (ghi - dhi) / s : 0;
  return { alt, az, ghi, dhi, dni };
}

/** Plane tilted by beta (deg), facing azimuth gamma (deg from south): isotropic sky, ground albedo 0.2. */
export function onTilt(sun: Sun, beta: number, gamma: number): number {
  if (sun.ghi <= 0) return 0;
  const b = beta * rad, g = gamma * rad;
  const cosI = Math.sin(sun.alt) * Math.cos(b) + Math.cos(sun.alt) * Math.sin(b) * Math.cos(sun.az - g);
  return Math.max(0, cosI) * sun.dni + sun.dhi * (1 + Math.cos(b)) / 2 + 0.2 * sun.ghi * (1 - Math.cos(b)) / 2;
}

/** Mean over a vertical cylinder (all azimuths): beam averages to DNI·cos(alt)/π. */
export function onCylinder(sun: Sun): number {
  if (sun.ghi <= 0) return 0;
  return (sun.dni * Math.cos(sun.alt)) / Math.PI + 0.5 * sun.dhi + 0.5 * 0.2 * sun.ghi;
}

/** Share of a window left in sun under the balcony (overhang depth d, gap from window head to slab). */
export function balconySunlit(alt: number, depth: number, gap: number, winH: number): number {
  const shaded = depth * Math.tan(alt) - gap;
  return Math.max(0, Math.min(1, 1 - shaded / winH));
}

export type MonthRow = {
  heat: number; cool: number; dhw: number; solarHeat: number; coolToDhw: number;
  hpElec: number; coolElec: number; baseElec: number; demand: number; pv: number;
  imported: number; exported: number; tMin: number; tMax: number;
};

export type Result = {
  env: Envelope; climate: City; hdd: number; cdd: number;
  months: MonthRow[];
  year: MonthRow;
  heatPerM2: number; coolPerM2: number;
  pvRoofArea: number; pvFacadeArea: number;
  net: number; selfSufficiency: number; selfDirect: number; seasonalStore: number;
};

const sum = (rows: MonthRow[], k: keyof MonthRow): number => rows.reduce((a, r) => a + r[k], 0);

/** Kusuda–Achenbach (1965) undisturbed ground temperature (°C) at depth z (m) on day n (1..365). */
export function soilTemp(tMean: number, amp: number, n0: number, z: number, alpha: number, day: number): number {
  const a = Math.max(0.005, alpha);
  const damp = Math.exp(-z * Math.sqrt(Math.PI / (365 * a)));
  const lag = (z / 2) * Math.sqrt(365 / (Math.PI * a));
  return tMean - amp * damp * Math.cos((2 * Math.PI * (day - n0 - lag)) / 365);
}

/** Earth-tube NTU effectiveness, air speed (m/s), and total airflow (m³/s) for parallel buried pipes. */
export function earthTubeProps(c: Config, volume: number): { eps: number; velocity: number; flowM3s: number; flowM3h: number } {
  const flowM3h = c.earthTubeToTower ? volume * c.ventAch : Math.max(10, c.tubeAirflow);
  const flowM3s = flowM3h / 3600;
  const n = Math.max(1, Math.round(c.tubeCount));
  const d = Math.max(0.05, c.tubeDiam);
  const z = Math.max(d, c.tubeDepth);
  const L = Math.max(1, c.tubeLength);
  const vt = flowM3s / n;
  const area = (Math.PI * d * d) / 4;
  const velocity = vt / area;
  const Re = (velocity * d) / 1.5e-5;
  const Nu = Re > 2300 ? 0.023 * Math.pow(Re, 0.8) * Math.pow(0.71, 0.4) : 3.66;
  const hc = (Nu * 0.026) / d;
  const rAir = 1 / (Math.PI * d * hc);
  const rSoil = Math.log(Math.max(1.1, (2 * z) / d)) / (2 * Math.PI * 1.2); // loamy soil k ≈ 1.2 W/mK (assumption)
  const UL = 1 / (rAir + rSoil);
  const eps = vt > 0 ? 1 - Math.exp(-(UL * L) / (1200 * vt)) : 0;
  return { eps, velocity, flowM3s, flowM3h };
}

/** Interpolated outdoor temperature at hour-of-year t (°C). */
export function outdoor(cl: City, t: number): number {
  const day = t / 24;
  let acc = 0, m = 0;
  const mids: number[] = [];
  for (let i = 0; i < 12; i++) { mids.push(acc + MONTH_DAYS[i]! / 2); acc += MONTH_DAYS[i]!; }
  while (m < 11 && day > mids[m + 1]!) m++;
  let a: number, b: number, f: number;
  if (day < mids[0]!) { a = cl.t[11]!; b = cl.t[0]!; f = (day + 365 - mids[11]!) / (mids[0]! + 365 - mids[11]!); }
  else if (day > mids[11]!) { a = cl.t[11]!; b = cl.t[0]!; f = (day - mids[11]!) / (mids[0]! + 365 - mids[11]!); }
  else { a = cl.t[m]!; b = cl.t[m + 1]!; f = (day - mids[m]!) / (mids[m + 1]! - mids[m]!); }
  const hour = t % 24;
  return a + (b - a) * f + (cl.swing / 2) * Math.cos(((hour - 15) / 24) * 2 * Math.PI);
}

export function simulate(c: Config): Result {
  const env = envelope(c);
  const cl = climateOf(c);
  const C = c.heavyness * env.heatedArea; // Wh/K
  const H = env.ua.total;
  const hMech = 0.34 * env.volume * c.ventAch * (1 - c.hrv);
  const hLeak = 0.34 * env.volume * c.leak;
  const hPurge = 0.34 * env.volume * c.purgeAch;
  const etOn = c.earthTubes && c.earthTubeToTower;
  const et = earthTubeProps(c, env.volume);
  const tMean = cl.t.reduce((a, b) => a + b, 0) / 12;
  const tAmp = (Math.max(...cl.t) - Math.min(...cl.t)) / 2;
  const n0 = cl.lat < 0 ? 196 : 15;
  const winHeadGap = DESIGN.floorH - 0.25 - (0.9 + DESIGN.windowH); // slab 0.25 m (assumption), sill 0.9 m (WINDOW_SILL)
  const roofArea = Math.max(0, env.roofDisc * c.roofPvShare - (c.solarThermal ? c.stArea : 0));
  const facadePv = 2 * Math.PI * (DESIGN.outerDiameter / 2) * c.balustradeH * c.floors * c.facadePvShare;
  const people = c.residents * c.gainPerson; // W
  const commEl = env.commGfa * 0.8 * c.commElecPerM2;
  const commonEl = env.commonTotalGfa * 0.8 * c.commonElecPerM2;
  const baseW = (c.residents * c.elecPerson + env.heatedArea * c.sharedPerM2 + commEl + commonEl) * 1000 / 8760; // W average
  const dhwW = (c.residents * c.dhwLitres * 45 * 1.163 * 1.3) / 24; // W average, 45 K rise, 30 % losses
  const months: MonthRow[] = [];
  const zero = (): MonthRow => ({ heat: 0, cool: 0, dhw: 0, solarHeat: 0, coolToDhw: 0, hpElec: 0, coolElec: 0, baseElec: 0, demand: 0, pv: 0, imported: 0, exported: 0, tMin: 99, tMax: -99 });
  let Ti = c.tHeat;
  let soc = 0;
  const dailyNet: number[] = [];
  const eff = Math.sqrt(c.storeEff);
  // Two passes: the first settles the indoor temperature and storage; the second is recorded.
  for (let pass = 0; pass < 2; pass++) {
    months.length = 0; dailyNet.length = 0;
    let hour = 0, dayNet = 0;
    for (let m = 0; m < 12; m++) {
      const row = zero();
      for (let d = 0; d < MONTH_DAYS[m]!; d++) {
        const n = Math.floor(hour / 24) + 1;
        dayNet = 0;
        // Daily solar heat and cooling reject heat for hot water (the design's shared heat pump warms water with its waste heat).
        for (let h = 0; h < 24; h++, hour++) {
          const sun = sunAt(cl.lat, cl.kt, n, h + 0.5);
          const To = outdoor(cl, hour);
          row.tMin = Math.min(row.tMin, To); row.tMax = Math.max(row.tMax, To);
          const cyl = onCylinder(sun);
          const lit = balconySunlit(sun.alt, env.balconyDepth, winHeadGap, DESIGN.windowH);
          const beam = sun.ghi > 0 ? (sun.dni * Math.cos(sun.alt)) / Math.PI : 0;
          const winIrr = beam * lit + (cyl - beam) * 0.8; // balcony also hides part of the sky (assumption)
          const atriumIrr = cyl * c.atriumFactor * 0.5; // half of the atrium's gain reaches the floors (assumption)
          const shade = Ti > c.tCool - 2 ? c.summerShade : 1;
          const solar = (env.glazing * winIrr * shade + env.atriumGlass * atriumIrr * shade) * c.gWin;
          const gains = people + baseW * 0.8 + solar;
          const purge = To < Ti - 1 && Ti > c.tCool - 2 ? hPurge : 0;
          let ventLoss = (hMech + hLeak + purge) * (Ti - To);
          if (etOn) {
            const ts = soilTemp(tMean, tAmp, n0, c.tubeDepth, c.soilDiff, n);
            const dt = et.eps * (ts - To);
            const preHeat = Ti < c.tHeat + 1 && dt > 0;
            const preCool = Ti > c.tCool - 2 && dt < 0;
            if (preHeat) ventLoss = hMech * (Ti - (To + dt)) + (hLeak + purge) * (Ti - To);
            else if (preCool) ventLoss = 0.34 * env.volume * c.ventAch * (Ti - (To + dt)) + (hLeak + purge) * (Ti - To);
          }
          let free = Ti + (gains - H * (Ti - To) - ventLoss) / C;
          let qHeat = 0, qCool = 0;
          if (free < c.tHeat) { qHeat = (c.tHeat - free) * C; free = c.tHeat; }
          else if (free > c.tCool) { qCool = (free - c.tCool) * C; free = c.tCool; }
          Ti = free;
          const qDhw = dhwW;
          const tilt = onTilt(sun, DESIGN.roofPitchDeg, 0);
          let stHeat = c.solarThermal ? c.stArea * tilt * c.stEff : 0;
          stHeat = Math.min(stHeat, qDhw + qHeat);
          let rest = qDhw + qHeat - stHeat;
          const fromCool = c.coolToDhw ? Math.min(qCool * (1 + 1 / c.eer), Math.min(qDhw, rest)) : 0;
          rest -= fromCool;
          const heatShare = qDhw + qHeat > 0 ? rest / (qDhw + qHeat) : 0;
          const hp = heatShare * (qHeat / c.cop + qDhw / c.copDhw);
          const coolE = qCool / c.eer;
          const demand = hp + coolE + baseW;
          const pv = (roofArea * tilt + facadePv * cyl) * c.pvEff * 0.8; // performance ratio 0.8 (assumption)
          let net = pv - demand;
          dayNet += net;
          let imp = 0, exp = 0;
          if (net >= 0) { const room = (c.storeKWh * 1000 - soc) / eff; const put = Math.min(net, room); soc += put * eff; exp = net - put; }
          else { const take = Math.min(soc, -net / eff); soc -= take; imp = -net - take * eff; }
          row.heat += qHeat; row.cool += qCool; row.dhw += qDhw; row.solarHeat += stHeat; row.coolToDhw += fromCool;
          row.hpElec += hp; row.coolElec += coolE; row.baseElec += baseW; row.demand += demand; row.pv += pv;
          row.imported += imp; row.exported += exp;
        }
        dailyNet.push(dayNet);
      }
      months.push(row);
    }
  }
  for (const r of months) for (const k of Object.keys(r) as (keyof MonthRow)[]) if (k !== "tMin" && k !== "tMax") r[k] /= 1000; // Wh → kWh
  const year = zero();
  for (const k of Object.keys(year) as (keyof MonthRow)[]) year[k] = sum(months, k);
  year.tMin = Math.min(...months.map((r) => r.tMin)); year.tMax = Math.max(...months.map((r) => r.tMax));
  // Seasonal store: largest drawdown of the cumulative daily balance over two years, with round-trip losses.
  let cum = 0, peak = 0, draw = 0;
  for (let i = 0; i < 2 * dailyNet.length; i++) {
    const v = dailyNet[i % dailyNet.length]! / 1000;
    cum += v >= 0 ? v * c.storeEff : v;
    peak = Math.max(peak, cum); draw = Math.max(draw, peak - cum);
  }
  const surplus = dailyNet.filter((v) => v > 0).reduce((a, b) => a + b, 0) / 1000 * c.storeEff;
  const direct = months.reduce((a, r) => a + Math.min(r.pv, r.demand), 0);
  return {
    env, climate: cl, hdd: degreeDays(cl.t, 18, true), cdd: degreeDays(cl.t, 18, false),
    months, year,
    heatPerM2: year.heat / env.tfa, coolPerM2: year.cool / env.tfa,
    pvRoofArea: roofArea, pvFacadeArea: facadePv,
    net: year.pv - year.demand,
    selfSufficiency: 1 - year.imported / year.demand,
    selfDirect: direct / year.demand,
    seasonalStore: Math.min(draw, surplus),
  };
}
