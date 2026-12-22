import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DEFAULTS, simulate, soilTemp } from "./energy-model.ts";
import { FARM_DEFAULTS, FARM_DESIGN, extraterrestrialRa, farmGeometry, simulateFarm } from "./farm-model.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

test("farm design numbers match stages.ts Agrokruh layout", () => {
  const s = fs.readFileSync(path.join(here, "stages.ts"), "utf8");
  assert.match(s, new RegExp("const AGRO_FARM_R = " + FARM_DESIGN.farmRadius + ";"));
  assert.match(s, new RegExp("const AGRO_BED_R = " + FARM_DESIGN.bedRadius + ";"));
  assert.match(s, new RegExp("const AGRO_PIVOT_SPACING = " + FARM_DESIGN.pivotSpacing + ";"));
});

test("farm geometry areas and pivot distances add up", () => {
  const g = farmGeometry();
  assert.ok(Math.abs(g.farmArea - Math.PI * 60 * 60) < 1e-6);
  assert.ok(g.bedCropArea > 6300 && g.bedCropArea < 6400, String(g.bedCropArea));
  assert.ok(g.forestArea > 3500 && g.forestArea < 4200, String(g.forestArea));
  assert.ok(Math.abs(g.bedGrossArea + g.forestArea + g.sealedArea - g.farmArea) < 1e-6);
  assert.ok(g.meanPivotRun > 28 && g.meanPivotRun < 33, String(g.meanPivotRun));
});

test("Kusuda-Achenbach soil temperature damps with depth", () => {
  const shallow = soilTemp(10, 10, 15, 0.5, 0.043, 15);
  const deep = soilTemp(10, 10, 15, 3.0, 0.043, 15);
  assert.ok(Math.abs(deep - 10) < Math.abs(shallow - 10));
  assert.ok(extraterrestrialRa(52.5, 172) > extraterrestrialRa(52.5, 355) * 4);
});

test("Berlin default farm balance is physically sensible", () => {
  const r = simulateFarm(DEFAULTS, FARM_DEFAULTS);
  assert.ok(r.water.rainYearMm > 500 && r.water.rainYearMm < 650);
  assert.ok(r.water.et0YearMm > 550 && r.water.et0YearMm < 850, String(r.water.et0YearMm));
  assert.ok(r.water.supplyM3 > 1200 && r.water.supplyM3 < 2500, String(r.water.supplyM3));
  assert.ok(r.water.cisternM3 > 200 && r.water.cisternM3 < 1500, String(r.water.cisternM3));
  assert.ok(r.water.domesticMainsSavedShare > 0.2 && r.water.domesticMainsSavedShare <= 0.5);
  assert.ok(r.tubes.eps > 0.5 && r.tubes.eps < 0.95, String(r.tubes.eps));
  assert.ok(r.tubes.heatKWh > 5000 && r.tubes.heatKWh < 20000, String(r.tubes.heatKWh));
  assert.ok(r.tubes.peakLiftC > 5 && r.tubes.peakLiftC < 15, String(r.tubes.peakLiftC));
  assert.ok(r.tubes.towerElecSavedKWh > 100 && r.tubes.towerElecSavedKWh < 3000, String(r.tubes.towerElecSavedKWh));
  assert.ok(r.food.vegFruitShare > 1, String(r.food.vegFruitShare));
  assert.ok(r.food.kcalShare > 0.2 && r.food.kcalShare < 0.8, String(r.food.kcalShare));
});

test("climates and toggles move farm outputs in the right direction", () => {
  const berlin = simulateFarm(DEFAULTS, FARM_DEFAULTS);
  const madrid = simulateFarm({ ...DEFAULTS, city: "madrid" }, FARM_DEFAULTS);
  const singapore = simulateFarm({ ...DEFAULTS, city: "singapore" }, FARM_DEFAULTS);
  assert.ok(madrid.water.irrM3 > berlin.water.irrM3 * 2);
  assert.ok(singapore.water.netM3 > 0 && singapore.water.cisternM3 === 0);
  const noTubes = simulateFarm({ ...DEFAULTS, earthTubes: false }, FARM_DEFAULTS);
  assert.equal(noTubes.tubes.totalThermalKWh, 0);
  assert.equal(noTubes.tubes.towerElecSavedKWh, 0);
  assert.ok(simulate(DEFAULTS).year.demand < simulate({ ...DEFAULTS, earthTubes: false }).year.demand);
});
