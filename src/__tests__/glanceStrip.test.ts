import {
  applyGlanceModes,
  DEFAULT_GLANCE_MODES,
  parseGlanceModes,
  biostatsChip,
  dayChip,
  glanceChips,
  mealsChip,
  mealsSettled,
  onCallChip,
  openGlance,
  toggleGlance,
} from '../utils/glanceStrip';
import type { MealStripCell } from '../utils/mealStrip';

// Reaches mealStrip.ts, which reaches dateUtils and so the settings store, which
// nothing here needs. Same mock mealStrip.test.ts uses.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

const cell = (slot: MealStripCell['slot'], state: MealStripCell['state']): MealStripCell => ({
  slot, state, text: null, planned: [], logged: [],
});

describe('onCallChip', () => {
  it('is absent on a day that is not on call', () => {
    expect(onCallChip([])).toBeNull();
  });

  it('repeats a short first line', () => {
    expect(onCallChip(['Until 5:00 PM'])?.value).toBe('Until 5:00 PM');
    expect(onCallChip(['All day'])?.value).toBe('All day');
  });

  it('leaves a long line to the card but still speaks every line', () => {
    const chip = onCallChip(['6:00 PM today to 6:00 PM Fri, Dec 4', 'All day']);
    expect(chip?.value).toBeNull();
    expect(chip?.spoken).toBe('On call. 6:00 PM today to 6:00 PM Fri, Dec 4. All day');
  });
});

describe('biostatsChip', () => {
  it('is named for the first mark the folded card draws', () => {
    const chip = biostatsChip({ bars: [{ id: 'steps', label: 'Steps', value: '33', fraction: 0 }], text: '' });
    expect(chip).toMatchObject({ label: 'Steps', value: '33', hot: false });
  });

  it('is tinted when that mark is close to its limit or over it', () => {
    const bars = (tone?: 'near' | 'over') => ({
      bars: [{ id: 'limit-sodium', label: 'Sodium', value: '86%', fraction: 0.86, ...(tone ? { tone } : {}) }],
      text: '',
    });
    expect(biostatsChip(bars('near')).hot).toBe(true);
    expect(biostatsChip(bars('over')).hot).toBe(true);
    expect(biostatsChip(bars()).hot).toBe(false);
  });

  it('falls back to a plain name when the card has no bar', () => {
    const chip = biostatsChip({ bars: [], text: 'Active calories' });
    expect(chip).toMatchObject({ label: 'Biostats', value: null });
    expect(chip.spoken).toBe('Biostats. Active calories');
  });
});

describe('mealsChip', () => {
  it('is absent when there are no meal slots', () => {
    expect(mealsChip([])).toBeNull();
  });

  it('counts eaten, logged and skipped meals as settled', () => {
    const cells = [cell('breakfast', 'logged'), cell('lunch', 'skipped'), cell('dinner', 'planned')];
    expect(mealsSettled(cells)).toBe(2);
    expect(mealsChip(cells)).toMatchObject({ value: '2/3', hot: true });
  });

  it('stays, untinted, once every meal is settled', () => {
    const cells = [cell('breakfast', 'eaten'), cell('lunch', 'logged'), cell('dinner', 'logged')];
    expect(mealsChip(cells)).toMatchObject({ value: '3/3', hot: false });
  });

  it('does not count a planned or empty meal', () => {
    expect(mealsChip([cell('breakfast', 'planned'), cell('lunch', 'empty')])?.value).toBe('0/2');
  });
});

describe('dayChip', () => {
  it('leads with what is planned', () => {
    expect(dayChip({ planned: '3.6h', done: '40m', eventsLeft: '19h' }, 'full')).toMatchObject({ value: '3.6h', label: 'planned' });
  });

  it('falls back to done, then to events left', () => {
    expect(dayChip({ done: '40m', eventsLeft: '19h' }, 'full')).toMatchObject({ value: '40m', label: 'done' });
    expect(dayChip({ eventsLeft: '19h' }, 'full')).toMatchObject({ value: '19h', label: 'of events left' });
  });

  it('is absent without a line, which simplified mode takes away', () => {
    expect(dayChip({ planned: '3.6h' }, undefined)).toBeNull();
  });
});

describe('opening a chip', () => {
  const chips = glanceChips([onCallChip(['All day']), null, mealsChip([cell('lunch', 'empty')])]);

  it('keeps the chips in the order given and drops the missing ones', () => {
    expect(chips.map(c => c.id)).toEqual(['onCall', 'meals']);
  });

  it('opens a tapped chip, closing the open one', () => {
    expect(toggleGlance(null, 'meals')).toBe('meals');
    expect(toggleGlance('onCall', 'meals')).toBe('meals');
  });

  it('closes the chip that was open when it is tapped again', () => {
    expect(toggleGlance('meals', 'meals')).toBeNull();
  });

  it('closes a card whose chip has gone', () => {
    expect(openGlance('meals', chips)).toBe('meals');
    expect(openGlance('biostats', chips)).toBeNull();
    expect(openGlance(null, chips)).toBeNull();
  });
});

describe('parseGlanceModes', () => {
  it('shows everything as a chip until told otherwise', () => {
    expect(parseGlanceModes(null)).toEqual(DEFAULT_GLANCE_MODES);
    expect(parseGlanceModes('')).toEqual(DEFAULT_GLANCE_MODES);
  });

  it('reads each chip that is stored', () => {
    expect(parseGlanceModes('{"meals":"open","day":"hidden"}')).toEqual({
      onCall: 'chip', biostats: 'chip', meals: 'open', day: 'hidden',
    });
  });

  it('never hides a card because of a value it does not understand', () => {
    expect(parseGlanceModes('{"meals":"sideways","onCall":3}')).toEqual(DEFAULT_GLANCE_MODES);
    expect(parseGlanceModes('not json')).toEqual(DEFAULT_GLANCE_MODES);
    expect(parseGlanceModes('["meals"]')).toEqual(DEFAULT_GLANCE_MODES);
    expect(parseGlanceModes('null')).toEqual(DEFAULT_GLANCE_MODES);
  });
});

describe('applyGlanceModes', () => {
  const all = glanceChips([
    onCallChip(['All day']),
    biostatsChip({ bars: [{ id: 's', label: 'Steps', value: '33', fraction: 0 }], text: '' }),
    mealsChip([cell('lunch', 'empty')]),
    dayChip({ planned: '3.6h' }, 'full'),
  ]);

  it('keeps every chip by default', () => {
    expect(applyGlanceModes(all, DEFAULT_GLANCE_MODES)).toEqual({ chips: all, openIds: [] });
  });

  it('draws an open one as a card and drops its chip', () => {
    const result = applyGlanceModes(all, { ...DEFAULT_GLANCE_MODES, meals: 'open' });
    expect(result.chips.map(c => c.id)).toEqual(['onCall', 'biostats', 'day']);
    expect(result.openIds).toEqual(['meals']);
  });

  it('drops a hidden one from both', () => {
    const result = applyGlanceModes(all, { ...DEFAULT_GLANCE_MODES, day: 'hidden' });
    expect(result.chips.map(c => c.id)).toEqual(['onCall', 'biostats', 'meals']);
    expect(result.openIds).toEqual([]);
  });
});

describe('what a chip says about its figure', () => {
  it('carries the calorie mark\'s fill, tone and number', () => {
    const chip = biostatsChip({ bars: [{ id: 'cal', label: 'Calories', value: '86%', fraction: 0.86, tone: 'near' }], text: '' });
    expect(chip.fraction).toBe(0.86);
    expect(chip.tone).toBe('near');
    expect(chip.figure).toBe(86);
  });
  it('has no number to roll to once a limit is over', () => {
    const chip = biostatsChip({ bars: [{ id: 'cal', label: 'Calories', value: 'Over', fraction: 1.2, tone: 'over' }], text: '' });
    expect(chip.figure).toBeUndefined();
    expect(chip.tone).toBe('over');
  });
  it('counts meals for its pips', () => {
    const chip = mealsChip([cell('breakfast', 'logged'), cell('lunch', 'empty'), cell('dinner', 'skipped')]);
    expect(chip).toMatchObject({ settled: 2, total: 3, figure: 2 });
  });
  it('fills each pip for its own meal, not left to right', () => {
    const chip = mealsChip([cell('breakfast', 'empty'), cell('lunch', 'logged'), cell('dinner', 'planned')]);
    expect(chip?.pips).toEqual(['open', 'done', 'open']);
  });
  it('draws a skipped meal as its own kind of pip', () => {
    const chip = mealsChip([cell('breakfast', 'skipped'), cell('lunch', 'eaten'), cell('dinner', 'planned')]);
    expect(chip?.pips).toEqual(['skipped', 'done', 'open']);
    expect(chip?.settled).toBe(2);
  });
});
