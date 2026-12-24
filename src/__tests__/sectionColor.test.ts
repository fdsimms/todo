import { PINNED_COLOR, SECTION_COLORS, aisleColorOf, categoryColorByName, categoryColorOf, colorFromKey, isSectionColor, mealTypeColorOf, projectCategoryColorOf, projectColorOf, routineGroupColorOf, templateCategoryColorOf } from '../utils/sectionColor';
import { DEFAULT_AISLES, OTHER_AISLE } from '../utils/groceryAisles';
import { RECIPE_MEAL_TYPES } from '../types';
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

it('gives template categories the colors in the order they were made', () => {
  expect([1, 2, 3].map(sortOrder => templateCategoryColorOf({ sortOrder }))).toEqual(SECTION_COLORS.slice(0, 3));
});

describe('projectCategoryColorOf', () => {
  it('gives no two categories in a row the same color, numbered from 0 or from 1', () => {
    for (let place = 0; place < 40; place++) {
      expect(projectCategoryColorOf({ sortOrder: place })).not.toBe(projectCategoryColorOf({ sortOrder: place + 1 }));
    }
    expect(projectCategoryColorOf({ sortOrder: 1 })).toBe(SECTION_COLORS[0]);
  });

  it('keeps a saved color whatever its place, and has one for a place nothing has written', () => {
    expect(projectCategoryColorOf({ sortOrder: 5, color: 'rose' })).toBe('rose');
    [-9, 1.5].forEach(sortOrder => expect(isSectionColor(projectCategoryColorOf({ sortOrder }))).toBe(true));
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

describe('routineGroupColorOf', () => {
  it('goes by the name, whatever its case or the spaces around it', () => {
    expect(routineGroupColorOf(' push ')).toBe(routineGroupColorOf('Push'));
  });

  it('is never the color this week has on Workouts', () => {
    const names = Array.from({ length: 200 }, (_, i) => `Group ${i}`);
    expect(names.map(routineGroupColorOf)).not.toContain(PINNED_COLOR);
  });
});

describe('aisleColorOf', () => {
  it('gives every aisle the app comes with a color but Other, which is gray', () => {
    DEFAULT_AISLES.forEach(aisle => expect(aisleColorOf(aisle) === null).toBe(aisle === OTHER_AISLE));
    expect(aisleColorOf('Produce')).toBe('green');
  });

  it('never gives two aisles in a row the same color in the order the app comes with', () => {
    const colors = DEFAULT_AISLES.map(aisleColorOf);
    colors.slice(1).forEach((color, i) => expect(color).not.toBe(colors[i]));
  });

  it('works out an added aisle from its name, the same each time', () => {
    expect(aisleColorOf('Pet food')).toBe(colorFromKey('Pet food'));
    ['', 'constructor', 'toString'].forEach(name => expect(isSectionColor(aisleColorOf(name))).toBe(true));
  });
});

describe('mealTypeColorOf', () => {
  it('gives every meal type a color, and none to a recipe without one', () => {
    RECIPE_MEAL_TYPES.forEach(type => expect(isSectionColor(mealTypeColorOf(type))).toBe(true));
    expect(mealTypeColorOf(null)).toBeNull();
    expect(mealTypeColorOf(undefined)).toBeNull();
  });

  // A meal type with no recipes has no section, so any two can end up next to each
  // other. Only the first and last share, which needs every one between to be empty.
  it('repeats a color only between the first and last sections', () => {
    const colors = RECIPE_MEAL_TYPES.map(mealTypeColorOf);
    expect(new Set(colors.slice(0, -1)).size).toBe(colors.length - 1);
    expect(colors[colors.length - 1]).toBe(colors[0]);
  });
});

it('colorFromKey can hand out every color', () => {
  const colors = Array.from({ length: 200 }, (_, i) => colorFromKey(`shop-${i}`));
  expect(new Set(colors).size).toBe(SECTION_COLORS.length);
});

it('isSectionColor turns away anything a database or an agent could hand it', () => {
  expect(isSectionColor('blue')).toBe(true);
  [null, undefined, '', 'gray', 'Blue', '#fff', 3].forEach(value => expect(isSectionColor(value)).toBe(false));
});
