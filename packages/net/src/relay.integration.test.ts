import assert from "node:assert/strict";
import { test } from "node:test";
import { generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { buildAnchor } from "./claim.ts";
import { PROTOCOL_EPOCH } from "./kinds.ts";
import { LocalRelay } from "./local-relay.ts";
import { cellStatusOn, publishOne, readKind1410 } from "./pool.ts";

const CELL = "8a2a1072b59ffff";

test("a local relay stores a claim and gives it back", async () => {
  const relay = await LocalRelay.listen(0);
  try {
    const sk = generateSecretKey();
    const pk = getPublicKey(sk);
    const anchor = buildAnchor(sk, CELL, PROTOCOL_EPOCH + 50);
    const published = await publishOne(relay.url, anchor);
    assert.equal(published.ok, true);

    const clock = await readKind1410(relay.url, { d: CELL });
    assert.equal(clock.complete, true);
    assert.equal(clock.events.length, 1);
    assert.equal(clock.events[0]?.id, anchor.id);
    assert.equal(clock.events[0]?.pubkey, pk);
  } finally {
    await relay.close();
  }
});

test("two local relays: the earlier anchor occupies the cell", async () => {
  const a = await LocalRelay.listen(0);
  const b = await LocalRelay.listen(0);
  try {
    const alice = generateSecretKey();
    const bob = generateSecretKey();
    const alicePk = getPublicKey(alice);
    const early = buildAnchor(alice, CELL, PROTOCOL_EPOCH + 100);
    const late = buildAnchor(bob, CELL, PROTOCOL_EPOCH + 300);
    for (const url of [a.url, b.url]) {
      assert.equal((await publishOne(url, early)).ok, true);
      assert.equal((await publishOne(url, late)).ok, true);
    }
    const status = await cellStatusOn([a.url, b.url], CELL, alicePk, PROTOCOL_EPOCH + 1_000);
    assert.equal(status.status, "mine");
    assert.equal(status.occupant?.anchorId, early.id);
    assert.equal(status.occupant?.claimedAt, PROTOCOL_EPOCH + 100);
  } finally {
    await a.close();
    await b.close();
  }
});

test("one local relay is not enough to call a cell free or taken", async () => {
  const relay = await LocalRelay.listen(0);
  try {
    const sk = generateSecretKey();
    const anchor = buildAnchor(sk, CELL, PROTOCOL_EPOCH + 80);
    await publishOne(relay.url, anchor);
    const status = await cellStatusOn([relay.url], CELL, getPublicKey(sk), PROTOCOL_EPOCH + 200);
    assert.deepEqual(status, { status: "unknown" });
  } finally {
    await relay.close();
  }
});
