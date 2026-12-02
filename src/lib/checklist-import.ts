/**
 * Insert clipboard text at the caret without wiping the rest of the field.
 * A pasted list starts on its own line when the caret is mid-text.
 */
export function insertClipboardText(current: string, start: number, end: number, pasted: string): string {
  const chunk = pasted.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!chunk.trim()) return current;
  const from = Math.max(0, Math.min(start, current.length));
  const to = Math.max(from, Math.min(end, current.length));
  const before = current.slice(0, from);
  const after = current.slice(to);
  const lead = before.length > 0 && !before.endsWith("\n") ? "\n" : "";
  const trail = after.length > 0 && !chunk.endsWith("\n") && !after.startsWith("\n") ? "\n" : "";
  return before + lead + chunk + trail + after;
}

/** One non-empty line becomes one checklist item. Markers and leading numbers are stripped. */
export function parseChecklistLines(raw: string): string[] {
  return raw.split(/\r?\n/).flatMap((line) => {
    let text = line.trim();
    if (!text) return [];
    text = text.replace(/^(?:[-•*–—]|\d{1,3}[.)])\s+/, "").trim();
    return text ? [text] : [];
  });
}
