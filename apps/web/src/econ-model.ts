/**
 * Rough yearly economics (€) for one Aftermath tower and its integrated farm:
 * residential & commercial rent, common space, asset/land value, energy, water, food, and rough capex payback.
 * Pure maths, no DOM, no Babylon (node tests it).
 *
 * All prices are editable assumptions. Default 2025/2026 Berlin/Germany benchmarks are cited in the UI.
 */
import type { Config, Result } from "./energy-model.ts";
import type { FarmConfig, FarmResult } from "./farm-model.ts";

export type EconConfig = {
  /** Retail grid electricity price (€/kWh). Default: €0.373/kWh (BDEW Strompreisanalyse, Oct 2026). */
  elecPrice: number;
  /** PV export feed-in tariff (€/kWh). Default: €0.067/kWh (Bundesnetzagentur EEG 10–40 kWp, Aug–Dec 2026). */
  feedInPrice: number;
  /** Reference building heating fuel price (€/kWh). Default: €0.117/kWh (BDEW Gaspreisanalyse MFH, Oct 2026). */
  refHeatPrice: number;
  /** Reference Berlin apartment building space heating need (kWh/m²·a, rough assumption). */
  refHeatPerM2: number;
  /** Combined Berlin fresh water + wastewater tariff (€/m³). Default: €3.97/m³ (BWB 2026: €1.813 + €2.155). */
  waterCombinedPrice: number;
  /** Fresh water only (€/m³, for irrigation). Default: €1.81/m³ (BWB 2026). */
  waterFreshPrice: number;
  /** Use retail grocery prices instead of wholesale/farm-gate for resident-eaten food. */
  foodRetailMode: boolean;
  /** Retail-to-farm-gate multiplier when valuing resident-eaten food at retail (rough assumption). */
  retailMult: number;
  /** Conservative farm-gate / wholesale crop prices (€/kg, rough assumptions). */
  priceStaple: number;
  priceVeg: number;
  priceLegume: number;
  priceForest: number;
  /** Net usable area share of GFA (0–1, rough assumption; 0.78 ≈ walls/core/circulation ~22 %). */
  livingShare: number;
  /** Number of flats per residential floor (floors 2..N). Default 4 (24 flats for 30 residents on 6 res floors). */
  flatsPerFloor: number;
  /** Residential cold rent (€/m²·month). Default: €15.00/m² (IBB Wohnungsmarktbericht 2025 Berlin asking rent €15.78). */
  coldRentM2: number;
  /** Ground-floor commercial rent (€/m²·month). Default: €18.00/m² (IVD Berlin-Brandenburg 2026/2027 neighbourhood retail/studio). */
  commRentM2: number;
  /** Enable Leukefeld-style all-inclusive energy flat-rate rent premium on residential flats. */
  allInRentMode: boolean;
  /** Flat-rate energy premium on top of residential cold rent (€/m²·month, assumption). */
  allInPremiumM2: number;
  /** Residential gross rental multiplier (Kaufpreisfaktor). Default: 20.7× (BBI Berlin multi-family report, Nov 2026). */
  rentMultiplier: number;
  /** Commercial rental multiplier. Default: 18.2× (Gutachterausschuss Berlin Immobilienmarktbericht 2025/2026, S. 45). */
  commMultiplier: number;
  /** Rough construction cost (€/m² usable area, assumption). */
  buildCostM2: number;
  /** Farmland price (€/m²). Default: €1.35/m² (Amt für Statistik Berlin-Brandenburg 2025: €13,540/ha). */
  farmLandM2: number;
  /** Building land comparison (€/m², rough Brandenburg residential assumption). */
  buildLandM2: number;
  /** Rough capex unit costs for energy & water systems (assumptions). */
  capexPvKwp: number;
  capexStoreKwh: number;
  capexTubeM: number;
  capexCisternM3: number;
};

export const ECON_DEFAULTS: EconConfig = {
  elecPrice: 0.373,
  feedInPrice: 0.067,
  refHeatPrice: 0.117,
  refHeatPerM2: 100,
  waterCombinedPrice: 3.97,
  waterFreshPrice: 1.81,
  foodRetailMode: true,
  retailMult: 2.2,
  priceStaple: 0.45,
  priceVeg: 1.5,
  priceLegume: 2.0,
  priceForest: 1.8,
  livingShare: 0.78,
  flatsPerFloor: 4,
  coldRentM2: 15.0,
  commRentM2: 18.0,
  allInRentMode: false,
  allInPremiumM2: 1.5,
  rentMultiplier: 20.7,
  commMultiplier: 18.2,
  buildCostM2: 4300,
  farmLandM2: 1.35,
  buildLandM2: 150,
  capexPvKwp: 1100,
  capexStoreKwh: 450,
  capexTubeM: 60,
  capexCisternM3: 350,
};

export type EconResult = {
  resLivingArea: number;
  commArea: number;
  commonArea: number;
  rentableArea: number;
  resFloors: number;
  flats: number;
  housing: {
    rentPerM2Month: number;
    resColdRentYear: number;
    allInPremiumYear: number;
    commRentYear: number;
    totalRentYear: number;
    resAssetValue: number;
    commAssetValue: number;
    assetValueMultiplier: number;
    buildCostRough: number;
    farmLandValue: number;
    buildLandValue: number;
  };
  energy: {
    selfConsumedKWh: number;
    gridAvoidedEur: number;
    feedInEur: number;
    refHeatingEur: number;
    towerGridImportEur: number;
    earthTubeEur: number;
    netBenefitEur: number;
    netEnergyCostM2Month: number;
    gridImportPerFlatMonth: number;
  };
  water: {
    domesticSavedEur: number;
    irrigationSavedEur: number;
    totalEur: number;
  };
  food: {
    wholesaleTotalEur: number;
    eatenValueEur: number;
    surplusSaleEur: number;
    totalEur: number;
  };
  totals: {
    energyAndWaterEur: number;
    foodEur: number;
    housingEur: number;
    nonHousingEur: number;
    grandTotalEur: number;
    perResidentYear: number;
    perFlatMonth: number;
    perM2Month: number;
    nonHousingPerM2Month: number;
  };
  capex: {
    pvKwp: number;
    pvEur: number;
    storeEur: number;
    tubesEur: number;
    cisternEur: number;
    totalEur: number;
    simplePaybackYears: number | null;
  };
};

export function simulateEconomics(c: Config, _fc: FarmConfig, ec: EconConfig, tower: Result, farm: FarmResult): EconResult {
  const eff = Math.max(0.4, Math.min(1, ec.livingShare));
  const env = tower.env;
  const resLivingArea = env.resGfa * eff;
  const commArea = env.commGfa * eff;
  const commonArea = env.commonTotalGfa * eff; // ground common + atrium (neither residential nor rentable)
  const rentableArea = resLivingArea + commArea;
  const resFloors = env.resFloors;
  const flats = Math.max(1, resFloors * Math.max(1, Math.round(ec.flatsPerFloor)));

  // 1. Housing, commercial & land value
  const resColdRentYear = resLivingArea * ec.coldRentM2 * 12;
  const allInPremiumYear = ec.allInRentMode ? resLivingArea * ec.allInPremiumM2 * 12 : 0;
  const commRentYear = commArea * ec.commRentM2 * 12;
  const totalRentYear = resColdRentYear + allInPremiumYear + commRentYear;
  const rentPerM2Month = ec.coldRentM2 + (ec.allInRentMode ? ec.allInPremiumM2 : 0);
  const resAssetValue = resColdRentYear * ec.rentMultiplier;
  const commAssetValue = commRentYear * ec.commMultiplier;
  const assetValueMultiplier = resAssetValue + commAssetValue;
  const buildCostRough = (rentableArea + commonArea) * ec.buildCostM2;
  const farmLandValue = farm.geo.siteArea * ec.farmLandM2;
  const buildLandValue = farm.geo.siteArea * ec.buildLandM2;

  // 2. Energy economics
  const selfConsumedKWh = Math.max(0, tower.year.demand - tower.year.imported);
  const gridAvoidedEur = selfConsumedKWh * ec.elecPrice;
  const feedInEur = tower.year.exported * ec.feedInPrice;
  // Reference Berlin building: heated usable area (residential + ground floor) at refHeatPerM2 + same DHW on gas (90 % boiler).
  const heatedUsable = env.heatedArea * eff;
  const refHeatKWh = (heatedUsable * ec.refHeatPerM2 + tower.year.dhw) / 0.9;
  const refHeatingEur = refHeatKWh * ec.refHeatPrice;
  const towerGridImportEur = tower.year.imported * ec.elecPrice;
  const earthTubeEur = farm.tubes.towerElecSavedKWh * ec.elecPrice;
  const refBaseElecEur = tower.year.baseElec * ec.elecPrice;
  const netBenefitEur = refHeatingEur + refBaseElecEur - towerGridImportEur + feedInEur;
  const netEnergyOutlay = towerGridImportEur - feedInEur;
  const netEnergyCostM2Month = rentableArea > 0 ? netEnergyOutlay / rentableArea / 12 : 0;
  const gridImportPerFlatMonth = towerGridImportEur / flats / 12;

  // 3. Water economics
  const domesticSavedEur = farm.water.domesticMainsSavedM3 * ec.waterCombinedPrice;
  const irrCoveredM3 = Math.max(0, farm.water.totalOffMainsM3 - farm.water.domesticMainsSavedM3);
  const irrigationSavedEur = irrCoveredM3 * ec.waterFreshPrice;
  const waterTotalEur = domesticSavedEur + irrigationSavedEur;

  // 4. Food economics
  const fd = farm.food;
  const res = Math.max(1, c.residents);
  const cap = (harvest: number, maxKg: number) => ({ eaten: Math.min(harvest, maxKg), surplus: Math.max(0, harvest - maxKg) });
  const s = cap(fd.stapleKg, res * 70);
  const v = cap(fd.vegKg, res * 110);
  const l = cap(fd.legumeKg, res * 20);
  const fr = cap(fd.forestKg, res * 60);
  const eatenMult = ec.foodRetailMode ? Math.max(1, ec.retailMult) : 1;
  const wholesaleTotalEur =
    fd.stapleKg * ec.priceStaple + fd.vegKg * ec.priceVeg + fd.legumeKg * ec.priceLegume + fd.forestKg * ec.priceForest;
  const eatenValueEur =
    (s.eaten * ec.priceStaple + v.eaten * ec.priceVeg + l.eaten * ec.priceLegume + fr.eaten * ec.priceForest) * eatenMult;
  const surplusSaleEur =
    s.surplus * ec.priceStaple + v.surplus * ec.priceVeg + l.surplus * ec.priceLegume + fr.surplus * ec.priceForest;
  const foodTotalEur = eatenValueEur + surplusSaleEur;

  // 5. Totals
  const energyAndWaterEur = netBenefitEur + waterTotalEur;
  const nonHousingEur = energyAndWaterEur + foodTotalEur;
  const grandTotalEur = totalRentYear + nonHousingEur;

  // 6. Rough capex & simple payback
  const pvKwp = (tower.pvRoofArea + tower.pvFacadeArea) * c.pvEff;
  const pvEur = pvKwp * ec.capexPvKwp;
  const storeEur = c.storeKWh * ec.capexStoreKwh;
  const tubesEur = farm.tubes.enabled ? farm.tubes.count * farm.tubes.lengthM * ec.capexTubeM : 0;
  const cisternEur = farm.water.cisternM3 * ec.capexCisternM3;
  const capexTotalEur = pvEur + storeEur + tubesEur + cisternEur;
  const simplePaybackYears = energyAndWaterEur > 1 ? capexTotalEur / energyAndWaterEur : null;

  return {
    resLivingArea, commArea, commonArea, rentableArea, resFloors, flats,
    housing: {
      rentPerM2Month, resColdRentYear, allInPremiumYear, commRentYear, totalRentYear,
      resAssetValue, commAssetValue, assetValueMultiplier, buildCostRough, farmLandValue, buildLandValue,
    },
    energy: {
      selfConsumedKWh, gridAvoidedEur, feedInEur, refHeatingEur, towerGridImportEur,
      earthTubeEur, netBenefitEur, netEnergyCostM2Month, gridImportPerFlatMonth,
    },
    water: { domesticSavedEur, irrigationSavedEur, totalEur: waterTotalEur },
    food: { wholesaleTotalEur, eatenValueEur, surplusSaleEur, totalEur: foodTotalEur },
    totals: {
      energyAndWaterEur, foodEur: foodTotalEur, housingEur: totalRentYear, nonHousingEur, grandTotalEur,
      perResidentYear: grandTotalEur / res,
      perFlatMonth: grandTotalEur / flats / 12,
      perM2Month: rentableArea > 0 ? grandTotalEur / rentableArea / 12 : 0,
      nonHousingPerM2Month: rentableArea > 0 ? nonHousingEur / rentableArea / 12 : 0,
    },
    capex: { pvKwp, pvEur, storeEur, tubesEur, cisternEur, totalEur: capexTotalEur, simplePaybackYears },
  };
}
