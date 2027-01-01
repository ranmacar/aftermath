import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { latLngToCell } from "h3-js";
import { H3_RES, attachH3Overlay } from "./h3-overlay";
import {
  dropInvalidModeParam,
  modeFromSearch,
  syncModeUrl,
} from "./demo-url";
import { attachView3d } from "./view3d";
import { attachWalk } from "./walk";
import { attachDigout } from "./digout";
import { attachEnergy } from "./energy-ui";
import "./style.css";
import { networkLocation, takeBrowserPosition, type LngLat } from "./locate";
import { ensureTilesUnlock } from "./unlock";
import { attachChat } from "./chat-panel";
import { t } from "./i18n";
import { initI18n, mapLocale } from "./i18n-dom";

// Language first: <html lang>, static markup, switchers. Everything below reads t().
initI18n();

type Mode = "map" | "look" | "walk" | "habitat" | "loop";

const MODE_KEY = "aftermath:ui-mode";

type SavedUi = { mode: Mode; cell: string | null };

function readUi(): SavedUi | null {
  try {
    const raw = sessionStorage.getItem(MODE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("mode" in parsed) ||
      !("cell" in parsed)
    ) {
      return null;
    }
    const mode = (parsed as { mode: unknown }).mode;
    const cell = (parsed as { cell: unknown }).cell;
    if (
      mode !== "map" &&
      mode !== "look" &&
      mode !== "walk" &&
      mode !== "habitat" &&
      mode !== "loop"
    ) {
      return null;
    }
    if (cell !== null && typeof cell !== "string") return null;
    return { mode, cell };
  } catch {
    return null;
  }
}

function writeUi(next: Mode, cell: string | null): void {
  try {
    const payload: SavedUi = { mode: next, cell };
    sessionStorage.setItem(MODE_KEY, JSON.stringify(payload));
  } catch {
    /* private mode / quota */
  }
}

/** Cell for a deep link when the player has not picked a hex yet. */
function demoCell(): string {
  if (selectedCell) return selectedCell;
  const saved = readUi()?.cell;
  if (saved) return saved;
  const coord = readLast() ?? { lng: 10, lat: 51 };
  return latLngToCell(coord.lat, coord.lng, H3_RES);
}


const LAST_KEY = "aftermath:last-loc";
const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

const statusNode = document.getElementById("status");
if (!(statusNode instanceof HTMLElement)) {
  throw new Error("missing #status");
}
const statusEl: HTMLElement = statusNode;

const cellNode = document.getElementById("cell");
if (!(cellNode instanceof HTMLElement)) {
  throw new Error("missing #cell");
}
const cellEl: HTMLElement = cellNode;

function setCellLabel(id: string | null, reason: "zoom" | "here" | "select"): void {
  if (reason === "zoom" || !id) {
    cellEl.textContent = t("cell.zoom", { res: H3_RES });
    return;
  }
  cellEl.textContent = t(reason === "select" ? "cell.select" : "cell.here", { res: H3_RES, id });
}

function setStatus(text: string, kind: "info" | "ok" | "err" = "info"): void {
  statusEl.hidden = text.length === 0;
  statusEl.dataset.kind = kind;
  statusEl.textContent = text;
}

function readLast(): LngLat | null {
  try {
    const raw = localStorage.getItem(LAST_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed === "object" &&
      "lng" in parsed &&
      "lat" in parsed &&
      typeof parsed.lng === "number" &&
      typeof parsed.lat === "number"
    ) {
      return { lng: parsed.lng, lat: parsed.lat };
    }
  } catch {
    /* ignore */
  }
  return null;
}

function saveLast(coord: LngLat): void {
  localStorage.setItem(LAST_KEY, JSON.stringify(coord));
}

async function termuxLocation(): Promise<LngLat | null> {
  // /api/location is a Vite dev-server middleware; static hosts (Pages) 404 it.
  if (!import.meta.env.DEV) return null;
  try {
    const res = await fetch("/api/location");
    if (!res.ok) return null;
    const data: unknown = await res.json();
    if (
      data &&
      typeof data === "object" &&
      "latitude" in data &&
      "longitude" in data &&
      typeof data.latitude === "number" &&
      typeof data.longitude === "number"
    ) {
      return { lng: data.longitude, lat: data.latitude };
    }
  } catch {
    /* ignore */
  }
  return null;
}

const last = readLast();

attachChat();

await ensureTilesUnlock();

const map = new maplibregl.Map({
  container: "map",
  style: STYLE_URL,
  center: last ? [last.lng, last.lat] : [10, 51],
  zoom: last ? 14 : 3.2,
  attributionControl: { compact: true },
  locale: mapLocale(),
});

map.addControl(
  new maplibregl.NavigationControl({ visualizePitch: true }),
  "bottom-right",
);

const geolocate = new maplibregl.GeolocateControl({
  positionOptions: { enableHighAccuracy: false, timeout: 20_000, maximumAge: 60_000 },
  fitBoundsOptions: { maxZoom: 16 },
  trackUserLocation: true,
  showUserLocation: true,
  showAccuracyCircle: true,
});
map.addControl(geolocate, "bottom-right");

const modeMapNode = document.getElementById("mode-map");
const modeLookNode = document.getElementById("mode-look");
const modeWalkNode = document.getElementById("mode-walk");
const modeHabitatNode = document.getElementById("mode-habitat");
const modeLoopNode = document.getElementById("mode-loop");
if (
  !(modeMapNode instanceof HTMLButtonElement) ||
  !(modeLookNode instanceof HTMLButtonElement) ||
  !(modeWalkNode instanceof HTMLButtonElement) ||
  !(modeHabitatNode instanceof HTMLButtonElement) ||
  !(modeLoopNode instanceof HTMLButtonElement)
) {
  throw new Error("missing mode buttons");
}
const modeMap: HTMLButtonElement = modeMapNode;
const modeLook: HTMLButtonElement = modeLookNode;
const modeWalk: HTMLButtonElement = modeWalkNode;
const modeHabitat: HTMLButtonElement = modeHabitatNode;
const modeLoop: HTMLButtonElement = modeLoopNode;

let mode: Mode = "map";
let selectedCell: string | null = null;

function setMode(next: Mode): void {
  mode = next;
  modeMap.classList.toggle("is-on", next === "map");
  modeLook.classList.toggle("is-on", next === "look");
  modeWalk.classList.toggle("is-on", next === "walk");
  modeHabitat.classList.toggle("is-on", next === "habitat");
  modeLoop.classList.toggle("is-on", next === "loop");
  writeUi(next, selectedCell);
  syncModeUrl(next);
}

function goMap(): void {
  walk.close();
  view3d.close();
  setMode("map");
}

function goLook(cell: string): void {
  selectedCell = cell;
  modeLook.disabled = false;
  modeWalk.disabled = false;
  modeHabitat.disabled = false;
  modeLoop.disabled = false;
  walk.close();
  setMode("look");
  view3d.open(cell);
}

function goWalk(cell: string): void {
  selectedCell = cell;
  modeLook.disabled = false;
  modeWalk.disabled = false;
  modeHabitat.disabled = false;
  modeLoop.disabled = false;
  view3d.close();
  setMode("walk");
  walk.open(cell, "stages");
}

function goHabitat(cell: string): void {
  selectedCell = cell;
  modeLook.disabled = false;
  modeWalk.disabled = false;
  modeHabitat.disabled = false;
  modeLoop.disabled = false;
  view3d.close();
  setMode("habitat");
  walk.open(cell, "habitat");
}

function goLoop(cell: string): void {
  selectedCell = cell;
  modeLook.disabled = false;
  modeWalk.disabled = false;
  modeHabitat.disabled = false;
  modeLoop.disabled = false;
  view3d.close();
  setMode("loop");
  walk.open(cell, "stages", { loop: true });
}

const walk = attachWalk({
  onLook: () => {
    if (selectedCell) goLook(selectedCell);
    else goMap();
  },
  onMap: () => goMap(),
  onFarm: (cell) => goHabitat(cell),
});

const view3d = attachView3d({
  onWalk: (cell) => goWalk(cell),
  onHabitat: (cell) => goHabitat(cell),
  onLoop: (cell) => goLoop(cell),
  onClose: () => setMode("map"),
});

const h3 = attachH3Overlay(map, {
  onFocus: setCellLabel,
  onSelect: (cell) => goLook(cell),
});

modeMap.addEventListener("click", () => goMap());
modeLook.addEventListener("click", () => {
  if (selectedCell) goLook(selectedCell);
});
modeWalk.addEventListener("click", () => {
  if (selectedCell) goWalk(selectedCell);
});
modeHabitat.addEventListener("click", () => {
  if (selectedCell) goHabitat(selectedCell);
});
modeLoop.addEventListener("click", () => {
  if (selectedCell) goLoop(selectedCell);
});

// Energy tab: a full-screen panel over whatever screen is open; it needs no hex.
const energy = attachEnergy({ onClose: () => closeEnergy() });
const modeEnergy = document.getElementById("mode-energy");
function openEnergy(): void {
  energy.open();
  modeEnergy?.classList.add("is-on");
  syncModeUrl("energy");
}
function closeEnergy(): void {
  energy.close();
  modeEnergy?.classList.remove("is-on");
  syncModeUrl(mode);
}
for (const id of ["mode-energy", "view3d-energy", "walk-energy"]) {
  document.getElementById(id)?.addEventListener("click", () => openEnergy());
}
if (modeFromSearch(location.search) === "energy") {
  openEnergy();
}

window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (energy.isOpen()) {
    closeEnergy();
    return;
  }
  if (mode === "walk" || mode === "habitat" || mode === "loop") {
    if (selectedCell) goLook(selectedCell);
    else goMap();
    return;
  }
  if (mode === "look") goMap();
});
if (last) h3.setHere(last);

let usedFallback = false;
let locateInFlight = false;

function flyTo(coord: LngLat, message: string): void {
  saveLast(coord);
  h3.setHere(coord);
  map.flyTo({ center: [coord.lng, coord.lat], zoom: 15, essential: true });
  setStatus(message, "ok");
}

function applyPosition(coord: LngLat, message: string): void {
  flyTo(coord, message);
}

async function fallbackLocation(): Promise<void> {
  if (usedFallback) return;
  usedFallback = true;
  const termux = await termuxLocation();
  if (termux) {
    applyPosition(termux, t("status.termux"));
    return;
  }
  const cached = readLast();
  if (cached) {
    applyPosition(cached, t("status.lastLoc"));
    return;
  }
  const network = await networkLocation();
  if (network) {
    applyPosition(network, t("status.approx"));
    return;
  }
  setStatus(t("status.unavailable"), "err");
}

/** Fresh GPS after Beat 1 / cold start. Resizes map first (overlay was covering it). */
async function locateUser(reason: "start" | "after-digout"): Promise<void> {
  if (locateInFlight) return;
  locateInFlight = true;
  usedFallback = false;
  setStatus(t("status.finding"));
  map.resize();

  try {
    // Let layout settle after digout overlay closes.
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    map.resize();

    // Started from the unlock click when possible. A later call is not a
    // user gesture, and GitHub Pages browsers drop those.
    const coord = await takeBrowserPosition();
    if (coord) {
      applyPosition(
        coord,
        reason === "after-digout"
          ? t("status.hereFollow")
          : t("status.here"),
      );
      return;
    }

    await fallbackLocation();
  } finally {
    locateInFlight = false;
  }
}

function beginMap(reason: "start" | "after-digout" = "start"): void {
  void locateUser(reason);
}

const digout = attachDigout({
  onComplete: () => {
    beginMap("after-digout");
  },
});

map.on("load", () => {
  map.resize();
  const requested = modeFromSearch(location.search);
  if (requested == null) dropInvalidModeParam();
  if (requested === "energy") {
    beginMap("start");
    openEnergy();
    return;
  }
  // A valid ?mode= wins over the last session so a shared link opens that screen.
  if (requested && requested !== "map") {
    const cell = demoCell();
    if (requested === "look") goLook(cell);
    else if (requested === "walk") goWalk(cell);
    else if (requested === "habitat") goHabitat(cell);
    else goLoop(cell);
    return;
  }
  const saved = readUi();
  // Building-design HMR / refresh: stay in Walk (or Look) instead of dropping to Map.
  // An explicit ?mode=map skips that restore and lands on the map (or dig-out).
  if (requested !== "map") {
    if (saved?.mode === "walk" && saved.cell) {
      goWalk(saved.cell);
      return;
    }
    if (saved?.mode === "habitat" && saved.cell) {
      goHabitat(saved.cell);
      return;
    }
    if (saved?.mode === "loop" && saved.cell) {
      goLoop(saved.cell);
      return;
    }
  }
  if (!digout.start()) {
    if (requested !== "map" && saved?.mode === "look" && saved.cell) {
      goLook(saved.cell);
    } else {
      beginMap("start");
    }
  }
});

geolocate.on("geolocate", (position: GeolocationPosition) => {
  const coord = {
    lng: position.coords.longitude,
    lat: position.coords.latitude,
  };
  applyPosition(coord, t("status.here"));
});

geolocate.on("error", () => {
  void fallbackLocation();
});

window.visualViewport?.addEventListener("resize", () => map.resize());
window.addEventListener("orientationchange", () => map.resize());

// Keep app shell alive across Walk/Look/building HMR — mode lives in sessionStorage.
if (import.meta.hot) {
  // Do NOT accept ./stages here — walk.ts rebuilds the strip in place.
  // Accepting stages from main would remount Walk and flash Map.
  import.meta.hot.accept(["./walk", "./view3d"], () => {
    const saved = readUi();
    if (saved?.mode === "walk" && saved.cell) {
      goWalk(saved.cell);
    } else if (saved?.mode === "habitat" && saved.cell) {
      goHabitat(saved.cell);
    } else if (saved?.mode === "loop" && saved.cell) {
      goLoop(saved.cell);
    } else if (saved?.mode === "look" && saved.cell) {
      goLook(saved.cell);
    }
  });
}
