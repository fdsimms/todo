/**
 * Finding a picture by a word: the search and the "Suggested" row of the picker a
 * category's emoji or icon comes from. One matcher for both catalogs, so typing
 * "gym" or naming a category "Pay bills" behaves the same on either tab.
 */

export interface KeywordEntry {
  /** Space-separated search terms, lowercase. The first is the one read aloud. */
  keywords: string;
}

/**
 * Entries matching `query`, best first.
 *
 * A keyword that *starts* with the query outranks one that merely contains it,
 * so "car" puts 🚗 ahead of 🃏-style incidental matches; ties keep catalog
 * order. An empty query matches nothing: the caller shows the groups instead.
 */
export function searchByKeyword<T extends KeywordEntry>(entries: readonly T[], query: string, limit = 60): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const starts: T[] = [];
  const contains: T[] = [];
  for (const entry of entries) {
    if (entry.keywords.split(' ').some(w => w.startsWith(q))) starts.push(entry);
    else if (entry.keywords.includes(q)) contains.push(entry);
  }
  return [...starts, ...contains].slice(0, limit);
}

/**
 * Entries suggested by a name someone has typed ("Donut", "Pay bills", "Gym days").
 *
 * Stricter than `searchByKeyword` on purpose: a search is typed *at* the catalog, so
 * a loose substring match is fine, but a suggestion nobody asked for has to be
 * right or it is noise above the grid. A word counts only when it equals a
 * keyword, or begins one (three letters or more, so "do" doesn't offer
 * everything starting with d), or is a keyword with an "s"/"es" on the end
 * ("donuts"). Entries matching more of the name's words come first, then ones
 * matching a whole keyword over a prefix, then catalog order. No match is an
 * empty list, and the caller shows nothing.
 */
export function suggestByKeyword<T extends KeywordEntry>(entries: readonly T[], name: string, limit = 8): T[] {
  const words = name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2);
  if (words.length === 0) return [];

  const scored: { entry: T; hits: number; exact: number; order: number }[] = [];
  entries.forEach((entry, order) => {
    const keys = entry.keywords.split(' ');
    let hits = 0;
    let exact = 0;
    for (const word of words) {
      const stem = word.replace(/(es|s)$/, '');
      if (keys.includes(word) || (stem.length >= 3 && keys.includes(stem))) { hits++; exact++; }
      else if (word.length >= 3 && keys.some(k => k.startsWith(word))) hits++;
    }
    if (hits > 0) scored.push({ entry, hits, exact, order });
  });
  scored.sort((a, b) => b.hits - a.hits || b.exact - a.exact || a.order - b.order);
  return scored.slice(0, limit).map(s => s.entry);
}
