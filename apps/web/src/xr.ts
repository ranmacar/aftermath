/**
 * VR (WebXR immersive-vr) helpers with no Babylon and no DOM at import time, so node can test them.
 * The Babylon wiring lives in walk-xr.ts; walk.ts shows the "Enter VR" button.
 *
 * ?vr=1 shows the button even when the support check says no (or is slow); ?vr=0 hides it.
 * Without the param the button appears only when navigator.xr.isSessionSupported("immersive-vr") is true.
 */

export type VrParam = "auto" | "force" | "off";

const ON = new Set(["1", "true", "yes", "on"]);
const OFF = new Set(["0", "false", "no", "off"]);

/** `?vr=` from a query string: "force" for 1/true/yes/on (or a bare `?vr`), "off" for 0/false/no/off, else "auto". */
export function vrParam(search: string): VrParam {
  const q = new URLSearchParams(search);
  if (!q.has("vr")) return "auto";
  const raw = (q.get("vr") ?? "").trim().toLowerCase();
  if (raw === "" || ON.has(raw)) return "force";
  if (OFF.has(raw)) return "off";
  return "auto";
}

/** The part of navigator.xr we use. */
export type XrSystemLike = { isSessionSupported?: (mode: string) => Promise<boolean> } | null | undefined;

/**
 * True when the browser can start an immersive-vr session. Never throws: a missing navigator.xr,
 * a rejected promise (e.g. blocked by permissions policy) or a check slower than `timeoutMs` count as "no".
 */
export async function immersiveVrSupported(xr: XrSystemLike, timeoutMs = 4000): Promise<boolean> {
  if (!xr || typeof xr.isSessionSupported !== "function") return false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const check = Promise.resolve(xr.isSessionSupported("immersive-vr")).then((v) => v === true);
    const timeout = new Promise<boolean>((resolve) => {
      timer = setTimeout(() => resolve(false), timeoutMs);
    });
    return await Promise.race([check, timeout]);
  } catch {
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** Show the Enter VR button? `force` always, `off` never, `auto` only when supported. */
export function showVrButton(param: VrParam, supported: boolean): boolean {
  if (param === "force") return true;
  if (param === "off") return false;
  return supported;
}

// ---- locomotion

/** teleport + snap turn is the comfort default; smooth walks with the left stick (snap turn stays on the right). */
export type Locomotion = "teleport" | "smooth";
export const LOCOMOTION_KEY = "aftermath:vr-move";

export function parseLocomotion(raw: string | null | undefined): Locomotion {
  return (raw ?? "").trim().toLowerCase() === "smooth" ? "smooth" : "teleport";
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

export function readLocomotion(storage: StorageLike | null | undefined): Locomotion {
  try {
    return parseLocomotion(storage?.getItem(LOCOMOTION_KEY));
  } catch {
    return "teleport";
  }
}

export function writeLocomotion(storage: StorageLike | null | undefined, value: Locomotion): void {
  try {
    storage?.setItem(LOCOMOTION_KEY, value);
  } catch {
    /* private mode / quota */
  }
}

export function otherLocomotion(value: Locomotion): Locomotion {
  return value === "smooth" ? "teleport" : "smooth";
}

/** 30° per snap: a common comfort setting. */
export const SNAP_ANGLE = Math.PI / 6;
/** Thumbstick deflection that fires a snap turn, and the one it must drop below to fire again. */
export const SNAP_ON = 0.7;
export const SNAP_OFF = 0.3;
/** Smooth locomotion ignores the stick inside this radius (stick drift). */
export const STICK_DEAD = 0.15;

export type SnapState = { armed: boolean };

/**
 * One snap turn per flick: returns the yaw to add (radians, +right) or 0, and re-arms only after the
 * stick comes back toward the centre. Mutates `state`.
 */
export function snapTurnStep(state: SnapState, axisX: number, angle = SNAP_ANGLE): number {
  const a = Math.abs(axisX);
  if (state.armed && a >= SNAP_ON) {
    state.armed = false;
    return axisX > 0 ? angle : -angle;
  }
  if (!state.armed && a <= SNAP_OFF) state.armed = true;
  return 0;
}

/**
 * Smooth-locomotion step on the ground plane for a head yaw (radians, Babylon's left-handed Y-up:
 * yaw 0 looks down +Z, +yaw turns right). Gamepad axes: x +right, y +down, so pushing forward is y < 0.
 * The stick's own magnitude scales the speed; inside the dead zone nothing moves.
 */
export function smoothMoveDelta(
  yaw: number,
  axisX: number,
  axisY: number,
  speed: number,
  dt: number,
  dead = STICK_DEAD,
): { dx: number; dz: number } {
  const mag = Math.hypot(axisX, axisY);
  if (mag <= dead || dt <= 0) return { dx: 0, dz: 0 };
  const scale = Math.min(1, (mag - dead) / (1 - dead)) / mag;
  const fwd = -axisY * scale;
  const right = axisX * scale;
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  // forward = (sin yaw, cos yaw), right = (cos yaw, -sin yaw) in x/z.
  const dx = (fwd * s + right * c) * speed * dt;
  const dz = (fwd * c - right * s) * speed * dt;
  return { dx, dz };
}

// ---- performance

/**
 * Quest budget. 72 Hz gives 13.9 ms a frame (90 Hz only 11.1 ms) and this scene is fill-rate and
 * draw-call heavy, so 72 is the target. Shadows: one 1024 map per cascade, cascades only to 80 m.
 */
export const XR_PERF = {
  targetFrameRate: 72,
  shadowMapSize: 1024,
  shadowMaxZ: 80,
  /** 0 none … 1 max. Edges of the lens are blurry anyway; 0.5 saves fill rate without visible steps. */
  foveation: 0.5,
  /** The degrade step raises foveation to this. */
  foveationMax: 1,
  degradedShadowMapSize: 512,
} as const;

export function frameBudgetMs(hz: number): number {
  return hz > 0 ? 1000 / hz : Infinity;
}

/**
 * The frame rate to ask the headset for: `wanted` when it is offered, else the highest offered rate below it,
 * else the lowest offered rate. Null when the session does not expose a list (keep the device default).
 */
export function pickFrameRate(supported: ArrayLike<number> | null | undefined, wanted = XR_PERF.targetFrameRate): number | null {
  if (!supported || supported.length === 0) return null;
  const rates = Array.from(supported).filter((r) => Number.isFinite(r) && r > 0).sort((a, b) => a - b);
  if (rates.length === 0) return null;
  if (rates.includes(wanted)) return wanted;
  const below = rates.filter((r) => r < wanted);
  return below.length ? below[below.length - 1]! : rates[0]!;
}

/**
 * Over-budget fallback: 0 = normal XR settings, 1 = max foveation, 2 = also halve the shadow maps.
 * Moves one step after `holdS` seconds averaging more than 10% over budget; never steps back
 * (no oscillation, and the scene does not get cheaper on its own).
 */
export type PerfWatch = { step: 0 | 1 | 2; overS: number; avgMs: number };

export function newPerfWatch(): PerfWatch {
  return { step: 0, overS: 0, avgMs: 0 };
}

export function perfWatchStep(w: PerfWatch, frameMs: number, budgetMs: number, holdS = 3): boolean {
  if (!(frameMs > 0) || !Number.isFinite(frameMs)) return false;
  // Exponential moving average over roughly half a second.
  w.avgMs = w.avgMs === 0 ? frameMs : w.avgMs + (frameMs - w.avgMs) * 0.05;
  if (w.step >= 2) return false;
  if (w.avgMs > budgetMs * 1.1) w.overS += frameMs / 1000;
  else w.overS = 0;
  if (w.overS >= holdS) {
    w.step = (w.step + 1) as 1 | 2;
    w.overS = 0;
    return true;
  }
  return false;
}

/** Walkable meshes the teleport arc may land on (floors, slabs, decks, ramps, the terrain), by mesh name. */
export function isTeleportFloorName(name: string): boolean {
  const n = name.toLowerCase();
  if (n.startsWith("cad-tpl")) return false; // CAD templates (instanced from, never shown)
  if (n.startsWith("lbl-")) return false; // floating stage labels ("Rise 3 floors")
  if (/lod-/.test(n)) return false; // far tower LODs: one slab for many floors
  return /(^|-)ground$|floor|slab|deck|ramp|entry-sill|sill-cap|dig-beam|berm|backfill|roofinfill/.test(n);
}

/** Solid meshes the teleport arc may not pass through (so you cannot teleport through a wall into a room). */
export function isTeleportBlockerName(name: string): boolean {
  const n = name.toLowerCase();
  if (n.startsWith("cad-tpl")) return false;
  return /wall|facade|partition|glass|door|column|windowframe/.test(n);
}
