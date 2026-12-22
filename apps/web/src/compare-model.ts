/**
 * Defensible side-by-side plot comparison on the exact same site area (1.13 ha circle or 1.50 ha H3 res-10 hex):
 * 1) Arbolis tower + integrated farm
 * 2) Typical Brandenburg conventional arable land
 * 3) Typical Berlin/Brandenburg suburban single-family / terraced development
 *
 * Land purchase is excluded consistently from all three scenarios' capex so construction & system costs are compared
 * on equal footing (land values remain visible in Economics). Three symmetric scenario presets:
 * Cautious (safe default), Expected, Optimistic.
 * Pure maths, no DOM, no Babylon (node tests it).
 */
import type { Config, Result } from "./energy-model.ts";
import type { FarmConfig, FarmResult } from "./farm-model.ts";
import type { EconConfig, EconResult } from "./econ-model.ts";

export type CompareScenario = "cautious" | "expected" | "optimistic";

export type CompareConfig = {
  scenario: CompareScenario;
  /** Brandenburg arable grain/oilseed rotation average yield (t/ha·yr, rough assumption). */
  arableYieldTHa: number;
  /** Average farm-gate crop price (€/t, rough assumption). */
  arablePriceT: number;
  /** CAP basic direct payment (€/ha·yr). Default €145/ha (BMEL / BAnz AT 09.12.2026 B2: €144.74/ha). */
  arableCapHa: number;
  /** Arable variable + machinery costs (€/ha·yr, rough KTBL/LKSH assumption). */
  arableCostHa: number;
  /** Synthetic nitrogen fertiliser input (kg N/ha·yr, rough German arable average). */
  arableNHa: number;
  /** Arable operational GHG emissions (t CO₂e/ha·yr, rough UBA/Thünen mineral-soil estimate). */
  arableGhgHa: number;
  /** Suburban development density (housing units / ha, typical outer Berlin / Brandenburg Speckgürtel). */
  suburbUnitsHa: number;
  /** Residents per suburban house (rough assumption). */
  suburbResPerUnit: number;
  /** Living area per suburban house (m², rough assumption). */
  suburbM2PerUnit: number;
  /** Sealed area share of suburban development (0–1, typical 0.4–0.6 per UBA). */
  suburbSealedShare: number;
  /** Suburban space heating + DHW energy (kWh/m²·a, GEG/typical standard, rough assumption). */
  suburbHeatM2: number;
};

export const COMPARE_DEFAULTS: CompareConfig = {
  scenario: "cautious",
  arableYieldTHa: 6.0,
  arablePriceT: 225,
  arableCapHa: 145,
  arableCostHa: 1050,
  arableNHa: 130,
  arableGhgHa: 2.5,
  suburbUnitsHa: 18,
  suburbResPerUnit: 2.3,
  suburbM2PerUnit: 130,
  suburbSealedShare: 0.5,
  suburbHeatM2: 65,
};

export type ScenarioPreset = {
  /** Tower turnkey build cost excl. land (€/m² usable; ARGE//eV Kiel Mar 2026 median €4,631/m²). */
  towerBuildM2: number;
  /** Suburban turnkey build cost excl. land (€/m² living; Destatis May 2026 + BKI KG 200–700). */
  suburbBuildM2: number;
  /** PV yield multiplier (real-world soiling/inverter derating). */
  pvFactor: number;
  /** Cap on tower electric self-sufficiency (0.70 = Leukefeld Cottbus real-world benchmark). */
  autarkyCap: number;
  /** Farm harvest yield multiplier (0.70 = −30 % cautious). */
  foodYieldFactor: number;
  /** Value eaten food at wholesale only when true (cautious), or retail when false. */
  foodWholesaleOnly: boolean;
  /** Market-garden labour intensity (FTE / ha of intensive crop beds; Solawi / Marktgarten benchmark). */
  bedFtePerHa: number;
  /** Food-forest / agroforestry labour intensity (FTE / ha of perennial interspace). */
  forestFtePerHa: number;
  /** Employer total annual cost per FTE (€/FTE·yr; 2026 min wage €13.90 + 21 % AG ≈ €33.6k, gardener tariff ~€42–46k). */
  wagePerFteEur: number;
  /** Farm seed, compost, tools, machinery & upkeep (€/ha·yr). */
  farmInputsHa: number;
  /** Building & systems maintenance share of capex (%/yr). */
  towerMaintPct: number;
  suburbMaintPct: number;
  /** Insurance + property management (€/m² usable·yr, symmetric for tower & suburban). */
  insMgmtM2: number;
  /** Rent vacancy & arrears allowance (share of gross rent). */
  towerVacancy: number;
  suburbVacancy: number;
  /** Arable yield & cost multipliers (symmetric sensitivity). */
  arableYieldMult: number;
  arableCostMult: number;
};

export const SCENARIO_PRESETS: Record<CompareScenario, ScenarioPreset> = {
  cautious: {
    towerBuildM2: 4800,
    suburbBuildM2: 3300,
    pvFactor: 0.85,
    autarkyCap: 0.70,
    foodYieldFactor: 0.70,
    foodWholesaleOnly: true,
    bedFtePerHa: 1.8,
    forestFtePerHa: 0.25,
    wagePerFteEur: 46000,
    farmInputsHa: 3000,
    towerMaintPct: 0.012,
    suburbMaintPct: 0.010,
    insMgmtM2: 8,
    towerVacancy: 0.04,
    suburbVacancy: 0.02,
    arableYieldMult: 0.85,
    arableCostMult: 1.10,
  },
  expected: {
    towerBuildM2: 4300,
    suburbBuildM2: 3600,
    pvFactor: 0.95,
    autarkyCap: 0.85,
    foodYieldFactor: 0.90,
    foodWholesaleOnly: false,
    bedFtePerHa: 1.3,
    forestFtePerHa: 0.20,
    wagePerFteEur: 42000,
    farmInputsHa: 2200,
    towerMaintPct: 0.010,
    suburbMaintPct: 0.010,
    insMgmtM2: 8,
    towerVacancy: 0.025,
    suburbVacancy: 0.025,
    arableYieldMult: 1.0,
    arableCostMult: 1.0,
  },
  optimistic: {
    towerBuildM2: 3600,
    suburbBuildM2: 4000,
    pvFactor: 1.0,
    autarkyCap: 1.0,
    foodYieldFactor: 1.0,
    foodWholesaleOnly: false,
    bedFtePerHa: 0.8,
    forestFtePerHa: 0.15,
    wagePerFteEur: 36000,
    farmInputsHa: 1500,
    towerMaintPct: 0.008,
    suburbMaintPct: 0.011,
    insMgmtM2: 8,
    towerVacancy: 0.015,
    suburbVacancy: 0.035,
    arableYieldMult: 1.15,
    arableCostMult: 0.90,
  },
};

export type ScenarioSummary = {
  id: "arbolis" | "arable" | "suburb";
  peopleHoused: number;
  /** Upfront construction + systems capex, excluding land purchase consistently across all 3 scenarios. */
  upfrontCostEur: number;
  capexPerResidentEur: number | null;
  /** Gross revenue after vacancy allowance (€/yr). */
  yearlyRevenueEur: number;
  /** Complete yearly running costs (maintenance, insurance/mgmt, energy, water, farm labour & inputs). */
  yearlyRunningCostEur: number;
  netYearlyEur: number;
  /** Net yearly return on upfront capex (null if capex is 0). */
  netYieldPct: number | null;
  /** Paid farm labour (FTE and €/yr; > 0 for Arbolis). */
  farmLabourFte: number;
  farmLabourEur: number;
  farmInputsEur: number;
  foodTonnes: number;
  peopleFedKcal: number;
  netEnergyMWh: number;
  sealedPct: number;
  greenPct: number;
  rainKeptPct: number;
  opCo2Tonnes: number;
  embodiedCo2YrTonnes: number;
  synthNKg: number;
};

export type VerdictKind = "par" | "above" | "below";

export type CompareResult = {
  scenario: CompareScenario;
  preset: ScenarioPreset;
  siteAreaM2: number;
  siteHa: number;
  arbolis: ScenarioSummary;
  arable: ScenarioSummary;
  suburb: ScenarioSummary;
  /** Computed comparison of Arbolis vs Suburban net yield on capex (percentage points). */
  yieldDiffPp: number;
  verdict: VerdictKind;
};

/** UBA 2025 German electricity grid factor: 344 g CO₂/kWh (Mar 2026); natural gas ~201 g CO₂/kWh. */
const GRID_CO2_KG = 0.344;
const GAS_CO2_KG = 0.201;
const KCAL_PER_PERSON_YEAR = 2200 * 365;

export function simulateCompare(
  c: Config,
  _fc: FarmConfig,
  ec: EconConfig,
  cc: CompareConfig,
  tower: Result,
  farm: FarmResult,
  econ: EconResult,
): CompareResult {
  const p = SCENARIO_PRESETS[cc.scenario];
  const siteAreaM2 = farm.geo.siteArea;
  const ha = siteAreaM2 / 10000;

  // 1. Arbolis tower + integrated farm (land excluded consistently across all 3 scenarios)
  const arTotalUsable = econ.rentableArea + econ.commonArea;
  const arBuildEur = arTotalUsable * p.towerBuildM2;
  const arUpfront = arBuildEur + econ.capex.totalEur;

  // Energy under scenario PV derating & autarky cap (e.g. 70 % Leukefeld Cottbus benchmark in Cautious)
  const pvAdj = tower.year.pv * p.pvFactor;
  const maxSelf = tower.year.demand * p.autarkyCap;
  const pvSelfBase = Math.max(0, tower.year.demand - tower.year.imported);
  const selfUsed = Math.min(pvSelfBase * p.pvFactor, maxSelf, pvAdj);
  const gridImportKWh = Math.max(0, tower.year.demand - selfUsed);
  const pvExportKWh = Math.max(0, pvAdj - selfUsed);
  const arFeedInEur = pvExportKWh * ec.feedInPrice;
  const arGridImportEur = gridImportKWh * ec.elecPrice;

  // Food revenue under scenario yield & pricing
  const baseFoodEur = p.foodWholesaleOnly ? econ.food.wholesaleTotalEur : econ.food.totalEur;
  const arFoodEur = baseFoodEur * p.foodYieldFactor;

  // Rent after vacancy allowance
  const arRentNetVacancy = econ.housing.totalRentYear * (1 - p.towerVacancy);
  const arRevenue = arRentNetVacancy + arFeedInEur + arFoodEur;

  // Complete running costs: farm labour + farm inputs + building/systems maintenance + insurance/mgmt + grid import
  const bedHa = farm.geo.bedCropArea / 10000;
  const forestHa = farm.geo.forestArea / 10000;
  const arLabourFte = bedHa * p.bedFtePerHa + forestHa * p.forestFtePerHa;
  const arLabourEur = arLabourFte * p.wagePerFteEur;
  const arFarmInputsEur = (bedHa + forestHa) * p.farmInputsHa;
  const arMaintEur = arUpfront * p.towerMaintPct;
  const arInsMgmtEur = arTotalUsable * p.insMgmtM2;
  const arRunning = arGridImportEur + arMaintEur + arInsMgmtEur + arLabourEur + arFarmInputsEur;
  const arNet = arRevenue - arRunning;

  const arSealed = farm.geo.sealedArea / siteAreaM2;
  const arOpCo2 = ((gridImportKWh - pvExportKWh) * GRID_CO2_KG) / 1000;
  const arEmbodied = (arTotalUsable * 450) / 50 / 1000;
  const arbolis: ScenarioSummary = {
    id: "arbolis",
    peopleHoused: c.residents,
    upfrontCostEur: arUpfront,
    capexPerResidentEur: c.residents > 0 ? arUpfront / c.residents : null,
    yearlyRevenueEur: arRevenue,
    yearlyRunningCostEur: arRunning,
    netYearlyEur: arNet,
    netYieldPct: arUpfront > 0 ? (arNet / arUpfront) * 100 : null,
    farmLabourFte: arLabourFte,
    farmLabourEur: arLabourEur,
    farmInputsEur: arFarmInputsEur,
    foodTonnes: (farm.food.totalKg * p.foodYieldFactor) / 1000,
    peopleFedKcal: (farm.food.kcalYear * p.foodYieldFactor) / KCAL_PER_PERSON_YEAR,
    netEnergyMWh: (pvAdj - tower.year.demand) / 1000,
    sealedPct: arSealed,
    greenPct: 1 - arSealed,
    rainKeptPct: 0.95,
    opCo2Tonnes: arOpCo2,
    embodiedCo2YrTonnes: arEmbodied,
    synthNKg: 0,
  };

  // 2. Typical Brandenburg conventional arable land (land purchase excluded; contractor/machinery in running costs)
  const grainTonnes = cc.arableYieldTHa * p.arableYieldMult * ha;
  const arableRev = grainTonnes * cc.arablePriceT + cc.arableCapHa * ha;
  const arableCost = cc.arableCostHa * p.arableCostMult * ha;
  const arable: ScenarioSummary = {
    id: "arable",
    peopleHoused: 0,
    upfrontCostEur: 0,
    capexPerResidentEur: null,
    yearlyRevenueEur: arableRev,
    yearlyRunningCostEur: arableCost,
    netYearlyEur: arableRev - arableCost,
    netYieldPct: null,
    farmLabourFte: 0.01 * ha,
    farmLabourEur: 0, // included in contractor/machinery cost per ha
    farmInputsEur: arableCost,
    foodTonnes: grainTonnes,
    peopleFedKcal: (grainTonnes * 1000 * 3300) / KCAL_PER_PERSON_YEAR,
    netEnergyMWh: -1.0 * ha,
    sealedPct: 0,
    greenPct: 1,
    rainKeptPct: 0.85,
    opCo2Tonnes: cc.arableGhgHa * ha,
    embodiedCo2YrTonnes: 0,
    synthNKg: cc.arableNHa * ha,
  };

  // 3. Typical Berlin/Brandenburg suburban single-family / terraced development (land excluded consistently)
  const units = cc.suburbUnitsHa * ha;
  const subPeople = Math.round(units * cc.suburbResPerUnit);
  const subLivingM2 = units * cc.suburbM2PerUnit;
  const subUpfront = subLivingM2 * p.suburbBuildM2;
  const subGrossRent = subLivingM2 * ec.coldRentM2 * 12;
  const subRev = subGrossRent * (1 - p.suburbVacancy);
  const subHeatKWh = subLivingM2 * cc.suburbHeatM2;
  const subElecKWh = subPeople * 1200;
  const subWaterM3 = (subPeople * 120 * 365) / 1000;
  const subMaintEur = subUpfront * p.suburbMaintPct;
  const subInsMgmtEur = subLivingM2 * p.insMgmtM2;
  // Landlord/total societal running costs (symmetric with Arbolis, which includes total operational energy & water)
  const subRunning =
    subMaintEur +
    subInsMgmtEur +
    subHeatKWh * ec.refHeatPrice +
    subElecKWh * ec.elecPrice +
    subWaterM3 * ec.waterCombinedPrice;
  const subNet = subRev - subRunning;
  const subOpCo2 = (subHeatKWh * GAS_CO2_KG + subElecKWh * GRID_CO2_KG) / 1000;
  const subEmbodied = (subLivingM2 * 450) / 50 / 1000;
  const suburb: ScenarioSummary = {
    id: "suburb",
    peopleHoused: subPeople,
    upfrontCostEur: subUpfront,
    capexPerResidentEur: subPeople > 0 ? subUpfront / subPeople : null,
    yearlyRevenueEur: subRev,
    yearlyRunningCostEur: subRunning,
    netYearlyEur: subNet,
    netYieldPct: subUpfront > 0 ? (subNet / subUpfront) * 100 : null,
    farmLabourFte: 0,
    farmLabourEur: 0,
    farmInputsEur: 0,
    foodTonnes: 0,
    peopleFedKcal: 0,
    netEnergyMWh: -(subHeatKWh + subElecKWh) / 1000,
    sealedPct: cc.suburbSealedShare,
    greenPct: 1 - cc.suburbSealedShare,
    rainKeptPct: 1 - cc.suburbSealedShare,
    opCo2Tonnes: subOpCo2,
    embodiedCo2YrTonnes: subEmbodied,
    synthNKg: 0,
  };

  const yieldDiffPp = (arbolis.netYieldPct ?? 0) - (suburb.netYieldPct ?? 0);
  const verdict: VerdictKind = Math.abs(yieldDiffPp) <= 0.35 ? "par" : yieldDiffPp > 0 ? "above" : "below";

  return { scenario: cc.scenario, preset: p, siteAreaM2, siteHa: ha, arbolis, arable, suburb, yieldDiffPp, verdict };
}
