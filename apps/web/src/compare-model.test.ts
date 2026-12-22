import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULTS, simulate } from "./energy-model.ts";
import { FARM_DEFAULTS, simulateFarm, syncTubesWithLayout } from "./farm-model.ts";
import { ECON_DEFAULTS, simulateEconomics } from "./econ-model.ts";
import { COMPARE_DEFAULTS, simulateCompare, type CompareScenario } from "./compare-model.ts";

test("comparison scenarios include farm labour, scale with layout, and order cautious < expected < optimistic", () => {
  const run = (layout: "circle" | "hex", scenario: CompareScenario) => {
    const fc = { ...FARM_DEFAULTS, layout };
    const c = syncTubesWithLayout(DEFAULTS, fc);
    const t = simulate(c);
    const f = simulateFarm(c, fc, t);
    const e = simulateEconomics(c, fc, ECON_DEFAULTS, t, f);
    return simulateCompare(c, fc, ECON_DEFAULTS, { ...COMPARE_DEFAULTS, scenario }, t, f, e);
  };
  for (const layout of ["circle", "hex"] as const) {
    const rC = run(layout, "cautious");
    const rE = run(layout, "expected");
    const rO = run(layout, "optimistic");
    // Cautious MUST include paid farm labour > 0 and inputs > 0
    assert.ok(rC.arbolis.farmLabourFte > 0.8);
    assert.ok(rC.arbolis.farmLabourEur > 30000);
    assert.ok(rC.arbolis.farmInputsEur > 1000);
    // Monotonicity across cautious -> expected -> optimistic for Arbolis net yield
    assert.ok((rC.arbolis.netYieldPct ?? 0) < (rE.arbolis.netYieldPct ?? 0));
    assert.ok((rE.arbolis.netYieldPct ?? 0) < (rO.arbolis.netYieldPct ?? 0));
    // Internal accounting consistency
    for (const r of [rC, rE, rO]) {
      for (const s of [r.arbolis, r.arable, r.suburb]) {
        assert.ok(Math.abs(s.netYearlyEur - (s.yearlyRevenueEur - s.yearlyRunningCostEur)) < 1e-6);
        assert.ok(Math.abs(s.sealedPct + s.greenPct - 1) < 1e-9);
      }
      assert.ok(r.suburb.sealedPct > r.arbolis.sealedPct * 5);
      assert.ok(r.arbolis.opCo2Tonnes < r.arable.opCo2Tonnes && r.arable.opCo2Tonnes < r.suburb.opCo2Tonnes);
    }
  }
});
