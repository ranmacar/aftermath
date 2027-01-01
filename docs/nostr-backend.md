# Where this spec lives

This spec was written for `/root/Soil/nostr` on 2026-12-06 and reviewed there. The library is now `packages/net` (`@aftermath/net`) in this repository. The game is `apps/web`. Claims stay off the map. Player chat is the public kind-1 room and is on the page. The protocol below is unchanged. Paths in the body that say `nostr/packages/net` or `@soil/net` mean `packages/net` and `@aftermath/net`.

# Soil Nostr Backend — Claim Noticeboard

| | |
| --- | --- |
| **Author** | TBD |
| **Date** | 2026-12-06 |
| **Status** | Draft |
| **Scope** | `nostr/` package only. Parent Cardano/Cloudflare app is context, not a dependency. |

## Overview

Soil’s next era (`/root/Soil/nostr`) is a phone-local map and, later, a Nostr community, store, and tower game. The only code that exists today is `apps/web`: a Vite + TypeScript MapLibre map with an H3 resolution-10 overlay, a Babylon Look mode, and a Babylon Walk mode. Nostr events, cell claims, and the store are explicitly out of scope for that slice (`nostr/PLAN.md`). There is no `packages/net`, no `packages/sim`, and no `nostr/docs`.

This document specifies the backend those later slices need, starting with the first playable: pick a free H3 res-10 cell, run the local mini-quests, and publish a claim that other phones can see on the same map. The “backend” is not an application server. It is a browser library (`packages/net`) that speaks NIP-01 to a small set of public relays, plus a client-side occupancy rule those relays do not understand. Relays store and fan out events. They do not decide who owns a cell.

The parent repo (`/root/Soil`, `worker.js`, Cloudflare R2, Cardano testnet, BIT, DOVS) stays where it is. Nothing in this design writes to R2 or signs a Cardano transaction.

## Background and motivation

### Two eras in one tree

`/root/Soil/README.md` describes a Cardano testnet marketplace: Solid.js (specified; the repo’s worker is plain JS), Cloudflare Workers, R2 JSON documents, identity NFTs, a bit token, and asset shares. `BACKEND_IMPLEMENTATION_PLAN.md` and `worker.js` are that system. `nostr/README.md` calls the parent “the Cardano/Cloudflare prototype” and this package “the next-era stack.”

The eras share a product name and a repo. They do not share a database, a session, or an identity. A Nostr pubkey is not an identity NFT. v1 does not map one to the other.

### What the map slice already does

`apps/web/src/h3-overlay.ts` exports `H3_RES = 10` and draws a disk of cells around the map center when zoom is at least 13 (`MAX_RING = 14`). Selection is a MapLibre click on the fill layer. The selected id is the string returned by `h3-js` `latLngToCell`. `main.ts` remembers the last GPS fix in `localStorage` under `soil:last-loc` and falls back to the Vite middleware `GET /api/location` (`vite.config.ts`), which shells out to `termux-location`. The page is `http://127.0.0.1:5173` with no third-party scripts (`apps/web/index.html`).

`nostr/package.json` is an npm workspace (`apps/*`, `packages/*`) and overrides `rollup` with `@rollup/wasm-node` because native Rollup cannot `dlopen` inside Termux PRoot. Any new package has to stay pure ESM and free of native addons so that same Vite process can import it.

### Why a noticeboard, not a server

`PLAN.md` is explicit: the local sim is authoritative for your settlement; Nostr is the shared noticeboard; interactions are slow. The first playable does not need accounts, a moderation queue, or a geo database. It needs a signed public record of “this pubkey says they have this cell,” a way to ask “is this cell free?” for the cells on screen, and a rule when two records disagree. Those are client questions. A relay cannot answer them.

### Cell size

`PLAN.md` and `nostr/README.md` call res 10 “~1 ha.” The H3 4.x table (the version `h3-js` 4.5.0 implements) says otherwise:

| Resolution | Average hexagon area | Pentagon area | Average edge |
| --- | --- | --- | --- |
| 10 | 15,047.502 m² (1.505 ha) | 7,592.318 m² | 75.86 m |
| 7 | 5.161 km² | 2.605 km² | 1,406 m |

Source: [H3 cell statistics](https://h3geo.org/docs/core-library/restable/), H3 4.x. There are exactly 12 pentagons at every resolution. This design keeps `H3_RES = 10` as locked in the overlay. It does not switch to a resolution whose average area is closer to 1 ha. Pentagons are claimable cells; they are just smaller.

## Goals and non-goals

### Goals (v1)

1. A phone browser can create a Nostr identity without a NIP-07 extension.
2. The user can publish a claim on one H3 res-10 cell, update a small quest stamp, and release the cell.
3. Another phone, using the same relay list, can paint claimed cells on the existing MapLibre overlay and can refuse to treat a cell as free when the relay answers are incomplete.
4. Conflict handling is defined for two pubkeys, for a pubkey updating their own claim, and for relays that drop or disagree.
5. The library runs inside the existing Vite app under the wasm-node Rollup override.

### Non-goals (v1)

- Payments, zaps, NWC, invoices, the 5% IP pool, FRAND/importance math, fractional IP, FTO licensing text.
- Blossom uploads and nsite deploys.
- Idea feeds, long-form posts, comments, reactions. Community events are the product direction; they are not required to claim a cell.
- WebRTC or any live presence.
- Cardano, BIT, DOVS, `worker.js`, R2, identity NFTs. No bridge.
- A moderation queue, block lists, NIP-56 reports, invite-only relays.
- Running a relay on the phone, or operating one for v1.
- GPS proof of being inside the cell. The map already lets you tap any visible cell. Spoofable GPS would not make a proof anyway.
- Full `packages/sim`. The quest stamp is a plain JSON object the web app can fill from local state until sim exists.
- Shipping, physical logistics, tower construction.

## Requirements

Traceability is to `nostr/README.md` (“Locked direction”) and `nostr/PLAN.md` unless noted.

### v1 functional

| ID | Requirement | Source |
| --- | --- | --- |
| F1 | Identity is a secp256k1 Nostr keypair. The phone must work with no `window.nostr`. | Community identity; device constraint in `nostr/README.md` |
| F2 | If `window.nostr` exists, signing goes through it and the page never sees the secret. | NIP-07, optional path |
| F3 | User can claim a cell the client currently believes is free, for the H3 id the overlay already uses (`latLngToCell` at res 10). | First playable in `PLAN.md`; `H3_RES` in `h3-overlay.ts` |
| F4 | User can publish quest progress: solar roof done, dig done, floor count. Local sim (or a local stand-in) remains authoritative. The event is a notice, not a command other clients execute. | “Local sim authoritative; Nostr is the shared noticeboard”; mini-quests in `PLAN.md` |
| F5 | User can release a cell they claimed. | Needed for F6 to be meaningful after a mis-tap |
| F6 | “Is this cell free?” returns `{ status, occupant? }` with `status` of `free`, `taken`, `mine`, or `unknown`. `occupant` is set only for `taken` and `mine`. `unknown` is not free and does not name an occupant. | Shared map; relays drop events |
| F7 | The viewport shows other people’s claims for the cells `attachH3Overlay` already draws. | “claim visible on a shared Nostr map” |
| F8 | Two anchors on one cell: the earliest valid complete anchor is the fact on the noticeboard. A later anchor does not occupy the cell. This is not a contest. Updating progress must not reset that time. A release must remain visible after a later reclaim. | Noticeboard fact, this document |
| F9 | Publish goes to every configured relay. The anchor is confirmed only when the accept set intersects every read set of size `MIN_ANSWERS` (see quorum below). The UI distinguishes that from posted and failed. A longer `VITE_SOIL_RELAYS` list raises the anchor bar; it is not a drop-in for “any two.” | Relay disagreement |
| F10 | The secret is not written to `localStorage` in the clear, not put in the URL, and not sent to `/api/location`. | Phone browser threat model |
| F11 | The v1 button offers one active claim. That is a UI convenience, not a control. The protocol does not enforce it. Any other client can publish an anchor per cell, including every res-10 child of a res-7 parent. | First playable, without pretending relays are policy servers |
| F12 | Clients that implement `LEASE_S` ignore occupancy whose last activity is older than the lease. Clients that skip the lease will not free those cells. Relays are not asked to delete them. | Operational, see lease below |

### v1 non-functional

| ID | Requirement | Target |
| --- | --- | --- |
| N1 | Library imports from the Vite app on this phone. | No native Node addons. No `ws` polyfill in the browser. noble/scure only. |
| N2 | Viewport subscription, phone network. | p50 end-of-stored-events under 1.5 s, p95 under 4 s, for a sparse map (under 100 matching events). Not an SLO we can force on public relays; the UI must show “still asking” until then. |
| N3 | Publish quorum. | Parallel publish, 8 s budget. Anchor confirmed means `anchorQuorum(relayCount) = relayCount - MIN_ANSWERS + 1` relays returned `OK` true (2 of 3 on the default list, 3 of 4 if someone adds a relay). Fewer than `MIN_ANSWERS` relays is a config error and the pool does not start. |
| N4 | Occupancy math. | Synchronous, under 16 ms for 500 events on the phone. |
| N5 | Event body. | UTF-8 content under 4 KB. Quest stamp is a few dozen bytes. |
| N6 | Expected load for v1. | Tens to low hundreds of claims worldwide, not a full res-7 cell (a res-7 hexagon has 7³ = 343 res-10 children; pentagon lineage has fewer). Design point is “sparse.” A dense parent is handled by paginating kind 1410 until a follow-up page is shorter than `REQ_LIMIT` and contains only ids already in hand (or NIP-67 `"finish"`). A full page whose oldest `created_at` does not move stays `unknown`. No indexer. |
| N7 | Storage we operate. | None in v1. A claim is on the order of 1 KB on relays we do not run. 10⁴ claims ≈ 10 MB, their problem. |
| N8 | Availability. | The map slice keeps working with Nostr disabled. One dead relay does not blank the map. Fewer than `MIN_ANSWERS` relays finishing a parent, or a parent whose kind-1410 pages are not complete, yields `unknown` for every cell in that parent. That is not an empty map sold as truth, and it is not an occupant taken from the newest page. |

### Later (not designed here beyond the seam)

| ID | Later requirement | Seam left in v1 |
| --- | --- | --- |
| L1 | Ideas circulate as events. | Do not overload claim kinds. Direction: kind 1 text notes with a `t` tag `soil`, or kind 30023 long-form when a real post exists. Separate design. |
| L2 | Static apps via Blossom + nsite. | No blob client in v1. Kinds to use when that work starts: Blossom server list kind 10063 and upload auth kind 24242 (NIP-B7); nsite root kind 15128, named site kind 35128, snapshot kind 5128 (NIP-5A). Do not mint new kinds for those. Legacy nsite kind 34128 is deprecated. |
| L3 | Store: buy product and/or IP. About 5% of each sale to an importance-weighted IP pool. FRAND-like license for in-repo IP. Fractional tradable IP. | No price, invoice, or pool event in v1. NIP-15 (kinds 30017–30020) is marked unrecommended upstream; do not adopt it. A future store design should start from NIP-99 kind 30402 and extend it, because 30402 has no notion of fractional IP or a pool. The pool algorithm stays out of scope, as `PLAN.md` already says. |
| L4 | Optional indexer if kind-1410 pagination of a res-7 parent stops finishing. | Per-parent pagination is the v1 response. An indexer is not required while that finishes. No indexer in v1, including as a mass-claim defense. |
| L6 | WebRTC presence. | No kind, no socket, no peer id. |
| L7 | Cardano bridge. | No tag for a stake address, policy id, or tx hash. |

## Tools

Versions below were checked in December 2026 against npm and the Nostr NIPs master tree. Pin `nostr-tools` at implementation time to the 2.26.x you install; do not jump a major without re-reading its exports. Do not invent a newer version in the PR.

### Use

| Tool | Pin | Role |
| --- | --- | --- |
| `nostr-tools` | 2.26.1 on npm (latest tag observed; published mid-November 2026). GitHub `nbd-wtf/nostr-tools` `package.json` on master still read `2.26.0`. | Sign, verify, talk to relays. npm **package name is `nostr-tools`**. Import subpaths `nostr-tools/pure`, `nostr-tools/relay`, `nostr-tools/nip19`, `nostr-tools/nip49`. The npm README also shows JSR-style `@nostr/tools/...` imports; those are the JSR package, not the name this workspace installs. |
| `@noble/curves`, `@noble/hashes`, `@noble/ciphers`, `@scure/base` | Transitive from `nostr-tools` 2.26 (noble/scure 2.4.0 in that package.json). Do not import them except for hex helpers already used by nostr-tools examples (`@noble/hashes/utils.js`). | Pure JS secp256k1 and NIP-49. Works in the browser. No `dlopen`. |
| `h3-js` | `^4.5.0`, already locked at 4.5.0 by `apps/web`. | `isValidCell`, `getResolution`, `cellToParent`, `isPentagon`. Same strings the overlay already puts on features. |
| TypeScript | `^5.9.2`, already in `apps/web`. `nostr-tools` wants TypeScript ≥ 5. | Shared major. |
| Node | 24.17.0 is on this machine. | `node:test` for `packages/net`. No Vitest (the parent repo’s Vitest is not this workspace). |
| NIP-01 | master, December 2026 | Event shape, filters, `OK` / `EOSE` / `CLOSED`, kind ranges. |
| NIP-19 | via `nostr-tools/nip19` | `nsec` / `npub` display and backup. |
| NIP-49 | via `nostr-tools/nip49` (`encrypt` / `decrypt`) | Passphrase-wrapped secret at rest (`ncryptsec`). |
| NIP-65 kind 10002 | Optional, not required to read the map. | We may publish a relay list later so other Nostr apps can find our write relays. v1 reads a compiled-in list, not the user’s kind 10002. |
| Public relays | v1 tries the three URLs below. If one refuses the claim event, skip it and keep going. `VITE_SOIL_RELAYS` is a developer override, not a prompt. | Storage and fanout only. |

`nostr-tools` 2.26 is the maintained client library (releases through November 2026, browser + workers + Node, dependencies limited to noble/scure). Optional peer `nostr-wasm` stays **uninstalled**. The pure path is the one that matches this phone.

Browser calls use the global `WebSocket`. Do not call `useWebSocketImplementation`. That helper exists for Node’s lack of a global socket; Node 24 has one, and the app is the browser.

### Kind ranges (NIP-01), because the claim cannot be ephemeral

From NIP-01 as fetched from `nostr-protocol/nips` master:

| Range | Class | What relays do |
| --- | --- | --- |
| Regular: kind 1, 2, 4–44, and `1000 <= n < 10000` | Regular | Store every event. |
| `10000 <= n < 20000`, plus kinds 0 and 3 | Replaceable | One latest event per pubkey + kind. |
| `20000 <= n < 30000` | Ephemeral | Not stored. |
| `30000 <= n < 40000` | Addressable (parameterized replaceable) | One latest event per pubkey + kind + `d` tag. Same-timestamp tie: lowest event id wins. |

Ephemeral kinds are the wrong place for a claim. A relay that follows NIP-01 will not remember them, so “is this cell free?” would always come back empty. Addressable kinds are the right place for the **current statement** of one pubkey about one cell. They are the wrong place to remember **who was first**, because a progress update replaces the original event and throws away its `created_at`. A release stored as a newer addressable event also throws away the previous state, so a later reclaim cannot be distinguished from “never released” unless the release is a regular event that stays stored.

Checked against the NIP README event-kinds table (not exhaustive; the upstream pointer is `nostr-protocol/registry-of-kinds`). These numbers are **absent** from that table, which does list the neighbors 1311, 1337, 30402, 30403, and 30617:

| Kind | Class | v1 use |
| --- | --- | --- |
| **1410** | Regular | Immutable claim anchor. Occupancy clock. |
| **1411** | Regular | Immutable release of one anchor (`e` tag = anchor id). |
| **30410** | Addressable | Current statement for `(pubkey, cell)`: claim, progress, or release mirror, plus quest stamp. |

Re-check `registry-of-kinds/schema.yaml` in the PR that adds the constants. If a number is taken, change the constant in one module and the docs together. Do not “just pick another” inside the web app.

Kind 30078 (NIP-78 application data) is rejected for claims. NIP-78 says relays should AUTH and serve those events only to the author, and the `d` namespace is shared by every app. A map claim must be readable by strangers with no AUTH.

### Relays

v1 does not run a relay. The phone is the wrong host (PRoot, no need, and a relay is not an application server we can hide game rules inside).

v1 tries these three public relays, write and read, in this order. If one refuses the claim event, skip that relay and keep going with the others. The page does not ask the user to approve a relay list, and there is no relay picker.

PR 3’s throwaway publish is an engineering check, not a product question: publish a throwaway kind 1410 from a test key and `REQ` it back by `#d` on each host. A host that refuses the event is skipped. A NIP-11 document fetch is not that check.

1. `wss://nos.lol`
2. `wss://relay.primal.net`
3. `wss://nostr.mom`

December 2026 public rankings showed these three online and running **strfry**. `wss://relay.damus.io` was offline in that same snapshot; it is not a candidate. Paid relays (`nostr.wine` and anything that returns `auth-required` or `restricted`) are not candidates.

A NIP-11 fetch on 2026-12-11 (still not a publish) showed all three as strfry, not payment-walled, with `limitation.max_limit` **500** and `supported_nips` `[1, 2, 4, 9, 11, 28, 40, 45, 70]`. **NIP-67 is not in that list**, so these hosts will not send an `EOSE` `"finish"` hint in v1. Pagination is the completeness test. `relay.primal.net` advertises `max_subscriptions` **20**. The other two were not checked for a higher cap, so v1 treats 20 as the ceiling (`MAX_CONCURRENT_REQS` is 8, on purpose).

`nostr.mom`'s NIP-11 description, quoted in `docs/relays.md` when that file is added: "Spam and nudity filtering. Stricter and more experimental than nos.lol." "strfry and free" does not mean "accepts kind 1410." A write policy can take the socket and still refuse the kind.

strfry indexes single-letter tags, which is the NIP-01 contract this query uses. That is a reason to prefer these over an unknown implementation, not a claim that every strfry policy accepts our kinds.

Checklist the pool PR records in its description and in `docs/relays.md`:

1. `GET` each NIP-11 document. Record `max_limit`, whether 67 is in `supported_nips`, `max_subscriptions` if advertised, and the description string.
2. Publish a throwaway kind 1410 from a test key and `REQ` it back by `#d`.
3. If a relay demands payment, AUTH, or refuses the kind, skip it and keep the others. Do not stop to ask anyone to approve a replacement.

`VITE_SOIL_RELAYS` is a developer override: comma-separated `wss://` URLs, read by the web app and passed into `packages/net`. Empty or unset means the three above. It is not a prompt. A longer list raises the anchor quorum below. It is not a drop-in for "any two accepts."

### Self-host, later, not on the phone

If public relays start dropping kind 1410/1411/30410, the replacement is a small VPS relay, still dumb:

| Software | When |
| --- | --- |
| **strfry** (C++20, LMDB, GPL-3.0) | Default if we operate one. Same family as the public candidates. Negentropy (NIP-77) matters only after we have a second replica. Write-policy plugins can reject malformed kinds without becoming a game server. A plugin that treats `h` as a NIP-29 group id will not see the bucket tag `j`. |
| **nostr-rs-relay** | Smaller single binary and SQLite, if a VPS is tiny and strfry is annoying to build. |
| **khatru** (Go) | Only if we need custom reject hooks (for example refuse `created_at` before the epoch at ingest). Still not the occupancy oracle. Clients keep the conflict rule. |
| **nostream** | Reject. Postgres + Redis + payments is a second product. |
| **nak serve**, **Citrine** | `nak` is fine as a laptop test relay. Citrine (relay on an Android phone) is not the v1 host. |

### Explicitly not used in v1

- `@nostr-dev-kit/ndk` (3.0.3 as of February 2026). Outbox model, web-of-trust, and framework bindings we do not need. Fixed relay list, small surface.
- `@nostr/gadgets` (JSR only). This repo is an npm workspace.
- NIP-04 DMs, NIP-06 mnemonics (upstream now says prefer a single nsec), NIP-17 gift-wrap, NIP-26 delegation, NIP-46 bunkers (interface reserved, not implemented), NIP-47 wallet connect, NIP-57 zaps, NIP-59 gift wrap.
- NIP-13 proof of work. A phone should not grind, and PoW does not stop a backdated `created_at` chosen before the grind.
- NIP-40 expiration tags. The lease is a client rule so we do not depend on relays deleting anything.
- NIP-42 AUTH flow, beyond recognizing `auth-required` and marking that relay failed.
- NIP-50 search. It is not a geo index.
- NIP-CC geocache kinds 37516 / 7516 / 7517. Different object, no H3 occupancy rule.
- Blossom BUD clients, even though `nostr-tools` exports `nipb7`.
- Mapbox, and any new tile stack. The map already uses OpenFreeMap via MapLibre.

## Proposed design

### Where the code lives

All v1 protocol code lives in `nostr/packages/net` (`@soil/net`), imported by `apps/web`. No new process, no Worker, no port besides Vite’s 5173.

```
nostr/
  packages/net/           # this design
    src/kinds.ts          # kind numbers, epoch, lease, limits
    src/claim.ts          # build + parse + validate
    src/occupy.ts         # free / taken / mine / unknown
    src/relays.ts         # default URL list
    src/pool.ts           # one websocket per relay, quorum publish, EOSE count
    src/signer.ts         # Signer, LocalSigner, Nip07Signer
    src/keys.ts           # memory, ncryptsec, nsec backup
    src/index.ts
  apps/web/               # calls net; overlay learns a "claimed" role
  packages/sim/           # does not exist; not a v1 dependency
  docs/                   # does not exist; PR plan adds short kind notes
```

`packages/net` must not import `maplibre-gl`, `@babylonjs/core`, or `apps/web`. It may import `h3-js` and `nostr-tools`. The web app already depends on `h3-js`; the workspace hoists one copy.

Quest progress until `packages/sim` exists: the web app keeps a `QuestStamp` in memory and, if it must survive reload, in `localStorage` under `soil:quest:<cell>`. That key is not a secret. `packages/net` only sees the stamp when asked to publish.

### Trust boundaries

```mermaid
flowchart LR
  subgraph phone ["Phone browser, http://127.0.0.1:5173"]
    overlay["h3-overlay.ts"]
    ui["claim UI in apps/web"]
    keys["keys.ts memory or ncryptsec"]
    net["packages/net"]
    overlay --> ui
    ui --> net
    keys --> net
  end
  subgraph relays ["Public relays, not ours"]
    a["wss://nos.lol"]
    b["wss://relay.primal.net"]
    c["wss://nostr.mom"]
  end
  net -->|"EVENT signed claim"| a
  net -->|"EVENT signed claim"| b
  net -->|"EVENT signed claim"| c
  a -->|"EVENT EOSE OK"| net
  b -->|"EVENT EOSE OK"| net
  c -->|"EVENT EOSE OK"| net
```

| Boundary | Holds | Must not hold |
| --- | --- | --- |
| Page memory | Secret key after unlock, unsigned templates | — |
| `localStorage` | `ncryptsec`, last GPS, local quest stamp, last relay status | Raw `nsec`, raw secret bytes |
| Vite `/api/location` | Termux GPS for the map | Nostr events, keys |
| Relay | Public events, signatures, H3 indexes | Secrets, occupancy verdict, quest authority |
| Other clients | Their own keys and their own copy of `occupy()` | A privilege to overwrite our anchor |

Anything in a claim event is public. The H3 index reveals a ~1.5 ha patch. That is the feature. Do not also put raw GPS, the Termux payload, or a street address in the event.

### Processes

v1 has one process: the Vite page.

| Piece | Process? | Job |
| --- | --- | --- |
| `apps/web` | The page | Map, Look, Walk, buttons, feature flag. |
| `packages/net` | Library in that page | Keys, signatures, sockets, validation, `occupy()`. |
| Public relay | Someone else’s process | Store events that pass its policy. Index single-letter tags. Fan out `REQ`. Return `OK` and `EOSE`. |
| Indexer | Not in v1 | Would subscribe to the same kinds and serve a denser geo query. Justified only when kind-1410 pagination of a parent stops finishing. It would not be a relay and would not run on the phone. |
| `worker.js` | Unrelated | Cardano era. Do not call it. |

A pure client and three public relays are enough for v1 **because the query is an equality filter on an indexed tag**, not a bounding box. NIP-01 filters have no “cells within this polygon” operator. They do have `#<letter>: [values]`, OR inside the list, AND across fields. We put one coarse H3 parent in one single-letter tag and let the client throw away children that are off screen. Each parent is its own filter. One shared `limit` cannot say which parent filled the page.

That stops being enough when a parent’s kind-1410 history does not paginate to completion. Every cell in that parent is `unknown`. That is not a silent indexer dependency. Build an indexer only after pagination fails on real viewports.

### Event model

#### Kind 1410 — anchor (regular)

Published once per claim attempt. Never replaced. This is the occupancy clock.

Tags:

| Tag | Indexed? | Value |
| --- | --- | --- |
| `d` | yes | Canonical res-10 cell. Same string `latLngToCell` produced. Exactly one. |
| `j` | yes | `BUCKET_TAG`. `cellToParent(cell, 7)`. Query bucket. Exactly one. Not `h` (NIP-29 group id) and not `g` (NIP-52 geohash). |
| `alt` | no | `SOIL cell claim anchor` |

No `e` tag. An anchor does not point at another anchor. No `p` tag. A `p` tag means “this pubkey is mentioned” and wakes their clients. The author is `event.pubkey`.

Content, UTF-8 JSON. At `v === 1` the keys are exactly `v`, `cell`, `res`, `parent`, `claimed_at`. Any other key, including a price, is invalid. Adding a field later means bumping `v`, not sneaking it into v1:

```json
{
  "v": 1,
  "cell": "8a2a1072b59ffff",
  "res": 10,
  "parent": "872a1072bffffff",
  "claimed_at": 1796515200
}
```

`claimed_at` MUST equal `created_at`. The cell in `d`, `j`, and content MUST match. `v` other than 1 is invalid. Unknown content keys at `v === 1` are invalid.

#### Kind 1411 — release (regular)

Published to drop a specific anchor. Stays stored after a later new claim, which is the point.

Tags:

| Tag | Value |
| --- | --- |
| `d` | Same res-10 cell as the anchor. Exactly one. |
| `j` | Same res-7 parent (`BUCKET_TAG`). Exactly one. |
| `e` | Exactly one. 64-hex id of the kind 1410 being released. No relay hint required. NIP-01 indexes only the first value, so a second `e` is rejected rather than ignored. |
| `alt` | `SOIL cell claim release` |

Content:

```json
{
  "v": 1,
  "cell": "8a2a1072b59ffff",
  "anchor": "<64-hex event id>",
  "claimed_at": 1796515200
}
```

At `v === 1` those four keys are the whole object. `content.anchor` MUST equal the single `e` tag. `claimed_at` MUST equal the anchor’s `created_at`. `pubkey` MUST equal the anchor’s pubkey. `created_at` MUST be greater than or equal to the anchor’s `created_at`.

#### Kind 30410 — state (addressable)

One current face per pubkey per cell. Quest progress replaces this event and must not publish a new anchor.

`d` tag is the res-10 cell, so the address is `30410:<pubkey>:<cell>`.

Tags: exactly one `d`, exactly one `j` (`BUCKET_TAG`), `action` (`claim`, `progress`, or `release`; multi-letter, not indexed), exactly one `e` (the anchor id, equal to `content.anchor`), `alt` = `SOIL cell claim`. A second `e` is invalid.

`action` is multi-letter, so relays do not index it. That is fine; we do not filter on it. Content repeats it so a client can validate without guessing which tag is authoritative. **Content and tags must agree.** On mismatch, drop the event.

```json
{
  "v": 1,
  "action": "progress",
  "cell": "8a2a1072b59ffff",
  "res": 10,
  "parent": "872a1072bffffff",
  "claimed_at": 1796515200,
  "anchor": "<64-hex anchor id>",
  "quest": { "roof": true, "dig": false, "floors": 0 },
  "note": "optional, plain text"
}
```

Rules:

- At `v === 1` the required keys are `v`, `action`, `cell`, `res`, `parent`, `claimed_at`, `anchor`, `quest`. `note` is the only optional key. Any other key is invalid. A price field does not ride inside v1; bump `v` in a later design. That check is the control. The FRAND stub is not.
- `quest` is `null` when `action` is `release`. Otherwise it is `{ roof: boolean, dig: boolean, floors: integer }` with no extra keys.
- `floors` is an integer in `0..64`. A non-integer fails validation. The sim may later use a tighter cap; the event cap is 64 so a bug cannot publish a megabyte number.
- `note`, if present, is a string of at most 280 Unicode code points, stored and shown as text. No HTML.
- `claimed_at` is copied forward from the anchor. It is a check value, not the occupancy clock. The clock is the anchor’s `created_at`, which this field must equal.
- A 30410 whose single `e` tag does not point at a valid live anchor from the same pubkey does not occupy the cell. It may be shown as a broken notice.
- Replacing a 30410 does not delete the anchor or the release.

#### Bucket tag `j`

`BUCKET_TAG` is `"j"`. Kind pages and `kinds.ts` name that letter together. Do not pick a different letter inside `apps/web`.

Checked 2026-12-11:

- Master `nips/README.md` no longer has a tag table. Commit `5d81c91` renamed “Standardized Tags” to “Common Tags”; that section is absent from master now. The table in that commit is the list that was checked. Its single-letter rows are `a`, `A`, `d`, `e`, `E`, `f`, `g`, `h`, `i`, `I`, `k`, `K`, `l`, `L`, `m`, `p`, `P`, `q`, `r`, `s`, `t`, `u`, `x`, `y`, `z`, and `-` (NIP-70, not a letter).
- Those rows already cover NIP-01 `e` / `p` / `a` / `d`, NIP-52 `g` (geohash), NIP-29 `h` (group id), NIP-32 `l` / `L`, NIP-22 `E` / `A` / `I` / `K` / `P`, and NIP-69 `f` / `s` / `y` / `z`.
- Also checked in the NIP files, because they assign letters the frozen table missed or shares: NIP-66 uses `n`, `N`, and `R`; NIP-CC uses `D`, `T`, `S`, `n`, and `F` (plus `g`); NIP-94 uses `x` for sha256 (the table already lists `x` for NIP-35 and NIP-56). An open NIP-66 pull request proposes `W`. None of those is `j`.
- `j` is not in that table and is not the query tag in those NIPs.

Multi-letter tags are not a substitute. NIP-01 expects relays to index single-letter tags so `#j` is a filter. They do not index `parent` or `h3`. The JSON field stays `parent` (the res-7 id). Only the tag letter is `j`.

#### What is not a tag

`pubkey` and `created_at` are event fields. Do not duplicate the author into a `p` tag.

#### Validation, applied before `occupy()`

An event that fails any check is dropped. It does not occupy and it does not release.

1. `verifyEvent` from `nostr-tools/pure` (id and schnorr sig).
2. Kind is 1410, 1411, or 30410.
3. `created_at` is an integer, `>= PROTOCOL_EPOCH`, and `<= now + FUTURE_SKEW_S`.
4. Exactly one `d` tag and exactly one `j` tag (`BUCKET_TAG`). Values are lowercase H3 cells. `getResolution(d) === 10`, `getResolution(j) === 7`, `isValidCell` on both, `cellToParent(d, 7) === j`.
5. Content parses as a JSON object, `v === 1`, and the key set is exactly the kind’s allowed set (unknown keys fail; missing required keys fail; `note` may be absent on 30410 only). `cell === d`, `parent === j`, and `res === 10` wherever those keys exist.
6. Kind 1410 has exactly zero `e` tags. Kind 1411 and kind 30410 have exactly one `e` tag, 64 hex characters, equal to `content.anchor`.
7. Kind-specific rules above, including integer `floors` (a non-integer fails) and tag/content `action` agreement.
8. Serialized `content` byte length `<= 4096`.

Constants (`packages/net/src/kinds.ts`):

```ts
export const ANCHOR_KIND = 1410 as const;
export const RELEASE_KIND = 1411 as const;
export const STATE_KIND = 30410 as const;

export const CELL_RES = 10 as const;
export const PARENT_RES = 7 as const;

/** 2026-12-06T00:00:00Z. Anchors cannot predate the protocol. */
export const PROTOCOL_EPOCH = 1_796_515_200 as const;

export const FUTURE_SKEW_S = 600;
/** 30 days. Chosen so the map turns over faster while this is still a demo. Only clients that implement this free a cell. Relays do not expire events. Clients that skip it will not free the cell. */
export const LEASE_S = 30 * 24 * 60 * 60; // 2_592_000
export const MIN_ANSWERS = 2;
export const PUBLISH_TIMEOUT_MS = 8_000;
/** Matches the three candidates' NIP-11 max_limit on 2026-12-11. Asking for more does not raise their cap. */
export const REQ_LIMIT = 500;
export const MAX_PARENTS = 16;
/** Live parent REQs. The current MAX_RING 14 disk stays at or below 7 res-7 parents. */
export const MAX_OPEN_PARENT_REQS = 7;
/** 7 parent watchers + 1 cellStatus. Under relay.primal.net max_subscriptions 20. Do not raise this without revisiting that cap. */
export const MAX_CONCURRENT_REQS = 8;
export const VIEWPORT_DEBOUNCE_MS = 400;
export const PROGRESS_MIN_INTERVAL_S = 15;
export const FLOORS_MAX = 64;
export const NOTE_MAX = 280;
export const CONTENT_MAX_BYTES = 4096;

/** Res-7 bucket. Locked. Kind pages use this constant's letter. See the bucket-tag section. */
export const BUCKET_TAG = "j" as const;

/**
 * Accepts required on an occupancy-changing event (kind 1410 or 1411)
 * so every read set of size MIN_ANSWERS intersects the relays that stored it.
 * 3 relays → 2, 4 relays → 3, 2 relays → 1. Fewer than MIN_ANSWERS throws;
 * the pool does not start.
 */
export function anchorQuorum(relayCount: number): number {
  if (!Number.isInteger(relayCount) || relayCount < MIN_ANSWERS) {
    throw new Error("need at least MIN_ANSWERS relays");
  }
  return relayCount - MIN_ANSWERS + 1;
}
```

`PROTOCOL_EPOCH` is 2026-12-06T00:00:00Z. It limits the backdating window to “since this spec,” not “since 1970.” It does not stop someone from publishing `created_at = PROTOCOL_EPOCH` tomorrow. See risks. There is no `CONFIRM_OK`. The anchor bar is `anchorQuorum`.

### How a claim is published

```mermaid
sequenceDiagram
  participant UI as apps/web
  participant Net as packages/net
  participant R1 as relay A
  participant R2 as relay B
  participant R3 as relay C

  UI->>Net: status(cell) via #d query
  Net->>R1: REQ kinds 1410,1411,30410 #d cell
  Net->>R2: REQ same
  Net->>R3: REQ same
  R1-->>Net: events then EOSE
  R2-->>Net: events then EOSE
  R3-->>Net: CLOSED or timeout
  Net-->>UI: free, because 2 relays finished a complete kind-1410 page and no live anchor
  UI->>Net: claim(cell, quest)
  Net->>Net: sign kind 1410, then kind 30410 with e = anchor id
  par publish both events to all three
    Net->>R1: EVENT anchor
    Net->>R2: EVENT anchor
    Net->>R3: EVENT anchor
  end
  R1-->>Net: OK true
  R2-->>Net: OK true
  R3-->>Net: OK false rate-limited
  Net-->>UI: confirmed (2 of 3)
```

Steps the code actually takes:

1. UI calls `cellStatus(cell)` on its own `#d` subscription (Look has already closed the viewport socket). Proceed only when `status` is `free` (first claim) or `mine` (progress or release). `unknown` blocks the button with “relays did not answer,” not with a claim. `occupant` is absent on `free` and on `unknown`.
2. Build the anchor with `created_at = floor(Date.now()/1000)` and `claimed_at` set to that same integer. `finalizeEvent` from `nostr-tools/pure`.
3. Build the kind 30410 with `action: "claim"`, exactly one `e` = anchor id, `claimed_at` copied, `created_at` equal to the anchor or one second later.
4. Publish **each** event to **all** configured relays. Use per-relay results (`Promise.allSettled` plus an 8 s deadline). Do not use `Promise.any`. `nostr-tools` documents `Promise.any` in its README; that API is the wrong one for a quorum. A relay that refuses the event is skipped. The others still count.
5. `OK` whose 4th element starts with `duplicate:` counts as success (the event is there). `rate-limited:` retries that one relay **once**, and only when the optional **5th** element is present: a zero-free decimal string of milliseconds, as in `["OK", "<id>", false, "rate-limited: slow down there chief", "1000"]`. Wait that many milliseconds, still inside `PUBLISH_TIMEOUT_MS`. Do not parse a number out of the 4th-element human text. If the 5th element is absent, fail that relay for this attempt. Absence is not “retry immediately.” The same params slot on `CLOSED` is the 4th element; publish retry reads the `OK` 5th element only. Fail closed, no retry, when the 4th element starts with `pow:`, `mute:`, `auth-required:`, `restricted:`, `blocked:`, `invalid:`, or `error:`.
6. Occupancy-changing events are kind 1410 and kind 1411. Each is confirmed only when its accept count is at least `anchorQuorum(relays.length)`. That is the invariant: every read set of size `MIN_ANSWERS` intersects the relays that stored the event. On the candidate list of 3 that number is 2. On a 4-relay override it is 3. Two accepts out of four are posted, not confirmed. Kind 30410 does not occupy. One `OK` is enough to call the quest stamp posted, and a failed stamp does not downgrade a confirmed anchor. Both events are still published to every relay. Posted means the anchor (or, on release, the 1411) landed on at least one relay and missed quorum. Failed means it landed on none. The UI says which, including when the anchor is confirmed and the stamp is missing.
7. Progress: do not sign a new anchor. Sign a new 30410 with `action: "progress"`, same `d`, same `j`, same single `e`, same `claimed_at`, new `created_at`. Refuse if the last progress from this page was under `PROGRESS_MIN_INTERVAL_S` ago; the UI coalesces clicks.
8. Release: sign kind 1411 **and** a 30410 with `action: "release"` and `quest: null`. The regular 1411 is what later readers trust, and it uses `anchorQuorum`. The 30410 is so a client that only looks at the addressable event still hides the quest stamp. If 1411 meets quorum and 30410 does not, occupancy is still released.
9. After publish, run `cellStatus` again. If this pubkey’s anchor is not the earliest valid complete anchor, the cell is taken. A later anchor stays stored and does not occupy the cell while an earlier one is live. If that earlier anchor is later released, this one is then the earliest live anchor and occupies. Do not auto-release. Do not prompt the player to release. There is no contest and no combat. The UI says the cell is taken: noticeboard, not property, not a battle. Local quest state stays.

Local quest state is not rolled back if publish fails. The noticeboard and the settlement are different stores. Copy in the UI should say that.

### How “is this cell free?” is answered

Readers union events by id across relays that sent `EOSE`. A relay that said nothing is a hole. Silence is not a deletion, and it is not evidence the cell is empty.

`SoilPool` uses `Relay` from `nostr-tools/relay`, one websocket per URL, and counts `EOSE` per relay. `SimplePool`’s `onevent` callback does not tell you which relay finished. The free/taken decision needs that count, so the read path does not go through `SimplePool`.

Completeness is **per parent**, not per viewport. NIP-01 `limit` returns the newest n events (`created_at`, then lowest id) and allows a relay to return fewer than `limit`. A page of size 500 can be the cap or the whole set. A page of 12 can be the whole set or an internal cap. Neither count is completeness. NIP-67 exists because of those two mistakes. These three relays do not advertise 67, so the hint will usually be absent, and absence is not `"finish"`.

One filter, one parent, kind 1410 only (the clock). Debounced `VIEWPORT_DEBOUNCE_MS` after `moveend`, when the overlay recomputes its disk:

```json
["REQ", "<sub id, one per parent>", {
  "kinds": [1410],
  "#j": ["<one res-7 parent>"],
  "limit": 500
}]
```

Do not put 1411 or 30410 in that filter. Do not put two parents in one `#j` list. A shared `limit` cannot say which parent filled the page.

Paginate that subscription by replacing the same id (NIP-01: a new `REQ` with the same id replaces the old one). `until` is the oldest `created_at` on the page just received, and it is inclusive (`created_at <= until`). Dedupe by event id. Do not subtract one second from `until`. An empty page has no oldest timestamp: repeat the same filter once with no `until`.

A relay’s kind-1410 result for that parent is **complete** when either of these is true:

- The `EOSE` carries NIP-67 `"finish"`. Do not paginate that subscription further.
- A **follow-up** page is shorter than `REQ_LIMIT` and every id on it is already in hand. Inclusive `until` repeats the boundary event, so this page is often that one event again. Its oldest `created_at` matching the previous page’s oldest is expected. It is not a failure.

A first page is not that follow-up. A first page shorter than `REQ_LIMIT` stays incomplete until the follow-up, or until `"finish"`. That includes a page of 12 and a page of three. An empty first page stays incomplete until the one repeat with no `until`; a second empty page is shorter than `REQ_LIMIT` and adds no id, so the parent is complete.

If the follow-up is shorter than `REQ_LIMIT` and contains a new id, add those ids and page again with `until` set to that page’s oldest. Oldest not moving is still fine while the page is not full. The next short page of only known ids completes the parent.

If the page has `REQ_LIMIT` events and its oldest `created_at` is strictly older than the previous page’s, page again.

If the page has `REQ_LIMIT` events and its oldest `created_at` equals the previous page’s oldest, stop and mark that relay’s parent **incomplete**. That is a timestamp cluster that will not fit in one page. Do not loop. Do not subtract a second and call it complete. NIP-67’s warning about `until = oldest created_at` skipping siblings is this full-page case, not the short page that only repeats the boundary.

`"more"` means keep paging. `"auth"` means incomplete in v1 (we do not AUTH). No third element is not `"finish"`. Apply the page rules. Absence of the hint does not by itself leave a parent incomplete forever.

Parents are `cellToParent` of the ids the overlay drew, deduped. The overlay’s disk at `MAX_RING` 14 is `3*k*(k+1)+1 = 631` cells for a hexagon origin, about **1.8 km from the center cell to the outer ring** (center spacing `getHexagonEdgeLengthAvg(10) * sqrt(3)` ≈ 131 m, so 14 rings; about 3.7 km across). A res-7 cell is about 1.4 km on an edge. Sampling `gridDisk(..., 14)`, including pentagon centers, stayed at or below 7 distinct res-7 parents, so `MAX_PARENTS` 16 is slack for this overlay and `MAX_OPEN_PARENT_REQS` 7 covers the disk it draws today.

Cells whose parent is past `MAX_PARENTS` are `unknown`. They are not dropped from the query and then painted free. Parents inside the cap that are not among the 7 live watchers are paginated on one reused subscription id, and that id is `CLOSE`d before the live set is opened, so steady state stays at 7 parent `REQ`s plus at most one `cellStatus`. A parent whose kind-1410 pages are not finished is `unknown` for every cell in it. Do not open an 8th live parent `REQ`. Raising the cap means revisiting primal’s `max_subscriptions` of 20 first.

After kind 1410 is complete, replace the same id with kinds 1411 and 30410 for that one parent and paginate with the same predicate, for the stamp and for releases. Do not start that second query while 1410 is still incomplete. A missing release does not free a cell. An incomplete 1411 page leaves the anchor occupied (stuck occupied, not silently free) and does not change who won.

Then leave one live `REQ` per open parent, kinds 1410, 1411, and 30410, same single `#j`, **no** `until`. Events on that subscription are unioned by id into the set the kind-1410 pagination already proved complete. Do not run the live `REQ` through the completeness predicate, and do not replace the paginated set with its stored page. That stored page is the newest `REQ_LIMIT` events of the mixed kinds. Treating it as a fresh completeness check flips a finished parent back to `unknown`. A new anchor on the live tail joins the union, and `occupy()` runs again with `read.complete` still true. Look and Walk `CLOSE` the live `REQ`. `cellStatus` does not read it.

`cellStatus` opens its own `#d` subscription for that one cell and uses the same kind-1410 predicate, including the short follow-up that only repeats the boundary. The same `MIN_ANSWERS` rule applies. Any live tail `cellStatus` keeps after that is union-only and is not fed back into the predicate. It does not depend on the viewport map. Look is where the claim button lives, and Look has closed that map.

#### `occupy(cell, events, me, now, read) -> { status, occupant? }`

One rule. The partial-page exception is gone.

```ts
type Status = "free" | "taken" | "mine" | "unknown";

type OccupyResult = {
  status: Status;
  /** Set only when status is "taken" or "mine". Never set for "unknown" or "free". */
  occupant?: Occupant;
};

// read.answered = relays whose kind-1410 pagination for this parent finished:
//   NIP-67 "finish", or a follow-up page shorter than REQ_LIMIT whose ids
//   are all already in hand. Inclusive until repeating the boundary event
//   is that second case. Oldest created_at not moving is expected there.
//   A first page alone does not count, even when shorter than REQ_LIMIT.
//   A full page (REQ_LIMIT events) whose oldest created_at did not move
//   does not count: stop, do not loop, do not subtract a second.
//   The live REQ (kinds 1410, 1411, 30410, no until) is not this predicate.
//   Once a relay has finished, later live events do not clear it.
// read.complete = answered >= MIN_ANSWERS. A relay that never finished is a
//                 hole. It is not in the union, and it does not by itself
//                 blank the parent when two others finished.
// If !read.complete:
//   return { status: "unknown" } with no occupant.
//   Do not treat an anchor on the newest page as the one that occupies the cell.
//   A live anchor in that partial set does not make the cell taken or mine.

// events = union by id of what the finished relays returned, then validate()

// anchors = kind 1410 for this cell
// releases = kind 1411 for this cell whose single e tag and pubkey match an anchor
//            and whose created_at >= that anchor's created_at
// live = anchors with no such release
// per pubkey, keep the live anchor with the smallest (created_at, id)
// drop a live anchor if now - activity > LEASE_S
//   activity = max(anchor.created_at,
//                  latest kind 30410 from that pubkey whose e tag is this
//                  anchor and whose action is not "release")
//   LEASE_S applies only in clients that implement it. A client that skips
//   the lease will not free the cell. Relays are not asked to delete it.
// if no anchors for this cell: { status: "free" }  (no occupant)
// if anchors exist but every one is released or leased out: { status: "free" }
// fact = earliest remaining live anchor by (created_at, then id lexical)
// That anchor is the noticeboard fact. A later anchor does not occupy the cell.
// fact.pubkey === me ? "mine" : "taken", occupant set from that anchor
```

Worked cases the unit tests must keep:

- **Newest 500 of 686 hides the earlier anchor.** 343 kind-1410 anchors plus 343 kind-30410 faces. The newest 500 are the faces plus the newer anchors. Alice’s older anchor is not in the page; Bob’s is. `complete: false`. Result is `{ status: "unknown" }` with no occupant. Bob’s anchor is not the one that occupies the cell.
- **Fewer than `limit` is still incomplete.** A page of 12 events and `complete: false` (the follow-up page has not been seen, and there was no `"finish"`) is `{ status: "unknown" }`, not `free`, even though 12 < 500.
- **Three anchors, boundary repeat.** Anchors at `created_at` 100, 200, and 300. The first page is those three and is not complete. The follow-up is `until: 100` and the relay returns the anchor at 100 again. That page is shorter than `REQ_LIMIT` and the id is already in hand, so `read.complete === true`. The occupying anchor is the one at 100, not the one at 300. Oldest `created_at` not moving is this success, not a stuck cluster.

State events do not vote. They decorate the occupying anchor (quest stamp, note) when their `e` tag matches that anchor and their `action` is not `release`. If the latest 30410 for that pubkey is a release but no kind 1411 exists, show the quest as cleared and **still take the cell**. The anchor is the lock. This favors “stuck occupied” over “silently free” when a relay kept the anchor and dropped the release. The publisher’s quorum-confirmed 1411 is what makes it free for everyone who can see that 1411.

Activity seen on an incomplete parent may be painted as a hatch with no npub. That paint is not a status, not an `Occupant`, and it does not enable Claim. The map value for that cell stays `"unknown"`.

Lease: 30 days from last activity, **only in clients that implement `LEASE_S`**. The user chose 30 days so the map turns over faster while this is still a demo. A progress event renews it. A lost key therefore blocks a cell for at most 30 days on those clients. Relays do not expire the anchor. A client that skips the lease will not free the cell. Old events may sit on relays forever.

Tie-break matches NIP-01’s habit: equal `created_at`, the lower event id is the noticeboard fact. Honest clients will almost never tie if they use `Date.now()`.

#### Relay disagreement

| Observation | Client behavior |
| --- | --- |
| Relay A has the anchor, B does not, both finished a complete kind-1410 query | Union keeps the anchor. The cell is taken. B’s silence is a hole. |
| A has a newer 30410 than B for the same pubkey + `d` | Keep the higher `created_at`. If equal, keep the lower id. This is the addressable rule, applied by us because we do not trust either relay to have finished replacing. |
| A accepted the anchor, B returned `rate-limited` with no 5th element, C timed out | Posted, not confirmed (one accept, quorum is 2 of 3). UI says so. `cellStatus` stays `unknown` until `MIN_ANSWERS` relays finish a complete parent query. A single relay’s anchor may be hatched with no npub and must not enable Claim. Do not offer a second claim while status is `unknown`. |
| Four relays configured, anchor accepted on two | Posted, not confirmed. `anchorQuorum(4)` is 3. A reader whose two `EOSE`s are the other pair would otherwise see the cell as free. |
| All relays fail | Local quest remains. Map does not show a public claim. Button can retry the same signed events (same ids) rather than minting new anchors. |
| One relay returns `invalid:` because `created_at` is skewed | Fix the clock. Do not move `created_at` forward on an already-signed anchor; that is a different event. Sign a new pair only if none of the relays stored the first. |
| Relays disagree about which anchor occupies the cell | They don’t get a vote. `occupy()` on the union of complete relays does, and only when `read.complete` is true. The earliest valid complete anchor is the fact. There is no “majority owner.” |

### Client vs relay vs indexer

| Question | Who answers |
| --- | --- |
| Is this JSON a signed event? | Relay (it should) and client (it must, again). |
| Store this event under its id? | Relay. |
| Replace an older 30410 for this pubkey + `d`? | Relay, if it implements addressable kinds. Client also folds duplicates. |
| Is the H3 id real, res 10, parent consistent? | Client. Relays do not know H3. |
| Is the cell free? | Client, `occupy()`, only after `MIN_ANSWERS` relays finish a complete kind-1410 pagination for that parent. Not from the newest page. |
| Which anchor occupies the cell? | Client. The earliest valid complete anchor, and only when that parent is complete. A later anchor does not occupy it. |
| Where is the viewport? | Client. Each relay sees one res-7 id per `REQ`. |
| Should this person be allowed to play? | Nobody, in v1. |
| Dense geo index | Future indexer, out of process, out of v1. |

### Why not query every visible cell

A `#d` filter with 631 values is a single `REQ` many relays will `CLOSED` as too large, or answer partially with no error. One parent per filter keeps the tag list at one value. Cost is over-fetch: one res-7 parent covers 343 res-10 hexes (fewer under a pentagon). On a sparse map that is a few events, and the follow-up page is what proves it. On a full parent, kind 1410 alone is 343 events, which fits in one page of 500 and still is not complete until the follow-up is a short page of ids already in hand. Mixing in 343 kind-30410 faces makes 686 events; the newest 500 of that mix hides the earlier anchors, which is why the clock query is kind 1410 alone and why an incomplete parent stays `unknown`. Finishing that pagination, or failing to, is the trigger to revisit an indexer. A count of 500 is not.

### Identity on a phone with no extension

`Signer`:

```ts
export type Unsigned = {
  kind: number;
  created_at: number;
  tags: string[][];
  content: string;
};

export interface Signer {
  readonly pubkey: string; // hex
  sign(unsigned: Unsigned): Promise<SignedEvent>;
}
```

- `Nip07Signer` — used when `window.nostr.getPublicKey` and `signEvent` exist. Never asks for an nsec. Termux Chrome on this Galaxy is not expected to have an extension; the claim button must not depend on one.
- `LocalSigner` — `generateSecretKey()` / `getPublicKey()` from `nostr-tools/pure`. The `Uint8Array` lives in page memory.
- First claim, no signer yet: generate in memory, show the `npub`, offer **Copy nsec** (`nip19.nsecEncode`) and **Save with passphrase**.
- Save with passphrase calls `nip49.encrypt(secret, password)` and stores only the `ncryptsec` string at `localStorage["soil:ncryptsec"]`. Unlock calls `nip49.decrypt`. Wrong passphrase throws; leave the lock closed.
- If the user refuses a passphrase, the key dies with the tab. Do not write a bare hex secret or `nsec` to `localStorage` or `sessionStorage`.
- There is no recovery if both the passphrase and the nsec backup are lost. The anchor keeps the cell until the lease ends. The UI says that before the first publish.
- NIP-46 `BunkerSigner` is a later `Signer` implementation. It needs a second device or a bunker service this phone does not have. Do not block v1 on it. Do not generate a bunker client key “just in case.”

Kind 0 metadata is optional and not part of the claim flow. The map labels the occupying pubkey with a shortened `npub` until a profile exists. The line says the cell is taken. It does not say anyone lost.

### Map integration

Behind `VITE_SOIL_NOSTR=1` (unset or anything else means the current map, unchanged):

- `attachH3Overlay` exports the drawn res-10 ids (or a callback). `cellsToDraw()` is private today, so the subscription cannot see them until that export exists. Claimed and mine are a paint path of their own. Do not reuse `here` or `selected`. `Role` today is only `"here" | "selected" | "idle"`.
- Do not block Look/Walk on Nostr. Selecting a cell still opens Look, as `main.ts` does today (`onSelect` calls `goLook`). Look and Walk close the viewport subscription.
- The claim control is on Look, for the cell Look was opened with. `cellStatus` is the gate. There is no Map-mode publish path unless selection stops calling `goLook`.
- Status text goes through the existing `setStatus` in `main.ts`. “Claimed by npub…” only when `cellStatus` returned an `occupant`. `unknown` is “Could not check this cell,” with no npub. A hatch for a single-relay anchor is paint only.
- `H3_RES` should eventually be imported from `@soil/net` (`CELL_RES`) so the overlay and the protocol cannot drift. Until that import lands, `occupy()` rejects anything that is not res 10 even if the overlay is wrong.

### Feature flag and env

| Variable | Meaning |
| --- | --- |
| `VITE_SOIL_NOSTR` | `1` enables the pool and the claim UI. |
| `VITE_SOIL_RELAYS` | Optional comma-separated `wss://` list. |

Same pattern as the existing `VITE_GOOGLE_TILES_API_KEY`: Vite `import.meta.env`. `apps/web/package.json` builds with `tsc --noEmit && vite build`, and `apps/web/src/vite-env.d.ts` today declares only the Google tile keys, so both `VITE_SOIL_NOSTR` and `VITE_SOIL_RELAYS` go in that interface or the build fails. `apps/web/.env.example` exists and only documents the Google key; add the two `VITE_` names there too. Do not commit real keys. Relay URLs are not secrets.

### Latency and load, restated as a budget

- Parallel `REQ` to the configured relays, one filter per parent. Budget 4 s to the first useful complete pair, then paint what is complete. Incomplete parents stay `unknown`. Late events still apply. Parent subscriptions stay open in Map mode and close in Look/Walk to spare the phone radio. Re-open on return to Map. `cellStatus` is the read while Look is up.
- Publish budget 8 s, including one `rate-limited` wait taken from the `OK` 5th element.
- Steady state is at most `MAX_OPEN_PARENT_REQS` (7) parent `REQ`s plus one `cellStatus` `REQ` per relay (`MAX_CONCURRENT_REQS` 8). Pagination reuses the parent’s subscription id and is not an extra long-lived sub. `relay.primal.net` advertises `max_subscriptions` 20. Do not open more without revisiting that number.
- Debounce 400 ms so a fling across the map does not open a socket storm. The overlay already waits for `moveend`.

## API and interface changes

There is no HTTP API. The Vite location route stays as it is. New surface is the `@soil/net` module.

```ts
export type QuestStamp = {
  roof: boolean;
  dig: boolean;
  floors: number;
};

export type Status = "free" | "taken" | "mine" | "unknown";

export type Occupant = {
  pubkey: string;
  anchorId: string;
  claimedAt: number;
  confirmedOn: number; // answering relays that returned this anchor; at least MIN_ANSWERS
  quest: QuestStamp | null;
  note?: string;
};

/** occupant is present only for "taken" and "mine". */
export type CellStatus = {
  status: Status;
  occupant?: Occupant;
};

export type PublishResult = {
  level: "confirmed" | "posted" | "failed";
  oks: string[];       // relay URLs
  failures: { relay: string; reason: string }[];
  anchorId?: string;
};

export type Net = {
  signer: Signer | null;
  unlockPassphrase(password: string): Promise<void>;
  createLocalIdentity(): Signer;          // memory only
  saveLocalIdentity(password: string): Promise<void>;
  useExtension(): Promise<Signer>;        // throws if no window.nostr
  watchViewport(
    cells: readonly string[],
    onChange: (byCell: ReadonlyMap<string, Occupant | "free" | "unknown">) => void,
  ): () => void;
  cellStatus(cell: string): Promise<CellStatus>;
  claim(cell: string, quest: QuestStamp, note?: string): Promise<PublishResult>;
  progress(cell: string, quest: QuestStamp, note?: string): Promise<PublishResult>;
  release(cell: string): Promise<PublishResult>;
  close(): void;
};

export function createNet(opts: { relays?: readonly string[]; now?: () => number }): Net;
```

`watchViewport` takes res-10 ids (the overlay already has them) and computes parents internally, so the map does not need to know `PARENT_RES`. The map value is an `Occupant` only for a confirmed occupant (`taken` or `mine`). `"free"` and `"unknown"` are those strings, not a `CellStatus` object and not the words `"taken"` or `"mine"`. `cellStatus` is the call that carries `{ status, occupant? }` after Look has closed the viewport socket. A hatch for an unconfirmed anchor is not a map value.

`createNet({ now })` exists so tests can freeze time. Production passes nothing and uses `Date.now`.

Web app does not construct raw events. If a second client (a future sim test harness) needs events, it imports `buildAnchor` / `parseClaim` from `@soil/net`, which are pure and do not open sockets.

## Data model changes

No SQL, no R2, no migration. The schema is the three event kinds above.

### Local keys

| Key | Store | Value |
| --- | --- | --- |
| `soil:ncryptsec` | `localStorage` | NIP-49 string, or absent |
| `soil:last-loc` | `localStorage` | Already used by `main.ts`. Unchanged. |
| `soil:quest:<cell>` | `localStorage` | Optional `{ roof, dig, floors }` until sim exists. |
| `soil:nostr-debug` | memory only | Last publish result, for the status line. Not persisted. |

No migration from Cardano users, ideas, or products. Those JSON files, if present in R2, are a different app.

### Ordering and replacement

- Kind 1410 and 1411 accumulate. We do not send kind 5 (NIP-09) deletes. Relays may ignore deletes; a release that depends on deletion will look like a live claim to anyone whose relay ignored it.
- Kind 30410 is replaced by relays per pubkey + `d`. Publishers send a whole new event. They do not patch.
- A reclaim after release is a **new** anchor (new id, new `created_at`) and a new 30410 pointing at it. The old 1411 still names the old anchor, so the old clock stays dead.

### Backdating, stated plainly

`created_at` is chosen by the signer. A hostile client can set it to `PROTOCOL_EPOCH` and become the earliest anchor on every cell the relays store. One modified client can publish an anchor for every res-10 child of a res-7 parent (343 hexes), backdated to the epoch, and occupy those cells for 30 days on every client that implements `LEASE_S`, or push that parent’s kind-1410 pagination into `unknown`. v1 accepts that for a game noticeboard and rejects it as a land title. The one-claim button is a UI convenience, not a control. Mitigations that **are** in v1: epoch floor, 10 minute future skew, signature checks, incomplete parents stay `unknown`, UI copy says noticeboard. Mitigations that are **not** in v1: a receive-time witness (not reserved; a later design if anyone wants one), PoW, a Soil-operated relay that stamps receive time, block lists, NIP-56, an indexer. Do not describe the occupying pubkey as an owner, and do not describe the other anchor as a loss. “Claimed on the noticeboard” is the accurate phrase. Only clients that implement `LEASE_S` will free the cell. Relays do not expire events.

## Documentation the repo should gain

This file is the spec. The PR plan copies it into the repo; this task does not write those files.

| Path | What it is |
| --- | --- |
| `nostr/docs/nostr-backend.md` | This document, or a pointer plus the spec if the repo wants a shorter entry page. The spec stays normative. |
| `nostr/docs/events/1410.md` | One page: kind, class, tags, content, validation, example event. |
| `nostr/docs/events/1411.md` | Same for the release. |
| `nostr/docs/events/30410.md` | Same for the addressable state, including the quest stamp and the rule that it is not the occupancy clock. |
| `nostr/docs/relays.md` | v1 tries `wss://nos.lol`, `wss://relay.primal.net`, and `wss://nostr.mom`. If one refuses the claim event, skip it and keep going. The page does not ask the user to approve the list. `VITE_SOIL_RELAYS` is a developer override. The NIP-11 checklist: `max_limit` 500, NIP-67 absent from `supported_nips`, primal `max_subscriptions` 20. Quote nostr.mom: “Spam and nudity filtering. Stricter and more experimental than nos.lol.” “We do not run one in v1.” |
| `nostr/README.md` | Add a short “Nostr claims” paragraph that points at `docs/nostr-backend.md`. Do not move the map-slice instructions. |
| `nostr/PLAN.md` | Under the `docs/` line, point at those files. The first-playable bullet stays; it can link the spec. |
| `nostr/docs/ip-frand.md` | Stub only, in a later docs PR: “importance-weighted pool is unspecified; see non-goals.” Not part of the first PR. Do not invent the algorithm. |

`PLAN.md` already names `docs/` for “IP/FRAND notes, event kinds.” The kind notes above are that directory. The FRAND note is a stub so the directory matches the plan without pretending the pool is designed.

Out of repo: this draft lives at the path the task assigned. The in-repo copy is a PR, not a side edit during the design pass.

## Alternatives considered

### 1. One addressable kind only (30410), earliest `created_at` of the latest event

Rejected. Progress replaces the event. The new `created_at` is later, so a rival who claimed second becomes first the moment the leader publishes “roof done.” Putting `claimed_at` inside the replaced content does not fix it for a reader who never saw the original: the leader can also lie, and a release-then-reclaim erases the release. Addressable events are still used, but only as the current face.

### 2. Last writer wins, one global replaceable event per cell

Rejected. NIP-01 replaceable and addressable rules are per pubkey, not per cell. Two pubkeys can both hold kind 30410 with the same `d`. A single global slot would require every player to share a key, or a relay that deletes other people’s events. That relay would be an application server. We are not building one.

### 3. Regular events only, no addressable state

Workable, and worse. Every floor increment would be a new stored event. Relays and clients would download the whole history to show one stamp. The addressable 30410 keeps one row per pubkey per cell for display. Anchors stay rare: one per attempt, plus one release.

### 4. Kind 30078 or a kind-1 note with the cell in the text

Rejected. 30078 is the wrong visibility model (see Tools). Kind 1 is not a queryable unique row; “latest note containing this hex string” is not a filter relays implement. `t` tags are for ideas later, not for occupancy.

### 5. Self-hosted strfry as the only write path, from day one

Rejected for v1. It is the right escape hatch when public relays refuse the kinds, and the wrong first PR. The phone cannot host it. A VPS becomes a thing to patch, back up, and explain, before we know the event shape survives contact with a real relay. Public strfry relays index `#d` and `#j` the same way they index any other single letter. They do not index a multi-letter bucket.

### 6. NDK, or a Worker that proxies relays

Rejected. NDK’s weight and outbox machinery do not help a three-URL list. A Cloudflare Worker in front of relays would be a new trust boundary, a new secret-handling problem, and a cousin of `worker.js` this era is not supposed to grow. The browser talks to relays directly. `wss://` from `http://127.0.0.1` is allowed by browsers (secure socket from an insecure page). Confirm that on the Galaxy Chrome in the web PR. Do not switch the map to plain `ws://`.

### 7. Indexer first, so the client can ask for a bounding box

Rejected for v1. One filter per res-7 parent answers the overlay’s actual query (a disk of res-10 cells at zoom ≥ 13) with a NIP-01 `REQ`, paginated until kind 1410 is complete. An indexer is a service to deploy, a schema to migrate, and a new “who is telling the truth” question. Build it when that pagination cannot finish on real viewports. A page whose size equals `REQ_LIMIT` is not that trigger by itself.

## Security and privacy

### Threat model

Assets: the secret key; the integrity of the occupancy rule; the user’s coarse location, which they are choosing to publish; the local quest state.

Attackers: another player with a modified client; a malicious relay on the list (or a typo in `VITE_SOIL_RELAYS`); XSS in the Vite page; someone with the unlocked phone; a public relay operator who logs IPs.

| Threat | Severity | Mitigation |
| --- | --- | --- |
| Backdated `created_at` becomes the earliest anchor on every cell the relays store | High if anyone treats this as title. Medium for a game noticeboard. | Epoch floor, future skew, UI wording. No witness kind is reserved. No v1 cryptographic fix. |
| Relay silence treated as “free,” double claim | High for the map’s honesty | `unknown` until `MIN_ANSWERS` relays finish kind-1410 pagination. A short first page is incomplete until its follow-up. A short follow-up that only repeats the boundary is complete. A full page whose oldest `created_at` does not move stays `unknown`. Do not take an occupant from the newest page. |
| Progress update resets the occupancy clock | High if we had shipped alternative 1 | Anchor is regular and is not republished on progress. |
| Release forgotten after a replace | High for “free” | Kind 1411 is regular and names the anchor id. |
| XSS reads the key | High | `index.html` has no third-party scripts; keep it that way. No plaintext secret in `localStorage`. Passphrase via NIP-49. Extension path never exposes the secret. Vite is localhost, which shrinks the audience and does not stop a bad dependency. |
| Malicious relay substitutes events | Medium | `verifyEvent` on every event. A relay cannot sign as someone else. It can omit events; quorum and `unknown` cover that. It can log the IP next to the pubkey. Accepted for public relays. |
| Lost key locks a cell | Medium | 30-day lease from last activity, and only in clients that implement `LEASE_S`. Relays do not expire the event. |
| Claim event used as a precise tracker | Low / accepted | Event carries the cell, not the GPS point. Do not add coordinates. |
| Quest stamp as an order to other clients’ sims | Medium if someone treats it as authoritative | Spec and code: stamp is display. Local sim does not ingest remote progress as actions. |
| `VITE_SOIL_RELAYS` pointed at an attacker | Medium | URLs are public config, not credentials. Attacker still cannot forge signatures. They can black-hole events. User who sets the variable is trusted. |
| Logging secrets in the Termux plugin | Low today | `vite.config.ts` does not log request bodies. Do not add Nostr routes to that dev server. |

### Auth

v1 does not authenticate to relays. If a default relay starts requiring NIP-42, it is removed from the defaults. We do not collect passwords for relays. The only password is the local NIP-49 passphrase, and it never leaves the page.

### Data handling

Claims are public by design. Do not put names, phone numbers, or photos in `note`. There is no account deletion that scrubs relays. Releasing stops occupancy; it does not make relays forget the anchor. Say that next to “Copy nsec.”

## Observability

No server, so no server metrics. The page keeps a ring buffer of the last 50 net records in memory:

| Field | Example |
| --- | --- |
| `t` | client ms |
| `op` | `req`, `eose`, `event`, `ok`, `closed`, `publish` |
| `relay` | URL |
| `sub` | subscription id |
| `id` | event id, when present |
| `ms` | time since `REQ` or `EVENT` |
| `detail` | `OK` 4th-element prefix, `rate-limited` 5th element if present, `incomplete-parent`, or `timeout` |

In dev (`import.meta.env.DEV`), mirror one-line summaries to `console.debug`. Do not log event `content` at info level (it can contain the optional note) and never log secrets or `nsec`.

The status line (`#status` in `main.ts`) is the only alert channel:

- “Asking relays…” while the parent is incomplete or fewer than `MIN_ANSWERS` relays have finished.
- “Claimed by npub1…” and “This cell is yours” only when `occupant` is set. `unknown` is “Could not check this cell,” with no npub.
- “Confirmed on 2/3” on the candidate list (`anchorQuorum(3) === 2`). A longer list prints `anchorQuorum(n)/n`. “Only nos.lol accepted — not confirmed.”

No uptime pager. A relay outage looks like `unknown` or a one-relay publish. That is the correct user-visible signal.

Later, if an indexer exists, it would count `publish_ok`, `eose_latency_ms`, and `incomplete_parents`. Not this design.

## Rollout

1. Land docs and pure functions with the flag defaulting off. The map slice does not import `@soil/net` until the web PR.
2. `VITE_SOIL_NOSTR=1` on this phone only. Read-only overlay first (watch, no sign). Then claim.
3. No percentage rollout and no remote config. The flag is an env var baked in by Vite at `npm run dev` / `npm run build`.
4. Rollback: unset the flag and restart Vite. The map returns to today’s behavior. Events already accepted by public relays stay there. We cannot promise deletion. A bad kind number is rolled back by shipping a new constant and ignoring the old one in `validate()`; do not reuse a burned number for a different schema. Bump `v` instead if the content schema changes.
5. No data migration.

Test plan, tied to PRs below:

- Unit: validate rejects bad sig, wrong resolution, `d`/`j` mismatch, future skew, pre-epoch, floors 65, non-integer floors, an unknown content key at `v === 1` (a price field), a second `e` tag, tag/content action mismatch, release whose `e` tag is someone else’s anchor, a kind-1410 that carries an `e` tag.
- Unit: `occupy()` — two anchors, progress does not change which anchor occupies the cell, release removes only the named anchor, reclaim is a new clock, lease expiry at 30 days only when the caller implements `LEASE_S`, one `EOSE` yields `unknown` with no occupant, union keeps an anchor the second relay never stored. **Newest 500 of 686 hides the earlier anchor:** `complete: false` yields `unknown` and does not treat Bob’s anchor as the occupant. **Fewer than `limit` is still incomplete:** 12 events and `complete: false` yields `unknown`, not `free`. **Three anchors, boundary repeat:** `created_at` 100, 200, 300; follow-up `until: 100` returns the anchor at 100; `read.complete === true` and the occupying anchor is the one at 100.
- Unit: publish result matrix with a fake `Relay` (no network): quorum on 3 relays, one ok, all fail, `duplicate:` counts as ok, four relays with only two accepts is posted not confirmed, `rate-limited` with a 5th element `"1000"` waits, `rate-limited` with no 5th element fails that relay and does not retry immediately, `pow:` and `mute:` fail closed.
- Manual on the phone: flag on, two browsers or two keys, claim the same cell, the earlier anchor shows as taken on the other, roof progress does not change which anchor occupies the cell. The UI does not call the later claim a loss and does not ask for a release.

## Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Kind number collision discovered late | Medium | One module, re-check registry in PR 2, docs updated in the same PR. The bucket letter moves with `BUCKET_TAG` and the kind pages, not inside `apps/web`. |
| Public relay rejects unknown kinds or rate-limits a phone | Medium | v1 tries the three public relays. If one refuses the claim event, skip it and keep going. PR 3’s throwaway kind-1410 publish and `#d` read is that check. The page does not ask the user to approve a list. nostr.mom advertises stricter filtering than nos.lol. |
| `wss://` from `http://127.0.0.1` blocked by the WebView | Medium | First web PR verifies on Galaxy Chrome. Fallback is not a proxy; fix the origin or the socket. |
| Players read “claim” as property | High socially, low technically | UI copy, this spec’s non-goals, no Cardano link that would launder a noticeboard row into a title. |
| Backdating | High if misrepresented | Documented limitation. No witness kind is reserved. The limitation is written down, not faked. |
| One client anchors every res-10 child of a res-7 parent (343), backdated to `PROTOCOL_EPOCH` | High for map honesty. Accepted for v1. | Incomplete parents stay `unknown`. UI copy stays “noticeboard,” not title. The one-claim button is not a control. Only clients that implement `LEASE_S` free the cell. No block list, no NIP-56, no indexer. |
| Kind-1410 pagination of a dense parent never finishes, so the disk stays `unknown` | Low at v1 scale, medium later | Explicit `unknown`. Not an occupant taken from the newest page. Indexer is the follow-on, not a silent short page. |
| `h3-js` wasm inside Vite regresses under PRoot | Low | The map already runs `h3-js` 4.5.0 in this app. `packages/net` uses the same package, not a second H3 build. |
| NIP-49 scrypt (`logn` default 16) stalls a cheap phone while saving a key | Medium | Save happens once, on a button, not on the map frame. If it janks, pass a lower `logn` in `keys.ts` and record it. Do not drop encryption to avoid the jank. |

## Open questions

None remain.

Lease length, what two anchors on one cell mean, kind 30411, which relays to try, and whether Look keeps the viewport subscription are decided above and in Key decisions. They are not open.

## References

- `/root/Soil/nostr/README.md`, `/root/Soil/nostr/PLAN.md`, `/root/Soil/nostr/package.json`
- `/root/Soil/nostr/apps/web/src/h3-overlay.ts`, `main.ts`, `vite.config.ts`, `index.html`, `package.json`
- `/root/Soil/README.md`, `/root/Soil/worker.js`, `/root/Soil/BACKEND_IMPLEMENTATION_PLAN.md` — previous era, not implemented against
- NIP-01: https://github.com/nostr-protocol/nips/blob/master/01.md (`OK` 5th element, `until` inclusive, `limit` is the newest n)
- NIP-29 (`h` is the group id), NIP-52 (`g` is geohash), NIP-67 (EOSE `"finish"` / `"more"` / `"auth"`): same repository
- NIP index and kind table: https://github.com/nostr-protocol/nips/blob/master/README.md (no tag table on master as of 2026-12-11). Common Tags table checked at commit `5d81c91`
- NIP-66 (`n`, `N`, `R`), NIP-CC (`D`, `T`, `S`, `n`, `F`), NIP-94 (`x`): same repository
- Kind registry: https://github.com/nostr-protocol/registry-of-kinds
- NIP-5A nsites, NIP-B7 Blossom, NIP-49, NIP-07, NIP-78, NIP-99 — same repository
- `nostr-tools` 2.26.1: https://www.npmjs.com/package/nostr-tools and https://github.com/nbd-wtf/nostr-tools (`package.json` name `nostr-tools`, exports `./pure`, `./relay`, `./nip49`)
- H3 resolution tables (4.x): https://h3geo.org/docs/core-library/restable/
- `h3-js` 4.5.0 already in `nostr/package-lock.json`

## Key decisions

1. **Code lives in `packages/net`, in the Vite page. No new service.** The noticeboard is a protocol, and the phone already runs the only process we have. A Worker or a private API would become a second source of truth next to the relays.

2. **Occupancy is a regular anchor (kind 1410), release is a regular event (kind 1411), and the live face is an addressable event (kind 30410).** Parameterized replaceable events give one current statement per pubkey per cell, which is what progress needs. They cannot preserve “earliest `created_at`” across replacement, and they cannot preserve a release across a later reclaim. Ephemeral kinds (20000–29999) are not used; relays are not supposed to store them. 30078 is not used; it is the wrong audience. Numbers were checked against the NIP kind table and are re-checked in the constants PR.

3. **The earliest valid complete anchor is the fact on the noticeboard. A later anchor does not occupy the cell. Progress does not move the clock.** Two anchors are not a contest, a loss, or a fight. Do not auto-release, and do not prompt the player to release. The UI says the cell is taken. A parent is complete when the follow-up page is shorter than `REQ_LIMIT` and every id is already in hand, or the relay sends NIP-67 `"finish"`. Inclusive `until` repeating the boundary event is that success; oldest `created_at` not moving is expected there. A short first page is still incomplete. The only incomplete stop is a full page (`REQ_LIMIT` events) whose oldest `created_at` does not move: do not loop and do not subtract a second. The live `REQ` after that unions new events and is not run through the predicate again. Fewer than `MIN_ANSWERS` finished relays leaves every cell in that parent `unknown`, with no occupant taken from the newest page. These three relays advertise `max_limit` 500 and do not advertise NIP-67. One filter per parent. Relays do not vote on which anchor occupies the cell.

4. **Identity is a local key, passphrase-wrapped with NIP-49 if it is saved, with NIP-07 used when it exists and not required.** This phone’s browser has no extension. NIP-46 is a later signer, not a v1 dependency. Plaintext secrets do not go into `localStorage`.

5. **v1 tries `wss://nos.lol`, `wss://relay.primal.net`, and `wss://nostr.mom`.** If one refuses the claim event, skip that relay and keep going with the others. The page does not ask the user to approve a relay list. PR 3’s throwaway kind-1410 publish and `#d` read is the engineering check that decides the skip; a NIP-11 fetch is not that check. nostr.mom’s own description is stricter filtering than nos.lol. `VITE_SOIL_RELAYS` is a developer override, not a prompt. Every read set of size `MIN_ANSWERS` must intersect the relays that stored an occupancy-changing event, so the anchor (and the release) need `anchorQuorum(relayCount) = relayCount - MIN_ANSWERS + 1` accepts. A longer override raises that bar. Kind 30410 is display and needs one accept. We do not run strfry, nostream, or khatru for v1. Which anchor occupies the cell is resolved on the client from the union of complete relays. Concurrent `REQ`s stay at 8 because primal advertises `max_subscriptions` 20.

6. **v1 does not build payments, FRAND math, a Cardano bridge, WebRTC, Blossom, nsite, an indexer, a moderation queue, idea feeds, or a witness kind.** Those stay later. The quest stamp is display data for the three mini-quest flags, not a sim protocol. Kind 30411 is not reserved. If a witness is wanted later, that is a new design.

7. **Parent resolution 7 is the geo index, on tag `j` (`BUCKET_TAG`).** Res 10 in `#d` is the cell. Res 7 in `#j` is what one parent subscription filters, so we do not send hundreds of cell ids and we do not need a geo database. `h` is not used: NIP-29 defines it as the group id. `g` is not used: NIP-52 defines it as geohash. The letter was checked against the Common Tags table at nips commit `5d81c91` and against NIP-66, NIP-CC, NIP-22, and NIP-94. Kind pages and `kinds.ts` change together. Cells past `MAX_PARENTS` are `unknown`, not painted free.

8. **The lease is 30 days, and only clients that implement `LEASE_S` free the cell.** The user chose 30 days so the map turns over faster while this is still a demo. Relays do not expire events. Clients that skip the lease will not free the cell. The one-claim button is not a protocol control.

9. **The web flag defaults off.** `VITE_SOIL_NOSTR` unset leaves today’s map slice alone, including its Rollup wasm override and Termux location fallback.

## PR plan

Each PR is mergeable on its own and reviewable without running a relay, except PR 4 and PR 5 which are manual on the phone. No PR deploys a relay. No PR edits `worker.js` or the Cardano contracts.

### PR 1 — Document the Nostr claim noticeboard

**Depends on:** nothing.

**Files:** `nostr/docs/nostr-backend.md` (this spec), `nostr/docs/events/1410.md`, `nostr/docs/events/1411.md`, `nostr/docs/events/30410.md`, `nostr/docs/relays.md`, short pointers in `nostr/README.md` and `nostr/PLAN.md`.

**Description:** Add the spec and the short kind pages. The kind pages name tag `j` (`BUCKET_TAG`) and the content key sets. They change only in the same edit as the constant, not inside `apps/web`. `docs/relays.md` quotes nostr.mom’s NIP-11 description, records `max_limit` 500 and the absence of NIP-67, and says v1 tries the three relays and skips one that refuses the claim event. The page does not ask the user to approve the list. No TypeScript, no dependency changes. Reviewers check kind numbers against the NIP table and the registry. There is no kind 30411 page.

### PR 2 — `@soil/net` pure claim types and occupancy

**Depends on:** PR 1 (the docs are the review target; the code can be written against this draft if PR 1 is in the same stack).

**Files:** `nostr/packages/net/package.json`, `tsconfig.json`, `src/kinds.ts`, `src/claim.ts`, `src/occupy.ts`, `src/index.ts` exports for the pure functions only, `src/*.test.ts`, and the workspace `nostr/package.json` script below. Workspace already includes `packages/*`.

**Description:** Build, parse, and validate the three events, including unknown content keys at `v === 1` and exactly one `e` tag on 1411 and 30410 (zero on 1410). Implement `occupy(cell, events, me, now, read)` exactly as specified, with `now` injected. Tests cover the three completeness cases (newest 500 of 686 does not treat the later anchor as the occupant; fewer than `limit` is still incomplete; three anchors at `created_at` 100, 200, and 300 whose follow-up repeats the anchor at 100 yield `read.complete === true` and that earliest anchor as the one that occupies the cell), a 30-day lease, non-integer floors, and a second `e` tag. There is no `WITNESS_KIND`. Tests use `node:test` and fabricated events signed with `nostr-tools/pure` (that dependency is justified here, not only in the socket PR, because tests must reject a bad signature). Do not inherit the parent repo’s Vitest. When this PR lands, `nostr/package.json` gains `"test": "node --test packages/net/src/*.test.ts"` (Node 24 runs erasable TypeScript; the script must fail CI). No `Relay`, no `WebSocket`, no UI. Add `h3-js` `^4.5.0` to match `apps/web`. `BUCKET_TAG` is `"j"` in `kinds.ts`, the same letter as the kind pages.

### PR 3 — Relay pool, quorum publish, signers

**Depends on:** PR 2.

**Files:** `packages/net/src/pool.ts`, `relays.ts`, `signer.ts`, `keys.ts`, fakes under `packages/net/src/test/`, export `createNet` minus any DOM except the `window.nostr` type, which is a structural interface behind a function the web app calls.

**Description:** One socket per relay. One `#j` filter per parent, kind 1410 paginated with inclusive `until`. A short first page is incomplete until the follow-up. That follow-up completes the parent when it is shorter than `REQ_LIMIT` and every id is already in hand, which is the boundary event coming back. A full page whose oldest `created_at` does not move is the incomplete stop: do not loop and do not subtract a second. NIP-67 `"finish"` also completes. Then 1411 and 30410 on the same subscription id, same predicate. The live `REQ` (kinds 1410, 1411, and 30410, no `until`) unions new events only and is not run through the predicate again. `cellStatus` is a separate `#d` read. Steady state stays within `MAX_CONCURRENT_REQS` (8), under primal’s `max_subscriptions` of 20. Publish uses `anchorQuorum`. The fake-relay matrix includes a four-relay case (two accepts is posted, not confirmed), `rate-limited` with a 5th element `"1000"`, `rate-limited` with the 5th element missing (that relay fails, no immediate retry), and `pow:` / `mute:` fail-closed. NIP-49 save/load, NIP-07 adapter. Tests use a fake socket, not nos.lol. The throwaway kind-1410 publish and `#d` read on each of the three hosts is a manual engineering check and is not required for CI. Record it in the PR description. If a host refuses the event, skip it and keep the others, and say so in `docs/relays.md`. The page does not ask the user to approve the list. The 2026-12-11 NIP-11 fetch is not that check.

### PR 4 — Read-only claims on the map

**Depends on:** PR 3.

**Files:** `apps/web/src/h3-overlay.ts` (export the drawn res-10 ids, or a callback; `cellsToDraw()` is private today), a claimed/mine paint path that does not reuse `here` / `selected`, `apps/web/src/main.ts` or a small `src/nostr-layer.ts`, `apps/web/package.json` dependency on `@soil/net`, `apps/web/src/vite-env.d.ts` (declare `VITE_SOIL_NOSTR` and `VITE_SOIL_RELAYS`; the build is `tsc --noEmit && vite build` and the file today only declares the Google tile keys), `apps/web/.env.example` (it exists and only documents `VITE_GOOGLE_TILES_API_KEY`; add the two names).

**Description:** Flag off by default. Flag on: subscribe per parent for the visible disk, paint an `Occupant` as taken or mine, paint `"unknown"` as unknown (including cells past `MAX_PARENTS`, which are not drawn as free), never sign. A single-relay anchor may be hatched with no npub and must not look claimed. Look and Walk still close the viewport socket and otherwise stay unchanged. Verify `wss://` from `http://127.0.0.1:5173` on the Galaxy. This PR is the one that proves the wasm-node Vite build still starts with `nostr-tools` imported.

### PR 5 — Claim, progress, release

**Depends on:** PR 4.

**Files:** claim control on the Look screen (same `index.html` chrome, no new framework), local quest stamp in `localStorage`, wiring to `claim` / `progress` / `release`. No Map-mode publish path unless selection stops calling `goLook`.

**Description:** First playable noticeboard. The button is on Look. The viewport subscription stays quiet there; `cellStatus` does its own `#d` read. `cellStatus` is the gate: `free` or `mine` to proceed, `unknown` blocks, and the npub line comes from `occupant` on that result. One active claim in the UI, described as a convenience, not a control. Passphrase and nsec backup before the first confirmed publish. Progress sends roof, dig, and floors. Release sends 1411 (quorum) and a 30410 release (display). If another anchor is earlier, the cell is taken, local quest state stays, and the UI does not auto-release or ask the player to release. Copy says noticeboard, not property, and not a battle.

### PR 6 — FRAND stub and explicit non-goals in-tree

**Depends on:** PR 1. Can land any time after the docs. Not required for the playable.

**Files:** `nostr/docs/ip-frand.md` (stub), one paragraph in `PLAN.md` if PR 1’s pointer is not enough.

**Description:** Documentation only. States that the 5% pool algorithm is unspecified and that Blossom, nsite, store, Cardano, and WebRTC are out of this backend. It does not stop a later price field. That control is “reject unknown content keys at `v === 1` / bump `v`,” and it lives on kind 30410 (PR 2’s validator, PR 1’s kind page).

Not in this sequence, on purpose: a strfry runbook, an indexer, NIP-46, kind 1 idea posts, NIP-99 listings. A witness kind is not reserved here; if one is wanted later, that is a new design. Each of those is a new design or a short follow-on after the playable is real.
