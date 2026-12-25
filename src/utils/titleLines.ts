/**
 * How many lines a title wraps to, by title, width and typeface, shared by
 * every page of the Calendar's timelines.
 *
 * React Native only says how a text wrapped after drawing it, so a page that
 * asked for itself drew a short event's block first and its striped tail
 * (`EventTail`) a moment later. With one cache for all of them a page can be
 * measured before it is drawn (`TitleLineMeasurer`) and has its tails from its
 * first frame.
 */
const lines = new Map<string, number>();

/** Enough for months of paging; past it the cache starts over rather than growing all session. */
export const MAX_TITLE_LINES = 2000;

/** `face` is everything about the text besides its words and width: the style it is drawn in, the font and the text size. */
export function titleLineKey(face: string, width: number, title: string): string {
  return `${face}|${Math.round(width)}|${title}`;
}

export function titleLinesOf(key: string): number | undefined {
  return lines.get(key);
}

/** Notes a measured count. Returns whether it is news, so a caller can skip a render that would change nothing. */
export function noteTitleLines(key: string, count: number): boolean {
  if (lines.get(key) === count) return false;
  if (lines.size >= MAX_TITLE_LINES) lines.clear();
  lines.set(key, count);
  return true;
}
