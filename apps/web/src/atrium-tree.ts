/**
 * Layout of the dendriform roof support in the atrium (tower-local metres,
 * +x across the roof, +z toward the high side, y up). Pure maths, no Babylon,
 * no randomness.
 *
 * The roof is a plane leaning up toward +Z. Everything is first described in
 * that plane (u across, s along the slope), then dropped to plan z = s·cos(p).
 *
 *  1. Eight bearing points sit on a ring in the roof plane, 45° apart and
 *     offset 22.5° so they pair across the pitch plane (x = 0).
 *  2. Four limbs run at 45/135/225/315° and each splits into the two adjacent
 *     tips. The trunk rises from the lift head and forks into the four limbs.
 *  3. Funicular form-finding: at every node the incoming member points along
 *     the sum of the unit directions of its children (equal weights). Limb
 *     forks are solved by fixed-point iteration, the trunk root walks down
 *     from the fork along the resultant to the lift head.
 *  4. Downhill tips sit where the roof comes close to the lift head, so they
 *     are pulled toward the axis until every member rises at least MIN_RISE.
 *  5. Da Vinci: a parent's cross-section area equals the sum of its children's
 *     (r_parent² = Σ r_child²).
 */

export const TREE_LIMBS = 4;
export const TREE_TIPS = [2, 2, 2, 2] as const;
/** Gap between a tip and the roof underside (m). */
export const TREE_TIP_INSET = 0.03;
/** Ring of bearing points in the roof plane, measured along the slope (m). */
export const TREE_RING_R = 4.1;
/** Every member must rise at least this much (degrees above horizontal). */
export const TREE_MIN_RISE_DEG = 15;
/** Keep tips this far inside the glass ring (m). */
export const TREE_GLASS_MARGIN = 0.5;

const R_TIP = 0.09;
/** Da Vinci radii (m): r_parent² = Σ r_child². */
export const TREE_RADII = {
  tip: R_TIP,
  limb: R_TIP * Math.SQRT2,
  trunk: R_TIP * Math.SQRT2 * 2,
  /** The trunk flares out to this at the lift head. */
  trunkBase: 0.32,
} as const;

export type TreeTip = { x: number; z: number; y: number };

export type TreeLayout = {
  /** Foot of the trunk on the lift head. */
  root: TreeTip;
  /** Trunk top, where the four limbs leave. */
  fork: TreeTip;
  /** Limb forks (one per limb), each splitting into two tips. */
  forks: TreeTip[];
  /** Tips on the roof underside, `tips[limb][0|1]`. */
  tips: TreeTip[][];
  /** Roof-plane bearing of each limb (degrees from the uphill direction). */
  limbBearings: number[];
};

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => mul(a, 1 / (len(a) || 1));
const tip3 = (a: TreeTip): V3 => [a.x, a.y, a.z];
const toTip = (a: V3): TreeTip => ({ x: a[0], y: a[1], z: a[2] });

/** Elevation of a member above horizontal, in degrees. */
export function riseDeg(a: TreeTip, b: TreeTip): number {
  return (Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z)) * 180) / Math.PI;
}

/** Resultant direction at a node: the sum of the unit vectors to its children. */
export function nodeResultant(node: TreeTip, children: TreeTip[]): V3 {
  let s: V3 = [0, 0, 0];
  for (const c of children) s = add(s, unit(sub(tip3(c), tip3(node))));
  return unit(s);
}

/**
 * @param roofY underside of the roof at plan z (m)
 * @param headY top of the lift head (m)
 * @param pitchDeg roof pitch
 * @param glassR inner radius of the glass ring (m)
 */
export function layoutTreeTips(
  roofY: (z: number) => number,
  headY: number,
  pitchDeg = 35,
  glassR = 7.5,
): TreeLayout {
  const p = (pitchDeg * Math.PI) / 180;
  const cp = Math.cos(p);
  const onRoof = (u: number, s: number): V3 => {
    const z = s * cp;
    return [u, roofY(z) + TREE_TIP_INSET, z];
  };
  const ringR = Math.min(TREE_RING_R, (glassR - TREE_GLASS_MARGIN) / 1);
  const limbBearings = [45, 135, 225, 315];
  const minRise = TREE_MIN_RISE_DEG + 4; // chord margin: arcs bend the ends a little
  const fork: V3 = [0, headY + FORK_ABOVE_HEAD, 0];

  const forks: TreeTip[] = [];
  const tips: TreeTip[][] = [];
  for (const bearing of limbBearings) {
    const pair = [bearing - 22.5, bearing + 22.5];
    const scale = [1, 1];
    let node: V3 = fork;
    let pts: V3[] = [];
    for (let guard = 0; guard < 80; guard++) {
      pts = pair.map((b, i) => {
        const a = (b * Math.PI) / 180;
        return onRoof(Math.sin(a) * ringR * scale[i]!, Math.cos(a) * ringR * scale[i]!);
      });
      const mid = mul(add(pts[0]!, pts[1]!), 0.5);
      // Fixed point: the limb enters the fork along the resultant of the two twigs.
      node = add(fork, mul(sub(mid, fork), FORK_FRACTION));
      for (let it = 0; it < 40; it++) {
        const d = nodeResultant(toTip(node), pts.map(toTip));
        node = add(fork, mul(d, FORK_FRACTION * len(sub(mid, fork))));
      }
      const limbRise = riseDeg(toTip(fork), toTip(node));
      const twigRise = pts.map((t) => riseDeg(toTip(node), toTip(t)));
      if (Math.min(limbRise, ...twigRise) >= minRise) break;
      // Pull the offending tips toward the axis (both when the limb itself is too flat).
      twigRise.forEach((r, i) => {
        if (r < minRise || limbRise < minRise) scale[i]! *= 0.97;
      });
    }
    forks.push(toTip(node));
    tips.push(pts.map(toTip));
  }

  // The trunk walks down from the fork along the resultant of the four limbs.
  const dTrunk = nodeResultant(toTip(fork), forks);
  const run = (fork[1] - headY) / dTrunk[1];
  const root = sub(fork, mul(dTrunk, run));
  root[0] = 0; // exact mirror plane
  return { root: toTip(root), fork: toTip(fork), forks, tips, limbBearings };
}

/** Trunk fork height above the lift head (m). */
const FORK_ABOVE_HEAD = 0.6;
/** Where the limb fork sits between the trunk fork and the twig midpoint. */
const FORK_FRACTION = 0.4;

// ---------------------------------------------------------------------------
// Members: one gentle arc per trunk / limb / twig, as plain tube arrays.
// ---------------------------------------------------------------------------

/** Largest sag of a trunk or limb arc, as a share of its length. */
export const TREE_MAX_SAG = 0.03;
/** Radius swell toward a crotch, and the length it takes (m). */
const SWELL = 0.2;
const SWELL_LEN = 0.4;
/** Children start 30 % fat and ease down over this length, a collar that blends into the parent's swelling. */
const COLLAR = 0.3;
const COLLAR_LEN = 0.35;
const collarAt = (s: number): number => 1 + COLLAR * (1 - smooth(s / COLLAR_LEN));
/** Pad flare at the roof and its oval elongation along the slope. */
const PAD_FLARE = 1.35;
const PAD_ELONG = 1.45;
const PAD_LEN = 0.2;

export type TreeMember = {
  name: string;
  kind: "trunk" | "limb" | "twig";
  /** Centreline from the base to the crotch (or the roof). */
  pts: V3[];
  /** Cross-section radius across the slope at each point (m). */
  r: number[];
  /** Stretch of the section along the slope (1 = round). */
  elong: number[];
  /** Closes the end with a small dome that hides inside the next crotch. */
  dome: boolean;
  /** Largest distance of the arc from its chord, as a share of the chord length. */
  sag: number;
};

const SAMPLES = 14;
const TRUNK_SINK = 0.15;
const smooth = (w: number): number => {
  const x = Math.min(1, Math.max(0, w));
  return x * x * (3 - 2 * x);
};

function chordSag(pts: V3[]): number {
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  const c = sub(b, a);
  const L = len(c);
  const d = unit(c);
  let worst = 0;
  for (const p of pts) {
    const v = sub(p, a);
    worst = Math.max(worst, len(sub(v, mul(d, v[0] * d[0] + v[1] * d[1] + v[2] * d[2]))));
  }
  return worst / L;
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Unit vector at right angles to `chord`, pointing away from the axis. */
function outward(a: V3, b: V3): V3 {
  const c = unit(sub(b, a));
  let r: V3 = [(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2];
  if (len(r) < 1e-6) r = [1, 0, 0];
  const o = sub(unit(r), mul(c, dot(unit(r), c)));
  return len(o) < 1e-6 ? [1, 0, 0] : unit(o);
}

/** Radius multiplier toward a crotch: eases up by SWELL over the last SWELL_LEN. */
function swellAt(distToEnd: number, L: number): number {
  const span = Math.min(SWELL_LEN, L * 0.5);
  return 1 + SWELL * smooth(1 - distToEnd / span);
}

function sampleCubic(p0: V3, p1: V3, p2: V3, p3: V3): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= SAMPLES; i++) {
    const t = i / SAMPLES;
    const m = 1 - t;
    out.push(
      add(
        add(mul(p0, m * m * m), mul(p1, 3 * m * m * t)),
        add(mul(p2, 3 * m * t * t), mul(p3, t * t * t)),
      ),
    );
  }
  return out;
}

function arcLengths(pts: V3[]): number[] {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1]! + len(sub(pts[i]!, pts[i - 1]!)));
  return d;
}

/**
 * Trunk, four limbs and eight twigs as tapered arcs. Radii follow da Vinci at
 * the nominal sizes (TREE_RADII); each member tapers 10 % fat to 10 % slim
 * around its nominal radius and swells 20 % into the crotch it feeds.
 */
export function buildTreeMembers(layout: TreeLayout, pitchDeg = 35): TreeMember[] {
  const p = (pitchDeg * Math.PI) / 180;
  // Roof normal (up and toward the low side).
  const normal: V3 = [0, Math.cos(p), -Math.sin(p)];
  const members: TreeMember[] = [];
  const root = tip3(layout.root);
  const fork = tip3(layout.fork);

  // Trunk: straight, flaring toward the lift head. It starts TRUNK_SINK below the
  // head so its foot is buried in the lift instead of showing a tilted cut.
  {
    const dir = unit(sub(fork, root));
    const start = sub(root, mul(dir, TRUNK_SINK / dir[1]));
    const pts: V3[] = [];
    for (let i = 0; i <= SAMPLES; i++) pts.push(add(start, mul(sub(fork, start), i / SAMPLES)));
    const d = arcLengths(pts);
    const L = d[d.length - 1]!;
    const sink = TRUNK_SINK / dir[1];
    const nom = TREE_RADII.trunk;
    const base = TREE_RADII.trunkBase / (nom * 1.1);
    const r = d.map((s) => {
      const u = s / L;
      const flare = 1 + (base - 1) * (1 - smooth(Math.max(0, s - sink) / 0.5)) ** 2;
      return nom * (1.1 - 0.2 * u) * flare * swellAt(L - s, L);
    });
    members.push({ name: "tree-trunk", kind: "trunk", pts, r, elong: d.map(() => 1), dome: true, sag: chordSag(pts) });
  }

  layout.forks.forEach((fk, i) => {
    const node = tip3(fk);
    // Limb: one quadratic arc bowing away from the axis.
    {
      const chord = len(sub(node, fork));
      const mid = mul(add(fork, node), 0.5);
      const ctrl = add(mid, mul(outward(fork, node), 2 * 0.025 * chord));
      const pts: V3[] = [];
      for (let k = 0; k <= SAMPLES; k++) {
        const t = k / SAMPLES;
        const m = 1 - t;
        pts.push(add(add(mul(fork, m * m), mul(ctrl, 2 * m * t)), mul(node, t * t)));
      }
      const d = arcLengths(pts);
      const L = d[d.length - 1]!;
      const nom = TREE_RADII.limb;
      const r = d.map((s) => nom * (1.1 - 0.2 * (s / L)) * swellAt(L - s, L) * collarAt(s));
      members.push({ name: `tree-limb-${i}`, kind: "limb", pts, r, elong: d.map(() => 1), dome: true, sag: chordSag(pts) });
    }
    layout.tips[i]!.forEach((t, k) => {
      const tipP = tip3(t);
      const chord = sub(tipP, node);
      const L0 = len(chord);
      // Twig: leaves along the chord with a slight outward bow and arrives square to the roof.
      const bow = mul(outward(node, tipP), 2 * 0.015 * L0);
      const p1 = add(add(node, mul(chord, 0.36)), bow);
      const p2 = sub(tipP, mul(normal, 0.3 * L0));
      const pts = sampleCubic(node, p1, p2, tipP);
      const d = arcLengths(pts);
      const L = d[d.length - 1]!;
      const nom = TREE_RADII.tip;
      const r = d.map((s) => {
        const pad = smooth(1 - (L - s) / Math.min(PAD_LEN, L * 0.4));
        return nom * (1.1 - 0.2 * (s / L)) * collarAt(s) * (1 + (PAD_FLARE - 1) * pad);
      });
      const elong = d.map((s) => 1 + (PAD_ELONG - 1) * smooth(1 - (L - s) / Math.min(PAD_LEN, L * 0.4)));
      members.push({ name: `tree-twig-${i}-${k}`, kind: "twig", pts, r, elong, dome: false, sag: chordSag(pts) });
    });
  });
  return members;
}

export type TubeArrays = {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
};

/**
 * Tube mesh data for one member: elliptical sections (long axis along the roof
 * slope, so pads are ovals), a dome on crotch ends, a flat cap otherwise.
 * Index order follows Babylon's convention (outward normal = −(b−a)×(c−a)).
 */
export function tubeArrays(member: TreeMember, pitchDeg = 35, tess = 16): TubeArrays {
  const p = (pitchDeg * Math.PI) / 180;
  const slope: V3 = [0, Math.sin(p), Math.cos(p)];
  type Ring = { c: V3; r: number; e: number; e1: V3; e2: V3; tilt: number; u: number };
  const rings: Ring[] = [];
  const pts = member.pts;
  const dist = arcLengths(pts);
  const frame = (i: number): { t: V3; e1: V3; e2: V3 } => {
    const t = unit(sub(pts[Math.min(pts.length - 1, i + 1)]!, pts[Math.max(0, i - 1)]!));
    let e1 = sub(slope, mul(t, dot(slope, t)));
    if (len(e1) < 0.2) e1 = sub([1, 0, 0], mul(t, t[0]));
    e1 = unit(e1);
    return { t, e1, e2: cross(t, e1) };
  };
  pts.forEach((c, i) => {
    const f = frame(i);
    const dr = (member.r[Math.min(pts.length - 1, i + 1)]! - member.r[Math.max(0, i - 1)]!) /
      (dist[Math.min(pts.length - 1, i + 1)]! - dist[Math.max(0, i - 1)]!);
    rings.push({ c, r: member.r[i]!, e: member.elong[i]!, e1: f.e1, e2: f.e2, tilt: dr, u: dist[i]! });
  });
  if (member.dome) {
    const last = rings[rings.length - 1]!;
    const f = frame(pts.length - 1);
    for (const ang of [25, 50, 75]) {
      const a = (ang * Math.PI) / 180;
      rings.push({
        c: add(last.c, mul(f.t, last.r * 0.4 * Math.sin(a))),
        r: last.r * Math.cos(a),
        e: last.e,
        e1: last.e1,
        e2: last.e2,
        tilt: 0,
        u: last.u + last.r * 0.4 * Math.sin(a),
      });
    }
  }
  const out: TubeArrays = { positions: [], normals: [], uvs: [], indices: [] };
  const ringVerts = tess + 1;
  const push = (c: V3, n: V3, u: number, v: number): void => {
    out.positions.push(c[0], c[1], c[2]);
    out.normals.push(n[0], n[1], n[2]);
    out.uvs.push(u, v);
  };
  rings.forEach((rg, ri) => {
    const t = ri < pts.length ? frame(ri).t : frame(pts.length - 1).t;
    for (let j = 0; j <= tess; j++) {
      const ph = (j / tess) * Math.PI * 2;
      const co = Math.cos(ph);
      const si = Math.sin(ph);
      const a = rg.r * rg.e;
      const b = rg.r;
      const pos = add(rg.c, add(mul(rg.e1, a * co), mul(rg.e2, b * si)));
      let n = add(mul(rg.e1, co / (rg.e || 1)), mul(rg.e2, si));
      n = unit(sub(n, mul(t, rg.tilt)));
      push(pos, n, (j / tess) * 2, rg.u * 0.8);
    }
  });
  for (let ri = 0; ri < rings.length - 1; ri++) {
    for (let j = 0; j < tess; j++) {
      const a = ri * ringVerts + j;
      const b = a + 1;
      const c = a + ringVerts;
      const d = c + 1;
      out.indices.push(a, c, b, b, c, d);
    }
  }
  // Flat caps: the roof end of a twig and the foot of the trunk are the only open ends.
  const cap = (ri: number, flip: boolean): void => {
    const rg = rings[ri]!;
    const f = frame(ri < pts.length ? ri : pts.length - 1);
    const n: V3 = flip ? mul(f.t, -1) : f.t;
    const centre = out.positions.length / 3;
    push(rg.c, n, 0.5, 0.5);
    const first = out.positions.length / 3;
    for (let j = 0; j <= tess; j++) {
      const ph = (j / tess) * Math.PI * 2;
      const pos = add(rg.c, add(mul(rg.e1, rg.r * rg.e * Math.cos(ph)), mul(rg.e2, rg.r * Math.sin(ph))));
      push(pos, n, 0.5 + 0.5 * Math.cos(ph), 0.5 + 0.5 * Math.sin(ph));
    }
    for (let j = 0; j < tess; j++) {
      if (flip) out.indices.push(centre, first + j + 1, first + j);
      else out.indices.push(centre, first + j, first + j + 1);
    }
  };
  if (member.kind === "twig") cap(pts.length - 1, false);
  if (member.kind === "trunk") cap(0, true);
  return out;
}

/** All members as one set of arrays, ready for a single VertexData. */
export function treeArrays(layout: TreeLayout, pitchDeg = 35): TubeArrays {
  const all: TubeArrays = { positions: [], normals: [], uvs: [], indices: [] };
  for (const m of buildTreeMembers(layout, pitchDeg)) {
    const t = tubeArrays(m, pitchDeg);
    const base = all.positions.length / 3;
    all.positions.push(...t.positions);
    all.normals.push(...t.normals);
    all.uvs.push(...t.uvs);
    for (const i of t.indices) all.indices.push(base + i);
  }
  return all;
}
