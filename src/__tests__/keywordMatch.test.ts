import { searchByKeyword, suggestByKeyword } from '../utils/keywordMatch';

const entries = [
  { id: 'card', keywords: 'joker scarf' },
  { id: 'car', keywords: 'car driving' },
  { id: 'money', keywords: 'money bills pay' },
  { id: 'gym', keywords: 'gym days' },
];
const ids = (found: { id: string }[]) => found.map(e => e.id);

describe('searchByKeyword', () => {
  it('puts a word starting with the query before one that only contains it', () => {
    expect(ids(searchByKeyword(entries, ' CAR '))).toEqual(['car', 'card']);
  });

  it('finds nothing for an empty query, and stops at the limit', () => {
    expect(searchByKeyword(entries, '  ')).toEqual([]);
    expect(searchByKeyword(entries, 'a', 1)).toHaveLength(1);
  });
});

describe('suggestByKeyword', () => {
  it('needs a whole word, its plural, or three letters of one', () => {
    expect(ids(suggestByKeyword(entries, 'Cars'))).toEqual(['car']);
    expect(ids(suggestByKeyword(entries, 'Dri'))).toEqual(['car']);
    expect(suggestByKeyword(entries, 'Dr')).toEqual([]);
    expect(suggestByKeyword(entries, 'arf')).toEqual([]);
  });

  it('puts the entry matching more of the name first', () => {
    expect(ids(suggestByKeyword(entries, 'Gym, pay bills'))).toEqual(['money', 'gym']);
  });
});
