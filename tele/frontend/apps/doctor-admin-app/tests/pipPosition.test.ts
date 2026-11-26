import assert from "node:assert/strict";
import test from "node:test";
import { clampPip, nearestPipCorner, pipCornerPoint, pipCorners } from "../../../packages/ui/src/pipPosition.ts";
const bounds = { left: 12, top: 180, right: 227, bottom: 640 };
test("floating video stays inside the safe viewport and reserves call/conclusion controls", () => {
  assert.deepEqual(clampPip({ x: -99, y: 999 }, bounds), { x: 12, y: 640 });
  assert.deepEqual(clampPip({ x: 999, y: 0 }, bounds), { x: 227, y: 180 });
});
test("snap chooses the nearest corner and the accessible corner cycle visits all four", () => {
  assert.equal(nearestPipCorner({ x: 20, y: 620 }, bounds), "bottom-left");
  assert.equal(nearestPipCorner({ x: 210, y: 190 }, bounds), "top-right");
  assert.equal(new Set(pipCorners.map(corner => JSON.stringify(pipCornerPoint(corner, bounds)))).size, 4);
});
