/** What a row is to the card it is in: the strip across its top, a small label inside it, or a row. */
export type CardPart = 'heading' | 'label' | 'row';

export interface CardEdges {
  /** Nothing is above it in its card, a heading included, so it takes the card's top corners. */
  first: boolean;
  /** Nothing in its card is below it, so it takes the bottom ones. */
  last: boolean;
  /** A hairline above it, parting it from the row before. */
  line: boolean;
}

/**
 * Where each row of a flat list sits in the section cards drawn over it: a card
 * runs from one heading to the row before the next. The list stays flat (a drag
 * crosses sections, and the board splits them into columns), so each row draws
 * its own piece of the card and has to know which edges are its own.
 *
 * `headed` says a heading is already drawn above the first row, outside the list.
 */
export function cardEdges(parts: readonly CardPart[], headed = false): CardEdges[] {
  return parts.map((part, i) => {
    const before = i > 0 ? parts[i - 1] : headed ? 'heading' : null;
    const next = parts[i + 1];
    return {
      first: part === 'heading' || before === null,
      last: next === undefined || next === 'heading',
      line: part !== 'heading' && before === 'row',
    };
  });
}

/** `cardEdges` for a list's own rows, by the key the list knows each one by. */
export function cardEdgesByKey<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  partOf: (item: T) => CardPart,
  headed = false,
): Map<string, CardEdges> {
  const edges = cardEdges(items.map(partOf), headed);
  return new Map(items.map((item, i) => [keyOf(item), edges[i]]));
}

/** A row in the middle of a card, for one the edges don't name (a folded section's, still built). */
export const MIDDLE_ROW: CardEdges = { first: false, last: false, line: true };

/** A row's edges in a section with a list to itself, `headed` when its heading is above it. */
export function rowEdges(index: number, count: number, headed: boolean): CardEdges {
  return { first: index === 0 && !headed, last: index === count - 1, line: index > 0 };
}
