import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseChecklistLines } from "./checklist-import.ts";

describe("parseChecklistLines", () => {
  it("drops blank lines and keeps order", () => {
    assert.deepEqual(parseChecklistLines("Café de Flore\n\nSeptime\n"), ["Café de Flore", "Septime"]);
  });

  it("strips bullets and numbering", () => {
    assert.deepEqual(parseChecklistLines("- one\n• two\n* three\n– four\n— five\n1. six\n2) seven"), [
      "one",
      "two",
      "three",
      "four",
      "five",
      "six",
      "seven",
    ]);
  });

  it("keeps Cyrillic and duplicate lines", () => {
    assert.deepEqual(parseChecklistLines("Кафе\nКафе\n  Ресторан  "), ["Кафе", "Кафе", "Ресторан"]);
  });

  it("returns nothing for an empty paste", () => {
    assert.deepEqual(parseChecklistLines("\n   \n"), []);
  });
});
