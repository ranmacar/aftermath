import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS, simulate } from "./energy-model.ts";
import { FARM_DEFAULTS, simulateFarm, syncTubesWithLayout } from "./farm-model.ts";
import { ECON_DEFAULTS, simulateEconomics } from "./econ-model.ts";

test("ground floor commercial/common + atrium split and totals add up cleanly", () => {
  const c = syncTubesWithLayout(DEFAULTS, FARM_DEFAULTS);
  const t = simulate(c);
  const f = simulateFarm(c, FARM_DEFAULTS, t);
  const e = simulateEconomics(c, FARM_DEFAULTS, ECON_DEFAULTS, t, f);
  // 7 floors → 6 residential floors × 4 flats/floor = 24 flats; atrium + 40 % ground floor = common area.
  assert.equal(e.resFloors, 6);
  assert.equal(e.flats, 24);
  assert.ok(e.resLivingArea > 800 && e.resLivingArea < 850);
  assert.ok(e.commArea > 75 && e.commArea < 90);
  assert.ok(e.commonArea > 180 && e.commonArea < 210);
  assert.ok(Math.abs(e.rentableArea - (e.resLivingArea + e.commArea)) < 1e-6);
  assert.ok(Math.abs(e.housing.totalRentYear - (e.housing.resColdRentYear + e.housing.allInPremiumYear + e.housing.commRentYear)) < 1e-6);
  assert.ok(Math.abs(e.housing.assetValueMultiplier - (e.housing.resAssetValue + e.housing.commAssetValue)) < 1e-6);
  assert.ok(Math.abs(e.totals.energyAndWaterEur - (e.energy.netBenefitEur + e.water.totalEur)) < 1e-6);
  assert.ok(Math.abs(e.totals.nonHousingEur - (e.totals.energyAndWaterEur + e.food.totalEur)) < 1e-6);
  assert.ok(Math.abs(e.totals.grandTotalEur - (e.housing.totalRentYear + e.totals.nonHousingEur)) < 1e-6);
  assert.ok(e.housing.totalRentYear > e.totals.nonHousingEur);
});

test("price inputs, commercial share, and flats per floor move outputs as expected", () => {
  const c = syncTubesWithLayout(DEFAULTS, FARM_DEFAULTS);
  const t = simulate(c);
  const f = simulateFarm(c, FARM_DEFAULTS, t);
  const base = simulateEconomics(c, FARM_DEFAULTS, ECON_DEFAULTS, t, f);
  const hiElec = simulateEconomics(c, FARM_DEFAULTS, { ...ECON_DEFAULTS, elecPrice: 0.5 }, t, f);
  assert.ok(hiElec.energy.netBenefitEur > base.energy.netBenefitEur);
  const wsFood = simulateEconomics(c, FARM_DEFAULTS, { ...ECON_DEFAULTS, foodRetailMode: false }, t, f);
  assert.ok(wsFood.food.totalEur < base.food.totalEur);
  const hiComm = simulateEconomics(c, FARM_DEFAULTS, { ...ECON_DEFAULTS, commRentM2: 30 }, t, f);
  assert.ok(hiComm.housing.commRentYear > base.housing.commRentYear);
  assert.ok(hiComm.housing.commAssetValue > base.housing.commAssetValue);
  const twoFlats = simulateEconomics(c, FARM_DEFAULTS, { ...ECON_DEFAULTS, flatsPerFloor: 2 }, t, f);
  assert.equal(twoFlats.flats, 12);
  assert.ok(twoFlats.totals.perFlatMonth > base.totals.perFlatMonth * 1.9);
  const noCommC = syncTubesWithLayout({ ...DEFAULTS, groundCommShare: 0 }, FARM_DEFAULTS);
  const noCommT = simulate(noCommC);
  const noCommE = simulateEconomics(noCommC, FARM_DEFAULTS, ECON_DEFAULTS, noCommT, simulateFarm(noCommC, FARM_DEFAULTS, noCommT));
  assert.equal(noCommE.commArea, 0);
  assert.equal(noCommE.housing.commRentYear, 0);
  assert.ok(noCommT.year.baseElec < t.year.baseElec);
});
