import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { insertClipboardText, parseChecklistLines } from "./checklist-import.ts";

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

describe("insertClipboardText", () => {
  it("fills an empty field", () => {
    assert.equal(insertClipboardText("", 0, 0, "Café\nSeptime"), "Café\nSeptime");
  });

  it("keeps existing text and starts the paste on a new line", () => {
    assert.equal(insertClipboardText("Уже есть", 8, 8, "Café\nSeptime"), "Уже есть\nCafé\nSeptime");
  });

  it("inserts at the caret and keeps the text after it", () => {
    assert.equal(insertClipboardText("один\nтри", 5, 5, "два"), "один\nдва\nтри");
  });

  it("ignores an empty clipboard", () => {
    assert.equal(insertClipboardText("один", 4, 4, "   \n"), "один");
  });
});
