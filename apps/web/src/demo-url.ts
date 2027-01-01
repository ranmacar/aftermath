/**
 * Copyable demo links: `?mode=` opens a named screen, and the query stays in
 * sync when the player switches modes (history.replaceState).
 *
 * Real mode names: map, look, walk (Build), habitat (Farm), loop, energy (Energy tab, no hex needed).
 * `farm` and `build` are accepted as aliases and rewritten to habitat / walk.
 * Missing or unknown values leave the default start path alone.
 *
 * Direct `?mode=` links always use free maps (no password unlock). The
 * explicit flag is `map=free`; a recognised `mode` implies it too.
 */

export const MODES = ["map", "look", "walk", "habitat", "loop", "energy"] as const;
export type DemoMode = (typeof MODES)[number];

const ALIASES: Record<string, DemoMode> = {
  map: "map",
  look: "look",
  walk: "walk",
  habitat: "habitat",
  loop: "loop",
  energy: "energy",
  farm: "habitat",
  build: "walk",
};

/** A real mode, or `null` when the value is missing or unrecognised. */
export function parseMode(raw: string | null | undefined): DemoMode | null {
  if (raw == null) return null;
  const key = raw.trim().toLowerCase();
  if (!key) return null;
  return ALIASES[key] ?? null;
}

export function modeFromSearch(search: string): DemoMode | null {
  return parseMode(new URLSearchParams(search).get("mode"));
}

export function hasModeParam(search: string): boolean {
  return new URLSearchParams(search).has("mode");
}

/** True when the query asks for, or a demo mode implies, free maps. */
export function wantsFreeMaps(search: string): boolean {
  const q = new URLSearchParams(search);
  if ((q.get("map") ?? "").trim().toLowerCase() === "free") return true;
  return parseMode(q.get("mode")) != null;
}

/**
 * Write the canonical mode into the URL, leaving other query params and the
 * hash alone. Map is the default, so its param is dropped.
 */
export function syncModeUrl(
  mode: DemoMode,
  href: string = location.href,
  historyApi: Pick<History, "replaceState"> = history,
): string {
  const url = new URL(href);
  if (mode === "map") url.searchParams.delete("mode");
  else {
    url.searchParams.set("mode", mode);
    url.searchParams.set("map", "free");
  }
  const next = `${url.pathname}${url.search}${url.hash}`;
  const cur = new URL(href);
  const prev = `${cur.pathname}${cur.search}${cur.hash}`;
  if (next !== prev) historyApi.replaceState(null, "", next);
  return next;
}

/** Drop a missing or unrecognised `mode` so a shared URL stays clean. */
export function dropInvalidModeParam(
  href: string = location.href,
  historyApi: Pick<History, "replaceState"> = history,
): string {
  const url = new URL(href);
  if (!url.searchParams.has("mode")) return `${url.pathname}${url.search}${url.hash}`;
  if (parseMode(url.searchParams.get("mode")) != null) {
    return `${url.pathname}${url.search}${url.hash}`;
  }
  url.searchParams.delete("mode");
  const next = `${url.pathname}${url.search}${url.hash}`;
  historyApi.replaceState(null, "", next);
  return next;
}
