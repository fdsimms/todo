import { capitalize } from './capitalize';

/**
 * The facts under a row's title, one per line: the empty ones dropped and each
 * capitalized, since each now starts a line of its own. Facts are never joined
 * with a dot; joined, they wrap mid-phrase on a phone, or lose their end to
 * the row's one line. Draw them with `FactLines`.
 *
 * Something the person typed (a product, a note) goes in beside the result
 * rather than through here, so it keeps its own case.
 */
export function factLines(parts: readonly (string | null | undefined | false)[]): string[] {
  return parts.filter((part): part is string => !!part).map(capitalize);
}
