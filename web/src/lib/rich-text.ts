import type { KeyboardEvent } from "react";

/**
 * Bold marks in admin text fields: select words and press Ctrl+B (Cmd+B on Mac) to wrap them in **double stars**;
 * press it again on the same words to remove the bold. The website shows the marked words in bold.
 */
export function onBoldShortcut(e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>, setValue: (v: string) => void) {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "b") return;
  e.preventDefault();
  const el = e.currentTarget;
  const value = el.value;
  const start = el.selectionStart ?? 0;
  const end = el.selectionEnd ?? 0;
  if (start === end) return;
  const before = value.slice(0, start);
  const selected = value.slice(start, end);
  const after = value.slice(end);
  let next: string;
  let selStart: number;
  let selEnd: number;
  if (before.endsWith("**") && after.startsWith("**")) {
    // Already bold (marks just outside the selection): remove them.
    next = before.slice(0, -2) + selected + after.slice(2);
    selStart = start - 2;
    selEnd = end - 2;
  } else if (selected.startsWith("**") && selected.endsWith("**") && selected.length > 4) {
    next = before + selected.slice(2, -2) + after;
    selStart = start;
    selEnd = end - 4;
  } else {
    // Keep spaces outside the marks: "**word** " not "**word **".
    const lead = selected.match(/^\s*/)?.[0] ?? "";
    const trail = selected.match(/\s*$/)?.[0] ?? "";
    const core = selected.slice(lead.length, selected.length - trail.length);
    if (!core) return;
    next = `${before}${lead}**${core}**${trail}${after}`;
    selStart = start + lead.length + 2;
    selEnd = selStart + core.length;
  }
  setValue(next);
  requestAnimationFrame(() => {
    el.setSelectionRange(selStart, selEnd);
  });
}

/** Splits text with **bold** marks into parts for rendering. */
export function boldParts(text: string): { text: string; bold: boolean }[] {
  const parts: { text: string; bold: boolean }[] = [];
  const re = /\*\*(.+?)\*\*/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index), bold: false });
    parts.push({ text: m[1] ?? "", bold: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), bold: false });
  return parts.map((p) => ({ ...p, text: p.text.replace(/\*\*/g, "") }));
}

export const BOLD_HINT = "Select words and press Ctrl+B to make them bold on the website.";
