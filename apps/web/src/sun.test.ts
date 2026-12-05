import assert from "node:assert/strict";
import test from "node:test";
import {
  CLOUD_PUFFS,
  cloudCover,
  cloudLight,
  cloudTint,
  formatClock,
  lightLook,
  puffCentre,
  puffFlatten,
  sunGlow,
  sunVector,
  wrapHours,
} from "./sun.ts";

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

test("cloud cover is 0 in a clear sky, 1 straight through a puff, and smooth between", () => {
  const puff = { angle: 0, radius: 60, height: 80, size: 20, aspect: 1.5, density: 1, seed: 1 };
  const eye = { x: 0, y: 1.6, z: 0 };
  const c = puffCentre(puff, 0);
  // Aim the sun ray at the puff centre.
  const dx = c.x - eye.x;
  const dy = c.y - eye.y;
  const dz = c.z - eye.z;
  const len = Math.hypot(dx, dy, dz);
  const through = { east: dx / len, north: dz / len, up: dy / len };
  assert.ok(cloudCover(eye, through, 0, [puff]) > 0.99);
  // Same sun, no clouds.
  assert.equal(cloudCover(eye, through, 0, []), 0);
  // Turn the deck so the puff leaves the ray: clear again.
  assert.ok(cloudCover(eye, through, Math.PI, [puff]) < 0.01);
  // Sweeping the deck never jumps: small turn, small change.
  let prev = cloudCover(eye, through, -0.6, [puff]);
  for (let yaw = -0.59; yaw <= 0.6; yaw += 0.01) {
    const now = cloudCover(eye, through, yaw, [puff]);
    assert.ok(Math.abs(now - prev) < 0.15, `jump at ${yaw}`);
    prev = now;
  }
  // Night: nothing to dim.
  assert.equal(cloudCover(eye, { east: 0, north: 1, up: -0.5 }, 0, [puff]), 0);
});

test("the shipped cloud layout covers the sun at some deck turn and not at others", () => {
  const eye = { x: 0, y: 1.6, z: 0 };
  const noon = sunVector(52, 10, 12);
  let max = 0;
  let min = 1;
  for (let yaw = 0; yaw < Math.PI * 2; yaw += 0.02) {
    const c = cloudCover(eye, noon, yaw, CLOUD_PUFFS);
    max = Math.max(max, c);
    min = Math.min(min, c);
  }
  assert.ok(max > 0.8, `never covered (max ${max})`);
  assert.ok(min < 0.05, `never clear (min ${min})`);
});

test("cloud light dims the sun, washes shadows out and dips the fill, all smoothly", () => {
  const clear = cloudLight(0);
  assert.equal(clear.sun, 1);
  assert.equal(clear.hemi, 1);
  assert.equal(clear.shadowDarkness, 0.5);
  const over = cloudLight(1);
  assert.ok(over.sun < 0.35);
  assert.ok(over.shadowDarkness > 0.85 && over.shadowDarkness <= 1);
  assert.ok(over.hemi < 1 && over.hemi > 0.8);
  let prev = cloudLight(0);
  for (let c = 0.05; c <= 1.0001; c += 0.05) {
    const now = cloudLight(c);
    assert.ok(now.sun <= prev.sun && now.hemi <= prev.hemi && now.shadowDarkness >= prev.shadowDarkness);
    prev = now;
  }
  // Out-of-range cover is clamped.
  assert.equal(cloudLight(7).sun, cloudLight(1).sun);
  assert.equal(cloudLight(-3).sun, 1);
});

test("a wide puff covers the sun more sideways than up, and thin puffs dim less", () => {
  const puff = { angle: Math.PI / 2, radius: 100, height: 40, size: 20, aspect: 2, density: 1, seed: 1 };
  const eye = { x: 0, y: 1.6, z: 0 };
  const c = puffCentre(puff, 0);
  const dx = c.x - eye.x;
  const dy = c.y - eye.y;
  const dz = c.z - eye.z;
  const dist = Math.hypot(dx, dy, dz);
  // Rotate the aim by the same angle sideways and upward: a displacement of 0.8 sizes.
  const turn = (puff.size * 0.8) / dist;
  const aim = (azim: number, elev: number) => {
    const baseAz = Math.atan2(dx, dz);
    const baseEl = Math.asin(dy / dist);
    const az = baseAz + azim;
    const el = baseEl + elev;
    return { east: Math.sin(az) * Math.cos(el), north: Math.cos(az) * Math.cos(el), up: Math.sin(el) };
  };
  const side = cloudCover(eye, aim(turn, 0), 0, [puff]);
  const up = cloudCover(eye, aim(0, turn), 0, [puff]);
  assert.ok(side > up + 0.2, `side ${side} up ${up}`);
  const thin = cloudCover(eye, aim(0, 0), 0, [{ ...puff, density: 0.4 }]);
  assert.ok(thin > 0.39 && thin < 0.41);
});

test("clouds flatten toward the horizon", () => {
  assert.ok(puffFlatten(0) < puffFlatten(0.3) && puffFlatten(0.3) < puffFlatten(0.9));
  assert.ok(puffFlatten(0) > 0.3 && puffFlatten(1) <= 1);
});

test("the cloud layout is fixed, inside the sky dome, and varied", () => {
  assert.ok(CLOUD_PUFFS.length >= 20);
  for (const puff of CLOUD_PUFFS) {
    const c = puffCentre(puff, 0);
    assert.ok(Math.hypot(c.x, c.y, c.z) < 400, "inside the sun disc distance");
    assert.ok(puff.density > 0 && puff.density <= 1 && puff.aspect >= 1);
  }
  const heights = new Set(CLOUD_PUFFS.map((p) => Math.round(p.height)));
  const sizes = new Set(CLOUD_PUFFS.map((p) => Math.round(p.size)));
  assert.ok(heights.size > 10 && sizes.size > 10);
});

test("cloud colours: white-ish lit tops by day, warm low sun, dark and cool at night", () => {
  const noon = cloudTint(lightLook(52, 13));
  const dusk = cloudTint(lightLook(52, 18.5));
  const night = cloudTint(lightLook(52, 1));
  const lum = (c: { r: number; g: number; b: number }) => c.r + c.g + c.b;
  assert.ok(lum(noon.lit) > 2.5);
  assert.ok(noon.shade.b > noon.shade.r, "grey-blue underside by day");
  assert.ok(dusk.lit.r > dusk.lit.b + 0.2, "gold or pink sunlit side at dusk");
  assert.ok(lum(night.lit) < 1.4 && lum(night.shade) < 0.4);
  assert.ok(night.lit.b > night.lit.r, "faint moonlit tint");
  assert.ok(night.opacity < noon.opacity);
});

test("sun glow is bigger and warmer near the horizon, and clouds dim and blur the core", () => {
  const noonLook = lightLook(52, 13);
  const duskLook = lightLook(52, 18.6);
  const noon = sunGlow(noonLook, sunVector(52, 13, 12).elevation, 0);
  const low = sunGlow(duskLook, 0.08, 0);
  assert.ok(low.glowR > noon.glowR * 1.3, "larger glow near the horizon");
  assert.ok(low.glow.r - low.glow.b > noon.glow.r - noon.glow.b, "warmer glow near the horizon");
  const veiled = sunGlow(noonLook, sunVector(52, 13, 12).elevation, 1);
  assert.ok(veiled.coreI < noon.coreI * 0.2, "core dims under cloud");
  assert.ok(veiled.soft > noon.soft, "limb blurs under cloud");
  assert.ok(veiled.glowR > noon.glowR && veiled.glowI < noon.glowI, "glow spreads and thins");
  // Nothing pops in when the sun clears the horizon.
  const rim = sunGlow(duskLook, 0.008, 0);
  assert.equal(rim.coreI, 0);
  assert.equal(rim.glowI, 0);
  for (const g of [noon, low, veiled]) {
    assert.ok(g.coreFrac > 0 && g.coreFrac < 0.4);
  }
});
