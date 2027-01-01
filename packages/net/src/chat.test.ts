import assert from "node:assert/strict";
import { test } from "node:test";
import { finalizeEvent, generateSecretKey, getPublicKey } from "nostr-tools/pure";
import { buildChat, chatRelays, openChat, parseChat, postChat, type ChatLine } from "./chat.ts";
import { buildAnchor } from "./claim.ts";
import { DEFAULT_RELAYS, NOTE_MAX, PROTOCOL_EPOCH } from "./kinds.ts";
import { LocalRelay } from "./local-relay.ts";
import { publishOne } from "./pool.ts";

const CELL = "8a2a1072b59ffff";

async function waitFor(ready: () => boolean, label: string): Promise<void> {
  const start = Date.now();
  while (!ready()) {
    if (Date.now() - start > 3_000) throw new Error(label);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test("chat relays default to the three public relays and allow one local relay", () => {
  assert.deepEqual(chatRelays(""), [...DEFAULT_RELAYS]);
  assert.deepEqual(chatRelays("ws://127.0.0.1:4869"), ["ws://127.0.0.1:4869"]);
  assert.throws(() => chatRelays("http://127.0.0.1:4869"), /websocket/);
});

test("an empty note, a long note, a plain kind 1, and a claim are not room messages", () => {
  const sk = generateSecretKey();
  assert.throws(() => buildChat(sk, "   "), /empty/);
  assert.throws(() => buildChat(sk, "a".repeat(NOTE_MAX + 1)), /too long/);
  const built = buildChat(sk, "hello", PROTOCOL_EPOCH + 5);
  assert.equal(parseChat(built, PROTOCOL_EPOCH + 10)?.text, "hello");

  const plain = finalizeEvent({
    kind: 1,
    created_at: PROTOCOL_EPOCH + 5,
    tags: [["t", "soil"]],
    content: "not in the room",
  }, sk);
  assert.equal(parseChat(plain, PROTOCOL_EPOCH + 10), null);

  const anchor = buildAnchor(sk, CELL, PROTOCOL_EPOCH + 5);
  assert.equal(parseChat(anchor, PROTOCOL_EPOCH + 10), null);
});

test("two players exchange notes on one local relay", async () => {
  const relay = await LocalRelay.listen(0);
  const lines: ChatLine[] = [];
  let connected = 0;
  let stop = () => {};
  try {
    const alice = generateSecretKey();
    const bob = generateSecretKey();
    const first = buildChat(alice, "first", PROTOCOL_EPOCH + 5);
    assert.equal((await postChat([relay.url], first)).posted, true);

    stop = openChat([relay.url], (line) => lines.push(line), (status) => {
      connected = status.connected;
    });
    await waitFor(() => connected === 1 && lines.some((line) => line.id === first.id), "history did not arrive");

    const second = buildChat(bob, "second", PROTOCOL_EPOCH + 9);
    assert.equal((await postChat([relay.url], second)).posted, true);
    await waitFor(() => lines.some((line) => line.id === second.id), "live note did not arrive");

    assert.deepEqual(lines.map((line) => line.text), ["first", "second"]);
    assert.equal(lines[0]?.pubkey, getPublicKey(alice));
    assert.equal(lines[1]?.pubkey, getPublicKey(bob));

    const anchor = buildAnchor(alice, CELL, PROTOCOL_EPOCH + 20);
    assert.equal((await publishOne(relay.url, anchor)).ok, true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(lines.length, 2);
  } finally {
    stop();
    await relay.close();
  }
});
