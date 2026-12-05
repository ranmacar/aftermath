import assert from "node:assert/strict";
import test from "node:test";
import { formatClock, lightLook, sunVector, wrapHours } from "./sun.ts";

const len = (v: { east: number; north: number; up: number }) =>
  Math.hypot(v.east, v.north, v.up);

test("equinox noon is overhead at the equator", () => {
  const s = sunVector(0, 12, 0);
  assert.ok(Math.abs(len(s) - 1) < 1e-6);
  assert.ok(s.up > 0.99);
  assert.ok(Math.abs(s.east) < 1e-6);
  assert.ok(Math.abs(s.north) < 1e-6);
});

test("equinox noon sits due south in the north and due north in the south", () => {
  const north = sunVector(45, 12, 0);
  assert.ok(Math.abs(north.elevation - Math.PI / 4) < 1e-3);
  assert.ok(north.north < -0.5);
  assert.ok(Math.abs(north.east) < 1e-6);
  const south = sunVector(-45, 12, 0);
  assert.ok(south.north > 0.5);
  assert.ok(Math.abs(south.east) < 1e-6);
});

test("equinox sunrise and sunset are due east and west", () => {
  const rise = sunVector(45, 6, 0);
  assert.ok(Math.abs(rise.elevation) < 1e-6);
  assert.ok(rise.east > 0.9);
  const set = sunVector(45, 18, 0);
  assert.ok(Math.abs(set.elevation) < 1e-6);
  assert.ok(set.east < -0.9);
});

test("daylight shines downward and casts; night uses a moon and no shadows", () => {
  const noon = lightLook(48, 12, 0);
  assert.ok(noon.y < -0.5);
  assert.ok(noon.shadows);
  assert.ok(noon.day > 0.9);
  assert.ok(noon.sun.b > 0.7);
  const night = lightLook(48, 0, 0);
  assert.equal(night.shadows, false);
  assert.ok(night.night > 0.9);
  assert.ok(night.y < -0.2);
  assert.ok(night.sun.intensity < noon.sun.intensity);
});

test("a low sun is warmer than noon", () => {
  const low = lightLook(51, 7.2, 12);
  const high = lightLook(51, 12, 12);
  assert.ok(low.warmth > high.warmth);
  assert.ok(low.sun.b < high.sun.b);
});

test("clock wraps and formats", () => {
  assert.equal(wrapHours(-1), 23);
  assert.equal(wrapHours(25.5), 1.5);
  assert.equal(formatClock(8.5), "08:30");
  assert.equal(formatClock(23.999), "23:59");
});
