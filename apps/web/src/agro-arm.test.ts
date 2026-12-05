import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const stages = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "stages.ts"),
  "utf8",
);

test("spinning Agrokruh arm parts keep live world bounding boxes", () => {
  const start = stages.indexOf("const armKit");
  const end = stages.indexOf("Slow spin", start);
  assert.ok(start >= 0 && end > start, "arm kit section");
  const arm = stages.slice(start, end);
  assert.doesNotMatch(arm, /\.doNotSyncBoundingInfo\s*=\s*true/);
  // The moving parts are still built (mast, boom, head, wheel, drop).
  for (const part of ["mast", "boom", "head", "wheel", "drop"]) {
    assert.match(arm, new RegExp(`agro-arm-${part}`));
  }
});
