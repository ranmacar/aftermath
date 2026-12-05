/**
 * Layout of the dendriform roof support: a trunk from the lift head forks into
 * `TREE_LIMBS` limbs, each splitting into `TREE_TIPS[i]` branches whose tips meet
 * the roof underside. The roof leans (+Z high), so the canopy leans with it and
 * stays clear of the low side where the roof drops toward the lift head.
 * Pure and deterministic, in tower-local metres.
 */
export const TREE_LIMBS = 5;
/** How far a branch tip sinks into the 12 cm roof slab (m). */
export const TREE_TIP_INSET = 0.03;
export const TREE_TIPS = [3, 3, 3, 3, 2]; // 14 tips

/** A point of the tree: plan (x, z) and height y. */
export type TreeTip = { x: number; z: number; y: number };

/**
 * `roofY(z)` is the roof underside height at plan z, `headY` the lift head the
 * trunk stands on, `pitchDeg` the roof slope (+Z high), `maxR` how far from the axis a
 * tip may reach.
 */
export function layoutTreeTips(
  roofY: (z: number) => number,
  headY: number,
  pitchDeg = 35,
  maxR = 6.2,
): { fork: TreeTip; forks: TreeTip[]; tips: TreeTip[][] } {
  const tan = Math.tan((pitchDeg * Math.PI) / 180);
  let seed = 0x7ee5;
  const rand = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const fork: TreeTip = { x: 0, z: 0.35, y: headY + 1.15 };
  const lean = 1.5; // canopy centre sits toward the high side
  const forks: TreeTip[] = [];
  const tips: TreeTip[][] = [];
  const clampPlan = (x: number, z: number): [number, number] => {
    const r = Math.hypot(x, z);
    return r > maxR ? [(x * maxR) / r, (z * maxR) / r] : [x, z];
  };
  for (let i = 0; i < TREE_LIMBS; i++) {
    const a = (i / TREE_LIMBS) * Math.PI * 2 + 0.5 + (rand() - 0.5) * 0.25;
    const d1 = 1.6 + rand() * 0.6;
    const [fx, fz0] = clampPlan(Math.cos(a) * d1, lean + Math.sin(a) * d1);
    // Keep the second fork where the roof leaves room to keep climbing.
    const fz = Math.max(fz0, (headY + 2.1 - roofY(0)) / tan);
    const room = roofY(fz) - 0.9 - fork.y;
    const fy = fork.y + Math.max(0.5, room * 0.5);
    forks.push({ x: fx, z: fz, y: fy });
    const n = TREE_TIPS[i]!;
    const row: TreeTip[] = [];
    for (let k = 0; k < n; k++) {
      const spread = ((k + 0.5) / n - 0.5) * 1.9 + (rand() - 0.5) * 0.25;
      const dir = a + spread;
      const reach = 1.5 + rand() * 0.9;
      let [tx, tz] = clampPlan(fx + Math.cos(dir) * reach, fz + Math.sin(dir) * reach);
      // A tip lower than its fork would hang down: slide it up the slope.
      const need = fy + 0.45 - (roofY(tz) + TREE_TIP_INSET);
      if (need > 0) {
        tz += need / tan;
        [tx, tz] = clampPlan(tx, tz);
      }
      // Just into the roof slab so the bearing pad touches it without showing on top.
      row.push({ x: tx, z: tz, y: roofY(tz) + TREE_TIP_INSET });
    }
    tips.push(row);
  }
  return { fork, forks, tips };
}
