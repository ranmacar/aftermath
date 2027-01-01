import { verifyEvent, type Event } from "nostr-tools/pure";
import { WebSocketServer, type WebSocket } from "ws";

type Filter = {
  ids?: string[];
  authors?: string[];
  kinds?: number[];
  since?: number;
  until?: number;
  limit?: number;
  [tag: `#${string}`]: string[] | undefined;
};

type Sub = { id: string; filters: Filter[] };

/**
 * A small NIP-01 relay for local tests. It stores events, answers REQ with
 * the newest `limit` matches, and sends EOSE. It is not a public relay and
 * it does not decide who occupies a cell.
 */
export class LocalRelay {
  readonly url: string;
  private readonly sockets = new Set<WebSocket>();
  private readonly subs = new Map<WebSocket, Sub[]>();
  private readonly events = new Map<string, Event>();
  private readonly server: WebSocketServer;

  private constructor(server: WebSocketServer, port: number) {
    this.server = server;
    this.url = `ws://127.0.0.1:${port}`;
    server.on("connection", (socket) => {
      this.sockets.add(socket);
      this.subs.set(socket, []);
      socket.on("message", (data) => this.onMessage(socket, data.toString()));
      socket.on("close", () => {
        this.sockets.delete(socket);
        this.subs.delete(socket);
      });
    });
  }

  static async listen(port = 0): Promise<LocalRelay> {
    const server = new WebSocketServer({ host: "127.0.0.1", port });
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    const address = server.address();
    if (address === null || typeof address === "string") throw new Error("relay has no port");
    return new LocalRelay(server, address.port);
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.close();
    await new Promise<void>((resolve, reject) => {
      this.server.close((err) => (err ? reject(err) : resolve()));
    });
  }

  private onMessage(socket: WebSocket, raw: string) {
    let msg: unknown;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (!Array.isArray(msg) || typeof msg[0] !== "string") return;
    if (msg[0] === "EVENT") this.onEvent(socket, msg[1]);
    else if (msg[0] === "REQ") this.onReq(socket, msg[1], msg.slice(2));
    else if (msg[0] === "CLOSE" && typeof msg[1] === "string") {
      const subs = this.subs.get(socket) ?? [];
      this.subs.set(socket, subs.filter((sub) => sub.id !== msg[1]));
    }
  }

  private onEvent(socket: WebSocket, event: unknown) {
    if (!isEvent(event) || !verifyEvent(event)) {
      socket.send(JSON.stringify(["OK", isEvent(event) ? event.id : "", false, "invalid: bad event"]));
      return;
    }
    const prev = this.findReplaceable(event);
    if (prev) {
      const newer = event.created_at > prev.created_at
        || (event.created_at === prev.created_at && event.id < prev.id);
      if (!newer) {
        socket.send(JSON.stringify(["OK", event.id, true, "duplicate: have a newer event"]));
        return;
      }
      this.events.delete(prev.id);
    }
    this.events.set(event.id, event);
    socket.send(JSON.stringify(["OK", event.id, true, ""]));
    for (const [peer, subs] of this.subs) {
      for (const sub of subs) {
        if (sub.filters.some((filter) => matches(filter, event))) {
          peer.send(JSON.stringify(["EVENT", sub.id, event]));
        }
      }
    }
  }

  private onReq(socket: WebSocket, subId: unknown, filters: unknown[]) {
    if (typeof subId !== "string") return;
    const parsed = filters.filter(isFilter);
    const subs = (this.subs.get(socket) ?? []).filter((sub) => sub.id !== subId);
    subs.push({ id: subId, filters: parsed });
    this.subs.set(socket, subs);
    const seen = new Set<string>();
    for (const filter of parsed) {
      for (const event of query(this.events.values(), filter)) {
        if (seen.has(event.id)) continue;
        seen.add(event.id);
        socket.send(JSON.stringify(["EVENT", subId, event]));
      }
    }
    socket.send(JSON.stringify(["EOSE", subId]));
  }

  private findReplaceable(event: Event): Event | undefined {
    const addressable = event.kind >= 30000 && event.kind < 40000;
    const replaceable = event.kind === 0 || event.kind === 3 || (event.kind >= 10000 && event.kind < 20000);
    if (!addressable && !replaceable) return undefined;
    const d = event.tags.find((tag) => tag[0] === "d")?.[1];
    for (const prev of this.events.values()) {
      if (prev.pubkey !== event.pubkey || prev.kind !== event.kind) continue;
      if (addressable) {
        const prevD = prev.tags.find((tag) => tag[0] === "d")?.[1];
        if (prevD === d) return prev;
      } else return prev;
    }
    return undefined;
  }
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

function isFilter(value: unknown): value is Filter {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function matches(filter: Filter, event: Event): boolean {
  if (filter.ids && !filter.ids.includes(event.id)) return false;
  if (filter.authors && !filter.authors.includes(event.pubkey)) return false;
  if (filter.kinds && !filter.kinds.includes(event.kind)) return false;
  if (filter.since !== undefined && event.created_at < filter.since) return false;
  if (filter.until !== undefined && event.created_at > filter.until) return false;
  for (const [key, want] of Object.entries(filter)) {
    if (!key.startsWith("#") || key.length !== 2 || !Array.isArray(want)) continue;
    const letter = key.slice(1);
    const have = event.tags.flatMap((tag) =>
      tag[0] === letter && typeof tag[1] === "string" ? [tag[1]] : [],
    );
    const values = want.filter((value): value is string => typeof value === "string");
    if (values.length === 0 || !values.some((value) => have.includes(value))) return false;
  }
  return true;
}

/** Newest n events. Equal created_at keeps the lower id first, matching NIP-01. */
export function query(events: Iterable<Event>, filter: Filter): Event[] {
  const matched = [...events].filter((event) => matches(filter, event));
  matched.sort((a, b) => {
    if (a.created_at !== b.created_at) return b.created_at - a.created_at;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const limit = filter.limit ?? matched.length;
  return matched.slice(0, Math.max(0, limit));
}
