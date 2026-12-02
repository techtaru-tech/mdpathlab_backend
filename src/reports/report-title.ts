/**
 * A report's name as the lab typed it, tidied: single spaces, no characters a file name can't hold, at most 80
 * characters. Empty -> null.
 */
export function cleanReportTitle(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80)
    .trim();
  return t || null;
}
