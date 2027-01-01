import assert from "node:assert/strict";
import { test } from "node:test";
import { buildFarm, farmIssues, farmRing } from "./farm-plan.ts";
import { podShell } from "./pod-plan.ts";

test("the farm stays outside the house and the door path stays open", () => {
  const farm = buildFarm();
  assert.deepEqual(farmIssues(farm), []);
  assert.ok(farm.approach.z > podShell().depth / 2);
  const beds = farm.pieces.filter((piece) => piece.kind === "bed" && piece.z > 0);
  assert.ok(beds.some((piece) => piece.x < 0) && beds.some((piece) => piece.x > 0));
});

test("a farm ring uses the same degree scale as the pod footprint", () => {
  const farm = buildFarm();
  const path = farm.pieces.find((piece) => piece.id === "path");
  assert.ok(path);
  const ring = farmRing(45, 10, path);
  assert.equal(ring.length, 5);
  assert.deepEqual(ring[0], ring[4]);
  const north = ring.reduce((best, corner) => (corner[1] > best[1] ? corner : best), ring[0] ?? [0, 0]);
  assert.ok(north[1] > 45);
});
