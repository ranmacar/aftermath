/** Kind numbers, epoch, and limits for the Soil claim noticeboard. */

export const ANCHOR_KIND = 1410 as const;
export const RELEASE_KIND = 1411 as const;
export const STATE_KIND = 30410 as const;

export const CELL_RES = 10 as const;
export const PARENT_RES = 7 as const;

/** 2026-12-06T00:00:00Z. Anchors cannot predate the protocol. */
export const PROTOCOL_EPOCH = 1_796_515_200 as const;

export const FUTURE_SKEW_S = 600;
/** 30 days. Only clients that implement this free a cell. Relays do not expire events. */
export const LEASE_S = 30 * 24 * 60 * 60; // 2_592_000
export const MIN_ANSWERS = 2;
export const PUBLISH_TIMEOUT_MS = 8_000;
/** Matches the three public candidates' NIP-11 max_limit. Asking for more does not raise their cap. */
export const REQ_LIMIT = 500;
export const MAX_PARENTS = 16;
export const MAX_OPEN_PARENT_REQS = 7;
export const MAX_CONCURRENT_REQS = 8;
export const VIEWPORT_DEBOUNCE_MS = 400;
export const PROGRESS_MIN_INTERVAL_S = 15;
export const FLOORS_MAX = 64;
export const NOTE_MAX = 280;
export const CONTENT_MAX_BYTES = 4096;

/** Res-7 bucket. Kind pages use this letter. Not `h` (NIP-29) and not `g` (NIP-52). */
export const BUCKET_TAG = "j" as const;

export const DEFAULT_RELAYS = [
  "wss://nos.lol",
  "wss://relay.primal.net",
  "wss://nostr.mom",
] as const;

/**
 * Accepts required on an occupancy-changing event (kind 1410 or 1411)
 * so every read set of size MIN_ANSWERS intersects the relays that stored it.
 * 3 relays → 2, 4 relays → 3, 2 relays → 1. Fewer than MIN_ANSWERS throws.
 */
export function anchorQuorum(relayCount: number): number {
  if (!Number.isInteger(relayCount) || relayCount < MIN_ANSWERS) {
    throw new Error("need at least MIN_ANSWERS relays");
  }
  return relayCount - MIN_ANSWERS + 1;
}
