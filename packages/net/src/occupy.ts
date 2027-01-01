import type { Event } from "nostr-tools/pure";
import { parseClaim, type ParsedAnchor, type ParsedState, type QuestStamp } from "./claim.ts";
import { LEASE_S, MIN_ANSWERS } from "./kinds.ts";

export type Status = "free" | "taken" | "mine" | "unknown";

export type Occupant = {
  pubkey: string;
  anchorId: string;
  claimedAt: number;
  /** Finished relays that returned this anchor. At least MIN_ANSWERS when known. */
  confirmedOn: number;
  quest: QuestStamp | null;
  note?: string;
};

export type CellStatus = {
  status: Status;
  /** Set only when status is "taken" or "mine". */
  occupant?: Occupant;
};

export type ReadComplete = {
  /**
   * True only after MIN_ANSWERS relays finished a complete kind-1410 page.
   * A first page alone does not count. A full page whose oldest created_at
   * did not move does not count.
   */
  complete: boolean;
  /** Finished relays whose stored set included the occupying anchor. */
  confirmedOn?: number;
};

const unknown: CellStatus = { status: "unknown" };
const free: CellStatus = { status: "free" };

function earlier(a: Event, b: Event): Event {
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? a : b;
  return a.id < b.id ? a : b;
}

function laterState(a: ParsedState, b: ParsedState): ParsedState {
  if (a.event.created_at !== b.event.created_at) {
    return a.event.created_at > b.event.created_at ? a : b;
  }
  return a.event.id < b.event.id ? a : b;
}

/**
 * Who occupies this cell, from events that already arrived.
 * Invalid events are dropped. Incomplete reads are unknown, never free,
 * and never name an occupant from the newest page.
 */
export function occupy(
  cell: string,
  events: readonly Event[],
  me: string,
  now: number,
  read: ReadComplete,
): CellStatus {
  if (!read.complete) return unknown;

  const anchors: ParsedAnchor[] = [];
  const releases: { pubkey: string; anchor: string; createdAt: number; claimedAt: number }[] = [];
  const states: ParsedState[] = [];

  for (const event of events) {
    const parsed = parseClaim(event, now);
    if (!parsed || parsed.cell !== cell) continue;
    if (parsed.kind === "anchor") anchors.push(parsed);
    else if (parsed.kind === "release") {
      releases.push({
        pubkey: parsed.event.pubkey,
        anchor: parsed.anchor,
        createdAt: parsed.event.created_at,
        claimedAt: parsed.claimedAt,
      });
    } else states.push(parsed);
  }

  if (anchors.length === 0) return free;

  const released = new Set<string>();
  for (const rel of releases) {
    const anchor = anchors.find((item) => item.event.id === rel.anchor && item.event.pubkey === rel.pubkey);
    if (!anchor) continue;
    if (rel.createdAt < anchor.event.created_at) continue;
    if (rel.claimedAt !== anchor.claimedAt) continue;
    released.add(anchor.event.id);
  }

  const byPubkey = new Map<string, ParsedAnchor>();
  for (const anchor of anchors) {
    if (released.has(anchor.event.id)) continue;
    const prev = byPubkey.get(anchor.event.pubkey);
    if (!prev || earlier(anchor.event, prev.event) === anchor.event) {
      byPubkey.set(anchor.event.pubkey, anchor);
    }
  }

  const live: ParsedAnchor[] = [];
  for (const anchor of byPubkey.values()) {
    const mine = states.filter((state) =>
      state.event.pubkey === anchor.event.pubkey && state.anchor === anchor.event.id
    );
    let latest: ParsedState | undefined;
    for (const state of mine) latest = latest ? laterState(latest, state) : state;
    let activity = anchor.event.created_at;
    if (latest && latest.action !== "release" && latest.event.created_at > activity) {
      activity = latest.event.created_at;
    }
    if (now - activity > LEASE_S) continue;
    live.push(anchor);
  }

  if (live.length === 0) return free;

  let fact = live[0]!;
  for (const anchor of live.slice(1)) {
    if (earlier(anchor.event, fact.event) === anchor.event) fact = anchor;
  }

  const stamp = states.filter((state) =>
    state.event.pubkey === fact.event.pubkey && state.anchor === fact.event.id
  );
  let latest: ParsedState | undefined;
  for (const state of stamp) latest = latest ? laterState(latest, state) : state;
  const cleared = latest?.action === "release";
  const occupant: Occupant = {
    pubkey: fact.event.pubkey,
    anchorId: fact.event.id,
    claimedAt: fact.claimedAt,
    confirmedOn: read.confirmedOn ?? MIN_ANSWERS,
    quest: cleared ? null : (latest?.quest ?? null),
    note: cleared ? undefined : latest?.note,
  };
  return {
    status: fact.event.pubkey === me ? "mine" : "taken",
    occupant,
  };
}
