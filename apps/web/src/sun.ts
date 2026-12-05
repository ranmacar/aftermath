/**
 * Daylight for the walk scene. ENU: +x east, +y up, +z north.
 * Declination defaults to a mild northern summer so the arc is readable
 * away from the equator. Pass 0 to test the equinox cardinals.
 */

const DEG = Math.PI / 180;

export type SunVector = {
  /** Unit vector from the ground toward the sun. */
  east: number;
  north: number;
  up: number;
  /** Radians above the horizon. Negative at night. */
  elevation: number;
};

export type LightLook = {
  /** Unit vector the light travels (from the sun or moon, toward the ground). */
  x: number;
  y: number;
  z: number;
  /** 0 is night, 1 is full day. */
  day: number;
  /** 1 is night. */
  night: number;
  /** How golden the low sun is, 0 at noon. */
  warmth: number;
  shadows: boolean;
  sun: { r: number; g: number; b: number; intensity: number };
  sky: { r: number; g: number; b: number };
  /** Hemispheric fill, kept low so the sun's shadows stay visible. */
  hemi: number;
  fogDensity: number;
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Solar position. `hours` is 0–24, noon at 12. */
export function sunVector(latDeg: number, hours: number, declinationDeg = 12): SunVector {
  const lat = latDeg * DEG;
  const dec = declinationDeg * DEG;
  const ha = (hours - 12) * 15 * DEG;
  const upRaw =
    Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha);
  const east = -Math.sin(ha) * Math.cos(dec);
  const north =
    Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(ha);
  const len = Math.hypot(east, upRaw, north) || 1;
  const up = upRaw / len;
  return {
    east: east / len,
    north: north / len,
    up,
    elevation: Math.asin(clamp(up, -1, 1)),
  };
}

function unit(x: number, y: number, z: number): { x: number; y: number; z: number } {
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

/**
 * Sun while it is up, a low moon opposite it at night.
 * Shadows stay on only once the sun is clear of the horizon.
 */
export function lightLook(latDeg: number, hours: number, declinationDeg = 12): LightLook {
  const sun = sunVector(latDeg, hours, declinationDeg);
  const day = smoothstep(-0.1, 0.2, sun.elevation);
  const warmth = day * (1 - smoothstep(0.04, 0.45, Math.max(sun.elevation, 0)));
  let light = unit(-sun.east, -sun.up, -sun.north);
  if (sun.up < 0.04) {
    const horiz = Math.hypot(sun.east, sun.north) || 1;
    const el = 0.42;
    const moonEast = (-sun.east / horiz) * Math.cos(el);
    const moonNorth = (-sun.north / horiz) * Math.cos(el);
    const moonUp = Math.sin(el);
    light = unit(-moonEast, -moonUp, -moonNorth);
  }
  const sky = {
    r: clamp(0.025 + 0.43 * day + 0.32 * warmth, 0, 1),
    g: clamp(0.035 + 0.59 * day + 0.06 * warmth, 0, 1),
    b: clamp(0.07 + 0.76 * day - 0.18 * warmth, 0, 1),
  };
  return {
    ...light,
    day,
    night: 1 - day,
    warmth,
    shadows: day > 0.45,
    sun: {
      r: 1,
      g: clamp(0.97 - 0.32 * warmth, 0, 1),
      b: clamp(0.9 - 0.55 * warmth, 0, 1),
      intensity: 0.1 + 1.15 * day,
    },
    sky,
    hemi: 0.14 + 0.28 * day,
    fogDensity: 0.0042 + 0.0024 * (1 - day),
  };
}

/** One real day of the walk clock, in seconds. Short enough to watch the light move. */
export const DAY_SECONDS = 180;

export function wrapHours(hours: number): number {
  return ((hours % 24) + 24) % 24;
}

export function formatClock(hours: number): string {
  const wrapped = wrapHours(hours);
  const h = Math.floor(wrapped);
  const m = Math.floor((wrapped - h) * 60 + 1e-6) % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
