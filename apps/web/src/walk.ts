import { currentQuest, type Settlement } from "@aftermath/sim";
import { cellOrigin, habitatClusterCells, hexRingEnuRelative } from "./geo";
import {
  CLOUD_PUFFS,
  DAY_SECONDS,
  cloudCover,
  cloudLight,
  cloudTint,
  formatClock,
  lightLook,
  sunGlow,
  sunVector,
  wrapHours,
} from "./sun";
import { isUnderAnimated } from "./animated";
import { CLOUD_FRAG, CLOUD_VERT, SUN_FRAG, SUN_VERT } from "./cloud-shader";
import { INTERACT, POD } from "./placements";
import { applyQuest, awaken } from "./settlement-store";
import { loadTerrainPatch, samplePatch } from "./terrain";
import {
  EXCAVATE_DEPTH,
  EXCAVATE_DIAMETER,
  STAGES,
  stagesWithPit,
  buildBuriedPod,
  buildConstructionStrip,
  buildHabitatStrip,
  buildLiveTower,
  h3AgroYaw,
  walkSurfaceY,
  BRIDGE_DECK_TOP,
  BRIDGE_HALF_WIDTH,
  type WalkLayout,
} from "./stages";
import { cadPart, preloadCadAssets, useCadGlbs } from "./cad-assets";
import { attachTouchLook } from "./touch-look";
import { carveTerrainPit, setTerrainPitFraction } from "./carve";
import { type LoopUi, loopToSettlement, mountLoop } from "./loop-ui";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { t } from "./i18n";
import type { WalkXr } from "./walk-xr";
import {
  type Locomotion,
  type XrSystemLike,
  immersiveVrSupported,
  otherLocomotion,
  readLocomotion,
  showVrButton,
  vrParam,
  writeLocomotion,
} from "./xr";

type WalkHandle = {
  /** loop: run the demo loop (pod panel) on the Build layout instead of the hold-to-complete quests. */
  open(cell: string, layout?: WalkLayout, opts?: { loop?: boolean }): void;
  close(): void;
};

const HOLD_S = 1.2;

const CAM_KEY = "aftermath-walk-cam";

type CamPose = {
  cell: string;
  layout: WalkLayout;
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
};

/** Live Walk scene — strip can hot-reload without disposing engine/camera. */
type ActiveWalkSession = {
  cell: string;
  layout: WalkLayout;
  agroYaw: number;
  scene: unknown;
  bab: unknown;
  groundAt: (x: number, z: number) => number;
  ground: Mesh | null;
  strip: {
    dispose: (doNotRecurse?: boolean, disposeMaterialAndTextures?: boolean) => void;
    getChildMeshes?: (directDescendantsOnly?: boolean) => Mesh[];
    getChildren: () => { name: string; getChildMeshes?: (directDescendantsOnly?: boolean) => Mesh[] }[];
  };
  /** Reattach shadow casters after the strip is hot-reloaded. */
  bindShadows?: () => void;
  camera: {
    position: { x: number; y: number; z: number; set: (x: number, y: number, z: number) => void };
    rotation: { x: number; y: number; z: number };
  };
};


let activeWalk: ActiveWalkSession | null = null;

function readCam(cell: string, layout: WalkLayout): CamPose | null {
  try {
    const raw = sessionStorage.getItem(CAM_KEY);
    if (!raw) return null;
    const pose = JSON.parse(raw) as CamPose;
    if (pose.cell !== cell) return null;
    const poseLayout = pose.layout ?? "stages";
    if (poseLayout !== layout) return null;
    if (![pose.x, pose.y, pose.z, pose.rx, pose.ry, pose.rz].every(Number.isFinite)) {
      return null;
    }
    return { ...pose, layout: poseLayout };
  } catch {
    return null;
  }
}

function writeCam(
  cell: string,
  layout: WalkLayout,
  camera: ActiveWalkSession["camera"],
): void {
  const pose: CamPose = {
    cell,
    layout,
    x: camera.position.x,
    y: camera.position.y,
    z: camera.position.z,
    rx: camera.rotation.x,
    ry: camera.rotation.y,
    rz: camera.rotation.z,
  };
  try {
    sessionStorage.setItem(CAM_KEY, JSON.stringify(pose));
  } catch {
    /* private mode / quota */
  }
}

function applyCam(camera: ActiveWalkSession["camera"], pose: CamPose): void {
  camera.position.set(pose.x, pose.y, pose.z);
  camera.rotation.x = pose.rx;
  camera.rotation.y = pose.ry;
  camera.rotation.z = pose.rz;
}

async function rebuildWalkStrip(
  stagesMod?: typeof import("./stages"),
): Promise<void> {
  const session = activeWalk;
  if (!session) {
    console.info("[walk] HMR: no active Walk session — skip strip rebuild");
    return;
  }
  writeCam(session.cell, session.layout, session.camera);
  try {
    const stages = stagesMod ?? (await import("./stages"));
    // Dispose hierarchy so old doors/walls do not linger beside the new strip.
    session.strip.dispose(false, true);
    const scene = session.scene as Parameters<typeof buildConstructionStrip>[0];
    const bab = session.bab as Parameters<typeof buildConstructionStrip>[1];
    if (useCadGlbs()) {
      await preloadCadAssets(scene);
    }
    session.strip =
      session.layout === "habitat"
        ? stages.buildHabitatStrip(scene, bab, session.groundAt, session.cell)
        : stages.buildConstructionStrip(
            scene,
            bab,
            session.groundAt,
            session.ground,
          );
    session.bindShadows?.();
    const pose = readCam(session.cell, session.layout);
    if (pose) applyCam(session.camera, pose);
    console.info(`[walk] ${session.layout} strip hot-reloaded`);
  } catch (err) {
    console.error("[walk] strip HMR failed", err);
  }
}

if (import.meta.hot) {
  // Use the fresh module from the accept callback (dynamic import can be stale).
  import.meta.hot.accept("./stages", (mod) => {
    void rebuildWalkStrip(
      mod as typeof import("./stages") | undefined,
    );
  });
  import.meta.hot.accept("./placements", () => {
    void import("./stages").then((mod) => rebuildWalkStrip(mod));
  });
  import.meta.hot.accept("./cad-assets", () => {
    void import("./stages").then((mod) => rebuildWalkStrip(mod));
  });
  // Fallback: if Vite applies the update but accept does not fire, still rebuild.
  import.meta.hot.on("vite:afterUpdate", (ev) => {
    const updates = (ev as { updates?: { path: string }[] }).updates ?? [];
    const hit = updates.some(
      (u) => u.path.includes("/stages") || u.path.includes("/placements"),
    );
    if (hit) void rebuildWalkStrip();
  });
}


/**
 * Phones report DPR 3 (iPhone) / 2.6 (Pixel). A CAD scene at that size costs
 * about four times the fill rate. Cap touch at 1.5x and desktop at 2x.
 */
function capPixelRatio(eng: { setHardwareScalingLevel: (level: number) => void }): void {
  const coarse =
    typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
  const dpr = typeof devicePixelRatio === "number" ? devicePixelRatio : 1;
  const cap = coarse ? 1.5 : 2;
  if (dpr > cap) eng.setHardwareScalingLevel(1 / cap);
}

/**
 * Static meshes keep a frozen world matrix and a sphere cull. Anything under a
 * node marked `animated` (gantry stage, spinning arms, the crowd, see
 * animated.ts), or driven by Babylon animations, billboards or skeletons,
 * stays live so it keeps moving and culling correctly.
 */
function sealStatic(root: {
  getChildMeshes?: (directDescendantsOnly?: boolean) => Mesh[];
}): number {
  const meshes = root.getChildMeshes?.(false) ?? [];
  let sealed = 0;
  for (const mesh of meshes) {
    if (mesh.isDisposed() || mesh.isWorldMatrixFrozen) continue;
    if (isUnderAnimated(mesh)) continue;
    if (mesh.billboardMode !== 0 || mesh.skeleton || mesh.animations.length > 0) continue;
    mesh.freezeWorldMatrix();
    mesh.refreshBoundingInfo(true);
    mesh.doNotSyncBoundingInfo = true;
    // AbstractMesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY
    mesh.cullingStrategy = 1;
    sealed += 1;
  }
  return sealed;
}

/** `?debug` on the page URL exposes the scene on `window.__walk` and logs shadow stats. */
const DEBUG_WALK =
  typeof location !== "undefined" && new URLSearchParams(location.search).has("debug");

export function attachWalk(handlers: { onLook?: () => void; onMap?: () => void; onFarm?: (cell: string) => void } = {}): WalkHandle {
  const overlayNode = document.getElementById("walk");
  const canvasNode = document.getElementById("walk-canvas");
  const labelNode = document.getElementById("walk-label");
  const lookBtn = document.getElementById("walk-look");
  const mapBtn = document.getElementById("walk-map");
  const actBtn = document.getElementById("walk-act");
  const actLabelNode = document.getElementById("walk-act-label");
  if (
    !(overlayNode instanceof HTMLElement) ||
    !(canvasNode instanceof HTMLCanvasElement) ||
    !(labelNode instanceof HTMLElement) ||
    !(lookBtn instanceof HTMLElement) ||
    !(mapBtn instanceof HTMLElement) ||
    !(actBtn instanceof HTMLElement) ||
    !(actLabelNode instanceof HTMLElement)
  ) {
    throw new Error("missing walk markup");
  }
  const stickNode = document.getElementById("walk-stick");
  const knobNode = document.getElementById("walk-stick-knob");
  const jumpNode = document.getElementById("walk-jump");
  if (
    !(stickNode instanceof HTMLElement) ||
    !(knobNode instanceof HTMLElement) ||
    !(jumpNode instanceof HTMLButtonElement)
  ) {
    throw new Error("missing walk touch markup");
  }
  const stick: HTMLElement = stickNode;
  const knob: HTMLElement = knobNode;
  const jump: HTMLButtonElement = jumpNode;
  // Touch: the Jump button is Space (tap jumps, hold flies), the stick moves, drag looks; no run.
  const helpNode = document.getElementById("walk-help");
  if (helpNode && typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches) {
    helpNode.textContent = t("walk.help.touch");
  }

  const overlay: HTMLElement = overlayNode;
  const canvas: HTMLCanvasElement = canvasNode;
  const label: HTMLElement = labelNode;
  const look: HTMLElement = lookBtn;
  const map: HTMLElement = mapBtn;
  const act: HTMLElement = actBtn;
  const actLabel: HTMLElement = actLabelNode;
  // VR (Quest browser etc.): shown only when the browser can start immersive-vr, or with ?vr=1.
  const vrBtn = document.getElementById("walk-vr");
  const vrMoveBtn = document.getElementById("walk-vr-move");
  const vrStore = ((): Storage | null => {
    try {
      return typeof localStorage === "undefined" ? null : localStorage;
    } catch {
      return null;
    }
  })();
  let locomotion: Locomotion = readLocomotion(vrStore);
  let walkXr: WalkXr | null = null;
  let lazyXr: (() => Promise<WalkXr>) | null = null;
  let vrSupported: Promise<boolean> | null = null;
  let openGen = 0;
  const syncVrMoveBtn = (): void => {
    if (!vrMoveBtn) return;
    const key = locomotion === "smooth" ? "vr.move.smooth" : "vr.move.teleport";
    vrMoveBtn.dataset.i18n = key; // the language switcher re-reads this
    vrMoveBtn.textContent = t(key);
  };
  const hideVr = (): void => {
    if (vrBtn) vrBtn.hidden = true;
    if (vrMoveBtn) vrMoveBtn.hidden = true;
  };
  const dropXr = (): void => {
    lazyXr = null;
    walkXr?.dispose();
    walkXr = null;
    hideVr();
  };

  let stickX = 0;
  let stickY = 0;
  let stickPointer: number | null = null;
  const STICK_R = 46;
  let pressJump: (down: boolean) => void = () => {};

  const placeKnob = (dx: number, dy: number): void => {
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  };

  const resetStick = (): void => {
    stickX = 0;
    stickY = 0;
    stickPointer = null;
    placeKnob(0, 0);
  };

  const moveStick = (e: PointerEvent): void => {
    const rect = stick.getBoundingClientRect();
    let dx = e.clientX - (rect.left + rect.width / 2);
    let dy = e.clientY - (rect.top + rect.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > STICK_R) {
      dx = (dx / len) * STICK_R;
      dy = (dy / len) * STICK_R;
    }
    stickX = dx / STICK_R;
    stickY = -dy / STICK_R;
    placeKnob(dx, dy);
  };

  stick.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    stickPointer = e.pointerId;
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener("pointermove", (e) => {
    if (e.pointerId !== stickPointer) return;
    e.preventDefault();
    moveStick(e);
  });
  const endStick = (e: PointerEvent): void => {
    if (e.pointerId !== stickPointer) return;
    resetStick();
  };
  stick.addEventListener("pointerup", endStick);
  stick.addEventListener("pointercancel", endStick);

  // Hold controls: no long-press callout, text selection or double-tap zoom.
  // They run on pointer events, so cancelling the touch defaults is safe.
  for (const el of [stick, jump, act]) {
    el.addEventListener(
      "touchstart",
      (e) => {
        if (e.cancelable) e.preventDefault();
      },
      { passive: false },
    );
    el.addEventListener("contextmenu", (e) => e.preventDefault());
  }

  jump.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    jump.setPointerCapture(e.pointerId);
    pressJump(true);
  });
  const endJump = (e: PointerEvent): void => {
    if (!jump.hasPointerCapture(e.pointerId)) return;
    pressJump(false);
  };
  jump.addEventListener("pointerup", endJump);
  jump.addEventListener("pointercancel", endJump);

  let engine: {
    stopRenderLoop: () => void;
    dispose: () => void;
    resize: () => void;
    getDeltaTime: () => number;
    getFps: () => number;
    runRenderLoop: (fn: () => void) => void;
  } | null = null;
  let sceneDispose: (() => void) | null = null;
  let open = false;
  let actHeld = false;
  let actProgress = 0;
  let cellId: string | null = null;
  let settlement: Settlement | null = null;
  let loopUi: LoopUi | null = null;
  let loopMode = false;

  function close(): void {
    if (!open) return;
    open = false;
    overlay.classList.remove("is-open");
    overlay.setAttribute("aria-hidden", "true");
    act.hidden = true;
    actHeld = false;
    actProgress = 0;
    loopUi?.dispose();
    loopUi = null;
    openGen += 1;
    dropXr();
    sceneDispose?.();
    sceneDispose = null;
    engine?.stopRenderLoop();
    engine?.dispose();
    engine = null;
  }

  async function openCell(
    cell: string,
    layout: WalkLayout = "stages",
    withLoop = false,
  ): Promise<void> {
    const modeLabel = t(layout === "habitat" ? "mode.habitat" : withLoop ? "mode.loop" : "mode.walk");
    // Same cell + same layout: rebuild strip in place (HMR / refresh).
    // Layout change (Walk ↔ Habitat) needs a full remount — terrain size differs.
    if (
      open &&
      cellId === cell &&
      activeWalk &&
      activeWalk.cell === cell &&
      activeWalk.layout === layout &&
      loopMode === withLoop &&
      engine
    ) {
      activeWalk.agroYaw = layout === "habitat" ? h3AgroYaw(cell) : 0;
      writeCam(cell, layout, activeWalk.camera);
      await rebuildWalkStrip();
      label.textContent = `${modeLabel} · ${cell}`;
      return;
    }
    open = true;
    cellId = cell;
    overlay.classList.add("is-open");
    overlay.setAttribute("aria-hidden", "false");
    label.textContent = `${modeLabel} · ${t("walk.loadingTerrain")}`;
    settlement = awaken(cell);

    const patch = await loadTerrainPatch(
      cell,
      layout === "habitat" ? 420 : 180,
      65,
    );
    const {
      Engine,
      Scene,
      UniversalCamera,
      HemisphericLight,
      DirectionalLight,
      ShadowGenerator,
      CascadedShadowGenerator,
      PointLight,
      Vector3,
      Color3,
      Color4,
      MeshBuilder,
      StandardMaterial,
      Scene: SceneClass,
      Texture,
      VertexBuffer,
      VertexData,
      TransformNode,
      DynamicTexture,
      ShaderMaterial,
      Mesh,
    } = await import("@babylonjs/core");

    if (!open || cellId !== cell) return;
    label.textContent = `${modeLabel} · ${cell}`;
    const gen = ++openGen;
    dropXr();
    sceneDispose?.();
    engine?.dispose();

    const eng = new Engine(canvas, true, {
      preserveDrawingBuffer: false,
      stencil: true,
      adaptToDeviceRatio: true,
      powerPreference: "high-performance",
    });
    capPixelRatio(eng);
    engine = eng;
    const scene = new Scene(eng);
    scene.skipPointerMovePicking = true;
    scene.gravity = new Vector3(0, -0.9, 0);
    scene.collisionsEnabled = true;
    scene.clearColor = new Color4(0.45, 0.62, 0.82, 1);

    const light = new HemisphericLight("sky", new Vector3(0.2, 1, 0.1), scene);
    light.intensity = 0.35;
    light.groundColor = new Color3(0.22, 0.18, 0.13);
    const interior = new PointLight("pod-light", new Vector3(0, 2.4, 0), scene);
    interior.intensity = 0.55;
    interior.diffuse = new Color3(1, 0.92, 0.75);
    // Sun moves with the clock. Its shadow cascades are fitted to the camera
    // view once the camera exists, further down.
    const sun = new DirectionalLight("sun", new Vector3(0.45, -1, 0.2), scene);
    sun.position = new Vector3(-40, 80, -20);
    sun.intensity = 1.05;
    const coarse =
      typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
    // The sun is one additive billboard: soft-limbed core in a warm glow (see sunGlow).
    const sunMat = new ShaderMaterial(
      "sun-disc",
      scene,
      { vertexSource: SUN_VERT, fragmentSource: SUN_FRAG },
      {
        attributes: ["position"],
        uniforms: [
          "world",
          "viewProjection",
          "uCore",
          "uGlow",
          "uCoreFrac",
          "uSoft",
          "uCoreI",
          "uGlowI",
        ],
        needAlphaBlending: true,
      },
    );
    sunMat.backFaceCulling = false;
    sunMat.disableDepthWrite = true;
    sunMat.alphaMode = Engine.ALPHA_ADD;
    const sunDisc = MeshBuilder.CreatePlane("sky-sun", { size: 2 }, scene);
    sunDisc.material = sunMat;
    sunDisc.billboardMode = 7;
    sunDisc.isPickable = false;
    const sunCore = new Color3(1, 1, 1);
    const sunHaze = new Color3(1, 1, 1);

    // Clouds are sprites with a noise shader. The layout is shared with sun.ts, so the
    // clouds you see are the ones that dim the sun. Phones get fewer octaves and light taps.
    const cloudMat = new ShaderMaterial(
      "cloud",
      scene,
      { vertexSource: CLOUD_VERT, fragmentSource: CLOUD_FRAG },
      {
        attributes: ["position", "color"],
        uniforms: [
          "world",
          "viewProjection",
          "cameraPosition",
          "uSunDir",
          "uLit",
          "uShade",
          "uHaze",
          "uOpacity",
          "uTime",
        ],
        defines: coarse ? ["#define OCT 2", "#define TAPS 2"] : ["#define OCT 3", "#define TAPS 3"],
        needAlphaBlending: true,
      },
    );
    cloudMat.backFaceCulling = false;
    cloudMat.disableDepthWrite = true;
    cloudMat.alphaMode = Engine.ALPHA_COMBINE;
    const clouds = new TransformNode("sky-clouds", scene);
    CLOUD_PUFFS.forEach((spec, i) => {
      const sprite = new Mesh(`cloud-${i}`, scene);
      const data = new VertexData();
      data.positions = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
      data.indices = [0, 1, 2, 0, 2, 3];
      const attr = [spec.seed, spec.density, spec.aspect, spec.size];
      data.colors = [...attr, ...attr, ...attr, ...attr];
      data.applyToMesh(sprite);
      sprite.parent = clouds;
      sprite.position.set(
        Math.cos(spec.angle) * spec.radius,
        spec.height,
        Math.sin(spec.angle) * spec.radius,
      );
      sprite.material = cloudMat;
      sprite.isPickable = false;
      // The sprite is built in the vertex shader; its bounds here mean nothing.
      sprite.alwaysSelectAsActiveMesh = true;
    });
    let cloudClock = 0;
    const cloudLit = new Color3(1, 1, 1);
    const cloudShade = new Color3(0.5, 0.58, 0.72);
    const cloudHaze = new Color3(0.5, 0.6, 0.8);
    const cloudSunDir = new Vector3(0, 1, 0);

    scene.fogMode = SceneClass.FOGMODE_EXP2;
    scene.fogDensity = 0.0042;
    scene.fogColor = new Color3(0.45, 0.62, 0.82);
    const lat = cellOrigin(cell).lat;
    let clockHours = 8.25;
    let clockPaused = false;

    const groundMat = new StandardMaterial("ground", scene);
    groundMat.diffuseColor = new Color3(0.5, 0.52, 0.42);
    groundMat.specularColor = new Color3(0.02, 0.02, 0.02);
    groundMat.specularPower = 8;
    if (patch.texture) {
      const tex = new Texture(patch.texture.toDataURL("image/jpeg", 0.82), scene);
      tex.wrapU = Texture.CLAMP_ADDRESSMODE;
      tex.wrapV = Texture.CLAMP_ADDRESSMODE;
      groundMat.diffuseTexture = tex;
    }

    const outlineCells =
      layout === "habitat" ? habitatClusterCells(cell) : [cell];
    const ground = MeshBuilder.CreateGround(
      "ground",
      {
        width: patch.size,
        height: patch.size,
        subdivisions: patch.cells - 1,
        updatable: true,
      },
      scene,
    );
    const positions = ground.getVerticesData(VertexBuffer.PositionKind);
    if (positions) {
      for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i] ?? 0;
        const z = positions[i + 2] ?? 0;
        positions[i + 1] = samplePatch(patch, x, z);
      }
      ground.updateVerticesData(VertexBuffer.PositionKind, positions);
      const indices = ground.getIndices();
      const normals = ground.getVerticesData(VertexBuffer.NormalKind);
      if (indices && normals) {
        VertexData.ComputeNormals(positions, indices, normals);
        ground.updateVerticesData(VertexBuffer.NormalKind, normals);
      }
    }
    ground.refreshBoundingInfo();
    ground.freezeWorldMatrix();
    ground.doNotSyncBoundingInfo = true;
    ground.cullingStrategy = 2;
    ground.material = groundMat;
    ground.receiveShadows = true;
    ground.checkCollisions = false; // terrain is walkSurface
    for (const hid of outlineCells) {
      const ring = hexRingEnuRelative(hid, cell);
      const outline = ring.map(
        (p) => new Vector3(p.x, samplePatch(patch, p.x, p.z) + 0.35, p.z),
      );
      if (outline[0]) outline.push(outline[0]);
      MeshBuilder.CreateLines(`hex-${hid}`, { points: outline }, scene);
    }

    const markMat = new StandardMaterial("mark", scene);
    markMat.diffuseColor = new Color3(0.78, 0.89, 0.48);
    markMat.emissiveColor = new Color3(0.18, 0.24, 0.08);
    const dirtMat = new StandardMaterial("dirt", scene);
    dirtMat.diffuseColor = new Color3(0.38, 0.32, 0.22);

    function groundAt(x: number, z: number): number {
      return samplePatch(patch, x, z);
    }
    const agroYaw = layout === "habitat" ? h3AgroYaw(cell) : 0;

    const originY = groundAt(0, 0);
    const bab = {
      MeshBuilder,
      StandardMaterial,
      Color3,
      TransformNode,
      Vector3,
      DynamicTexture,
    };
    // Load CAD before the live pod / dig props so they can use Onshape parts.
    if (useCadGlbs()) {
      label.textContent = `${modeLabel} · ${t("walk.loadingCad")}`;
      await preloadCadAssets(scene);
    }
    const live = buildBuriedPod(scene, bab, originY);
    const { consoleBox, solarPreview } = live;

    // Point light near hatch console
    interior.position.set(POD.tubeDiameter * 0.55, POD.consoleH, 0);

    const digDepth = EXCAVATE_DEPTH;
    const digDiam = EXCAVATE_DIAMETER;
    const digY = groundAt(0, 0);
    const digMark = MeshBuilder.CreateCylinder(
      "dig-mark",
      { height: 0.12, diameter: 2.2 },
      scene,
    );
    digMark.position.set(digDiam / 2 + 1.0, digY + 1.05, 0);
    digMark.material = markMat;
    // 1 m berm around live dig (shown after excavate quest)
    // Onshape live_pod_kit "Live berm" = same D25.5 × T2.2 torus.
    const digBerm =
      cadPart("live_pod_kit", "Live berm", "dig-berm") ??
      MeshBuilder.CreateTorus(
        "dig-berm",
        {
          diameter: digDiam + 5.5,
          thickness: 2.2,
          tessellation: 48,
        },
        scene,
      );
    digBerm.material = dirtMat;
    digBerm.rotation.set(0, 0, 0);
    digBerm.scaling.y = 0.7;
    digBerm.position.set(0, digY + 0.75, 0);
    digBerm.checkCollisions = false;
    digBerm.isVisible = false;
    // Beam from berm lip toward live pod hatch (walkable)
    const woodMat = new StandardMaterial("dig-beam-wood", scene);
    woodMat.diffuseColor = new Color3(0.42, 0.3, 0.16);
    const digBeamDepth = digDiam / 2 + 2.5;
    const digBeam =
      cadPart("live_pod_kit", "Live dig beam", "dig-beam") ??
      MeshBuilder.CreateBox(
        "dig-beam",
        { width: BRIDGE_HALF_WIDTH * 2, height: 0.28, depth: digBeamDepth },
        scene,
      );
    digBeam.material = woodMat;
    digBeam.position.set(
      0,
      digY + BRIDGE_DECK_TOP - 0.14,
      digDiam / 4 + 1.0,
    );
    digBeam.checkCollisions = false; // walk surface — floorAt owns vertical
    digBeam.isVisible = false;
    const digBeamZ0 = digBeam.position.z - digBeamDepth / 2;
    const digBeamZ1 = digBeam.position.z + digBeamDepth / 2;
    function floorAt(x: number, z: number, footY: number): number {
      const terrain = samplePatch(patch, x, z);
      let y = walkSurfaceY(
        x,
        z,
        terrain,
        groundAt,
        footY,
        layout,
        agroYaw,
        layout === "habitat" ? cell : null,
        layout === "stages" ? (settlement?.floors ?? 0) : 0,
      );
      // Live dig bridge at origin (visible after dig quest)
      if (
        digBeam.isVisible &&
        Math.abs(x) <= BRIDGE_HALF_WIDTH + 0.05 &&
        z >= digBeamZ0 - 0.1 &&
        z <= digBeamZ1 + 0.1
      ) {
        const deck = digY + BRIDGE_DECK_TOP;
        if (deck <= footY + STEP_HEIGHT && deck > y) y = deck;
      }
      return y;
    }

    let liveTower: {
      dispose: (doNotRecurse?: boolean, disposeMaterialAndTextures?: boolean) => void;
      getChildMeshes: (directDescendantsOnly?: boolean) => Mesh[];
      isEnabled: () => boolean;
    } | null = null;
    let liveTowerFloors = -1;
    let livePitOpen: boolean | null = null;
    let bindShadowsFn: (() => void) | null = null;
    function syncLivePit(open: boolean): void {
      if (livePitOpen === open) return;
      livePitOpen = open;
      setTerrainPitFraction(ground, 0, 0, digDiam / 2, digY, digDepth, open ? 1 : 0);
    }
    function syncLiveTower(floors: number): void {
      if (floors === liveTowerFloors && (floors < 1 || liveTower)) return;
      liveTower?.dispose(false, true);
      liveTower = null;
      liveTowerFloors = floors;
      if (floors < 1) {
        bindShadowsFn?.();
        return;
      }
      const root = new TransformNode("live-tower", scene);
      root.position.set(0, originY + 0.04, 0);
      buildLiveTower(scene, bab, root, floors);
      liveTower = root;
      bindShadowsFn?.();
    }

    const marker = MeshBuilder.CreateTorus(
      "marker",
      { diameter: 1.6, thickness: 0.08, tessellation: 20 },
      scene,
    );
    marker.material = markMat;
    marker.rotation.set(0, 0, 0);

    function syncVisuals(s: Settlement): void {
      if (layout === "habitat") {
        // Finished tower owns the cell.
        live.root.setEnabled(false);
        solarPreview.isVisible = false;
        digBerm.isVisible = false;
        digBeam.isVisible = false;
        digMark.isVisible = false;
        consoleBox.isVisible = false;
        marker.isVisible = false;
        return;
      }
      const towerUp = s.floors > 0;
      // The grown tower brings its own column, solar and bridge.
      live.root.setEnabled(!towerUp);
      solarPreview.isVisible = false;
      digBerm.isVisible = s.water > 0 && !towerUp;
      digBeam.isVisible = s.water > 0 && !towerUp;
      // Open shaft for the dig and the first floor. Later floors sit on filled ground.
      syncLivePit(s.water > 0 && s.floors < 2);
      syncLiveTower(s.floors);
      digMark.isVisible = currentQuest(s)?.id === "dig";
      consoleBox.isVisible = !towerUp;
      const q = currentQuest(s);
      if (!q) {
        marker.isVisible = false;
        return;
      }
      const spot = INTERACT[q.id];
      const y =
        q.id === "dig"
          ? groundAt(spot.x, spot.z) + 0.12
          : q.id === "solar"
            ? originY + 0.1
            : originY + 0.15;
      marker.isVisible = true;
      marker.position.set(spot.x, y, spot.z);
    }

    syncVisuals(settlement);

    // Loop mode: demo loop v1 drives the Build layout: the pod advances by gates, not by the old hold-to-complete quests.
    loopUi?.dispose();
    loopUi = null;
    loopMode = withLoop;
    if (layout === "stages" && withLoop) {
      loopUi = mountLoop(overlay, cell, {
        onChange: (run) => {
          if (!settlement) return;
          settlement = loopToSettlement(run, settlement);
          syncVisuals(settlement);
        },
        onFarm: () => {
          close();
          handlers.onFarm?.(cell);
        },
      });
    }

    const strip =
      layout === "habitat"
        ? buildHabitatStrip(scene, bab, groundAt, cell)
        : buildConstructionStrip(scene, bab, groundAt, ground);

    // Punch reference pits. The gantry stage lowers its own ground during the loop.
    if (layout === "stages") {
      const pitIds = new Set(stagesWithPit());
      for (const stage of STAGES) {
        if (!pitIds.has(stage.id) || stage.id === "gantry") continue;
        const gy = groundAt(stage.x, stage.z);
        carveTerrainPit(
          ground,
          stage.x,
          stage.z,
          EXCAVATE_DIAMETER / 2,
          gy,
          EXCAVATE_DEPTH,
        );
      }
    }

    // Every solid, opaque mesh casts, trees and the neighbour hexes included.
    // Glass, labels, line grids, outlines, the markers and the sky do not. People
    // cast with their body parts only; hands and feet are too small to read.
    // Hidden meshes are skipped by the shadow pass itself, so gantry parts cast
    // once they appear.
    const crownLights: InstanceType<typeof PointLight>[] = [];
    const atriumGlass: { alpha: number }[] = [];
    const atriumGlow: { alpha: number }[] = [];
    const castsShadow = (mesh: Mesh): boolean => {
      const name = mesh.name.toLowerCase();
      if (/lbl-|stream|marker|hex-|grid|cloud|sky-sun|glow|^ground$/.test(name)) return false;
      if (/crowd/.test(name)) return /torso|hip|head/.test(name);
      // Transparent panes do not cast.
      if (mesh.material && mesh.material.alpha < 1) return false;
      return !/glass/.test(name);
    };
    const receivesShadow = (name: string) =>
      !/lbl-|glass|glow|marker|hex-/.test(name.toLowerCase());
    const bindShadows = (): void => {
      const root = activeWalk?.strip;
      if (!root) return;
      const map = shadows.getShadowMap();
      if (map?.renderList) map.renderList.length = 0;
      let casterCount = 0;
      const takeShadows = (node: {
        getChildMeshes?: (directDescendantsOnly?: boolean) => Mesh[];
      }): void => {
        const meshes = node.getChildMeshes?.(false) ?? [];
        for (const mesh of meshes) {
          // Include currently disabled parts (the build gantry starts hidden).
          // The shadow pass itself skips hidden meshes, so they begin to cast
          // once they appear. Skipping them here would leave them shadowless.
          if (mesh.isDisposed() || mesh.getTotalVertices() <= 0) continue;
          if (receivesShadow(mesh.name)) mesh.receiveShadows = true;
          if (!castsShadow(mesh)) continue;
          shadows.addShadowCaster(mesh, false);
          casterCount += 1;
        }
      };
      takeShadows(root);
      if (layout !== "habitat") {
        if (live.root.isEnabled()) takeShadows(live.root);
        if (liveTower?.isEnabled()) takeShadows(liveTower);
        for (const mesh of [digBerm, digBeam]) {
          if (mesh.isDisposed()) continue;
          mesh.receiveShadows = true;
          shadows.addShadowCaster(mesh, false);
          casterCount += 1;
        }
      }
      bindShadowsFn = bindShadows;
      crownLights.length = 0;
      atriumGlass.length = 0;
      atriumGlow.length = 0;
      for (const mat of scene.materials) {
        if (mat.name === "st-glass-crown") atriumGlass.push(mat);
        else if (mat.name === "st-atrium-glow") atriumGlow.push(mat);
      }
      for (const node of scene.lights) {
        if (node instanceof PointLight && node.name === "crown-light") crownLights.push(node);
      }
      const sealed = sealStatic(root) + (liveTower ? sealStatic(liveTower) : 0);
      if (DEBUG_WALK) console.info(`[day] shadow casters ${casterCount}, sealed ${sealed}`);
    };

    // Human 1:1: adult eye ~1.65 m. Spawn outside the 15 m roof so 12 m ID reads.
    const spawnZ = 22; // outside 20 m OD
    const spawnY = groundAt(0, spawnZ);
    // Camera Y is the eye. 1.65 m ≈ standing adult vs the 1.75 m figures.
    const eyeH = 1.65;
    const camera = new UniversalCamera(
      "eye",
      new Vector3(0, spawnY + eyeH + 0.05, spawnZ),
      scene,
    );
    camera.setTarget(new Vector3(0, originY + 1.1, 0));
    // Whatever the eye is: the Walk camera, or the headset while in VR (sun disc, cloud cover, markers).
    let viewer: { position: InstanceType<typeof Vector3> } = camera;
    canvas.tabIndex = 0;
    canvas.style.outline = "none";
    // Mouse look only — we own WASD ourselves (Babylon keyboard fight KeyD).
    camera.attachControl(canvas, true);
    camera.inputs.removeByType("FreeCameraKeyboardMoveInput");
    camera.fov = 0.9; // ~52° vFOV, closer to human; wide FOV shrinks scale
    camera.speed = 0;
    camera.inertia = 0.5;
    camera.angularSensibility = 900; // lower = faster mouse look
    // Ground snap owns floors/bridges; no mesh wall collision.
    let lastFps = 0;
    let fpsAcc = 0;
    let flying = false;
    // Shadows. Cascades follow the camera view, so a tower 100 m off still casts
    // while the ground at your feet stays sharp. A single map boxed around the
    // camera left everything past ~50 m without shadows. WebGL1 falls back to one map.
    camera.maxZ = 700;
    const useCsm = eng.webGLVersion > 1 && CascadedShadowGenerator.IsSupported;
    const shadowSize = coarse ? 1024 : 2048;
    const shadows = useCsm
      ? new CascadedShadowGenerator(shadowSize, sun)
      : new ShadowGenerator(shadowSize, sun);
    if (shadows instanceof CascadedShadowGenerator) {
      shadows.numCascades = 2;
      shadows.shadowMaxZ = 200;
      // Mostly uniform splits: the first cascade must not shrink to the last metre.
      shadows.lambda = 0.3;
      shadows.stabilizeCascades = true;
      shadows.depthClamp = true;
      shadows.autoCalcDepthBounds = false;
      shadows.cascadeBlendPercentage = 0.08;
      shadows.bias = 0.0006;
      shadows.normalBias = 0.02;
    } else {
      shadows.bias = 0.0018;
      shadows.normalBias = 0.03;
    }
    shadows.usePercentageCloserFiltering = true;
    shadows.filteringQuality = coarse
      ? ShadowGenerator.QUALITY_LOW
      : ShadowGenerator.QUALITY_MEDIUM;
    const SHADOW_DARKNESS = 0.5;
    let shadowDarkness = SHADOW_DARKNESS;
    shadows.setDarkness(shadowDarkness);
    let coverSmooth = -1;

    const applyLook = (): void => {
      const look = lightLook(lat, clockHours);
      const sv = sunVector(lat, clockHours);
      // Cloud cover on the line from the camera to the sun, eased so light never snaps.
      const rawCover = cloudCover(
        { x: viewer.position.x, y: viewer.position.y, z: viewer.position.z },
        sv,
        clouds.rotation.y,
      );
      const dtMs = scene.getEngine().getDeltaTime();
      coverSmooth =
        coverSmooth < 0 ? rawCover : coverSmooth + (rawCover - coverSmooth) * Math.min(1, dtMs / 350);
      const cover = coverSmooth * look.day;
      const cloudy = cloudLight(cover, SHADOW_DARKNESS);
      // Cloud colours and the light they are shaded from (sun by day, moon at night).
      const tint = cloudTint(look);
      cloudClock += dtMs / 1000;
      cloudLit.set(tint.lit.r, tint.lit.g, tint.lit.b);
      cloudShade.set(tint.shade.r, tint.shade.g, tint.shade.b);
      cloudHaze.set(tint.haze.r, tint.haze.g, tint.haze.b);
      cloudSunDir.set(-look.x, -look.y, -look.z);
      cloudMat.setColor3("uLit", cloudLit);
      cloudMat.setColor3("uShade", cloudShade);
      cloudMat.setColor3("uHaze", cloudHaze);
      cloudMat.setVector3("uSunDir", cloudSunDir);
      cloudMat.setFloat("uOpacity", tint.opacity);
      cloudMat.setFloat("uTime", cloudClock);
      sun.direction.set(look.x, look.y, look.z);
      sun.diffuse.set(look.sun.r, look.sun.g, look.sun.b);
      sun.specular.set(look.sun.r, look.sun.g, look.sun.b);
      sun.intensity = look.sun.intensity * cloudy.sun;
      sun.shadowEnabled = look.shadows;
      if (Math.abs(cloudy.shadowDarkness - shadowDarkness) > 0.003) {
        shadowDarkness = cloudy.shadowDarkness;
        shadows.setDarkness(shadowDarkness);
      }
      // Under cloud the sky greys toward its own mean.
      const grey = (look.sky.r + look.sky.g + look.sky.b) / 3;
      const mix = 0.3 * cover;
      const skyR = look.sky.r + (grey - look.sky.r) * mix;
      const skyG = look.sky.g + (grey - look.sky.g) * mix;
      const skyB = look.sky.b + (grey - look.sky.b) * mix;
      scene.clearColor.set(skyR, skyG, skyB, 1);
      scene.fogColor.set(skyR, skyG, skyB);
      scene.fogDensity = look.fogDensity;
      light.intensity = look.hemi * cloudy.hemi;
      light.diffuse.set(0.72 + 0.22 * look.day, 0.78 + 0.16 * look.day, 0.9);
      light.groundColor.set(0.2 + 0.04 * look.day, 0.16, 0.11);
      light.direction.set(-look.x, Math.max(0.4, -look.y), -look.z);
      const livedIn = layout === "habitat" || (settlement?.power ?? 0) > 0;
      interior.intensity = (livedIn ? 0.4 : 0.18) + look.night * (livedIn ? 1.2 : 0.4);
      // The top-floor lamp matches the sun, then goes off at night. Glass stays clear.
      const outside = look.day * (1 - 0.35 * cover);
      for (const lamp of crownLights) {
        lamp.diffuse.set(look.sun.r, look.sun.g, look.sun.b);
        lamp.specular.set(look.sun.r * 0.25, look.sun.g * 0.25, look.sun.b * 0.25);
        lamp.intensity = 0.7 * outside;
        lamp.setEnabled(outside > 0.04);
      }
      // Warm interior seen through the atrium glass from dusk through the night.
      const glow = Math.min(1, look.night + 0.55 * look.warmth * look.day);
      for (const mat of atriumGlow) mat.alpha = 0.62 * glow;
      for (const mat of atriumGlass) mat.alpha = 0.22 + 0.1 * glow;
      const far = 420;
      const above = sv.up > 0.012;
      sunDisc.position.set(
        viewer.position.x + sv.east * far,
        viewer.position.y + sv.up * far,
        viewer.position.z + sv.north * far,
      );
      sunDisc.isVisible = above;
      const sg = sunGlow(look, sv.elevation, cover);
      sunDisc.scaling.set(sg.glowR, sg.glowR, 1);
      sunCore.set(sg.core.r, sg.core.g, sg.core.b);
      sunHaze.set(sg.glow.r, sg.glow.g, sg.glow.b);
      sunMat.setColor3("uCore", sunCore);
      sunMat.setColor3("uGlow", sunHaze);
      sunMat.setFloat("uCoreFrac", sg.coreFrac);
      sunMat.setFloat("uSoft", sg.soft);
      sunMat.setFloat("uCoreI", sg.coreI);
      sunMat.setFloat("uGlowI", sg.glowI);
      clouds.rotation.y += dtMs * 0.00001;
      if (!useCsm) {
        // One boxed map: keep it on the camera, light placed up-sun of it.
        const dist = 110;
        sun.position.set(
          viewer.position.x - look.x * dist,
          viewer.position.y - 5 - look.y * dist,
          viewer.position.z - look.z * dist,
        );
      }
    };
    applyLook();

    const syncHud = (fps?: number): void => {
      if (fps !== undefined) lastFps = fps;
      const mode = flying ? t("walk.fly") : modeLabel;
      const paused = clockPaused ? t("walk.paused") : "";
      label.textContent = `${mode} · ${formatClock(clockHours)}${paused} · ${cell} · ${t("walk.fps", { n: lastFps })}`;
    };
    camera.checkCollisions = false;
    camera.applyGravity = false;
    camera.minZ = 0.08;
    const canvasEvents = new AbortController();
    canvas.addEventListener(
      "pointerdown",
      () => {
        try {
          canvas.focus({ preventScroll: true });
        } catch {
          canvas.focus();
        }
      },
      { passive: true, signal: canvasEvents.signal },
    );
    // Touch drag-to-look (mouse look stays on Babylon's mouse input).
    const detachTouchLook = attachTouchLook(canvas, camera);

    const pose = readCam(cell, layout);
    if (pose) applyCam(camera, pose);
    activeWalk = {
      cell,
      layout,
      agroYaw,
      scene,
      bab,
      groundAt,
      ground,
      strip,
      camera,
      bindShadows,
    };
    bindShadows();
    if (DEBUG_WALK) {
      (window as unknown as { __walk?: unknown }).__walk = {
        scene,
        shadows,
        sun,
        camera,
        setClock: (h: number, pause = true) => {
          clockHours = wrapHours(h);
          clockPaused = pause;
        },
        clock: () => clockHours,
        rebind: bindShadows,
        fly: () => {
          flying = true;
        },
        xr: () => walkXr,
      };
    }
    writeCam(cell, layout, camera);
    syncHud();


    let vy = 0;
    let grounded = true;
    let spaceDown = false;
    let spaceHoldAcc = 0;
    let spaceArmedJump = false; // short tap → jump / exit fly
    let camSaveAcc = 0;
    const WALK_SPEED = 2.2;
    const RUN_SPEED = 8.5;
    const FLY_SPEED = 12;
    const FLY_FAST = 28;
    const JUMP_SPEED = 4.2;
    const GRAVITY = -16;
    const STEP_HEIGHT = 1.35; // berm / small ledges
    const SLOPE_SNAP = 1.5; // stick downhill on slopes up to ~56° (drop/run)
    const FLY_HOLD_S = 0.45; // hold Space this long to enter fly

    const moveDown = new Set<string>();

    const clearMoveKeys = (): void => {
      moveDown.clear();
      spaceDown = false;
      spaceArmedJump = false;
      spaceHoldAcc = 0;
      resetStick();
    };

    pressJump = (down: boolean): void => {
      if (!open) return;
      noteKey("Space", " ", down);
    };

    const noteKey = (code: string, key: string, down: boolean): void => {
      const k = key.length === 1 ? key.toLowerCase() : key.toLowerCase();
      const aliases: string[] = [];
      if (code) aliases.push(code);
      const map: Record<string, string> = {
        w: "KeyW",
        a: "KeyA",
        s: "KeyS",
        d: "KeyD",
        l: "KeyL",
        j: "KeyJ",
        c: "KeyC",
        " ": "Space",
        arrowup: "ArrowUp",
        arrowdown: "ArrowDown",
        arrowleft: "ArrowLeft",
        arrowright: "ArrowRight",
      };
      if (k in map) aliases.push(map[k]!);
      if (k === "shift") aliases.push("ShiftLeft");

      const wanted = new Set([
        "KeyW",
        "KeyA",
        "KeyS",
        "KeyD",
        "KeyL",
        "KeyJ",
        "KeyC",
        "ArrowUp",
        "ArrowDown",
        "ArrowLeft",
        "ArrowRight",
        "ShiftLeft",
        "ShiftRight",
        "ControlLeft",
        "ControlRight",
        "Space",
      ]);

      for (const c of aliases) {
        if (!wanted.has(c)) continue;
        if (c === "Space") {
          if (down) {
            if (!spaceDown) {
              spaceDown = true;
              spaceHoldAcc = 0;
              spaceArmedJump = true;
            }
          } else {
            if (spaceArmedJump && spaceHoldAcc < FLY_HOLD_S) {
              if (flying) {
                flying = false;
                vy = 0;
              } else if (grounded) {
                vy = JUMP_SPEED;
                grounded = false;
              }
            }
            spaceDown = false;
            spaceArmedJump = false;
            spaceHoldAcc = 0;
          }
          continue;
        }
        if (down) moveDown.add(c);
        else moveDown.delete(c);
      }
    };

    // Keys on window, not the canvas: the Loop pod panel re-renders its buttons, which drops
    // focus to <body>, and canvas-scoped keyboard input then went dead until the canvas was clicked.
    const onKey = (e: KeyboardEvent): void => {
      if (!open) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (
        t instanceof HTMLInputElement ||
        t instanceof HTMLSelectElement ||
        t instanceof HTMLTextAreaElement ||
        (t instanceof HTMLElement && t.isContentEditable)
      ) {
        return;
      }
      // A focused button keeps Space/Enter for itself.
      if (t instanceof HTMLButtonElement && e.code === "Space") return;
      if (e.type === "keydown" && !e.repeat) {
        if (e.code === "BracketLeft") clockHours = wrapHours(clockHours - 1);
        else if (e.code === "BracketRight") clockHours = wrapHours(clockHours + 1);
        else if (e.code === "KeyP") clockPaused = !clockPaused;
      }
      noteKey(e.code || "", e.key || "", e.type === "keydown");
      // Prevent page scroll / browser bind for movement keys only
      if (
        e.code === "KeyW" ||
        e.code === "KeyA" ||
        e.code === "KeyS" ||
        e.code === "KeyD" ||
        e.code === "Space" ||
        e.code.startsWith("Arrow")
      ) {
        e.preventDefault();
      }
    };
    window.addEventListener("keydown", onKey, { signal: canvasEvents.signal });
    window.addEventListener("keyup", onKey, { signal: canvasEvents.signal });

    const onWindowBlur = (): void => clearMoveKeys();
    const onVisibility = (): void => {
      if (document.visibilityState !== "visible") clearMoveKeys();
    };
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVisibility);

    function nearCurrent(): ReturnType<typeof currentQuest> {
      if (!settlement || loopUi) return null;
      const q = currentQuest(settlement);
      if (!q) return null;
      const spot = INTERACT[q.id];
      const dx = viewer.position.x - spot.x;
      const dz = viewer.position.z - spot.z;
      if (Math.hypot(dx, dz) > spot.r) return null;
      return q;
    }

    let lastNear = false;
    scene.registerBeforeRender(() => {
      const dt = Math.min(0.05, eng.getDeltaTime() / 1000);
      if (!clockPaused) clockHours = wrapHours(clockHours + (dt * 24) / DAY_SECONDS);
      applyLook();
      camSaveAcc += dt;
      if (camSaveAcc >= 1) {
        camSaveAcc = 0;
        writeCam(cell, layout, camera);
      }
      fpsAcc += dt;
      if (fpsAcc >= 0.25) {
        fpsAcc = 0;
        syncHud(Math.round(eng.getFps()));
      }
      if (spaceDown) {
        spaceHoldAcc += dt;
        if (!flying && spaceHoldAcc >= FLY_HOLD_S) {
          flying = true;
          spaceArmedJump = false; // hold consumed — not a jump
          vy = 0;
          grounded = false;
          syncHud();
        }
      }

      const running =
        moveDown.has("ShiftLeft") || moveDown.has("ShiftRight");
      let mx = 0;
      let mz = 0;
      if (moveDown.has("KeyW") || moveDown.has("ArrowUp")) mz += 1;
      if (moveDown.has("KeyS") || moveDown.has("ArrowDown")) mz -= 1;
      if (moveDown.has("KeyA") || moveDown.has("KeyJ") || moveDown.has("ArrowLeft"))
        mx -= 1;
      if (moveDown.has("KeyD") || moveDown.has("KeyL") || moveDown.has("ArrowRight"))
        mx += 1;
      if (Math.hypot(stickX, stickY) > 0.15) {
        mx += stickX;
        mz += stickY;
      }

      const inputScale = Math.min(1, Math.hypot(mx, mz));
      if (walkXr?.active) {
        // In VR the headset and the controllers move the eye (walk-xr.ts); no gravity or jumps here.
      } else if (flying) {
        const speed = (running ? FLY_FAST : FLY_SPEED) * dt * inputScale;
        if (mx !== 0 || mz !== 0) {
          const forward = camera.getDirection(Vector3.Forward());
          const right = camera.getDirection(Vector3.Right());
          const world = forward.scale(mz).addInPlace(right.scale(mx));
          if (world.lengthSquared() >= 1e-6) {
            world.normalize();
            camera.position.addInPlace(world.scale(speed));
          }
        }
        let my = 0;
        if (spaceDown) my += 1;
        if (
          moveDown.has("KeyC") ||
          moveDown.has("ControlLeft") ||
          moveDown.has("ControlRight")
        ) {
          my -= 1;
        }
        // Climb/descend is its own input: don't scale it by the stick/WASD amount,
        // or holding Jump/Space alone never rises.
        if (my !== 0) camera.position.y += my * (running ? FLY_FAST : FLY_SPEED) * dt;
      } else {
        const speed = (running ? RUN_SPEED : WALK_SPEED) * dt * inputScale;
        if (mx !== 0 || mz !== 0) {
          const forward = camera.getDirection(Vector3.Forward());
          const right = camera.getDirection(Vector3.Right());
          forward.y = 0;
          right.y = 0;
          const world = forward.scale(mz).addInPlace(right.scale(mx));
          if (world.lengthSquared() >= 1e-6) {
            world.normalize();
            const before = camera.position.clone();
            const next = before.add(world.scale(speed));
            const sole = before.y - eyeH;
            const gNext = floorAt(next.x, next.z, sole);
            const rise = gNext - sole;
            // Block only steep climbs; allow flat / downhill (gravity settles Y).
            if (rise <= STEP_HEIGHT) {
              camera.position.x = next.x;
              camera.position.z = next.z;
              if (rise > 0) {
                camera.position.y = gNext + eyeH;
                vy = 0;
                grounded = true;
              } else if (grounded && vy <= 0 && -rise <= speed * SLOPE_SNAP + 0.02) {
                // Stick to the ground walking downhill. Without this every frame
                // stepped off the slope and fell a few cm, so descents hopped /
                // jittered. Real ledges (drop > slope × step) still fall.
                camera.position.y = gNext + eyeH;
                vy = 0;
              }
            }
          }
        }

        // Gravity vs terrain (short Space tap jumps via keyup)
        vy += GRAVITY * dt;
        camera.position.y += vy * dt;
        const soleNow = camera.position.y - eyeH;
        const gHere = floorAt(camera.position.x, camera.position.z, soleNow);
        const floorEye = gHere + eyeH;
        if (camera.position.y <= floorEye) {
          camera.position.y = floorEye;
          vy = 0;
          grounded = true;
        } else if (camera.position.y > floorEye + 0.05) {
          grounded = false; // walked off a ledge — no mid-air jump / snap
        }
      }

      const q = nearCurrent();
      // In VR the Hold prompt is not visible: a buzz says "you can act here (hold the trigger)".
      if (q && !lastNear && walkXr?.active) walkXr.pulse(0.5, 80);
      lastNear = q !== null;
      if (q) {
        act.hidden = false;
        actLabel.textContent = t(`quest.${q.id}.prompt`);
      } else {
        act.hidden = true;
        actHeld = false;
        actProgress = 0;
      }

      if (actHeld && q && cellId) {
        actProgress += dt;
        const p = Math.min(1, actProgress / HOLD_S);
        act.style.setProperty("--p", String(p));
        if (p >= 1) {
          settlement = applyQuest(cellId, q.id);
          syncVisuals(settlement);
          if (walkXr?.active) walkXr.pulse(1, 160);
          actHeld = false;
          actProgress = 0;
          act.style.setProperty("--p", "0");
        }
      } else {
        act.style.setProperty("--p", "0");
      }
    });

    const loop = (): void => {
      scene.render();
    };
    eng.runRenderLoop(loop);

    // VR: build the XR helper up front (the session has to start inside the button's click),
    // and only where the button will show, so browsers without WebXR are untouched.
    const vrMode = vrParam(location.search);
    if (vrBtn && vrMode !== "off") {
      const xrSystem = (navigator as unknown as { xr?: XrSystemLike }).xr;
      void (async () => {
        const supported = await (vrSupported ??= immersiveVrSupported(xrSystem));
        if (gen !== openGen || !showVrButton(vrMode, supported)) return;
        let made: WalkXr | null = null;
        const makeXr = async (): Promise<WalkXr> => {
          // Own chunk: only browsers that show the VR button download the WebXR code.
          const { createWalkXr } = await import("./walk-xr");
          return createWalkXr({
            scene,
            camera,
            eyeHeight: eyeH,
            stepHeight: STEP_HEIGHT,
            walkSpeed: WALK_SPEED,
            floorAt,
            shadows,
            cloudMat,
            locomotion,
            debug: DEBUG_WALK,
            onLocomotion: (value) => {
              locomotion = value;
              writeLocomotion(vrStore, value);
              syncVrMoveBtn();
            },
            onTrigger: (down) => {
              actHeld = down;
              if (!down) actProgress = 0;
            },
            onState: (inXr) => {
              viewer = inXr && made ? made.camera : camera;
              if (!inXr) {
                clearMoveKeys();
                vy = 0;
                grounded = true;
                flying = false;
                writeCam(cell, layout, camera);
                syncHud();
              }
            },
          });
        };
        if (xrSystem && supported) {
          try {
            made = await makeXr();
          } catch (err) {
            if (DEBUG_WALK) console.info("[xr] setup failed", err);
          }
        } else if (xrSystem) {
          // ?vr=1 where the check said no: set up on the first click instead of on load.
          let pending: Promise<WalkXr> | null = null;
          lazyXr = () =>
            (pending ??= makeXr().then((x) => {
              made = x;
              if (gen !== openGen) {
                x.dispose();
                throw new Error("closed");
              }
              walkXr = x;
              return x;
            }));
        }
        if (gen !== openGen) {
          made?.dispose();
          return;
        }
        walkXr = made;
        vrBtn.hidden = false;
        if (vrMoveBtn) {
          syncVrMoveBtn();
          vrMoveBtn.hidden = false;
        }
      })();
    }
    const onResize = (): void => eng.resize();
    window.addEventListener("resize", onResize);
    sceneDispose = () => {
      writeCam(cell, layout, camera);
      if (activeWalk?.cell === cell) activeWalk = null;
      window.removeEventListener("resize", onResize);
      canvasEvents.abort();
      detachTouchLook();
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      clearMoveKeys();
      scene.dispose();
    };
  }

  look.addEventListener("click", () => {
    close();
    handlers.onLook?.();
  });
  map.addEventListener("click", () => {
    close();
    handlers.onMap?.();
  });
  vrBtn?.addEventListener("click", () => {
    const note = (text: string): void => {
      if (helpNode) helpNode.textContent = text;
      else label.textContent = text;
    };
    const start = walkXr ? walkXr.enter() : lazyXr ? lazyXr().then((x) => x.enter()) : null;
    if (!start) {
      note(t("vr.unavailable"));
      return;
    }
    start.catch(async (err: unknown) => {
      // ?vr=1 on a browser that cannot do immersive-vr ends up here: say so plainly.
      const supported = await (vrSupported ?? Promise.resolve(false));
      note(
        supported
          ? t("vr.failed", { msg: err instanceof Error ? err.message : String(err) })
          : t("vr.unavailable"),
      );
    });
  });
  vrMoveBtn?.addEventListener("click", () => {
    const next = otherLocomotion(locomotion);
    if (walkXr) walkXr.setLocomotion(next);
    else {
      locomotion = next;
      writeLocomotion(vrStore, next);
      syncVrMoveBtn();
    }
  });
  const holdAct = (on: boolean) => () => {
    actHeld = on;
    if (!on) actProgress = 0;
  };
  act.addEventListener("pointerdown", holdAct(true));
  act.addEventListener("pointerup", holdAct(false));
  act.addEventListener("pointerleave", holdAct(false));
  act.addEventListener("pointercancel", holdAct(false));
  window.addEventListener("keydown", (event) => {
    if (!open || event.code !== "KeyE") return;
    actHeld = true;
  });
  window.addEventListener("keyup", (event) => {
    if (event.code !== "KeyE") return;
    actHeld = false;
    actProgress = 0;
  });

  return {
    open: (cell, layout = "stages", opts) => void openCell(cell, layout, opts?.loop ?? false),
    close,
  };
}
