import type { MealPlanEntry, MealSlot, Recipe } from '../types';
import {
  cleanMealTitle,
  cookEntryForRecipe,
  dayKeyRange,
  daysWithMeal,
  daysWithoutMeal,
  describeAddedToList,
  describeWeekPlan,
  describeDinnerCoverage,
  describeWeekRange,
  earliestUnplannedSlot,
  entriesForDay,
  entriesForSlot,
  isKeyInRange,
  mealCopyDraft,
  mealPlanPurgeCutoffKey,
  mealTitleOffPlan,
  nextSortOrder,
  recipeIndex,
  recipeIsGone,
  recipeNamedLike,
  replacedMealEntry,
  resolveBulkMoveTargets,
  selectTodayMealEntries,
  slotCopyDrafts,
  slotLabel,
  slotPlural,
  slotRank,
  slotsToCopy,
  sortMealEntries,
  shiftDayKey,
  titleForEntry,
  upcomingDays,
  weekCopyDrafts,
  withoutPastDays,
  copiedLabel,
  buildMealPlanEntry,
} from '../utils/mealPlan';
import { recipeNameKey } from '../utils/recipeUtils';

// mealPlan reaches dateUtils for dayKeyOf, which reaches the settings store for
// dayResetTime — which nothing here needs, since a day key is a calendar day
// and carries no time at all.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00' }) },
}));

let seq = 0;
function entry(
  date: string,
  slot: MealSlot,
  overrides: Partial<MealPlanEntry> = {}
): MealPlanEntry {
  seq += 1;
  return {
    id: `m-${seq}`,
    date,
    slot,
    recipeId: null,
    title: `Meal ${seq}`,
    sortOrder: 1,
    createdAt: `2026-01-01T00:00:0${seq % 10}.000Z`,
    cookedAt: null,
    leftoverId: null,
    recipeChoices: [], recipeOverrides: [],
    recipeScale: 1,
    cookTask: null,
    shopTask: null,
    logMeal: null,
    calendarEventId: null,
    ...overrides,
  };
}

function recipe(id: string, name: string): Recipe {
  return {
    backfillDismissedFields: [],
    id,
    name,
    nameKey: name.toLowerCase(),
    notes: '',
    sourceUrl: null,
    sourceName: null,
    author: null,
    source: null,
    servings: null,
    servingsMax: null,
    recipeYield: null,
    cookedWeightG: null,
    leftoverKeepDays: null, ovenTemp: null, ovenTempUnit: 'F', ovenTempStepId: null,
    imagePath: null,
    mealType: null,
    tags: [],
    ingredients: [],
    emptySections: [],
    emptyStepSections: [],
    components: [],
    blanks: [],
    prepTasks: [],
    steps: [],
    sortOrder: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    cookCount: 0,
    lastCookedAt: null,
    vote: null,
    upNext: false,
    upNextOrder: 0,
    estimatedMinutes: null,
    timerStartedAt: null,
    timerElapsedSeconds: 0,
    lastCookMinutes: null,
    cookTimeCount: 0,
    totalCookMinutes: 0,
    sourceType: null,
    sourcePage: null,
    cookbookId: null,
    prepMinutes: null,
    prepTimerStartedAt: null,
    prepTimerElapsedSeconds: 0,
    lastPrepMinutes: null,
    prepTimeCount: 0,
    totalPrepMinutes: 0,
  };
}

beforeEach(() => { seq = 0; });

describe('slotRank', () => {
  it('orders the day', () => {
    expect(slotRank('breakfast')).toBeLessThan(slotRank('lunch'));
    expect(slotRank('lunch')).toBeLessThan(slotRank('dinner'));
    expect(slotRank('dinner')).toBeLessThan(slotRank('snack'));
  });

  // A row the reader doesn't understand — a restored backup from a build with
  // more slots — must not push breakfast down the day.
  it('sorts an unknown slot last rather than first', () => {
    expect(slotRank('brunch' as MealSlot)).toBeGreaterThan(slotRank('snack'));
  });
});

describe('slotLabel', () => {
  it('names each slot', () => {
    expect(slotLabel('breakfast')).toBe('Breakfast');
    expect(slotLabel('snack')).toBe('Snack');
  });

  it('falls back rather than rendering undefined', () => {
    expect(slotLabel('brunch' as MealSlot)).toBe('Meal');
  });
});

describe('sortMealEntries', () => {
  it('orders by day, then down the day, then within the meal', () => {
    const a = entry('2026-08-05', 'dinner', { sortOrder: 2 });
    const b = entry('2026-08-05', 'dinner', { sortOrder: 1 });
    const c = entry('2026-08-05', 'breakfast');
    const d = entry('2026-08-04', 'snack');

    expect(sortMealEntries([a, b, c, d]).map(e => e.id)).toEqual([d.id, c.id, b.id, a.id]);
  });

  it('breaks a sortOrder tie on createdAt so the order is stable', () => {
    const later = entry('2026-08-05', 'dinner', { createdAt: '2026-08-01T10:00:00.000Z' });
    const earlier = entry('2026-08-05', 'dinner', { createdAt: '2026-08-01T09:00:00.000Z' });
    expect(sortMealEntries([later, earlier]).map(e => e.id)).toEqual([earlier.id, later.id]);
  });

  it('does not mutate its input', () => {
    const entries = [entry('2026-08-05', 'dinner'), entry('2026-08-04', 'lunch')];
    const before = entries.map(e => e.id);
    sortMealEntries(entries);
    expect(entries.map(e => e.id)).toEqual(before);
  });

  it('sorts day keys by date rather than by string length', () => {
    // Zero-padding is what makes a lexical sort correct — "2026-08-09" before
    // "2026-08-10" only works because the day is two digits.
    const ninth = entry('2026-08-09', 'dinner');
    const tenth = entry('2026-08-10', 'dinner');
    expect(sortMealEntries([tenth, ninth]).map(e => e.date)).toEqual(['2026-08-09', '2026-08-10']);
  });
});

describe('entriesForDay / entriesForSlot', () => {
  const week = [
    entry('2026-08-05', 'dinner', { sortOrder: 2 }),
    entry('2026-08-05', 'dinner', { sortOrder: 1 }),
    entry('2026-08-05', 'breakfast'),
    entry('2026-08-06', 'dinner'),
  ];

  it('takes only the day asked for, in reading order', () => {
    const day = entriesForDay(week, '2026-08-05');
    expect(day).toHaveLength(3);
    expect(day[0].slot).toBe('breakfast');
    expect(day.map(e => e.sortOrder)).toEqual([1, 1, 2]);
  });

  it('returns nothing for an unplanned day', () => {
    expect(entriesForDay(week, '2026-08-07')).toEqual([]);
  });

  // Two things on one dinner is real — chicken *and* a salad — which is why
  // there is no UNIQUE(date, slot).
  it('returns every entry in a slot, not just the first', () => {
    expect(entriesForSlot(week, '2026-08-05', 'dinner')).toHaveLength(2);
    expect(entriesForSlot(week, '2026-08-05', 'lunch')).toEqual([]);
  });
});

describe('earliestUnplannedSlot', () => {
  const enabled: MealSlot[] = ['breakfast', 'lunch', 'dinner'];

  it('picks the day\'s first empty slot, in day order', () => {
    const entries = [entry('2026-08-05', 'breakfast')];
    expect(earliestUnplannedSlot(entries, '2026-08-05', enabled)).toBe('lunch');
  });

  it('defaults to breakfast on a day with nothing planned at all', () => {
    expect(earliestUnplannedSlot([], '2026-08-05', enabled)).toBe('breakfast');
  });

  it('ignores another day\'s entries', () => {
    const entries = [entry('2026-08-04', 'breakfast'), entry('2026-08-04', 'lunch')];
    expect(earliestUnplannedSlot(entries, '2026-08-05', enabled)).toBe('breakfast');
  });

  it('skips a slot the user has turned off', () => {
    expect(earliestUnplannedSlot([], '2026-08-05', ['lunch', 'dinner'])).toBe('lunch');
  });

  it('falls back to dinner once every enabled slot is planned', () => {
    const entries = [
      entry('2026-08-05', 'breakfast'),
      entry('2026-08-05', 'lunch'),
      entry('2026-08-05', 'dinner'),
    ];
    expect(earliestUnplannedSlot(entries, '2026-08-05', enabled)).toBe('dinner');
  });

  it('falls back to dinner when nothing is enabled', () => {
    expect(earliestUnplannedSlot([], '2026-08-05', [])).toBe('dinner');
  });
});

describe('cookEntryForRecipe', () => {
  it('takes the day\'s uncooked entry for that recipe', () => {
    const entries = [
      entry('2026-08-05', 'dinner', { recipeId: 'r1' }),
      entry('2026-08-05', 'dinner', { recipeId: 'r2' }),
    ];
    expect(cookEntryForRecipe(entries, 'r1', '2026-08-05')?.recipeId).toBe('r1');
  });

  it('ignores another day, however matching', () => {
    const entries = [entry('2026-08-04', 'dinner', { recipeId: 'r1' })];
    expect(cookEntryForRecipe(entries, 'r1', '2026-08-05')).toBeNull();
  });

  it('ignores a row already ticked off', () => {
    const entries = [
      entry('2026-08-05', 'dinner', { recipeId: 'r1', cookedAt: '2026-08-05T18:00:00.000Z' }),
    ];
    expect(cookEntryForRecipe(entries, 'r1', '2026-08-05')).toBeNull();
  });

  // Planned twice in one day: lunch goes first, so cooking it again for
  // dinner ticks the row that hasn't happened yet.
  it('takes the earliest uncooked slot when the dish is planned twice', () => {
    const entries = [
      entry('2026-08-05', 'dinner', { recipeId: 'r1' }),
      entry('2026-08-05', 'lunch', { recipeId: 'r1' }),
    ];
    expect(cookEntryForRecipe(entries, 'r1', '2026-08-05')?.slot).toBe('lunch');

    const lunchDone = [
      entry('2026-08-05', 'dinner', { recipeId: 'r1' }),
      entry('2026-08-05', 'lunch', { recipeId: 'r1', cookedAt: '2026-08-05T12:00:00.000Z' }),
    ];
    expect(cookEntryForRecipe(lunchDone, 'r1', '2026-08-05')?.slot).toBe('dinner');
  });

  // The identity claimed is the recipe's — a free-text meal that happens to
  // be spelled the same is a coincidence, not a match.
  it('never matches a meal that only carries a title', () => {
    const entries = [entry('2026-08-05', 'dinner', { recipeId: null, title: 'Chilli' })];
    expect(cookEntryForRecipe(entries, 'r1', '2026-08-05')).toBeNull();
  });

  it('returns null on an empty plan', () => {
    expect(cookEntryForRecipe([], 'r1', '2026-08-05')).toBeNull();
  });
});

describe('nextSortOrder', () => {
  it('lands a new entry at the end of its slot', () => {
    const entries = [
      entry('2026-08-05', 'dinner', { sortOrder: 1 }),
      entry('2026-08-05', 'dinner', { sortOrder: 4 }),
    ];
    expect(nextSortOrder(entries, '2026-08-05', 'dinner')).toBe(5);
  });

  it('starts at 1 in an empty slot', () => {
    expect(nextSortOrder([], '2026-08-05', 'dinner')).toBe(1);
  });

  it('is scoped to the slot, not to the day', () => {
    const entries = [entry('2026-08-05', 'breakfast', { sortOrder: 9 })];
    expect(nextSortOrder(entries, '2026-08-05', 'dinner')).toBe(1);
  });

  it('is scoped to the day, not to the whole plan', () => {
    const entries = [entry('2026-08-04', 'dinner', { sortOrder: 9 })];
    expect(nextSortOrder(entries, '2026-08-05', 'dinner')).toBe(1);
  });
});

describe('upcomingDays', () => {
  it('starts today and runs forward', () => {
    const days = upcomingDays(new Date(2026, 7, 6), 7);
    expect(days).toHaveLength(7);
    expect(days.map(d => d.getDate())).toEqual([6, 7, 8, 9, 10, 11, 12]);
  });

  it('crosses a month boundary', () => {
    expect(upcomingDays(new Date(2026, 7, 30), 4).map(d => `${d.getMonth()}-${d.getDate()}`))
      .toEqual(['7-30', '7-31', '8-1', '8-2']);
  });

  it('anchors at midday so a day key can never slide across the boundary', () => {
    expect(upcomingDays(new Date(2026, 7, 6, 23, 59), 1)[0].getHours()).toBe(12);
  });

  it('holds the day across a DST change rather than shifting by an hour', () => {
    // US DST ends 1 Nov 2026; midday anchoring is what keeps day 2 on the 2nd.
    expect(upcomingDays(new Date(2026, 9, 31), 3).map(d => d.getDate())).toEqual([31, 1, 2]);
  });

  it('returns nothing for a non-positive count', () => {
    expect(upcomingDays(new Date(2026, 7, 6), 0)).toEqual([]);
    expect(upcomingDays(new Date(2026, 7, 6), -3)).toEqual([]);
  });
});

describe('shiftDayKey', () => {
  it('moves a week forward and back', () => {
    expect(shiftDayKey('2026-08-05', 7)).toBe('2026-08-12');
    expect(shiftDayKey('2026-08-05', -7)).toBe('2026-07-29');
  });

  it('crosses a month and a year boundary', () => {
    expect(shiftDayKey('2026-08-30', 7)).toBe('2026-09-06');
    expect(shiftDayKey('2026-12-29', 7)).toBe('2027-01-05');
  });

  it('handles a leap day rather than skipping it', () => {
    expect(shiftDayKey('2028-02-22', 7)).toBe('2028-02-29');
  });
});

describe('weekCopyDrafts', () => {
  it('shifts every entry by the offset, keeping its slot and order', () => {
    const drafts = weekCopyDrafts([
      entry('2026-08-05', 'dinner', { sortOrder: 2, title: 'Salad' }),
      entry('2026-08-06', 'breakfast', { sortOrder: 1, title: 'Porridge' }),
    ], 7);

    expect(drafts.map(d => [d.date, d.slot, d.sortOrder, d.title])).toEqual([
      ['2026-08-12', 'dinner', 2, 'Salad'],
      ['2026-08-13', 'breakfast', 1, 'Porridge'],
    ]);
  });

  // A copy is a plan, not a record.
  it('never carries cookedAt forward', () => {
    const drafts = weekCopyDrafts(
      [entry('2026-08-05', 'dinner', { cookedAt: '2026-08-05T18:00:00.000Z' })], 7);
    expect(drafts[0].cookedAt).toBeNull();
  });

  // The container was in the fridge that week and isn't now.
  it('skips a meal that was eating a tracked leftover', () => {
    const drafts = weekCopyDrafts([
      entry('2026-08-05', 'dinner', { leftoverId: 'lo-1', title: 'Chilli' }),
      entry('2026-08-06', 'dinner', { title: 'Ragù' }),
    ], 7);

    expect(drafts).toHaveLength(1);
    expect(drafts[0].title).toBe('Ragù');
  });

  // The whole reason a copy beats re-planning by hand.
  it('carries the choices and the scale', () => {
    const drafts = weekCopyDrafts([
      entry('2026-08-05', 'dinner', { recipeId: 'r1', recipeChoices: ['c1', 'c2'], recipeScale: 2 }),
    ], 7);

    expect(drafts[0].recipeId).toBe('r1');
    expect(drafts[0].recipeChoices).toEqual(['c1', 'c2']);
    expect(drafts[0].recipeScale).toBe(2);
  });

  it('copies the choices rather than sharing the array', () => {
    const source = entry('2026-08-05', 'dinner', { recipeChoices: ['c1'] });
    const drafts = weekCopyDrafts([source], 7);
    drafts[0].recipeChoices.push('c2');
    expect(source.recipeChoices).toEqual(['c1']);
  });

  it('is empty for a week that had nothing but leftovers', () => {
    expect(weekCopyDrafts([entry('2026-08-05', 'dinner', { leftoverId: 'lo-1' })], 7)).toEqual([]);
  });
});

describe('mealCopyDraft', () => {
  it('puts one meal on another day carrying what a week copy carries (#2913)', () => {
    const lunch = entry('2026-08-03', 'lunch', {
      recipeId: 'r1', title: 'Pasta salad', recipeChoices: ['c1'], recipeScale: 2,
      cookTask: false, shopTask: false, logMeal: true, cookedAt: '2026-08-03T12:00:00.000Z',
    });

    expect(mealCopyDraft(lunch, '2026-08-05')).toEqual({
      date: '2026-08-05', slot: 'lunch', recipeId: 'r1', title: 'Pasta salad',
      sortOrder: lunch.sortOrder, cookedAt: null, leftoverId: null,
      recipeChoices: ['c1'], recipeOverrides: [], recipeScale: 2, cookTask: false, shopTask: false, logMeal: true,
    });
  });

  it('does not carry a one-off replacement: this time is about this time', () => {
    const swapped = entry('2026-08-03', 'dinner', {
      recipeId: 'r1', recipeChoices: ['c1'],
      recipeOverrides: [{ targetId: 'l1', replacement: null, note: 'No time to make it' }],
    });
    const draft = mealCopyDraft(swapped, '2026-08-10')!;
    expect(draft.recipeChoices).toEqual(['c1']);
    expect(draft.recipeOverrides).toEqual([]);
  });

  it('refuses a leftover night, which one container cannot supply twice', () => {
    expect(mealCopyDraft(entry('2026-08-03', 'dinner', { leftoverId: 'lo-1' }), '2026-08-04')).toBeNull();
  });
});

describe('daysWithMeal', () => {
  it("is the meal's own day plus every day holding the same recipe in the same slot (#2913)", () => {
    const monday = entry('2026-08-03', 'lunch', { recipeId: 'r1' });
    const entries = [
      monday,
      entry('2026-08-04', 'lunch', { recipeId: 'r1' }),
      entry('2026-08-05', 'dinner', { recipeId: 'r1' }), // another slot
      entry('2026-08-06', 'lunch', { recipeId: 'r2' }), // another recipe
    ];
    expect([...daysWithMeal(entries, monday)].sort()).toEqual(['2026-08-03', '2026-08-04']);
  });

  it('matches a typed meal by its title, ignoring case and spacing', () => {
    const monday = entry('2026-08-03', 'lunch', { title: 'Kids lunch' });
    const entries = [
      monday,
      entry('2026-08-04', 'lunch', { title: '  kids   LUNCH ' }),
      entry('2026-08-05', 'lunch', { title: 'Kids lunch', recipeId: 'r1' }), // a recipe, not the typed meal
    ];
    expect([...daysWithMeal(entries, monday)].sort()).toEqual(['2026-08-03', '2026-08-04']);
  });

  it('is only its own day for a leftover night', () => {
    const night = entry('2026-08-03', 'dinner', { leftoverId: 'lo-1', title: 'Chili' });
    const entries = [night, entry('2026-08-04', 'dinner', { leftoverId: 'lo-1', title: 'Chili' })];
    expect([...daysWithMeal(entries, night)]).toEqual(['2026-08-03']);
  });
});

describe('slotsToCopy', () => {
  // Last week: lunches and dinners, and a breakfast that was only a leftover.
  const lastWeek = [
    entry('2026-08-03', 'lunch', { title: 'Pasta salad' }),
    entry('2026-08-04', 'lunch', { title: 'Wraps' }),
    entry('2026-08-03', 'dinner', { title: 'Ragù' }),
    entry('2026-08-05', 'breakfast', { title: 'Leftover frittata', leftoverId: 'lo-1' }),
  ];

  it('offers a slot this week has nothing in, even with other meals planned (#2913)', () => {
    const thisWeek = [entry('2026-08-10', 'dinner', { title: 'Tacos' })];
    expect(slotsToCopy(lastWeek, thisWeek)).toEqual(['lunch']);
  });

  it('offers nothing for a slot the week already has anything in, one meal included', () => {
    const thisWeek = [
      entry('2026-08-10', 'dinner', { title: 'Tacos' }),
      entry('2026-08-12', 'lunch', { title: 'Soup' }),
    ];
    expect(slotsToCopy(lastWeek, thisWeek)).toEqual([]);
  });

  it('counts a leftover night as filling the slot on this side', () => {
    const thisWeek = [entry('2026-08-11', 'lunch', { title: 'Chili', leftoverId: 'lo-2' })];
    expect(slotsToCopy(lastWeek, thisWeek)).toEqual(['dinner']);
  });

  it("doesn't offer a slot whose only meals were leftover nights, which a copy drops", () => {
    expect(slotsToCopy(lastWeek, [entry('2026-08-10', 'snack')])).not.toContain('breakfast');
  });

  it('lists the slots in the order a day is read', () => {
    const source = [
      entry('2026-08-03', 'snack'),
      entry('2026-08-03', 'lunch'),
      entry('2026-08-03', 'breakfast'),
    ];
    expect(slotsToCopy(source, [entry('2026-08-10', 'dinner')])).toEqual(['breakfast', 'lunch', 'snack']);
  });
});

describe('slotCopyDrafts', () => {
  it("shifts only that slot's meals, carrying what a week copy carries (#2913)", () => {
    const drafts = slotCopyDrafts([
      entry('2026-08-03', 'lunch', { title: 'Pasta salad', recipeId: 'r1', recipeScale: 2, sortOrder: 2 }),
      entry('2026-08-03', 'dinner', { title: 'Ragù' }),
      entry('2026-08-04', 'lunch', { title: 'Leftover chili', leftoverId: 'lo-1' }),
      entry('2026-08-05', 'lunch', { title: 'Wraps', cookedAt: '2026-08-05T12:00:00.000Z' }),
    ], 'lunch', 7);

    expect(drafts.map(d => [d.date, d.slot, d.title, d.recipeScale, d.sortOrder, d.cookedAt])).toEqual([
      ['2026-08-10', 'lunch', 'Pasta salad', 2, 2, null],
      ['2026-08-12', 'lunch', 'Wraps', 1, 1, null],
    ]);
  });
});

describe('slotPlural', () => {
  it('counts each slot the way a person would say it', () => {
    expect(['breakfast', 'lunch', 'dinner', 'snack'].map(s => slotPlural(s as MealSlot)))
      .toEqual(['breakfasts', 'lunches', 'dinners', 'snacks']);
  });
});

describe('daysWithoutMeal', () => {
  // Local dates, not UTC parses — dayKeyOf reads the local calendar day.
  const week = [
    new Date(2026, 7, 3), new Date(2026, 7, 4), new Date(2026, 7, 5),
    new Date(2026, 7, 6), new Date(2026, 7, 7),
  ];

  it('drops the days that already have that meal', () => {
    const entries = [entry('2026-08-04', 'dinner'), entry('2026-08-06', 'dinner')];
    expect(daysWithoutMeal(entries, week, 'dinner').map(d => d.getDate()))
      .toEqual([3, 5, 7]);
  });

  it('is scoped to the slot — a planned breakfast leaves the dinner free', () => {
    const entries = [entry('2026-08-04', 'breakfast')];
    expect(daysWithoutMeal(entries, week, 'dinner')).toHaveLength(5);
  });

  it('counts a day once however many things are on it', () => {
    const entries = [
      entry('2026-08-04', 'dinner'),
      entry('2026-08-04', 'dinner', { sortOrder: 2 }),
    ];
    expect(daysWithoutMeal(entries, week, 'dinner')).toHaveLength(4);
  });

  it('ignores entries outside the days it was given', () => {
    const entries = [entry('2026-07-30', 'dinner')];
    expect(daysWithoutMeal(entries, week, 'dinner')).toHaveLength(5);
  });

  it('returns nothing once every night is taken', () => {
    const entries = week.map((_, i) => entry(`2026-08-0${i + 3}`, 'dinner'));
    expect(daysWithoutMeal(entries, week, 'dinner')).toEqual([]);
  });

  it('returns every day for an empty plan', () => {
    expect(daysWithoutMeal([], week, 'dinner')).toHaveLength(5);
  });
});

describe('resolveBulkMoveTargets', () => {
  it('moves every named entry to the new day, keeping each one\'s own slot', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-05', 'breakfast');
    const targets = resolveBulkMoveTargets([a, b], [a.id, b.id], { date: '2026-08-07' });

    expect(targets).toEqual([
      { id: a.id, date: '2026-08-07', slot: 'dinner' },
      { id: b.id, date: '2026-08-07', slot: 'breakfast' },
    ]);
  });

  it('changes only the slot, keeping each entry\'s own day, when no date is given', () => {
    const a = entry('2026-08-05', 'dinner');
    const b = entry('2026-08-06', 'dinner');
    const targets = resolveBulkMoveTargets([a, b], [a.id, b.id], { slot: 'lunch' });

    expect(targets).toEqual([
      { id: a.id, date: '2026-08-05', slot: 'lunch' },
      { id: b.id, date: '2026-08-06', slot: 'lunch' },
    ]);
  });

  it('sets both when both are given', () => {
    const a = entry('2026-08-05', 'dinner');
    const targets = resolveBulkMoveTargets([a], [a.id], { date: '2026-08-07', slot: 'lunch' });
    expect(targets).toEqual([{ id: a.id, date: '2026-08-07', slot: 'lunch' }]);
  });

  it('only touches the named ids', () => {
    const a = entry('2026-08-05', 'dinner');
    const untouched = entry('2026-08-05', 'lunch');
    const targets = resolveBulkMoveTargets([a, untouched], [a.id], { date: '2026-08-07' });
    expect(targets).toEqual([{ id: a.id, date: '2026-08-07', slot: 'dinner' }]);
  });

  it('drops an entry that would land exactly where it already is', () => {
    const a = entry('2026-08-05', 'dinner');
    const targets = resolveBulkMoveTargets([a], [a.id], { date: '2026-08-05', slot: 'dinner' });
    expect(targets).toEqual([]);
  });

  it('is a no-op when neither date nor slot is given', () => {
    const a = entry('2026-08-05', 'dinner');
    expect(resolveBulkMoveTargets([a], [a.id], {})).toEqual([]);
  });

  it('returns nothing for an id it does not hold', () => {
    expect(resolveBulkMoveTargets([], ['gone'], { date: '2026-08-07' })).toEqual([]);
  });
});

describe('cleanMealTitle', () => {
  it('trims and collapses whitespace', () => {
    expect(cleanMealTitle('  Sausage   ragù ')).toBe('Sausage ragù');
  });

  it('reads an empty or blank input as "not a name"', () => {
    expect(cleanMealTitle('')).toBe('');
    expect(cleanMealTitle('   ')).toBe('');
  });

  it('caps a long one', () => {
    expect(cleanMealTitle('x'.repeat(200))).toHaveLength(80);
  });
});

describe('titleForEntry', () => {
  const ragu = recipe('r1', 'Sausage ragù');
  const index = recipeIndex([ragu]);

  it('prefers the live recipe name, so a rename follows through onto the plan', () => {
    const planned = entry('2026-08-05', 'dinner', { recipeId: 'r1', title: 'Old name' });
    expect(titleForEntry(planned, index)).toBe('Sausage ragù');
  });

  // No cascade on recipe_id is deliberate: deleting a recipe must not blank
  // last Tuesday.
  it('falls back to the captured title when the recipe is gone', () => {
    const planned = entry('2026-08-05', 'dinner', { recipeId: 'deleted', title: 'Sausage ragù' });
    expect(titleForEntry(planned, index)).toBe('Sausage ragù');
  });

  it('uses the typed title for a free-text meal', () => {
    const planned = entry('2026-08-05', 'dinner', { recipeId: null, title: 'Leftovers' });
    expect(titleForEntry(planned, index)).toBe('Leftovers');
  });
});

describe('recipeIsGone', () => {
  const loaded = { initialized: true, recipes: [recipe('r1', 'Chili')] };

  it('is true for a pointer the loaded list has no recipe for', () => {
    expect(recipeIsGone(entry('2026-08-05', 'dinner', { recipeId: 'deleted' }), loaded)).toBe(true);
  });

  it('is false while the recipe is there, and for a meal with no recipe at all', () => {
    expect(recipeIsGone(entry('2026-08-05', 'dinner', { recipeId: 'r1' }), loaded)).toBe(false);
    expect(recipeIsGone(entry('2026-08-05', 'dinner', { recipeId: null }), loaded)).toBe(false);
  });

  it('says nothing is gone until the list has loaded', () => {
    // An empty list before the store has loaded is not evidence about any
    // recipe, and every reader of this acts on a "yes".
    const unloaded = { initialized: false, recipes: [] };
    expect(recipeIsGone(entry('2026-08-05', 'dinner', { recipeId: 'r1' }), unloaded)).toBe(false);
  });
});

describe('recipeNamedLike', () => {
  // The nameKey addRecipe stores, so the helper is checked against the same
  // key the store would refuse a second recipe on.
  const named = (id: string, name: string, cookbookId: string | null = null) =>
    ({ id, name, nameKey: recipeNameKey(name), cookbookId });

  it('finds the recipe a typed meal is named after, whatever the case and spacing (#2929)', () => {
    const tacos = named('r-tacos', 'Tacos');
    expect(recipeNamedLike('  tacos ', [named('r-soup', 'Soup'), tacos])).toBe(tacos);
  });

  it('agrees with the store about names that differ only by accents and punctuation', () => {
    // addRecipe refuses "pho ga" once "Phở gà!" exists, so the sheet must
    // offer that recipe rather than a new one the store won't make.
    const pho = named('r-pho', 'Phở gà!');
    expect(recipeNamedLike('pho ga', [pho])).toBe(pho);
  });

  it('finds a cookbook recipe when it is the only one called that', () => {
    const soup = named('r-soup', 'Lentil soup', 'b-six');
    expect(recipeNamedLike('lentil soup', [soup])).toBe(soup);
  });

  it('answers with the bookless recipe when books share the name too', () => {
    // That's the one addRecipe would refuse a second bookless copy of.
    const mine = named('r-mine', 'Lentil soup');
    const six = named('r-six', 'Lentil soup', 'b-six');
    expect(recipeNamedLike('Lentil soup', [six, mine])).toBe(mine);
  });

  it('is null when only two books share the name, rather than picking one', () => {
    const six = named('r-six', 'Lentil soup', 'b-six');
    const plenty = named('r-plenty', 'Lentil soup', 'b-plenty');
    expect(recipeNamedLike('Lentil soup', [six, plenty])).toBeNull();
  });

  it('is null when nothing is called that, or the title is blank', () => {
    expect(recipeNamedLike('Pho', [named('r-tacos', 'Tacos')])).toBeNull();
    expect(recipeNamedLike('   ', [named('r-tacos', 'Tacos')])).toBeNull();
  });
});

describe('mealTitleOffPlan', () => {
  // A leftover is planned under its dish's own name, and the snowflake that
  // marks it on the plan row doesn't travel to a calendar or a text.
  it('says a leftover night is leftovers, keeping the name as typed', () => {
    expect(mealTitleOffPlan({ leftoverId: 'lo-1' }, "Grandma's chili")).toBe("Grandma's chili (leftovers)");
  });

  it('leaves a title that already says so alone', () => {
    expect(mealTitleOffPlan({ leftoverId: 'lo-1' }, 'Leftover chicken stir-fry')).toBe('Leftover chicken stir-fry');
    expect(mealTitleOffPlan({ leftoverId: 'lo-1' }, 'Soup leftovers')).toBe('Soup leftovers');
  });

  it('leaves a meal that is not a leftover alone', () => {
    expect(mealTitleOffPlan({ leftoverId: null }, 'Chicken stir-fry')).toBe('Chicken stir-fry');
  });
});

describe('dayKeyRange', () => {
  it('spans the first and last day', () => {
    const days = [new Date(2026, 7, 3), new Date(2026, 7, 6), new Date(2026, 7, 9)];
    expect(dayKeyRange(days)).toEqual({ startKey: '2026-08-03', endKey: '2026-08-09' });
  });

  // The caller passes whatever buildWeekDays handed back; a range read that
  // quietly depended on that array being sorted would break the day something
  // reorders it.
  it('takes the min and max rather than the first and last', () => {
    const days = [new Date(2026, 7, 9), new Date(2026, 7, 3)];
    expect(dayKeyRange(days)).toEqual({ startKey: '2026-08-03', endKey: '2026-08-09' });
  });

  it('is null for no days at all', () => {
    expect(dayKeyRange([])).toBeNull();
  });
});

describe('isKeyInRange', () => {
  it('includes both ends', () => {
    expect(isKeyInRange('2026-08-03', '2026-08-03', '2026-08-09')).toBe(true);
    expect(isKeyInRange('2026-08-09', '2026-08-03', '2026-08-09')).toBe(true);
  });

  it('excludes what falls outside', () => {
    expect(isKeyInRange('2026-08-02', '2026-08-03', '2026-08-09')).toBe(false);
    expect(isKeyInRange('2026-08-10', '2026-08-03', '2026-08-09')).toBe(false);
  });

  it('compares by date across a month boundary', () => {
    expect(isKeyInRange('2026-08-01', '2026-07-28', '2026-08-03')).toBe(true);
    expect(isKeyInRange('2026-09-01', '2026-07-28', '2026-08-03')).toBe(false);
  });
});

describe('selectTodayMealEntries', () => {
  const todayKey = '2026-08-11';

  it('is null when nothing has been loaded yet', () => {
    expect(selectTodayMealEntries([], null, null, todayKey)).toBeNull();
  });

  it('is null when the loaded window does not cover today', () => {
    const entries = [entry('2026-08-18', 'dinner')];
    expect(selectTodayMealEntries(entries, '2026-08-17', '2026-08-23', todayKey)).toBeNull();
  });

  it('is an empty array when today is loaded but nothing is planned', () => {
    const entries = [entry('2026-08-10', 'dinner'), entry('2026-08-12', 'dinner')];
    expect(selectTodayMealEntries(entries, '2026-08-10', '2026-08-16', todayKey)).toEqual([]);
  });

  it('returns only today\'s entries, ordered by slot', () => {
    const dinner = entry(todayKey, 'dinner');
    const breakfast = entry(todayKey, 'breakfast');
    const lunch = entry(todayKey, 'lunch');
    const otherDay = entry('2026-08-12', 'breakfast');
    const entries = [dinner, breakfast, otherDay, lunch];
    expect(selectTodayMealEntries(entries, '2026-08-10', '2026-08-16', todayKey)).toEqual([
      breakfast,
      lunch,
      dinner,
    ]);
  });

  it('includes today when it sits exactly on either edge of the range', () => {
    const meal = entry(todayKey, 'lunch');
    expect(selectTodayMealEntries([meal], todayKey, '2026-08-16', todayKey)).toEqual([meal]);
    expect(selectTodayMealEntries([meal], '2026-08-10', todayKey, todayKey)).toEqual([meal]);
  });
});

describe('describeWeekPlan', () => {
  it('says nothing is planned rather than "0 meals"', () => {
    expect(describeWeekPlan([])).toBe('Nothing planned yet');
  });

  it('counts entries, singular and plural', () => {
    expect(describeWeekPlan([entry('2026-08-05', 'dinner')])).toBe('1 meal planned');
    expect(describeWeekPlan([
      entry('2026-08-05', 'dinner'),
      entry('2026-08-06', 'dinner'),
    ])).toBe('2 meals planned');
  });

  // "Leftovers" is a plan. A count that quietly ignored it would tell the user
  // their week is emptier than it is.
  it('counts a free-text meal exactly like a recipe-backed one', () => {
    expect(describeWeekPlan([
      entry('2026-08-05', 'dinner', { recipeId: 'r1' }),
      entry('2026-08-06', 'dinner', { recipeId: null, title: 'Leftovers' }),
    ])).toBe('2 meals planned');
  });
});

describe('describeDinnerCoverage', () => {
  const week = ['2026-08-03', '2026-08-04', '2026-08-05', '2026-08-06', '2026-08-07', '2026-08-08', '2026-08-09'];

  it('counts nights with a dinner, not dinners', () => {
    expect(describeDinnerCoverage([
      entry('2026-08-05', 'dinner'),
      entry('2026-08-05', 'dinner', { title: 'Salad' }),
      entry('2026-08-06', 'dinner'),
      entry('2026-08-06', 'lunch'),
    ], week)).toBe('2 of 7 dinners');
  });

  it('says nothing for a week with no dinners planned', () => {
    expect(describeDinnerCoverage([entry('2026-08-05', 'lunch')], week)).toBeNull();
  });

  it('ignores a dinner outside the week', () => {
    expect(describeDinnerCoverage([entry('2026-08-12', 'dinner')], week)).toBeNull();
  });
});

describe('describeWeekRange', () => {
  const week = (y: number, m: number, d: number) =>
    Array.from({ length: 7 }, (_, i) => new Date(y, m, d + i));

  it('drops the repeated month inside one month', () => {
    expect(describeWeekRange(week(2026, 7, 3))).toBe('Aug 3–9');
  });

  it('names both months across a month boundary', () => {
    expect(describeWeekRange(week(2026, 6, 28))).toBe('Jul 28–Aug 3');
  });

  // The year is the one thing you can't read off the rest of the screen when a
  // week straddles New Year.
  it('adds the year only across a year boundary', () => {
    expect(describeWeekRange(week(2026, 11, 28))).toBe('Dec 28–Jan 3, 2027');
  });

  it('is empty for no days', () => {
    expect(describeWeekRange([])).toBe('');
  });

  it('does not depend on the order it is given', () => {
    const days = week(2026, 7, 3);
    expect(describeWeekRange([...days].reverse())).toBe('Aug 3–9');
  });
});

describe('mealPlanPurgeCutoffKey', () => {
  it('is the day key `days` before now', () => {
    expect(mealPlanPurgeCutoffKey(new Date(2026, 7, 8), 180)).toBe('2026-02-09');
  });

  it('defaults to the 180-day horizon', () => {
    expect(mealPlanPurgeCutoffKey(new Date(2026, 7, 8)))
      .toBe(mealPlanPurgeCutoffKey(new Date(2026, 7, 8), 180));
  });

  // Anchored to the calendar day, so it takes the same rows whenever in the day
  // the app happens to be opened — the rows it judges carry no time at all.
  it('ignores the time of day', () => {
    expect(mealPlanPurgeCutoffKey(new Date(2026, 7, 8, 0, 0, 1), 30))
      .toBe(mealPlanPurgeCutoffKey(new Date(2026, 7, 8, 23, 59, 59), 30));
  });
});

describe('describeAddedToList', () => {
  // Wednesday, so "days back" within the same Sunday-first week actually
  // lands on different days rather than rolling into the previous one.
  const now = new Date(2026, 7, 12);

  it('says today and yesterday', () => {
    expect(describeAddedToList(new Date(2026, 7, 12, 9).toISOString(), now))
      .toBe('Added today');
    expect(describeAddedToList(new Date(2026, 7, 11, 9).toISOString(), now))
      .toBe('Added yesterday');
  });

  it('names the weekday for anything else in the same week, including its first day', () => {
    expect(describeAddedToList(new Date(2026, 7, 10).toISOString(), now, 0))
      .toBe('Added Monday');
    expect(describeAddedToList(new Date(2026, 7, 9).toISOString(), now, 0))
      .toBe('Added Sunday');
  });

  it('respects weekStartsOn', () => {
    // Sunday Aug 9 2026: inside the Sun-Sat week `now` (Wed Aug 12) falls in
    // when weeks start Sunday, but it's the *last* day of the *previous*
    // Mon-Sun week when they start Monday — so the same instant reads as a
    // weekday name under one flag and a calendar date under the other.
    const sun = new Date(2026, 7, 9);
    expect(describeAddedToList(sun.toISOString(), now, 0)).toBe('Added Sunday');
    expect(describeAddedToList(sun.toISOString(), now, 1)).toBe('Added Aug 9');
  });

  it('falls back to a calendar date once it is out of the week, with a year suffix across one', () => {
    expect(describeAddedToList(new Date(2026, 7, 8).toISOString(), now, 0))
      .toBe('Added Aug 8');
    expect(describeAddedToList(new Date(2025, 11, 20).toISOString(), new Date(2026, 0, 5)))
      .toBe('Added Dec 20, 2025');
  });
});

describe('buildMealPlanEntry', () => {
  const ctx = { id: 'm1', title: 'Chili', sameDay: [], householdServings: 0, now: '2026-10-01T09:00:00.000Z' };

  it('builds the row planMeal writes, with every per-meal question left to its setting', () => {
    expect(buildMealPlanEntry({ date: '2026-10-05', slot: 'dinner', recipeId: 'r1', title: 'Chili' }, ctx)).toEqual({
      id: 'm1', date: '2026-10-05', slot: 'dinner', recipeId: 'r1', title: 'Chili', sortOrder: 1,
      createdAt: '2026-10-01T09:00:00.000Z', cookedAt: null, leftoverId: null, recipeChoices: [], recipeOverrides: [], recipeScale: 1,
      cookTask: null, shopTask: null, logMeal: null, calendarEventId: null,
    });
  });

  it('lands after what is already in the slot, and scales to the household', () => {
    const existing = buildMealPlanEntry({ date: '2026-10-05', slot: 'dinner', title: 'Soup' }, ctx);
    const next = buildMealPlanEntry(
      { date: '2026-10-05', slot: 'dinner', recipeId: 'r1', title: 'Chili' },
      { ...ctx, id: 'm2', sameDay: [existing], householdServings: 4, recipe: { servings: 2, servingsMax: null } },
    );
    expect(next.sortOrder).toBe(2);
    expect(next.recipeScale).toBe(2);
  });

  it('takes the setup it was planned with over the household and the defaults', () => {
    const overrides = [{ targetId: 'i1', replacement: 'Tofu', note: null }] as unknown as MealPlanEntry['recipeOverrides'];
    const built = buildMealPlanEntry(
      { date: '2026-10-05', slot: 'dinner', recipeId: 'r1', title: 'Chili', recipeScale: 3, recipeChoices: ['i2'], recipeOverrides: overrides },
      { ...ctx, householdServings: 4, recipe: { servings: 2, servingsMax: null } },
    );
    expect(built).toMatchObject({ recipeScale: 3, recipeChoices: ['i2'], recipeOverrides: overrides });
  });
});

describe('replacedMealEntry', () => {
  const withServings = (id: string, servings: number | null): Recipe => ({ ...recipe(id, id), servings });

  it('drops the old dish\'s choices and leftover, and keeps the per-meal task answers', () => {
    const e = entry('2026-03-02', 'dinner', { recipeId: 'a', recipeChoices: ['x'], leftoverId: 'l', cookTask: false });
    const out = replacedMealEntry(e, { recipeId: 'b', title: 'B' }, new Map([['b', withServings('b', null)]]), 0);
    expect(out).toMatchObject({ recipeId: 'b', title: 'B', recipeChoices: [], recipeOverrides: [], leftoverId: null, cookTask: false });
  });

  it('keeps the head count across recipes, and the factor for the same recipe', () => {
    const recipes = new Map([['a', withServings('a', 4)], ['b', withServings('b', 2)]]);
    const doubled = entry('2026-03-02', 'dinner', { recipeId: 'a', recipeScale: 2 });
    expect(replacedMealEntry(doubled, { recipeId: 'b', title: 'B' }, recipes, 0).recipeScale).toBe(4);
    expect(replacedMealEntry(doubled, { recipeId: 'a', title: 'A' }, recipes, 0).recipeScale).toBe(2);
    // As written names no head count, so the new recipe starts at the household's.
    const plain = entry('2026-03-02', 'dinner', { recipeId: 'a' });
    expect(replacedMealEntry(plain, { recipeId: 'b', title: 'B' }, recipes, 4).recipeScale).toBe(2);
  });
});

describe('withoutPastDays', () => {
  const drafts = ['2026-10-05', '2026-10-08', '2026-10-10', '2026-10-11'].map(date => ({ date }));

  it('drops the days before today from the week in progress', () => {
    const { kept, skipped } = withoutPastDays(drafts, '2026-10-10', '2026-10-11');
    expect(kept.map(d => d.date)).toEqual(['2026-10-10', '2026-10-11']);
    expect(skipped).toBe(2);
  });

  it('keeps every day of a week that is entirely past', () => {
    const { kept, skipped } = withoutPastDays(drafts, '2026-10-20', '2026-10-11');
    expect(kept).toHaveLength(4);
    expect(skipped).toBe(0);
  });
});

describe('copiedLabel', () => {
  it('names the meals left out, and only when there were some', () => {
    expect(copiedLabel('Copied 4 meals', 0)).toBe('Copied 4 meals');
    expect(copiedLabel('Copied 4 meals', 1)).toBe('Copied 4 meals, 1 on a day already past left out');
    expect(copiedLabel('Copied 4 meals', 3)).toBe('Copied 4 meals, 3 on days already past left out');
  });
});
