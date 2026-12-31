/**
 * Which row a spoken name means: "laundry" for "Fold laundry", "mom" for
 * "Mom's birthday". Siri hands over whatever words the person said, so every
 * request that names a task, a project, a person, a grocery or an ingredient
 * is read through here.
 *
 * **Not `fuzzySearch`, on purpose.** A search box shows its near misses and
 * the person picks one; a request to Siri writes on the strength of the match,
 * with nobody looking at the screen. So a row is only ever acted on when every
 * word said is in its name, and anything looser is named back rather than
 * changed (see `loose` below).
 */

/** Said around a name rather than in it. Kept when nothing else was said. */
const FILLER = new Set(['the', 'a', 'an', 'my', 'some', 'of', 'to', 'for', 'and']);

/** One word folded so that a plural and its singular agree. */
function foldPlural(word: string): string {
  if (word.length <= 3 || !word.endsWith('s') || word.endsWith('ss')) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(?:sh|ch|ss|x|z|o)es$/.test(word)) return word.slice(0, -2);
  return word.slice(0, -1);
}

/**
 * The words a name is compared by: lower case, no accents, no punctuation or
 * emoji, singular, without the filler. `\p{M}` survives the strip because
 * Thai and Hindi write their vowels with it; only the Latin combining accents
 * NFKD splits off are dropped, and the marks that pick an emoji's style.
 */
export function nameWords(name: string): string[] {
  const words = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\uFE0E\uFE0F]/g, '')
    // Joined, not split: "mom's" is one word, and folds to "mom".
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const said = words.filter(w => !FILLER.has(w));
  return (said.length > 0 ? said : words).map(foldPlural);
}

export interface NamedRow {
  id: string;
  name: string;
  /** Other names it answers to: a person's nicknames. */
  aliases?: readonly string[];
  /** Told apart by this when two rows share a name: a category, a project. */
  detail?: string | null;
  /** On screen now, so it is the likelier one meant: a task on Today. */
  near?: boolean;
}

export interface NameMatch<T extends NamedRow> {
  /** Every word said is in these rows' names. One is an answer, several are a question. */
  rows: T[];
  /**
   * Set only when `rows` is empty: rows whose whole name was said among other
   * words ("Dinner" for "call mom about dinner"). Worth naming back, never
   * worth acting on.
   */
  loose: T[];
}

const EXACT = 0;
const CONTAINS = 1;
const LOOSE = 2;

function tierOf(query: readonly string[], name: string): number | null {
  const words = nameWords(name);
  if (words.length === 0) return null;
  if (words.join(' ') === query.join(' ')) return EXACT;
  if (query.every(w => words.includes(w))) return CONTAINS;
  if (words.every(w => query.includes(w))) return LOOSE;
  return null;
}

/**
 * The rows a spoken name could mean, best tier only: an exact name beats a
 * name that merely has the words in it, and within a tier a `near` row beats
 * the rest, so "laundry" with one laundry on Today doesn't ask about next
 * week's.
 */
export function matchNames<T extends NamedRow>(query: string, rows: readonly T[]): NameMatch<T> {
  const said = nameWords(query);
  if (said.length === 0) return { rows: [], loose: [] };
  const tiers: T[][] = [[], [], []];
  for (const row of rows) {
    let best: number | null = null;
    for (const name of [row.name, ...(row.aliases ?? [])]) {
      const tier = tierOf(said, name);
      if (tier !== null && (best === null || tier < best)) best = tier;
    }
    if (best !== null) tiers[best].push(row);
  }
  const best = tiers[EXACT].length > 0 ? tiers[EXACT] : tiers[CONTAINS];
  const near = best.filter(row => row.near);
  return {
    rows: near.length > 0 ? near : best,
    loose: best.length > 0 ? [] : tiers[LOOSE],
  };
}

/** One answer Siri can offer: `id` goes back with the retry, `label` is read out. */
export interface SiriOption {
  id: string;
  label: string;
}

/**
 * The rows as choices no two of which read the same. Swift maps the label the
 * person picked back to its id, so a repeated label would pick the first row
 * whichever was meant. A shared name takes its `detail`, and one that is still
 * shared is numbered.
 */
export function optionsFor(rows: readonly NamedRow[]): SiriOption[] {
  const shared = (labels: readonly string[], label: string) => labels.filter(l => l === label).length > 1;
  const names = rows.map(row => row.name.trim());
  const labels = rows.map((row, i) => (shared(names, names[i]) && row.detail ? `${names[i]} (${row.detail})` : names[i]));
  const used = new Set<string>();
  return rows.map((row, i) => {
    let label = labels[i];
    for (let n = 2; used.has(label); n++) label = `${labels[i]} (${n})`;
    used.add(label);
    return { id: row.id, label };
  });
}
