import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS, simulate } from "./energy-model.ts";
import { FARM_DEFAULTS, simulateFarm, syncTubesWithLayout } from "./farm-model.ts";
import { ECON_DEFAULTS, simulateEconomics } from "./econ-model.ts";

test("economics totals add up cleanly for Berlin defaults", () => {
  const c = syncTubesWithLayout(DEFAULTS, FARM_DEFAULTS);
  const t = simulate(c);
  const f = simulateFarm(c, FARM_DEFAULTS, t);
  const e = simulateEconomics(c, FARM_DEFAULTS, ECON_DEFAULTS, t, f);
  assert.ok(Math.abs(e.totals.energyAndWaterEur - (e.energy.netBenefitEur + e.water.totalEur)) < 1e-6);
  assert.ok(Math.abs(e.totals.nonHousingEur - (e.totals.energyAndWaterEur + e.food.totalEur)) < 1e-6);
  assert.ok(Math.abs(e.totals.grandTotalEur - (e.housing.totalRentYear + e.totals.nonHousingEur)) < 1e-6);
  assert.ok(Math.abs(e.food.totalEur - (e.food.eatenValueEur + e.food.surplusSaleEur)) < 1e-6);
  assert.ok(Math.abs(e.water.totalEur - (e.water.domesticSavedEur + e.water.irrigationSavedEur)) < 1e-6);
  assert.ok(Math.abs(e.capex.totalEur - (e.capex.pvEur + e.capex.storeEur + e.capex.tubesEur + e.capex.cisternEur)) < 1e-6);
  // Housing dominates the total; energy+water and food are positive.
  assert.ok(e.housing.totalRentYear > e.totals.nonHousingEur);
  assert.ok(e.energy.netBenefitEur > 10000);
  assert.ok(e.water.totalEur > 2000);
  assert.ok(e.food.totalEur > 20000);
  assert.ok(e.capex.simplePaybackYears != null && e.capex.simplePaybackYears > 5 && e.capex.simplePaybackYears < 40);
});

test("price inputs and toggles move totals in the expected direction", () => {
  const c = syncTubesWithLayout(DEFAULTS, FARM_DEFAULTS);
  const t = simulate(c);
  const f = simulateFarm(c, FARM_DEFAULTS, t);
  const base = simulateEconomics(c, FARM_DEFAULTS, ECON_DEFAULTS, t, f);
  const hiElec = simulateEconomics(c, FARM_DEFAULTS, { ...ECON_DEFAULTS, elecPrice: 0.5 }, t, f);
  assert.ok(hiElec.energy.gridAvoidedEur > base.energy.gridAvoidedEur);
  assert.ok(hiElec.energy.netBenefitEur > base.energy.netBenefitEur);
  const wsFood = simulateEconomics(c, FARM_DEFAULTS, { ...ECON_DEFAULTS, foodRetailMode: false }, t, f);
  assert.ok(wsFood.food.totalEur < base.food.totalEur);
  const allIn = simulateEconomics(c, FARM_DEFAULTS, { ...ECON_DEFAULTS, allInRentMode: true }, t, f);
  assert.ok(allIn.housing.totalRentYear > base.housing.totalRentYear);
  const hiWater = simulateEconomics(c, FARM_DEFAULTS, { ...ECON_DEFAULTS, waterCombinedPrice: 6 }, t, f);
  assert.ok(hiWater.water.totalEur > base.water.totalEur);
});
