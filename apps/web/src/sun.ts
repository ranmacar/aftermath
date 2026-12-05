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

/**
 * Clouds. One layout feeds both the meshes in the sky and the daylight, so a
 * cloud that crosses the sun is the same cloud that dims the light.
 */
export type CloudPuff = {
  /** Plan angle around the cloud deck centre, before the deck turns. */
  angle: number;
  /** Plan radius from the deck centre, metres. */
  radius: number;
  /** Altitude of the puff centre above the deck origin, metres. */
  height: number;
  /** Plan radius of the whole puff (its blobs together), metres. */
  size: number;
  /** Blob count. Only the meshes care. */
  blobs: number;
};

export const CLOUD_PUFFS: readonly CloudPuff[] = Array.from({ length: 14 }, (_, i) => ({
  angle: (i / 14) * Math.PI * 2 + 0.35,
  radius: 52 + ((i * 5) % 7) * 24,
  height: 58 + (i % 4) * 16,
  size: 20 + (i % 3) * 4,
  blobs: 3 + (i % 2),
}));

/** Puff centre after the deck has turned by `deckYaw` radians (Babylon rotation.y). */
export function puffCentre(
  puff: CloudPuff,
  deckYaw: number,
): { x: number; y: number; z: number } {
  // Babylon rotation.y = θ maps plan angle a to a − θ.
  const a = puff.angle - deckYaw;
  return { x: Math.cos(a) * puff.radius, y: puff.height, z: Math.sin(a) * puff.radius };
}

/**
 * How much cloud sits on the line from `eye` to the sun, 0 (clear) to 1
 * (fully covered). Each puff is a disc at its own altitude: the ray is carried
 * up to that altitude and judged by how deep inside the disc it lands.
 * Smooth in the eye, the sun and the deck turn, so light never pops.
 */
export function cloudCover(
  eye: { x: number; y: number; z: number },
  toSun: { east: number; north: number; up: number },
  deckYaw: number,
  puffs: readonly CloudPuff[] = CLOUD_PUFFS,
): number {
  if (toSun.up <= 0.02) return 0;
  let clear = 1;
  for (const puff of puffs) {
    const c = puffCentre(puff, deckYaw);
    const t = (c.y - eye.y) / toSun.up;
    if (t <= 0) continue;
    const px = eye.x + toSun.east * t;
    const pz = eye.z + toSun.north * t;
    const d = Math.hypot(px - c.x, pz - c.z);
    const inside = 1 - smoothstep(puff.size * 0.45, puff.size * 1.05, d);
    clear *= 1 - inside;
  }
  return 1 - clear;
}

export type CloudLight = {
  /** Multiplier on direct sun intensity. */
  sun: number;
  /** Shadow darkness (0 black, 1 no shadow) for a given base darkness. */
  shadowDarkness: number;
  /** Multiplier on the hemispheric fill. */
  hemi: number;
};

/**
 * Light under cloud: the sun drops hard, its shadows wash out toward the fill,
 * and the ambient dims a little. `cover` is 0..1 from `cloudCover`.
 */
export function cloudLight(cover: number, baseDarkness = 0.5): CloudLight {
  const c = clamp(cover, 0, 1);
  return {
    sun: 1 - 0.72 * c,
    shadowDarkness: baseDarkness + (0.92 - baseDarkness) * c,
    hemi: 1 - 0.14 * c,
  };
}
