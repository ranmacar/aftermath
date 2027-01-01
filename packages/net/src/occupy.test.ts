import assert from "node:assert/strict";
import { test } from "node:test";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { buildAnchor, buildRelease, buildState, parseClaim, parentOf, type ParsedAnchor } from "./claim.ts";
import { LEASE_S, PROTOCOL_EPOCH } from "./kinds.ts";
import { occupy } from "./occupy.ts";

const CELL = "8a2a1072b59ffff";
const NOW = PROTOCOL_EPOCH + 10_000;

function key() {
  const sk = generateSecretKey();
  return { sk, pk: getPublicKey(sk) };
}

test("example cell parent matches the spec", () => {
  assert.equal(parentOf(CELL), "872a1072bffffff");
});

test("a price field on an anchor is rejected", () => {
  const { sk } = key();
  const event = buildAnchor(sk, CELL, PROTOCOL_EPOCH + 10);
  const body = JSON.parse(event.content) as Record<string, unknown>;
  body.price = 1;
  const resigned = finalizeEvent({
    kind: event.kind,
    created_at: event.created_at,
    tags: event.tags,
    content: JSON.stringify(body),
  }, sk);
  assert.equal(parseClaim(resigned, NOW), null);
});

test("incomplete read is unknown even when a later anchor is in the page", () => {
  const alice = key();
  const bob = key();
  const early = buildAnchor(alice.sk, CELL, PROTOCOL_EPOCH + 100);
  const late = buildAnchor(bob.sk, CELL, PROTOCOL_EPOCH + 300);
  const status = occupy(CELL, [late], alice.pk, NOW, { complete: false });
  assert.deepEqual(status, { status: "unknown" });
  assert.equal("occupant" in status, false);
  assert.ok(early.id);
});

test("twelve events and complete false is unknown, not free", () => {
  const { sk } = key();
  const events = Array.from({ length: 12 }, (_, i) => buildAnchor(sk, CELL, PROTOCOL_EPOCH + 100 + i));
  const status = occupy(CELL, events, "f".repeat(64), NOW, { complete: false });
  assert.deepEqual(status, { status: "unknown" });
});

test("earliest anchor occupies the cell; a later one does not", () => {
  const alice = key();
  const bob = key();
  const early = buildAnchor(alice.sk, CELL, PROTOCOL_EPOCH + 100);
  const late = buildAnchor(bob.sk, CELL, PROTOCOL_EPOCH + 300);
  const status = occupy(CELL, [late, early], bob.pk, NOW, { complete: true });
  assert.equal(status.status, "taken");
  assert.equal(status.occupant?.pubkey, alice.pk);
  assert.equal(status.occupant?.anchorId, early.id);
  assert.equal(status.occupant?.claimedAt, PROTOCOL_EPOCH + 100);
});

function asAnchor(event: ReturnType<typeof buildAnchor>, now: number): ParsedAnchor {
  const parsed = parseClaim(event, now);
  assert.equal(parsed?.kind, "anchor");
  if (parsed?.kind !== "anchor") throw new Error("expected an anchor");
  return parsed;
}

test("the same pubkey sees mine", () => {
  const alice = key();
  const anchor = buildAnchor(alice.sk, CELL, PROTOCOL_EPOCH + 100);
  const state = buildState(alice.sk, asAnchor(anchor, NOW), "claim", PROTOCOL_EPOCH + 101, {
    roof: true,
    dig: false,
    floors: 0,
  });
  const status = occupy(CELL, [anchor, state], alice.pk, NOW, { complete: true });
  assert.equal(status.status, "mine");
  assert.equal(status.occupant?.quest?.roof, true);
});

test("progress does not move the occupancy clock", () => {
  const alice = key();
  const bob = key();
  const early = buildAnchor(alice.sk, CELL, PROTOCOL_EPOCH + 100);
  const late = buildAnchor(bob.sk, CELL, PROTOCOL_EPOCH + 300);
  const earlyParsed = parseClaim(early, NOW);
  assert.equal(earlyParsed?.kind, "anchor");
  if (earlyParsed?.kind !== "anchor") return;
  const progress = buildState(alice.sk, earlyParsed, "progress", PROTOCOL_EPOCH + 500, {
    roof: true,
    dig: true,
    floors: 2,
  });
  const status = occupy(CELL, [early, late, progress], bob.pk, PROTOCOL_EPOCH + 600, { complete: true });
  assert.equal(status.occupant?.pubkey, alice.pk);
  assert.equal(status.occupant?.claimedAt, PROTOCOL_EPOCH + 100);
  assert.equal(status.occupant?.quest?.floors, 2);
});

test("a release keeps the earlier anchor from occupying after it is released", () => {
  const alice = key();
  const bob = key();
  const early = buildAnchor(alice.sk, CELL, PROTOCOL_EPOCH + 100);
  const late = buildAnchor(bob.sk, CELL, PROTOCOL_EPOCH + 300);
  const earlyParsed = parseClaim(early, NOW);
  assert.equal(earlyParsed?.kind, "anchor");
  if (earlyParsed?.kind !== "anchor") return;
  const release = buildRelease(alice.sk, earlyParsed, PROTOCOL_EPOCH + 400);
  const status = occupy(CELL, [early, late, release], bob.pk, PROTOCOL_EPOCH + 500, { complete: true });
  assert.equal(status.status, "mine");
  assert.equal(status.occupant?.pubkey, bob.pk);
});

test("a state release without a kind 1411 still occupies and clears the quest", () => {
  const alice = key();
  const anchor = buildAnchor(alice.sk, CELL, PROTOCOL_EPOCH + 100);
  const parsed = parseClaim(anchor, NOW);
  assert.equal(parsed?.kind, "anchor");
  if (parsed?.kind !== "anchor") return;
  const face = buildState(alice.sk, parsed, "release", PROTOCOL_EPOCH + 200, null);
  const status = occupy(CELL, [anchor, face], "a".repeat(64), PROTOCOL_EPOCH + 300, { complete: true });
  assert.equal(status.status, "taken");
  assert.equal(status.occupant?.quest, null);
});

test("a lease of 30 days frees a quiet anchor", () => {
  const alice = key();
  const created = PROTOCOL_EPOCH + 100;
  const anchor = buildAnchor(alice.sk, CELL, created);
  const quiet = occupy(CELL, [anchor], alice.pk, created + LEASE_S + 1, { complete: true });
  assert.deepEqual(quiet, { status: "free" });
  const renewedAt = created + LEASE_S;
  const parsed = parseClaim(anchor, renewedAt);
  assert.equal(parsed?.kind, "anchor");
  if (parsed?.kind !== "anchor") return;
  const progress = buildState(alice.sk, parsed, "progress", renewedAt, { roof: true, dig: false, floors: 0 });
  const renewed = occupy(CELL, [anchor, progress], alice.pk, renewedAt + LEASE_S, { complete: true });
  assert.equal(renewed.status, "mine");
});

test("a non-integer floor and a second e tag fail validation", () => {
  const { sk } = key();
  const anchor = buildAnchor(sk, CELL, PROTOCOL_EPOCH + 10);
  const parsed = asAnchor(anchor, NOW);
  const badFloor = buildState(sk, parsed, "progress", PROTOCOL_EPOCH + 20, { roof: true, dig: false, floors: 1.5 });
  assert.equal(parseClaim(badFloor, NOW), null);
  const good = buildState(sk, parsed, "progress", PROTOCOL_EPOCH + 21, { roof: false, dig: false, floors: 0 });
  const second = finalizeEvent({
    kind: good.kind,
    created_at: good.created_at,
    tags: [...good.tags, ["e", "ab".repeat(32)]],
    content: good.content,
  }, sk);
  assert.equal(parseClaim(second, NOW), null);
});
