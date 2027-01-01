/**
 * Pod-local frame: +x east, +y up, +z north. Origin is the floor center
 * on the leveled pad. The same frame as `geo.ts` ENU. Walk and Look both
 * read this plan. The outside door faces +z.
 * Boxes are centered. Sizes are full edge lengths.
 */

export const PLAYER = {
  radius: 0.32,
  /** Feet to the top of the collision body. */
  height: 1.75,
  /** Feet to the camera. */
  eye: 1.65,
} as const;

export type SolidKind = "wall" | "floor" | "roof" | "wood" | "cloth" | "glass";

export type Solid = {
  id: string;
  kind: SolidKind;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  collide: boolean;
};

export type RoomMark = {
  id: "work" | "rest";
  x: number;
  y: number;
  z: number;
  intensity: number;
  color: [number, number, number];
};

export type Passage = {
  id: string;
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  height: number;
};

export type PodPlan = {
  width: number;
  depth: number;
  interiorHeight: number;
  shellHeight: number;
  wall: number;
  doorWidth: number;
  doorHeight: number;
  /** Flat pad extends this far past the outer walls, in meters. */
  apron: number;
  solids: Solid[];
  rooms: RoomMark[];
  passages: Passage[];
  /** Walker centers that must stay clear of solids. */
  path: { x: number; z: number }[];
};

const W = 6.4;
const D = 8.2;
const H = 3.05;
const T = 0.16;
const ROOF = 0.12;
const DOOR_W = 1.15;
const DOOR_H = 2.25;
const INNER_W = 1.05;
const INNER_H = 2.15;

/**
 * Ellipsoid center relative to the eye.
 * Babylon centers the ellipsoid on `camera + offset`, so this is negative:
 * the body hangs below the camera and the feet land on the pad.
 */
export function eyeOffsetY(): number {
  return PLAYER.height / 2 - PLAYER.eye;
}

/**
 * Walk-surface height. Flat inside the walls, then a smooth skirt
 * out to the raw terrain at `apron` meters past the shell.
 * Distance is measured outside the rectangle, so the corners taper too.
 */
export function padHeight(
  x: number,
  z: number,
  floorY: number,
  terrainY: number,
  plan: Pick<PodPlan, "width" | "depth" | "apron">,
): number {
  const dx = Math.max(0, Math.abs(x) - plan.width / 2);
  const dz = Math.max(0, Math.abs(z) - plan.depth / 2);
  const outside = Math.hypot(dx, dz);
  if (outside <= 0) return floorY;
  if (outside >= plan.apron) return terrainY;
  const t = outside / plan.apron;
  const blend = t * t * (3 - 2 * t);
  return floorY + (terrainY - floorY) * blend;
}

export function buildPodPlan(): PodPlan {
  const solids: Solid[] = [];
  const x0 = -W / 2;
  const x1 = W / 2;
  const z0 = -D / 2;
  const z1 = D / 2;

  const eave = 0.22;
  addBox(solids, "floor-work", "floor", x0 + T, x1 - T, 0.012, 0.04, T / 2, z1 - T, false);
  addBox(solids, "floor-rest", "floor", x0 + T, x1 - T, 0.012, 0.04, z0 + T, -T / 2, false);
  addBox(solids, "roof", "roof", x0 - eave, x1 + eave, H, H + ROOF, z0 - 0.12, z1 + 0.3);
  addBox(solids, "south", "wall", x0, x1, 0, H, z0, z0 + T);
  wallWithHole(solids, "north", x0, x1, z1 - T, z1, -DOOR_W / 2, DOOR_W / 2, DOOR_H, H);
  wallWithHole(solids, "mid", x0, x1, -T / 2, T / 2, -INNER_W / 2, INNER_W / 2, INNER_H, H);
  eastWall(solids, x1 - T, x1, z0, z1);
  westWall(solids, x0, x0 + T, z0, z1);

  // Work room, against the west wall, clear of the center aisle.
  addBox(solids, "table", "wood", -2.45, -1.3, 0, 0.74, 1.55, 2.25);
  addBox(solids, "stool-n", "wood", -2.15, -1.75, 0, 0.46, 2.4, 2.78);
  addBox(solids, "stool-s", "wood", -2.15, -1.75, 0, 0.46, 1.05, 1.41);
  // Rest room. Bed along the south-east, shelf on the west.
  addBox(solids, "bed", "cloth", 0.75, 1.8, 0, 0.42, -3.55, -1.65);
  addBox(solids, "shelf", "wood", -2.92, -2.58, 0, 1.4, -2.85, -1.75);
  // East of the aisle, opposite the table. The west wall is the shelf and the window.
  addBox(solids, "bench", "wood", 1.85, 2.3, 0, 0.45, 1.55, 2.65);
  addBox(solids, "rug", "cloth", -2.6, -1.15, 0.002, 0.016, 1.4, 2.45, false);
  addBox(solids, "beam-work", "wood", x0 + T, x1 - T, H - 0.14, H - 0.04, 2.85, 2.97, false);
  addBox(solids, "beam-rest", "wood", x0 + T, x1 - T, H - 0.14, H - 0.04, -2.15, -2.03, false);

  const passages: Passage[] = [
    { id: "north-door", x: 0, z: z1 - T / 2, halfWidth: DOOR_W / 2, halfDepth: T / 2, height: DOOR_H },
    { id: "rooms", x: 0, z: 0, halfWidth: INNER_W / 2, halfDepth: T / 2, height: INNER_H },
  ];

  return {
    width: W,
    depth: D,
    interiorHeight: H,
    shellHeight: H + ROOF,
    wall: T,
    doorWidth: DOOR_W,
    doorHeight: DOOR_H,
    apron: 1.4,
    solids,
    passages,
    path: [
      { x: 0, z: z1 + 0.7 },
      { x: 0, z: z1 - T - 0.55 },
      { x: 0, z: D / 4 },
      { x: 0, z: 0 },
      { x: 0, z: -D / 4 },
    ],
    rooms: [
      { id: "work", x: -0.2, y: H - 0.5, z: 2.0, intensity: 0.62, color: [1, 0.96, 0.84] },
      { id: "rest", x: 0.25, y: H - 0.7, z: -2.2, intensity: 0.3, color: [1, 0.74, 0.5] },
    ],
  };
}

/** Outer box Look mode extrudes. Height includes the roof slab. */
export function podShell(plan: PodPlan = buildPodPlan()): {
  width: number;
  depth: number;
  height: number;
  wall: number;
  doorWidth: number;
  doorHeight: number;
} {
  return {
    width: plan.width,
    depth: plan.depth,
    height: plan.shellHeight,
    wall: plan.wall,
    doorWidth: plan.doorWidth,
    doorHeight: plan.doorHeight,
  };
}

/**
 * Half-extents of the ground rectangle in degrees.
 * `depth` is north-south (latitude). `width` is east-west (longitude).
 */
const M_PER_DEG = 111_111;

/** Meters in the pod frame to degree offsets. +x east, +z north. Same scale as the pod footprint. */
export function localDegrees(lat: number, x: number, z: number): { dLat: number; dLng: number } {
  const cos = Math.cos((lat * Math.PI) / 180);
  return {
    dLat: z / M_PER_DEG,
    dLng: x / (M_PER_DEG * (cos === 0 ? 1 : cos)),
  };
}

export function footprintDegrees(lat: number, plan: PodPlan = buildPodPlan()): { dLat: number; dLng: number } {
  return {
    dLat: localDegrees(lat, 0, plan.depth / 2).dLat,
    dLng: localDegrees(lat, plan.width / 2, 0).dLng,
  };
}

export function hitsSolid(plan: PodPlan, x: number, y: number, z: number, radius = 0): boolean {
  for (const solid of plan.solids) {
    if (!solid.collide) continue;
    if (inside(solid, x, y, z, radius)) return true;
  }
  return false;
}

/** Empty when both doors fit the body, the aisle is clear, and the furniture does not intersect. */
export function planIssues(plan: PodPlan): string[] {
  const issues: string[] = [];
  const minWidth = PLAYER.radius * 2 + 0.25;
  if (plan.doorWidth < minWidth) issues.push("north door is narrower than the player");
  if (plan.doorHeight < PLAYER.height + 0.2) issues.push("north door is shorter than the player");

  const work = plan.rooms.find((room) => room.id === "work");
  const rest = plan.rooms.find((room) => room.id === "rest");
  if (!work || !rest || !(work.z > 0 && rest.z < 0)) issues.push("work room should be north of rest");

  for (const id of ["table", "stool-n", "stool-s", "bed", "shelf", "bench"]) {
    if (!plan.solids.some((solid) => solid.id === id)) issues.push(`missing ${id}`);
  }
  const panes = plan.solids.filter((solid) => solid.kind === "glass");
  if (panes.length < 2) issues.push("each room needs a window");
  for (const pane of panes) {
    if (pane.collide) issues.push(`${pane.id} blocks the view`);
    if (hitsSolid(plan, pane.x, pane.y, pane.z)) issues.push(`${pane.id} is walled over`);
  }
  const roof = plan.solids.find((solid) => solid.id === "roof");
  if (roof && (roof.w <= plan.width || roof.d <= plan.depth)) issues.push("the roof has no overhang");
  for (const beam of plan.solids.filter((solid) => solid.id.startsWith("beam"))) {
    if (beam.collide) issues.push(`${beam.id} should stay above the head`);
    if (beam.y - beam.h / 2 < PLAYER.height + 0.4) issues.push(`${beam.id} hangs too low`);
  }
  if (!plan.solids.some((solid) => solid.kind === "floor" && contains(solid, 0, 0.02, plan.depth / 4))) {
    issues.push("work floor is missing");
  }
  if (!hitsSolid(plan, plan.width / 2 - plan.wall / 2, 1, 0)) issues.push("east wall is open");
  if (!hitsSolid(plan, 0, 1, -plan.depth / 2 + plan.wall / 2)) issues.push("south wall is open");

  for (const passage of plan.passages) {
    if (passage.halfWidth * 2 < minWidth) issues.push(`${passage.id} is narrower than the player`);
    if (passage.height < PLAYER.height + 0.2) issues.push(`${passage.id} is shorter than the player`);
    for (const solid of plan.solids) {
      if (!solid.collide) continue;
      if (overlapsPassage(solid, passage)) issues.push(`${solid.id} blocks ${passage.id}`);
    }
  }

  for (const point of plan.path) {
    for (const solid of plan.solids) {
      if (!solid.collide) continue;
      if (blocksBody(solid, point.x, point.z)) {
        issues.push(`${solid.id} blocks the path at ${point.z.toFixed(2)}`);
      }
    }
  }

  const furniture = plan.solids.filter(
    (solid) => solid.collide && (solid.kind === "wood" || solid.kind === "cloth"),
  );
  for (let i = 0; i < furniture.length; i++) {
    for (let j = i + 1; j < furniture.length; j++) {
      const a = furniture[i];
      const b = furniture[j];
      if (a && b && overlapsBox(a, b)) issues.push(`${a.id} overlaps ${b.id}`);
    }
  }

  for (const solid of plan.solids) {
    if (solid.w <= 0 || solid.h <= 0 || solid.d <= 0) issues.push(`${solid.id} has a non-positive size`);
  }
  return issues;
}

function eastWall(out: Solid[], x0: number, x1: number, z0: number, z1: number): void {
  const winZ0 = 1.4;
  const winZ1 = 2.6;
  const sill = 1.08;
  const head = 2.08;
  addBox(out, "east-s", "wall", x0, x1, 0, H, z0, winZ0);
  addBox(out, "east-sill", "wall", x0, x1, 0, sill, winZ0, winZ1);
  addBox(out, "east-head", "wall", x0, x1, head, H, winZ0, winZ1);
  addBox(out, "east-n", "wall", x0, x1, 0, H, winZ1, z1);
  addBox(out, "window", "glass", x0, x1, sill, head, winZ0, winZ1, false);
}

/** Rest-room window, north of the shelf and south of the partition. */
function westWall(out: Solid[], x0: number, x1: number, z0: number, z1: number): void {
  const winZ0 = -1.55;
  const winZ1 = -0.4;
  const sill = 1.08;
  const head = 2.08;
  addBox(out, "west-s", "wall", x0, x1, 0, H, z0, winZ0);
  addBox(out, "west-sill", "wall", x0, x1, 0, sill, winZ0, winZ1);
  addBox(out, "west-head", "wall", x0, x1, head, H, winZ0, winZ1);
  addBox(out, "west-n", "wall", x0, x1, 0, H, winZ1, z1);
  addBox(out, "window-rest", "glass", x0, x1, sill, head, winZ0, winZ1, false);
}

function inside(solid: Solid, x: number, y: number, z: number, radius: number): boolean {
  return (
    Math.abs(x - solid.x) <= solid.w / 2 + radius
    && Math.abs(y - solid.y) <= solid.h / 2
    && Math.abs(z - solid.z) <= solid.d / 2 + radius
  );
}

function contains(solid: Solid, x: number, y: number, z: number): boolean {
  return inside(solid, x, y, z, 0);
}

function overlaps1(a0: number, a1: number, b0: number, b1: number): boolean {
  return a0 < b1 - 1e-4 && b0 < a1 - 1e-4;
}

function overlapsBox(a: Solid, b: Solid): boolean {
  return (
    overlaps1(a.x - a.w / 2, a.x + a.w / 2, b.x - b.w / 2, b.x + b.w / 2)
    && overlaps1(a.y - a.h / 2, a.y + a.h / 2, b.y - b.h / 2, b.y + b.h / 2)
    && overlaps1(a.z - a.d / 2, a.z + a.d / 2, b.z - b.d / 2, b.z + b.d / 2)
  );
}

function overlapsPassage(solid: Solid, passage: Passage): boolean {
  const y0 = solid.y - solid.h / 2;
  const y1 = solid.y + solid.h / 2;
  return (
    overlaps1(solid.x - solid.w / 2, solid.x + solid.w / 2, passage.x - passage.halfWidth, passage.x + passage.halfWidth)
    && overlaps1(y0, y1, 0.05, passage.height)
    && overlaps1(solid.z - solid.d / 2, solid.z + solid.d / 2, passage.z - passage.halfDepth, passage.z + passage.halfDepth)
  );
}

function blocksBody(solid: Solid, x: number, z: number): boolean {
  const y0 = solid.y - solid.h / 2;
  const y1 = solid.y + solid.h / 2;
  if (y1 <= 0.05 || y0 >= PLAYER.height) return false;
  return (
    Math.abs(x - solid.x) < solid.w / 2 + PLAYER.radius - 1e-4
    && Math.abs(z - solid.z) < solid.d / 2 + PLAYER.radius - 1e-4
  );
}

function addBox(
  out: Solid[],
  id: string,
  kind: SolidKind,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  collide = true,
): void {
  const w = x1 - x0;
  const h = y1 - y0;
  const d = z1 - z0;
  if (w < 0.01 || h < 0.01 || d < 0.01) return;
  out.push({
    id,
    kind,
    collide,
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
    z: (z0 + z1) / 2,
    w,
    h,
    d,
  });
}

/** A north or south wall, with a door cut up from the floor. */
function wallWithHole(
  out: Solid[],
  id: string,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  holeX0: number,
  holeX1: number,
  holeTop: number,
  height: number,
): void {
  addBox(out, `${id}-l`, "wall", x0, holeX0, 0, height, z0, z1);
  addBox(out, `${id}-r`, "wall", holeX1, x1, 0, height, z0, z1);
  addBox(out, `${id}-lintel`, "wall", holeX0, holeX1, holeTop, height, z0, z1);
}
