import { matchNames, nameWords, optionsFor } from '../utils/siriNames';

const row = (id: string, name: string, extra: object = {}) => ({ id, name, ...extra });
const ids = (rows: readonly { id: string }[]) => rows.map(r => r.id);

describe('nameWords', () => {
  it('drops case, accents, punctuation, emoji and filler', () => {
    expect(nameWords('Buy the Jalapeños! 🌶️')).toEqual(['buy', 'jalapeno']);
  });

  it('folds a plural onto its singular', () => {
    expect(nameWords('dishes')).toEqual(nameWords('dish'));
    expect(nameWords('berries')).toEqual(nameWords('berry'));
    expect(nameWords('tomatoes')).toEqual(nameWords('tomato'));
    expect(nameWords('bills')).toEqual(nameWords('bill'));
    expect(nameWords('glass')).toEqual(['glass']);
  });

  it('reads a possessive as the name', () => {
    expect(nameWords("Mom's birthday")).toEqual(['mom', 'birthday']);
  });

  it('keeps the filler when nothing else was said', () => {
    expect(nameWords('To the')).toEqual(['to', 'the']);
  });

  it('keeps the vowels of a script that writes them as marks', () => {
    expect(nameWords('ซื้อนม')).not.toEqual(nameWords('ซอนม'));
  });
});

describe('matchNames', () => {
  it('finds a row by some of its words', () => {
    expect(ids(matchNames('the laundry', [row('a', 'Fold laundry'), row('b', 'Call dentist')]).rows)).toEqual(['a']);
  });

  it('prefers the exact name over one that has it inside', () => {
    expect(ids(matchNames('laundry', [row('a', 'Fold laundry', { near: true }), row('b', 'Laundry')]).rows)).toEqual(['b']);
  });

  it('prefers a row on Today, and offers several when that does not settle it', () => {
    const rows = [row('a', 'Fold laundry', { near: true }), row('b', 'Laundry detergent'), row('c', 'Start laundry', { near: true })];
    expect(ids(matchNames('laundry', rows).rows)).toEqual(['a', 'c']);
    expect(ids(matchNames('laundry', rows.slice(0, 2)).rows)).toEqual(['a']);
  });

  it('never answers with a row that has only some of what was said', () => {
    const match = matchNames('call mom about dinner', [row('a', 'Dinner'), row('b', 'Call Sam')]);
    expect(match.rows).toEqual([]);
    expect(ids(match.loose)).toEqual(['a']);
  });

  it('answers to an alias', () => {
    const rows = [row('a', 'Ada Reyes', { aliases: ['Mom'] }), row('b', 'Ben')];
    expect(ids(matchNames("mom's", rows).rows)).toEqual(['a']);
  });

  it('finds nothing for nothing', () => {
    expect(matchNames('  ', [row('a', 'Laundry')])).toEqual({ rows: [], loose: [] });
    expect(matchNames('laundry', [row('a', '🧺')])).toEqual({ rows: [], loose: [] });
  });
});

describe('optionsFor', () => {
  it('leaves names alone when they already differ', () => {
    expect(optionsFor([row('a', 'Fold laundry', { detail: 'Home' }), row('b', 'Start laundry')])).toEqual([
      { id: 'a', label: 'Fold laundry' },
      { id: 'b', label: 'Start laundry' },
    ]);
  });

  it('never gives two rows one label', () => {
    const labels = optionsFor([
      row('a', 'Laundry', { detail: 'Home' }),
      row('b', 'Laundry', { detail: 'Trip' }),
      row('c', 'Laundry', { detail: 'Trip' }),
      row('d', 'Laundry'),
    ]).map(o => o.label);
    expect(labels).toEqual(['Laundry (Home)', 'Laundry (Trip)', 'Laundry (Trip) (2)', 'Laundry']);
    expect(new Set(labels).size).toBe(4);
  });
});
