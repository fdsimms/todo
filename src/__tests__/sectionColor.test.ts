import { PINNED_COLOR, SECTION_COLORS, categoryColorByName, categoryColorOf, isSectionColor, projectColorOf } from '../utils/sectionColor';
import type { Category } from '../types';

const category = (name: string, sortOrder: number, color: Category['color'] = null) => ({ name, sortOrder, color }) as Category;

describe('categoryColorOf', () => {
  it('hands colors out by place, starting over after the last', () => {
    const places = SECTION_COLORS.map((_, i) => categoryColorOf(category('c', i + 1)));
    expect(places).toEqual([...SECTION_COLORS]);
    expect(categoryColorOf(category('c', SECTION_COLORS.length + 1))).toBe(SECTION_COLORS[0]);
  });

  it('never gives two categories in a row the same color', () => {
    for (let place = 1; place < 40; place++) {
      expect(categoryColorOf(category('a', place))).not.toBe(categoryColorOf(category('b', place + 1)));
    }
  });

  it('keeps a picked color whatever its place', () => {
    expect(categoryColorOf(category('c', 1, 'rose'))).toBe('rose');
    expect(categoryColorOf(category('c', 9, 'rose'))).toBe('rose');
  });

  it('has a color for a place no reorder has written (0, a negative, a fraction)', () => {
    [0, -3, 1.5].forEach(place => expect(isSectionColor(categoryColorOf(category('c', place)))).toBe(true));
  });
});

describe('categoryColorByName', () => {
  it('reads the category by name, and says null for a name with none', () => {
    const all = [category('Home', 1), category('Work', 2, 'teal')];
    expect(categoryColorByName('Work', all)).toBe('teal');
    expect(categoryColorByName('Gone', all)).toBeNull();
  });
});

describe('projectColorOf', () => {
  it('gives an id the same color every time, and never the one Pinned has', () => {
    const ids = Array.from({ length: 200 }, (_, i) => `project-${i}`);
    const colors = ids.map(projectColorOf);
    expect(ids.map(projectColorOf)).toEqual(colors);
    expect(colors).not.toContain(PINNED_COLOR);
    expect(new Set(colors).size).toBe(SECTION_COLORS.length - 1);
  });
});

it('isSectionColor turns away anything a database or an agent could hand it', () => {
  expect(isSectionColor('blue')).toBe(true);
  [null, undefined, '', 'gray', 'Blue', '#fff', 3].forEach(value => expect(isSectionColor(value)).toBe(false));
});
