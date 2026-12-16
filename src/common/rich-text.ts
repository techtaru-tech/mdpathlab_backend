/**
 * Bold marks from the admin forms: select words and press Ctrl+B to wrap them in **double stars**. The plain field
 * keeps the text without marks (app, receipts, messages, search, slug); the *Rich field keeps the marked copy for the
 * website, or null when nothing is bold.
 */
const BOLD = /\*\*(.+?)\*\*/g;

export function stripBold(text: string): string {
  return text.replace(BOLD, '$1').replace(/\*\*/g, '');
}

export function hasBold(text: string): boolean {
  return /\*\*(.+?)\*\*/.test(text);
}

/** For each [plainField, richField] pair present on `dto`: plain gets the text without marks, rich the marked copy
 * (null when nothing is bold). Fields not sent are left alone. Mutates and returns `dto`. */
export function splitRichFields<T extends object>(dto: T, pairs: [string, string][]): T {
  const d = dto as Record<string, unknown>;
  for (const [plain, rich] of pairs) {
    const value = d[plain];
    if (typeof value !== 'string') {
      if (value === null) d[rich] = null;
      continue;
    }
    d[plain] = stripBold(value);
    d[rich] = hasBold(value) ? value.trim() : null;
  }
  return dto;
}
