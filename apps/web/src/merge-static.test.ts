import assert from "node:assert/strict";
import test from "node:test";
import { Matrix, Vector3 } from "@babylonjs/core";
import { meshToRootMatrix } from "./merge-static.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

test("meshToRootMatrix puts a translated child back in root space", () => {
  const root = Matrix.Translation(100, 0, 50);
  const mesh = Matrix.Translation(120, 0, 50); // 20 m east of the root
  const local = Vector3.TransformCoordinates(new Vector3(0, 0, 0), meshToRootMatrix(mesh, root));
  assert.ok(Math.abs(local.x - 20) < 1e-6);
  assert.ok(Math.abs(local.z) < 1e-6);
});

test("mergeStaticProps force-copies shared CAD geometry before baking", () => {
  const src = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "merge-static.ts"),
    "utf8",
  );
  assert.match(src, /ExtractFromMesh\(mesh,\s*true,\s*true\)/);
  assert.doesNotMatch(src, /ExtractFromMesh\(mesh,\s*false/);
});
