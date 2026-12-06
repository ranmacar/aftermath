/**
 * Layout of the dendriform roof support in the atrium (tower-local metres,
 * +x across the roof, +z toward the high side, y up). Pure maths, no Babylon,
 * no randomness. This is the structurally checked layout "R4".
 *
 * The roof is a plane leaning up toward +Z. Everything is first described in
 * that plane (u across, s along the slope), then dropped to plan z = s·cos(p).
 *
 *  1. Eight bearing points sit on a ring of radius TREE_RING_R in the roof
 *     plane, 45° apart and offset 22.5° so they pair across the pitch plane.
 *  2. Four straight limbs spring from the rim of the lift shaft at
 *     45/135/225/315°, each forking into the two adjacent tips. Uphill roots
 *     start 0.8 m below the lift head. Downhill roots start 2.3 m below it,
 *     0.5 m above the atrium floor, so those limbs get a longer run.
 *  3. Funicular form-finding: at every fork the incoming limb points along
 *     the sum of the unit directions of its two twigs. The fork is solved by
 *     fixed-point iteration. Downhill tips are pulled toward the axis until
 *     every member rises at least MIN_RISE.
 *  4. Each twig ends on a tilted bearing plate lying in the roof plane.
 *  5. A pinwheel crown of four separate straight struts, each from a foot on
 *     the shaft head edge to its own tilted pad. There is no shared hub. The
 *     pad sits at roof-plane bearing a + 75° and radius 1.5; the node is
 *     0.05 m along the roof normal below the underside.
 *  6. A concrete collar ring on the shaft at each distinct root height, 0.5 m
 *     deep and 0.3 m proud of the wall, seats the limb feet.
 *  7. No member bows. The organic feel is the root flare, the crotch swell
 *     and the collar.
 */

export const TREE_LIMBS = 4;
export const TREE_TIPS = [2, 2, 2, 2] as const;
/** Gap between a tip and the roof underside (m). */
export const TREE_TIP_INSET = 0.03;
/** Ring of bearing points in the roof plane, measured along the slope (m). */
export const TREE_RING_R = 5.6;
/** Every member must rise at least this much (degrees above horizontal). */
export const TREE_MIN_RISE_DEG = 15;
/** Keep tips this far inside the glass ring (m). */
export const TREE_GLASS_MARGIN = 0.5;
/** Outer radius of the lift shaft the limbs spring from (m). */
export const TREE_SHAFT_R = 1.5;
/** Hatch column radius on the axis (m). Members must stay clear of it. */
export const TREE_HATCH_R = 0.5;
/** Roots may start this far below the lift head (m). */
export const TREE_MAX_ROOT_DROP = 2.5;
/** Uphill roots start this far below the lift head (m). */
export const TREE_UPHILL_DROP = 0.8;
/** Downhill roots stop this far above the atrium floor (m). */
export const TREE_DOWNHILL_ABOVE_FLOOR = 0.5;
/** Lift head height above the atrium floor when the lift is built (m). */
export const TREE_HEAD_ABOVE_FLOOR = 2.8;

/** Member radii (m). 2 r_twig² ≈ r_limb² (da Vinci, within 4 %). */
export const TREE_RADII = {
  twig: 0.125,
  limb: 0.18,
  /** Flared limb root, where it springs from the shaft wall. */
  limbBase: 0.24,
  /** Crown strut. */
  strut: 0.11,
  /** Crown strut foot flare. */
  strutBase: 0.15,
} as const;

/** Bearing plate on the roof underside: square, in the roof plane (m). */
export const TREE_PAD = 0.42;
export const TREE_PAD_T = 0.05;
/** Half-thickness of the roof slab (m). Used to recover the mid-plane from roofY. */
export const TREE_ROOF_HALF_T = 0.06;
/** Pad node depth below the underside, along the roof normal (m). */
export const TREE_STRUT_PAD_BELOW = 0.05;
/** Roof-plane radius of each crown-strut pad (m). */
export const TREE_STRUT_PAD_RHO = 1.5;
/** Pad bearing is the foot bearing plus this twist, from +z toward +x (degrees). */
export const TREE_STRUT_TWIST_DEG = 75;
/** Struts may not come closer than the hatch until this far above the lift head (m). */
export const TREE_STRUT_HATCH_CLEAR_H = 1.25;
/** Vertical depth of a concrete collar ring on the shaft (m). */
export const TREE_COLLAR_DEPTH = 0.5;
/** How far a collar stands proud of the shaft wall (m). */
export const TREE_COLLAR_PROUD = 0.3;

export type TreeTip = { x: number; z: number; y: number };

export type TreeCrown = {
  /** Strut feet on the shaft rim at 0/90/180/270° (bearing from the uphill direction). */
  feet: TreeTip[];
  /** Pad node of each strut, 0.05 m along the roof normal below the underside. */
  tips: TreeTip[];
};

export type TreeLayout = {
  /** Pinwheel crown of four separate struts, each with its own pad. */
  crown: TreeCrown;
  /** Limb roots on the shaft rim, one per limb. */
  roots: TreeTip[];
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
 * @param shaftR outer radius of the lift shaft (m)
 * @param floorY atrium floor height (m); roots never start below it
 */
export function layoutTreeTips(
  roofY: (z: number) => number,
  headY: number,
  pitchDeg = 35,
  glassR = 7.5,
  shaftR = TREE_SHAFT_R,
  floorY = headY - TREE_HEAD_ABOVE_FLOOR,
): TreeLayout {
  const p = (pitchDeg * Math.PI) / 180;
  const cp = Math.cos(p);
  const onRoof = (u: number, s: number): V3 => {
    const z = s * cp;
    return [u, roofY(z) + TREE_TIP_INSET, z];
  };
  const ringR = Math.min(TREE_RING_R, glassR - TREE_GLASS_MARGIN);
  const limbBearings = [45, 135, 225, 315];
  const minRise = TREE_MIN_RISE_DEG + 4; // chord margin
  const room = Math.max(0, headY - floorY);
  const upDrop = Math.min(TREE_UPHILL_DROP, room);
  const downDrop = Math.min(TREE_MAX_ROOT_DROP, Math.max(0, room - TREE_DOWNHILL_ABOVE_FLOOR));

  const roots: TreeTip[] = [];
  const forks: TreeTip[] = [];
  const tips: TreeTip[][] = [];
  for (const bearing of limbBearings) {
    const a = (bearing * Math.PI) / 180;
    const uphill = Math.cos(a) > 0;
    const drop = uphill ? upDrop : downDrop;
    const root: V3 = [Math.sin(a) * shaftR, headY - drop, Math.cos(a) * shaftR];
    const pair = [bearing - 22.5, bearing + 22.5];
    const scale = [1, 1];
    let node: V3 = root;
    let pts: V3[] = [];
    for (let guard = 0; guard < 80; guard++) {
      pts = pair.map((b, i) => {
        const ang = (b * Math.PI) / 180;
        return onRoof(Math.sin(ang) * ringR * scale[i]!, Math.cos(ang) * ringR * scale[i]!);
      });
      const mid = mul(add(pts[0]!, pts[1]!), 0.5);
      // Fixed point: the limb enters the fork along the resultant of the two twigs.
      node = add(root, mul(sub(mid, root), FORK_FRACTION));
      for (let it = 0; it < 40; it++) {
        const d = nodeResultant(toTip(node), pts.map(toTip));
        node = add(root, mul(d, FORK_FRACTION * len(sub(mid, root))));
      }
      const limbRise = riseDeg(toTip(root), toTip(node));
      const twigRise = pts.map((t) => riseDeg(toTip(node), toTip(t)));
      if (Math.min(limbRise, ...twigRise) >= minRise) break;
      // Pull the offending tips toward the axis (both when the limb itself is too flat).
      twigRise.forEach((r, i) => {
        if (r < minRise || limbRise < minRise) scale[i]! *= 0.97;
      });
    }
    roots.push(toTip(root));
    forks.push(toTip(node));
    tips.push(pts.map(toTip));
  }

  // Crown: four separate struts, no shared hub. Foot k is on the shaft head
  // edge at a = 90°·k. Its pad sits at roof-plane bearing a + twist and radius
  // rho. The pad node is recovered from roofY: the mid-plane at (u, s) is
  // [u, roofY(s·cos p) + halfT/cos p, s·cos p], then we step down the roof
  // normal by halfT + TREE_STRUT_PAD_BELOW (0.05 m below the underside).
  const { normal } = roofAxes(pitchDeg);
  const feet: TreeTip[] = [];
  const strutTips: TreeTip[] = [];
  for (let k = 0; k < 4; k++) {
    const a = ((90 * k) * Math.PI) / 180;
    feet.push({ x: Math.sin(a) * shaftR, y: headY, z: Math.cos(a) * shaftR });
    const phi = a + (TREE_STRUT_TWIST_DEG * Math.PI) / 180;
    const u = TREE_STRUT_PAD_RHO * Math.sin(phi);
    const s = TREE_STRUT_PAD_RHO * Math.cos(phi);
    const zMid = s * Math.cos(p);
    const mid: V3 = [u, roofY(zMid) + TREE_ROOF_HALF_T / Math.cos(p), zMid];
    strutTips.push(toTip(sub(mid, mul(normal, TREE_ROOF_HALF_T + TREE_STRUT_PAD_BELOW))));
  }
  return { crown: { feet, tips: strutTips }, roots, forks, tips, limbBearings };
}

/** Where the limb fork sits between the root and the twig midpoint. */
const FORK_FRACTION = 0.45;

// ---------------------------------------------------------------------------
// Members: straight limbs, twigs and struts as tapered tubes, plus pads.
// ---------------------------------------------------------------------------

/** Radius swell toward a crotch, and the length it takes (m). */
const SWELL = 0.1;
const SWELL_LEN = 0.4;
/** Children start slightly fat and ease down over this length, a collar into the crotch. */
const COLLAR = 0.1;
const COLLAR_LEN = 0.3;
const collarAt = (s: number): number => 1 + COLLAR * (1 - smooth(s / COLLAR_LEN));
/** How far a limb centreline is buried into the collar, from the outer face (m). */
const ROOT_SINK = 0.22;
/** Length of the corbel flare, from the wall face out along the limb (m). */
const FLARE_LEN = 0.5;
/** A strut foot is sunk this far back along the strut so its cap is hidden (m). */
const STRUT_SINK = 0.1;
const STRUT_FLARE_LEN = 0.3;

export type TreeMember = {
  name: string;
  kind: "limb" | "twig" | "strut";
  /** Centreline from the base to the crotch, roof or pad. */
  pts: V3[];
  /** Cross-section radius across the slope at each point (m). */
  r: number[];
  /** Stretch of the section along the slope (1 = round). */
  elong: number[];
  /** Closes the end with a small dome that hides inside the next crotch. */
  dome: boolean;
  /** Largest distance of the arc from its chord, as a share of the chord length (0 = straight). */
  sag: number;
};

const SAMPLES = 14;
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

/** Radius multiplier toward a crotch: eases up by SWELL over the last SWELL_LEN. */
function swellAt(distToEnd: number, L: number): number {
  const span = Math.min(SWELL_LEN, L * 0.5);
  return 1 + SWELL * smooth(1 - distToEnd / span);
}

function straight(a: V3, b: V3): V3[] {
  const pts: V3[] = [];
  for (let i = 0; i <= SAMPLES; i++) pts.push(add(a, mul(sub(b, a), i / SAMPLES)));
  return pts;
}

function arcLengths(pts: V3[]): number[] {
  const d = [0];
  for (let i = 1; i < pts.length; i++) d.push(d[i - 1]! + len(sub(pts[i]!, pts[i - 1]!)));
  return d;
}

/** Roof geometry for a pitch: normal (up and toward the low side) and the slope direction. */
export function roofAxes(pitchDeg: number): { normal: V3; slope: V3; across: V3 } {
  const p = (pitchDeg * Math.PI) / 180;
  return {
    normal: [0, Math.cos(p), -Math.sin(p)],
    slope: [0, Math.sin(p), Math.cos(p)],
    across: [1, 0, 0],
  };
}

/**
 * Four limbs, eight twigs and four separate crown struts as straight tapered
 * members. A limb root flares like a corbel, both ends of a crotch swell 10 %,
 * and a twig starts with a 10 % collar. There is no hub.
 */
export function buildTreeMembers(layout: TreeLayout, _pitchDeg = 35): TreeMember[] {
  const members: TreeMember[] = [];

  layout.forks.forEach((fk, i) => {
    const root = tip3(layout.roots[i]!);
    const node = tip3(fk);
    const radial = unit([root[0], 0, root[2]]);
    // Bury the foot in the collar so the cap is hidden and the flare
    // reads as a corbel springing from the ring, not the bare shaft wall.
    const start = add(root, mul(radial, TREE_COLLAR_PROUD - ROOT_SINK));
    {
      const pts = straight(start, node);
      const d = arcLengths(pts);
      const L = d[d.length - 1]!;
      const r = d.map((s) => {
        const along = Math.max(0, s - ROOT_SINK);
        const flare = TREE_RADII.limb + (TREE_RADII.limbBase - TREE_RADII.limb) * (1 - smooth(along / FLARE_LEN));
        return flare * swellAt(L - s, L);
      });
      members.push({ name: `tree-limb-${i}`, kind: "limb", pts, r, elong: d.map(() => 1), dome: true, sag: chordSag(pts) });
    }
    layout.tips[i]!.forEach((t, k) => {
      const pts = straight(node, tip3(t));
      const d = arcLengths(pts);
      const r = d.map((s) => TREE_RADII.twig * collarAt(s));
      members.push({ name: `tree-twig-${i}-${k}`, kind: "twig", pts, r, elong: d.map(() => 1), dome: false, sag: chordSag(pts) });
    });
  });

  layout.crown.feet.forEach((f, i) => {
    const foot = tip3(f);
    const tip = tip3(layout.crown.tips[i]!);
    const dir = unit(sub(tip, foot));
    const pts = straight(sub(foot, mul(dir, STRUT_SINK)), tip);
    const d = arcLengths(pts);
    const r = d.map((s) => {
      const along = Math.max(0, s - STRUT_SINK);
      return TREE_RADII.strut + (TREE_RADII.strutBase - TREE_RADII.strut) * (1 - smooth(along / STRUT_FLARE_LEN));
    });
    members.push({ name: `tree-strut-${i}`, kind: "strut", pts, r, elong: d.map(() => 1), dome: false, sag: chordSag(pts) });
  });

  return members;
}

export type TreePad = {
  /** Centre of the plate (its mid-thickness). */
  center: V3;
  across: V3;
  slope: V3;
  normal: V3;
  /** Side length across / along the slope, and thickness (m). */
  w: number;
  d: number;
  t: number;
};

/**
 * One square bearing plate per tip, lying in the roof plane. Its top face sits
 * on the roof underside; the twig ends inside it.
 */
export function buildPads(layout: TreeLayout, pitchDeg = 35): TreePad[] {
  const { normal, slope, across } = roofAxes(pitchDeg);
  const plate = (center: V3): TreePad => ({
    center,
    across,
    slope,
    normal,
    w: TREE_PAD,
    d: TREE_PAD,
    t: TREE_PAD_T,
  });
  const twig = layout.tips.flat().map((t) => {
    // The tip is TREE_TIP_INSET above the underside, vertically: drop to the plane.
    const onPlane: V3 = [t.x, t.y - TREE_TIP_INSET, t.z];
    return plate(sub(onPlane, mul(normal, TREE_PAD_T / 2)));
  });
  // Strut pad node is TREE_STRUT_PAD_BELOW along the normal below the underside,
  // which is the bottom face of the plate when TREE_PAD_T equals that depth.
  const strut = layout.crown.tips.map((t) =>
    plate(add(tip3(t), mul(normal, TREE_STRUT_PAD_BELOW - TREE_PAD_T / 2))),
  );
  return [...twig, ...strut];
}

export type TubeArrays = {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
};

/**
 * Tube mesh data for one member: elliptical sections, a dome on crotch ends,
 * flat caps where the member is open. Index order follows Babylon's convention
 * (outward normal = −(b−a)×(c−a)).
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
    const dr =
      (member.r[Math.min(pts.length - 1, i + 1)]! - member.r[Math.max(0, i - 1)]!) /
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
  // Flat caps on the open ends.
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
      // Same Babylon winding as the tube body: outward = −(b−a)×(c−a).
      if (flip) out.indices.push(centre, first + j, first + j + 1);
      else out.indices.push(centre, first + j + 1, first + j);
    }
  };
  if (member.kind === "twig") cap(pts.length - 1, false);
  if (member.kind === "limb") cap(0, true);
  if (member.kind === "strut") {
    cap(0, true);
    cap(pts.length - 1, false);
  }
  return out;
}

/** Flat-shaded box for a bearing plate, same winding convention as the tubes. */
export function padArrays(pad: TreePad): TubeArrays {
  const out: TubeArrays = { positions: [], normals: [], uvs: [], indices: [] };
  const hx = pad.w / 2;
  const hy = pad.d / 2;
  const hz = pad.t / 2;
  // Faces: [axis vector for the normal, u axis, v axis, half-extents].
  const faces: [V3, V3, V3, number, number, number][] = [
    [pad.normal, pad.across, pad.slope, hx, hy, hz],
    [mul(pad.normal, -1), pad.slope, pad.across, hy, hx, hz],
    [pad.across, pad.slope, pad.normal, hy, hz, hx],
    [mul(pad.across, -1), pad.normal, pad.slope, hz, hy, hx],
    [pad.slope, pad.normal, pad.across, hz, hx, hy],
    [mul(pad.slope, -1), pad.across, pad.normal, hx, hz, hy],
  ];
  for (const [n, u, v, eu, ev, en] of faces) {
    const c = add(pad.center, mul(n, en));
    const corners: V3[] = [
      add(add(c, mul(u, -eu)), mul(v, -ev)),
      add(add(c, mul(u, eu)), mul(v, -ev)),
      add(add(c, mul(u, eu)), mul(v, ev)),
      add(add(c, mul(u, -eu)), mul(v, ev)),
    ];
    const base = out.positions.length / 3;
    corners.forEach((q, k) => {
      out.positions.push(q[0], q[1], q[2]);
      out.normals.push(n[0], n[1], n[2]);
      out.uvs.push(k === 1 || k === 2 ? 1 : 0, k >= 2 ? 1 : 0);
    });
    // Pick the winding whose Babylon normal −(b−a)×(c−a) faces along n.
    const e1 = sub(corners[1]!, corners[0]!);
    const e2 = sub(corners[2]!, corners[0]!);
    const g = mul(cross(e1, e2), -1);
    if (dot(g, n) > 0) out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else out.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  return out;
}

export type TreeCollar = {
  /** Mid-height of the ring, on a root (m). */
  y: number;
  rInner: number;
  rOuter: number;
  depth: number;
};

/**
 * One concrete ring per distinct root height, centred on that height so the
 * rings follow the same drop logic as the roots and scale with the storey count.
 */
export function buildCollars(layout: TreeLayout, shaftR = TREE_SHAFT_R): TreeCollar[] {
  const ys: number[] = [];
  for (const r of layout.roots) {
    if (!ys.some((y) => Math.abs(y - r.y) < 1e-6)) ys.push(r.y);
  }
  ys.sort((a, b) => b - a);
  return ys.map((y) => ({
    y,
    rInner: shaftR,
    rOuter: shaftR + TREE_COLLAR_PROUD,
    depth: TREE_COLLAR_DEPTH,
  }));
}

/** How far the mesh bites into the shaft, to hide the inner seam (m). */
const COLLAR_BITE = 0.02;

/**
 * Solid annular cylinder for one collar. Index order follows the same Babylon
 * winding as the tubes (outward normal = −(b−a)×(c−a)).
 */
export function collarArrays(c: TreeCollar, tess = 48): TubeArrays {
  const out: TubeArrays = { positions: [], normals: [], uvs: [], indices: [] };
  const y0 = c.y - c.depth / 2;
  const y1 = c.y + c.depth / 2;
  const ri = c.rInner - COLLAR_BITE;
  const ro = c.rOuter;
  const at = (r: number, y: number, ang: number): V3 => [Math.sin(ang) * r, y, Math.cos(ang) * r];
  const addFace = (corners: V3[], n: V3, uv: [number, number][]): void => {
    const nn = unit(n);
    const base = out.positions.length / 3;
    corners.forEach((q, k) => {
      out.positions.push(q[0], q[1], q[2]);
      out.normals.push(nn[0], nn[1], nn[2]);
      out.uvs.push(uv[k]![0], uv[k]![1]);
    });
    const e1 = sub(corners[1]!, corners[0]!);
    const e2 = sub(corners[2]!, corners[0]!);
    const g = mul(cross(e1, e2), -1);
    if (dot(g, nn) > 0) out.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else out.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  for (let j = 0; j < tess; j++) {
    const a0 = (j / tess) * Math.PI * 2;
    const a1 = ((j + 1) / tess) * Math.PI * 2;
    const u0 = j / tess;
    const u1 = (j + 1) / tess;
    const nOut = unit([Math.sin((a0 + a1) / 2), 0, Math.cos((a0 + a1) / 2)]);
    addFace(
      [at(ro, y0, a0), at(ro, y0, a1), at(ro, y1, a1), at(ro, y1, a0)],
      nOut,
      [[u0, 0], [u1, 0], [u1, 1], [u0, 1]],
    );
    addFace(
      [at(ri, y0, a0), at(ri, y1, a0), at(ri, y1, a1), at(ri, y0, a1)],
      mul(nOut, -1),
      [[u0, 0], [u0, 1], [u1, 1], [u1, 0]],
    );
    addFace(
      [at(ri, y1, a0), at(ro, y1, a0), at(ro, y1, a1), at(ri, y1, a1)],
      [0, 1, 0],
      [[u0, 0], [u0, 1], [u1, 1], [u1, 0]],
    );
    addFace(
      [at(ri, y0, a0), at(ri, y0, a1), at(ro, y0, a1), at(ro, y0, a0)],
      [0, -1, 0],
      [[u0, 0], [u1, 0], [u1, 1], [u0, 1]],
    );
  }
  return out;
}

/** Both (or one) collar rings as a single set of arrays. */
export function collarsArrays(layout: TreeLayout, shaftR = TREE_SHAFT_R): TubeArrays {
  const all: TubeArrays = { positions: [], normals: [], uvs: [], indices: [] };
  for (const c of buildCollars(layout, shaftR)) concat(all, collarArrays(c));
  return all;
}

function concat(all: TubeArrays, t: TubeArrays): void {
  const base = all.positions.length / 3;
  all.positions.push(...t.positions);
  all.normals.push(...t.normals);
  all.uvs.push(...t.uvs);
  for (const i of t.indices) all.indices.push(base + i);
}

/** Timber: limbs, twigs, crown struts and all bearing plates, as one set of arrays. */
export function treeArrays(layout: TreeLayout, pitchDeg = 35): TubeArrays {
  const all: TubeArrays = { positions: [], normals: [], uvs: [], indices: [] };
  for (const m of buildTreeMembers(layout, pitchDeg)) {
    concat(all, tubeArrays(m, pitchDeg));
  }
  for (const pad of buildPads(layout, pitchDeg)) concat(all, padArrays(pad));
  return all;
}

