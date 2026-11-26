import assert from "node:assert/strict";
import test from "node:test";
import { availableToothImages, currentToothImages, toothImageUrl } from "../src/lib/toothImages.ts";

test("only actual annotated image URLs use the existing authorized-image URL policy", () => {
  for (const value of [undefined, null, "", "data:image/png;base64,x", "blob:test", "javascript:alert(1)", "/other/image"]) assert.equal(toothImageUrl(value), undefined);
  for (const value of ["/media/image", "https://example.test/image", "http://example.test/image"]) assert.equal(toothImageUrl(value), value);
});

test("count only usable current images, regardless of missing optional metadata source", () => {
  const metadata = { images: [{ annotated_url: "/media/current", detections: [] }, { annotated_url: null }, { annotated_url: "javascript:bad" }, null] };
  assert.equal(availableToothImages(metadata).length, 1);
  assert.equal(availableToothImages({ source: "dentai", ...metadata }).length, 1);
  for (const value of [undefined, null, {}, { images: [] }, { images: "wrong" }]) assert.deepEqual(availableToothImages(value), []);
});

test("include protected legacy MinIO images, deduplicate and keep missing metadata absent", () => {
  const url = "/media/medical-records/demo/images/0";
  const metadata = { images: [{ annotated_url: url, detections: [{ tooth_fdi: "11" }] }], analyzed_images: [url, "/media/medical-records/demo/images/1", "s3://private/object"] };
  const images = availableToothImages(metadata);
  assert.equal(images.length, 2);
  assert.equal(images[0]!.detections.length, 1);
  assert.deepEqual(images[1]!.detections, []);
  assert.equal("caption" in images[1]!, false);
});

test("preserve real annotations without inventing confidence, capture dates or image links", () => {
  const detection = { tooth_fdi: "11", mgi_level: 2, match_score: 0.83, source: "model" };
  const metadata = { images: [{ image_index: 3, status: "done", annotated_url: "/media/current", caption: "Caption", detections: [detection, null] }] };
  const before = structuredClone(metadata);
  const [image] = availableToothImages(metadata);
  assert.equal(image!.image_index, 3);
  assert.deepEqual(image!.detections, [detection]);
  assert.equal("confidence" in image!, false);
  assert.equal("captured_at" in image!, false);
  assert.deepEqual(metadata, before);
});

test("non-image metadata cannot mask current context assets; valid existing annotations keep their detections", () => {
  const context = { ai_result: { analyzed_at: null, summary: "Current context", assets: [{ download_url: "/media/context-current" }, { download_url: null }] } };
  const fallback = currentToothImages({ chief_complaint: "Non-image metadata" }, context);
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0]!.annotated_url, "/media/context-current");
  assert.deepEqual(fallback[0]!.detections, []);
  const stored = { images: [{ annotated_url: "/media/stored-current", detections: [{ tooth_fdi: "11" }] }] };
  assert.equal(currentToothImages(stored, context)[0]!.annotated_url, "/media/context-current");
  assert.equal(currentToothImages(stored, context)[0]!.detections.length, 0);
  const matched = currentToothImages(stored, { ai_result: { assets: [{ download_url: "/media/stored-current" }, { download_url: "/media/new-current" }] } });
  assert.equal(matched.length, 2);
  assert.equal(matched[0]!.detections.length, 1);
  assert.equal(matched[1]!.detections.length, 0);
  assert.equal(currentToothImages(stored, null)[0]!.detections.length, 1);
});
