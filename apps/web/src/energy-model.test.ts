import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { DEFAULTS, DESIGN, balconySunlit, degreeDays, envelope, fitTemps, onCylinder, onTilt, pickLevel, simulate, sunAt } from "./energy-model.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

test("design numbers match the construction demo", () => {
  const p = fs.readFileSync(path.join(here, "placements.ts"), "utf8");
  assert.match(p, new RegExp("innerDiameter: " + DESIGN.wallDiameter + ","));
  assert.match(p, new RegExp("outerDiameter: " + DESIGN.outerDiameter + ","));
  assert.match(p, new RegExp("floorsFull: " + DESIGN.floors + ","));
  assert.match(p, new RegExp("solarPitchDeg: " + DESIGN.roofPitchDeg + ","));
  const s = fs.readFileSync(path.join(here, "stages.ts"), "utf8");
  assert.match(s, /WINDOW_WIDTH = 1\.13;/);
  assert.match(s, /WINDOW_HEIGHT = 1\.40;/);
  assert.match(s, /const CORE_D = 3;/);
});

test("envelope of the default tower: areas, S/V and UA add up", () => {
  const e = envelope(DEFAULTS);
  assert.ok(Math.abs(e.floorArea - 176.7) < 0.1);
  assert.ok(Math.abs(e.facadeGross - 2 * Math.PI * 7.5 * 3.5 * 7) < 1e-6);
  assert.ok(Math.abs(e.perOrientation * 4 - e.facadeGross) < 1e-9);
  assert.ok(e.glazingRatio > 0.12 && e.glazingRatio < 0.25, String(e.glazingRatio));
  const u = e.ua;
  assert.ok(Math.abs(u.wall + u.win + u.atrium + u.floor + u.bridges - u.total) < 1e-9);
  assert.ok(e.sv > 0.2 && e.sv < 0.6, String(e.sv));
  assert.ok(envelope({ ...DEFAULTS, ...pickLevel("old") }).ua.total > 4 * u.total);
});

test("degree days and the fitted cosine year agree", () => {
  assert.equal(degreeDays(Array(12).fill(10), 18, true), 8 * 365);
  const t = fitTemps(3000, 150, 52);
  assert.ok(Math.abs(degreeDays(t, 18, true) - 3000) < 60);
  assert.ok(Math.abs(degreeDays(t, 18, false) - 150) < 60);
});

test("sun: noon altitude, night, irradiance on planes", () => {
  const s = sunAt(52.5, 0.5, 172, 12);
  assert.ok(Math.abs((s.alt * 180) / Math.PI - 61) < 0.6);
  assert.equal(sunAt(52.5, 0.5, 172, 0).ghi, 0);
  assert.ok(onTilt(sunAt(52.5, 0.5, 355, 12), 35, 0) > sunAt(52.5, 0.5, 355, 12).ghi);
  assert.ok(onCylinder(s) < s.ghi);
  assert.equal(balconySunlit(0, 2.5, 0.95, 1.4), 1);
  assert.equal(balconySunlit(Math.PI / 2.2, 2.5, 0.95, 1.4), 0);
});

test("Berlin passive default sits near passive-house benchmarks", () => {
  const r = simulate(DEFAULTS);
  // Passive House limit: ≤ 15 kWh/m²·a heating. A compact round tower should land below it.
  assert.ok(r.heatPerM2 > 2 && r.heatPerM2 <= 15, String(r.heatPerM2));
  assert.ok(r.coolPerM2 < 10, String(r.coolPerM2));
  // Global horizontal in Berlin is about 1000 kWh/m²·a; roof PV should yield 900–1300 kWh/kWp-ish per m² × eff.
  assert.ok(r.year.pv > 20000 && r.year.pv < 120000, String(r.year.pv));
  assert.ok(r.selfSufficiency > 0 && r.selfSufficiency <= 1);
  const winter = r.months[0]!, summer = r.months[6]!;
  assert.ok(winter.heat > summer.heat && summer.pv > winter.pv);
});

test("worse envelope, colder or hotter places behave as expected", () => {
  const base = simulate(DEFAULTS);
  const std = simulate({ ...DEFAULTS, level: "standard", ...pickLevel("standard") });
  assert.ok(std.heatPerM2 > 2 * base.heatPerM2);
  assert.ok(simulate({ ...DEFAULTS, city: "stockholm" }).heatPerM2 > base.heatPerM2);
  assert.ok(simulate({ ...DEFAULTS, city: "cairo" }).coolPerM2 > 5 * base.coolPerM2);
  const st = simulate({ ...DEFAULTS, solarThermal: true });
  assert.ok(st.year.solarHeat > 0 && st.pvRoofArea < base.pvRoofArea);
  const big = simulate({ ...DEFAULTS, storeKWh: 100000 });
  assert.ok(big.selfSufficiency >= base.selfSufficiency);
});
