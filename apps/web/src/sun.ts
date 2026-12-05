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
 * Clouds. One layout feeds both the sky shader and the daylight, so a cloud
 * that crosses the sun is the same cloud that dims the light. Each puff is a
 * camera-facing sprite (see cloud-shader.ts); the sun test is made on that same
 * sprite, in the plane the viewer sees.
 */
export type CloudPuff = {
  /** Plan angle around the cloud deck centre, before the deck turns. */
  angle: number;
  /** Plan radius from the deck centre, metres. */
  radius: number;
  /** Altitude of the puff centre above the deck origin, metres. */
  height: number;
  /** Radius of the dense core, metres. The sprite reaches `CLOUD_REACH` times this. */
  size: number;
  /** Width over height of the cloud. */
  aspect: number;
  /** Peak opacity of the core, 0..1. Thin puffs dim the sun less. */
  density: number;
  /** Shape seed for the noise. */
  seed: number;
};

/** Sprite half-extent over `size`. The shader and the sun test both use it. */
export const CLOUD_REACH = 1.7;

/** Small deterministic generator, so the layout is the same everywhere. */
function layoutRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCloudLayout(): CloudPuff[] {
  const rand = layoutRng(0xc10d5);
  const puffs: CloudPuff[] = [];
  // Near field: billowy cumulus overhead and around you.
  const near = 16;
  for (let i = 0; i < near; i++) {
    puffs.push({
      angle: ((i + rand() * 0.7) / near) * Math.PI * 2,
      radius: 25 + rand() * 195,
      height: 62 + rand() * 50,
      size: 20 + rand() * 18,
      aspect: 1.15 + rand() * 0.75,
      density: 0.7 + rand() * 0.3,
      seed: rand() * 10,
    });
  }
  // Far bank: wider, lower, thinner clouds that sit toward the horizon.
  const far = 10;
  for (let i = 0; i < far; i++) {
    puffs.push({
      angle: ((i + rand() * 0.6) / far) * Math.PI * 2 + 0.3,
      radius: 250 + rand() * 100,
      height: 50 + rand() * 40,
      size: 38 + rand() * 24,
      aspect: 1.6 + rand() * 0.9,
      density: 0.55 + rand() * 0.3,
      seed: rand() * 10,
    });
  }
  return puffs;
}

export const CLOUD_PUFFS: readonly CloudPuff[] = makeCloudLayout();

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
 * Vertical squash of a sprite seen at `elev` (sine of its elevation): clouds
 * near the horizon are seen edge-on and look flat. The shader uses the same curve.
 */
export function puffFlatten(elev: number): number {
  return 0.42 + 0.58 * smoothstep(0.05, 0.6, elev);
}

/**
 * How much cloud sits on the line from `eye` to the sun, 0 (clear) to 1
 * (fully covered). The ray is carried to the plane of each sprite (the one that
 * faces the eye) and judged by how deep inside its ellipse it lands, with the
 * same squash the sprite is drawn with. Smooth in the eye, the sun and the deck
 * turn, so light never pops.
 */
export function cloudCover(
  eye: { x: number; y: number; z: number },
  toSun: { east: number; north: number; up: number },
  deckYaw: number,
  puffs: readonly CloudPuff[] = CLOUD_PUFFS,
): number {
  if (toSun.up <= 0.02) return 0;
  // Scene axes: x east, y up, z north.
  const sx = toSun.east;
  const sy = toSun.up;
  const sz = toSun.north;
  let clear = 1;
  for (const puff of puffs) {
    const c = puffCentre(puff, deckYaw);
    const dx = c.x - eye.x;
    const dy = c.y - eye.y;
    const dz = c.z - eye.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist < 1) continue;
    const vx = dx / dist;
    const vy = dy / dist;
    const vz = dz / dist;
    const facing = sx * vx + sy * vy + sz * vz;
    if (facing <= 0.05) continue;
    // Sun ray point in the sprite plane, relative to the puff centre.
    const k = dist / facing;
    const ox = sx * k - dx;
    const oy = sy * k - dy;
    const oz = sz * k - dz;
    // Sprite axes, the same as the vertex shader builds.
    const hl = Math.hypot(vx, vz);
    const rx = hl > 0.001 ? vz / hl : 1;
    const rz = hl > 0.001 ? -vx / hl : 0;
    const ux = vy * rz;
    const uy = vz * rx - vx * rz;
    const uz = -vy * rx;
    const x = (ox * rx + oz * rz) / puff.aspect;
    const y = (ox * ux + oy * uy + oz * uz) / puffFlatten(vy);
    const inside =
      puff.density * (1 - smoothstep(puff.size * 0.45, puff.size * 1.05, Math.hypot(x, y)));
    clear *= 1 - inside;
  }
  return 1 - clear;
}

export type CloudTint = {
  /** Colour of the sunlit side. */
  lit: { r: number; g: number; b: number };
  /** Colour of the side away from the light: grey-blue by day, violet at dusk. */
  shade: { r: number; g: number; b: number };
  /** Horizon haze the far clouds melt into. */
  haze: { r: number; g: number; b: number };
  /** Overall opacity of the layer. */
  opacity: number;
};

function mix3(
  a: { r: number; g: number; b: number },
  b: { r: number; g: number; b: number },
  t: number,
): { r: number; g: number; b: number } {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}

export type SunGlow = {
  /** Quad half-size (m at the sun's distance): where the glow fades to nothing. */
  glowR: number;
  /** Solid core radius as a fraction of glowR. */
  coreFrac: number;
  /** 0 = razor limb, 1 = very soft limb. */
  soft: number;
  coreI: number;
  glowI: number;
  core: { r: number; g: number; b: number };
  glow: { r: number; g: number; b: number };
};

/**
 * Sun disc and glow for a given sky. Near the horizon the glow is larger and
 * warmer; under cloud the core dims and blurs and the glow spreads and thins.
 * `elevation` is the sun's angle above the horizon in radians, `cover` is 0..1.
 */
export function sunGlow(look: LightLook, elevation: number, cover: number): SunGlow {
  const c = Math.min(1, Math.max(0, cover));
  const low = 1 - smoothstep(0, 0.6, elevation);
  const warm = Math.min(1, look.warmth);
  const glowR = (95 + 130 * low) * (1 + 0.45 * c);
  const coreR = 17 + 5 * low;
  const sky = look.sky;
  const hot = { r: 1, g: 0.55 + 0.25 * (1 - low), b: 0.26 + 0.3 * (1 - low) };
  const glowBase = mix3(look.sun, hot, 0.45 * Math.max(warm, low * 0.6));
  return {
    glowR,
    coreFrac: coreR / glowR,
    soft: 0.4 + 0.45 * c,
    coreI: (0.8 + 0.2 * (1 - low)) * (1 - 0.88 * c) * smoothstep(0.008, 0.04, elevation),
    glowI: (0.3 + 0.32 * low + 0.12 * warm) * (1 - 0.3 * c) * smoothstep(0.008, 0.08, elevation),
    core: { r: look.sun.r, g: look.sun.g * 0.98, b: look.sun.b * 0.92 },
    glow: mix3(glowBase, sky, 0.22),
  };
}

/**
 * Cloud colours for the time of day. White tops by day, gold and pink low sun,
 * dark violet-grey at night with a faint moonlit edge.
 */
export function cloudTint(look: LightLook): CloudTint {
  const day = look.day;
  const warm = look.warmth;
  const moonLit = { r: 0.3, g: 0.36, b: 0.52 };
  const dayLit = {
    r: look.sun.r,
    g: look.sun.g * (1 - 0.12 * warm),
    b: look.sun.b * (1 - 0.06 * warm),
  };
  const lit = mix3(moonLit, dayLit, day);
  const nightShade = { r: 0.05, g: 0.06, b: 0.11 };
  const dayShade = { r: 0.5, g: 0.58, b: 0.72 };
  const duskShade = { r: 0.5, g: 0.38, b: 0.5 };
  const shade = mix3(mix3(nightShade, dayShade, day), duskShade, 0.75 * warm);
  return { lit, shade, haze: look.sky, opacity: 0.82 + 0.16 * day };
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
