import assert from "node:assert/strict";
import test from "node:test";
import { initialImageViewport, limitImageViewport, pinchImageViewport, zoomImageViewport } from "../../../packages/ui/src/imageViewport.ts";
import { formatAnalysisTime, overallImageConfidence } from "../src/lib/toothImages.ts";

const bounds = { width: 600, height: 400 };
test("viewer zoom clamps to 1–6 and reset has no pan", () => {
  assert.deepEqual(zoomImageViewport(initialImageViewport, 0.1, { x: 20, y: 20 }, bounds), initialImageViewport);
  assert.equal(zoomImageViewport(initialImageViewport, 20, { x: 0, y: 0 }, bounds).scale, 6);
  assert.deepEqual(limitImageViewport({ scale: 1, x: 100, y: -50 }, bounds), initialImageViewport);
});
test("zoom keeps the anchored image point stationary and pan stays bounded", () => {
  assert.deepEqual(zoomImageViewport(initialImageViewport, 2, { x: 100, y: 50 }, bounds), { scale: 2, x: -100, y: -50 });
  assert.deepEqual(limitImageViewport({ scale: 2, x: 999, y: -999 }, bounds), { scale: 2, x: 300, y: -200 });
});
test("pinch scales around its initial midpoint and follows the moved midpoint", () => {
  assert.deepEqual(pinchImageViewport(initialImageViewport, 2, { x: 0, y: 0 }, { x: 30, y: -20 }, bounds), { scale: 2, x: 30, y: -20 });
});
test("analysis timestamp is Vietnam dd/MM/yyyy HH:mm, never a fabricated capture date", () => {
  assert.equal(formatAnalysisTime("2026-10-27T07:05:00Z"), "27/10/2026 14:05");
  for (const value of [null, undefined, "", "invalid"]) assert.equal(formatAnalysisTime(value), undefined);
});
test("overall confidence is only the provided percent including zero, never match_score", () => {
  for (const value of [0, 87, 100]) assert.equal(overallImageConfidence(value), value);
  for (const value of [undefined, null, "87", -1, 101, NaN]) assert.equal(overallImageConfidence(value), undefined);
});
