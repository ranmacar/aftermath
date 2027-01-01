/**
 * The cultivated ground around the pod. Same frame as the pod: +x east, +y up, +z north.
 * The door faces north, so the approach and the main beds are north of the house.
 * This is a picture of a farm, not a crop simulation.
 */

import { PLAYER, localDegrees, podShell } from "./pod-plan.ts";

export type FarmKind = "path" | "bed" | "crop" | "trunk" | "canopy" | "tank";

export type FarmPiece = {
  id: string;
  kind: FarmKind;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  d: number;
  collide: boolean;
};

export type FarmPlan = {
  pieces: FarmPiece[];
  /** Where Walk opens: on the path, looking south at the door. */
  approach: { x: number; z: number };
};

export const FARM_RGB: Record<FarmKind, [number, number, number]> = {
  path: [0.76, 0.68, 0.5],
  bed: [0.45, 0.32, 0.18],
  crop: [0.38, 0.58, 0.24],
  trunk: [0.36, 0.24, 0.14],
  canopy: [0.24, 0.46, 0.2],
  tank: [0.62, 0.7, 0.72],
};

export function farmCss(kind: FarmKind): string {
  const [r, g, b] = FARM_RGB[kind];
  const hex = (n: number) => Math.round(n * 255).toString(16).padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

type Shell = { width: number; depth: number };

export function buildFarm(shell: Shell = podShell()): FarmPlan {
  const pieces: FarmPiece[] = [];
  const doorZ = shell.depth / 2;
  const pathStart = doorZ + 0.8;
  const pathLen = 12;
  const pathW = 1.6;
  add(pieces, "path", "path", 0, 0.02, pathStart + pathLen / 2, pathW, 0.04, pathLen, false);

  const bedW = 2.2;
  const bedD = 4.6;
  const bedH = 0.24;
  const gap = 0.45;
  const bedX = pathW / 2 + gap + bedW / 2;
  const rowZ = [pathStart + 1.2 + bedD / 2, pathStart + 1.2 + bedD + 0.7 + bedD / 2];
  for (const [side, sign] of [["w", -1], ["e", 1]] as const) {
    for (const [i, z] of rowZ.entries()) {
      const id = `bed-${side}-${i}`;
      add(pieces, id, "bed", sign * bedX, bedH / 2, z, bedW, bedH, bedD, false);
      add(
        pieces,
        `crop-${side}-${i}`,
        "crop",
        sign * bedX,
        bedH + 0.18,
        z,
        bedW - 0.3,
        0.36,
        bedD - 0.3,
        false,
      );
    }
  }

  const southZ = -shell.depth / 2 - 0.9 - 1.6;
  for (const [side, sign] of [["w", -1], ["e", 1]] as const) {
    add(pieces, `bed-s-${side}`, "bed", sign * 1.7, bedH / 2, southZ, 2.6, bedH, 3.2, false);
    add(pieces, `crop-s-${side}`, "crop", sign * 1.7, bedH + 0.16, southZ, 2.2, 0.32, 2.7, false);
  }

  const trunk = (id: string, x: number, z: number) => {
    add(pieces, id, "trunk", x, 0.85, z, 0.28, 1.7, 0.28, true);
    add(pieces, `${id}-top`, "canopy", x, 2.2, z, 1.7, 1.15, 1.7, false);
  };
  const outer = bedX + bedW / 2 + 0.7;
  trunk("tree-nw", -outer, rowZ[0] ?? 0);
  trunk("tree-ne", outer, rowZ[0] ?? 0);
  trunk("tree-fw", -outer, rowZ[1] ?? 0);
  trunk("tree-fe", outer, rowZ[1] ?? 0);

  const tankX = shell.width / 2 + 1.35;
  add(pieces, "tank", "tank", tankX, 0.58, 0.4, 1.15, 1.16, 1.15, true);

  return {
    pieces,
    approach: { x: 0, z: pathStart + pathLen - 1.5 },
  };
}

/** Closed ring in degrees, same meter scale as the pod footprint. */
export function farmRing(lat: number, lng: number, piece: FarmPiece): [number, number][] {
  const corners: [number, number][] = [
    [piece.x - piece.w / 2, piece.z - piece.d / 2],
    [piece.x + piece.w / 2, piece.z - piece.d / 2],
    [piece.x + piece.w / 2, piece.z + piece.d / 2],
    [piece.x - piece.w / 2, piece.z + piece.d / 2],
    [piece.x - piece.w / 2, piece.z - piece.d / 2],
  ];
  return corners.map(([x, z]) => {
    const offset = localDegrees(lat, x, z);
    return [lng + offset.dLng, lat + offset.dLat];
  });
}

/** Empty when the farm sits outside the house and the path to the door is open. */
export function farmIssues(farm: FarmPlan = buildFarm(), shell: Shell = podShell()): string[] {
  const issues: string[] = [];
  if (!farm.pieces.some((piece) => piece.id === "path")) issues.push("missing path");
  const beds = farm.pieces.filter((piece) => piece.kind === "bed");
  if (beds.filter((piece) => piece.x < 0).length < 2) issues.push("missing beds west of the path");
  if (beds.filter((piece) => piece.x > 0).length < 2) issues.push("missing beds east of the path");
  if (!farm.pieces.some((piece) => piece.kind === "trunk")) issues.push("missing trees");

  for (const piece of farm.pieces) {
    if (overlapsShell(piece, shell)) issues.push(`${piece.id} overlaps the house`);
  }

  const doorZ = shell.depth / 2;
  for (let z = doorZ + 0.45; z <= farm.approach.z; z += 0.6) {
    for (const piece of farm.pieces) {
      if (!piece.collide) continue;
      if (blocksWalker(piece, 0, z)) issues.push(`${piece.id} blocks the approach at ${z.toFixed(1)}`);
    }
  }
  return issues;
}

function overlapsShell(piece: FarmPiece, shell: Shell): boolean {
  const ax0 = piece.x - piece.w / 2;
  const ax1 = piece.x + piece.w / 2;
  const az0 = piece.z - piece.d / 2;
  const az1 = piece.z + piece.d / 2;
  return ax0 < shell.width / 2 && -shell.width / 2 < ax1 && az0 < shell.depth / 2 && -shell.depth / 2 < az1;
}

function blocksWalker(piece: FarmPiece, x: number, z: number): boolean {
  if (piece.y + piece.h / 2 < 0.4) return false;
  return (
    Math.abs(x - piece.x) < piece.w / 2 + PLAYER.radius
    && Math.abs(z - piece.z) < piece.d / 2 + PLAYER.radius
  );
}

function add(
  out: FarmPiece[],
  id: string,
  kind: FarmKind,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  collide: boolean,
): void {
  out.push({ id, kind, x, y, z, w, h, d, collide });
}
