import assert from "node:assert/strict";
import { test } from "node:test";
import { PLAYER, buildPodPlan, eyeOffsetY, footprintDegrees, padHeight, planIssues } from "./pod-plan.ts";

test("two furnished rooms leave an aisle the player fits through", () => {
  const plan = buildPodPlan();
  assert.deepEqual(planIssues(plan), []);
  assert.deepEqual(plan.rooms.map((room) => room.id), ["work", "rest"]);
  assert.ok(plan.solids.some((solid) => solid.kind === "glass"));
  assert.ok(plan.depth > plan.width);
});

test("a box in the north door is rejected", () => {
  const plan = buildPodPlan();
  plan.solids.push({
    id: "blocker",
    kind: "wood",
    collide: true,
    x: 0,
    y: 1,
    z: plan.depth / 2 - plan.wall / 2,
    w: 0.4,
    h: 1.5,
    d: plan.wall,
  });
  const issues = planIssues(plan);
  assert.ok(issues.some((issue) => issue.includes("north-door")));
});

test("the rest room has a window, and the bench and beams stay out of the aisle", () => {
  const plan = buildPodPlan();
  assert.deepEqual(planIssues(plan), []);
  const panes = plan.solids.filter((solid) => solid.kind === "glass");
  assert.equal(panes.length, 2);
  const bench = plan.solids.find((solid) => solid.id === "bench");
  assert.ok(bench && bench.x - bench.w / 2 > PLAYER.radius);
  const roof = plan.solids.find((solid) => solid.id === "roof");
  assert.ok(roof && roof.w > plan.width && roof.d > plan.depth);
});

test("footprint degrees use depth for latitude and width for longitude", () => {
  const plan = buildPodPlan();
  const atEquator = footprintDegrees(0, plan);
  assert.ok(Math.abs(atEquator.dLat - plan.depth / 2 / 111_111) < 1e-12);
  assert.ok(Math.abs(atEquator.dLng - plan.width / 2 / 111_111) < 1e-12);
  const north = footprintDegrees(60, plan);
  assert.ok(north.dLng > atEquator.dLng);
});

test("the pad is flat under the walls and meets the hill at the apron", () => {
  const plan = buildPodPlan();
  const floor = 20;
  const hill = 23;
  assert.equal(padHeight(0, 0, floor, hill, plan), floor);
  assert.equal(padHeight(0, plan.depth / 2, floor, hill, plan), floor);
  assert.equal(padHeight(0, plan.depth / 2 + plan.apron + 0.2, floor, hill, plan), hill);
  const mid = padHeight(0, plan.depth / 2 + plan.apron / 2, floor, hill, plan);
  assert.equal(mid, (floor + hill) / 2);
  const nearDoor = padHeight(0, plan.depth / 2 + 0.05, floor, hill, plan);
  assert.ok(nearDoor - floor < (hill - floor) * 0.15);
});

test("the eye sits above the feet by PLAYER.eye", () => {
  const ground = 10;
  const eye = ground + PLAYER.eye;
  const half = PLAYER.height / 2;
  const feet = eye + eyeOffsetY() - half;
  assert.ok(eyeOffsetY() < 0);
  assert.ok(Math.abs(feet - ground) < 1e-9);
});
