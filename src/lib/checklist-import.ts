/** One non-empty line becomes one checklist item. Markers and leading numbers are stripped. */
export function parseChecklistLines(raw: string): string[] {
  return raw.split(/\r?\n/).flatMap((line) => {
    let text = line.trim();
    if (!text) return [];
    text = text.replace(/^(?:[-•*–—]|\d{1,3}[.)])\s+/, "").trim();
    return text ? [text] : [];
  });
}
