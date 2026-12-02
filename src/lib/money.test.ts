import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseAmount } from "./money.ts";

describe("parseAmount", () => {
  it("keeps an empty price as null", () => {
    assert.equal(parseAmount(""), null);
    assert.equal(parseAmount("   "), null);
  });

  it("keeps an entered zero", () => {
    assert.equal(parseAmount("0"), 0);
  });
});
