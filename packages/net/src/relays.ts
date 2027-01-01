import { DEFAULT_RELAYS, MIN_ANSWERS } from "./kinds.ts";

/** Developer override. Empty or unset means the three public candidates. Not a prompt. */
export function parseRelayList(raw: string | undefined | null): string[] {
  const text = (raw ?? "").trim();
  if (!text) return [...DEFAULT_RELAYS];
  const urls = text.split(",").map((part) => part.trim()).filter(Boolean);
  for (const url of urls) {
    if (!/^wss?:\/\/[^/\s]+/i.test(url)) {
      throw new Error(`relay URL is not a websocket URL: ${url}`);
    }
  }
  if (urls.length < MIN_ANSWERS) {
    throw new Error("need at least MIN_ANSWERS relays");
  }
  return urls;
}
