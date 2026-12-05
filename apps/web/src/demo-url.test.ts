import assert from "node:assert/strict";
import test from "node:test";
import {
  dropInvalidModeParam,
  modeFromSearch,
  parseMode,
  syncModeUrl,
  wantsFreeMaps,
} from "./demo-url.ts";

test("parseMode accepts real names and farm/build aliases, and rejects junk", () => {
  assert.equal(parseMode("walk"), "walk");
  assert.equal(parseMode("habitat"), "habitat");
  assert.equal(parseMode("loop"), "loop");
  assert.equal(parseMode("look"), "look");
  assert.equal(parseMode("map"), "map");
  assert.equal(parseMode("farm"), "habitat");
  assert.equal(parseMode("build"), "walk");
  assert.equal(parseMode("  Farm  "), "habitat");
  assert.equal(parseMode("BUILD"), "walk");
  assert.equal(parseMode(null), null);
  assert.equal(parseMode(""), null);
  assert.equal(parseMode("nope"), null);
  assert.equal(parseMode("stages"), null);
});

test("modeFromSearch reads the mode query and ignores other params", () => {
  assert.equal(modeFromSearch("?mode=habitat&procedural=1"), "habitat");
  assert.equal(modeFromSearch("?procedural=1"), null);
  assert.equal(modeFromSearch("?mode=farm"), "habitat");
  assert.equal(modeFromSearch("?mode=weird"), null);
});

function fakeHistory(): { calls: string[]; replaceState: History["replaceState"] } {
  const calls: string[] = [];
  return {
    calls,
    replaceState: ((_s, _t, url) => {
      calls.push(String(url));
    }) as History["replaceState"],
  };
}

test("syncModeUrl writes the canonical name and keeps other params", () => {
  const h = fakeHistory();
  const next = syncModeUrl(
    "habitat",
    "https://ranmacar.github.io/aftermath/play/?procedural=1&mode=farm#x",
    h,
  );
  assert.equal(
    next,
    "/aftermath/play/?procedural=1&mode=habitat&map=free#x",
  );
  assert.deepEqual(h.calls, ["/aftermath/play/?procedural=1&mode=habitat&map=free#x"]);
});

test("syncModeUrl drops mode on the default map screen and is a no-op when already right", () => {
  const h = fakeHistory();
  const next = syncModeUrl(
    "map",
    "https://ranmacar.github.io/aftermath/play/?mode=walk&cad=0",
    h,
  );
  assert.equal(next, "/aftermath/play/?cad=0");
  const h2 = fakeHistory();
  const same = syncModeUrl(
    "walk",
    "https://ranmacar.github.io/aftermath/play/?mode=walk&map=free",
    h2,
  );
  assert.equal(same, "/aftermath/play/?mode=walk&map=free");
  assert.deepEqual(h2.calls, []);
});

test("dropInvalidModeParam only strips unrecognised mode values", () => {
  const h = fakeHistory();
  assert.equal(
    dropInvalidModeParam("https://example.test/aftermath/play/?mode=nope&cad=0", h),
    "/aftermath/play/?cad=0",
  );
  const h2 = fakeHistory();
  assert.equal(
    dropInvalidModeParam("https://example.test/aftermath/play/?mode=loop", h2),
    "/aftermath/play/?mode=loop",
  );
  assert.deepEqual(h2.calls, []);
});

test("wantsFreeMaps is true for map=free or a recognised mode", () => {
  assert.equal(wantsFreeMaps("?map=free"), true);
  assert.equal(wantsFreeMaps("?mode=habitat"), true);
  assert.equal(wantsFreeMaps("?mode=farm"), true);
  assert.equal(wantsFreeMaps("?mode=walk&map=free"), true);
  assert.equal(wantsFreeMaps("?procedural=1"), false);
  assert.equal(wantsFreeMaps("?mode=nope"), false);
  assert.equal(wantsFreeMaps(""), false);
});
