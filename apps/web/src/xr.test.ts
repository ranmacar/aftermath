import assert from "node:assert/strict";
import test from "node:test";
import {
  LOCOMOTION_KEY,
  SNAP_ANGLE,
  XR_PERF,
  frameBudgetMs,
  immersiveVrSupported,
  isTeleportBlockerName,
  isTeleportFloorName,
  newPerfWatch,
  otherLocomotion,
  parseLocomotion,
  perfWatchStep,
  pickFrameRate,
  readLocomotion,
  showVrButton,
  smoothMoveDelta,
  snapTurnStep,
  vrParam,
  writeLocomotion,
} from "./xr.ts";

test("vrParam reads ?vr=", () => {
  assert.equal(vrParam(""), "auto");
  assert.equal(vrParam("?mode=walk"), "auto");
  assert.equal(vrParam("?vr=1"), "force");
  assert.equal(vrParam("?mode=habitat&vr=true"), "force");
  assert.equal(vrParam("?vr"), "force");
  assert.equal(vrParam("?vr=ON"), "force");
  assert.equal(vrParam("?vr=0"), "off");
  assert.equal(vrParam("?vr=no"), "off");
  assert.equal(vrParam("?vr=maybe"), "auto");
});

test("showVrButton: auto follows support, force always, off never", () => {
  assert.equal(showVrButton("auto", true), true);
  assert.equal(showVrButton("auto", false), false);
  assert.equal(showVrButton("force", false), true);
  assert.equal(showVrButton("off", true), false);
});

test("immersiveVrSupported never throws and only says yes for immersive-vr", async () => {
  assert.equal(await immersiveVrSupported(undefined), false);
  assert.equal(await immersiveVrSupported(null), false);
  assert.equal(await immersiveVrSupported({}), false);
  const asked: string[] = [];
  const yes = { isSessionSupported: async (m: string) => (asked.push(m), true) };
  assert.equal(await immersiveVrSupported(yes), true);
  assert.deepEqual(asked, ["immersive-vr"]);
  assert.equal(await immersiveVrSupported({ isSessionSupported: async () => false }), false);
  assert.equal(await immersiveVrSupported({ isSessionSupported: () => Promise.reject(new Error("policy")) }), false);
  assert.equal(
    await immersiveVrSupported({
      isSessionSupported: () => {
        throw new Error("sync");
      },
    }),
    false,
  );
  const never = { isSessionSupported: () => new Promise<boolean>(() => {}) };
  assert.equal(await immersiveVrSupported(never, 20), false);
});

test("locomotion defaults to teleport and survives storage errors", () => {
  assert.equal(parseLocomotion(null), "teleport");
  assert.equal(parseLocomotion("smooth"), "smooth");
  assert.equal(parseLocomotion("SMOOTH "), "smooth");
  assert.equal(parseLocomotion("fly"), "teleport");
  assert.equal(otherLocomotion("teleport"), "smooth");
  assert.equal(otherLocomotion("smooth"), "teleport");
  const mem = new Map<string, string>();
  const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
  assert.equal(readLocomotion(store), "teleport");
  writeLocomotion(store, "smooth");
  assert.equal(mem.get(LOCOMOTION_KEY), "smooth");
  assert.equal(readLocomotion(store), "smooth");
  const broken = {
    getItem: () => {
      throw new Error("denied");
    },
    setItem: () => {
      throw new Error("denied");
    },
  };
  assert.equal(readLocomotion(broken), "teleport");
  assert.doesNotThrow(() => writeLocomotion(broken, "smooth"));
  assert.equal(readLocomotion(null), "teleport");
});

test("snap turn fires once per flick", () => {
  const s = { armed: true };
  assert.equal(snapTurnStep(s, 0.5), 0);
  assert.equal(snapTurnStep(s, 0.9), SNAP_ANGLE);
  assert.equal(snapTurnStep(s, 1), 0);
  assert.equal(snapTurnStep(s, 0.5), 0); // still deflected: no re-arm yet
  assert.equal(snapTurnStep(s, 0.8), 0);
  assert.equal(snapTurnStep(s, 0.1), 0); // back to centre
  assert.equal(snapTurnStep(s, -0.95), -SNAP_ANGLE);
  assert.ok(Math.abs(SNAP_ANGLE - Math.PI / 6) < 1e-12);
});

test("smooth move is head-relative on the ground plane", () => {
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≉ ${b}`);
  // Facing +Z, stick fully forward (y = -1): 2 m/s for 0.5 s → 1 m along +Z.
  let d = smoothMoveDelta(0, 0, -1, 2, 0.5);
  close(d.dx, 0);
  close(d.dz, 1);
  // Facing +X (yaw 90°): forward is +X, right is -Z.
  d = smoothMoveDelta(Math.PI / 2, 0, -1, 1, 1);
  close(d.dx, 1);
  close(d.dz, 0);
  d = smoothMoveDelta(Math.PI / 2, 1, 0, 1, 1);
  close(d.dx, 0);
  close(d.dz, -1);
  // Dead zone and no time: no movement.
  assert.deepEqual(smoothMoveDelta(0, 0.05, -0.1, 2, 0.1), { dx: 0, dz: 0 });
  assert.deepEqual(smoothMoveDelta(0, 0, -1, 2, 0), { dx: 0, dz: 0 });
  // Diagonal never exceeds the walk speed.
  d = smoothMoveDelta(0.3, 1, -1, 2, 1);
  assert.ok(Math.hypot(d.dx, d.dz) <= 2 + 1e-9);
});

test("frame rate: 72 Hz when offered, else the closest lower one", () => {
  assert.equal(pickFrameRate([72, 80, 90, 120]), 72);
  assert.equal(pickFrameRate(new Float32Array([60, 90])), 60);
  assert.equal(pickFrameRate([90, 120]), 90);
  assert.equal(pickFrameRate([]), null);
  assert.equal(pickFrameRate(undefined), null);
  assert.equal(pickFrameRate([90], 90), 90);
  assert.ok(Math.abs(frameBudgetMs(72) - 13.888) < 0.01);
  assert.ok(Math.abs(frameBudgetMs(90) - 11.111) < 0.01);
  assert.equal(frameBudgetMs(0), Infinity);
  assert.equal(XR_PERF.targetFrameRate, 72);
});

test("perf watch degrades one step after sustained overrun and never undoes it", () => {
  const w = newPerfWatch();
  const budget = frameBudgetMs(72);
  for (let i = 0; i < 400; i += 1) assert.equal(perfWatchStep(w, 12, budget), false);
  assert.equal(w.step, 0);
  let fired = 0;
  for (let i = 0; i < 400; i += 1) if (perfWatchStep(w, 25, budget)) fired += 1;
  assert.equal(w.step, 2);
  assert.equal(fired, 2);
  for (let i = 0; i < 400; i += 1) perfWatchStep(w, 8, budget);
  assert.equal(w.step, 2);
  assert.equal(perfWatchStep(w, Number.NaN, budget), false);
});

test("teleport targets: floors and ground yes, templates, LODs and walls no", () => {
  for (const n of ["ground", "walk-ground", "floor-3", "pod-slab", "deck-ring", "ramp-a", "dig-beam", "berm-n", "backfill", "roofInfill"]) {
    assert.ok(isTeleportFloorName(n), n);
  }
  for (const n of ["cad-tpl-floor", "tower-lod-floor", "lbl-2 · Rise 3 floors", "wall-n", "glass", "tree"]) {
    assert.ok(!isTeleportFloorName(n), n);
  }
  assert.ok(isTeleportBlockerName("pod-wall-3"));
  assert.ok(isTeleportBlockerName("atrium-glass"));
  assert.ok(!isTeleportBlockerName("cad-tpl-wall"));
  assert.ok(!isTeleportBlockerName("floor-2"));
});
