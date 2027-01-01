import type { Event } from "nostr-tools/pure";
import { ANCHOR_KIND, RELEASE_KIND, REQ_LIMIT, STATE_KIND, MIN_ANSWERS } from "./kinds.ts";
import { occupy, type CellStatus } from "./occupy.ts";

type Page = { events: Event[]; finish: boolean };

function connect(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const fail = () => reject(new Error(`relay connect failed: ${url}`));
    ws.addEventListener("open", () => resolve(ws), { once: true });
    ws.addEventListener("error", fail, { once: true });
  });
}

/** One REQ, then the stored page and whether the relay sent NIP-67 "finish". */
export async function queryPage(url: string, filter: Record<string, unknown>, timeoutMs = 4_000): Promise<Page> {
  const ws = await connect(url);
  const sub = `soil-${crypto.randomUUID()}`;
  const events: Event[] = [];
  const page = await new Promise<Page>((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`relay timed out: ${url}`));
    }, timeoutMs);
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data)) as unknown[];
      if (msg[0] === "EVENT" && msg[1] === sub && msg[2] && typeof msg[2] === "object") {
        events.push(msg[2] as Event);
      } else if (msg[0] === "EOSE" && msg[1] === sub) {
        clearTimeout(timer);
        resolve({ events, finish: msg[2] === "finish" });
      } else if (msg[0] === "CLOSED" && msg[1] === sub) {
        clearTimeout(timer);
        reject(new Error(String(msg[2] ?? "closed")));
      }
    });
    ws.send(JSON.stringify(["REQ", sub, filter]));
  });
  ws.close();
  return page;
}

export async function publishOne(
  url: string,
  event: Event,
  timeoutMs = 8_000,
): Promise<{ ok: boolean; reason: string }> {
  const ws = await connect(url);
  const result = await new Promise<{ ok: boolean; reason: string }>((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`publish timed out: ${url}`));
    }, timeoutMs);
    ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data)) as unknown[];
      if (msg[0] !== "OK" || msg[1] !== event.id) return;
      clearTimeout(timer);
      resolve({ ok: msg[2] === true, reason: String(msg[3] ?? "") });
    });
    ws.send(JSON.stringify(["EVENT", event]));
  });
  ws.close();
  return result;
}

/**
 * Kind 1410 history for one filter (`#d` or `#j`).
 * A short first page is incomplete until the follow-up. The follow-up completes
 * the parent when it is shorter than REQ_LIMIT and every id is already in hand.
 */
export async function readKind1410(
  url: string,
  tag: { d?: string; j?: string },
): Promise<{ events: Event[]; complete: boolean }> {
  const base: Record<string, unknown> = { kinds: [ANCHOR_KIND], limit: REQ_LIMIT };
  if (tag.d) base["#d"] = [tag.d];
  if (tag.j) base["#j"] = [tag.j];

  const seen = new Map<string, Event>();
  let until: number | undefined;
  let first = true;
  let prevOldest: number | undefined;
  let emptyRepeat = false;

  for (let step = 0; step < 20; step++) {
    const filter = until === undefined ? base : { ...base, until };
    const page = await queryPage(url, filter);
    if (page.finish) return { events: [...seen.values()], complete: true };

    if (page.events.length === 0) {
      if (!first && emptyRepeat) return { events: [...seen.values()], complete: true };
      first = false;
      emptyRepeat = true;
      continue;
    }

    const idsKnown = page.events.every((event) => seen.has(event.id));
    for (const event of page.events) seen.set(event.id, event);
    const oldest = page.events.reduce((min, event) => Math.min(min, event.created_at), Number.POSITIVE_INFINITY);

    if (!first && page.events.length < REQ_LIMIT && idsKnown) {
      return { events: [...seen.values()], complete: true };
    }
    if (page.events.length === REQ_LIMIT && prevOldest !== undefined && oldest === prevOldest) {
      return { events: [...seen.values()], complete: false };
    }
    first = false;
    emptyRepeat = false;
    prevOldest = oldest;
    until = oldest;
  }
  return { events: [...seen.values()], complete: false };
}

/** Read one cell from every URL. Unknown unless MIN_ANSWERS relays finish. */
export async function cellStatusOn(
  urls: readonly string[],
  cell: string,
  me: string,
  now: number,
): Promise<CellStatus> {
  const finished: Event[][] = [];
  await Promise.all(urls.map(async (url) => {
    const clock = await readKind1410(url, { d: cell });
    if (!clock.complete) return;
    const releases = await queryPage(url, { kinds: [RELEASE_KIND], "#d": [cell], limit: REQ_LIMIT });
    const faces = await queryPage(url, { kinds: [STATE_KIND], "#d": [cell], limit: REQ_LIMIT });
    finished.push([...clock.events, ...releases.events, ...faces.events]);
  }));
  if (finished.length < MIN_ANSWERS) return { status: "unknown" };
  const byId = new Map<string, Event>();
  for (const batch of finished) {
    for (const event of batch) byId.set(event.id, event);
  }
  return occupy(cell, [...byId.values()], me, now, {
    complete: true,
    confirmedOn: finished.length,
  });
}
