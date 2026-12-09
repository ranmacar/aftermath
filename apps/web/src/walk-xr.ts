/**
 * VR for the Build / Farm / Loop views (Babylon WebXR, immersive-vr, local-floor).
 *
 * Viewing mode only: the scene is the same one Walk renders. XR adds the controllers (and hands when the
 * headset offers hand tracking) and the teleport ring, nothing else.
 *
 * Controls (Quest Touch):
 *   thumbstick forward, release   teleport (aim the arc at ground, floors, slabs, decks; walls block it)
 *   thumbstick left / right       snap turn 30°
 *   A or X                        switch teleport ↔ smooth (smooth: left stick walks, right stick snap-turns)
 *   trigger (hold)                the current task at a marker, like holding E / the Hold button
 *   B or Y (hold 1 s)             leave VR (the Meta button works too)
 *
 * Real-world scale: 1 unit = 1 m, eye height comes from the headset (local-floor), the floor under you
 * follows the terrain and the walk surfaces.
 */
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Scene } from "@babylonjs/core/scene";
import type { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import type { WebXRAbstractMotionController } from "@babylonjs/core/XR/motionController/webXRAbstractMotionController";
import type { WebXRCamera } from "@babylonjs/core/XR/webXRCamera";
import type { WebXRInputSource } from "@babylonjs/core/XR/webXRInputSource";
import { Quaternion } from "@babylonjs/core/Maths/math.vector";
import { CascadedShadowGenerator } from "@babylonjs/core/Lights/Shadows/cascadedShadowGenerator";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { WebXRExperienceHelper } from "@babylonjs/core/XR/webXRExperienceHelper";
import { WebXRInput } from "@babylonjs/core/XR/webXRInput";
import { WebXRFeatureName } from "@babylonjs/core/XR/webXRFeaturesManager";
import { WebXRManagedOutputCanvasOptions } from "@babylonjs/core/XR/webXRManagedOutputCanvas";
import { WebXRState } from "@babylonjs/core/XR/webXRTypes";
// Side effects: register the teleport + hand features and the Quest controller models.
import { WebXRMotionControllerTeleportation } from "@babylonjs/core/XR/features/WebXRControllerTeleportation";
import "@babylonjs/core/XR/features/WebXRHandTracking";
import "@babylonjs/core/XR/motionController/index";
import {
  type Locomotion,
  XR_PERF,
  frameBudgetMs,
  isTeleportBlockerName,
  isTeleportFloorName,
  newPerfWatch,
  otherLocomotion,
  perfWatchStep,
  pickFrameRate,
  smoothMoveDelta,
  snapTurnStep,
} from "./xr";

export type WalkXrOptions = {
  scene: Scene;
  /** The Walk camera: XR starts where it stands and hands the pose back on exit. */
  camera: FreeCamera;
  eyeHeight: number;
  stepHeight: number;
  walkSpeed: number;
  /** Walk surface height under (x, z) for a foot at footY (terrain, slabs, decks, bridges). */
  floorAt: (x: number, z: number, footY: number) => number;
  shadows: ShadowGenerator | CascadedShadowGenerator;
  cloudMat: ShaderMaterial;
  locomotion: Locomotion;
  onLocomotion: (value: Locomotion) => void;
  onState: (inXr: boolean) => void;
  /** Trigger held / released (either hand). */
  onTrigger: (down: boolean) => void;
  debug: boolean;
};

export type WalkXr = {
  /** The headset camera (its position is the eye while in XR). */
  readonly camera: WebXRCamera;
  enter(): Promise<void>;
  exit(): Promise<void>;
  readonly active: boolean;
  /** Head position in the scene while in XR. */
  head(): { x: number; y: number; z: number };
  /** Last head height above the real floor seen in an XR frame (m). */
  headHeight(): number;
  /** Short haptic tick on both controllers. */
  pulse(strength?: number, ms?: number): void;
  setLocomotion(value: Locomotion): void;
  dispose(): void;
};

const EXIT_HOLD_S = 1;
const PERF_GRACE_S = 5;

export async function createWalkXr(o: WalkXrOptions): Promise<WalkXr> {
  const { scene, camera, shadows, cloudMat } = o;
  const engine = scene.getEngine();

  const helper: WebXRExperienceHelper = await WebXRExperienceHelper.CreateAsync(scene);
  const xrCam: WebXRCamera = helper.camera;
  // Same clip planes as the Walk camera (fog and sky are tuned to 700 m).
  xrCam.minZ = camera.minZ;
  xrCam.maxZ = camera.maxZ;
  // The cascades are fitted to this camera's frustum; the rig cameras use the headset's own projection.
  // ~100° so the shadows reach the edge of the lenses.
  xrCam.fov = 1.75;

  const input = new WebXRInput(helper.sessionManager, xrCam, {});
  const features = helper.featuresManager;

  const teleport = features.enableFeature(WebXRFeatureName.TELEPORTATION, "latest", {
    xrInput: input,
    floorMeshes: [],
    blockerMeshesPredicate: (m: AbstractMesh) => m.isEnabled() && m.isVisible && isTeleportBlockerName(m.name),
    defaultTargetMeshOptions: {
      teleportationFillColor: "#c6e27a",
      teleportationBorderColor: "#e9a94b",
      disableLighting: true,
    },
  }) as WebXRMotionControllerTeleportation;
  teleport.rotationAngle = Math.PI / 6;
  // Backwards hop keeps the old height, which is wrong on a slope; leave it out.
  teleport.backwardsMovementEnabled = false;

  // Hands: optional, Babylon loads its hand meshes. No locomotion with hands (teleport needs a stick).
  try {
    features.enableFeature(WebXRFeatureName.HAND_TRACKING, "latest", { xrInput: input }, true, false);
  } catch (err) {
    if (o.debug) console.info("[xr] hand tracking not available", err);
  }

  const canvasDefaults = WebXRManagedOutputCanvasOptions.GetDefaults(engine);
  const renderTarget = helper.sessionManager.getWebXRRenderTarget({
    ...canvasDefaults,
    canvasOptions: { ...canvasDefaults.canvasOptions, alpha: false, framebufferScaleFactor: 1 },
  });

  // ---- teleport floors: the enabled, visible walk surfaces (the gantry and the live tower change over time)
  const floors = new Set<AbstractMesh>();
  const refreshFloors = (): void => {
    const want = new Set<AbstractMesh>();
    for (const m of scene.meshes) {
      if (m.isDisposed() || !m.isEnabled() || !m.isVisible) continue;
      if (m.getTotalVertices() <= 0) continue;
      if (isTeleportFloorName(m.name)) want.add(m);
    }
    for (const m of [...floors]) {
      if (!want.has(m)) {
        teleport.removeFloorMesh(m);
        floors.delete(m);
      }
    }
    for (const m of want) {
      if (!floors.has(m)) {
        teleport.addFloorMesh(m);
        floors.add(m);
      }
    }
  };

  // ---- state
  let locomotion: Locomotion = o.locomotion;
  let inXr = false;
  const controllers = new Map<string, { source: WebXRInputSource; mc: WebXRAbstractMotionController | null }>();
  const snapState = { armed: true };
  let exitSince = 0;
  let triggerDown = false;
  const perf = newPerfWatch();
  let budget = frameBudgetMs(XR_PERF.targetFrameRate);
  let floorAcc = 0;
  let xrTime = 0;
  // Head height above the real floor. Read only inside an XR frame (WebXR forbids pose reads outside),
  // cached for the teleport and exit handlers.
  let headH = o.eyeHeight;
  let debugAcc = 0;

  const applyLocomotion = (): void => {
    if (locomotion === "teleport") features.attachFeature(WebXRFeatureName.TELEPORTATION);
    else features.detachFeature(WebXRFeatureName.TELEPORTATION);
  };

  const pulse = (strength = 0.4, ms = 40): void => {
    for (const { mc } of controllers.values()) void mc?.pulse(strength, ms);
  };

  const setLocomotion = (value: Locomotion): void => {
    if (value === locomotion) return;
    locomotion = value;
    snapState.armed = true;
    if (inXr) applyLocomotion();
    o.onLocomotion(value);
  };

  input.onControllerAddedObservable.add((source) => {
    const entry: { source: WebXRInputSource; mc: WebXRAbstractMotionController | null } = { source, mc: null };
    controllers.set(source.uniqueId, entry);
    source.onMotionControllerInitObservable.add((mc) => {
      entry.mc = mc;
      for (const id of ["a-button", "x-button"]) {
        mc.getComponent(id)?.onButtonStateChangedObservable.add((c) => {
          if (c.changes.pressed?.current) {
            setLocomotion(otherLocomotion(locomotion));
            pulse(locomotion === "smooth" ? 0.6 : 0.3, 60);
          }
        });
      }
    });
  });
  input.onControllerRemovedObservable.add((source) => {
    controllers.delete(source.uniqueId);
  });

  // ---- performance settings while in XR (restored on exit, so the desktop look is untouched)
  type Saved = {
    mapSize: number;
    maxZ: number | null;
    quality: number;
    defines: string[];
  };
  let saved: Saved | null = null;
  const csm = shadows instanceof CascadedShadowGenerator ? shadows : null;
  const shadowMapSize = (): number => shadows.getShadowMap()?.getSize().width ?? 0;

  const applyXrPerf = (): void => {
    saved = {
      mapSize: shadowMapSize(),
      maxZ: csm ? csm.shadowMaxZ : null,
      quality: shadows.filteringQuality,
      defines: [...cloudMat.options.defines],
    };
    shadows.getShadowMap()?.resize(XR_PERF.shadowMapSize);
    if (csm) csm.shadowMaxZ = XR_PERF.shadowMaxZ;
    shadows.filteringQuality = ShadowGenerator.QUALITY_LOW;
    // Phone-level clouds: 2 noise octaves, 2 light taps.
    cloudMat.setDefine("#define OCT", "2").setDefine("#define TAPS", "2");
  };
  const restorePerf = (): void => {
    if (!saved) return;
    if (saved.mapSize > 0) shadows.getShadowMap()?.resize(saved.mapSize);
    if (csm && saved.maxZ !== null) csm.shadowMaxZ = saved.maxZ;
    shadows.filteringQuality = saved.quality;
    cloudMat.options.defines.length = 0;
    cloudMat.options.defines.push(...saved.defines);
    saved = null;
  };
  const degrade = (step: 1 | 2): void => {
    if (step === 1) helper.sessionManager.fixedFoveation = XR_PERF.foveationMax;
    if (step === 2) shadows.getShadowMap()?.resize(XR_PERF.degradedShadowMapSize);
    if (o.debug) console.info(`[xr] over budget (${perf.avgMs.toFixed(1)} ms of ${budget.toFixed(1)}): degrade step ${step}`);
  };

  // ---- first pose: stand where the Walk camera stands, on the floor under it, facing the same way
  helper.onInitialXRPoseSetObservable.add((cam) => {
    const foot = camera.position.y - o.eyeHeight;
    cam.position.y = o.floorAt(camera.position.x, camera.position.z, foot);
  });

  const yawOf = (cam: WebXRCamera): number => cam.rotationQuaternion.toEulerAngles().y;

  // ---- per frame in XR
  let frameObs: Observer<unknown> | null = null;
  const onXrFrame = (): void => {
    const dt = Math.min(0.05, engine.getDeltaTime() / 1000);
    if (!(dt > 0)) return;

    // Shader compiles and the controller models stall the first seconds; judge the budget after that.
    xrTime += dt;
    if (xrTime > PERF_GRACE_S && perfWatchStep(perf, engine.getDeltaTime(), budget)) degrade(perf.step as 1 | 2);
    try {
      const h = xrCam.realWorldHeight;
      if (h > 0.3) headH = h;
    } catch {
      /* no pose this frame */
    }

    floorAcc += dt;
    if (floorAcc >= 1) {
      floorAcc = 0;
      refreshFloors();
    }

    let moveX = 0;
    let moveY = 0;
    let turnX = 0;
    let trig = false;
    let exitHeld = false;
    for (const { source, mc } of controllers.values()) {
      if (!mc) continue;
      const hand = source.inputSource.handedness;
      const stick = mc.getComponent("xr-standard-thumbstick") ?? mc.getComponent("xr-standard-touchpad");
      if (stick && locomotion === "smooth") {
        if (hand === "left") {
          moveX = stick.axes.x;
          moveY = stick.axes.y;
        } else if (hand === "right") {
          turnX = stick.axes.x;
        }
      }
      if (mc.getComponent("xr-standard-trigger")?.pressed) trig = true;
      if (mc.getComponent("b-button")?.pressed || mc.getComponent("y-button")?.pressed) exitHeld = true;
    }

    if (trig !== triggerDown) {
      triggerDown = trig;
      o.onTrigger(trig);
    }

    // Wall-clock, not the capped frame dt: a slow frame must not stretch the hold.
    const now = performance.now();
    if (!exitHeld) exitSince = 0;
    else if (exitSince === 0) exitSince = now;
    if (exitSince > 0 && now - exitSince >= EXIT_HOLD_S * 1000) {
      exitSince = 0;
      void helper.exitXRAsync();
      return;
    }

    if (locomotion !== "smooth") return;
    const turn = snapTurnStep(snapState, turnX);
    if (turn !== 0) {
      Quaternion.FromEulerAngles(0, turn, 0).multiplyToRef(xrCam.rotationQuaternion, xrCam.rotationQuaternion);
    }
    const { dx, dz } = smoothMoveDelta(yawOf(xrCam), moveX, moveY, o.walkSpeed, dt);
    if (dx === 0 && dz === 0) return;
    const height = headH;
    const foot = xrCam.position.y - height;
    const nx = xrCam.position.x + dx;
    const nz = xrCam.position.z + dz;
    const ground = o.floorAt(nx, nz, foot);
    // Same rule as Walk: steps and small ledges are fine, walls of earth are not.
    if (ground - foot > o.stepHeight) return;
    xrCam.position.x = nx;
    xrCam.position.z = nz;
    xrCam.position.y = ground + height;
  };

  // Teleport lands on the mesh it hit; settle onto the walk surface there so floors with steps line up.
  teleport.onAfterCameraTeleport.add(() => {
    const height = headH;
    const foot = xrCam.position.y - height;
    const ground = o.floorAt(xrCam.position.x, xrCam.position.z, foot + 0.05);
    if (Math.abs(ground - foot) < 0.5) xrCam.position.y = ground + height;
  });

  const debugFrame = (): void => {
    if (!o.debug) return;
    debugAcc += engine.getDeltaTime() / 1000;
    if (debugAcc < 5) return;
    debugAcc = 0;
    console.info(
      `[xr] ${engine.getFps().toFixed(0)} fps, avg ${perf.avgMs.toFixed(1)} ms (budget ${budget.toFixed(1)}), ` +
        `rate ${helper.sessionManager.currentFrameRate ?? "?"} Hz, foveation ${helper.sessionManager.fixedFoveation ?? "n/a"}, ` +
        `step ${perf.step}, floors ${floors.size}, ${locomotion}`,
    );
  };

  helper.onStateChangedObservable.add((state) => {
    if (state === WebXRState.IN_XR) {
      inXr = true;
      xrTime = 0;
      refreshFloors();
      applyLocomotion();
      const sm = helper.sessionManager;
      sm.fixedFoveation = XR_PERF.foveation;
      const rate = pickFrameRate(sm.supportedFrameRates);
      if (rate !== null && rate !== sm.currentFrameRate) {
        sm.updateTargetFrameRate(rate).catch(() => undefined);
      }
      budget = frameBudgetMs(rate ?? sm.currentFrameRate ?? XR_PERF.targetFrameRate);
      frameObs = sm.onXRFrameObservable.add(() => {
        onXrFrame();
        debugFrame();
      }) as unknown as Observer<unknown>;
      o.onState(true);
    } else if (state === WebXRState.NOT_IN_XR) {
      if (!inXr && !saved) return;
      inXr = false;
      if (frameObs) helper.sessionManager.onXRFrameObservable.remove(frameObs as never);
      frameObs = null;
      if (triggerDown) {
        triggerDown = false;
        o.onTrigger(false);
      }
      restorePerf();
      Object.assign(perf, newPerfWatch());
      // Hand the pose back to Walk: same spot, eye height above the floor, same heading, level gaze.
      const height = headH;
      const foot = xrCam.position.y - height;
      const x = xrCam.position.x;
      const z = xrCam.position.z;
      camera.position.set(x, o.floorAt(x, z, foot + 0.05) + o.eyeHeight, z);
      camera.rotationQuaternion = null as never;
      camera.rotation.set(0, yawOf(xrCam), 0);
      engine.resize();
      o.onState(false);
    }
  });

  return {
    camera: xrCam,
    async enter() {
      if (inXr) return;
      applyXrPerf();
      try {
        await helper.enterXRAsync("immersive-vr", "local-floor", renderTarget);
      } catch (err) {
        restorePerf();
        throw err;
      }
    },
    async exit() {
      await helper.exitXRAsync();
    },
    get active() {
      return inXr;
    },
    head() {
      return { x: xrCam.position.x, y: xrCam.position.y, z: xrCam.position.z };
    },
    headHeight: () => headH,
    pulse,
    setLocomotion,
    dispose() {
      floors.clear();
      if (inXr) void helper.exitXRAsync();
      input.dispose();
      helper.dispose();
      renderTarget.dispose();
    },
  };
}
