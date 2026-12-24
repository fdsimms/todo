import { PAGE_TITLE_LONG, PAGE_TITLE_SIZES, TITLE_SIZES, pageTitleSize, titleSize, titleWidthEm } from '../utils/headerTitle';

const LARGEST = TITLE_SIZES[0];
const SMALLEST = TITLE_SIZES[TITLE_SIZES.length - 1];

describe('titleSize', () => {
  it('draws a short title at the largest size', () => {
    expect(titleSize('Today', 200)).toBe(LARGEST);
  });

  it('steps down for a long title, or for less room', () => {
    expect(titleSize('Unscheduled', 260)).toBeLessThan(LARGEST);
    expect(titleSize('Today', 110)).toBeLessThan(titleSize('Today', 200));
  });

  it('only ever returns one of the steps', () => {
    for (let width = 40; width < 400; width += 7) {
      expect(TITLE_SIZES).toContain(titleSize('Meal plan', width));
    }
  });

  it('stops at the smallest step when nothing fits', () => {
    expect(titleSize('Alarms & Reminders for everybody', 90)).toBe(SMALLEST);
  });

  it('never grows as the room shrinks', () => {
    let last = LARGEST as number;
    for (let width = 400; width > 40; width -= 5) {
      const size = titleSize('Groceries', width);
      expect(size).toBeLessThanOrEqual(last);
      last = size;
    }
  });
});

describe('titleWidthEm', () => {
  it('counts a wide letter for more than a narrow one', () => {
    expect(titleWidthEm('mmm')).toBeGreaterThan(titleWidthEm('iii'));
  });
});

describe('pageTitleSize', () => {
  const width = 358;

  it('gives a short name the largest size', () => {
    expect(pageTitleSize('Kitchen refresh', width)).toBe(PAGE_TITLE_SIZES[0]);
  });

  it('keeps a name on one line while a smaller step can', () => {
    const size = pageTitleSize('Holiday party at work', width);
    expect(PAGE_TITLE_SIZES).toContain(size);
    expect(titleWidthEm('Holiday party at work') * size).toBeLessThanOrEqual(width);
  });

  it('wraps a longer name at the last step', () => {
    expect(pageTitleSize('Slow-cooked white bean stew with greens', width)).toBe(PAGE_TITLE_SIZES[2]);
  });

  it('steps down once more for a name that would run past two lines', () => {
    expect(pageTitleSize('Slow-cooked white bean stew with winter greens, lemon and a lot of toasted breadcrumbs', width)).toBe(PAGE_TITLE_LONG);
  });
});
