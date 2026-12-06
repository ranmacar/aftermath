import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  TREE_CAPITAL_DEPTH,
  TREE_COLLAR_DEPTH,
  TREE_COLLAR_PROUD,
  TREE_DOWNHILL_ABOVE_FLOOR,
  TREE_GLASS_MARGIN,
  TREE_HATCH_R,
  TREE_HEAD_ABOVE_FLOOR,
  TREE_HUB_R,
  TREE_MAX_ROOT_DROP,
  TREE_MIN_RISE_DEG,
  TREE_PAD,
  TREE_RADII,
  TREE_RING_R,
  TREE_SHAFT_R,
  TREE_STRUT_HATCH_CLEAR_H,
  TREE_TIP_INSET,
  TREE_UPHILL_DROP,
  buildCollars,
  buildPads,
  buildTreeMembers,
  collarArrays,
  collarsArrays,
  hubArrays,
  layoutTreeTips,
  nodeResultant,
  padArrays,
  riseDeg,
  roofAxes,
  treeArrays,
  tubeArrays,
  type TreeLayout,
  type TreeTip,
  type TubeArrays,
} from "./atrium-tree.ts";

// Real tower geometry for a given storey count (same formulas as stages.ts).
const PITCH = 35;
const ANG = (PITCH * Math.PI) / 180;
function tower(floors: number) {
  const FH = 3.5;
  const columnTop = 2.4 + 1.2 + floors * FH;
  const floorTop = (floors - 1) * FH + 0.22 + Math.min(FH - 0.4, 3.1);
  const headY = floorTop + TREE_HEAD_ABOVE_FLOOR;
  const discC = columnTop + Math.sin(ANG) * (20 / 4) * 0.35 + 0.4;
  const roofY = (z: number): number => discC + z * Math.tan(ANG) - 0.06 / Math.cos(ANG);
  return { floorTop, headY, roofY };
}
const GLASS_R = 7.5;
const T7 = tower(7);
const layoutFor = (t = T7, floorY = t.floorTop): TreeLayout =>
  layoutTreeTips(t.roofY, t.headY, PITCH, GLASS_R, TREE_SHAFT_R, floorY);
const layout = (): TreeLayout => layoutFor();

const mirror = (t: TreeTip): TreeTip => ({ x: -t.x, y: t.y, z: t.z });
const near = (a: TreeTip, b: TreeTip, eps = 1e-9): boolean =>
  Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps && Math.abs(a.z - b.z) < eps;
const angleBetween = (a: number[], b: number[]): number => {
  const d = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
  return (Math.acos(Math.min(1, Math.max(-1, d))) * 180) / Math.PI;
};
const dirOf = (a: TreeTip, b: TreeTip): number[] => {
  const v = [b.x - a.x, b.y - a.y, b.z - a.z];
  const l = Math.hypot(v[0]!, v[1]!, v[2]!);
  return v.map((c) => c / l);
};
const dist3 = (a: TreeTip, b: TreeTip): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Fraction of triangles whose Babylon normal −(b−a)×(c−a) agrees with the vertex normal. */
function windingAgreement(a: TubeArrays): number {
  let agree = 0;
  let total = 0;
  for (let f = 0; f < a.indices.length; f += 3) {
    const [ia, ib, ic] = [a.indices[f]!, a.indices[f + 1]!, a.indices[f + 2]!];
    const P = (i: number) => [0, 1, 2].map((k) => a.positions[i * 3 + k]!);
    const [pa, pb, pc] = [P(ia), P(ib), P(ic)];
    const u = [0, 1, 2].map((k) => pb[k]! - pa[k]!);
    const v = [0, 1, 2].map((k) => pc[k]! - pa[k]!);
    const gn = [-(u[1]! * v[2]! - u[2]! * v[1]!), -(u[2]! * v[0]! - u[0]! * v[2]!), -(u[0]! * v[1]! - u[1]! * v[0]!)];
    const vn = [0, 1, 2].map((k) => a.normals[ia * 3 + k]!);
    if (Math.hypot(gn[0]!, gn[1]!, gn[2]!) < 1e-12) continue;
    total++;
    if (gn[0]! * vn[0]! + gn[1]! * vn[1]! + gn[2]! * vn[2]! > 0) agree++;
  }
  return agree / total;
}

test("four limbs with two twigs each, four crown struts, no trunk, deterministic", () => {
  const a = layout();
  assert.deepEqual(a, layout());
  assert.equal(a.roots.length, 4);
  assert.equal(a.forks.length, 4);
  assert.ok(a.tips.every((t) => t.length === 2));
  const kinds = buildTreeMembers(a, PITCH).map((m) => m.kind);
  assert.equal(kinds.filter((k) => k === "limb").length, 4);
  assert.equal(kinds.filter((k) => k === "twig").length, 8);
  assert.equal(kinds.filter((k) => k === "strut").length, 4);
  assert.equal(kinds.filter((k) => k === "hub").length, 1);
});

test("the tree is mirror-symmetric about the pitch plane (x = 0)", () => {
  const { roots, forks, tips, crown } = layout();
  for (let i = 0; i < 4; i++) {
    assert.ok(near(roots[i]!, mirror(roots[3 - i]!)), `root ${i} mirrors root ${3 - i}`);
    assert.ok(near(forks[i]!, mirror(forks[3 - i]!)), `fork ${i} mirrors fork ${3 - i}`);
    for (let k = 0; k < 2; k++) {
      assert.ok(near(tips[i]![k]!, mirror(tips[3 - i]![1 - k]!)), `tip ${i}.${k} mirrors`);
    }
  }
  // Crown feet at 0/90/180/270 deg: 0 and 180 sit on the plane, 90 and 270 mirror.
  assert.ok(Math.abs(crown.feet[0]!.x) < 1e-9 && Math.abs(crown.feet[2]!.x) < 1e-9);
  assert.ok(near(crown.feet[1]!, mirror(crown.feet[3]!), 1e-9));
  assert.equal(crown.capital.x, 0);
  // Bearing plates mirror too.
  const pads = buildPads(layout(), PITCH);
  for (const pad of pads) {
    const m = pads.find((q) => Math.abs(q.center[0] + pad.center[0]) < 1e-9 && Math.abs(q.center[2] - pad.center[2]) < 1e-9);
    assert.ok(m, "plate has a mirror partner");
  }
});

test("each limb roots on the shaft rim; uphill 0.8 m below the head, downhill 0.5 m above the floor", () => {
  const { roots } = layout();
  const bearings = [45, 135, 225, 315];
  roots.forEach((r, i) => {
    const a = (bearings[i]! * Math.PI) / 180;
    assert.ok(Math.abs(Math.hypot(r.x, r.z) - TREE_SHAFT_R) < 1e-9, `root ${i} on the rim`);
    assert.ok(Math.abs(r.x - Math.sin(a) * TREE_SHAFT_R) < 1e-9);
    assert.ok(Math.abs(r.z - Math.cos(a) * TREE_SHAFT_R) < 1e-9);
    assert.ok(T7.headY - r.y <= TREE_MAX_ROOT_DROP + 1e-9, "within the allowed drop");
  });
  assert.ok(Math.abs(T7.headY - roots[0]!.y - TREE_UPHILL_DROP) < 1e-9, "uphill drop 0.8");
  assert.ok(Math.abs(T7.headY - roots[3]!.y - TREE_UPHILL_DROP) < 1e-9);
  assert.ok(Math.abs(roots[1]!.y - (T7.floorTop + TREE_DOWNHILL_ABOVE_FLOOR)) < 1e-9, "downhill root 0.5 m above the floor");
  assert.ok(Math.abs(T7.headY - roots[1]!.y - 2.3) < 1e-9, "downhill drop 2.3");
  assert.equal(TREE_MAX_ROOT_DROP, 2.5);
  assert.equal(TREE_RING_R, 5.6);
});

test("roots never go below the floor, whatever the storey count or the lift", () => {
  for (const floors of [1, 3, 7]) {
    const t = tower(floors);
    const l = layoutFor(t);
    for (const r of l.roots) assert.ok(r.y >= t.floorTop + TREE_DOWNHILL_ABOVE_FLOOR - 1e-9, `${floors} floors`);
  }
  // No lift (cap mode): the floor is the head, all roots stay put.
  const t = tower(7);
  const cap = layoutFor(t, t.headY);
  for (const r of cap.roots) assert.equal(r.y, t.headY);
});

test("R4 target nodes at 7 floors, within 3 cm", () => {
  const { roots, forks, tips } = layout();
  const want = {
    roots: [[1.06, 26.32, 1.06], [1.06, 24.82, -1.06], [-1.06, 24.82, -1.06], [-1.06, 26.32, 1.06]],
    forks: [[2.32, 28.65, 1.87], [2.04, 25.97, -2.1], [-2.04, 25.97, -2.1], [-2.32, 28.65, 1.87]],
    tips: [
      [[2.14, 32.43, 4.24], [5.17, 30.69, 1.76]],
      [[5.17, 28.23, -1.76], [2.02, 26.67, -3.99]],
      [[-2.02, 26.67, -3.99], [-5.17, 28.23, -1.76]],
      [[-5.17, 30.69, 1.76], [-2.14, 32.43, 4.24]],
    ],
  };
  const close = (got: TreeTip, w: number[], label: string) => {
    assert.ok(
      Math.abs(got.x - w[0]!) < 0.03 && Math.abs(got.y - w[1]!) < 0.03 && Math.abs(got.z - w[2]!) < 0.03,
      `${label}: got (${got.x.toFixed(2)}, ${got.y.toFixed(2)}, ${got.z.toFixed(2)}) want (${w.join(", ")})`,
    );
  };
  for (let i = 0; i < 4; i++) {
    close(roots[i]!, want.roots[i]!, `root ${i}`);
    close(forks[i]!, want.forks[i]!, `fork ${i}`);
    close(tips[i]![0]!, want.tips[i]![0]!, `tip ${i}.0`);
    close(tips[i]![1]!, want.tips[i]![1]!, `tip ${i}.1`);
  }
  const cap = layout().crown.capital;
  close(cap, [0, 29.35, 0.1], "capital");
  assert.ok(Math.abs(cap.y - 29.35) < 0.05 && Math.abs(cap.z - 0.1) < 0.05);
});

test("funicular: every fork's incoming limb points along the sum of its twigs", () => {
  const { roots, forks, tips } = layout();
  forks.forEach((f, i) => {
    const limb = dirOf(roots[i]!, f);
    const r = nodeResultant(f, tips[i]!);
    assert.ok(angleBetween(limb, r) < 2, `limb ${i} node: ${angleBetween(limb, r).toFixed(2)} deg`);
  });
});

test("every member is straight: no bowing, no arrival curve", () => {
  for (const m of buildTreeMembers(layout(), PITCH)) {
    assert.ok(m.sag < 1e-9, `${m.name} sag ${m.sag}`);
    const a = m.pts[0]!;
    const b = m.pts[m.pts.length - 1]!;
    const c = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const L = Math.hypot(c[0]!, c[1]!, c[2]!);
    for (const p of m.pts) {
      const v = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
      const t = (v[0]! * c[0]! + v[1]! * c[1]! + v[2]! * c[2]!) / (L * L);
      const off = Math.hypot(v[0]! - c[0]! * t, v[1]! - c[1]! * t, v[2]! - c[2]! * t);
      assert.ok(off < 1e-9, `${m.name} stays on its chord`);
    }
  }
});

test("every member rises at least 15 degrees, none runs down", () => {
  const { roots, forks, tips, crown } = layout();
  forks.forEach((f, i) => {
    assert.ok(riseDeg(roots[i]!, f) >= TREE_MIN_RISE_DEG, `limb ${i} rises`);
    for (const t of tips[i]!) assert.ok(riseDeg(f, t) >= TREE_MIN_RISE_DEG, `twig of limb ${i} rises`);
  });
  crown.feet.forEach((f, i) => assert.ok(riseDeg(f, crown.capital) >= TREE_MIN_RISE_DEG, `strut ${i} rises`));
  for (const m of buildTreeMembers(layout(), PITCH)) {
    if (m.kind === "hub") continue;
    for (let i = 1; i < m.pts.length; i++) {
      assert.ok(m.pts[i]![1] >= m.pts[i - 1]![1] - 1e-9, `${m.name} climbs at sample ${i}`);
    }
  }
});

test("radii: limbs 0.18 flaring to 0.24 at the root, twigs 0.125, struts 0.11, swell and collar about 10 %", () => {
  assert.equal(TREE_RADII.limb, 0.18);
  assert.equal(TREE_RADII.limbBase, 0.24);
  assert.equal(TREE_RADII.twig, 0.125);
  assert.equal(TREE_RADII.strut, 0.11);
  // Da Vinci, within 4 %: two twigs carry one limb.
  assert.ok(Math.abs(2 * TREE_RADII.twig ** 2 - TREE_RADII.limb ** 2) / TREE_RADII.limb ** 2 < 0.04);
  for (const m of buildTreeMembers(layout(), PITCH)) {
    const min = Math.min(...m.r);
    const max = Math.max(...m.r);
    if (m.kind === "limb") {
      assert.ok(Math.abs(m.r[0]! - 0.24) < 0.01, `${m.name} root ${m.r[0]}`);
      assert.ok(min >= 0.18 - 1e-9, `${m.name} never thinner than 0.18`);
      assert.ok(m.r[m.r.length - 1]! <= 0.18 * 1.1 + 1e-9 && m.r[m.r.length - 1]! >= 0.18 * 1.09, "10 % swell at the fork");
    } else if (m.kind === "twig") {
      assert.ok(min >= 0.125 - 1e-9 && max <= 0.125 * 1.1 + 1e-9, `${m.name} 0.125 with a 10 % collar`);
      assert.ok(m.r[m.r.length - 1] === 0.125, "plain at the plate");
    } else if (m.kind === "strut") {
      assert.ok(min >= 0.11 - 1e-9, `${m.name} never thinner than 0.11`);
    }
  }
});

test("all tips sit on the roof underside, inside the glass ring with margin", () => {
  for (const floors of [1, 3, 7]) {
    const t = tower(floors);
    for (const tip of layoutFor(t).tips.flat()) {
      assert.ok(Math.abs(tip.y - (t.roofY(tip.z) + TREE_TIP_INSET)) < 1e-9, "tip on the roof plane");
      assert.ok(Math.hypot(tip.x, tip.z) <= GLASS_R - TREE_GLASS_MARGIN + 1e-9, "inside the glass");
    }
  }
});

test("bearing plates lie in the roof plane and are at least 400 mm square", () => {
  const { normal, slope, across } = roofAxes(PITCH);
  const l = layout();
  const pads = buildPads(l, PITCH);
  assert.equal(pads.length, 8);
  assert.ok(TREE_PAD >= 0.4);
  pads.forEach((pad, i) => {
    const tip = l.tips.flat()[i]!;
    assert.ok(pad.w >= 0.4 && pad.d >= 0.4, "400 x 400 mm or more");
    assert.deepEqual(pad.normal, normal);
    assert.deepEqual(pad.slope, slope);
    assert.deepEqual(pad.across, across);
    // The top face is on the underside plane: top-centre height matches roofY at its z.
    const top = [0, 1, 2].map((k) => pad.center[k]! + normal[k]! * (pad.t / 2));
    assert.ok(Math.abs(top[0]! - tip.x) < 1e-9);
    assert.ok(Math.abs(top[1]! - (T7.roofY(top[2]!) )) < 1e-6, "top face on the roof underside");
    // The twig ends inside the plate footprint.
    const end = [tip.x - pad.center[0], tip.y - pad.center[1], tip.z - pad.center[2]];
    assert.ok(Math.abs(end[0]! * across[0]! + end[1]! * across[1]! + end[2]! * across[2]!) < pad.w / 2);
    assert.ok(Math.abs(end[0]! * slope[0]! + end[1]! * slope[1]! + end[2]! * slope[2]!) < pad.d / 2);
  });
  // Plate vertices never cross the underside plane upward.
  for (const pad of pads) {
    const a = padArrays(pad);
    for (let i = 0; i < a.positions.length; i += 3) {
      const y = a.positions[i + 1]!;
      const z = a.positions[i + 2]!;
      const d = (y - T7.roofY(z)) * Math.cos(ANG);
      assert.ok(d <= 1e-6, "plate stays under the roof");
    }
  }
});

test("crown: four struts from the rim to a steel hub under the roof centre, clear of the hatch", () => {
  const l = layout();
  const members = buildTreeMembers(l, PITCH);
  const struts = members.filter((m) => m.kind === "strut");
  assert.equal(struts.length, 4);
  l.crown.feet.forEach((f, i) => {
    assert.ok(Math.abs(Math.hypot(f.x, f.z) - TREE_SHAFT_R) < 1e-9, `foot ${i} on the rim`);
    assert.equal(f.y, T7.headY);
  });
  assert.deepEqual(
    l.crown.feet.map((f) => [Math.round(f.x * 1000) / 1000 + 0, Math.round(f.z * 1000) / 1000 + 0]),
    [[0, 1.5], [1.5, 0], [0, -1.5], [-1.5, 0]],
  );
  for (const s of struts) {
    const last = s.pts[s.pts.length - 1]!;
    assert.ok(Math.abs(last[1] - l.crown.capital.y) < 1e-9 && Math.abs(last[2] - l.crown.capital.z) < 1e-9);
    // Foot sunk less than 0.12 m behind the rim point.
    const first = s.pts[0]!;
    assert.ok(Math.hypot(first[0], first[2]) < TREE_SHAFT_R + 0.12 && T7.headY - first[1] < 0.12);
    s.pts.forEach((p, i) => {
      if (p[1] - T7.headY > TREE_STRUT_HATCH_CLEAR_H) return;
      const solid = Math.hypot(p[0], p[2]) - s.r[i]!;
      assert.ok(solid >= TREE_HATCH_R - 0.02, `${s.name}@${i} clear of the hatch (${solid.toFixed(3)})`);
    });
    assert.ok(Math.min(...s.r) >= 0.11 - 1e-9);
  }
  // Hub: a steel drum of about 0.5 m, flat against the underside, below it.
  const hub = hubArrays(l, PITCH);
  const { normal } = roofAxes(PITCH);
  let rMax = 0;
  const cx = l.crown.capital.x;
  for (let i = 0; i < hub.positions.length; i += 3) {
    const p = [hub.positions[i]! - cx, hub.positions[i + 1]! - l.crown.capital.y, hub.positions[i + 2]! - l.crown.capital.z];
    const along = p[0]! * normal[0]! + p[1]! * normal[1]! + p[2]! * normal[2]!;
    assert.ok(along <= TREE_CAPITAL_DEPTH + 1e-6, "hub does not poke into the roof");
    rMax = Math.max(rMax, Math.hypot(p[0]! - along * normal[0]!, p[1]! - along * normal[1]!, p[2]! - along * normal[2]!));
  }
  assert.ok(Math.abs(rMax * 2 - 0.5) < 0.02 && TREE_HUB_R * 2 === 0.5, `hub is about 0.5 m wide (${rMax * 2})`);
});

test("limbs stay clear of the hatch, the lift and the floor", () => {
  const l = layout();
  for (const m of buildTreeMembers(l, PITCH)) {
    if (m.kind === "hub") continue;
    m.pts.forEach((p, i) => {
      const pr = Math.hypot(p[0], p[2]);
      // The hatch is trimmed at the lift head, so only the crown struts could meet it, and they are checked above.
      if (m.kind !== "strut") {
        assert.ok(pr - m.r[i]! > TREE_HATCH_R + 0.15, `${m.name}@${i} clear of the hatch`);
        assert.ok(p[1] - m.r[i]! > T7.floorTop + 0.2, `${m.name}@${i} above the floor`);
      }
      // Limb feet sit in the collar; nothing else enters the shaft.
      if (m.kind === "limb" && i === 0) {
        const root = l.roots[Number(m.name.slice(-1))]!;
        assert.ok(pr > TREE_SHAFT_R && pr < TREE_SHAFT_R + TREE_COLLAR_PROUD, `${m.name} foot inside the ring`);
        assert.ok(Math.abs(p[1] - root.y) <= TREE_COLLAR_DEPTH / 2, `${m.name} foot in the collar band`);
      } else if (m.kind !== "strut" && pr < TREE_SHAFT_R - 0.01) {
        assert.fail(`${m.name}@${i} enters the shaft`);
      }
    });
  }
  // Whole timber mesh stays above the atrium floor; feet are seated in the collar.
  const a = treeArrays(l, PITCH);
  let lowest = Infinity;
  for (let i = 1; i < a.positions.length; i += 3) lowest = Math.min(lowest, a.positions[i]!);
  assert.ok(lowest > T7.floorTop + 0.2, `lowest timber vertex ${lowest.toFixed(2)} above the floor`);
  // The downhill forks clear a walking head: fork underside over 1.4 m above the floor.
  for (const i of [1, 2]) {
    const f = l.forks[i]!;
    assert.ok(f.y - 0.2 - T7.floorTop > 1.4, `downhill fork underside ${(f.y - 0.2 - T7.floorTop).toFixed(2)} m above the floor`);
  }
});

test("uphill limbs are longer and steeper, downhill limbs shorter and flatter", () => {
  const { roots, forks, tips } = layout();
  const limbLen = (i: number) => dist3(roots[i]!, forks[i]!);
  const reach = (i: number) => Math.max(...tips[i]!.map((t) => dist3(roots[i]!, t)));
  assert.ok(reach(0) > reach(1) + 1, "uphill canopy reaches farther");
  assert.ok(limbLen(0) > limbLen(1), "uphill limb is longer");
  assert.ok(riseDeg(roots[0]!, forks[0]!) > riseDeg(roots[1]!, forks[1]!) + 10, "uphill limb is steeper");
});

test("tube, plate and hub data are finite, indexed in range, with outward unit normals", () => {
  const l = layout();
  for (const a of [treeArrays(l, PITCH), hubArrays(l, PITCH)]) {
    const nv = a.positions.length / 3;
    assert.ok(nv > 100 && nv < 30000);
    assert.equal(a.normals.length, a.positions.length);
    assert.equal(a.uvs.length, nv * 2);
    assert.ok(a.positions.every(Number.isFinite) && a.normals.every(Number.isFinite));
    assert.ok(a.indices.every((i) => i >= 0 && i < nv));
    for (let i = 0; i < a.normals.length; i += 3) {
      assert.ok(Math.abs(Math.hypot(a.normals[i]!, a.normals[i + 1]!, a.normals[i + 2]!) - 1) < 1e-6);
    }
  }
  for (const m of buildTreeMembers(l, PITCH)) {
    assert.ok(windingAgreement(tubeArrays(m, PITCH)) > 0.98, `${m.name} faces outward`);
  }
  for (const pad of buildPads(l, PITCH)) assert.ok(windingAgreement(padArrays(pad)) > 0.999, "plate faces outward");
});

test("concrete collar rings sit at the root heights and scale with the storey count", () => {
  assert.equal(TREE_COLLAR_DEPTH, 0.5);
  assert.ok(Math.abs(TREE_COLLAR_PROUD - 0.3) < 1e-9);
  for (const floors of [1, 3, 7]) {
    const t = tower(floors);
    const l = layoutFor(t);
    const collars = buildCollars(l);
    const rootYs = [...new Set(l.roots.map((r) => r.y))].sort((a, b) => b - a);
    assert.equal(collars.length, rootYs.length);
    collars.forEach((c, i) => {
      assert.ok(Math.abs(c.y - rootYs[i]!) < 1e-9, `${floors}F ring ${i} at a root height`);
      assert.equal(c.rInner, TREE_SHAFT_R);
      assert.ok(Math.abs(c.rOuter - (TREE_SHAFT_R + TREE_COLLAR_PROUD)) < 1e-9);
      assert.equal(c.depth, TREE_COLLAR_DEPTH);
    });
  }
  const at7 = buildCollars(layout());
  assert.equal(at7.length, 2);
  assert.ok(Math.abs(at7[0]!.y - 26.32) < 0.03, `uphill ring ${at7[0]!.y}`);
  assert.ok(Math.abs(at7[1]!.y - 24.82) < 0.03, `downhill ring ${at7[1]!.y}`);
  // Cap mode: both roots share one height, so there is a single ring.
  const cap = buildCollars(layoutFor(T7, T7.headY));
  assert.equal(cap.length, 1);
  assert.equal(cap[0]!.y, T7.headY);
});

test("each limb root is seated in its collar band", () => {
  for (const floors of [1, 3, 7]) {
    const t = tower(floors);
    const l = layoutFor(t);
    const collars = buildCollars(l);
    for (const r of l.roots) {
      const c = collars.find((q) => Math.abs(q.y - r.y) < 1e-6);
      assert.ok(c, `${floors}F root at y=${r.y} has a ring`);
      assert.ok(Math.abs(r.y - c!.y) <= c!.depth / 2, "root mid-height is in the band");
      const pr = Math.hypot(r.x, r.z);
      assert.ok(pr >= c!.rInner - 1e-9 && pr <= c!.rOuter + 1e-9, "root sits in the ring radially");
    }
    for (const m of buildTreeMembers(l, PITCH).filter((q) => q.kind === "limb")) {
      const foot = m.pts[0]!;
      const pr = Math.hypot(foot[0], foot[2]);
      const c = collars.find((q) => Math.abs(q.y - foot[1]) <= q.depth / 2 + 0.02);
      assert.ok(c, `${m.name} foot is in a collar band`);
      assert.ok(pr > c!.rInner && pr < c!.rOuter, `${m.name} foot is inside the ring, not on the bare wall`);
    }
  }
});

test("collar mesh data are finite, indexed in range, with outward unit normals", () => {
  const a = collarsArrays(layout());
  const nv = a.positions.length / 3;
  assert.ok(nv > 100 && nv < 20000);
  assert.equal(a.normals.length, a.positions.length);
  assert.equal(a.uvs.length, nv * 2);
  assert.ok(a.positions.every(Number.isFinite) && a.normals.every(Number.isFinite));
  assert.ok(a.indices.every((i) => i >= 0 && i < nv));
  for (let i = 0; i < a.normals.length; i += 3) {
    assert.ok(Math.abs(Math.hypot(a.normals[i]!, a.normals[i + 1]!, a.normals[i + 2]!) - 1) < 1e-6);
  }
  for (const c of buildCollars(layout())) {
    assert.ok(windingAgreement(collarArrays(c)) > 0.999, "collar faces outward");
    const mesh = collarArrays(c);
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const y = mesh.positions[i + 1]!;
      const pr = Math.hypot(mesh.positions[i]!, mesh.positions[i + 2]!);
      assert.ok(y >= c.y - c.depth / 2 - 1e-9 && y <= c.y + c.depth / 2 + 1e-9);
      assert.ok(pr <= c.rOuter + 1e-9 && pr >= c.rInner - 0.03);
    }
  }
});

test("addAtriumTree: one merged timber mesh plus one steel hub, no spheres, shared CAD geometry never edited", () => {
  const src = readFileSync(new URL("./stages.ts", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("function addAtriumTree("), src.indexOf("/** Drop the CAD roof infill"));
  assert.ok(!/CreateSphere|CreateTube|MergeMeshes/.test(body), "built from our own vertex data");
  assert.ok(/build\("atrium-tree",.*m\.wood\)/.test(body));
  assert.ok(/build\("atrium-hub",.*m\.steel\)/.test(body));
  assert.ok(/build\("atrium-collar",.*m\.column\)/.test(body));
  assert.ok(/steel: mk\("st-steel"/.test(src), "darker metal material exists");
  assert.ok(!/doNotSyncBoundingInfo|freezeWorldMatrix/.test(body), "bounding box stays live");
  const trim = src.slice(src.indexOf("function trimColumnAbove("), src.indexOf("function addAtriumTree("));
  assert.ok(/ExtractFromMesh\(mesh, true, true\)/.test(trim), "copies shared kit geometry before editing");
  assert.ok(/mesh\.dispose\(false, false\)/.test(trim));
});
