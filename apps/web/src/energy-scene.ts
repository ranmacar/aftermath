/**
 * Lightweight 3D preview of the configured tower and farm for the Energy calculator.
 * Uses Babylon.js (already in @aftermath/web) with simple low-poly primitives, one engine/canvas,
 * and clean mesh disposal on every config rebuild. No new canon elements.
 */
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { MeshBuilder } from "@babylonjs/core/Meshes/meshBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { Scene } from "@babylonjs/core/scene";
import { DESIGN, type Config } from "./energy-model";
import { FARM_DESIGN, type FarmConfig, type FarmGeometry } from "./farm-model";

export type EnergySceneHandle = {
  update: (cfg: Config, fcfg: FarmConfig, geo: FarmGeometry) => void;
  setActive: (active: boolean) => void;
  resize: () => void;
  dispose: () => void;
};

/** Deterministic low-poly tree positions inside the site boundary, outside the tower and crop circles. */
function treeSpots(geo: FarmGeometry, forestShare: number): { x: number; z: number; scale: number }[] {
  if (forestShare <= 0.01) return [];
  const apothem = (FARM_DESIGN.hexEdge * Math.sqrt(3)) / 2;
  const normals = [Math.PI / 6, Math.PI / 2, (5 * Math.PI) / 6];
  const step = 9.5;
  const maxR = geo.layout === "circle" ? FARM_DESIGN.farmRadius - 2.5 : FARM_DESIGN.hexEdge - 2.5;
  const candidates: { x: number; z: number; h: number }[] = [];
  for (let gx = -maxR; gx <= maxR; gx += step) {
    for (let gz = -maxR; gz <= maxR; gz += step) {
      // Deterministic jitter from grid coords
      const hash = Math.abs(Math.sin(gx * 12.9898 + gz * 78.233) * 43758.5453) % 1;
      const hash2 = Math.abs(Math.sin(gx * 39.346 + gz * 11.135) * 24634.6345) % 1;
      const x = gx + (hash - 0.5) * 4.5;
      const z = gz + (hash2 - 0.5) * 4.5;
      const dist = Math.hypot(x, z);
      if (dist < DESIGN.outerDiameter / 2 + 2.5) continue;
      if (geo.layout === "circle") {
        if (dist > FARM_DESIGN.farmRadius - 2) continue;
      } else {
        let inside = true;
        for (const ang of normals) {
          if (Math.abs(x * Math.cos(ang) + z * Math.sin(ang)) > apothem - 2) { inside = false; break; }
        }
        if (!inside) continue;
      }
      let hitsBed = false;
      for (const b of geo.circles) {
        if (Math.hypot(x - b.x, z - b.z) < b.r + 1.4) { hitsBed = true; break; }
      }
      if (hitsBed) continue;
      candidates.push({ x, z, h: hash });
    }
  }
  candidates.sort((a, b) => a.h - b.h);
  const keep = Math.round(candidates.length * Math.max(0, Math.min(1, forestShare)));
  return candidates.slice(0, keep).map((p) => ({ x: p.x, z: p.z, scale: 0.85 + p.h * 0.5 }));
}

export function createEnergyScene(canvas: HTMLCanvasElement): EnergySceneHandle {
  let engine: Engine;
  try {
    engine = new Engine(canvas, true, { preserveDrawingBuffer: false, stencil: false, antialias: true }, true);
  } catch {
    return { update() {}, setActive() {}, resize() {}, dispose() {} };
  }
  const scene = new Scene(engine);
  scene.clearColor = new Color4(0.08, 0.10, 0.07, 1);

  const camera = new ArcRotateCamera("energy-cam", -Math.PI / 3, 1.02, 155, new Vector3(0, 6, 0), scene);
  camera.lowerBetaLimit = 0.18;
  camera.upperBetaLimit = Math.PI / 2 - 0.06;
  camera.lowerRadiusLimit = 35;
  camera.upperRadiusLimit = 280;
  camera.wheelDeltaPercentage = 0.03;
  camera.pinchDeltaPercentage = 0.008;
  camera.attachControl(canvas, true);

  const hemi = new HemisphericLight("energy-hemi", new Vector3(0.2, 1, 0.3), scene);
  hemi.intensity = 0.85;
  hemi.groundColor = new Color3(0.18, 0.22, 0.15);
  const sun = new DirectionalLight("energy-sun", new Vector3(-0.6, -1, -0.5), scene);
  sun.intensity = 0.65;

  const mat = (name: string, r: number, g: number, b: number, alpha = 1): StandardMaterial => {
    const m = new StandardMaterial(name, scene);
    m.diffuseColor = new Color3(r, g, b);
    m.specularColor = new Color3(0.08, 0.08, 0.08);
    m.alpha = alpha;
    return m;
  };

  const mMeadow = mat("e-meadow", 0.24, 0.31, 0.18);
  const mRim = mat("e-rim", 0.50, 0.60, 0.38);
  const mBed = mat("e-bed", 0.34, 0.46, 0.22);
  const mSoil = mat("e-soil", 0.25, 0.22, 0.16);
  const mTree = mat("e-tree", 0.18, 0.36, 0.16);
  const mTrunk = mat("e-trunk", 0.32, 0.24, 0.16);
  const mWall = mat("e-wall", 0.80, 0.78, 0.72);
  const mGround = mat("e-ground", 0.64, 0.56, 0.44);
  const mSlab = mat("e-slab", 0.58, 0.58, 0.55);
  const mGlass = mat("e-glass", 0.55, 0.78, 0.88, 0.48);
  const mSolar = mat("e-solar", 0.12, 0.18, 0.28);
  const mTube = mat("e-tube", 0.78, 0.62, 0.32);

  let rootNode: TransformNode | null = null;
  let active = false;
  let lastLayout: string | null = null;

  const renderLoop = () => scene.render();
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => engine.resize()) : null;
  ro?.observe(canvas);

  function update(cfg: Config, fcfg: FarmConfig, geo: FarmGeometry): void {
    if (rootNode) {
      rootNode.dispose(false, false);
      rootNode = null;
    }
    const root = new TransformNode("energy-root", scene);
    rootNode = root;

    // 1. Site ground pad (60 m circle or H3 res-10 hex)
    if (geo.layout === "circle") {
      const pad = MeshBuilder.CreateCylinder("site-circle", { diameter: FARM_DESIGN.farmRadius * 2, height: 0.4, tessellation: 48 }, scene);
      pad.position.y = -0.2; pad.material = mMeadow; pad.parent = root;
      const rim = MeshBuilder.CreateTorus("site-rim", { diameter: FARM_DESIGN.farmRadius * 2, thickness: 0.6, tessellation: 48 }, scene);
      rim.position.y = 0.05; rim.material = mRim; rim.parent = root;
    } else {
      const pad = MeshBuilder.CreateCylinder("site-hex", { diameter: FARM_DESIGN.hexEdge * 2, height: 0.4, tessellation: 6 }, scene);
      pad.position.y = -0.2; pad.material = mMeadow; pad.parent = root;
      const rim = MeshBuilder.CreateTorus("site-rim", { diameter: FARM_DESIGN.hexEdge * 2, thickness: 0.6, tessellation: 6 }, scene);
      rim.position.y = 0.05; rim.material = mRim; rim.parent = root;
    }

    // 2. Tower (heated drum, floor balcony slabs, atrium glass, 35° pitched solar disc)
    const floors = Math.max(1, Math.round(cfg.floors));
    const towerH = floors * DESIGN.floorH;
    const gfH = Math.min(towerH, DESIGN.floorH);
    const gf = MeshBuilder.CreateCylinder("tower-ground", { diameter: DESIGN.wallDiameter, height: gfH, tessellation: 24 }, scene);
    gf.position.y = gfH / 2; gf.material = mGround; gf.parent = root;
    if (towerH > DESIGN.floorH) {
      const upperH = towerH - DESIGN.floorH;
      const drum = MeshBuilder.CreateCylinder("tower-drum", { diameter: DESIGN.wallDiameter, height: upperH, tessellation: 24 }, scene);
      drum.position.y = DESIGN.floorH + upperH / 2; drum.material = mWall; drum.parent = root;
    }

    for (let i = 0; i <= floors; i++) {
      const slab = MeshBuilder.CreateCylinder("slab-" + i, { diameter: DESIGN.outerDiameter, height: 0.28, tessellation: 24 }, scene);
      slab.position.y = i * DESIGN.floorH + 0.14; slab.material = mSlab; slab.parent = root;
    }

    // Solar disc as in stages.ts: hinged on its low (south, −Z) rim at the top slab and pitched up to the north
    // (rotation.x = −pitch, +Z high), so it faces south. Centre lift = R·sin(pitch), shift = −R·(1 − cos(pitch)).
    const pitch = (DESIGN.roofPitchDeg * Math.PI) / 180;
    const roofR = DESIGN.outerDiameter / 2;
    const discY = towerH + 0.28 + roofR * Math.sin(pitch) + 0.08;
    const discZ = -roofR * (1 - Math.cos(pitch));
    const roof = MeshBuilder.CreateCylinder("solar-disc", { diameter: DESIGN.outerDiameter, height: 0.3, tessellation: 32 }, scene);
    roof.rotation.x = -pitch;
    roof.position.set(0, discY, discZ);
    roof.material = mSolar; roof.parent = root;

    // Atrium glass under the disc: a ring on the drum, kept below the pitched plane at its lowest (south) point.
    const lowUnder = discY + (-DESIGN.wallDiameter / 2 - discZ) * Math.tan(pitch) - 0.2 - towerH - 0.28;
    const atriumH = Math.max(0.3, lowUnder);
    const atrium = MeshBuilder.CreateCylinder("atrium", { diameter: DESIGN.wallDiameter, height: atriumH, tessellation: 24 }, scene);
    atrium.position.y = towerH + 0.28 + atriumH / 2; atrium.material = mGlass; atrium.parent = root;

    // 3. Crop circles (Agrokruh beds) + pivot posts
    for (let i = 0; i < geo.circles.length; i++) {
      const b = geo.circles[i]!;
      const rim = MeshBuilder.CreateCylinder("bed-rim-" + i, { diameter: b.r * 2, height: 0.16, tessellation: 20 }, scene);
      rim.position.set(b.x, 0.08, b.z); rim.material = mSoil; rim.parent = root;
      const crop = MeshBuilder.CreateCylinder("bed-" + i, { diameter: Math.max(1, b.r * 2 - FARM_DESIGN.cropInset), height: 0.3, tessellation: 20 }, scene);
      crop.position.set(b.x, 0.18, b.z); crop.material = mBed; crop.parent = root;
      if (cfg.earthTubes) {
        const post = MeshBuilder.CreateCylinder("et-" + i, { diameter: 0.55, height: 1.1, tessellation: 8 }, scene);
        post.position.set(b.x, 0.65, b.z); post.material = mTube; post.parent = root;
      }
    }

    // 4. Food forest trees in interspaces (scaled by forestShare)
    const trees = treeSpots(geo, fcfg.forestShare);
    for (let i = 0; i < trees.length; i++) {
      const tr = trees[i]!;
      const trunk = MeshBuilder.CreateCylinder("tr-" + i, { diameter: 0.45 * tr.scale, height: 2.2 * tr.scale, tessellation: 6 }, scene);
      trunk.position.set(tr.x, 1.1 * tr.scale, tr.z); trunk.material = mTrunk; trunk.parent = root;
      const crown = MeshBuilder.CreateSphere("cr-" + i, { diameter: 4.2 * tr.scale, segments: 5 }, scene);
      crown.position.set(tr.x, 3.3 * tr.scale, tr.z); crown.material = mTree; crown.parent = root;
    }

    // Auto-fit camera target & distance when layout changes
    camera.target.y = Math.min(20, towerH * 0.25);
    if (lastLayout !== geo.layout) {
      lastLayout = geo.layout;
      camera.radius = geo.layout === "hex" ? 178 : 152;
    }
    engine.resize();
    scene.render();
  }

  return {
    update,
    setActive(on: boolean) {
      if (on === active) return;
      active = on;
      if (on) {
        engine.resize();
        engine.runRenderLoop(renderLoop);
      } else {
        engine.stopRenderLoop(renderLoop);
      }
    },
    resize: () => engine.resize(),
    dispose() {
      ro?.disconnect();
      engine.stopRenderLoop(renderLoop);
      scene.dispose();
      engine.dispose();
    },
  };
}
