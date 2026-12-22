import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { getHexagonAreaAvg, getHexagonEdgeLengthAvg, UNITS } from "h3-js";
import { DEFAULTS, simulate, soilTemp } from "./energy-model.ts";
import { FARM_DEFAULTS, FARM_DESIGN, extraterrestrialRa, farmGeometry, placeFarmCircles, simulateFarm } from "./farm-model.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

test("farm design numbers match stages.ts Agrokruh layout and h3-js res10", () => {
  const s = fs.readFileSync(path.join(here, "stages.ts"), "utf8");
  assert.match(s, new RegExp("const AGRO_FARM_R = " + FARM_DESIGN.farmRadius + ";"));
  assert.match(s, new RegExp("const AGRO_BED_R = " + FARM_DESIGN.bedRadius + ";"));
  assert.match(s, new RegExp("const AGRO_PIVOT_SPACING = " + FARM_DESIGN.pivotSpacing + ";"));
  assert.ok(Math.abs(getHexagonAreaAvg(10, UNITS.m2) - FARM_DESIGN.hexArea) < 1);
  assert.ok(Math.abs(getHexagonEdgeLengthAvg(10, UNITS.m) - FARM_DESIGN.hexEdge) < 0.05);
});

test("both layouts at default Ø22 m: circle counts, areas and forest/meadow split", () => {
  const gCircle = farmGeometry(FARM_DEFAULTS);
  assert.equal(gCircle.bedCount, 18);
  assert.ok(Math.abs(gCircle.siteArea - Math.PI * 60 * 60) < 1e-6);
  assert.ok(gCircle.bedCropArea > 6300 && gCircle.bedCropArea < 6400);
  assert.ok(Math.abs(gCircle.bedGrossArea + gCircle.forestArea + gCircle.meadowArea + gCircle.sealedArea - gCircle.siteArea) < 1e-6);
  assert.ok(gCircle.meanPivotRun > 28 && gCircle.meanPivotRun < 33);

  const gHex = farmGeometry({ ...FARM_DEFAULTS, layout: "hex" });
  assert.equal(gHex.bedCount, 18);
  assert.ok(Math.abs(gHex.siteArea - 15047.5) < 1);
  assert.ok(gHex.interspaceArea > gCircle.interspaceArea * 1.8);
  assert.ok(Math.abs(gHex.bedGrossArea + gHex.forestArea + gHex.meadowArea + gHex.sealedArea - gHex.siteArea) < 1e-6);

  // Diameter slider changes circle count as expected.
  assert.ok(placeFarmCircles("circle", 12).length > 40);
  assert.ok(placeFarmCircles("hex", 26).length > placeFarmCircles("circle", 26).length);
});

test("forest share slider moves food yield and irrigation in the expected direction", () => {
  const low = simulateFarm(DEFAULTS, { ...FARM_DEFAULTS, forestShare: 0.1 });
  const high = simulateFarm(DEFAULTS, { ...FARM_DEFAULTS, forestShare: 1.0 });
  assert.ok(high.food.forestKg > low.food.forestKg * 5);
  assert.ok(high.food.totalKg > low.food.totalKg);
  assert.ok(high.water.irrM3 > low.water.irrM3);
  assert.ok(high.geo.meadowArea < 1e-6 && low.geo.meadowArea > 3000);
});

test("Kusuda-Achenbach soil temperature damps with depth", () => {
  const shallow = soilTemp(10, 10, 15, 0.5, 0.043, 15);
  const deep = soilTemp(10, 10, 15, 3.0, 0.043, 15);
  assert.ok(Math.abs(deep - 10) < Math.abs(shallow - 10));
  assert.ok(extraterrestrialRa(52.5, 172) > extraterrestrialRa(52.5, 355) * 4);
});

test("Berlin default farm balance is physically sensible for both layouts", () => {
  const rC = simulateFarm(DEFAULTS, FARM_DEFAULTS);
  const rH = simulateFarm(DEFAULTS, { ...FARM_DEFAULTS, layout: "hex" });
  assert.ok(rC.water.rainYearMm > 500 && rC.water.rainYearMm < 650);
  assert.ok(rC.water.et0YearMm > 550 && rC.water.et0YearMm < 850);
  assert.ok(rH.water.rainSiteM3 > rC.water.rainSiteM3 * 1.25);
  assert.ok(rH.food.forestKg > rC.food.forestKg * 1.8);
  assert.ok(rC.tubes.eps > 0.5 && rC.tubes.eps < 0.95);
  assert.ok(rC.tubes.towerElecSavedKWh > 100 && rC.tubes.towerElecSavedKWh < 3000);
  assert.ok(rC.food.vegFruitShare > 1);
  assert.ok(rC.food.kcalShare > 0.2 && rC.food.kcalShare < 0.8);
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
