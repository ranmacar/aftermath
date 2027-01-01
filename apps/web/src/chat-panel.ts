import {
  chatLabel,
  chatRelays,
  createChatSession,
  openChat,
  parseChat,
  postChat,
  type ChatLine,
} from "@aftermath/net";
import { t, type Key } from "./i18n";

const session = createChatSession();

/**
 * Public kind-1 room. Opens when the player asks, so a quiet map does not
 * hold relay sockets. The signing key lasts for this page only.
 */
export function attachChat(): { close: () => void; isOpen: () => boolean } {
  const openButton = document.getElementById("chat-open");
  const panel = document.getElementById("chat-panel");
  const log = document.getElementById("chat-log");
  const form = document.getElementById("chat-form");
  const input = document.getElementById("chat-input");
  const send = document.getElementById("chat-send");
  const status = document.getElementById("chat-status");
  const closeButton = document.getElementById("chat-close");
  const who = document.getElementById("chat-you");
  if (
    !(openButton instanceof HTMLButtonElement) ||
    !(panel instanceof HTMLElement) ||
    !(log instanceof HTMLOListElement) ||
    !(form instanceof HTMLFormElement) ||
    !(input instanceof HTMLInputElement) ||
    !(send instanceof HTMLButtonElement) ||
    !(status instanceof HTMLElement) ||
    !(closeButton instanceof HTMLButtonElement) ||
    !(who instanceof HTMLElement)
  ) {
    throw new Error("missing chat panel");
  }

  let relays: string[] = [];
  try {
    relays = chatRelays(import.meta.env.VITE_SOIL_RELAYS);
  } catch (err) {
    status.textContent = errText(err, "chat.badRelays");
  }

  who.textContent = t("chat.youAre", { name: chatLabel(session.pubkey) });
  const room = document.getElementById("chat-room");
  if (room instanceof HTMLElement) room.textContent = roomLabel(relays);

  const lines: ChatLine[] = [];
  let stop = () => {};
  let open = false;
  let sending = false;

  const paint = () => {
    log.replaceChildren();
    if (lines.length === 0) {
      const empty = document.createElement("li");
      empty.className = "chat-empty";
      empty.textContent = t("chat.empty");
      log.append(empty);
      return;
    }
    const ordered = [...lines].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    for (const line of ordered) {
      const item = document.createElement("li");
      item.className = "chat-line";
      if (line.pubkey === session.pubkey) item.dataset.mine = "true";
      const name = document.createElement("span");
      name.className = "chat-who";
      name.textContent = line.pubkey === session.pubkey ? t("chat.you") : chatLabel(line.pubkey);
      const text = document.createElement("span");
      text.className = "chat-text";
      text.textContent = line.text;
      item.append(name, text);
      log.append(item);
    }
    log.scrollTop = log.scrollHeight;
  };

  const add = (line: ChatLine) => {
    if (lines.some((have) => have.id === line.id)) return;
    lines.push(line);
    paint();
  };

  const setOpen = (next: boolean) => {
    open = next;
    panel.hidden = !next;
    openButton.setAttribute("aria-expanded", next ? "true" : "false");
    openButton.classList.toggle("is-on", next);
    stop();
    if (!next) return;
    if (relays.length === 0) return;
    status.textContent = t("chat.connecting");
    stop = openChat(relays, add, (live) => {
      if (live.connected > 0) {
        status.textContent = live.failed.length > 0
          ? t("chat.liveSkipped", { connected: live.connected, skipped: live.failed.length })
          : t("chat.live");
        return;
      }
      if (live.failed.length > 0) status.textContent = t("chat.noRelay");
    });
    input.focus();
  };

  openButton.addEventListener("click", () => setOpen(!open));
  closeButton.addEventListener("click", () => setOpen(false));

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (sending || relays.length === 0) return;
    const text = input.value;
    if (text.trim().length === 0) return;
    sending = true;
    send.disabled = true;
    void (async () => {
      try {
        const signed = session.sign(text);
        const result = await postChat(relays, signed);
        if (!result.posted) {
          status.textContent = t("chat.notKept");
          return;
        }
        input.value = "";
        const line = parseChat(signed);
        if (line) add(line);
      } catch (err) {
        status.textContent = errText(err, "chat.notKept");
      } finally {
        sending = false;
        send.disabled = false;
        input.focus();
      }
    })();
  });

  const pin = () => {
    const viewport = window.visualViewport;
    const keyboard = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
    panel.style.bottom = `calc(${keyboard}px + 11.6rem + env(safe-area-inset-bottom, 0px))`;
  };
  window.visualViewport?.addEventListener("resize", pin);
  window.visualViewport?.addEventListener("scroll", pin);

  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !open) return;
    event.stopPropagation();
    setOpen(false);
  }, true);

  paint();
  return {
    close: () => setOpen(false),
    isOpen: () => open,
  };
}

/** Errors thrown by @aftermath/net are English; show the known ones translated, anything else as the fallback. */
const NET_ERRORS: [RegExp, Key][] = [
  [/^relay URL is not a websocket URL/, "chat.errBadUrl"],
  [/^chat needs a relay$/, "chat.errNoRelay"],
  [/^chat message is empty$/, "chat.errEmpty"],
  [/^chat message is too long$/, "chat.errTooLong"],
];

function errText(err: unknown, fallback: Key): string {
  if (err instanceof Error) {
    for (const [re, key] of NET_ERRORS) if (re.test(err.message)) return t(key);
  }
  return t(fallback);
}

function roomLabel(relays: string[]): string {
  if (relays.length === 0) return t("chat.room.none");
  const local = relays.every((url) => {
    try {
      return new URL(url).hostname === "127.0.0.1" || new URL(url).hostname === "localhost";
    } catch {
      return false;
    }
  });
  if (local) return t("chat.room.local");
  if (relays.length === 3 && relays.every((url) => url.startsWith("wss://"))) return t("chat.room.public");
  return relays.map((url) => {
    try {
      return new URL(url).host;
    } catch {
      return url;
    }
  }).join(", ");
}
