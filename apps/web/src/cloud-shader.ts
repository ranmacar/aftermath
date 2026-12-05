/**
 * Sky clouds as camera-facing sprites shaded in the fragment shader: a few
 * octaves of value noise shape a billowy cumulus with a flat base, and a short
 * march toward the light gives bright tops, grey-blue undersides and a silver
 * rim. One shared material, one small quad per puff (layout in sun.ts).
 *
 * The vertex shader builds the sprite from the camera, squashed toward the
 * horizon with the same curve as `puffFlatten`, and `cloudCover` in sun.ts
 * judges the sun on that same sprite, so what dims the sun is what you see.
 */
import { CLOUD_REACH } from "./sun";

export const CLOUD_VERT = /* glsl */ `
precision highp float;
attribute vec3 position;
attribute vec4 color;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 cameraPosition;
uniform vec3 uSunDir;
varying vec2 vQ;
varying vec4 vData;
varying vec2 vL;
varying float vDist;

void main() {
  vec3 c = (world * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 d = c - cameraPosition;
  float dist = length(d);
  vec3 v = d / dist;
  float hl = length(v.xz);
  vec3 right = hl > 0.001 ? vec3(v.z, 0.0, -v.x) / hl : vec3(1.0, 0.0, 0.0);
  vec3 up = cross(v, right);
  float squash = 0.42 + 0.58 * smoothstep(0.05, 0.6, v.y);
  float size = color.w;
  float asp = color.z;
  vec3 p = c + right * (position.x * size * ${CLOUD_REACH.toFixed(2)} * asp)
             + up * (position.y * size * ${CLOUD_REACH.toFixed(2)} * squash);
  gl_Position = viewProjection * vec4(p, 1.0);
  vQ = position.xy * ${CLOUD_REACH.toFixed(2)};
  vData = vec4(color.x, color.y, asp, 0.0);
  vec3 L = normalize(uSunDir);
  vL = vec2(dot(L, right) / asp, dot(L, up) / squash);
  vDist = dist;
}
`;

/** `OCT` noise octaves and `TAPS` light-march steps are set per device. */
export const CLOUD_FRAG = /* glsl */ `
precision highp float;
varying vec2 vQ;
varying vec4 vData;
varying vec2 vL;
varying float vDist;
uniform vec3 uLit;
uniform vec3 uShade;
uniform vec3 uHaze;
uniform float uOpacity;
uniform float uTime;

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float fbm(vec2 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < OCT; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return s;
}

// Density at q, in cloud units: radius 1 is the dense core.
float dens(vec2 q, float seed) {
  vec2 p = q;
  p.y *= p.y > 0.0 ? 1.1 : 2.1;          // domed top, flat base
  float r = length(p);
  vec2 s = vec2(seed * 3.7, seed * 1.9);
  float big = fbm(q * 1.5 + s + vec2(uTime * 0.010, uTime * 0.004));
  float fine = fbm(q * 3.6 + s * 1.3 - vec2(uTime * 0.018, uTime * 0.006));
  float shape = 1.0 - r + (big - 0.5) * 1.0 + (fine - 0.5) * 0.7;
  float box = max(abs(q.x), abs(q.y));
  return clamp(shape * 2.2, 0.0, 1.0) * (1.0 - smoothstep(${(CLOUD_REACH - 0.25).toFixed(2)}, ${CLOUD_REACH.toFixed(2)}, box));
}

void main() {
  float seed = vData.x;
  float d0 = dens(vQ, seed);
  if (d0 < 0.01) discard;
  // Short march toward the light: how much cloud sits between this point and it.
  vec2 L = vL / max(length(vL), 0.001);
  float occ = 0.0;
  for (int k = 1; k <= TAPS; k++) {
    occ += dens(vQ + L * (float(k) * 0.17), seed);
  }
  float light = exp(-occ * 0.8);
  float edge = (1.0 - d0) * light;
  vec3 col = mix(uShade, uLit, light);
  col += uLit * edge * 0.35;                       // silver rim on the lit edges
  col = mix(col, uShade * 0.9, (1.0 - d0) * (1.0 - light) * 0.3);
  float far = smoothstep(180.0, 420.0, vDist);
  col = mix(col, uHaze, far * 0.55);
  float alpha = smoothstep(0.02, 0.55, d0) * vData.y * uOpacity * (1.0 - far * 0.5);
  gl_FragColor = vec4(col, alpha);
}
`;

/**
 * Sun as one additive billboard: a soft-limbed core inside a wide warm glow that
 * fades to nothing at the quad edge, so it blends into whatever sky is behind it.
 * Sizes and colours come from `sunGlow` in sun.ts.
 */
export const SUN_VERT = /* glsl */ `
precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec2 vQ;

void main() {
  vQ = position.xy;
  gl_Position = viewProjection * world * vec4(position, 1.0);
}
`;

export const SUN_FRAG = /* glsl */ `
precision highp float;
varying vec2 vQ;
uniform vec3 uCore;
uniform vec3 uGlow;
uniform float uCoreFrac;
uniform float uSoft;
uniform float uCoreI;
uniform float uGlowI;

void main() {
  float r = length(vQ);
  if (r >= 1.0) discard;
  float core = 1.0 - smoothstep(uCoreFrac * (1.0 - uSoft), uCoreFrac * (1.0 + 0.35 * uSoft), r);
  // Limb darkening: a touch dimmer toward the edge of the disc.
  core *= mix(0.86, 1.0, 1.0 - smoothstep(0.0, uCoreFrac, r));
  float fade = 1.0 - smoothstep(0.55, 1.0, r);
  float glow = (exp(-r * r * 16.0) * 0.6 + pow(1.0 - r, 2.4) * 0.5) * fade;
  gl_FragColor = vec4(uCore * core * uCoreI + uGlow * glow * uGlowI, 1.0);
}
`;
