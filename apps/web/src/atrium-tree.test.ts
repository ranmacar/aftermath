import assert from "node:assert/strict";
import test from "node:test";
import { TREE_TIPS, TREE_TIP_INSET, layoutTreeTips } from "./atrium-tree.ts";

// Roof underside above the atrium floor: ~5.1 m over the axis, rising 35 degrees toward +Z.
const roofY = (z: number): number => 5.08 + z * Math.tan((35 * Math.PI) / 180);
const HEAD = 2.8;

test("the support tree has five limbs and 12-16 tips, deterministically", () => {
  const a = layoutTreeTips(roofY, HEAD, 35);
  const b = layoutTreeTips(roofY, HEAD, 35);
  assert.deepEqual(a, b);
  assert.equal(a.forks.length, 5);
  const tips = a.tips.flat();
  assert.equal(tips.length, TREE_TIPS.reduce((s, n) => s + n, 0));
  assert.ok(tips.length >= 12 && tips.length <= 16);
});

test("every tip meets the roof underside and every limb climbs", () => {
  const { fork, forks, tips } = layoutTreeTips(roofY, HEAD, 35);
  assert.ok(fork.y > HEAD + 0.8, "trunk rises from the lift head");
  forks.forEach((f, i) => {
    assert.ok(f.y > fork.y + 0.3, `limb ${i} climbs`);
    assert.ok(f.y < roofY(f.z), `limb ${i} fork is below the roof`);
    for (const tip of tips[i]!) {
      assert.ok(Math.abs(tip.y - (roofY(tip.z) + TREE_TIP_INSET)) < 1e-9, "tip on the roof plane");
      assert.ok(tip.y > f.y + 0.2, `branch of limb ${i} climbs to its tip`);
      assert.ok(Math.hypot(tip.x, tip.z) <= 6.2 + 1e-9, "inside the glass");
    }
  });
});

test("tips on the high side reach farther up than on the low side", () => {
  const tips = layoutTreeTips(roofY, HEAD, 35).tips.flat();
  const high = tips.filter((t) => t.z > 1);
  const low = tips.filter((t) => t.z <= 1);
  assert.ok(high.length > low.length, "canopy leans toward the high side");
  assert.ok(Math.max(...tips.map((t) => t.y)) - Math.min(...tips.map((t) => t.y)) > 2.5);
  // Nothing is placed where the roof is below the lift head.
  assert.ok(tips.every((t) => t.y > HEAD + 1));
});
