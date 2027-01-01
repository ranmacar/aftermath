import { cellToParent, getResolution, isValidCell } from "h3-js";
import { finalizeEvent, verifyEvent, type Event, type EventTemplate } from "nostr-tools/pure";
import {
  ANCHOR_KIND,
  BUCKET_TAG,
  CELL_RES,
  CONTENT_MAX_BYTES,
  FLOORS_MAX,
  FUTURE_SKEW_S,
  NOTE_MAX,
  PARENT_RES,
  PROTOCOL_EPOCH,
  RELEASE_KIND,
  STATE_KIND,
} from "./kinds.ts";

export type QuestStamp = {
  roof: boolean;
  dig: boolean;
  floors: number;
};

export type ClaimAction = "claim" | "progress" | "release";

export type ParsedAnchor = {
  kind: "anchor";
  event: Event;
  cell: string;
  parent: string;
  claimedAt: number;
};

export type ParsedRelease = {
  kind: "release";
  event: Event;
  cell: string;
  parent: string;
  anchor: string;
  claimedAt: number;
};

export type ParsedState = {
  kind: "state";
  event: Event;
  cell: string;
  parent: string;
  anchor: string;
  claimedAt: number;
  action: ClaimAction;
  quest: QuestStamp | null;
  note?: string;
};

export type ParsedClaim = ParsedAnchor | ParsedRelease | ParsedState;

const HEX64 = /^[0-9a-f]{64}$/;
const ANCHOR_KEYS = ["v", "cell", "res", "parent", "claimed_at"];
const RELEASE_KEYS = ["v", "cell", "anchor", "claimed_at"];
const STATE_KEYS = ["v", "action", "cell", "res", "parent", "claimed_at", "anchor", "quest"];

function tagValues(tags: string[][], name: string): string[] {
  const out: string[] = [];
  for (const tag of tags) {
    if (tag[0] === name && tag[1] !== undefined) out.push(tag[1]);
  }
  return out;
}

function sameKeys(obj: Record<string, unknown>, allowed: readonly string[], optional: readonly string[] = []): boolean {
  const keys = Object.keys(obj);
  for (const key of keys) {
    if (!allowed.includes(key) && !optional.includes(key)) return false;
  }
  for (const key of allowed) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) return false;
  }
  return true;
}

function h3Pair(cell: string, parent: string): boolean {
  if (cell !== cell.toLowerCase() || parent !== parent.toLowerCase()) return false;
  if (!isValidCell(cell) || !isValidCell(parent)) return false;
  if (getResolution(cell) !== CELL_RES || getResolution(parent) !== PARENT_RES) return false;
  return cellToParent(cell, PARENT_RES) === parent;
}

function isQuest(value: unknown): value is QuestStamp {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const q = value as Record<string, unknown>;
  if (!sameKeys(q, ["roof", "dig", "floors"])) return false;
  if (typeof q.roof !== "boolean" || typeof q.dig !== "boolean") return false;
  if (typeof q.floors !== "number" || !Number.isInteger(q.floors)) return false;
  return q.floors >= 0 && q.floors <= FLOORS_MAX;
}

function contentBytes(content: string): number {
  return new TextEncoder().encode(content).length;
}

/** Drop the event when any check fails. It does not occupy and it does not release. */
export function parseClaim(event: Event, now: number): ParsedClaim | null {
  if (!verifyEvent(event)) return null;
  if (event.kind !== ANCHOR_KIND && event.kind !== RELEASE_KIND && event.kind !== STATE_KIND) return null;
  if (!Number.isInteger(event.created_at)) return null;
  if (event.created_at < PROTOCOL_EPOCH || event.created_at > now + FUTURE_SKEW_S) return null;
  if (contentBytes(event.content) > CONTENT_MAX_BYTES) return null;

  const d = tagValues(event.tags, "d");
  const bucket = tagValues(event.tags, BUCKET_TAG);
  if (d.length !== 1 || bucket.length !== 1) return null;
  const cell = d[0]!;
  const parent = bucket[0]!;
  if (!h3Pair(cell, parent)) return null;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(event.content);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    body = parsed as Record<string, unknown>;
  } catch {
    return null;
  }
  if (body.v !== 1) return null;

  const eTags = tagValues(event.tags, "e");

  if (event.kind === ANCHOR_KIND) {
    if (eTags.length !== 0) return null;
    if (!sameKeys(body, ANCHOR_KEYS)) return null;
    if (body.cell !== cell || body.parent !== parent || body.res !== CELL_RES) return null;
    if (body.claimed_at !== event.created_at) return null;
    return { kind: "anchor", event, cell, parent, claimedAt: event.created_at };
  }

  if (eTags.length !== 1 || !HEX64.test(eTags[0]!)) return null;
  const anchor = eTags[0]!;
  if (body.anchor !== anchor) return null;
  if (typeof body.claimed_at !== "number" || !Number.isInteger(body.claimed_at)) return null;
  if (body.cell !== cell) return null;

  if (event.kind === RELEASE_KIND) {
    if (!sameKeys(body, RELEASE_KEYS)) return null;
    return { kind: "release", event, cell, parent, anchor, claimedAt: body.claimed_at };
  }

  if (!sameKeys(body, STATE_KEYS, ["note"])) return null;
  if (body.parent !== parent || body.res !== CELL_RES) return null;
  if (body.action !== "claim" && body.action !== "progress" && body.action !== "release") return null;
  const actions = tagValues(event.tags, "action");
  if (actions.length !== 1 || actions[0] !== body.action) return null;
  if (body.action === "release") {
    if (body.quest !== null) return null;
  } else if (!isQuest(body.quest)) {
    return null;
  }
  let note: string | undefined;
  if (Object.prototype.hasOwnProperty.call(body, "note")) {
    if (typeof body.note !== "string") return null;
    if (Array.from(body.note).length > NOTE_MAX) return null;
    note = body.note;
  }
  return {
    kind: "state",
    event,
    cell,
    parent,
    anchor,
    claimedAt: body.claimed_at,
    action: body.action,
    quest: body.action === "release" ? null : (body.quest as QuestStamp),
    note,
  };
}

function sign(template: EventTemplate, sk: Uint8Array): Event {
  return finalizeEvent(template, sk);
}

export function parentOf(cell: string): string {
  if (!isValidCell(cell) || getResolution(cell) !== CELL_RES) {
    throw new Error("cell is not a res-10 H3 index");
  }
  return cellToParent(cell, PARENT_RES);
}

export function buildAnchor(sk: Uint8Array, cell: string, createdAt: number): Event {
  const parent = parentOf(cell);
  const content = { v: 1, cell, res: CELL_RES, parent, claimed_at: createdAt };
  return sign({
    kind: ANCHOR_KIND,
    created_at: createdAt,
    tags: [
      ["d", cell],
      [BUCKET_TAG, parent],
      ["alt", "SOIL cell claim anchor"],
    ],
    content: JSON.stringify(content),
  }, sk);
}

export function buildRelease(sk: Uint8Array, anchor: ParsedAnchor, createdAt: number): Event {
  const content = {
    v: 1,
    cell: anchor.cell,
    anchor: anchor.event.id,
    claimed_at: anchor.claimedAt,
  };
  return sign({
    kind: RELEASE_KIND,
    created_at: createdAt,
    tags: [
      ["d", anchor.cell],
      [BUCKET_TAG, anchor.parent],
      ["e", anchor.event.id],
      ["alt", "SOIL cell claim release"],
    ],
    content: JSON.stringify(content),
  }, sk);
}

export function buildState(
  sk: Uint8Array,
  anchor: ParsedAnchor,
  action: ClaimAction,
  createdAt: number,
  quest: QuestStamp | null,
  note?: string,
): Event {
  const content: Record<string, unknown> = {
    v: 1,
    action,
    cell: anchor.cell,
    res: CELL_RES,
    parent: anchor.parent,
    claimed_at: anchor.claimedAt,
    anchor: anchor.event.id,
    quest: action === "release" ? null : quest,
  };
  if (note !== undefined) content.note = note;
  return sign({
    kind: STATE_KIND,
    created_at: createdAt,
    tags: [
      ["d", anchor.cell],
      [BUCKET_TAG, anchor.parent],
      ["action", action],
      ["e", anchor.event.id],
      ["alt", "SOIL cell claim"],
    ],
    content: JSON.stringify(content),
  }, sk);
}
