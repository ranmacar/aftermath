import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS, simulate } from "./energy-model.ts";
import { FARM_DEFAULTS, simulateFarm, syncTubesWithLayout } from "./farm-model.ts";
import { ECON_DEFAULTS, simulateEconomics } from "./econ-model.ts";
import { COMPARE_DEFAULTS, simulateCompare } from "./compare-model.ts";

test("comparison scenarios scale with plot layout and stay internally consistent", () => {
  const run = (layout: "circle" | "hex") => {
    const fc = { ...FARM_DEFAULTS, layout };
    const c = syncTubesWithLayout(DEFAULTS, fc);
    const t = simulate(c);
    const f = simulateFarm(c, fc, t);
    const e = simulateEconomics(c, fc, ECON_DEFAULTS, t, f);
    return simulateCompare(c, fc, ECON_DEFAULTS, COMPARE_DEFAULTS, t, f, e);
  };
  const rC = run("circle");
  const rH = run("hex");
  assert.ok(rH.siteHa > rC.siteHa * 1.3);
  for (const r of [rC, rH]) {
    for (const s of [r.arbolis, r.arable, r.suburb]) {
      assert.ok(Math.abs(s.netYearlyEur - (s.yearlyRevenueEur - s.yearlyRunningCostEur)) < 1e-6);
      assert.ok(Math.abs(s.sealedPct + s.greenPct - 1) < 1e-9);
    }
    // Honest ordering: arable is cheapest upfront; suburb seals most & emits most; Arbolis is net energy positive.
    assert.ok(r.arable.upfrontCostEur < r.arbolis.upfrontCostEur);
    assert.ok(r.arbolis.upfrontCostEur < r.suburb.upfrontCostEur);
    assert.ok(r.arbolis.netEnergyMWh > 0 && r.suburb.netEnergyMWh < -100);
    assert.ok(r.suburb.sealedPct > r.arbolis.sealedPct * 5);
    assert.ok(r.arbolis.opCo2Tonnes < r.arable.opCo2Tonnes && r.arable.opCo2Tonnes < r.suburb.opCo2Tonnes);
  }
  assert.ok(rH.suburb.peopleHoused > rC.suburb.peopleHoused);
  assert.ok(rH.arable.foodTonnes > rC.arable.foodTonnes);
});
