import assert from "node:assert/strict";
import test from "node:test";
import { exceedsDiagnosisLimit } from "../src/lib/diagnosisLimit.ts";

test("the trimmed diagnosis allows 10000 Unicode code points, including supplementary characters", () => {
  for (const character of ["x", "ả", "\u{1F9B7}"]) {
    const atLimit = character.repeat(10_000);
    assert.equal(exceedsDiagnosisLimit(" \t" + atLimit + "\n "), false);
    assert.equal(exceedsDiagnosisLimit(atLimit + "a"), true);
  }
});

test("inner whitespace and combining marks are counted in the sent diagnosis", () => {
  const composed = "x".repeat(9_997) + "\n a";
  assert.equal(exceedsDiagnosisLimit(composed), false);
  assert.equal(exceedsDiagnosisLimit(composed + "\u0301"), true);
});
