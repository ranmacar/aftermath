/**
 * Construction reference stages on a hex around the center pod/console.
 * Live vertical container is built in walk.ts; these six stages show the path.
 */
import type { Scene } from "@babylonjs/core/scene";
import { setTerrainPitFraction } from "./carve";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CSG } from "@babylonjs/core/Meshes/csg";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Plane } from "@babylonjs/core/Maths/math.plane";
import {
  cellCenterEnu,
  habitatClusterCells,
  hexRingEnu,
} from "./geo";
import { POD, TOWER_SPEC } from "./placements";
import { spawnHabitatCrowd } from "./crowd";
import { markAnimated } from "./animated";
import { layoutTreeTips, type TreeTip } from "./atrium-tree";
import {
  cadAssetReady,
  cadPart,
  placeCadAssembly,
  type CadAsset,
} from "./cad-assets";

export type StageId =
  | "solar-flat"
  | "excavate"
  | "rise-1"
  | "rise-3"
  | "tower-full"
  | "gantry";

/** Distance from center console/pod to each stage center (m). */
export const STAGE_HEX_RADIUS = 36;

const STAGE_DEFS: { id: StageId; label: string }[] = [
  { id: "solar-flat", label: "1 · Solar flat" },
  { id: "excavate", label: "2 · Excavate" },
  { id: "rise-1", label: "3 · Rise 1 floor" },
  { id: "rise-3", label: "4 · Rise 3 floors" },
  { id: "tower-full", label: "5 · Full tower (7 fl)" },
  { id: "gantry", label: "6 · Gantry build" },
];

/** Six stages on a hex around the center (pod/console at origin). */
export const STAGES: {
  id: StageId;
  label: string;
  /** East offset of stage center from cell origin (m). */
  x: number;
  z: number;
}[] = STAGE_DEFS.map((def, i) => {
  // Pointy-top hex: start east, go counter-clockwise every 60°.
  const ang = (i * 60 * Math.PI) / 180;
  return {
    ...def,
    x: Math.cos(ang) * STAGE_HEX_RADIUS,
    z: Math.sin(ang) * STAGE_HEX_RADIUS,
  };
});

type Bab = {
  MeshBuilder: typeof import("@babylonjs/core").MeshBuilder;
  StandardMaterial: typeof import("@babylonjs/core").StandardMaterial;
  Color3: typeof import("@babylonjs/core").Color3;
  TransformNode: typeof import("@babylonjs/core").TransformNode;
  Vector3?: typeof import("@babylonjs/core").Vector3;
  DynamicTexture?: typeof import("@babylonjs/core").DynamicTexture;
};

const INNER_R = TOWER_SPEC.innerDiameter / 2;
const OUTER_R = TOWER_SPEC.outerDiameter / 2;
const FH = TOWER_SPEC.floorH;
/** Clearance under pitched solar underside (m). */
const ROOF_CLEAR = 0.05;
/** Tower pit depth (m) — full dig to basement. */
export const EXCAVATE_DEPTH = 13;
export const EXCAVATE_DIAMETER = TOWER_SPEC.outerDiameter;


/** Kept for call-site compatibility; wall solidity reverted (future branch). */
export const WALL_COLLISION_GROUP = 1;

type CollisionMesh = import("@babylonjs/core").Mesh;

/** No-op for collision — walls are visual only until a future branch. */
function markWall(mesh: CollisionMesh): void {
  mesh.checkCollisions = false;
}

/** Floors/roofs/bridges — ground snap owns vertical; do not mesh-collide. */
function markWalkSurface(mesh: { checkCollisions: boolean }): void {
  mesh.checkCollisions = false;
}

/**
 * Onshape kit part (cad/onshape/Kits.fs) as a drop-in for a MeshBuilder
 * primitive — same origin/axes, so the caller's transforms stay unchanged.
 * Falls back to `make()` when CAD is off (?procedural=1) or the part is missing.
 */
function kitMesh(
  asset: CadAsset,
  part: string,
  name: string,
  make: () => Mesh,
): Mesh {
  return cadPart(asset, part, name) ?? make();
}

function mats(scene: Scene, bab: Bab) {
  const { StandardMaterial, Color3 } = bab;
  // spec is highlight strength, power is tightness. Matte plaster stays dull;
  // metal and the solar glass take a tighter glint so the sun reads on them.
  const mk = (
    name: string,
    r: number,
    g: number,
    b: number,
    spec = 0.04,
    power = 12,
    a = 1,
  ) => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = new Color3(r, g, b);
    m.specularColor = new Color3(spec, spec, spec);
    m.specularPower = power;
    if (a < 1) m.alpha = a;
    return m;
  };
  const out = {
    corten: mk("st-corten", 0.5, 0.27, 0.13, 0.05, 8),
    tube: mk("st-tube", 0.62, 0.64, 0.58, 0.32, 42),
    console: mk("st-console", 0.16, 0.18, 0.15, 0.1, 22),
    solar: mk("st-solar", 0.04, 0.07, 0.14, 0.5, 72),
    solarFrame: mk("st-solar-f", 0.4, 0.42, 0.44, 0.26, 36),
    wood: mk("st-wood", 0.42, 0.3, 0.16, 0.04, 8),
    dirt: mk("st-dirt", 0.34, 0.26, 0.16, 0.02, 4),
    soil: mk("st-soil", 0.3, 0.22, 0.13, 0.02, 4),
    crop: mk("st-crop", 0.26, 0.44, 0.18, 0.03, 8),
    shrub: mk("st-shrub", 0.2, 0.38, 0.16, 0.03, 8),
    canopy: mk("st-canopy", 0.16, 0.34, 0.14, 0.03, 8),
    trunk: mk("st-trunk", 0.32, 0.22, 0.12, 0.03, 6),
    wall: mk("st-wall", 0.8, 0.76, 0.68, 0.04, 8),
    glass: mk("st-glass", 0.62, 0.78, 0.86, 0.55, 64, 0.35),
    column: mk("st-col", 0.4, 0.4, 0.38, 0.16, 28),
    floor: mk("st-floor", 0.76, 0.73, 0.68, 0.05, 10),
    rail: mk("st-rail", 0.12, 0.12, 0.13, 0.38, 48),
    partition: mk("st-part", 0.34, 0.33, 0.32, 0.04, 10),
    door: mk("st-door", 0.42, 0.27, 0.14, 0.05, 10),
    furni: mk("st-furni", 0.9, 0.88, 0.84, 0.06, 14),
    seat: mk("st-seat", 0.42, 0.44, 0.46, 0.08, 16),
    facade: mk("st-facade", 0.84, 0.8, 0.72, 0.045, 12),
    labelBg: mk("st-label", 0.12, 0.14, 0.1, 0, 4),
  };
  out.glass.transparencyMode = 2;
  out.glass.backFaceCulling = false;
  out.glass.specularColor = new Color3(0.65, 0.7, 0.75);
  // Same plaster, drawn from both sides, for hand-built patches whose winding is not guaranteed.
  const floorTwoSided = out.floor.clone("st-floor-2s");
  floorTwoSided.backFaceCulling = false;
  // Leave these unfrozen. A frozen material skips the shadow-depth compile,
  // so the mesh is in the caster list and still draws no shadow.
  return { ...out, floorTwoSided };
}

function addLabel(
  scene: Scene,
  bab: Bab,
  root: TransformNode,
  text: string,
  y: number,
): void {
  const { MeshBuilder, StandardMaterial, Color3, DynamicTexture } = bab;
  if (!DynamicTexture) return;
  const plane = MeshBuilder.CreatePlane(
    `lbl-${text}`,
    { width: 6, height: 1.1 },
    scene,
  );
  plane.parent = root;
  plane.position.set(0, y, OUTER_R + 1.2);
  plane.billboardMode = 7;
  const tex = new DynamicTexture(
    `lbl-tex-${text}`,
    { width: 512, height: 96 },
    scene,
    false,
  );
  tex.drawText(text, null, 64, "bold 36px sans-serif", "#e8eedc", "#1a2014", true);
  const mat = new StandardMaterial(`lbl-mat-${text}`, scene);
  mat.diffuseTexture = tex;
  mat.emissiveColor = new Color3(0.4, 0.45, 0.35);
  mat.backFaceCulling = false;
  plane.material = mat;
}

function buildSolarPanel(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  pitched: boolean,
  offsetX = 0,
  offsetY?: number,
  /** Flat stage: console sits in the middle of the disc. */
  withConsole = false,
  withRim = true,
): void {
  const { MeshBuilder } = bab;
  const panel = MeshBuilder.CreateCylinder(
    "solar-disc",
    { height: 0.12, diameter: TOWER_SPEC.outerDiameter, tessellation: 48 },
    scene,
  );
  panel.material = m.solar;
  panel.parent = parent;
  const ang = pitched ? (POD.solarPitchDeg * Math.PI) / 180 : 0;
  const y =
    offsetY ??
    (pitched
      ? Math.sin(ang) * (TOWER_SPEC.outerDiameter / 4) + POD.tubeHeightAboveGrade
      : 0.09);
  panel.rotation.x = pitched ? -ang : 0;
  panel.position.set(offsetX, y, 0);

  if (withConsole && !pitched) {
    const consoleBox = MeshBuilder.CreateBox(
      "roof-console",
      { width: POD.consoleW, height: POD.consoleH, depth: POD.consoleD },
      scene,
    );
    consoleBox.material = m.console;
    consoleBox.parent = panel;
    consoleBox.position.set(0, 0.07 + POD.consoleH / 2, 0);
    markWall(consoleBox);
  }

  if (!withRim) return;
  // Rim as child of the disc so it stays coplanar (was rotating upright in world space).
  const rim = MeshBuilder.CreateTorus(
    "solar-rim",
    {
      diameter: TOWER_SPEC.outerDiameter - 0.2,
      thickness: 0.1,
      tessellation: 48,
    },
    scene,
  );
  rim.material = m.solarFrame;
  rim.parent = panel;
  // CreateTorus is already in XZ (Y up). Extra π/2 made a vertical hoop.
  rim.rotation.set(0, 0, 0);
  rim.position.set(0, 0.08, 0);
}

/** Vertical ISO container (length = up). Centered on Y. */
function buildVerticalContainer(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  bottomY: number,
  name = "container",
  /** Onshape kit part with the same 2.438×12.192×2.591 box. */
  cadKit?: readonly [CadAsset, string],
): import("@babylonjs/core").Mesh {
  const { MeshBuilder } = bab;
  const make = () =>
    MeshBuilder.CreateBox(
      name,
      {
        width: POD.width,
        height: POD.length,
        depth: POD.height,
      },
      scene,
    );
  const box = cadKit ? kitMesh(cadKit[0], cadKit[1], name, make) : make();
  box.material = m.corten;
  box.parent = parent;
  box.position.set(0, bottomY + POD.length / 2, 0);
  markWall(box);
  return box;
}

/**
 * 1 m Ø column from `bottomY` up to `topY`, console at grade (y≈0.55).
 */
function buildColumnWithConsole(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  bottomY: number,
  topY: number,
  /** Live pod only: Onshape "Live column" / "Live console" (column −1 → 2.4 m). */
  livePodKit = false,
): { tube: import("@babylonjs/core").Mesh; consoleBox: import("@babylonjs/core").Mesh } {
  const { MeshBuilder } = bab;
  const h = topY - bottomY;
  const makeTube = () =>
    MeshBuilder.CreateCylinder(
      "hatch-tube",
      { height: h, diameter: POD.tubeDiameter, tessellation: 20 },
      scene,
    );
  const tube = livePodKit
    ? kitMesh("live_pod_kit", "Live column", "hatch-tube", makeTube)
    : makeTube();
  tube.material = m.tube;
  tube.parent = parent;
  tube.position.set(0, bottomY + h / 2, 0);
  markWall(tube);

  const makeConsole = () =>
    MeshBuilder.CreateBox(
      "pod-console",
      { width: POD.consoleW, height: POD.consoleH, depth: POD.consoleD },
      scene,
    );
  const consoleBox = livePodKit
    ? kitMesh("live_pod_kit", "Live console", "pod-console", makeConsole)
    : makeConsole();
  consoleBox.material = m.console;
  consoleBox.parent = parent;
  consoleBox.position.set(POD.tubeDiameter * 0.55, POD.consoleH / 2, 0);
  markWall(consoleBox);
  return { tube, consoleBox };
}

/** Bridge deck top above stage grade (beam center 0.2 + half thickness). */
export const BRIDGE_DECK_TOP = 0.34;
export const BRIDGE_HALF_WIDTH = 0.75;
export const BRIDGE_OUTER_EXTRA = 2.8;

function buildBeamToColumn(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  shaftR: number,
  /** Inner end — wall face (rise) or near column (excavate). */
  innerR = POD.tubeDiameter * 0.6,
): void {
  const { MeshBuilder } = bab;
  const wood = m.wood;
  // Pitched roof (rotation.x = -pitch) lifts the +Z edge — bridge on that high side.
  const outerZ = shaftR + BRIDGE_OUTER_EXTRA; // past berm, outside the hole
  const innerZ = innerR;
  const span = outerZ - innerZ;
  const deckH = 0.28;
  const beam = MeshBuilder.CreateBox(
    "pit-beam",
    { width: BRIDGE_HALF_WIDTH * 2, height: deckH, depth: span },
    scene,
  );
  beam.material = wood;
  beam.parent = parent;
  // Top of deck at BRIDGE_DECK_TOP
  beam.position.set(0, BRIDGE_DECK_TOP - deckH / 2, (outerZ + innerZ) / 2);
  markWalkSurface(beam);
  for (const side of [-BRIDGE_HALF_WIDTH + 0.08, BRIDGE_HALF_WIDTH - 0.08] as const) {
    for (let i = 0; i < 5; i++) {
      const post = MeshBuilder.CreateBox(
        `beam-post-${side}-${i}`,
        { width: 0.08, height: 0.95, depth: 0.08 },
        scene,
      );
      post.material = wood;
      post.parent = parent;
      post.position.set(
        side,
        BRIDGE_DECK_TOP + 0.4,
        innerZ + (span * (i + 0.5)) / 5,
      );
    }
  }
}

/** Clear single-door width (m) — common German residential clear opening (~885 mm). */
export const DOOR_WIDTH = 0.885;
/** Bath door on the living separator — slightly wider clear opening. */
export const DOOR_WIDTH_BATH = 1.01;
/** Clear door height (m) — DIN-ish 1985 mm. */
export const DOOR_HEIGHT = 1.985;
/** Clear double-door / main entrance width (m) ≈ 2 × single. */
export const DOOR_WIDTH_DOUBLE = 1.77;
/** Facade window clear width (m) — typical German 1-flügel. */
export const WINDOW_WIDTH = 1.13;
/** Facade window clear height (m). */
export const WINDOW_HEIGHT = 1.40;
/** Sill above finished floor (m). */
export const WINDOW_SILL = 0.90;
/** Door swing: negative = away from corridor (into room). */
const OPEN_CORRIDOR = -1.2;
/** Door swing: positive = toward center / into living from balcony. */
const OPEN_FACADE = 1.2;

/** Pitched 15 m disc mounted on the column above grade. */
function mountPitchedSolarOnColumn(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  columnTopY: number,
): void {
  const ang = (POD.solarPitchDeg * Math.PI) / 180;
  // Keep disc clear of grade: hinge roughly at column top.
  const y = columnTopY + Math.sin(ang) * (TOWER_SPEC.outerDiameter / 4) * 0.35 + 0.4;
  buildSolarPanel(scene, bab, parent, m, true, 0, y);
}

/** Disc center Y — must match mountPitchedSolarOnColumn. */
function pitchedDiscCenterY(columnTopY: number): number {
  const ang = (POD.solarPitchDeg * Math.PI) / 180;
  return columnTopY + Math.sin(ang) * (TOWER_SPEC.outerDiameter / 4) * 0.35 + 0.4;
}

/**
 * Underside of the pitched solar disc at world plan (x,z).
 * Disc: rotation.x = -pitch (same angle). Mid-plane after Rx(-ang):
 *   Y = centerY + Z * tan(ang)   (+Z high)
 * Underside: step along −normal by halfT → − halfT * cos(ang) in Y.
 */
function pitchedRoofUndersideY(_x: number, z: number, columnTopY: number): number {
  const ang = (POD.solarPitchDeg * Math.PI) / 180;
  const halfT = 0.06; // half of disc height 0.12
  return pitchedDiscCenterY(columnTopY) + z * Math.tan(ang) - halfT * Math.cos(ang);
}

/**
 * Cylindrical shell from yBottom up to the pitched roof plane.
 * Samples underside at outer ribbon radius so the high outer edge cannot pierce.
 */
function buildPitchedWallInfill(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  wallR: number,
  yBottomFlat: number,
  columnTopY: number,
  name = "roof-infill",
  /** Stop the ribbon here where the roof is higher (a sill under the atrium glass). */
  yTopCap = Infinity,
): void {
  const { MeshBuilder, Vector3 } = bab;
  if (!Vector3) return;

  const tess = 64;
  const depth = 0.14;
  const ro = wallR + depth / 2;
  const ri = wallR - depth / 2;

  const outerPaths: InstanceType<NonNullable<Bab["Vector3"]>>[][] = [];
  const innerPaths: InstanceType<NonNullable<Bab["Vector3"]>>[][] = [];
  const capPaths: InstanceType<NonNullable<Bab["Vector3"]>>[][] = [];
  let any = false;

  for (let i = 0; i < tess; i++) {
    const a = (i / tess) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    // MUST sample at `ro` — outer path is further out and pierces first on ±Z
    const yTop = Math.min(
      yTopCap,
      pitchedRoofUndersideY(c * ro, s * ro, columnTopY) - ROOF_CLEAR,
    );
    // Low side: if roof cuts below facade band, start ribbon at roof (skip / zero-height)
    const yBot = Math.min(yBottomFlat, yTop - 0.05);
    if (yTop - yBot < 0.06) continue;
    any = true;
    outerPaths.push([
      new Vector3(c * ro, yBot, s * ro),
      new Vector3(c * ro, yTop, s * ro),
    ]);
    innerPaths.push([
      new Vector3(c * ri, yBot, s * ri),
      new Vector3(c * ri, yTop, s * ri),
    ]);
    capPaths.push([
      new Vector3(c * ri, yTop, s * ri),
      new Vector3(c * ro, yTop, s * ro),
    ]);
  }
  if (!any) return;

  const mk = (n: string, paths: InstanceType<NonNullable<Bab["Vector3"]>>[][], collide: boolean) => {
    const mesh = MeshBuilder.CreateRibbon(
      n,
      { pathArray: paths, closeArray: true, closePath: false, updatable: false },
      scene,
    );
    mesh.material = m.wall;
    mesh.parent = parent;
    if (collide) markWall(mesh);
    else mesh.checkCollisions = false;
  };
  mk(`${name}-outer`, outerPaths, true);
  mk(`${name}-inner`, innerPaths, true);
  mk(`${name}-cap`, capPaths, false);
}


/**
 * Live pod: vertical container buried 1 m (top at -1), column through grade,
 * console at grade; solar preview mounts on the column when powered.
 */
export function buildBuriedPod(
  scene: Scene,
  bab: Bab,
  groundY: number,
): {
  root: TransformNode;
  tube: import("@babylonjs/core").Mesh;
  consoleBox: import("@babylonjs/core").Mesh;
  solarPreview: import("@babylonjs/core").Mesh;
} {
  const { MeshBuilder, TransformNode } = bab;
  const m = mats(scene, bab);
  const root = new TransformNode("live-pod", scene);
  root.position.set(0, groundY, 0);

  const topY = -POD.buryDepth;
  const bottomY = topY - POD.length;
  buildVerticalContainer(scene, bab, root, m, bottomY, "live-container", [
    "live_pod_kit",
    "Live container",
  ]);

  const columnTop = POD.tubeHeightAboveGrade;
  const { tube, consoleBox } = buildColumnWithConsole(
    scene,
    bab,
    root,
    m,
    topY,
    columnTop,
    true,
  );

  const solarPreview = kitMesh("live_pod_kit", "Live solar disc", "live-solar", () =>
    MeshBuilder.CreateCylinder(
      "live-solar",
      { height: 0.12, diameter: TOWER_SPEC.outerDiameter, tessellation: 48 },
      scene,
    ),
  );
  solarPreview.material = m.solar;
  solarPreview.parent = root;
  solarPreview.isVisible = false;
  const ang = (POD.solarPitchDeg * Math.PI) / 180;
  solarPreview.rotation.x = -ang;
  solarPreview.position.set(
    0,
    columnTop + Math.sin(ang) * (TOWER_SPEC.outerDiameter / 4) * 0.35 + 0.4,
    0,
  );

  return { root, tube, consoleBox, solarPreview };
}

export function buildBerm(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  shaftR: number,
): void {
  const { MeshBuilder } = bab;
  // Horizontal spoil berm: ~2 m tube, sits on grade, outside the 15 m hole.
  const tube = 2.2;
  const berm = MeshBuilder.CreateTorus(
    "berm",
    {
      diameter: (shaftR + 1.6 + tube / 2) * 2,
      thickness: tube,
      tessellation: 48,
    },
    scene,
  );
  berm.material = m.dirt;
  berm.parent = parent;
  berm.rotation.set(0, 0, 0);
  berm.position.y = tube / 2 * 0.55; // rest on grade
  berm.scaling.y = 0.7; // slightly flattened mound, still ~1.5 m high
  markWall(berm);
}

/** Base excavate column top (roof just above grade on the column). */
const EXCAVATE_COLUMN_TOP = POD.tubeHeightAboveGrade + 1.2;

/**
 * Static pit: buried tech container, column, berm, pitched roof.
 */
function buildExcavateStage(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
): void {
  // Onshape stage_excavate: pod, column, console, pitched solar, bridge, berm.
  if (placeCadAssembly("stage_excavate", parent, m, { name: "cad-excavate" })) {
    return;
  }
  const floorY = -EXCAVATE_DEPTH;
  buildVerticalContainer(scene, bab, parent, m, floorY, "pit-container");
  const containerTop = floorY + POD.length;
  buildColumnWithConsole(scene, bab, parent, m, containerTop, EXCAVATE_COLUMN_TOP);
  buildBeamToColumn(scene, bab, parent, m, OUTER_R, POD.tubeDiameter * 0.6);
  buildBerm(scene, bab, parent, m, OUTER_R);
  mountPitchedSolarOnColumn(scene, bab, parent, m, EXCAVATE_COLUMN_TOP);
}

/** Basement storeys below grade, evenly dividing the pit depth. */
export const BASEMENT_STOREYS = 4;
const BASEMENT_H = EXCAVATE_DEPTH / BASEMENT_STOREYS;
/** Lift-shaft radius the basement slabs leave open around the buried container. */
const BASEMENT_CORE_R = 1.9;
/** Underside of basement slab j (0 = lowest, resting on the pit floor). */
function basementSlabY(j: number): number {
  return -EXCAVATE_DEPTH + j * BASEMENT_H;
}

/** Flat ring slab from y=-h/2..h/2 with explicit normals; draw with a two-sided material. */
function buildRingSlab(scene: Scene, name: string, rIn: number, rOut: number, h: number, segs = 48): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const quad = (pts: number[][], n: number[]) => {
    const base = positions.length / 3;
    for (const q of pts) {
      positions.push(...q);
      normals.push(...n);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const pt = (r: number, a: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const b = ((i + 1) / segs) * Math.PI * 2;
    const mid = (a + b) / 2;
    quad([pt(rIn, a, h / 2), pt(rOut, a, h / 2), pt(rOut, b, h / 2), pt(rIn, b, h / 2)], [0, 1, 0]);
    quad([pt(rIn, a, -h / 2), pt(rIn, b, -h / 2), pt(rOut, b, -h / 2), pt(rOut, a, -h / 2)], [0, -1, 0]);
    quad(
      [pt(rOut, a, -h / 2), pt(rOut, b, -h / 2), pt(rOut, b, h / 2), pt(rOut, a, h / 2)],
      [Math.cos(mid), 0, Math.sin(mid)],
    );
    quad(
      [pt(rIn, a, -h / 2), pt(rIn, a, h / 2), pt(rIn, b, h / 2), pt(rIn, b, -h / 2)],
      [-Math.cos(mid), 0, -Math.sin(mid)],
    );
  }
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

/**
 * Last stage: set out the ring, pitch the roof, dig and berm, pour the column,
 * slip the basement, then each floor as beams, rings, slab and a wall with
 * storey joints, its door and window openings left open. The finished shell
 * holds, then the loop repeats.
 */
const GANTRY_FLOORS = 3;
/** Build runs to ~80s; the rest is the finished shell sitting in the light. */
const GANTRY_LOOP_S = 100;
/** Outer shell thickness. The 2.5 m balcony zone is not solid wall. */
const OUTER_WALL_T = 0.4;

function buildGantryStage(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  ground: Mesh | null,
  pitX: number,
  pitZ: number,
  gradeY: number,
): void {
  const { MeshBuilder, TransformNode, StandardMaterial, Color3 } = bab;
  // Every part of this stage grows, swings or appears during the build loop.
  markAnimated(parent);
  const steel = new StandardMaterial("gantry-steel", scene);
  steel.diffuseColor = new Color3(0.82, 0.62, 0.12);
  steel.specularColor = new Color3(0.32, 0.26, 0.08);
  steel.specularPower = 40;

  const pitBottom = -EXCAVATE_DEPTH;
  const containerTop = pitBottom + POD.length;
  // Tall enough to reach the pitched roof, whose low rim sits above the gantry.
  const columnMeshH = GANTRY_FLOORS * FH + 14 - containerTop;
  const column = kitMesh("gantry_kit", "Build column", "build-column", () =>
    MeshBuilder.CreateCylinder(
      "build-column",
      { height: columnMeshH, diameter: POD.tubeDiameter, tessellation: 24 },
      scene,
    ),
  );
  column.material = m.column;
  column.parent = parent;
  column.isVisible = false;

  const berm = kitMesh("gantry_kit", "Build berm", "build-berm", () =>
    MeshBuilder.CreateTorus(
      "build-berm",
      {
        // Outside the carved bank so the ring is on uncut ground.
        diameter: (OUTER_R + 3.6) * 2,
        thickness: 2.2,
        tessellation: 40,
      },
      scene,
    ),
  );
  berm.material = m.dirt;
  berm.parent = parent;
  berm.scaling.x = 1;
  berm.scaling.z = 1;
  berm.isVisible = false;

  const container = buildVerticalContainer(
    scene,
    bab,
    parent,
    m,
    pitBottom,
    "tech-container",
    ["gantry_kit", "Tech container"],
  );
  container.isVisible = false;
  const tech = new StandardMaterial("tech-glow", scene);
  tech.diffuseColor = new Color3(0.15, 0.35, 0.32);
  tech.emissiveColor = new Color3(0.05, 0.22, 0.18);
  const door = kitMesh("gantry_kit", "Tech door", "tech-door", () =>
    MeshBuilder.CreateBox("tech-door", { width: 1.1, height: 2.1, depth: 0.06 }, scene),
  );
  door.material = m.console;
  door.parent = container;
  door.position.set(0, POD.length / 2 - 1.4, POD.height / 2 + 0.02);
  for (let rack = 0; rack < 3; rack++) {
    const cab = kitMesh("gantry_kit", "Tech rack", `tech-rack-${rack}`, () =>
      MeshBuilder.CreateBox(
        `tech-rack-${rack}`,
        { width: 0.55, height: 1.8, depth: 0.4 },
        scene,
      ),
    );
    cab.material = tech;
    cab.parent = container;
    cab.position.set(
      POD.width / 2 + 0.22,
      POD.length / 2 - 2.4,
      -0.7 + rack * 0.65,
    );
  }

  const slabH = 0.28;
  const wallBottom = slabH;
  const wallFullH = GANTRY_FLOORS * FH - slabH;
  const beamCount = 8;
  const ringCount = 5;
  const beamR0 = POD.tubeDiameter * 0.5 + 0.35;
  const beamR1 = OUTER_R - 0.35;
  const beamLen = beamR1 - beamR0;
  type FloorDeck = {
    beams: import("@babylonjs/core").Mesh[];
    rings: import("@babylonjs/core").Mesh[];
    ringR: number[];
    slab: import("@babylonjs/core").Mesh;
    /** Stage-local height of the slab's underside. */
    baseY: number;
    /** Beam inner end and length along the spoke. */
    r0: number;
    len: number;
  };
  /**
   * One deck: radial beams, concentric rings and a slab. Floors above grade use
   * the CAD kit slab with the column hole; basement decks start at the lift shaft
   * and use a plain ring slab. `r0` is where the beams begin.
   */
  const makeDeck = (tag: string, baseY: number, r0: number, basement: boolean): FloorDeck => {
    const y = baseY + slabH / 2;
    const len = beamR1 - r0;
    const beams: import("@babylonjs/core").Mesh[] = [];
    for (let b = 0; b < beamCount; b++) {
      const spoke = new TransformNode(`spoke-${tag}-${b}`, scene);
      spoke.parent = parent;
      spoke.position.y = y;
      spoke.rotation.y = (b / beamCount) * Math.PI * 2;
      const beam = kitMesh("gantry_kit", "Deck beam", `beam-${tag}-${b}`, () =>
        MeshBuilder.CreateCylinder(
          `beam-${tag}-${b}`,
          { height: beamLen, diameter: 0.34, tessellation: 10 },
          scene,
        ),
      );
      beam.material = m.floor;
      beam.parent = spoke;
      beam.rotation.z = Math.PI / 2;
      beam.position.x = r0 + len / 2;
      beam.isVisible = false;
      beams.push(beam);
    }
    const rings: import("@babylonjs/core").Mesh[] = [];
    const ringR: number[] = [];
    for (let r = 0; r < ringCount; r++) {
      const radius = r0 + ((r + 1) / ringCount) * len;
      const baked = beamR0 + ((r + 1) / ringCount) * beamLen;
      const ring = kitMesh("gantry_kit", `Deck ring ${r}`, `ring-${tag}-${r}`, () =>
        MeshBuilder.CreateTorus(
          `ring-${tag}-${r}`,
          { diameter: baked * 2, thickness: 0.36, tessellation: 36 },
          scene,
        ),
      );
      ring.material = m.floor;
      ring.parent = parent;
      ring.position.y = y;
      // Rings baked for the floors above are rescaled to this deck's radius.
      ring.scaling.x = radius / baked;
      ring.scaling.z = radius / baked;
      ring.isVisible = false;
      rings.push(ring);
      ringR.push(radius);
    }
    let slab: Mesh;
    if (basement) {
      slab = buildRingSlab(scene, `basement-slab-${tag}`, BASEMENT_CORE_R, OUTER_R - OUTER_WALL_T - 0.05, slabH);
      slab.material = m.floorTwoSided;
    } else {
      slab = kitMesh("gantry_kit", "Deck slab", `full-slab-${tag}`, () => {
        const disc = MeshBuilder.CreateCylinder(
          `full-slab-src-${tag}`,
          { height: slabH, diameter: OUTER_R * 2, tessellation: 48 },
          scene,
        );
        disc.isVisible = false;
        const hole = MeshBuilder.CreateCylinder(
          `full-slab-hole-${tag}`,
          { height: slabH + 0.2, diameter: POD.tubeDiameter + 0.4, tessellation: 24 },
          scene,
        );
        hole.isVisible = false;
        const csg = CSG.FromMesh(disc).subtract(CSG.FromMesh(hole)).toMesh(
          `full-slab-${tag}`,
          m.floor,
          scene,
        );
        disc.dispose();
        hole.dispose();
        return csg;
      });
      slab.material = m.floor;
    }
    slab.parent = parent;
    slab.position.y = y;
    slab.isVisible = false;
    return { beams, rings, ringR, slab, baseY, r0, len };
  };
  const decks: FloorDeck[] = [];
  for (let i = 0; i < GANTRY_FLOORS; i++) decks.push(makeDeck(`${i}`, i * FH, beamR0, false));
  // Basement storeys inside the pit, built bottom-up like the floors above.
  const bDecks: FloorDeck[] = [];
  for (let j = 0; j < BASEMENT_STOREYS; j++) {
    bDecks.push(makeDeck(`b${j}`, basementSlabY(j), BASEMENT_CORE_R + 0.2, true));
  }

  const shellOuterD = OUTER_R * 2;
  const shellInnerD = shellOuterD - OUTER_WALL_T * 2;
  /** Procedural fallback: CSG annulus (outer minus taller inner). */
  const csgRing = (
    name: string,
    h: number,
    od: number,
    hIn: number,
    id: number,
    mat: import("@babylonjs/core").Material,
  ): Mesh => {
    const o = MeshBuilder.CreateCylinder(`${name}-out`, { height: h, diameter: od, tessellation: 48 }, scene);
    const n = MeshBuilder.CreateCylinder(`${name}-in`, { height: hIn, diameter: id, tessellation: 40 }, scene);
    o.isVisible = false;
    n.isVisible = false;
    const r = CSG.FromMesh(o).subtract(CSG.FromMesh(n)).toMesh(name, mat, scene);
    o.dispose();
    n.dispose();
    return r;
  };
  // The rough shell goes up with its window and door openings already cut,
  // the same layout the finished floors get (facadeCuts), so nothing is walled
  // in and punched later. One merged mesh; the slip form reveals it with a clip
  // plane on its own material, so the openings never stretch while it rises.
  const shellR = OUTER_R - OUTER_WALL_T / 2;
  const shellOpenings: WallOpening[] = [];
  for (let i = 0; i < GANTRY_FLOORS; i++) {
    for (const e of facadeCuts(i, shellR)) {
      shellOpenings.push({
        a0: e.cut.a0,
        a1: e.cut.a1,
        h0: i * FH + e.cut.h0,
        h1: i * FH + e.cut.h1,
      });
    }
  }
  const slipMat = m.facade.clone("slip-facade");
  const slipClip = new Plane(0, 1, 0, -1e4);
  slipMat.clipPlane = slipClip;
  const shellPanels = buildPunchedCylinderWall(
    scene,
    bab,
    parent,
    slipMat,
    "slip-panel",
    shellR,
    wallBottom,
    GANTRY_FLOORS * FH,
    OUTER_WALL_T,
    shellOpenings,
  );
  // Panels sit in the stage's local space; merge unparented, then hang the result on the stage.
  for (const p of shellPanels) p.parent = null;
  const slipWall = Mesh.MergeMeshes(shellPanels, true, true) as Mesh;
  slipWall.name = "slip-wall";
  slipWall.material = slipMat;
  slipWall.parent = parent;
  slipWall.isVisible = false;
  slipWall.isPickable = false;
  slipWall.checkCollisions = false;
  let slipTop = wallBottom;
  /** Wall height shown, as a fraction of the full shell (0 hides it). */
  const setSlip = (t: number): void => {
    slipWall.isVisible = t > 0.02;
    slipTop = wallBottom + wallFullH * Math.min(1, Math.max(0, t));
  };

  const formH = 1.15;
  const slipForm = kitMesh("gantry_kit", "Slip form", "slip-form", () =>
    csgRing("slip-form", formH, shellOuterD + 0.16, formH + 0.3, shellInnerD - 0.12, steel),
  );
  slipForm.material = steel;
  slipForm.parent = parent;
  slipForm.isVisible = false;

  const baseH = EXCAVATE_DEPTH;
  const baseWall = kitMesh("gantry_kit", "Base wall", "base-wall", () =>
    csgRing("base-wall", baseH, shellOuterD, baseH + 0.4, shellInnerD, m.facade),
  );
  baseWall.material = m.facade;
  baseWall.parent = parent;
  baseWall.isVisible = false;
  // Same section as the slip form (procedural used identical dims).
  const baseForm = kitMesh("gantry_kit", "Slip form", "base-form", () =>
    csgRing("base-form", formH, shellOuterD + 0.16, formH + 0.3, shellInnerD - 0.12, steel),
  );
  baseForm.material = steel;
  baseForm.parent = parent;
  baseForm.isVisible = false;

  const gantry = new TransformNode("gantry", scene);
  gantry.parent = parent;
  const sleeve = kitMesh("gantry_kit", "Gantry sleeve", "gantry-sleeve", () =>
    MeshBuilder.CreateCylinder(
      "gantry-sleeve",
      { height: 1.5, diameter: POD.tubeDiameter + 0.45, tessellation: 20 },
      scene,
    ),
  );
  sleeve.material = steel;
  sleeve.parent = gantry;
  const boomLen = OUTER_R + 2;
  const boom = kitMesh("gantry_kit", "Gantry boom", "gantry-boom", () =>
    MeshBuilder.CreateBox("gantry-boom", { width: boomLen, height: 0.32, depth: 0.42 }, scene),
  );
  boom.material = steel;
  boom.parent = gantry;
  boom.position.x = boomLen / 2;
  const trolley = kitMesh("gantry_kit", "Gantry trolley", "gantry-trolley", () =>
    MeshBuilder.CreateBox("gantry-trolley", { width: 0.7, height: 0.38, depth: 0.55 }, scene),
  );
  trolley.material = m.column;
  trolley.parent = gantry;
  trolley.position.set(boomLen * 0.7, 0.28, 0);
  const cabin = kitMesh("gantry_kit", "Gantry cabin", "gantry-cabin", () =>
    MeshBuilder.CreateBox("gantry-cabin", { width: 1.1, height: 1.1, depth: 1.1 }, scene),
  );
  cabin.material = m.console;
  cabin.parent = gantry;
  cabin.position.set(-0.2, 0.9, 0.9);
  const slew = kitMesh("gantry_kit", "Gantry slew ring", "gantry-slew", () =>
    MeshBuilder.CreateTorus(
      "gantry-slew",
      { diameter: POD.tubeDiameter + 0.9, thickness: 0.18, tessellation: 20 },
      scene,
    ),
  );
  slew.material = steel;
  slew.parent = gantry;
  slew.position.y = -0.7;
  const counter = kitMesh("gantry_kit", "Gantry counterweight", "gantry-counter", () =>
    MeshBuilder.CreateBox("gantry-counter", { width: 1.6, height: 0.7, depth: 0.7 }, scene),
  );
  counter.material = m.column;
  counter.parent = gantry;
  counter.position.x = -1.5;
  const tool = new TransformNode("gantry-tool", scene);
  tool.parent = gantry;
  tool.position.x = boomLen;
  const hopper = kitMesh("gantry_kit", "Gantry hopper", "gantry-hopper", () =>
    MeshBuilder.CreateBox("gantry-hopper", { width: 0.9, height: 0.7, depth: 0.9 }, scene),
  );
  hopper.material = steel;
  hopper.parent = tool;
  const bucket = kitMesh("gantry_kit", "Gantry bucket", "gantry-bucket", () =>
    MeshBuilder.CreateBox("gantry-bucket", { width: 0.7, height: 0.45, depth: 1.1 }, scene),
  );
  bucket.material = m.corten;
  bucket.parent = tool;
  bucket.position.y = -0.7;
  const stream = kitMesh("gantry_kit", "Gantry stream", "gantry-stream", () =>
    MeshBuilder.CreateCylinder("gantry-stream", { height: 1.4, diameter: 0.12, tessellation: 8 }, scene),
  );
  stream.material = m.floor;
  stream.parent = tool;
  stream.position.y = -1.5;
  stream.isVisible = false;

  const roof = new TransformNode("build-roof", scene);
  roof.parent = parent;
  const roofR = TOWER_SPEC.outerDiameter / 2;
  const roofDisc = kitMesh("gantry_kit", "Gantry roof disc", "gantry-roof", () =>
    MeshBuilder.CreateCylinder(
      "gantry-roof",
      { height: 0.12, diameter: TOWER_SPEC.outerDiameter, tessellation: 48 },
      scene,
    ),
  );
  roofDisc.material = m.solar;
  roofDisc.parent = roof;

  // Setting-out: stakes and a chalk ring before the spoil covers them.
  const stakeMat = new StandardMaterial("stake", scene);
  stakeMat.diffuseColor = new Color3(0.72, 0.7, 0.62);
  stakeMat.specularColor = new Color3(0.04, 0.04, 0.04);
  const stakes: import("@babylonjs/core").Mesh[] = [];
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * Math.PI * 2;
    const stake = MeshBuilder.CreateCylinder(
      `stake-${k}`,
      { height: 1.15, diameter: 0.06, tessellation: 6 },
      scene,
    );
    stake.material = stakeMat;
    stake.parent = parent;
    stake.position.set(Math.cos(ang) * (OUTER_R + 1.5), 0.58, Math.sin(ang) * (OUTER_R + 1.5));
    stakes.push(stake);
  }
  const chalkMat = new StandardMaterial("chalk", scene);
  chalkMat.diffuseColor = new Color3(0.9, 0.9, 0.86);
  chalkMat.specularColor = new Color3(0.02, 0.02, 0.02);
  const chalk = MeshBuilder.CreateTorus(
    "chalk",
    { diameter: OUTER_R * 2, thickness: 0.05, tessellation: 56 },
    scene,
  );
  chalk.material = chalkMat;
  chalk.parent = parent;
  chalk.position.y = 0.05;

  // Spoil heaps around the berm, not just the torus.
  const heaps: import("@babylonjs/core").Mesh[] = [];
  for (let k = 0; k < 6; k++) {
    const ang = (k / 6) * Math.PI * 2 + 0.35;
    const heap = MeshBuilder.CreateSphere(
      `spoil-${k}`,
      { diameter: 2.3, segments: 6 },
      scene,
    );
    heap.material = m.dirt;
    heap.parent = parent;
    const r = OUTER_R + 3.3;
    heap.position.set(Math.cos(ang) * r, 0.2, Math.sin(ang) * r);
    heap.scaling.set(1.25, 0.2, 1);
    heap.isVisible = false;
    heaps.push(heap);
  }

  // Storey joints so the slip wall finishes as a building.
  const jointMat = new StandardMaterial("storey-joint", scene);
  jointMat.diffuseColor = new Color3(0.55, 0.52, 0.46);
  jointMat.specularColor = new Color3(0.04, 0.04, 0.04);
  const joints: import("@babylonjs/core").Mesh[] = [];
  for (let i = 1; i <= GANTRY_FLOORS; i++) {
    const joint = MeshBuilder.CreateTorus(
      `joint-${i}`,
      { diameter: shellOuterD + 0.1, thickness: 0.08, tessellation: 48 },
      scene,
    );
    joint.material = jointMat;
    joint.parent = parent;
    joint.position.y = i * FH;
    joint.isVisible = false;
    joints.push(joint);
  }
  // Hoist line. Cylinder is 1 m along Y; rotation.z aims that axis in the gantry XY plane.
  const cable = MeshBuilder.CreateCylinder(
    "gantry-cable",
    { height: 1, diameter: 0.035, tessellation: 6 },
    scene,
  );
  cable.material = m.column;
  cable.parent = gantry;
  cable.isVisible = false;

  const setGrowY = (
    mesh: import("@babylonjs/core").Mesh,
    bottom: number,
    fullH: number,
    t: number,
  ): void => {
    const shown = t > 0.02;
    mesh.isVisible = shown;
    if (!shown) return;
    const h = fullH * t;
    mesh.scaling.y = t;
    mesh.position.y = bottom + h / 2;
  };

  let pitFraction = -1;
  const setPit = (f: number): void => {
    if (!ground || Math.abs(f - pitFraction) < 1e-4) return;
    pitFraction = f;
    setTerrainPitFraction(ground, pitX, pitZ, OUTER_R, gradeY, EXCAVATE_DEPTH, f);
  };
  const pitMax = -0.03;
  // Backfill ring: soil between the tower wall and the pit edge, risen with the walls.
  const dirtTwoSided = m.dirt.clone("st-dirt-2s");
  dirtTwoSided.backFaceCulling = false;
  const fillRing = buildRingSlab(scene, "build-backfill", OUTER_R - 0.1, OUTER_R + 2.4, 1);
  fillRing.material = dirtTwoSided;
  fillRing.parent = parent;
  fillRing.isVisible = false;
  fillRing.isPickable = false;

  const B_BEAM = 0.8;
  const B_RING = 0.8;
  const B_SLAB = 0.8;
  const B_WALL = 1.4;
  const B_STEP = B_BEAM + B_RING + B_SLAB + B_WALL;
  const B_FILL = 1.2;
  const basementEnd = 26 + BASEMENT_STOREYS * B_STEP + B_FILL;
  const apply = (t: number): void => {
    const digEnd = 16;
    const colEnd = 26;
    let carriageY = 2.2;
    let detailWallTop = 0;
    let spin = t * 0.7;
    let dip = 0.15;
    let bermT = 0;
    let columnTop = containerTop;
    let pour = false;
    let trolleyX = boomLen * 0.55;

    const hideDeck = (deck: FloorDeck): void => {
      for (const beam of deck.beams) beam.isVisible = false;
      for (const ring of deck.rings) ring.isVisible = false;
      deck.slab.isVisible = false;
    };
    const hideAll = (): void => {
      for (const deck of decks) hideDeck(deck);
      for (const deck of bDecks) hideDeck(deck);
      fillRing.isVisible = false;
    };
    const setSlab = (deck: FloorDeck, u: number): void => {
      const slab = deck.slab;
      const shown = u > 0.02;
      slab.isVisible = shown;
      slab.scaling.x = shown ? u : 1;
      slab.scaling.z = shown ? u : 1;
    };
    const setBeams = (deck: FloorDeck, shown: number): void => {
      deck.beams.forEach((beam, b) => {
        const su = Math.min(1, Math.max(0, shown - b));
        beam.isVisible = su > 0.02;
        beam.scaling.y = (su * deck.len) / beamLen;
        beam.position.x = deck.r0 + (deck.len * su) / 2;
      });
    };
    const setRings = (deck: FloorDeck, shown: number): void => {
      const tubeR = 0.18;
      const base = deck.baseY + 0.02;
      deck.rings.forEach((ring, r) => {
        const su = Math.min(1, Math.max(0, shown - r));
        ring.isVisible = su > 0.02;
        ring.scaling.y = Math.max(su, 0.001);
        ring.position.y = base + tubeR * su;
      });
    };
    /** Backfill between the tower wall and the pit edge, risen to `level` (stage-local y). */
    const setFill = (level: number): void => {
      const h = level - pitBottom;
      fillRing.isVisible = h > 0.05;
      fillRing.scaling.y = Math.max(h, 0.001);
      fillRing.position.y = pitBottom + h / 2;
    };

    if (t < digEnd) {
      hideAll();
      setSlip(0);
      slipForm.isVisible = false;
      container.isVisible = true;
      container.position.y = pitBottom + POD.length / 2;
      const pitchEnd = digEnd * 0.45;
      const pitch = (POD.solarPitchDeg * Math.PI) / 180;
      if (t < pitchEnd) {
        const u = t / pitchEnd;
        const a = pitch * u;
        // Hinge on the low rim so the disc pitches up off the ground.
        roofDisc.rotation.x = -a;
        roofDisc.position.y = roofR * Math.sin(a) + 0.08;
        roofDisc.position.z = -roofR * (1 - Math.cos(a));
        roof.position.y = 0;
        bermT = 0;
        setGrowY(baseWall, pitBottom, baseH, 0);
        baseForm.isVisible = false;
        setPit(0);
        gantry.setEnabled(u > 0.55);
        carriageY = 0.4;
        trolleyX = boomLen;
        dip = 0.2;
        spin = 0.4;
      } else {
        const u = (t - pitchEnd) / (digEnd - pitchEnd);
        roofDisc.rotation.x = -pitch;
        roofDisc.position.y = roofR * Math.sin(pitch) + 0.08;
        roofDisc.position.z = -roofR * (1 - Math.cos(pitch));
        roof.position.y = u * 6;
        bermT = u;
        setGrowY(baseWall, pitBottom, baseH, 0);
        baseForm.isVisible = false;
        setPit(u);
        gantry.setEnabled(true);
        carriageY = 1.6 + u * 1.2;
        trolleyX = boomLen * 0.9;
        dip = 0.45;
        spin = t * 0.8;
      }
    } else if (t < colEnd) {
      hideAll();
      setSlip(0);
      slipForm.isVisible = false;
      setGrowY(baseWall, pitBottom, baseH, 0);
      baseForm.isVisible = false;
      container.isVisible = true;
      container.position.y = pitBottom + POD.length / 2;
      setPit(1);
      const u = (t - digEnd) / (colEnd - digEnd);
      bermT = 1;
      pour = true;
      columnTop = containerTop + (2.4 - containerTop) * u;
      carriageY = Math.max(2.2, columnTop + 1.4);
      dip = 0.08;
      spin = t * 0.5;
      trolleyX = 1.4;
    } else if (t < basementEnd) {
      // Basement: each storey gets its deck, then its wall goes up, then the soil
      // outside that wall is backfilled. The inside of the tower stays hollow.
      hideAll();
      setSlip(0);
      slipForm.isVisible = false;
      container.isVisible = true;
      container.position.y = pitBottom + POD.length / 2;
      setPit(1);
      bermT = 1;
      const s = t - colEnd;
      let wallTopB = pitBottom;
      let fillLevel = pitBottom;
      let forming = false;
      carriageY = 1.8;
      spin = t * 0.55;
      trolleyX = boomLen * 0.92;
      pour = false;
      dip = 0.08;
      columnTop = Math.max(columnTop, 2.4);
      for (let j = 0; j < BASEMENT_STOREYS; j++) {
        const deck = bDecks[j]!;
        const y0 = basementSlabY(j);
        const local = s - j * B_STEP;
        // Soil follows the wall: it rises once this storey's wall is complete.
        const v = Math.min(1, Math.max(0, (local - B_STEP) / B_FILL));
        if (v > 0) fillLevel = Math.max(fillLevel, y0 + BASEMENT_H * v);
        if (local < 0) continue;
        if (local >= B_STEP) {
          setBeams(deck, beamCount);
          setRings(deck, ringCount);
          setSlab(deck, 1);
          wallTopB = y0 + BASEMENT_H;
          continue;
        }
        carriageY = y0 + 1.65;
        wallTopB = y0;
        if (local < B_BEAM) {
          const u = local / B_BEAM;
          const shown = u * beamCount;
          setBeams(deck, shown);
          const idx = Math.min(beamCount - 1, Math.floor(shown));
          spin = (idx / beamCount) * Math.PI * 2;
          trolleyX = deck.r0 + deck.len * (shown - idx);
          pour = true;
          dip = 0.06;
        } else if (local < B_BEAM + B_RING) {
          const u = (local - B_BEAM) / B_RING;
          const shown = u * ringCount;
          setBeams(deck, beamCount);
          setRings(deck, shown);
          const idx = Math.min(ringCount - 1, Math.floor(shown));
          spin = u * ringCount * Math.PI * 2;
          trolleyX = deck.ringR[idx] ?? beamR1;
          pour = true;
          dip = 0.06;
        } else if (local < B_BEAM + B_RING + B_SLAB) {
          const u = (local - B_BEAM - B_RING) / B_SLAB;
          setBeams(deck, beamCount);
          setRings(deck, ringCount);
          setSlab(deck, u);
          spin = u * Math.PI * 2;
          trolleyX = deck.r0 + deck.len * u;
          pour = true;
          dip = 0.05;
        } else {
          setBeams(deck, beamCount);
          setRings(deck, ringCount);
          setSlab(deck, 1);
          const u = Math.min(1, (local - B_BEAM - B_RING - B_SLAB) / B_WALL);
          wallTopB = y0 + BASEMENT_H * u;
          forming = u > 0.02 && u < 0.995;
          pour = forming;
          dip = 0.05;
          spin = t * 0.5;
          trolleyX = boomLen * 0.88;
          carriageY = wallTopB + formH + 0.35;
        }
      }
      setGrowY(baseWall, pitBottom, baseH, (wallTopB - pitBottom) / baseH);
      baseForm.isVisible = forming;
      baseForm.position.y = wallTopB + formH / 2 - 0.08;
      setFill(Math.min(fillLevel, pitMax));
    } else {
      bermT = 1;
      container.isVisible = true;
      container.position.y = pitBottom + POD.length / 2;
      setPit(1);
      for (const deck of bDecks) {
        setBeams(deck, beamCount);
        setRings(deck, ringCount);
        setSlab(deck, 1);
      }
      setFill(pitMax);
      setGrowY(baseWall, pitBottom, baseH, 1);
      baseForm.isVisible = false;
      columnTop = 2.4;
      const after = t - basementEnd;
      const beamSpan = 3;
      const ringSpan = 3;
      const slabSpan = 2.5;
      const wallSpan = 4;
      const meshSpan = beamSpan + ringSpan;
      const step = meshSpan + slabSpan + wallSpan;
      let wallStoreys = 0;
      let wallU = 0;
      let posed = false;
      for (let i = 0; i < GANTRY_FLOORS; i++) {
        const local = after - i * step;
        if (local < 0) {
          hideDeck(decks[i]!);
          continue;
        }
        if (local >= step) {
          setBeams(decks[i]!, beamCount);
          setRings(decks[i]!, ringCount);
          setSlab(decks[i]!, 1);
          continue;
        }
        posed = true;
        columnTop = Math.max(columnTop, i * FH + slabH);
        carriageY = i * FH + 1.65;
        if (local < beamSpan) {
          const u = local / beamSpan;
          const shown = u * beamCount;
          setBeams(decks[i]!, shown);
          setRings(decks[i]!, 0);
          setSlab(decks[i]!, 0);
          const idx = Math.min(beamCount - 1, Math.floor(shown));
          spin = (idx / beamCount) * Math.PI * 2;
          trolleyX = beamR0 + beamLen * (shown - idx);
          pour = true;
          dip = 0.06;
          wallStoreys = i;
          wallU = 0;
        } else if (local < meshSpan) {
          const u = (local - beamSpan) / ringSpan;
          const shown = u * ringCount;
          setBeams(decks[i]!, beamCount);
          setRings(decks[i]!, shown);
          setSlab(decks[i]!, 0);
          const idx = Math.min(ringCount - 1, Math.floor(shown));
          spin = u * ringCount * Math.PI * 2;
          trolleyX = decks[i]!.ringR[idx] ?? beamR1;
          pour = true;
          dip = 0.06;
          wallStoreys = i;
          wallU = 0;
        } else if (local < meshSpan + slabSpan) {
          const u = (local - meshSpan) / slabSpan;
          setBeams(decks[i]!, beamCount);
          setRings(decks[i]!, ringCount);
          setSlab(decks[i]!, u);
          spin = u * Math.PI * 2;
          trolleyX = beamR0 + beamLen * u;
          pour = true;
          dip = 0.05;
          wallStoreys = i;
          wallU = 0;
        } else {
          setBeams(decks[i]!, beamCount);
          setRings(decks[i]!, ringCount);
          setSlab(decks[i]!, 1);
          const u = Math.min(1, (local - meshSpan - slabSpan) / wallSpan);
          wallStoreys = i;
          wallU = u;
          pour = u < 0.995;
          dip = 0.05;
          spin = t * 0.5;
          trolleyX = boomLen * 0.88;
          carriageY = 0;
        }
      }
      if (!posed && after >= GANTRY_FLOORS * step) {
        wallStoreys = GANTRY_FLOORS - 1;
        wallU = 1;
        carriageY = GANTRY_FLOORS * FH + 1.2;
        spin = 0.4;
        trolleyX = boomLen * 0.7;
      }
      const startTop = wallStoreys === 0 ? wallBottom : wallStoreys * FH;
      const endTop = (wallStoreys + 1) * FH;
      const wallTop = startTop + (endTop - startTop) * wallU;
      detailWallTop = wallTop;
      if (wallTop <= wallBottom + 0.02) {
        setSlip(0);
        slipForm.isVisible = false;
      } else {
        setSlip((wallTop - wallBottom) / wallFullH);
        slipForm.isVisible = true;
        slipForm.position.y = wallTop + formH / 2 - 0.1;
        if (wallU > 0) carriageY = wallTop + formH + 0.35;
      }
      if (wallU > 0) columnTop = Math.max(columnTop, wallTop);
    }

    const bermScale = bermT;
    berm.isVisible = bermT > 0.02;
    berm.scaling.y = bermScale;
    // Torus tube radius is 1.1. Keep the bottom on grade while the ring rises.
    berm.position.y = 1.1 * bermScale;
    gantry.position.y = carriageY;
    gantry.rotation.y = spin;
    tool.rotation.z = dip;
    trolley.position.x = trolleyX;
    stream.isVisible = pour;
    bucket.isVisible = t < digEnd;
    const settingOut = t < digEnd * 0.5;
    for (const stake of stakes) stake.isVisible = settingOut;
    chalk.isVisible = t < digEnd * 0.8 && bermT < 0.65;
    for (const heap of heaps) {
      heap.isVisible = bermT > 0.08;
      heap.scaling.y = 0.18 + 0.62 * bermT;
      heap.position.y = 0.15 + 0.45 * bermT;
    }
    for (const joint of joints) joint.isVisible = detailWallTop >= joint.position.y - 0.05;
    // Reveal the shell up to the slip form's top (world-space clip plane).
    slipClip.d = -(parent.getAbsolutePosition().y + slipTop);
    if (gantry.isEnabled()) {
      const ax = trolleyX;
      const ay = 0.22;
      const bx = boomLen + 0.28 * Math.sin(dip);
      const by = -0.25 * Math.cos(dip);
      const dx = bx - ax;
      const dy = by - ay;
      const span = Math.hypot(dx, dy);
      cable.isVisible = span > 0.2;
      cable.scaling.y = span;
      cable.position.set((ax + bx) / 2, (ay + by) / 2, 0);
      // +rotation.z swings +Y toward -X, so negate the heading from +Y to the span.
      cable.rotation.z = -Math.atan2(dx, dy);
    } else {
      cable.isVisible = false;
    }
    roof.setEnabled(true);
    if (t >= digEnd) {
      // Low rim of the pitched disc sits just above the local hinge.
      const lowRim = roofDisc.position.y - roofR * Math.sin(-roofDisc.rotation.x);
      const minLift = carriageY + 1.7 - lowRim;
      roof.position.y = Math.max(roof.position.y, minLift);
      const u = t >= colEnd ? 1 : (t - digEnd) / (colEnd - digEnd);
      const columnReach = containerTop + (roof.position.y + roofDisc.position.y - containerTop) * u;
      const colT = Math.max(0, Math.min(1, (columnReach - containerTop) / columnMeshH));
      setGrowY(column, containerTop, columnMeshH, colT);
    } else {
      setGrowY(column, containerTop, columnMeshH, 0);
    }
  };

  apply(0);
  let elapsed = 0;
  // `?debug` hook: park the loop at a given second to look at one phase.
  let seeking = false;
  parent.metadata = {
    ...(parent.metadata ?? {}),
    gantrySeek: (sec: number | null) => {
      seeking = sec !== null;
      if (sec !== null) {
        elapsed = sec;
        apply(sec);
      }
    },
  };
  const obs = scene.onBeforeRenderObservable.add(() => {
    if (seeking) return;
    const dt = Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
    elapsed = (elapsed + dt) % GANTRY_LOOP_S;
    apply(elapsed);
  });
  parent.onDisposeObservable.add(() => {
    scene.onBeforeRenderObservable.remove(obs);
  });
}


function buildSolidWallBand(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  name: string,
  wallR: number,
  y0: number,
  h: number,
): void {
  if (h <= 0.05) return;
  const { MeshBuilder } = bab;
  const wall = MeshBuilder.CreateCylinder(
    name,
    {
      height: h,
      diameter: wallR * 2,
      tessellation: 48,
      enclose: false,
    },
    scene,
  );
  wall.material = m.wall;
  wall.parent = parent;
  wall.position.y = y0 + h / 2;
  markWall(wall);
}


/** Arc panel on circular wall. Slight chord overlap so panels meet with no gaps. */
function placeArcPanel(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  name: string,
  material: ReturnType<typeof mats>["facade"],
  r: number,
  angA: number,
  angB: number,
  y0: number,
  h0: number,
  h1: number,
  depth: number,
  collide: boolean,
): Mesh | null {
  if (angB <= angA + 0.008) return null;
  const { MeshBuilder } = bab;
  const mid = (angA + angB) / 2;
  const chord = 2 * r * Math.sin((angB - angA) / 2);
  const h = h1 - h0;
  // Overlap neighbors so curved walls don't show hairline gaps
  const panel = MeshBuilder.CreateBox(
    name,
    { width: Math.max(chord * 1.01, 0.06), height: h, depth },
    scene,
  );
  panel.material = material;
  panel.parent = parent;
  panel.position.set(Math.cos(mid) * r, y0 + h0 + h / 2, Math.sin(mid) * r);
  panel.rotation.y = -mid + Math.PI / 2;
  if (collide) markWall(panel);
  else panel.checkCollisions = false;
  return panel;
}

/** Angular half-width for a chord of length `w` on radius `r`. */
function angHalf(r: number, w: number): number {
  return Math.atan2(w / 2, r);
}

/** Wall punch uses fixed radial segs — door cuts snap to those edges. */
const WALL_SEGS = 96;

function snapOpeningToWallSegs(a0: number, a1: number, segs = WALL_SEGS): { a0: number; a1: number } {
  const step = (Math.PI * 2) / segs;
  const i0 = Math.floor(a0 / step + 1e-9);
  const i1 = Math.ceil(a1 / step - 1e-9);
  return { a0: i0 * step, a1: Math.max(i0 + 1, i1) * step };
}

/** Snap inward (never widen) so a living punch cannot overshoot the tangent. */
function snapOpeningInward(a0: number, a1: number, segs = WALL_SEGS): { a0: number; a1: number } {
  const step = (Math.PI * 2) / segs;
  const i0 = Math.ceil(a0 / step - 1e-9);
  const i1 = Math.floor(a1 / step + 1e-9);
  return { a0: i0 * step, a1: Math.max(i0 + 1, i1) * step };
}

type WallOpening = {
  /** Half-open angular span [a0, a1) in rad — identical for punch and frame. */
  a0: number;
  a1: number;
  /** Height clear span relative to shell yBottom (world Y = yBottom + these). */
  h0: number;
  h1: number;
};

/**
 * One door cut: snapped angular span + height. Frame and punched hole MUST use this object.
 */
function makeDoorCut(
  wallR: number,
  midAng: number,
  clearWidthM: number,
  clearHeightM: number,
): WallOpening {
  const half = angHalf(wallR, clearWidthM);
  const snapped = snapOpeningToWallSegs(midAng - half, midAng + half);
  return { a0: snapped.a0, a1: snapped.a1, h0: 0, h1: clearHeightM };
}

/**
 * Window cut snapped to wall segs — same a0/a1 for punch and frame.
 * Fixed half-seg count from clearWidth so every window matches.
 */
function makeWindowCut(
  wallR: number,
  midAng: number,
  clearWidthM: number,
  sillM: number,
  clearHeightM: number,
): WallOpening {
  const half = angHalf(wallR, clearWidthM);
  const step = (Math.PI * 2) / WALL_SEGS;
  const halfSegs = Math.max(1, Math.round(half / step));
  const midI = Math.round(midAng / step);
  const a0 = (midI - halfSegs) * step;
  const a1 = (midI + halfSegs) * step;
  return { a0, a1, h0: sillM, h1: sillM + clearHeightM };
}

/** `n` equally spaced mid-angles on [a0, a1] (centers of equal facade slots). */
function equalFacadeMids(a0: number, a1: number, n: number): number[] {
  if (n <= 0 || a1 <= a0) return [];
  const mids: number[] = [];
  for (let i = 0; i < n; i++) {
    mids.push(a0 + ((i + 0.5) / n) * (a1 - a0));
  }
  return mids;
}

/**
 * Frame + glass in a facade window cutout. `angA`/`angB`/`sill`/`head` match the punch.
 */
function buildFacadeWindow(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  name: string,
  r: number,
  angA: number,
  angB: number,
  y0: number,
  sill: number,
  head: number,
  wallDepth: number,
): void {
  const { MeshBuilder } = bab;
  const mid = (angA + angB) / 2;
  const clearW = 2 * r * Math.sin((angB - angA) / 2);
  const thick = 0.06;
  const jambDepth = Math.max(wallDepth + 0.04, 0.12);
  const rot = -mid + Math.PI / 2;
  const tx = -Math.sin(mid);
  const tz = Math.cos(mid);
  const rx = Math.cos(mid);
  const rz = Math.sin(mid);
  const half = clearW / 2;
  const winH = head - sill;

  const place = (
    n: string,
    w: number,
    h: number,
    d: number,
    along: number,
    yMid: number,
    mat: ReturnType<typeof mats>["facade"],
    collide: boolean,
  ): void => {
    const box = MeshBuilder.CreateBox(n, { width: w, height: h, depth: d }, scene);
    box.material = mat;
    box.parent = parent;
    box.position.set(rx * r + tx * along, y0 + yMid, rz * r + tz * along);
    box.rotation.y = rot;
    if (collide) markWall(box);
    else box.checkCollisions = false;
  };

  place(`${name}-jamb-l`, thick, winH, jambDepth, -(half - thick / 2), sill + winH / 2, m.wall, true);
  place(`${name}-jamb-r`, thick, winH, jambDepth, half - thick / 2, sill + winH / 2, m.wall, true);
  place(`${name}-head`, clearW, thick, jambDepth, 0, head - thick / 2, m.wall, true);
  place(`${name}-sill`, clearW, 0.05, jambDepth + 0.02, 0, sill + 0.025, m.wall, true);
  // Mullion
  place(`${name}-mullion`, 0.04, winH - 0.08, 0.04, 0, sill + winH / 2, m.wall, false);
  const glassH = Math.max(0.2, winH - thick - 0.08);
  const glassW = Math.max(0.2, clearW - thick * 2 - 0.04);
  place(`${name}-glass`, glassW, glassH, 0.02, 0, sill + winH / 2, m.glass, false);
}

/** Half-open arc test: a in [a0, a1). */
function angInSpanHalfOpen(a: number, a0: number, a1: number): boolean {
  const tau = Math.PI * 2;
  const n = ((a % tau) + tau) % tau;
  const lo = ((a0 % tau) + tau) % tau;
  let hi = ((a1 % tau) + tau) % tau;
  if (Math.abs(a1 - a0) >= tau - 1e-9) return true;
  if (hi === lo) {
    // a1 was exactly one turn above a0 in raw form
    if (a1 > a0 + 1e-9) return true;
    return false;
  }
  if (hi < lo) return n >= lo || n < hi;
  return n >= lo && n < hi;
}

/**
 * Segment [s0,s1] is removed iff its midpoint lies in the half-open opening.
 * (Openings are snapped to seg edges, so this matches frame angles exactly —
 * inclusive edge tests used to steal an extra segment on each side.)
 */
function angSegHitsOpening(s0: number, s1: number, o0: number, o1: number): boolean {
  return angInSpanHalfOpen((s0 + s1) / 2, o0, o1);
}

/**
 * One continuous cylindrical shell with rectangular cutouts (doors/windows).
 * Fine radial tessellation — reads as a cylinder with holes, not wall "sections".
 */
function buildPunchedCylinderWall(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  material: ReturnType<typeof mats>["wall"],
  name: string,
  wallR: number,
  yBottom: number,
  yTopFlat: number,
  depth: number,
  openings: WallOpening[],
  ceilAt?: (x: number, z: number) => number,
): Mesh[] {
  const segs = WALL_SEGS;
  const panels: Mesh[] = [];
  const add = (p: Mesh | null): void => {
    if (p) panels.push(p);
  };
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const amid = (a0 + a1) / 2;
    let yTop = yTopFlat;
    if (ceilAt) {
      yTop = Math.min(yTop, ceilAt(Math.cos(amid) * wallR, Math.sin(amid) * wallR));
    }
    if (yTop <= yBottom + 0.05) continue;

    // Openings that overlap this radial segment (not mid-only — that left door wedges)
    const cuts: { h0: number; h1: number }[] = [];
    for (const op of openings) {
      if (!angSegHitsOpening(a0, a1, op.a0, op.a1)) continue;
      const lo = Math.max(0, op.h0);
      const hi = Math.min(yTop - yBottom, op.h1);
      if (hi > lo + 0.04) cuts.push({ h0: lo, h1: hi });
    }
    cuts.sort((u, v) => u.h0 - v.h0);
    const merged: { h0: number; h1: number }[] = [];
    for (const c of cuts) {
      const last = merged[merged.length - 1];
      if (last && c.h0 <= last.h1 + 0.02) last.h1 = Math.max(last.h1, c.h1);
      else merged.push({ ...c });
    }

    // Solid bands = [0, H] minus merged cuts
    const H = yTop - yBottom;
    let cursor = 0;
    let band = 0;
    for (const c of merged) {
      if (c.h0 > cursor + 0.04) {
        add(placeArcPanel(
          scene, bab, parent, `${name}-${i}-${band++}`, material,
          wallR, a0, a1, yBottom, cursor, c.h0, depth, true,
        ));
      }
      cursor = Math.max(cursor, c.h1);
    }
    if (H > cursor + 0.04) {
      add(placeArcPanel(
        scene, bab, parent, `${name}-${i}-${band}`, material,
        wallR, a0, a1, yBottom, cursor, H, depth, true,
      ));
    }
  }
  return panels;
}


/**
 * Door frame seated in a cylindrical wall cutout + hinged leaf.
 * `angA`/`angB` are the punched hole [angA, angB) — same values as WallOpening.
 * Outer jamb faces sit on those edges (jambs inside the hole).
 */
function buildHingedDoor(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  name: string,
  r: number,
  angA: number,
  angB: number,
  y0: number,
  doorH: number,
  wallDepth: number,
  /**
   * Swing angle (rad). Sign: **positive → toward center** (inward);
   * negative → toward outside (increasing r). Leaf hinged on the CCW jamb.
   */
  openRad: number,
  frameMat: ReturnType<typeof mats>["facade"],
): { clearA: number; clearB: number } {
  const { MeshBuilder, TransformNode } = bab;
  const mid = (angA + angB) / 2;
  const clearW = 2 * r * Math.sin((angB - angA) / 2);
  const thick = 0.07;
  const jambDepth = Math.max(wallDepth + 0.06, 0.14);
  const rot = -mid + Math.PI / 2;
  const tx = -Math.sin(mid);
  const tz = Math.cos(mid);
  const rx = Math.cos(mid);
  const rz = Math.sin(mid);
  const half = clearW / 2;

  const placeFrame = (
    n: string,
    w: number,
    h: number,
    d: number,
    along: number,
    yMid: number,
  ): void => {
    const box = MeshBuilder.CreateBox(n, { width: w, height: h, depth: d }, scene);
    box.material = frameMat;
    box.parent = parent;
    // Seat frame on the wall radius so it fills the cutout thickness
    box.position.set(rx * r + tx * along, y0 + yMid, rz * r + tz * along);
    box.rotation.y = rot;
    markWall(box);
  };

  // Jambs sit INSIDE the punched hole so outer faces meet the cut edges.
  const leafClear = Math.max(clearW - thick * 2, 0.35);
  placeFrame(`${name}-jamb-l`, thick, doorH, jambDepth, -(half - thick / 2), doorH / 2);
  placeFrame(`${name}-jamb-r`, thick, doorH, jambDepth, half - thick / 2, doorH / 2);
  placeFrame(`${name}-lintel`, clearW, thick, jambDepth, 0, doorH - thick / 2);
  placeFrame(`${name}-sill`, clearW, 0.05, jambDepth + 0.02, 0, 0.025);

  const hinge = new TransformNode(`${name}-hinge`, scene);
  hinge.parent = parent;
  const hingeAlong = -(half - thick - 0.01);
  hinge.position.set(rx * r + tx * hingeAlong, y0, rz * r + tz * hingeAlong);
  hinge.rotation.y = rot;

  const leafW = Math.max(leafClear - 0.02, 0.3);
  const leaf = MeshBuilder.CreateBox(
    `${name}-leaf`,
    { width: leafW, height: doorH - thick - 0.08, depth: 0.04 },
    scene,
  );
  leaf.material = m.door;
  leaf.parent = hinge;
  leaf.position.set(leafW / 2, doorH / 2, 0);
  markWalkSurface(leaf);
  hinge.rotation.y = rot + openRad;

  return { clearA: angA, clearB: angB };
}

/**
 * Double door (main entrance / french). Two leaves hinged on outer jambs, open inward.
 * Clear span matches the punched wall cutout.
 */
function buildDoubleHingedDoor(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  name: string,
  r: number,
  angA: number,
  angB: number,
  y0: number,
  doorH: number,
  wallDepth: number,
  openRad: number,
  frameMat: ReturnType<typeof mats>["facade"],
): { clearA: number; clearB: number } {
  const { MeshBuilder, TransformNode } = bab;
  const mid = (angA + angB) / 2;
  const clearW = 2 * r * Math.sin((angB - angA) / 2);
  const thick = 0.08;
  const jambDepth = Math.max(wallDepth + 0.06, 0.16);
  const rot = -mid + Math.PI / 2;
  const tx = -Math.sin(mid);
  const tz = Math.cos(mid);
  const rx = Math.cos(mid);
  const rz = Math.sin(mid);
  const half = clearW / 2;
  const gap = 0.02;
  const leafW = Math.max((clearW - thick * 2 - gap) / 2 - 0.01, 0.3);

  const placeFrame = (
    n: string,
    w: number,
    h: number,
    d: number,
    along: number,
    yMid: number,
  ): void => {
    const box = MeshBuilder.CreateBox(n, { width: w, height: h, depth: d }, scene);
    box.material = frameMat;
    box.parent = parent;
    box.position.set(rx * r + tx * along, y0 + yMid, rz * r + tz * along);
    box.rotation.y = rot;
    markWall(box);
  };

  placeFrame(`${name}-jamb-l`, thick, doorH, jambDepth, -(half - thick / 2), doorH / 2);
  placeFrame(`${name}-jamb-r`, thick, doorH, jambDepth, half - thick / 2, doorH / 2);
  placeFrame(`${name}-lintel`, clearW, thick, jambDepth, 0, doorH - thick / 2);
  placeFrame(`${name}-sill`, clearW, 0.06, jambDepth + 0.04, 0, 0.03);

  const makeLeaf = (side: -1 | 1, tag: string): void => {
    const hinge = new TransformNode(`${name}-hinge-${tag}`, scene);
    hinge.parent = parent;
    const hingeAlong = side * (half - thick - 0.01);
    hinge.position.set(rx * r + tx * hingeAlong, y0, rz * r + tz * hingeAlong);
    // Outer hinge: CW leaf swings opposite sign
    const swing = side < 0 ? openRad : -openRad;
    hinge.rotation.y = rot + swing;
    const leaf = MeshBuilder.CreateBox(
      `${name}-leaf-${tag}`,
      { width: leafW, height: doorH - 0.06, depth: 0.04 },
      scene,
    );
    leaf.material = m.door;
    leaf.parent = hinge;
    // Leaf grows toward center from hinge
    leaf.position.set(-side * (leafW / 2), doorH / 2, 0);
    markWalkSurface(leaf);
  };
  makeLeaf(-1, "l");
  makeLeaf(1, "r");

  return { clearA: angA, clearB: angB };
}

/**
 * Curved elevator door that slides into the cylindrical core wall (pocket open).
 * Leaf is an arc at wall radius; mostly hidden past the clear opening.
 */
function buildCurvedElevatorDoor(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  name: string,
  r: number,
  angA: number,
  angB: number,
  y0: number,
  doorH: number,
  wallDepth: number,
  frameMat: ReturnType<typeof mats>["facade"],
): void {
  const { MeshBuilder } = bab;
  const mid = (angA + angB) / 2;
  const clearW = 2 * r * Math.sin((angB - angA) / 2);
  const thick = 0.06;
  const jambDepth = Math.max(wallDepth + 0.04, 0.12);
  const rot = -mid + Math.PI / 2;
  const tx = -Math.sin(mid);
  const tz = Math.cos(mid);
  const rx = Math.cos(mid);
  const rz = Math.sin(mid);
  const half = clearW / 2;

  const placeFrame = (
    n: string,
    w: number,
    h: number,
    d: number,
    along: number,
    yMid: number,
  ): void => {
    const box = MeshBuilder.CreateBox(n, { width: w, height: h, depth: d }, scene);
    box.material = frameMat;
    box.parent = parent;
    box.position.set(rx * r + tx * along, y0 + yMid, rz * r + tz * along);
    box.rotation.y = rot;
    markWall(box);
  };

  placeFrame(`${name}-jamb-l`, thick, doorH, jambDepth, -(half - thick / 2), doorH / 2);
  placeFrame(`${name}-jamb-r`, thick, doorH, jambDepth, half - thick / 2, doorH / 2);
  placeFrame(`${name}-lintel`, clearW, thick, jambDepth, 0, doorH - thick / 2);
  placeFrame(`${name}-sill`, clearW, 0.04, jambDepth, 0, 0.02);

  // Curved leaf slid CCW into the wall pocket (mostly disappeared).
  const leafArc = (angB - angA) * 0.95;
  const peek = 0.04; // tiny lip still visible in the opening
  const leafA0 = angB - peek;
  const leafA1 = leafA0 + leafArc;
  const leafR = r + wallDepth * 0.2;
  const segs = 14;
  for (let i = 0; i < segs; i++) {
    const a0 = leafA0 + (i / segs) * (leafA1 - leafA0);
    const a1 = leafA0 + ((i + 1) / segs) * (leafA1 - leafA0);
    placeArcPanel(
      scene,
      bab,
      parent,
      `${name}-leaf-${i}`,
      m.door,
      leafR,
      a0,
      a1,
      y0,
      0.03,
      doorH - 0.03,
      0.035,
      false, // leaf — open AABB must not block doorway; jambs stay walls
    );
  }

  // Pocket recess mark on the receiving jamb side (reads as door track)
  const track = MeshBuilder.CreateBox(
    `${name}-track`,
    { width: 0.03, height: doorH - 0.08, depth: wallDepth + 0.02 },
    scene,
  );
  track.material = frameMat;
  track.parent = parent;
  const trackMid = (angB + leafA1) / 2;
  track.position.set(
    Math.cos(angB) * (r + wallDepth * 0.35),
    y0 + doorH / 2,
    Math.sin(angB) * (r + wallDepth * 0.35),
  );
  track.rotation.y = -angB + Math.PI / 2;
  track.checkCollisions = false;
  void trackMid;
}


/** True core-tangent endpoints from outer edge, leaning toward `towardAng`. */
function coreTangentEnds(
  edgeAng: number,
  towardAng: number,
  coreR: number,
  outerR: number,
): { px: number; pz: number; tx: number; tz: number; span: number; ux: number; uz: number; phi: number } {
  const dlt = Math.acos(Math.min(1, Math.max(-1, coreR / outerR)));
  const toMid = Math.atan2(Math.sin(towardAng - edgeAng), Math.cos(towardAng - edgeAng));
  // Lean AWAY from mid so walls do not cross at 90° bedroom width.
  const phi = edgeAng - Math.sign(toMid || 1) * dlt;
  const px = Math.cos(edgeAng) * outerR;
  const pz = Math.sin(edgeAng) * outerR;
  const tx = Math.cos(phi) * coreR;
  const tz = Math.sin(phi) * coreR;
  const span = Math.hypot(px - tx, pz - tz);
  const ux = span > 1e-6 ? (tx - px) / span : 0;
  const uz = span > 1e-6 ? (tz - pz) / span : 0;
  return { px, pz, tx, tz, span, ux, uz, phi };
}

function sampleSegHeight(
  px: number,
  pz: number,
  tx: number,
  tz: number,
  y0: number,
  fallbackH: number,
  ceilAt?: (x: number, z: number) => number,
): number {
  if (!ceilAt) return fallbackH;
  let minTop = Infinity;
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    const yy = ceilAt(px + (tx - px) * t, pz + (tz - pz) * t);
    if (yy < minTop) minTop = yy;
  }
  return Math.max(fallbackH * 0.5, minTop - y0);
}

function sAtRadius(
  px: number,
  pz: number,
  ux: number,
  uz: number,
  span: number,
  targetR: number,
): number {
  let bestS = span * 0.5;
  let bestErr = Infinity;
  for (let k = 0; k <= 40; k++) {
    const s = (k / 40) * span;
    const err = Math.abs(Math.hypot(px + ux * s, pz + uz * s) - targetR);
    if (err < bestErr) {
      bestErr = err;
      bestS = s;
    }
  }
  return bestS;
}

/** Angle on the inner ring where an outer→core tangent crosses `innerR`. */
function tangentInnerAng(
  edgeAng: number,
  towardAng: number,
  coreR: number,
  innerR: number,
  outerR: number,
): number {
  const { px, pz, span, ux, uz } = coreTangentEnds(edgeAng, towardAng, coreR, outerR);
  const s = sAtRadius(px, pz, ux, uz, span, innerR);
  return Math.atan2(pz + uz * s, px + ux * s);
}

/** 2D intersection of lines (a0→a1) and (b0→b1); null if parallel. */
function lineIntersect2(
  a0x: number, a0z: number, a1x: number, a1z: number,
  b0x: number, b0z: number, b1x: number, b1z: number,
): { x: number; z: number } | null {
  const den = (a0x - a1x) * (b0z - b1z) - (a0z - a1z) * (b0x - b1x);
  if (Math.abs(den) < 1e-12) return null;
  const t = ((a0x - b0x) * (b0z - b1z) - (a0z - b0z) * (b0x - b1x)) / den;
  return { x: a0x + t * (a1x - a0x), z: a0z + t * (a1z - a0z) };
}

/**
 * Straight wall on the INNER-cylinder tangent facing `towardAng` (bedroom|bath).
 * Spans between intersections with the two side lean-away tangents; kisses innerR.
 */
function buildFacingInnerTangentWall(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  material: ReturnType<typeof mats>["partition"],
  name: string,
  edgeA: number,
  edgeB: number,
  towardAng: number,
  coreR: number,
  innerR: number,
  outerR: number,
  y0: number,
  height: number,
  thick: number,
  ceilAt?: (x: number, z: number) => number,
): void {
  const { MeshBuilder, TransformNode } = bab;
  // Side walls still run outer→core; the facing wall is tangent to the inner cylinder.
  const A = coreTangentEnds(edgeA, towardAng, coreR, outerR);
  const B = coreTangentEnds(edgeB, towardAng, coreR, outerR);
  const cx = Math.cos(towardAng) * innerR;
  const cz = Math.sin(towardAng) * innerR;
  const dx = -Math.sin(towardAng);
  const dz = Math.cos(towardAng);
  const hitA = lineIntersect2(A.px, A.pz, A.tx, A.tz, cx - dx * 20, cz - dz * 20, cx + dx * 20, cz + dz * 20);
  const hitB = lineIntersect2(B.px, B.pz, B.tx, B.tz, cx - dx * 20, cz - dz * 20, cx + dx * 20, cz + dz * 20);
  if (!hitA || !hitB) return;
  const span = Math.hypot(hitB.x - hitA.x, hitB.z - hitA.z);
  if (span < 0.2) return;
  const ux = (hitB.x - hitA.x) / span;
  const uz = (hitB.z - hitA.z) / span;
  const h = sampleSegHeight(hitA.x, hitA.z, hitB.x, hitB.z, y0, height, ceilAt);
  const pad = 0.03;
  const root = new TransformNode(name, scene);
  root.parent = parent;
  root.position.set(hitA.x - ux * pad, y0, hitA.z - uz * pad);
  root.rotation.y = Math.atan2(ux, uz);
  const wall = MeshBuilder.CreateBox(
    `${name}-mesh`,
    { width: thick, height: h, depth: span + pad * 2 },
    scene,
  );
  wall.material = material;
  wall.parent = root;
  wall.position.set(0, h / 2, (span + pad * 2) / 2);
  markWall(wall);
}



/**
 * Solid outer→core true tangent (lean away / non-crossing). Local frame: outer flush, +Z toward core, kiss past contact.
 */
function buildCoreTangentWall(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  material: ReturnType<typeof mats>["partition"],
  name: string,
  edgeAng: number,
  towardAng: number,
  coreR: number,
  outerR: number,
  y0: number,
  height: number,
  thick: number,
  ceilAt?: (x: number, z: number) => number,
): void {
  const { MeshBuilder, TransformNode } = bab;
  const { px, pz, tx, tz, span, ux, uz } = coreTangentEnds(edgeAng, towardAng, coreR, outerR);
  if (span < 0.2) return;
  const kiss = 0.025;
  const h = sampleSegHeight(px, pz, tx, tz, y0, height, ceilAt);
  const root = new TransformNode(name, scene);
  root.parent = parent;
  root.position.set(px, y0, pz);
  root.rotation.y = Math.atan2(ux, uz);
  const wall = MeshBuilder.CreateBox(
    `${name}-mesh`,
    { width: thick, height: h, depth: span + kiss },
    scene,
  );
  wall.material = material;
  wall.parent = root;
  wall.position.set(0, h / 2, (span + kiss) / 2);
  markWall(wall);
}

/**
 * Living|bedroom separator on the toward-mid tangent at bedroom.a1:
 * one coplanar local-frame wall with bath + bedroom door cutouts.
 */
function buildLivingBedroomSeparator(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  floorIndex: number,
  edgeAng: number,
  towardAng: number,
  coreR: number,
  innerR: number,
  outerR: number,
  y0: number,
  wallH: number,
  thick: number,
  doorH: number,
  ceilAt?: (x: number, z: number) => number,
): void {
  const { MeshBuilder, TransformNode } = bab;
  const { px, pz, tx, tz, span, ux, uz } = coreTangentEnds(edgeAng, towardAng, coreR, outerR);
  if (span < 0.5) return;
  const kiss = 0.025;
  const h = sampleSegHeight(px, pz, tx, tz, y0, wallH, ceilAt);
  const root = new TransformNode(`sep-${floorIndex}`, scene);
  root.parent = parent;
  root.position.set(px, y0, pz);
  root.rotation.y = Math.atan2(ux, uz);

  const slab = (name: string, z0: number, z1: number, yBot: number, yTop: number): void => {
    if (z1 <= z0 + 0.02 || yTop <= yBot + 0.02) return;
    const box = MeshBuilder.CreateBox(
      name,
      { width: thick, height: yTop - yBot, depth: z1 - z0 },
      scene,
    );
    box.material = m.partition;
    box.parent = root;
    box.position.set(0, (yBot + yTop) / 2, (z0 + z1) / 2);
    markWall(box);
  };

  // Bedroom stretch = outer → inner-cylinder facing tangent; bath = that → core.
  const ca = Math.cos(towardAng);
  const sa = Math.sin(towardAng);
  const denom = ca * ux + sa * uz;
  const sFace =
    Math.abs(denom) > 1e-8
      ? (innerR - (ca * px + sa * pz)) / denom
      : span * 0.35;
  const sFaceClamped = Math.min(Math.max(sFace, DOOR_WIDTH + 0.2), span - DOOR_WIDTH - 0.2);
  const half = DOOR_WIDTH / 2;
  // Local +X after root rot is (uz, -ux); faces the room wedge when roomSign.
  const roomSign = Math.sign(uz * ca + -ux * sa) || 1;
  // From living looking into the rooms: right along the wall is −roomSign · (+s).
  const alongRight = -roomSign;
  const halfBath = DOOR_WIDTH_BATH / 2;
  // Bath door mid-bath stretch, then 1 m to the right (from living).
  let sBath = Math.min(
    span - halfBath - 0.08,
    Math.max(sFaceClamped + halfBath + 0.1, (sFaceClamped + span) * 0.5),
  );
  sBath = Math.min(
    span - halfBath - 0.08,
    Math.max(sFaceClamped + halfBath + 0.1, sBath + alongRight * 1.0),
  );
  // Bedroom door centered on the bedroom wall section
  const sBed = Math.max(half + 0.06, sFaceClamped * 0.5);
  const gaps: { s: number; tag: string; halfW: number; hingeRight: boolean }[] = [
    { s: sBath, tag: "bath", halfW: halfBath, hingeRight: true },
    { s: sBed, tag: "bed", halfW: half, hingeRight: false },
  ];
  gaps.sort((a, b) => a.s - b.s);

  let zCur = 0;
  let panel = 0;
  for (const g of gaps) {
    const g0 = Math.max(0, g.s - g.halfW);
    const g1 = Math.min(span, g.s + g.halfW);
    slab(`sep-${floorIndex}-p${panel++}`, zCur, g0, 0, h);
    slab(`sep-${floorIndex}-head-${g.tag}`, g0, g1, doorH, h);

    const jambT = 0.06;
    const jambD = Math.max(thick + 0.02, 0.1);
    const mkFrame = (
      name: string,
      zMid: number,
      yMid: number,
      w: number,
      hh: number,
      d: number,
    ): void => {
      const box = MeshBuilder.CreateBox(name, { width: w, height: hh, depth: d }, scene);
      box.material = m.partition;
      box.parent = root;
      box.position.set(0, yMid, zMid);
      markWall(box);
    };
    mkFrame(`sep-${g.tag}-jamb-l-${floorIndex}`, g0 + jambT / 2, doorH / 2, jambD, doorH, jambT);
    mkFrame(`sep-${g.tag}-jamb-r-${floorIndex}`, g1 - jambT / 2, doorH / 2, jambD, doorH, jambT);
    mkFrame(
      `sep-${g.tag}-lintel-${floorIndex}`,
      (g0 + g1) / 2,
      doorH + jambT / 2,
      jambD,
      jambT,
      Math.max(0.1, g1 - g0 - 0.02),
    );

    // Hinge on living face; swing into the room. Bath: hinge on the right jamb.
    const hinge = new TransformNode(`sep-${g.tag}-hinge-${floorIndex}`, scene);
    hinge.parent = root;
    hinge.position.set(-roomSign * (thick / 2 + 0.01), 0, 0);
    const leafW = g.halfW * 2 - 0.04;
    const hingeAtHighS = g.hingeRight ? alongRight > 0 : false;
    hinge.position.z = g.hingeRight
      ? hingeAtHighS
        ? g1 - 0.02
        : g0 + 0.02
      : g0 + 0.02;
    // Bath swings inward, but short of the core; bedroom into the bedroom.
    const openRad = g.tag === "bath" ? 0.75 : 1.2; // bath ~43°, bedroom ~69°
    hinge.rotation.y = (g.tag === "bath" ? -roomSign : roomSign) * openRad;
    const leaf = MeshBuilder.CreateBox(
      `sep-${g.tag}-leaf-${floorIndex}`,
      { width: 0.04, height: doorH - 0.08, depth: leafW },
      scene,
    );
    leaf.material = m.door;
    leaf.parent = hinge;
    leaf.position.set(
      0,
      doorH / 2,
      g.hingeRight && hingeAtHighS ? -leafW / 2 : leafW / 2,
    );
    markWalkSurface(leaf);

    zCur = g1;
  }
  slab(`sep-${floorIndex}-p${panel}`, zCur, span + kiss, 0, h);
}



/** 1 m cartesian grid on a circular floor (clipped to radius). One mesh, not one per line. */
function buildFloorMeterGrid(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  name: string,
  yTop: number,
  radius: number,
): void {
  const { MeshBuilder, Color3, Vector3 } = bab;
  if (!Vector3) return;
  const y = yTop + 0.012;
  const color = new Color3(0.4, 0.4, 0.38);
  const r2 = radius * radius;
  const lim = Math.floor(radius - 0.02);
  const lines: InstanceType<typeof Vector3>[][] = [];
  for (let i = -lim; i <= lim; i++) {
    const extent = Math.sqrt(Math.max(0, r2 - i * i));
    if (extent < 0.08) continue;
    lines.push(
      [new Vector3(i, y, -extent), new Vector3(i, y, extent)],
      [new Vector3(-extent, y, i), new Vector3(extent, y, i)],
    );
  }
  if (lines.length === 0) return;
  const grid = MeshBuilder.CreateLineSystem(name, { lines, useVertexAlpha: false }, scene);
  grid.color = color;
  grid.parent = parent;
  grid.isPickable = false;
}

/** Nested floor plan: outer Ø15, inner Ø6.5, elevator core Ø3 (m). */
const CORE_D = 3;
const INNER_WALL_D = 6.5; // corridor ≈1.75 m clear; rooms ≈4.25 m deep
const OUTER_WALL_D = TOWER_SPEC.innerDiameter; // 15
const FACADE_R = OUTER_WALL_D / 2; // 7.5

/** Exterior wrap stair: +1 = CCW ascending; keep forever. */
const STAIR_HAND = 1;
const ENTRANCE_ROT_PER_FLOOR = Math.PI / 4; // 45° — longer run, gentler pitch
function floorYaw(floorIndex: number): number {
  return STAIR_HAND * floorIndex * ENTRANCE_ROT_PER_FLOOR;
}
const STAIR_R = OUTER_R - 0.55; // balcony centerline (~9.45)
const LANDING_CLEAR_W = 2.2; // door-front clear on continuous slab (landing = slab)
const RISER = FH / 24; // 24 × ~0.146 = 3.5 — less steep than 20×0.175
const SLAB_H = 0.22;
const TREAD_RADIAL = 1.1;
/** Half-angle of slab stair cut (4× tread-band) — 2× longer again along the arc. */
const STAIR_CUT_HALF = 4 * Math.atan2(TREAD_RADIAL * 0.5, STAIR_R); // 2× longer again

/** Stair / balcony rail — shared so flight, gate, and balcony joints line up. */
const RAIL_H = 1.1;
const RAIL_R_OUT = OUTER_R; // slab lip — was OUTER_R - 0.2 (looked ~20 cm inset)
const RAIL_R_IN = STAIR_R - TREAD_RADIAL / 2 - 0.05;
const RAIL_POST = 0.04;
const RAIL_TOP = 0.05;
function gateHalfAng(): number {
  return Math.atan2(LANDING_CLEAR_W / 2, RAIL_R_OUT);
}

/** Shared flight geometry for buildFlight + walkSurfaceY (local slabTop; walk adds gy). */
function flightAngles(floorIndex: number): {
  mainAng: number;
  clear: number;
  startAng: number;
  endAng: number;
  nRisers: number;
  dAng: number;
  slabTop: number;
} {
  const mainAng = Math.PI / 2 + floorYaw(floorIndex);
  const clear = gateHalfAng();
  const startAng = mainAng + STAIR_HAND * clear;
  const endAng = mainAng + STAIR_HAND * ENTRANCE_ROT_PER_FLOOR - STAIR_HAND * clear;
  const nRisers = Math.round(FH / RISER);
  const dAng = (endAng - startAng) / nRisers;
  const slabTop = floorIndex * FH + SLAB_H;
  return { mainAng, clear, startAng, endAng, nRisers, dAng, slabTop };
}

function angOnFlightSpan(ang: number, startAng: number, endAng: number): boolean {
  const fromStart = angNormDiff(ang, startAng);
  const span = angNormDiff(endAng, startAng);
  if (Math.abs(span) < 1e-6) return false;
  return span > 0
    ? fromStart >= -0.02 && fromStart <= span + 0.02
    : fromStart <= 0.02 && fromStart >= span - 0.02;
}

function angNormDiff(a: number, b: number): number {
  return Math.atan2(Math.sin(a - b), Math.cos(a - b));
}

type RoomDef = {
  a0: number;
  a1: number;
  slices: 1 | 2;
  kind: "large" | "small";
  role: "living" | "bedroom" | "small";
};

/** Room wedges of one floor (bedroom left of living, four smalls). Depends on yaw only. */
function floorRooms(yaw: number): {
  rooms: RoomDef[];
  bedA0: number;
  bedA1: number;
  bedAmid: number;
  innerA0: number;
  innerA1: number;
  firstSmallA0: number;
  lastSmallA1: number;
} {
  const coreR = CORE_D / 2;
  const innerR = INNER_WALL_D / 2;
  const outerR = OUTER_WALL_D / 2;
  const slice = Math.PI / 4;
  const bedA0 = -Math.PI / 4 + yaw;
  const bedA1 = Math.PI / 4 + yaw;
  const bedAmid = yaw; // bedroom mid (baseline +X)
  const innerA0 = tangentInnerAng(bedA0, bedAmid, coreR, innerR, outerR);
  const innerA1 = tangentInnerAng(bedA1, bedAmid, coreR, innerR, outerR);
  // Four smalls, 45° each, packed so last small's far edge meets the a0 tangent at innerR
  // (clockwise of the old 315° end). Living fills bedA1 → first small.
  const smallW = slice;
  let firstSmallA0 = innerA0 - 4 * smallW;
  if (firstSmallA0 < bedA1) firstSmallA0 += Math.PI * 2; // keep CCW living span
  const lastSmallA1 = firstSmallA0 + 4 * smallW;
  const rooms: RoomDef[] = [
    { a0: bedA0, a1: bedA1, slices: 2, kind: "large", role: "bedroom" },
    { a0: bedA1, a1: firstSmallA0, slices: 2, kind: "large", role: "living" },
  ];
  for (let k = 0; k < 4; k++) {
    const a0 = firstSmallA0 + k * smallW;
    rooms.push({ a0, a1: a0 + smallW, slices: 1, kind: "small", role: "small" });
  }
  return { rooms, bedA0, bedA1, bedAmid, innerA0, innerA1, firstSmallA0, lastSmallA1 };
}

type FacadeCut = {
  room: number;
  kind: "main" | "door" | "win";
  /** Heights are relative to the floor's interior level. */
  cut: WallOpening;
};

/**
 * Every door and window opening of one floor's outer facade, as angular spans
 * and heights. `r` only sets how wide a metre is in angle, so the same layout
 * can be cut into a wall of another radius (the gantry's rough shell).
 * The finished floor and the rough build both use this.
 */
function facadeCuts(
  floorIndex: number,
  r: number,
  y0 = 0,
  ceilAt?: (x: number, z: number) => number,
): FacadeCut[] {
  const yaw = floorYaw(floorIndex);
  const mainAng = Math.PI / 2 + yaw;
  const { rooms } = floorRooms(yaw);
  const out: FacadeCut[] = [];
  for (let i = 0; i < rooms.length; i++) {
    const room = rooms[i]!;
    const isLiving = room.role === "living";
    const isBedroom = room.role === "bedroom";
    const nWin = isLiving || isBedroom ? 3 : 2;
    const slots = equalFacadeMids(room.a0, room.a1, nWin + 1);
    const preferDoor = isLiving ? mainAng : (room.a0 + room.a1) / 2;
    let doorIdx = 0;
    let best = Infinity;
    for (let s = 0; s < slots.length; s++) {
      const d = Math.abs(angNormDiff(slots[s]!, preferDoor));
      if (d < best) {
        best = d;
        doorIdx = s;
      }
    }
    const doorMid = slots[doorIdx]!;
    if (isLiving) {
      out.push({
        room: i,
        kind: "main",
        cut: makeDoorCut(r, mainAng, DOOR_WIDTH_DOUBLE, DOOR_HEIGHT),
      });
    } else {
      out.push({
        room: i,
        kind: "door",
        cut: makeDoorCut(r, doorMid, DOOR_WIDTH, DOOR_HEIGHT),
      });
    }
    for (let s = 0; s < slots.length; s++) {
      if (s === doorIdx) continue;
      let slot = slots[s]!;
      // Don't overlap living main door cut
      if (isLiving && Math.abs(angNormDiff(slot, mainAng)) < angHalf(r, DOOR_WIDTH_DOUBLE) + 0.05) {
        slot = mainAng + (angNormDiff(slot, mainAng) >= 0 ? 1 : -1) * (angHalf(r, DOOR_WIDTH_DOUBLE) + 0.14);
      }
      const sill = WINDOW_SILL;
      let head = WINDOW_SILL + WINDOW_HEIGHT;
      if (ceilAt) {
        const clear = ceilAt(Math.cos(slot) * r, Math.sin(slot) * r) - y0;
        if (clear < 1.2) continue; // pitched roof too low — skip
        if (clear < head + 0.08) head = Math.max(sill + 0.5, clear - 0.08);
      }
      out.push({
        room: i,
        kind: "win",
        cut: makeWindowCut(r, slot, WINDOW_WIDTH, sill, head - sill),
      });
    }
  }
  return out;
}

type FloorInteriorOpts = {
  /** When set (top floor), demising / core / outer shell rise to this ceiling. */
  ceilingAt?: (x: number, z: number) => number;
  /** Outer shell top Y (absolute). Defaults to y0 + facadeTop. Mid floors: next slab underside. */
  shellTopY?: number;
};

/**
 * Three nested cylinders + 8 pie slices between inner (Ø6.5) and outer (Ø15):
 * 4× one-slice rooms, 2× two-slice rooms. Elevator (Ø3) has one sliding door toward +Z entrance.
 */
function buildFloorInterior(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  floorIndex: number,
  y0: number,
  opts: FloorInteriorOpts = {},
): void {
  const { MeshBuilder } = bab;
  const roomH = Math.min(FH - 0.4, 3.1);
  const facadeTop = roomH * 0.92;
  const wallH = roomH; // full storey (partitions + tangents)
  const shellTopY = opts.shellTopY ?? y0 + facadeTop;
  const ceilAt = opts.ceilingAt;

  const coreR = CORE_D / 2; // 1.5
  const innerR = INNER_WALL_D / 2; // 3.25 — corridor / room face
  const outerR = OUTER_WALL_D / 2; // 7.5 — facade
  const wallDepth = 0.14;
  const partT = 0.08;
  const yaw = floorYaw(floorIndex);
  const mainAng = Math.PI / 2 + yaw;

  const markSolid = (mesh: CollisionMesh): void => {
    markWall(mesh);
  };

  // --- Elevator core (Ø3), punched + sliding door (yawed with floor) ---
  let coreTopY = y0 + roomH;
  if (ceilAt) {
    let minU = Infinity;
    for (const rr of [0, coreR * 0.5, coreR]) {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const yy = ceilAt(Math.cos(a) * rr, Math.sin(a) * rr);
        if (yy < minU) minU = yy;
      }
    }
    coreTopY = minU;
  }
  const coreH = Math.max(0.5, coreTopY - y0);

  const ELEV_ANG = Math.PI / 2 + (2 * Math.PI) / 3 + yaw; // 120° right of entrance, opposite bath
  const elevCut = makeDoorCut(coreR, ELEV_ANG, 0.9, DOOR_HEIGHT);
  buildPunchedCylinderWall(
    scene,
    bab,
    parent,
    m.partition,
    `elev-shell-${floorIndex}`,
    coreR,
    y0,
    y0 + coreH,
    0.1,
    [elevCut],
    ceilAt,
  );

  buildCurvedElevatorDoor(
    scene,
    bab,
    parent,
    m,
    `elev-door-${floorIndex}`,
    coreR,
    elevCut.a0,
    elevCut.a1,
    y0,
    elevCut.h1,
    0.1,
    m.partition,
  );

  // --- Walk-in: bedroom left of living; living door at mainAng; topology locked + yaw ---
  const {
    rooms,
    bedAmid,
    innerA0,
    innerA1,
    firstSmallA0,
    lastSmallA1,
  } = floorRooms(yaw);
  const cuts = facadeCuts(floorIndex, outerR, y0, ceilAt);
  const bedroom = rooms[0]!;
  const corridorOpenings: WallOpening[] = [];
  const facadeOpenings: WallOpening[] = [];
  const doorH = DOOR_HEIGHT;

  const demiseHeight = (ang: number, r0: number, r1: number): number => {
    let demiseH = wallH;
    if (ceilAt) {
      let minTop = Infinity;
      const len = r1 - r0;
      for (let k = 0; k <= 6; k++) {
        const rr = r0 + (len * k) / 6;
        const yy = ceilAt(Math.cos(ang) * rr, Math.sin(ang) * rr);
        if (yy < minTop) minTop = yy;
      }
      demiseH = Math.max(wallH * 0.5, minTop - y0);
    }
    return demiseH;
  };

  const buildRadialDemise = (ang: number, r0: number, r1: number, tag: string): void => {
    const len = r1 - r0 + 0.04;
    const demiseH = demiseHeight(ang, r0, r1);
    const wall = MeshBuilder.CreateBox(
      tag,
      { width: partT, height: demiseH, depth: len },
      scene,
    );
    wall.material = m.partition;
    wall.parent = parent;
    const r = (r0 + r1) / 2;
    wall.position.set(Math.cos(ang) * r, y0 + demiseH / 2, Math.sin(ang) * r);
    wall.rotation.y = -ang + Math.PI / 2;
    markSolid(wall);
  };

  // Lean-away core tangents (contacts ~±123.5°; core = blunt tip); full storey height
  buildCoreTangentWall(
    scene, bab, parent, m.partition, `bed-tangent-${floorIndex}-a0`,
    bedroom.a0, bedAmid, coreR, outerR, y0, wallH, partT, ceilAt,
  );
  buildLivingBedroomSeparator(
    scene, bab, parent, m, floorIndex,
    bedroom.a1, bedAmid, coreR, innerR, outerR, y0, wallH, partT, doorH, ceilAt,
  );
  // Straight inner-cylinder tangent replaces the curved bedroom|bath arc
  buildFacingInnerTangentWall(
    scene, bab, parent, m.partition, `bed-bath-tangent-${floorIndex}`,
    bedroom.a0, bedroom.a1, bedAmid, coreR, innerR, outerR, y0, wallH, partT, ceilAt,
  );
  // Punch out that inner-cylinder arc so only the straight tangent remains
  {
    const arc = snapOpeningToWallSegs(innerA0, innerA1);
    corridorOpenings.push({ a0: arc.a0, a1: arc.a1, h0: 0, h1: wallH + 0.05 });
  }
  // Close last small on the inner-crossing angle (meets a0 tangent at innerR)
  buildRadialDemise(lastSmallA1, innerR, outerR, `demise-last-${floorIndex}`);

  for (let i = 0; i < rooms.length; i++) {
    const room = rooms[i]!;
    const amid = (room.a0 + room.a1) / 2;
    const isLiving = room.role === "living";
    const isBedroom = room.role === "bedroom";

    const skipRadial =
      Math.abs(Math.atan2(Math.sin(room.a0 - bedroom.a0), Math.cos(room.a0 - bedroom.a0))) < 1e-6 ||
      Math.abs(Math.atan2(Math.sin(room.a0 - bedroom.a1), Math.cos(room.a0 - bedroom.a1))) < 1e-6;
    if (!skipRadial) {
      buildRadialDemise(room.a0, innerR, outerR, `demise-${floorIndex}-${i}`);
    }

    if (isLiving) {
      // Inner punch: tangent inner-cross → first small (not the outer bedroom edge)
      const livingOpen = snapOpeningInward(innerA1, firstSmallA0);
      corridorOpenings.push({
        a0: livingOpen.a0,
        a1: livingOpen.a1,
        h0: 0,
        h1: wallH + 0.05,
      });
    } else if (!isBedroom) {
      const unitCut = makeDoorCut(innerR, amid, DOOR_WIDTH, doorH);
      buildHingedDoor(
        scene, bab, parent, m, `unit-door-${floorIndex}-${i}`,
        innerR, unitCut.a0, unitCut.a1, y0, unitCut.h1, partT, OPEN_CORRIDOR, m.partition,
      );
      corridorOpenings.push(unitCut);
    }

    {
      let wi = 0;
      for (const e of cuts) {
        if (e.room !== i) continue;
        if (e.kind === "main") {
          buildDoubleHingedDoor(
            scene, bab, parent, m, `main-door-${floorIndex}`,
            outerR, e.cut.a0, e.cut.a1, y0, e.cut.h1, wallDepth, OPEN_FACADE, m.wall,
          );
        } else if (e.kind === "door") {
          buildHingedDoor(
            scene, bab, parent, m, `balc-door-${floorIndex}-${i}`,
            outerR, e.cut.a0, e.cut.a1, y0, e.cut.h1, wallDepth, OPEN_FACADE, m.wall,
          );
        } else {
          buildFacadeWindow(
            scene, bab, parent, m, `win-${floorIndex}-${i}-${wi++}`,
            outerR, e.cut.a0, e.cut.a1, y0, e.cut.h0, e.cut.h1, wallDepth,
          );
        }
        facadeOpenings.push(e.cut);
      }
    }

    if (isBedroom) {
      const bedW = 1.8;
      const bedD = 2.1;
      const bed = MeshBuilder.CreateBox(
        `bed-${floorIndex}-bedroom`,
        { width: bedW, height: 0.4, depth: bedD },
        scene,
      );
      bed.material = m.furni;
      bed.parent = parent;
      const habR = (innerR + outerR) / 2;
      bed.position.set(Math.cos(amid) * habR, y0 + 0.2, Math.sin(amid) * habR);
      bed.rotation.y = -amid + Math.PI / 2;
      markSolid(bed);
    } else if (room.role === "small") {
      const bedW = 1.0;
      const bedD = 2.0;
      const bed = MeshBuilder.CreateBox(
        `bed-${floorIndex}-${i}`,
        { width: bedW, height: 0.4, depth: bedD },
        scene,
      );
      bed.material = m.furni;
      bed.parent = parent;
      const bedAng = room.a1 - angHalf(outerR, bedW) - 0.04;
      const bedR = outerR - wallDepth / 2 - bedD / 2 - 0.06;
      bed.position.set(Math.cos(bedAng) * bedR, y0 + 0.2, Math.sin(bedAng) * bedR);
      bed.rotation.y = -bedAng + Math.PI / 2;
      markSolid(bed);
    }
  }

  // Bath wedge: empty (no fixtures)

  // Inner Ø6.5 corridor cylinder — room doors only
  buildPunchedCylinderWall(
    scene,
    bab,
    parent,
    m.partition,
    `inner-shell-${floorIndex}`,
    innerR,
    y0,
    y0 + wallH,
    partT,
    corridorOpenings,
    undefined,
  );

  // Outer Ø15 facade.
  {
    buildPunchedCylinderWall(
      scene,
      bab,
      parent,
      m.wall,
      `facade-shell-${floorIndex}`,
      outerR,
      y0,
      shellTopY,
      wallDepth,
      facadeOpenings,
      ceilAt,
    );
  }

  // Gate newels + balcony rail on OD — newels on every floor (incl. 0); full loop above grade.
  {
    const g = gateHalfAng();
    const aL = mainAng - STAIR_HAND * g; // arrival
    const aR = mainAng + STAIR_HAND * g; // departure

    const placeGateNewel = (a: number, tag: string): void => {
      const post = MeshBuilder.CreateBox(
        `rail-gate-${floorIndex}-${tag}`,
        { width: RAIL_POST, height: RAIL_H, depth: RAIL_POST },
        scene,
      );
      post.material = m.rail;
      post.parent = parent;
      post.position.set(Math.cos(a) * RAIL_R_OUT, y0 + RAIL_H / 2, Math.sin(a) * RAIL_R_OUT);
      markSolid(post);
    };
    placeGateNewel(aL, "L");
    placeGateNewel(aR, "R");

    // Floor 0: gate newels only (balcony loop partial); upper floors: ring butts newels
    if (floorIndex > 0) {
      const postAngs: number[] = [];
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        if (Math.abs(angNormDiff(a, mainAng)) < g) continue;
        postAngs.push(a);
        const post = MeshBuilder.CreateBox(
          `rail-post-${floorIndex}-${i}`,
          { width: RAIL_POST, height: RAIL_H, depth: RAIL_POST },
          scene,
        );
        post.material = m.rail;
        post.parent = parent;
        post.position.set(Math.cos(a) * RAIL_R_OUT, y0 + RAIL_H / 2, Math.sin(a) * RAIL_R_OUT);
        markSolid(post);
      }

      const placeTopSeg = (a0: number, a1: number, tag: string): void => {
        const span = angNormDiff(a1, a0);
        if (Math.abs(span) <= 0.02 || Math.abs(span) > Math.PI / 4) return;
        const mid = a0 + span / 2;
        const chord = 2 * RAIL_R_OUT * Math.sin(Math.abs(span) / 2);
        const top = MeshBuilder.CreateBox(
          `rail-top-${floorIndex}-${tag}`,
          { width: chord, height: RAIL_TOP, depth: RAIL_TOP },
          scene,
        );
        top.material = m.rail;
        top.parent = parent;
        top.position.set(Math.cos(mid) * RAIL_R_OUT, y0 + RAIL_H, Math.sin(mid) * RAIL_R_OUT);
        top.rotation.y = -mid + Math.PI / 2;
        markSolid(top);
      };

      // Segmented top rail along balcony; gap exactly aL…aR (butts gate newels)
      for (let i = 0; i < postAngs.length; i++) {
        const a0 = postAngs[i]!;
        const a1 = postAngs[(i + 1) % postAngs.length]!;
        const span = angNormDiff(a1, a0);
        if (span <= 0.02 || span > Math.PI / 4) continue; // skip gate wrap
        placeTopSeg(a0, a1, `p${i}`);
      }
      // Butt ring to gate newels (nearest post on each lip)
      if (postAngs.length > 0) {
        let bestToR = postAngs[0]!;
        let bestToL = postAngs[0]!;
        let dR = Infinity;
        let dL = Infinity;
        for (const a of postAngs) {
          const towardBalconyFromR = STAIR_HAND * angNormDiff(a, aR);
          if (towardBalconyFromR > 0 && towardBalconyFromR < dR) {
            dR = towardBalconyFromR;
            bestToR = a;
          }
          const towardBalconyToL = STAIR_HAND * angNormDiff(aL, a);
          if (towardBalconyToL > 0 && towardBalconyToL < dL) {
            dL = towardBalconyToL;
            bestToL = a;
          }
        }
        if (dR < Math.PI / 4) placeTopSeg(aR, bestToR, "buttR");
        if (dL < Math.PI / 4) placeTopSeg(bestToL, aL, "buttL");
      }
    }
  }
}



/**
 * Solid annular-sector prism (VertexData) for CSG stair cutters.
 * Angles in XZ; height centered on yCenter. Not a chain of boxes.
 */
function createAnnularSectorMesh(
  name: string,
  scene: Scene,
  rInner: number,
  rOuter: number,
  ang0: number,
  ang1: number,
  yCenter: number,
  height: number,
  segments = 32,
): Mesh {
  const yBot = yCenter - height / 2;
  const yTop = yCenter + height / 2;
  const n = Math.max(2, segments);
  const positions: number[] = [];
  const indices: number[] = [];

  // Per sample i: botInner, botOuter, topInner, topOuter
  for (let i = 0; i <= n; i++) {
    const a = ang0 + ((ang1 - ang0) * i) / n;
    const c = Math.cos(a);
    const s = Math.sin(a);
    positions.push(c * rInner, yBot, s * rInner);
    positions.push(c * rOuter, yBot, s * rOuter);
    positions.push(c * rInner, yTop, s * rInner);
    positions.push(c * rOuter, yTop, s * rOuter);
  }

  const bi = (i: number) => i * 4;
  const bo = (i: number) => i * 4 + 1;
  const ti = (i: number) => i * 4 + 2;
  const to = (i: number) => i * 4 + 3;

  for (let i = 0; i < n; i++) {
    // Bottom (-Y), top (+Y), inner wall, outer wall
    indices.push(bi(i), bo(i + 1), bo(i), bi(i), bi(i + 1), bo(i + 1));
    indices.push(ti(i), to(i), to(i + 1), ti(i), to(i + 1), ti(i + 1));
    indices.push(bi(i), ti(i), ti(i + 1), bi(i), ti(i + 1), bi(i + 1));
    indices.push(bo(i), bo(i + 1), to(i + 1), bo(i), to(i + 1), to(i));
  }
  // Radial end caps at ang0 / ang1
  indices.push(bi(0), bo(0), to(0), bi(0), to(0), ti(0));
  indices.push(bi(n), ti(n), to(n), bi(n), to(n), bo(n));

  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

/** Ramp from the bridge end down into the terrain (m along +Z, m of drop below deck top). */
export const ENTRY_RAMP_LEN = 2.2;
const ENTRY_RAMP_DROP = 0.8;

/** Deck height (above stage grade) of the entry ramp at `lz`, or null off the ramp. */
export function entryRampY(lx: number, lz: number): number | null {
  const z0 = OUTER_R + BRIDGE_OUTER_EXTRA;
  if (Math.abs(lx) > BRIDGE_HALF_WIDTH + 0.05 || lz < z0 || lz > z0 + ENTRY_RAMP_LEN) return null;
  return BRIDGE_DECK_TOP - (ENTRY_RAMP_DROP * (lz - z0)) / ENTRY_RAMP_LEN;
}

/** Flat-shaded prism: the (z,y) profile extruded across x in [-hw, hw]. */
function buildProfilePrism(
  scene: Scene,
  name: string,
  profile: [number, number][],
  hw: number,
): Mesh {
  const positions: number[] = [];
  const indices: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]) => {
    const base = positions.length / 3;
    positions.push(...a, ...b, ...c, ...d);
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const n = profile.length;
  for (let i = 0; i < n; i++) {
    const [z0, y0] = profile[i]!;
    const [z1, y1] = profile[(i + 1) % n]!;
    quad([-hw, y0, z0], [-hw, y1, z1], [hw, y1, z1], [hw, y0, z0]);
  }
  // End caps (fan; profile is convex).
  for (const [x, flip] of [
    [-hw, true],
    [hw, false],
  ] as const) {
    const base = positions.length / 3;
    for (const [z, y] of profile) positions.push(x, y, z);
    for (let i = 1; i < n - 1; i++) {
      if (flip) indices.push(base, base + i, base + i + 1);
      else indices.push(base, base + i + 1, base + i);
    }
  }
  const normals: number[] = [];
  VertexData.ComputeNormals(positions, indices, normals);
  const vd = new VertexData();
  vd.positions = positions;
  vd.indices = indices;
  vd.normals = normals;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

/** Flat-shaded annular sector from y=0 to `top`, explicit normals, safe to draw two-sided. */
function buildSectorSlab(
  scene: Scene,
  name: string,
  rIn: number,
  rOut: number,
  ang0: number,
  ang1: number,
  top: number,
  segments: number,
): Mesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const quad = (pts: number[][], n: number[]) => {
    const base = positions.length / 3;
    for (const p of pts) {
      positions.push(...p);
      normals.push(...n);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const pt = (r: number, a: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r];
  for (let i = 0; i < segments; i++) {
    const a = ang0 + ((ang1 - ang0) * i) / segments;
    const b = ang0 + ((ang1 - ang0) * (i + 1)) / segments;
    const mid = (a + b) / 2;
    quad([pt(rIn, a, top), pt(rOut, a, top), pt(rOut, b, top), pt(rIn, b, top)], [0, 1, 0]);
    quad(
      [pt(rOut, a, 0), pt(rOut, b, 0), pt(rOut, b, top), pt(rOut, a, top)],
      [Math.cos(mid), 0, Math.sin(mid)],
    );
  }
  const n0 = [Math.sin(ang0), 0, -Math.cos(ang0)];
  quad([pt(rIn, ang0, 0), pt(rOut, ang0, 0), pt(rOut, ang0, top), pt(rIn, ang0, top)], n0);
  const n1 = [-Math.sin(ang1), 0, Math.cos(ang1)];
  quad([pt(rIn, ang1, 0), pt(rOut, ang1, 0), pt(rOut, ang1, top), pt(rIn, ang1, top)], n1);
  const vd = new VertexData();
  vd.positions = positions;
  vd.normals = normals;
  vd.indices = indices;
  const mesh = new Mesh(name, scene);
  vd.applyToMesh(mesh);
  return mesh;
}

/** Static basement slabs inside the open pit of the 1-floor stage (stage-local). */
function buildBasementDecks(scene: Scene, parent: TransformNode, m: ReturnType<typeof mats>): void {
  for (let j = 0; j < BASEMENT_STOREYS; j++) {
    const slab = buildRingSlab(scene, `basement-slab-${j}`, BASEMENT_CORE_R, INNER_R - 0.45, 0.28);
    slab.material = m.floorTwoSided;
    slab.parent = parent;
    slab.position.y = basementSlabY(j) + 0.14;
    slab.isPickable = false;
  }
}

/**
 * Finishing touches that make the ground-floor entrance read as one:
 * a sill under the double door, a top rail joining the bridge posts, and a ramp
 * from the bridge end into the terrain. With CAD towers (baked, with a stair cut
 * in the ground slab) the unused cut is also filled; procedural slabs skip it.
 */
function buildEntrancePolish(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  plugNotch: boolean,
): void {
  const { MeshBuilder } = bab;
  const add = (mesh: Mesh): Mesh => {
    mesh.parent = parent;
    mesh.isPickable = false;
    markWalkSurface(mesh);
    return mesh;
  };

  if (plugNotch) {
    const mainAng = Math.PI / 2 + floorYaw(0);
    const mid = mainAng - gateHalfAng() - STAIR_CUT_HALF;
    const eps = 0.004;
    const top = SLAB_H;
    const plug = buildSectorSlab(
      scene,
      "entry-notch-fill",
      STAIR_R - TREAD_RADIAL / 2 - eps,
      STAIR_R + TREAD_RADIAL / 2,
      mid - STAIR_CUT_HALF - eps,
      mid + STAIR_CUT_HALF + eps,
      top,
      16,
    );
    plug.material = m.floorTwoSided;
    add(plug);
  }

  // Sill through the wall under the double door, flush with the bridge deck.
  const sillD = 0.7;
  const sill = MeshBuilder.CreateBox(
    "entry-sill",
    { width: DOOR_WIDTH_DOUBLE + 0.12, height: BRIDGE_DECK_TOP + 0.005, depth: sillD },
    scene,
  );
  sill.material = m.floor;
  sill.position.set(0, (BRIDGE_DECK_TOP + 0.005) / 2, INNER_R - 0.05 - 0.1 + sillD / 2 - 0.05);
  add(sill);

  // Top rail along each side of the bridge, resting on the existing posts.
  const innerZ = INNER_R - 0.05;
  const outerZ = OUTER_R + BRIDGE_OUTER_EXTRA;
  const railY = BRIDGE_DECK_TOP + 0.4 + 0.475 + 0.02;
  const postsStart = innerZ + (outerZ - innerZ) * 0.1;
  const postsEnd = innerZ + (outerZ - innerZ) * 0.9;
  for (const side of [-1, 1]) {
    const rail = MeshBuilder.CreateBox(
      `entry-rail-${side}`,
      { width: 0.09, height: 0.06, depth: postsEnd - postsStart + 0.08 },
      scene,
    );
    rail.material = m.wood;
    rail.position.set(side * (BRIDGE_HALF_WIDTH - 0.08), railY, (postsStart + postsEnd) / 2);
    add(rail);
  }

  // Ramp from the bridge end into the ground.
  const ramp = buildProfilePrism(
    scene,
    "entry-ramp",
    [
      [outerZ - 0.05, BRIDGE_DECK_TOP],
      [outerZ + ENTRY_RAMP_LEN, BRIDGE_DECK_TOP - ENTRY_RAMP_DROP],
      [outerZ + ENTRY_RAMP_LEN, BRIDGE_DECK_TOP - ENTRY_RAMP_DROP - 0.4],
      [outerZ - 0.05, BRIDGE_DECK_TOP - 0.5],
    ],
    BRIDGE_HALF_WIDTH,
  );
  ramp.material = m.wood;
  add(ramp);
}

/** Floor slab: one OUTER_R disc with elevator core + stair-width opening left of door. */
function buildFloorSlab(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  name: string,
  y0: number,
  slabH: number,
  floorIndex: number,
): void {
  const { MeshBuilder } = bab;
  const yC = y0 + slabH / 2;
  const cutH = slabH * 1.25;

  // Temps in parent-local space (unparented); CSG.FromMesh(..., true) keeps world≡local verts.
  const disc = MeshBuilder.CreateCylinder(
    `${name}-disc-src`,
    { height: slabH, diameter: 2 * OUTER_R, tessellation: 64 },
    scene,
  );
  disc.position.y = yC;
  disc.isVisible = false;

  const elev = MeshBuilder.CreateCylinder(
    `${name}-elev-cut`,
    { height: cutH, diameter: CORE_D + 0.1, tessellation: 48 },
    scene,
  );
  elev.position.y = yC;
  elev.isVisible = false;

  // Stair-width cut left of door (CW / decreasing angle when door faces +Z):
  // continuous slab in front of door IS the landing — do not cut the door clear zone.
  const mainAng = Math.PI / 2 + floorYaw(floorIndex);
  const doorClearHalf = gateHalfAng();
  const stairCutHalf = STAIR_CUT_HALF;
  const cutMid = mainAng - doorClearHalf - stairCutHalf;
  const ang0 = cutMid - stairCutHalf;
  const ang1 = cutMid + stairCutHalf;
  const rCutIn = STAIR_R - TREAD_RADIAL / 2;
  const rCutOut = STAIR_R + TREAD_RADIAL / 2;

  const stairCut = createAnnularSectorMesh(
    `${name}-stair-cut`,
    scene,
    rCutIn,
    rCutOut,
    ang0,
    ang1,
    yC,
    cutH,
    16,
  );
  stairCut.isVisible = false;

  // Temps stay unparented in parent-local coords (parent at stage origin).
  parent.computeWorldMatrix(true);
  disc.computeWorldMatrix(true);
  elev.computeWorldMatrix(true);
  stairCut.computeWorldMatrix(true);

  // The ground slab has no flight arriving from below, so it gets no stair cut.
  let cut = CSG.FromMesh(disc, true).subtract(CSG.FromMesh(elev, true));
  if (floorIndex > 0) cut = cut.subtract(CSG.FromMesh(stairCut, true));
  const result = cut.toMesh(name, m.floor, scene);

  disc.dispose();
  elev.dispose();
  stairCut.dispose();

  // CSG.FromMesh may copy source positions onto result — zero after parenting.
  result.parent = parent;
  result.position.set(0, 0, 0);
  result.rotation.set(0, 0, 0);
  result.scaling.set(1, 1, 1);
  markWalkSurface(result);
}

/** Helical flight outside facade from floor i to i+1; skips gate clear at both ends. */
function buildFlight(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  floorIndex: number,
  slabTopY: number,
): void {
  const { MeshBuilder } = bab;
  const { mainAng, clear, startAng, endAng, nRisers, dAng } = flightAngles(floorIndex);
  const treadH = 0.05;
  const slabTopNext = slabTopY + FH;
  const samples: { ang: number; yTread: number }[] = [];

  for (let s = 0; s < nRisers; s++) {
    const mid = startAng + dAng * (s + 0.5);
    // Safety: start/end already exclude door clear
    if (Math.abs(angNormDiff(mid, mainAng)) < clear - 0.001) continue;
    const yTop = slabTopY + RISER * (s + 1);
    const run = Math.max(0.28, 2 * STAIR_R * Math.sin(Math.abs(dAng) / 2) * 1.2);
    const tread = MeshBuilder.CreateBox(
      `stair-tread-${floorIndex}-${s}`,
      { width: run, height: treadH, depth: TREAD_RADIAL },
      scene,
    );
    tread.material = m.door;
    tread.parent = parent;
    tread.position.set(
      Math.cos(mid) * STAIR_R,
      yTop - treadH / 2,
      Math.sin(mid) * STAIR_R,
    );
    tread.rotation.y = -mid + Math.PI / 2;
    markWalkSurface(tread);
    samples.push({ ang: mid, yTread: yTop });
  }

  const placeRailPost = (
    name: string,
    ang: number,
    r: number,
    yCenter: number,
  ): void => {
    const post = MeshBuilder.CreateBox(
      name,
      { width: RAIL_POST, height: RAIL_H, depth: RAIL_POST },
      scene,
    );
    post.material = m.rail;
    post.parent = parent;
    post.position.set(Math.cos(ang) * r, yCenter, Math.sin(ang) * r);
    markWall(post);
  };

  const placeRailTop = (
    name: string,
    a0: number,
    y0: number,
    r0: number,
    a1: number,
    y1: number,
    r1: number,
  ): void => {
    const x0 = Math.cos(a0) * r0;
    const z0 = Math.sin(a0) * r0;
    const x1 = Math.cos(a1) * r1;
    const z1 = Math.sin(a1) * r1;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.02) return;
    const top = MeshBuilder.CreateBox(
      name,
      { width: len, height: RAIL_TOP, depth: RAIL_TOP },
      scene,
    );
    top.material = m.rail;
    top.parent = parent;
    top.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    // Aim +X of box along segment (yaw about Y, then pitch about local Z)
    top.rotation.y = -Math.atan2(dz, dx);
    top.rotation.z = Math.atan2(dy, Math.hypot(dx, dz));
    markWall(top);
  };

  // --- Outer rail (RAIL_R_OUT): connects balcony gate newels ---
  // Start/end newels live on the slabs (buildFloorInterior); helix posts on treads.
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    placeRailPost(
      `stair-rail-out-post-${floorIndex}-${i}`,
      s.ang,
      RAIL_R_OUT,
      s.yTread + RAIL_H / 2,
    );
  }
  if (samples.length > 0) {
    const first = samples[0]!;
    const last = samples[samples.length - 1]!;
    // First segment: departure newel → first tread; last: last tread → arrival newel
    placeRailTop(
      `stair-rail-out-top-${floorIndex}-start`,
      startAng,
      slabTopY + RAIL_H,
      RAIL_R_OUT,
      first.ang,
      first.yTread + RAIL_H,
      RAIL_R_OUT,
    );
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      placeRailTop(
        `stair-rail-out-top-${floorIndex}-${i}`,
        a.ang,
        a.yTread + RAIL_H,
        RAIL_R_OUT,
        b.ang,
        b.yTread + RAIL_H,
        RAIL_R_OUT,
      );
    }
    placeRailTop(
      `stair-rail-out-top-${floorIndex}-end`,
      last.ang,
      last.yTread + RAIL_H,
      RAIL_R_OUT,
      endAng,
      slabTopNext + RAIL_H,
      RAIL_R_OUT,
    );
  }

  // --- Inner rail (RAIL_R_IN): same helix; slab posts at start/end ---
  placeRailPost(
    `stair-rail-in-post-${floorIndex}-start`,
    startAng,
    RAIL_R_IN,
    slabTopY + RAIL_H / 2,
  );
  placeRailPost(
    `stair-rail-in-post-${floorIndex}-end`,
    endAng,
    RAIL_R_IN,
    slabTopNext + RAIL_H / 2,
  );
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!;
    placeRailPost(
      `stair-rail-in-post-${floorIndex}-${i}`,
      s.ang,
      RAIL_R_IN,
      s.yTread + RAIL_H / 2,
    );
  }
  if (samples.length > 0) {
    const first = samples[0]!;
    const last = samples[samples.length - 1]!;
    placeRailTop(
      `stair-rail-in-top-${floorIndex}-start`,
      startAng,
      slabTopY + RAIL_H,
      RAIL_R_IN,
      first.ang,
      first.yTread + RAIL_H,
      RAIL_R_IN,
    );
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      placeRailTop(
        `stair-rail-in-top-${floorIndex}-${i}`,
        a.ang,
        a.yTread + RAIL_H,
        RAIL_R_IN,
        b.ang,
        b.yTread + RAIL_H,
        RAIL_R_IN,
      );
    }
    placeRailTop(
      `stair-rail-in-top-${floorIndex}-end`,
      last.ang,
      last.yTread + RAIL_H,
      RAIL_R_IN,
      endAng,
      slabTopNext + RAIL_H,
      RAIL_R_IN,
    );
  }

}

/** Clear glass for the atrium. The brightness comes from the glow shell and a lamp, not the pane. */
const crownGlassFor = new WeakMap<object, InstanceType<Bab["StandardMaterial"]>>();

function crownGlass(
  bab: Bab,
  m: ReturnType<typeof mats>,
): InstanceType<Bab["StandardMaterial"]> {
  const hit = crownGlassFor.get(m);
  if (hit) return hit;
  const { Color3 } = bab;
  const glass = m.glass.clone("st-glass-crown");
  glass.diffuseColor = new Color3(0.72, 0.8, 0.84);
  glass.emissiveColor = new Color3(0, 0, 0);
  glass.alpha = 0.22;
  crownGlassFor.set(m, glass);
  return glass;
}

/**
 * Warm interior seen through the atrium glass. Unlit; walk.ts raises its alpha
 * toward dusk and night (material name "st-atrium-glow").
 */
const atriumGlowFor = new WeakMap<object, InstanceType<Bab["StandardMaterial"]>>();

function atriumGlow(
  bab: Bab,
  m: ReturnType<typeof mats>,
): InstanceType<Bab["StandardMaterial"]> {
  const hit = atriumGlowFor.get(m);
  if (hit) return hit;
  const { Color3, StandardMaterial } = bab;
  const glow = new StandardMaterial("st-atrium-glow", m.glass.getScene());
  glow.disableLighting = true;
  glow.emissiveColor = new Color3(1, 0.72, 0.38);
  glow.diffuseColor = new Color3(0, 0, 0);
  glow.specularColor = new Color3(0, 0, 0);
  glow.backFaceCulling = false;
  glow.alpha = 0;
  atriumGlowFor.set(m, glow);
  return glow;
}

/** Roof-hugging eave under the pitched roof, between glass top and roof. */
const ATRIUM_EAVE = 0.16;
const ATRIUM_MULLIONS = 48;
const ATRIUM_TRANSOM_STEP = 3.1;

/**
 * Atrium: the space above the last normal floor, under the pitched solar roof.
 * Mostly glass. The wall follows the roof (tall on the +Z high side, down to
 * nothing on the low side), with slim mullions, transoms, an eave under the
 * roof and a floor slab. The roof itself is not touched.
 *
 *  - "full": plaster sill from the facade top to the slab, floor slab, glass,
 *    glow shell, mullions, lift head, and the lamp for the tower you are in.
 *  - "cap": CAD stacks without a crown start the glass where their own facade ends.
 *  - "lod": neighbours get glass and eave only.
 * `interiorLamp` is only the tower you are in; other towers keep four lights.
 */
function addAtrium(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  floors: number,
  interiorLamp: boolean,
  mode: "full" | "cap" | "lod" = "full",
): void {
  const { MeshBuilder, Color3 } = bab;
  if (floors < 1 || !bab.Vector3) return;
  const columnTop = EXCAVATE_COLUMN_TOP + floors * FH;
  const roomH = Math.min(FH - 0.4, 3.1);
  const baseY = (floors - 1) * FH + SLAB_H;
  const facadeBandTop = baseY + roomH * 0.92;
  const floorTop = mode === "full" ? baseY + roomH : floors * FH;
  const roofUnder = (a: number, r: number): number =>
    pitchedRoofUndersideY(Math.cos(a) * r, Math.sin(a) * r, columnTop) - ROOF_CLEAR;
  const glass = crownGlass(bab, m);
  const V = bab.Vector3;
  const tess = mode === "lod" ? 48 : 96;
  const gr = FACADE_R;

  const ribbon = (
    name: string,
    r: number,
    low: (a: number) => number,
    high: (a: number) => number,
    material: InstanceType<Bab["StandardMaterial"]>,
  ): void => {
    const paths: InstanceType<typeof V>[][] = [];
    for (let i = 0; i < tess; i++) {
      const a = (i / tess) * Math.PI * 2;
      const y0 = low(a);
      const y1 = Math.max(y0, high(a));
      paths.push([
        new V(Math.cos(a) * r, y0, Math.sin(a) * r),
        new V(Math.cos(a) * r, y1, Math.sin(a) * r),
      ]);
    }
    const mesh = MeshBuilder.CreateRibbon(
      name,
      {
        pathArray: paths,
        closeArray: true,
        closePath: false,
        sideOrientation: Mesh.DOUBLESIDE,
      },
      scene,
    );
    mesh.material = material;
    mesh.parent = parent;
    mesh.isPickable = false;
  };

  // Glass follows the roof; the eave closes the gap right under it.
  const glassTop = (a: number): number => roofUnder(a, gr) - ATRIUM_EAVE;
  ribbon("atrium-glass", gr, () => floorTop, glassTop, glass);
  ribbon(
    "atrium-eave",
    gr + 0.06,
    (a) => Math.max(floorTop, roofUnder(a, gr + 0.06) - ATRIUM_EAVE),
    (a) => roofUnder(a, gr + 0.06),
    m.facade,
  );
  if (mode === "lod") return;

  // Sill: plaster from the facade band to the atrium floor, only where the roof allows.
  if (mode === "full") {
    buildPitchedWallInfill(
      scene,
      bab,
      parent,
      m,
      gr,
      facadeBandTop,
      columnTop,
      "atrium-sill",
      floorTop,
    );
    const slab = MeshBuilder.CreateCylinder(
      "atrium-floor",
      { height: SLAB_H, diameter: 2 * (gr - 0.1), tessellation: 48 },
      scene,
    );
    slab.parent = parent;
    slab.position.y = floorTop - SLAB_H / 2;
    slab.material = m.floor;
    slab.isPickable = false;
    markWall(slab);

    // The lift runs up into the atrium and stops under the roof with a flat head.
    const lift = MeshBuilder.CreateCylinder(
      "atrium-lift",
      { height: 2.8, diameter: CORE_D, tessellation: 32 },
      scene,
    );
    lift.parent = parent;
    lift.position.y = floorTop + 1.4;
    lift.material = m.partition;
    lift.isPickable = false;
    markWall(lift);
  }

  // Tree-like support from the lift head up to the roof underside.
  addAtriumTree(scene, bab, parent, m, mode === "full" ? floorTop + 2.8 : floorTop, floorTop + 2.8, roofUnder);

  // Glow shell just inside the glass.
  ribbon(
    "atrium-glow",
    gr - 0.25,
    () => floorTop,
    (a) => roofUnder(a, gr - 0.25) - 0.02,
    atriumGlow(bab, m),
  );

  // Mullions and transoms, merged into one mesh. Boxes stay unparented so the
  // merge is in this tower's local space.
  const mr = gr + 0.05;
  const bars: Mesh[] = [];
  const box = (
    name: string,
    w: number,
    h: number,
    d: number,
    ang: number,
    cy: number,
    r: number,
  ): void => {
    const bar = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene);
    bar.position.set(Math.cos(ang) * r, cy, Math.sin(ang) * r);
    bar.rotation.y = Math.PI / 2 - ang;
    bars.push(bar);
  };
  const step = (Math.PI * 2) / ATRIUM_MULLIONS;
  for (let i = 0; i < ATRIUM_MULLIONS; i++) {
    const a = i * step;
    const top = roofUnder(a, mr) - 0.02;
    const h = top - floorTop;
    if (h < 0.12) continue;
    box(`atrium-mullion-${i}`, 0.06, h, 0.09, a, floorTop + h / 2, mr);
  }
  // Floor-height transom rings where the glass is tall enough.
  const chord = 2 * mr * Math.sin(step / 2);
  for (let lvl = floorTop + ATRIUM_TRANSOM_STEP; ; lvl += ATRIUM_TRANSOM_STEP) {
    let any = false;
    for (let i = 0; i < ATRIUM_MULLIONS; i++) {
      const a0 = i * step;
      const a1 = a0 + step;
      if (Math.min(roofUnder(a0, mr), roofUnder(a1, mr)) - ATRIUM_EAVE < lvl) continue;
      any = true;
      box(`atrium-transom-${i}`, chord, 0.05, 0.08, a0 + step / 2, lvl, mr * Math.cos(step / 2));
    }
    if (!any) break;
  }
  const frame = bars.length > 0 ? Mesh.MergeMeshes(bars, true, false) : null;
  if (frame) {
    frame.name = "atrium-mullion";
    frame.material = m.facade;
    frame.parent = parent;
    frame.isPickable = false;
  }

  if (!interiorLamp) return;
  const lamp = new PointLight("crown-light", new Vector3(0, 0, 0), scene);
  lamp.parent = parent;
  lamp.position.set(0, floorTop + 2.4, 0);
  lamp.diffuse = new Color3(1, 0.97, 0.9);
  lamp.specular = new Color3(0.2, 0.2, 0.18);
  lamp.range = 12;
  lamp.intensity = 0;
  lamp.shadowEnabled = false;
}

/**
 * Dendriform support under the pitched roof: a trunk rises from the head of the
 * lift, forks into five limbs, and each limb splits again so about fourteen
 * tips meet the roof underside at its slope (layout in atrium-tree.ts).
 * Tapered timber tubes, built once per tower as one merged mesh.
 */
function addAtriumTree(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  baseY: number,
  headY: number,
  roofUnder: (a: number, r: number) => number,
): void {
  const V = bab.Vector3;
  if (!V) return;
  // True underside of the roof at plan z (roofUnder keeps ROOF_CLEAR below it).
  const roofY = (z: number): number => {
    const ang = (POD.solarPitchDeg * Math.PI) / 180;
    // Roof slab is 0.12 thick: its real underside sits halfT/cos below the mid-plane.
    return roofUnder(Math.PI / 2, z) + ROOF_CLEAR + 0.06 * Math.cos(ang) - 0.06 / Math.cos(ang);
  };
  const { fork, forks, tips } = layoutTreeTips(roofY, headY, POD.solarPitchDeg);
  const parts: Mesh[] = [];
  const limb = (
    name: string,
    a: TreeTip,
    b: TreeTip,
    r0: number,
    r1: number,
    bulge: number,
    foot = false,
  ): void => {
    const pts: InstanceType<typeof V>[] = [];
    const radii: number[] = [];
    // Twigs arrive square to the roof: the curve's last control point sits below the
    // tip along the roof normal (up and toward the low side), so it ends perpendicular.
    const nz = -Math.sin((POD.solarPitchDeg * Math.PI) / 180);
    const ny = Math.cos((POD.solarPitchDeg * Math.PI) / 180);
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const k = foot ? len * 0.38 : 0;
    const cx = foot ? b.x + (a.x - b.x) * 0.15 : a.x + (b.x - a.x) * bulge;
    const cy = foot ? b.y - ny * k : a.y + (b.y - a.y) * 0.85;
    const cz = foot ? b.z - nz * k : a.z + (b.z - a.z) * bulge;
    const steps = 8;
    for (let s = 0; s <= steps; s++) {
      const u = s / steps;
      const w0 = (1 - u) * (1 - u);
      const w1 = 2 * u * (1 - u);
      const w2 = u * u;
      pts.push(
        new V(
          w0 * a.x + w1 * cx + w2 * b.x,
          w0 * a.y + w1 * cy + w2 * b.y,
          w0 * a.z + w1 * cz + w2 * b.z,
        ),
      );
      let r = r0 + (r1 - r0) * u;
      // The last stretch flares into a small bearing pad on the roof.
      if (foot && u > 0.9) r *= 1.35;
      radii.push(r);
    }
    const tube = bab.MeshBuilder.CreateTube(
      name,
      { path: pts, radiusFunction: (i: number) => radii[i] ?? r1, tessellation: r0 > 0.5 ? 16 : 8, cap: Mesh.CAP_ALL },
      scene,
    );
    parts.push(tube);
  };
  const knot = (name: string, at: TreeTip, r: number): void => {
    const s = bab.MeshBuilder.CreateSphere(name, { diameter: r * 2, segments: 8 }, scene);
    s.position.set(at.x, at.y, at.z);
    parts.push(s);
  };
  const root: TreeTip = { x: 0, z: 0, y: baseY };
  const trunkTop: TreeTip = { x: fork.x, z: fork.z, y: fork.y };
  limb("tree-trunk", root, trunkTop, 0.72, 0.38, 0.0);
  knot("tree-knot", trunkTop, 0.4);
  forks.forEach((f, i) => {
    limb(`tree-limb-${i}`, trunkTop, f, 0.3, 0.2, 0.25);
    knot(`tree-knot-${i}`, f, 0.23);
    tips[i]!.forEach((tip, k) => {
      limb(`tree-branch-${i}-${k}`, f, tip, 0.17, 0.08, 0.2, true);
    });
  });
  const tree = Mesh.MergeMeshes(parts, true, true);
  if (!tree) return;
  tree.name = "atrium-tree";
  tree.material = m.wood;
  tree.parent = parent;
  tree.isPickable = false;
}

/** Drop the CAD roof infill (plaster up the slope). The atrium glass replaces it. */
function hideRoofInfill(node: TransformNode): void {
  for (const mesh of node.getChildMeshes(false)) {
    if (mesh.name.endsWith("-roofInfill")) mesh.setEnabled(false);
  }
}

/**
 * Onshape tower (cad/onshape/Tower.fs), same layout as the procedural rise:
 *  - floor 0: `tower_floor` (flight up to 1)
 *  - floors 1..N-2: `tower_floor_mid` (exported at floor 1) lifted (i-1)·FH and
 *    turned so the entrance advances +45°/floor. Babylon rotation.y = θ maps
 *    plan angle a → a − θ, hence θ = −(floorYaw(i) − floorYaw(1)).
 *  - top floor: `tower_crown_N` — floor N-1 at its true height, clipped to the
 *    pitched roof, roof infill, pod container, hatch column, pitched solar,
 *    entrance bridge (+ pit wall for rise-1).
 * LOD neighbours: `tower_lod` (7 floors). walkSurfaceY stays dims-based.
 * @returns true when CAD meshes were attached (caller should skip procedural).
 */
function buildRiseStageFromCad(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  floors: number,
  lod: boolean,
): boolean {
  if (lod) {
    if (floors !== 7 || !cadAssetReady("tower_lod")) return false;
    return placeCadAssembly("tower_lod", parent, m, { name: "cad-tower-lod" }) !== null;
  }
  // Crowns exist for 1, 3 and 7. Other counts stack floor plates and cap
  // them with the hatch column, bridge and pitched solar.
  const crown =
    floors === 1 || floors === 3 || floors === 7
      ? (`tower_crown_${floors}` as CadAsset)
      : null;
  if (floors < 1) return false;
  if (crown && !cadAssetReady(crown)) return false;
  if (floors === 1 && !crown) return false;
  if (floors >= 2 && !cadAssetReady("tower_floor")) return false;
  if (floors >= 2 && !crown && !cadAssetReady("tower_floor_mid")) return false;
  if (floors >= 3 && !cadAssetReady("tower_floor_mid")) return false;

  const { TransformNode } = bab;
  const cadRoot = new TransformNode("cad-tower", scene);
  cadRoot.parent = parent;
  const ok = (n: TransformNode | null): boolean => n !== null;
  let good = true;
  if (floors >= 2) {
    good &&= ok(placeCadAssembly("tower_floor", cadRoot, m, { name: "cad-f0" }));
  }
  const lastMid = crown ? floors - 2 : floors - 1;
  for (let i = 1; i <= lastMid && good; i++) {
    good &&= ok(
      placeCadAssembly("tower_floor_mid", cadRoot, m, {
        name: `cad-f${i}`,
        y: (i - 1) * FH,
        rotY: -(floorYaw(i) - floorYaw(1)),
      }),
    );
  }
  if (crown) {
    const placed = placeCadAssembly(crown, cadRoot, m, {
      name: `cad-f${floors - 1}-crown`,
    });
    good &&= ok(placed);
    if (placed) hideRoofInfill(placed);
  } else if (good) {
    const columnTop = EXCAVATE_COLUMN_TOP + floors * FH;
    const containerTop = -EXCAVATE_DEPTH + POD.length;
    buildColumnWithConsole(scene, bab, cadRoot, m, containerTop, columnTop);
    mountPitchedSolarOnColumn(scene, bab, cadRoot, m, columnTop);
    buildBeamToColumn(scene, bab, cadRoot, m, OUTER_R, INNER_R - 0.05);
  }
  if (!good) {
    console.warn("[stages] CAD tower placement failed; falling back");
    cadRoot.dispose(false, false);
    return false;
  }
  // Meter grid lines are an in-game measuring aid, not geometry — keep them.
  for (let i = 0; i < floors; i++) {
    buildFloorMeterGrid(scene, bab, parent, `rise-grid-${i}`, i * FH + SLAB_H, FACADE_R);
  }
  return true;
}

/** Cheap neighbor silhouette: unpunched facade + slab discs + solar (no interiors/stairs). */
function buildRiseStageLod(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  floors: number,
): void {
  if (buildRiseStageFromCad(scene, bab, parent, m, floors, true)) {
    addAtrium(scene, bab, parent, m, floors, false, "lod");
    return;
  }
  const { MeshBuilder } = bab;
  const h = floors * FH;
  const facade = MeshBuilder.CreateCylinder(
    "lod-facade",
    { height: h, diameter: 2 * FACADE_R, tessellation: 20 },
    scene,
  );
  facade.parent = parent;
  facade.position.y = h / 2;
  facade.material = m.facade;
  facade.isPickable = false;
  facade.doNotSyncBoundingInfo = true;

  for (let i = 0; i <= floors; i++) {
    const slab = MeshBuilder.CreateCylinder(
      `lod-slab-${i}`,
      { height: SLAB_H, diameter: 2 * OUTER_R, tessellation: 20 },
      scene,
    );
    slab.parent = parent;
    slab.position.y = i * FH + SLAB_H / 2;
    slab.material = m.floor;
    slab.isPickable = false;
    slab.doNotSyncBoundingInfo = true;
  }

  const columnTop = EXCAVATE_COLUMN_TOP + floors * FH;
  const stub = MeshBuilder.CreateCylinder(
    "lod-col",
    { height: columnTop + 0.4, diameter: 0.55, tessellation: 8 },
    scene,
  );
  stub.parent = parent;
  stub.position.y = columnTop / 2;
  stub.material = m.column;
  stub.isPickable = false;
  mountPitchedSolarOnColumn(scene, bab, parent, m, columnTop);
  addAtrium(scene, bab, parent, m, floors, false, "lod");
}

/** The building on the cell you are actually constructing. */
export function buildLiveTower(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  floors: number,
): void {
  if (floors < 1) return;
  buildRiseStage(scene, bab, parent, mats(scene, bab), floors, true);
}

function buildRiseStage(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  floors: number,
  interiorLamp = false,
): void {
  const cad = buildRiseStageFromCad(scene, bab, parent, m, floors, false);
  if (!cad) buildProceduralRise(scene, bab, parent, m, floors);
  buildEntrancePolish(scene, bab, parent, m, cad);
  // Pit still open: show the basement storeys built inside it (backfilled stages bury them).
  if (floors === 1) buildBasementDecks(scene, parent, m);
  // CAD crowns exist for 1, 3 and 7 floors; other CAD stacks end on a mid floor.
  const capped = cad && floors !== 1 && floors !== 3 && floors !== 7;
  addAtrium(scene, bab, parent, m, floors, interiorLamp, capped ? "cap" : "full");
}

function buildProceduralRise(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  floors: number,
): void {
  const columnTop = EXCAVATE_COLUMN_TOP + floors * FH;
  const shaftR = OUTER_R;
  const floorY = -EXCAVATE_DEPTH;
  const pitOpen = floors === 1; // hole still visible; later stages backfilled

  // Base without default beam — we place bridge to the wall door on the high (+Z) side
  buildVerticalContainer(scene, bab, parent, m, floorY, "pit-container");
  const containerTop = floorY + POD.length;
  buildColumnWithConsole(scene, bab, parent, m, containerTop, columnTop);
  // Berm only on open-pit excavate; rise stages must not wear a dirt ring.
  mountPitchedSolarOnColumn(scene, bab, parent, m, columnTop);

  // Bridge to outside of hole, high side of pitched roof (+Z).
  // Main entrance double-door lives in floor-0 living facade (no separate bridge frame).
  buildBeamToColumn(scene, bab, parent, m, shaftR, INNER_R - 0.05);

  // 15 m floor slabs protrude past the 12 m wall (1.5 m balcony all around).
  const slabH = SLAB_H;


  if (pitOpen) {
    // Below-grade pit tube only — grade+ openings live in the punched facade shell
    const wallBottom = floorY;
    buildSolidWallBand(
      scene,
      bab,
      parent,
      m,
      "rise-wall-pit",
      INNER_R,
      wallBottom,
      Math.max(0.1, 0 - wallBottom),
    );

    buildFloorSlab(scene, bab, parent, m, "rise-slab-0", 0, slabH, 0);

    const interiorY = slabH;
    buildFloorMeterGrid(scene, bab, parent, "rise-grid-0", interiorY, FACADE_R);
    // Last normal floor: solid punched facade like the others, flat ceiling.
    // The atrium above it is built by addAtrium.
    buildFloorInterior(scene, bab, parent, m, 0, interiorY);
  } else {
    // Backfilled: punched facade only (no mid cylinders); spandrel to next slab;
    // the atrium (addAtrium) closes the space under the roof.
    const topI = floors - 1;
    for (let i = 0; i < floors; i++) {
      const y0 = i * FH;
      const isTop = i === topI;
      const interiorY = y0 + slabH;
      // Next slab underside (or this floor's nominal ceiling plane)
      const nextSlabUnder = y0 + FH;

      // No separate grade cylinder — punched facade shell owns the outer wall

      buildFloorSlab(scene, bab, parent, m, `rise-slab-${i}`, y0, slabH, i);
      buildFloorMeterGrid(scene, bab, parent, `rise-grid-${i}`, interiorY, FACADE_R);

      if (isTop) {
        buildFloorInterior(scene, bab, parent, m, i, interiorY);
      } else {
        buildFloorInterior(scene, bab, parent, m, i, interiorY, {
          shellTopY: nextSlabUnder,
        });
      }
    }
  }

  // Exterior wrap stairs: continuous slab is the landing; flights skip door clear
  for (let i = 0; i < floors; i++) {
    const slabTop = i * FH + slabH;
    if (i < floors - 1) {
      buildFlight(scene, bab, parent, m, i, slabTop);
    }
  }
}

/**
 * Solar-pitched stage (no hole yet): column + console from a short stub, disc above ground.
 */
/** Pitched disc on a short column. Slot 2 is the pit now; kept for that study. */
export function buildPitchedSolarStage(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
): void {
  const stubTop = -0.4;
  const columnTop = EXCAVATE_COLUMN_TOP;
  buildColumnWithConsole(scene, bab, parent, m, stubTop, columnTop);
  mountPitchedSolarOnColumn(scene, bab, parent, m, columnTop);
}

/**
 * Stages with an open excavated shaft (terrain carve in walk).
 * After underground walls exist (rise-1), later stages are backfilled — no carve.
 */
export function stagesWithPit(): StageId[] {
  return ["excavate", "rise-1", "gantry"];
}


const WALK_STEP = 1.35;

function stageFloors(id: StageId): number {
  if (id === "rise-1") return 1;
  if (id === "rise-3") return 3;
  if (id === "tower-full") return TOWER_SPEC.floorsFull;
  return 0;
}

/** Walk scene content: construction stages strip vs finished habitat tower. */
export type WalkLayout = "stages" | "habitat";

/** Focus + 6 neighbors with ENU centers and per-hex Agrokruh yaw. */
export function habitatSites(focusCell: string): {
  cell: string;
  x: number;
  z: number;
  yaw: number;
}[] {
  return habitatClusterCells(focusCell).map((id) => {
    const c =
      id === focusCell ? { x: 0, z: 0 } : cellCenterEnu(id, focusCell);
    return { cell: id, x: c.x, z: c.z, yaw: h3AgroYaw(id) };
  });
}

/**
 * Walkable deck height at a world XZ (bridges + 15 m floor slabs), combined with terrain.
 * `footY` is current sole height — picks the highest surface you can step onto.
 * `layout: "habitat"` = full towers on focus + 6 neighbor hexes.
 */
export function walkSurfaceY(
  worldX: number,
  worldZ: number,
  terrainY: number,
  groundAt: (x: number, z: number) => number,
  footY: number,
  layout: WalkLayout = "stages",
  agroYaw = 0,
  focusCell: string | null = null,
  /** Floors of the tower standing on the cell origin (Build), in addition to the reference stages. */
  liveFloors = 0,
): number {
  const decks: number[] = [];

  type Site = { x: number; z: number; floors: number; isExcavate: boolean };
  const sites: Site[] =
    layout === "habitat"
      ? (focusCell ? habitatSites(focusCell) : [{ x: 0, z: 0, yaw: agroYaw, cell: "" }]).map(
          (h) => ({
            x: h.x,
            z: h.z,
            floors: TOWER_SPEC.floorsFull,
            isExcavate: false,
          }),
        )
      : STAGES.map((stage) => ({
          x: stage.x,
          z: stage.z,
          floors: stageFloors(stage.id),
          isExcavate: stage.id === "excavate",
        }));
  if (layout === "stages" && liveFloors > 0) {
    sites.unshift({ x: 0, z: 0, floors: liveFloors, isExcavate: false });
  }

  for (const stage of sites) {
    const floors = stage.floors;
    const isExcavate = stage.isExcavate;
    if (!isExcavate && floors < 1) continue;

    const lx = worldX - stage.x;
    const lz = worldZ - stage.z;
    const gy = groundAt(stage.x, stage.z);

    const innerZ = isExcavate ? POD.tubeDiameter * 0.6 : INNER_R - 0.05;
    const outerZ = OUTER_R + BRIDGE_OUTER_EXTRA;
    if (
      Math.abs(lx) <= BRIDGE_HALF_WIDTH + 0.05 &&
      lz >= innerZ - 0.2 &&
      lz <= outerZ + 0.15
    ) {
      decks.push(gy + BRIDGE_DECK_TOP);
    }

    if (!isExcavate && floors >= 1) {
      const ramp = entryRampY(lx, lz);
      if (ramp !== null) decks.push(gy + ramp);
    }

    // Door sill / threshold through floor-0 +Z wall (yaw 0) — grades bridge to landing
    if (
      floors >= 1 &&
      Math.abs(lx) <= DOOR_WIDTH_DOUBLE / 2 + 0.1 &&
      Math.abs(lz - INNER_R) <= 0.45
    ) {
      decks.push(gy + BRIDGE_DECK_TOP);
    }

    if (floors >= 1) {
      const r = Math.hypot(lx, lz);
      const doorClearHalf = gateHalfAng();
      const stairCutHalf = STAIR_CUT_HALF;
      const ang = Math.atan2(lz, lx);
      if (r <= FACADE_R + 0.08) {
        for (let i = 0; i < floors; i++) {
          // Interior disk top = y0 + SLAB_H
          decks.push(gy + i * FH + SLAB_H);
        }
      } else if (r <= OUTER_R + 0.08) {
        for (let i = 0; i < floors; i++) {
          const mainAng = Math.PI / 2 + floorYaw(i);
          // Balcony ring — skip stair-width CSG cut (left of door); door-front is slab
          const cutMid = mainAng - doorClearHalf - stairCutHalf;
          const inCutAng =
            Math.abs(angNormDiff(ang, cutMid)) <= stairCutHalf + 0.02;
          const inCutRad =
            r >= STAIR_R - TREAD_RADIAL / 2 - 0.08 &&
            r <= STAIR_R + TREAD_RADIAL / 2 + 0.08;
          if (i > 0 && inCutAng && inCutRad) continue;
          // Skip departure-floor slab on flight tread band (treads own the ring)
          if (
            i < floors - 1 &&
            Math.abs(r - STAIR_R) <= TREAD_RADIAL / 2 + 0.08
          ) {
            const fa = flightAngles(i);
            if (angOnFlightSpan(ang, fa.startAng, fa.endAng)) continue;
          }
          decks.push(gy + i * FH + SLAB_H);
        }
      }

      // Helical stair treads — hit test matches mesh footprint (run box / half-angle)
      if (Math.abs(r - STAIR_R) <= TREAD_RADIAL / 2 + 0.06) {
        for (let i = 0; i < floors - 1; i++) {
          const { mainAng, clear, startAng, nRisers, dAng, slabTop } =
            flightAngles(i);
          const run = Math.max(0.28, 2 * STAIR_R * Math.sin(Math.abs(dAng) / 2) * 1.2);
          const halfAng = Math.atan2(run / 2, STAIR_R) + 0.02;
          for (let s = 0; s < nRisers; s++) {
            const mid = startAng + dAng * (s + 0.5);
            if (Math.abs(angNormDiff(mid, mainAng)) < clear - 0.001) continue;
            if (Math.abs(angNormDiff(ang, mid)) <= halfAng) {
              decks.push(gy + slabTop + RISER * (s + 1));
            }
          }
        }
      }
    }
  }

  if (layout === "habitat") {
    const hubs = focusCell
      ? habitatSites(focusCell)
      : [{ x: 0, z: 0, yaw: agroYaw, cell: "" }];
    for (const hub of hubs) {
      for (const bed of agrokruhBeds(hub.yaw)) {
        const bx = hub.x + bed.x;
        const bz = hub.z + bed.z;
        const dx = worldX - bx;
        const dz = worldZ - bz;
        if (dx * dx + dz * dz <= (bed.r + 0.05) * (bed.r + 0.05)) {
          decks.push(groundAt(bx, bz) + AGRO_BED_H);
        }
      }
    }
  }

  const options = [terrainY, ...decks];
  let best = terrainY;
  for (const s of options) {
    if (s > footY + WALK_STEP) continue;
    if (s > best) best = s;
  }
  return best;
}

export function buildConstructionStrip(
  scene: Scene,
  bab: Bab,
  groundAt: (x: number, z: number) => number,
  ground: Mesh | null = null,
): TransformNode {
  const { TransformNode, DynamicTexture } = bab;
  const strip = new TransformNode("construction-strip", scene);
  const m = mats(scene, bab);
  const babWithTex = { ...bab, DynamicTexture };

  for (let stageIndex = 0; stageIndex < STAGES.length; stageIndex++) {
    const stage = STAGES[stageIndex]!;
    const gy = groundAt(stage.x, stage.z);
    const root = new TransformNode(stage.id, scene);
    root.parent = strip;
    root.position.set(stage.x, gy + 0.04, stage.z);

    if (stage.id === "solar-flat") {
      // Onshape solar_array: flat Ø20 disc + rim + roof console (same dims).
      if (!placeCadAssembly("solar_array", root, m, { name: "cad-solar-flat" })) {
        buildSolarPanel(scene, bab, root, m, false, 0, undefined, true);
      }
    } else if (stage.id === "excavate") {
      buildExcavateStage(scene, bab, root, m);
    } else if (stage.id === "rise-1") {
      buildRiseStage(scene, bab, root, m, 1);
    } else if (stage.id === "rise-3") {
      buildRiseStage(scene, bab, root, m, 3);
    } else if (stage.id === "tower-full") {
      buildRiseStage(scene, bab, root, m, TOWER_SPEC.floorsFull);
    } else if (stage.id === "gantry") {
      buildGantryStage(scene, bab, root, m, ground, stage.x, stage.z, gy);
    }

    addLabel(scene, babWithTex, root, stage.label, OUTER_R + 2);
  }

  return strip;
}

/**
 * Agrokruh around Habitat — farm R=60, pivots on a hex lattice (spacing 24 m), bed R=11.
 * Lattice yaw matches the H3 cell (beds toward vertices), snapped so a gap faces +Z entrance.
 * Circles: annuals / small perennials. Interspaces: food forest. Outer arc: light windbreak.
 * Cable/path radials: not meshed until Martin approves.
 */
const AGRO_FARM_R = 60;
const AGRO_BED_R = 11; // Ø22 m discs
const AGRO_PIVOT_SPACING = 24;
const AGRO_PATH_W = 2.5;
const AGRO_SPOKE_W = 3.0;
const AGRO_PATH_R1 = Math.max(
  OUTER_R + AGRO_PATH_W,
  AGRO_PIVOT_SPACING - AGRO_BED_R,
);
const AGRO_BED_H = 0.18;
const AGRO_CROP_H = 0.35;
const AGRO_ENTRANCE_ANG = Math.PI / 2;

export type AgroBed = { x: number; z: number; r: number };

function agroHexDist(q: number, r: number): number {
  return (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
}

/** Pointy-top axial → ENU before yaw; neighbor distance = AGRO_PIVOT_SPACING. */
function agroAxialLocal(q: number, r: number): { x: number; z: number } {
  const a = AGRO_PIVOT_SPACING;
  return {
    x: a * (q + r / 2),
    z: a * ((Math.sqrt(3) / 2) * r),
  };
}

/**
 * Yaw that aligns the Agrokruh hex lattice with the H3 cell outline.
 * Picks among the 6 vertex-aligned orientations the one whose gap is closest to +Z.
 */
export function h3AgroYaw(cell: string): number {
  const ring = hexRingEnu(cell);
  if (ring.length < 1) return 0;
  const p0 = ring[0]!;
  const base = Math.atan2(p0.z, p0.x);
  let best = base;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let m = 0; m < 6; m++) {
    const yaw = base + (m * Math.PI) / 3;
    for (let k = 0; k < 6; k++) {
      const gap = yaw + Math.PI / 6 + (k * Math.PI) / 3;
      const d = Math.abs(angNormDiff(gap, AGRO_ENTRANCE_ANG));
      if (d < bestScore) {
        bestScore = d;
        best = yaw;
      }
    }
  }
  return best;
}

/**
 * 18 Agrokruh pivots on a hex grid (6 + 12), rotated by `yaw` (from h3AgroYaw).
 */
export function agrokruhBeds(yaw = 0): AgroBed[] {
  const beds: AgroBed[] = [];
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  for (let q = -2; q <= 2; q++) {
    for (let r = -2; r <= 2; r++) {
      const d = agroHexDist(q, r);
      if (d !== 1 && d !== 2) continue;
      const local = agroAxialLocal(q, r);
      beds.push({
        x: local.x * c - local.z * s,
        z: local.x * s + local.z * c,
        r: AGRO_BED_R,
      });
    }
  }
  return beds;
}


function agroHash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function agroRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

function agroDist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/** Centroids of equilateral triangles (side ≈ pivot spacing) among pivots — tree pockets. */
function agroTreeSites(
  pivots: { x: number; z: number }[],
): { x: number; z: number }[] {
  const sites: { x: number; z: number }[] = [];
  const seen = new Set<string>();
  const n = pivots.length;
  const side = AGRO_PIVOT_SPACING;
  const tol = 0.85;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        const a = pivots[i]!;
        const b = pivots[j]!;
        const c = pivots[k]!;
        const dAb = Math.hypot(a.x - b.x, a.z - b.z);
        const dAc = Math.hypot(a.x - c.x, a.z - c.z);
        const dBc = Math.hypot(b.x - c.x, b.z - c.z);
        if (
          Math.abs(dAb - side) > tol ||
          Math.abs(dAc - side) > tol ||
          Math.abs(dBc - side) > tol
        ) {
          continue;
        }
        const x = (a.x + b.x + c.x) / 3;
        const z = (a.z + b.z + c.z) / 3;
        const key = `${x.toFixed(2)},${z.toFixed(2)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        sites.push({ x, z });
      }
    }
  }
  return sites;
}


/** Sample ground under a footprint; use max so large discs/trees are not buried in slopes. */
function groundClearanceAt(
  groundAt: (x: number, z: number) => number,
  x: number,
  z: number,
  radius = 0,
  lift = 0.06,
): number {
  let h = groundAt(x, z);
  if (radius > 0.05) {
    const rings = radius > 4 ? [0.35, 0.7, 1] : [0.6, 1];
    const n = radius > 4 ? 12 : 8;
    for (const f of rings) {
      const r = radius * f;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        h = Math.max(h, groundAt(x + Math.cos(a) * r, z + Math.sin(a) * r));
      }
    }
  }
  return h + lift;
}

/**
 * Fold the many small static props of one farm (bushes, trees, soil beds, crop
 * pads, pivots) into one mesh per material, in the farm's own space. Hundreds of
 * separate shadow casters and draw calls become a handful. Moving parts (arms,
 * crowd) are not matched by `pattern` and stay separate.
 */
function mergeStaticProps(root: TransformNode, pattern: RegExp, label: string): void {
  root.computeWorldMatrix(true);
  const toRoot = Matrix.Invert(root.getWorldMatrix());
  const groups = new Map<unknown, Mesh[]>();
  for (const node of root.getChildMeshes(false)) {
    const mesh = node as Mesh;
    if (!pattern.test(mesh.name) || mesh.getTotalVertices() <= 0 || !mesh.material) continue;
    const list = groups.get(mesh.material) ?? [];
    list.push(mesh);
    groups.set(mesh.material, list);
  }
  let n = 0;
  for (const meshes of groups.values()) {
    if (meshes.length < 2) continue;
    const parts: VertexData[] = [];
    let verts = 0;
    for (const mesh of meshes) {
      verts += mesh.getTotalVertices();
      const data = VertexData.ExtractFromMesh(mesh, false, false);
      data.transform(mesh.computeWorldMatrix(true).multiply(toRoot));
      parts.push(data);
    }
    const first = parts[0]!;
    const merged = new Mesh(`${label}-merged-${n++}`, root.getScene());
    first.merge(parts.slice(1), verts > 60000, false, false, true).applyToMesh(merged);
    merged.parent = root;
    merged.material = meshes[0]!.material;
    merged.isPickable = false;
    for (const mesh of meshes) mesh.dispose(false, false);
  }
}

const AGRO_STATIC = /agro-(bush2?|soil|crop|pivot|trunk|canopy)-\d+$/;

function buildAgrokruh(
  scene: Scene,
  bab: Bab,
  parent: TransformNode,
  m: ReturnType<typeof mats>,
  groundAt: (x: number, z: number) => number,
  yaw: number,
  cell: string,
  detail: "full" | "lod" = "full",
): void {
  const { MeshBuilder, TransformNode } = bab;
  const farm = new TransformNode("agrokruh", scene);
  farm.parent = parent;
  const originGy = groundAt(0, 0);
  const rand = agroRng(agroHash(cell) ^ 0xa9e0);

  const beds = agrokruhBeds(yaw);
  let bedExtent = 0;
  for (const bed of beds) {
    bedExtent = Math.max(bedExtent, Math.hypot(bed.x, bed.z) + bed.r);
  }

  // Gap angles: beds toward H3 vertices → gaps at yaw+30°+k·60° (circulation + cable).
  const gapAngs: number[] = [];
  for (let k = 0; k < 6; k++) {
    gapAngs.push(yaw + Math.PI / 6 + (k * Math.PI) / 3);
  }

  const nearGapRadial = (
    x: number,
    z: number,
    halfW: number,
    rMin: number,
  ): boolean => {
    const r = Math.hypot(x, z);
    if (r < rMin) return false;
    const ang = Math.atan2(z, x);
    for (const g of gapAngs) {
      if (Math.abs(angNormDiff(ang, g)) <= Math.atan2(halfW, Math.max(r, 1))) {
        return true;
      }
    }
    return false;
  };

  // No radial path/cable meshes until Martin approves a design (Bucky may suggest).

  const bedNodes: TransformNode[] = [];
  for (const [i, bed] of beds.entries()) {
    const node = new TransformNode(`agro-bed-${i}`, scene);
    node.parent = farm;
    node.position.set(
      bed.x,
      groundClearanceAt(groundAt, bed.x, bed.z, bed.r) - originGy,
      bed.z,
    );
    bedNodes.push(node);

    // Onshape agrokruh_kit parts are authored for the standard R=11 bed.
    const kitOk = bed.r === AGRO_BED_R;
    const agroKit = (part: string, name: string, make: () => Mesh): Mesh =>
      kitOk ? kitMesh("agrokruh_kit", part, name, make) : make();
    const soil = agroKit("Agro soil bed", `agro-soil-${i}`, () =>
      MeshBuilder.CreateCylinder(
        `agro-soil-${i}`,
        {
          height: AGRO_BED_H,
          diameter: bed.r * 2,
          tessellation: detail === "lod" ? 12 : 24,
        },
        scene,
      ),
    );
    soil.parent = node;
    soil.position.y = AGRO_BED_H / 2;
    soil.material = m.soil;
    soil.isPickable = false;
    soil.doNotSyncBoundingInfo = true;

    // Annuals / small perennials in-circle (placeholder crop pad).
    const crop = agroKit("Agro crop pad", `agro-crop-${i}`, () =>
      MeshBuilder.CreateCylinder(
        `agro-crop-${i}`,
        {
          height: AGRO_CROP_H,
          diameter: bed.r * 2 - 0.8,
          tessellation: detail === "lod" ? 10 : 16,
        },
        scene,
      ),
    );
    crop.parent = node;
    crop.position.y = AGRO_BED_H + AGRO_CROP_H / 2;
    crop.material = m.crop;
    crop.isPickable = false;

    const pivot = agroKit("Agro pivot", `agro-pivot-${i}`, () =>
      MeshBuilder.CreateCylinder(
        `agro-pivot-${i}`,
        { height: 1.1, diameter: 0.22, tessellation: 10 },
        scene,
      ),
    );
    pivot.parent = node;
    pivot.position.y = 0.55;
    pivot.material = m.rail;
    pivot.isPickable = false;
  }

  // 6 Agrokruh arms on random circles (seeded per cell).
  const armIdx = beds.map((_, i) => i);
  for (let i = armIdx.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = armIdx[i]!;
    armIdx[i] = armIdx[j]!;
    armIdx[j] = tmp;
  }
  const ARM_N = Math.min(6, armIdx.length);
  for (let a = 0; a < ARM_N; a++) {
    const bi = armIdx[a]!;
    const bed = beds[bi]!;
    const bedNode = bedNodes[bi]!;
    const yaw0 = rand() * Math.PI * 2;
    const wheelR = 0.55;
    // Wheel center on the bed perimeter; boom reaches the axle.
    const armLen = bed.r;
    const boomH = 1.5; // working height of the Agrokruh frame

    const armKit = (part: string, name: string, make: () => Mesh): Mesh =>
      bed.r === AGRO_BED_R ? kitMesh("agrokruh_kit", part, name, make) : make();
    const boomRoot = new TransformNode(`agro-arm-${bi}`, scene);
    boomRoot.parent = bedNode;
    boomRoot.rotation.y = yaw0;

    // Vertical mast to working height.
    const mast = armKit("Agro arm mast", `agro-arm-mast-${bi}`, () =>
      MeshBuilder.CreateCylinder(
        `agro-arm-mast-${bi}`,
        { height: boomH, diameter: 0.28, tessellation: 10 },
        scene,
      ),
    );
    mast.parent = boomRoot;
    mast.position.y = boomH / 2;
    mast.material = m.rail;
    mast.isPickable = false;
    mast.doNotSyncBoundingInfo = true;

    // Radial boom from hub toward rim (depth along local +Z).
    const boom = armKit("Agro arm boom", `agro-arm-boom-${bi}`, () =>
      MeshBuilder.CreateBox(
        `agro-arm-boom-${bi}`,
        { width: 0.32, height: 0.22, depth: Math.max(0.5, armLen - wheelR * 0.3) },
        scene,
      ),
    );
    boom.parent = boomRoot;
    boom.position.set(0, boomH, Math.max(0.5, armLen - wheelR * 0.3) / 2);
    boom.material = m.rail;
    boom.isPickable = false;
    boom.doNotSyncBoundingInfo = true;

    // Carriage / tool head just inside the wheel.
    const head = armKit("Agro arm head", `agro-arm-head-${bi}`, () =>
      MeshBuilder.CreateBox(
        `agro-arm-head-${bi}`,
        { width: 0.55, height: 0.4, depth: 0.65 },
        scene,
      ),
    );
    head.parent = boomRoot;
    head.position.set(0, boomH - 0.02, armLen - wheelR - 0.45);
    head.material = m.column;
    head.isPickable = false;
    head.doNotSyncBoundingInfo = true;

    // Drive wheel on the perimeter: axle radial (local Z), disk vertical in the
    // tangent plane so it rolls along the circle as the arm spins.
    const wheel = armKit("Agro arm wheel", `agro-arm-wheel-${bi}`, () =>
      MeshBuilder.CreateCylinder(
        `agro-arm-wheel-${bi}`,
        { height: 0.16, diameter: wheelR * 2, tessellation: 18 },
        scene,
      ),
    );
    wheel.parent = boomRoot;
    wheel.rotation.x = Math.PI / 2; // cylinder axis → local Z (radial axle)
    wheel.position.set(0, wheelR, armLen);
    wheel.material = m.rail;
    wheel.isPickable = false;
    wheel.doNotSyncBoundingInfo = true;

    // Drop from boom tip down to the perimeter wheel.
    const drop = armKit("Agro arm drop", `agro-arm-drop-${bi}`, () =>
      MeshBuilder.CreateCylinder(
        `agro-arm-drop-${bi}`,
        { height: Math.max(0.2, boomH - wheelR), diameter: 0.14, tessellation: 8 },
        scene,
      ),
    );
    drop.parent = boomRoot;
    drop.position.set(0, (boomH + wheelR) / 2, armLen);
    drop.material = m.rail;
    drop.isPickable = false;
    drop.doNotSyncBoundingInfo = true;

    // Slow spin so arms read as working units (full detail only).
    if (detail === "full") {
      markAnimated(boomRoot);
      const spin = (0.08 + rand() * 0.12) * (rand() < 0.5 ? 1 : -1);
      const observer = scene.onBeforeRenderObservable.add(() => {
        if (boomRoot.isDisposed()) {
          scene.onBeforeRenderObservable.remove(observer);
          return;
        }
        const dt = Math.min(0.05, scene.getEngine().getDeltaTime() / 1000);
        boomRoot.rotation.y += spin * dt;
      });
    }
  }

  // Food-forest pockets at triangle centroids. Clear path/stair + cable radials.
  if (detail === "lod") {
    mergeStaticProps(farm, AGRO_STATIC, "agro-props");
    return;
  }

  const pivots = [{ x: 0, z: 0 }, ...beds.map((b) => ({ x: b.x, z: b.z }))];
  const treeSites = agroTreeSites(pivots).filter((p) => {
    const r = Math.hypot(p.x, p.z);
    if (r < AGRO_PATH_R1 + 3.5 || r > AGRO_FARM_R - 3) return false;
    if (nearGapRadial(p.x, p.z, AGRO_SPOKE_W * 0.55, AGRO_PATH_R1)) return false;
    return true;
  });

  const plants = new TransformNode("agro-plants", scene);
  plants.parent = farm;

  const placeTree = (tx: number, tz: number, i: number): void => {
    const gy = groundClearanceAt(groundAt, tx, tz, 0.45) - originGy;
    const scale = 0.75 + rand() * 0.45;
    const trunkH = 1.6 * scale;
    const canopyR = 1.25 * scale;
    const node = new TransformNode(`agro-tree-${i}`, scene);
    node.parent = plants;
    node.position.set(tx, gy, tz);

    // Onshape proxies are authored at scale 1 → uniform `scale` on the mesh.
    const cadTrunk = cadPart("agrokruh_kit", "Tree trunk", `agro-trunk-${i}`);
    if (cadTrunk) cadTrunk.scaling.setAll(scale);
    const trunk =
      cadTrunk ??
      MeshBuilder.CreateCylinder(
        `agro-trunk-${i}`,
        { height: trunkH, diameter: 0.22 * scale, tessellation: 8 },
        scene,
      );
    trunk.parent = node;
    trunk.position.y = trunkH / 2;
    trunk.material = m.trunk;
    trunk.isPickable = false;

    const cadCanopy = cadPart("agrokruh_kit", "Tree canopy", `agro-canopy-${i}`);
    const canopyK = cadCanopy ? scale : 1;
    const canopy =
      cadCanopy ??
      MeshBuilder.CreateSphere(
        `agro-canopy-${i}`,
        { diameter: canopyR * 2, segments: 8 },
        scene,
      );
    canopy.parent = node;
    canopy.position.y = trunkH + canopyR * 0.55;
    canopy.scaling.set(canopyK, 0.85 * canopyK, canopyK);
    canopy.material = m.canopy;
    canopy.isPickable = false;
  };

  let treeIdx = 0;
  for (const site of treeSites) {
    // ×3 per triangular pocket (Martin density).
    const count = 3;
    for (let k = 0; k < count; k++) {
      const jitterR = k === 0 ? 0 : 0.6 + rand() * 0.9;
      const jitterA = rand() * Math.PI * 2;
      const tx = site.x + Math.cos(jitterA) * jitterR;
      const tz = site.z + Math.sin(jitterA) * jitterR;
      if (Math.hypot(tx, tz) < AGRO_PATH_R1 + 3.5) continue;
      if (nearGapRadial(tx, tz, AGRO_SPOKE_W * 0.55, AGRO_PATH_R1)) continue;
      let blocked = false;
      for (const bed of beds) {
        if (agroDist2(tx, tz, bed.x, bed.z) < (bed.r + 0.9) * (bed.r + 0.9)) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      placeTree(tx, tz, treeIdx++);
    }
  }

  // Biodiversity shrubs in leftover gaps (×≈5 ≈450). Clear beds / path / gap radials.
  const shrubClear = 0.55;
  const shrubMinSep = 1.35;
  const shrubPts: { x: number; z: number }[] = [];
  const attempts = 2800;
  for (let n = 0; n < attempts && shrubPts.length < 450; n++) {
    const ang = rand() * Math.PI * 2;
    const rad =
      AGRO_PATH_R1 +
      1.5 +
      rand() * Math.max(1, AGRO_FARM_R - AGRO_PATH_R1 - 5);
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    if (Math.hypot(x, z) > AGRO_FARM_R - 2.5) continue;
    if (nearGapRadial(x, z, AGRO_SPOKE_W * 0.55, AGRO_PATH_R1)) continue;

    let ok = true;
    for (const bed of beds) {
      if (
        agroDist2(x, z, bed.x, bed.z) <
        (bed.r + shrubClear) * (bed.r + shrubClear)
      ) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (const tr of treeSites) {
      if (agroDist2(x, z, tr.x, tr.z) < 2.4 * 2.4) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    for (const s of shrubPts) {
      if (agroDist2(x, z, s.x, s.z) < shrubMinSep * shrubMinSep) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    shrubPts.push({ x, z });
  }

  // Light outer windbreak just inside R=60, gaps on cable radials.
  const windR = AGRO_FARM_R - 2.2;
  for (let i = 0; i < 48; i++) {
    const ang = (i / 48) * Math.PI * 2 + rand() * 0.04;
    const x = Math.cos(ang) * windR;
    const z = Math.sin(ang) * windR;
    if (nearGapRadial(x, z, AGRO_SPOKE_W * 0.7, windR - 1)) continue;
    shrubPts.push({ x, z });
  }

  for (const [i, s] of shrubPts.entries()) {
    const gy = groundClearanceAt(groundAt, s.x, s.z, 0.35) - originGy;
    const scale = 0.55 + rand() * 0.7;
    const node = new TransformNode(`agro-shrub-${i}`, scene);
    node.parent = plants;
    node.position.set(s.x, gy, s.z);
    node.rotation.y = rand() * Math.PI * 2;

    const cadBush = cadPart("agrokruh_kit", "Shrub", `agro-bush-${i}`);
    const bushK = cadBush ? scale : 1;
    const bush =
      cadBush ??
      MeshBuilder.CreateSphere(
        `agro-bush-${i}`,
        { diameter: 1.1 * scale, segments: 6 },
        scene,
      );
    bush.parent = node;
    bush.position.y = 0.35 * scale;
    bush.scaling.set(1.15 * bushK, 0.7 * bushK, 1.05 * bushK);
    bush.material = m.shrub;
    bush.isPickable = false;

    if (rand() > 0.45) {
      const cadBush2 = cadPart("agrokruh_kit", "Shrub small", `agro-bush2-${i}`);
      const bush2K = cadBush2 ? scale : 1;
      const bush2 =
        cadBush2 ??
        MeshBuilder.CreateSphere(
          `agro-bush2-${i}`,
          { diameter: 0.75 * scale, segments: 6 },
          scene,
        );
      bush2.parent = node;
      bush2.position.set(
        (rand() - 0.5) * 0.45 * scale,
        0.28 * scale,
        (rand() - 0.5) * 0.45 * scale,
      );
      bush2.scaling.set(1.1 * bush2K, 0.65 * bush2K, 1.0 * bush2K);
      bush2.material = m.shrub;
      bush2.isPickable = false;
    }
  }

  mergeStaticProps(farm, AGRO_STATIC, "agro-props");
}

/** Finished habitat: full tower + Agrokruh on focus hex and each of 6 neighbors. */
export function buildHabitatStrip(
  scene: Scene,
  bab: Bab,
  groundAt: (x: number, z: number) => number,
  cell: string,
): TransformNode {
  const { TransformNode } = bab;
  const strip = new TransformNode("habitat-strip", scene);
  const m = mats(scene, bab);

  for (const hub of habitatSites(cell)) {
    const root = new TransformNode(`habitat-${hub.cell}`, scene);
    root.parent = strip;
    const gy = groundAt(hub.x, hub.z);
    root.position.set(hub.x, gy + 0.04, hub.z);
    const localGround = (lx: number, lz: number): number =>
      groundAt(hub.x + lx, hub.z + lz);
    const isFocus = hub.cell === cell;
    if (isFocus) {
      buildRiseStage(scene, bab, root, m, TOWER_SPEC.floorsFull, true);
      buildAgrokruh(scene, bab, root, m, localGround, hub.yaw, hub.cell, "full");
      spawnHabitatCrowd(scene, bab, root, localGround, hub.yaw);
    } else {
      buildRiseStageLod(scene, bab, root, m, TOWER_SPEC.floorsFull);
      buildAgrokruh(scene, bab, root, m, localGround, hub.yaw, hub.cell, "lod");
    }
    // Babylon mesh names must not collide across the 7 hex copies.
    const prefix = `${hub.cell}-`;
    for (const mesh of root.getChildMeshes(/* direct */ false)) {
      if (!mesh.name.startsWith(prefix)) mesh.name = prefix + mesh.name;
    }
    const kids = root.getChildTransformNodes
      ? root.getChildTransformNodes(false)
      : [];
    for (const node of kids) {
      if (node.name && !node.name.startsWith(prefix)) {
        node.name = prefix + node.name;
      }
    }
  }
  return strip;
}


/** Footprints for Look / MapLibre extrusion (lng/lat computed by caller). */
export function stageFootprints(): {
  id: StageId | "live-pod";
  x: number;
  z: number;
  radius: number;
  height: number;
  color: string;
}[] {
  const live = {
    id: "live-pod" as const,
    x: 0,
    z: 0,
    radius: Math.hypot(POD.width / 2, POD.length / 2),
    height: livePodExtrude(),
    color: "#6b4a32",
  };
  const demo = STAGES.map((s) => {
    const full = s.id === "tower-full";
    const floors =
      s.id === "rise-1"
        ? 1
        : s.id === "rise-3"
          ? 3
          : s.id === "gantry"
            ? GANTRY_FLOORS
            : full
              ? TOWER_SPEC.floorsFull
              : 0;
    const height =
      floors > 0
        ? floors * FH + 2
        : s.id.startsWith("solar")
          ? 1.5
          : s.id === "excavate"
            ? EXCAVATE_DEPTH
            : 2;
    return {
      id: s.id,
      x: s.x,
      z: s.z,
      radius: s.id.startsWith("solar") ? 6.5 : OUTER_R,
      height,
      color: floors > 0 ? "#c8c8c4" : s.id === "excavate" ? "#5a4a32" : "#1a2840",
    };
  });
  return [live, ...demo];
}

function livePodExtrude(): number {
  return POD.tubeHeightAboveGrade + 0.5;
}

export function towerHeight(): number {
  return TOWER_SPEC.floorsFull * FH + 2;
}

if (import.meta.hot) {
  // Placements change should re-evaluate this module so Walk gets fresh TOWER_SPEC/POD.
  import.meta.hot.accept("./placements", () => {
    import.meta.hot?.invalidate();
  });
  import.meta.hot.accept("./crowd", () => {
    import.meta.hot?.invalidate();
  });
  import.meta.hot.accept("./cad-assets", () => {
    import.meta.hot?.invalidate();
  });
}

