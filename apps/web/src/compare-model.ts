/**
 * Side-by-side plot comparison on the exact same site area (1.13 ha circle or 1.50 ha H3 res-10 hex):
 * 1) Arbolis tower + integrated farm (current model)
 * 2) Typical Brandenburg conventional arable land
 * 3) Typical Berlin/Brandenburg suburban single-family / terraced development
 *
 * Pure maths, no DOM, no Babylon (node tests it). All benchmarks are rough, labelled, and cited in the UI.
 */
import type { Config, Result } from "./energy-model.ts";
import type { FarmConfig, FarmResult } from "./farm-model.ts";
import type { EconConfig, EconResult } from "./econ-model.ts";

export type CompareConfig = {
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

export type ScenarioSummary = {
  id: "arbolis" | "arable" | "suburb";
  peopleHoused: number;
  upfrontCostEur: number;
  yearlyRevenueEur: number;
  yearlyRunningCostEur: number;
  netYearlyEur: number;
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

export type CompareResult = {
  siteAreaM2: number;
  siteHa: number;
  arbolis: ScenarioSummary;
  arable: ScenarioSummary;
  suburb: ScenarioSummary;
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
  const siteAreaM2 = farm.geo.siteArea;
  const ha = siteAreaM2 / 10000;

  // 1. Arbolis tower + integrated farm
  const arUpfront = econ.housing.buildCostRough + econ.capex.totalEur + econ.housing.farmLandValue;
  const arRevenue = econ.housing.totalRentYear + econ.energy.feedInEur + econ.food.totalEur;
  // Running costs: remaining grid import + rough building upkeep (€15/m² usable) + rough farm inputs (€1,500/ha)
  const arTotalUsable = econ.rentableArea + econ.commonArea;
  const arRunning = econ.energy.towerGridImportEur + arTotalUsable * 15 + ha * 1500;
  const arSealed = farm.geo.sealedArea / siteAreaM2;
  const arOpCo2 = ((tower.year.imported - tower.year.exported) * GRID_CO2_KG) / 1000;
  const arEmbodied = (arTotalUsable * 450) / 50 / 1000; // ~450 kg CO₂/m² amortised over 50 yr (rough)
  const arbolis: ScenarioSummary = {
    id: "arbolis",
    peopleHoused: c.residents,
    upfrontCostEur: arUpfront,
    yearlyRevenueEur: arRevenue,
    yearlyRunningCostEur: arRunning,
    netYearlyEur: arRevenue - arRunning,
    foodTonnes: farm.food.totalKg / 1000,
    peopleFedKcal: farm.food.kcalYear / KCAL_PER_PERSON_YEAR,
    netEnergyMWh: (tower.year.pv - tower.year.demand) / 1000,
    sealedPct: arSealed,
    greenPct: 1 - arSealed,
    rainKeptPct: 0.95,
    opCo2Tonnes: arOpCo2,
    embodiedCo2YrTonnes: arEmbodied,
    synthNKg: 0,
  };

  // 2. Typical Brandenburg conventional arable land
  const grainTonnes = cc.arableYieldTHa * ha;
  const arableRev = grainTonnes * cc.arablePriceT + cc.arableCapHa * ha;
  const arableCost = cc.arableCostHa * ha;
  const arable: ScenarioSummary = {
    id: "arable",
    peopleHoused: 0,
    upfrontCostEur: econ.housing.farmLandValue,
    yearlyRevenueEur: arableRev,
    yearlyRunningCostEur: arableCost,
    netYearlyEur: arableRev - arableCost,
    foodTonnes: grainTonnes,
    // Direct human-edible grain potential (~3,300 kcal/kg); note in UI that ~60 % of German grain goes to feed/fuel.
    peopleFedKcal: (grainTonnes * 1000 * 3300) / KCAL_PER_PERSON_YEAR,
    netEnergyMWh: -1.0 * ha, // tractor diesel & field work (~1 MWh/ha)
    sealedPct: 0,
    greenPct: 1,
    rainKeptPct: 0.85,
    opCo2Tonnes: cc.arableGhgHa * ha,
    embodiedCo2YrTonnes: 0,
    synthNKg: cc.arableNHa * ha,
  };

  // 3. Typical Berlin/Brandenburg suburban single-family / terraced development
  const units = cc.suburbUnitsHa * ha;
  const subPeople = Math.round(units * cc.suburbResPerUnit);
  const subLivingM2 = units * cc.suburbM2PerUnit;
  const subUpfront = econ.housing.buildLandValue + subLivingM2 * ec.buildCostM2;
  const subRev = subLivingM2 * ec.coldRentM2 * 12;
  const subHeatKWh = subLivingM2 * cc.suburbHeatM2;
  const subElecKWh = subPeople * 1200; // slightly higher suburban household power
  const subWaterM3 = (subPeople * 120 * 365) / 1000;
  const subRunning =
    subLivingM2 * 15 +
    subHeatKWh * ec.refHeatPrice +
    subElecKWh * ec.elecPrice +
    subWaterM3 * ec.waterCombinedPrice;
  const subOpCo2 = (subHeatKWh * GAS_CO2_KG + subElecKWh * GRID_CO2_KG) / 1000;
  const subEmbodied = (subLivingM2 * 450) / 50 / 1000;
  const suburb: ScenarioSummary = {
    id: "suburb",
    peopleHoused: subPeople,
    upfrontCostEur: subUpfront,
    yearlyRevenueEur: subRev,
    yearlyRunningCostEur: subRunning,
    netYearlyEur: subRev - subRunning,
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

  return { siteAreaM2, siteHa: ha, arbolis, arable, suburb };
}
