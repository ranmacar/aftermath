import { finalizeEvent, generateSecretKey, getPublicKey, verifyEvent, type Event } from "nostr-tools/pure";
import { npubEncode } from "nostr-tools/nip19";
import { CONTENT_MAX_BYTES, DEFAULT_RELAYS, FUTURE_SKEW_S, NOTE_MAX } from "./kinds.ts";
import { publishOne } from "./pool.ts";

/** Ordinary kind 1 text note. Not a claim kind. */
export const CHAT_KIND = 1 as const;
/** Room tag. Also tagged `t=soil` so it stays in the community, apart from claims. */
export const CHAT_ROOM = "soil-chat" as const;
export const CHAT_LIMIT = 50;

export type ChatLine = {
  id: string;
  pubkey: string;
  createdAt: number;
  text: string;
};

export type ChatPost = {
  posted: boolean;
  oks: string[];
  failures: { relay: string; reason: string }[];
};

export type ChatStatus = {
  connected: number;
  failed: string[];
};

export type ChatSession = {
  pubkey: string;
  sign: (text: string) => Event;
};

/** A page-lifetime key. The secret stays in this closure and is not stored. */
export function createChatSession(): ChatSession {
  const sk = generateSecretKey();
  const pubkey = getPublicKey(sk);
  return {
    pubkey,
    sign(text: string) {
      return buildChat(sk, text);
    },
  };
}

/** Short public label. Safe to show; it is not a secret. */
export function chatLabel(pubkey: string): string {
  const npub = npubEncode(pubkey);
  return `${npub.slice(0, 12)}…${npub.slice(-4)}`;
}

/**
 * Relays for the room. Empty means the three public relays.
 * One relay is enough: a chat line is not an occupancy fact.
 */
export function chatRelays(raw: string | undefined | null): string[] {
  const text = (raw ?? "").trim();
  if (!text) return [...DEFAULT_RELAYS];
  const urls = text.split(",").map((part) => part.trim()).filter(Boolean);
  for (const url of urls) {
    if (!/^wss?:\/\/[^/\s]+/i.test(url)) {
      throw new Error(`relay URL is not a websocket URL: ${url}`);
    }
  }
  if (urls.length === 0) throw new Error("chat needs a relay");
  return urls;
}

export function buildChat(sk: Uint8Array, text: string, createdAt = unixNow()): Event {
  const trimmed = text.trim();
  if (trimmed.length === 0) throw new Error("chat message is empty");
  if (Array.from(trimmed).length > NOTE_MAX) throw new Error("chat message is too long");
  if (new TextEncoder().encode(trimmed).length > CONTENT_MAX_BYTES) throw new Error("chat message is too long");
  if (!Number.isInteger(createdAt) || createdAt < 0) throw new Error("chat time is not a unix second");
  return finalizeEvent({
    kind: CHAT_KIND,
    created_at: createdAt,
    tags: [
      ["t", "soil"],
      ["t", CHAT_ROOM],
      ["alt", "SOIL player chat"],
    ],
    content: trimmed,
  }, sk);
}

/** A verified room note. Anything else, including claim events, is ignored. */
export function parseChat(event: unknown, now = unixNow()): ChatLine | null {
  if (!isEvent(event) || event.kind !== CHAT_KIND || !verifyEvent(event)) return null;
  if (!Number.isInteger(event.created_at) || event.created_at < 0) return null;
  if (event.created_at > now + FUTURE_SKEW_S) return null;
  const rooms = event.tags.filter((tag) => tag[0] === "t" && tag[1] === CHAT_ROOM);
  if (rooms.length === 0) return null;
  if (event.content.trim().length === 0) return null;
  if (Array.from(event.content).length > NOTE_MAX) return null;
  if (new TextEncoder().encode(event.content).length > CONTENT_MAX_BYTES) return null;
  return {
    id: event.id,
    pubkey: event.pubkey,
    createdAt: event.created_at,
    text: event.content,
  };
}

/** Posted when at least one relay accepts. A dead relay is skipped. */
export async function postChat(urls: readonly string[], event: Event): Promise<ChatPost> {
  if (urls.length === 0) throw new Error("chat needs a relay");
  const results = await Promise.allSettled(urls.map(async (url) => ({ url, ...(await publishOne(url, event)) })));
  const oks: string[] = [];
  const failures: { relay: string; reason: string }[] = [];
  for (let i = 0; i < urls.length; i++) {
    const url = urls[i] ?? "";
    const result = results[i];
    if (result?.status === "fulfilled" && result.value.ok) {
      oks.push(url);
      continue;
    }
    const reason = result?.status === "rejected"
      ? (result.reason instanceof Error ? result.reason.message : String(result.reason))
      : (result?.status === "fulfilled" ? result.value.reason || "rejected" : "rejected");
    failures.push({ relay: url, reason });
  }
  return { posted: oks.length > 0, oks, failures };
}

/**
 * One socket per relay. Delivers stored notes, then notes that arrive while open.
 * The caller closes it. This does not decide who occupies a cell.
 */
export function openChat(
  urls: readonly string[],
  onLine: (line: ChatLine) => void,
  onStatus?: (status: ChatStatus) => void,
): () => void {
  const seen = new Set<string>();
  const sockets: WebSocket[] = [];
  let closed = false;
  let connected = 0;
  const failed: string[] = [];

  const report = () => onStatus?.({ connected, failed: [...failed] });

  const deliver = (value: unknown) => {
    const line = parseChat(value);
    if (!line || seen.has(line.id)) return;
    seen.add(line.id);
    onLine(line);
  };

  for (const url of urls) {
    const ws = new WebSocket(url);
    sockets.push(ws);
    const sub = `soil-chat-${crypto.randomUUID()}`;
    let announced = false;
    ws.addEventListener("open", () => {
      if (closed) {
        ws.close();
        return;
      }
      ws.send(JSON.stringify(["REQ", sub, {
        kinds: [CHAT_KIND],
        "#t": [CHAT_ROOM],
        limit: CHAT_LIMIT,
      }]));
    });
    ws.addEventListener("message", (ev) => {
      if (closed) return;
      let msg: unknown;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (!Array.isArray(msg)) return;
      if (msg[0] === "EVENT" && msg[1] === sub) deliver(msg[2]);
      else if (msg[0] === "EOSE" && msg[1] === sub && !announced) {
        announced = true;
        connected += 1;
        report();
      }
    });
    ws.addEventListener("close", () => {
      if (closed || announced) return;
      announced = true;
      failed.push(url);
      report();
    });
  }

  return () => {
    closed = true;
    for (const ws of sockets) ws.close();
  };
}

function unixNow(): number {
  return Math.floor(Date.now() / 1000);
}

function isEvent(value: unknown): value is Event {
  if (value === null || typeof value !== "object") return false;
  const event = value as Event;
  return typeof event.id === "string"
    && typeof event.pubkey === "string"
    && typeof event.sig === "string"
    && typeof event.kind === "number"
    && typeof event.created_at === "number"
    && typeof event.content === "string"
    && Array.isArray(event.tags);
}
