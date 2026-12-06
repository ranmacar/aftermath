import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  TREE_GLASS_MARGIN,
  TREE_HATCH_R,
  TREE_LIMBS,
  TREE_MAX_ROOT_DROP,
  TREE_MAX_SAG,
  TREE_MIN_RISE_DEG,
  TREE_RADII,
  TREE_SHAFT_R,
  TREE_TIPS,
  TREE_TIP_INSET,
  buildTreeMembers,
  layoutTreeTips,
  nodeResultant,
  riseDeg,
  treeArrays,
  tubeArrays,
  type TreeTip,
} from "./atrium-tree.ts";

// Roof underside above the atrium floor: ~5.1 m over the axis, rising 35 degrees toward +Z.
const PITCH = 35;
const roofY = (z: number): number => 5.08 + z * Math.tan((PITCH * Math.PI) / 180);
const HEAD = 2.8;
const GLASS_R = 7.5;
const layout = () => layoutTreeTips(roofY, HEAD, PITCH, GLASS_R, TREE_SHAFT_R);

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

test("four limbs with two tips each, deterministically, and no trunk", () => {
  const a = layout();
  assert.deepEqual(a, layout());
  assert.equal(TREE_LIMBS, 4);
  assert.deepEqual([...TREE_TIPS], [2, 2, 2, 2]);
  assert.equal(a.roots.length, 4);
  assert.equal(a.forks.length, 4);
  assert.ok(a.tips.every((t) => t.length === 2));
  assert.equal(buildTreeMembers(a, PITCH).filter((m) => m.kind === "limb").length, 4);
});

test("each limb roots on the shaft rim at its own azimuth, mirrored about x = 0", () => {
  const { roots, forks, tips, limbBearings } = layout();
  assert.deepEqual(limbBearings, [45, 135, 225, 315]);
  roots.forEach((r, i) => {
    assert.ok(Math.abs(Math.hypot(r.x, r.z) - TREE_SHAFT_R) < 1e-9, `root ${i} on the rim`);
    assert.ok(r.y <= HEAD + 1e-9 && r.y >= HEAD - TREE_MAX_ROOT_DROP - 1e-9, `root ${i} on the head or wall`);
    const a = (limbBearings[i]! * Math.PI) / 180;
    assert.ok(Math.abs(r.x - Math.sin(a) * TREE_SHAFT_R) < 1e-9);
    assert.ok(Math.abs(r.z - Math.cos(a) * TREE_SHAFT_R) < 1e-9);
  });
  // Uphill roots (45/315) start lower on the wall; downhill roots stay at the head.
  assert.ok(roots[0]!.y < HEAD - 0.4 && roots[3]!.y === roots[0]!.y, "uphill roots drop");
  assert.ok(roots[1]!.y === HEAD && roots[2]!.y === HEAD, "downhill roots at the head");
  for (let i = 0; i < 4; i++) {
    assert.ok(near(roots[i]!, mirror(roots[3 - i]!)), `root ${i} mirrors root ${3 - i}`);
    assert.ok(near(forks[i]!, mirror(forks[3 - i]!)), `fork ${i} mirrors fork ${3 - i}`);
    for (let k = 0; k < 2; k++) {
      assert.ok(near(tips[i]![k]!, mirror(tips[3 - i]![1 - k]!)), `tip ${i}.${k} mirrors`);
    }
  }
});

test("funicular: every fork's incoming limb points along the sum of its twigs", () => {
  const { roots, forks, tips } = layout();
  forks.forEach((f, i) => {
    const limb = dirOf(roots[i]!, f);
    const r = nodeResultant(f, tips[i]!);
    assert.ok(angleBetween(limb, r) < 2, `limb ${i} node: ${angleBetween(limb, r).toFixed(2)} deg`);
  });
});

test("every member rises at least 15 degrees, none runs down to a tip", () => {
  const { roots, forks, tips } = layout();
  forks.forEach((f, i) => {
    assert.ok(riseDeg(roots[i]!, f) >= TREE_MIN_RISE_DEG, `limb ${i} rises`);
    for (const t of tips[i]!) assert.ok(riseDeg(f, t) >= TREE_MIN_RISE_DEG, `twig of limb ${i} rises`);
  });
  for (const m of buildTreeMembers(layout(), PITCH)) {
    for (let i = 1; i < m.pts.length; i++) {
      assert.ok(m.pts[i]![1] >= m.pts[i - 1]![1] - 1e-9, `${m.name} climbs at sample ${i}`);
    }
  }
});

test("da Vinci: parent cross-section area equals the sum of its children's", () => {
  const { tip, limb, limbBase } = TREE_RADII;
  assert.ok(Math.abs(limb ** 2 - 2 * tip ** 2) < 1e-12);
  assert.equal(tip, 0.09);
  assert.ok(Math.abs(limb - 0.13) < 0.005);
  assert.equal(limbBase, 0.18);
});

test("all tips sit on the roof underside, inside the glass ring with margin", () => {
  const { tips } = layout();
  for (const t of tips.flat()) {
    assert.ok(Math.abs(t.y - (roofY(t.z) + TREE_TIP_INSET)) < 1e-9, "tip on the roof plane");
    assert.ok(Math.hypot(t.x, t.z) <= GLASS_R - TREE_GLASS_MARGIN + 1e-9, "inside the glass");
  }
});

test("pitch makes uphill limbs long and steep, downhill limbs short and flat", () => {
  const { roots, forks, tips } = layout();
  const limbLen = (i: number) =>
    Math.hypot(forks[i]!.x - roots[i]!.x, forks[i]!.y - roots[i]!.y, forks[i]!.z - roots[i]!.z);
  const reach = (i: number) =>
    Math.max(...tips[i]!.map((t) => Math.hypot(t.x - roots[i]!.x, t.y - roots[i]!.y, t.z - roots[i]!.z)));
  // 0 and 3 are the uphill limbs (45 and 315 degrees), 1 and 2 the downhill ones.
  assert.ok(reach(0) > reach(1) + 1, "uphill canopy reaches farther");
  assert.ok(limbLen(0) > limbLen(1), "uphill limb is longer");
  assert.ok(riseDeg(roots[0]!, forks[0]!) > riseDeg(roots[1]!, forks[1]!) + 8, "uphill limb is steeper");
  assert.ok(Math.max(...tips.flat().map((t) => t.y)) - Math.min(...tips.flat().map((t) => t.y)) > 2);
});

test("members stay clear of the lift car path and the hatch", () => {
  const { roots } = layout();
  const members = buildTreeMembers(layout(), PITCH);
  for (const m of members) {
    m.pts.forEach((p, i) => {
      const pr = Math.hypot(p[0], p[2]);
      const solid = pr - m.r[i]!;
      assert.ok(solid > TREE_HATCH_R + 0.15, `${m.name}@${i} clear of the hatch (${solid.toFixed(3)})`);
      // Only the buried corbel foot may enter the shaft; everything else stays outside.
      if (pr < TREE_SHAFT_R - 0.01) {
        assert.equal(m.kind, "limb", `${m.name}@${i} entered the shaft`);
        const root = roots[Number(m.name.slice(-1))]!;
        const dist = Math.hypot(p[0] - root.x, p[1] - root.y, p[2] - root.z);
        assert.ok(dist < 0.35, `${m.name}@${i} is inside the shaft, ${dist.toFixed(3)} m from its root`);
      }
    });
  }
});

test("limbs are gentle arcs with a flared root, twigs arrive square to the roof", () => {
  const members = buildTreeMembers(layout(), PITCH);
  assert.equal(members.length, 4 + 8);
  const p = (PITCH * Math.PI) / 180;
  const normal = [0, Math.cos(p), -Math.sin(p)];
  for (const m of members) {
    if (m.kind === "limb") {
      assert.ok(m.sag <= TREE_MAX_SAG + 1e-9, `${m.name} sag ${m.sag}`);
      assert.ok(Math.abs(m.r[0]! - TREE_RADII.limbBase) < 0.02, `${m.name} root flares to ~0.18 (${m.r[0]})`);
      continue;
    }
    assert.ok(m.sag < 0.16, `${m.name} sag ${m.sag}`);
    const n = m.pts.length;
    const t = [0, 1, 2].map((a) => m.pts[n - 1]![a]! - m.pts[n - 2]![a]!);
    const l = Math.hypot(t[0]!, t[1]!, t[2]!);
    assert.ok(
      angleBetween(
        t.map((c) => c / l),
        normal,
      ) < 12,
      `${m.name} arrives within 12 deg of the roof normal (last sample)`,
    );
    assert.ok(m.r[n - 1]! > m.r[Math.floor(n / 2)]! * 1.2, `${m.name} flares into a pad`);
    assert.ok(m.elong[n - 1]! > 1.3 && m.elong[0] === 1, `${m.name} pad is an oval`);
  }
});

test("tube data is finite, indexed in range and has outward unit normals", () => {
  const a = treeArrays(layout(), PITCH);
  const nv = a.positions.length / 3;
  assert.ok(nv > 1000 && nv < 20000);
  assert.equal(a.normals.length, a.positions.length);
  assert.equal(a.uvs.length, nv * 2);
  assert.ok(a.positions.every(Number.isFinite) && a.normals.every(Number.isFinite));
  assert.ok(a.indices.every((i) => i >= 0 && i < nv));
  for (let i = 0; i < a.normals.length; i += 3) {
    assert.ok(Math.abs(Math.hypot(a.normals[i]!, a.normals[i + 1]!, a.normals[i + 2]!) - 1) < 1e-6);
  }
  const limb = tubeArrays(buildTreeMembers(layout(), PITCH)[0]!, PITCH);
  let agree = 0;
  let total = 0;
  for (let f = 0; f < limb.indices.length; f += 3) {
    const [ia, ib, ic] = [limb.indices[f]!, limb.indices[f + 1]!, limb.indices[f + 2]!];
    const P = (i: number) => [0, 1, 2].map((k) => limb.positions[i * 3 + k]!);
    const [pa, pb, pc] = [P(ia), P(ib), P(ic)];
    const u = [0, 1, 2].map((k) => pb[k]! - pa[k]!);
    const v = [0, 1, 2].map((k) => pc[k]! - pa[k]!);
    const gn = [-(u[1]! * v[2]! - u[2]! * v[1]!), -(u[2]! * v[0]! - u[0]! * v[2]!), -(u[0]! * v[1]! - u[1]! * v[0]!)];
    const vn = [0, 1, 2].map((k) => limb.normals[ia * 3 + k]!);
    if (Math.hypot(gn[0]!, gn[1]!, gn[2]!) < 1e-12) continue;
    total++;
    if (gn[0]! * vn[0]! + gn[1]! * vn[1]! + gn[2]! * vn[2]! > 0) agree++;
  }
  assert.ok(agree / total > 0.98, `${agree}/${total} faces face outward`);
});

test("addAtriumTree: one fresh merged mesh, no knot spheres, shared CAD geometry never edited", () => {
  const src = readFileSync(new URL("./stages.ts", import.meta.url), "utf8");
  const body = src.slice(src.indexOf("function addAtriumTree("), src.indexOf("/** Drop the CAD roof infill"));
  assert.ok(!/CreateSphere|CreateTube|MergeMeshes/.test(body), "built from our own vertex data");
  assert.ok(/new Mesh\("atrium-tree"/.test(body));
  assert.ok(!/doNotSyncBoundingInfo|freezeWorldMatrix/.test(body), "bounding box stays live");
  const trim = src.slice(src.indexOf("function trimColumnAbove("), src.indexOf("function addAtriumTree("));
  assert.ok(/ExtractFromMesh\(mesh, true, true\)/.test(trim), "copies shared kit geometry before editing");
  assert.ok(/mesh\.dispose\(false, false\)/.test(trim));
});
