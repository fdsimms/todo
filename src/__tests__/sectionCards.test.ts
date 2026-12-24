import { cardEdges, cardEdgesByKey, rowEdges, type CardPart } from '../utils/sectionCards';

/** The edges as one string a row: f(irst), l(ast), a line above as `-`. */
const drawn = (parts: CardPart[], headed = false) =>
  cardEdges(parts, headed).map(e => `${e.line ? '-' : ''}${e.first ? 'f' : ''}${e.last ? 'l' : ''}`);

describe('cardEdges', () => {
  it('runs a card from a heading to the row before the next one', () => {
    expect(drawn(['heading', 'row', 'row', 'heading', 'row'])).toEqual(['f', '', '-l', 'f', 'l']);
  });

  it('closes a folded section at its heading', () => {
    expect(drawn(['heading', 'heading', 'row'])).toEqual(['fl', 'f', 'l']);
  });

  it('gives rows with no heading a card of their own', () => {
    expect(drawn(['row', 'row', 'heading', 'row'])).toEqual(['f', '-l', 'f', 'l']);
  });

  it('leaves the top corners to a heading drawn outside the list', () => {
    expect(drawn(['row', 'row'], true)).toEqual(['', '-l']);
  });

  it('parts rows with a line, and a label from neither side', () => {
    expect(drawn(['heading', 'label', 'row', 'row', 'label', 'row'])).toEqual(['f', '', '', '-', '-', 'l']);
  });

  it('has nothing to say about an empty list', () => {
    expect(drawn([])).toEqual([]);
  });
});

it('cardEdgesByKey files each row under its own key', () => {
  const edges = cardEdgesByKey(['h', 'a', 'b'], key => key, key => (key === 'h' ? 'heading' : 'row'));
  expect(edges.get('h')).toEqual({ first: true, last: false, line: false });
  expect(edges.get('b')).toEqual({ first: false, last: true, line: true });
});

it('rowEdges agrees with cardEdges for a list of rows', () => {
  for (const headed of [false, true]) {
    for (const count of [1, 2, 4]) {
      const parts = Array.from({ length: count }, (): CardPart => 'row');
      expect(parts.map((_, i) => rowEdges(i, count, headed))).toEqual(cardEdges(parts, headed));
    }
  }
});
