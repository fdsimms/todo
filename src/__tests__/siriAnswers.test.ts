import {
  addedTask,
  cookStepAnswer,
  ingredientAnswer,
  isOneDay,
  lastDoseAnswer,
  limitsAnswer,
  loggedUnits,
  mealAnswer,
  needsAppAnswer,
  nutrientAnswer,
  readSpokenWhen,
  settleName,
  spokenNutrient,
  useUpAnswer as speakUseUp,
} from '../utils/siriAnswers';

// A Wednesday morning.
const NOW = new Date(2026, 9, 14, 10, 0);
const RESET = '04:00';
const when = (phrase: string, now = NOW, clockNow = NOW) => readSpokenWhen(phrase, now, clockNow, RESET);

describe('readSpokenWhen', () => {
  it('reads days, times and repeats the way quick add does', () => {
    expect(when('Friday')!.dueDate.toDateString()).toBe(new Date(2026, 9, 16).toDateString());
    expect(when('tomorrow morning')).toMatchObject({ timeSegments: ['morning'] });
    expect(when('tomorrow at 3 PM')).toMatchObject({ explicitClockTime: { h: 15, m: 0 } });
    expect(when('every Monday')).toMatchObject({ recurrenceType: 'weekly', recurrenceDays: [1] });
  });

  it('reads a written date, which Siri may hand over for a spoken one', () => {
    expect(when('2026-11-05')!.dueDate.toDateString()).toBe(new Date(2026, 10, 5).toDateString());
  });

  it('reads nothing rather than part of a phrase', () => {
    expect(when('soonish')).toBeNull();
    expect(when('the day after the party tomorrow')).toBeNull();
    expect(when('')).toBeNull();
  });

  it('takes the day words from the logical day, past midnight included', () => {
    const lateNight = new Date(2026, 9, 15, 1, 0);
    expect(when('tomorrow', NOW, lateNight)!.dueDate.toDateString()).toBe(new Date(2026, 9, 15).toDateString());
  });
});

it('isOneDay takes a day with or without a time, and nothing else', () => {
  for (const phrase of ['Friday', 'tomorrow at 3 PM', 'tonight']) expect(isOneDay(when(phrase)!)).toBe(true);
  for (const phrase of ['every Monday', 'monday and thursday', 'by Friday']) expect(isOneDay(when(phrase)!)).toBe(false);
});

describe('settleName', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ id: `t${i}`, name: `Call person ${i}` }));

  it('asks for more of the name past what can be read aloud', () => {
    expect(settleName('call', rows, null, 'task')).toEqual({ reply: { say: '8 tasks match “call”. Say more of the name.' } });
  });

  it('asks which, with a label each, and takes the one chosen', () => {
    const found = settleName('call', rows.slice(0, 2), null, 'task');
    expect(found).toEqual({ reply: { say: 'Which task?', options: [{ id: 't0', label: 'Call person 0' }, { id: 't1', label: 'Call person 1' }] } });
    expect(settleName('call', rows, 't5', 'task')).toEqual({ row: rows[5] });
  });

  it('asks again when the one chosen has gone', () => {
    expect(settleName('call', rows.slice(0, 2), 'gone', 'task')).toHaveProperty('reply.options');
  });
});

describe('what is said', () => {
  const base = { project: null, schedule: null, reminderAt: null, now: NOW, use24Hour: false };

  it('says only what was set on a new task', () => {
    expect(addedTask('Buy stamps', base).say).toBe('Added “Buy stamps”.');
    expect(addedTask('Buy stamps', { ...base, project: 'Errands', schedule: when('tomorrow') }).say).toBe('Added “Buy stamps” to Errands for tomorrow.');
  });

  it('counts a target past its goal without the goal', () => {
    expect(loggedUnits('Drink water', 1, 9, null).say).toBe('Logged one for “Drink water”. That’s 9 so far.');
  });

  it('gives every reason a task needs the app a sentence', () => {
    const reasons = ['ask', 'timer', 'meal-log', 'pick', 'pick-meal', 'review-project', 'start-block', 'open-log', 'mission', 'slip', 'uncomplete', 'locked'] as const;
    for (const reason of reasons) expect(needsAppAnswer('Water plants', reason, null).say).toMatch(/“Water plants”.*\.$/);
    expect(needsAppAnswer('Water plants', 'locked', 'Friday, October 16').say).toContain('Its next day is Friday, October 16.');
  });

  it('dates a dose by how long ago it was, and never advises taking one', () => {
    const dose = (at: Date, nextOkAt: Date | null = null) =>
      lastDoseAnswer('Ibuprofen', { lastTakenAt: at.toISOString(), nextOkAt }, null, NOW, false).say;
    expect(dose(new Date(2026, 9, 14, 8, 0))).toBe('You last logged Ibuprofen today at 8:00 AM.');
    expect(dose(new Date(2026, 9, 13, 21, 0))).toBe('You last logged Ibuprofen yesterday at 9:00 PM.');
    expect(dose(new Date(2026, 8, 2, 21, 0))).toBe('You last logged Ibuprofen on September 2 at 9:00 PM.');
    expect(dose(new Date(2026, 9, 14, 8, 0), new Date(2026, 9, 15, 1, 0)))
      .toBe('You last logged Ibuprofen today at 8:00 AM. The next dose is within your limit at 1:00 AM on Thursday.');
  });

  it('reads the day’s meals by slot, and marks what is cooked', () => {
    const meals = [
      { slot: 'lunch' as const, cookedAt: NOW.toISOString(), title: 'Soup' },
      { slot: 'dinner' as const, cookedAt: null, title: 'Tacos' },
      { slot: 'dinner' as const, cookedAt: null, title: 'Rice' },
    ];
    expect(mealAnswer(meals, null, 'today').say).toBe('Lunch today is Soup, already cooked. Dinner today is Tacos and Rice.');
    expect(mealAnswer(meals, 'breakfast', 'today').say).toBe('Nothing is planned for breakfast today.');
    expect(mealAnswer([], null, 'tomorrow').say).toBe('No meals are planned for tomorrow.');
  });

  it('hears a nutrient by its label or by what people call it', () => {
    expect(spokenNutrient('sodium')).toBe('sodiumMg');
    expect(spokenNutrient('salt')).toBe('sodiumMg');
    expect(spokenNutrient('sugar')).toBe('sugarG');
    expect(spokenNutrient('fat')).toBe('fatG');
    expect(spokenNutrient('saturated fat')).toBe('satFatG');
    expect(spokenNutrient('carbs')).toBe('carbsG');
    expect(spokenNutrient('calories')).toBe('calorieKcal');
    expect(spokenNutrient('water')).toBe('waterMl');
    expect(spokenNutrient('moonlight')).toBeNull();
  });

  it('says what is left of a limit, and how far over it is', () => {
    const day = { totals: { sodiumMg: 2300, calorieKcal: 1840 }, targets: { sodiumMg: 2000, calorieKcal: 2000 }, limits: ['sodiumMg' as const] };
    expect(nutrientAnswer('sodiumMg', day).say).toBe('300mg over. You’ve logged 2,300 of 2,000mg sodium today.');
    expect(nutrientAnswer('calorieKcal', day).say).toBe('You’ve logged 1,840 of 2,000 cal today.');
    expect(nutrientAnswer('proteinG', day).say).toBe('Nothing is logged for protein today.');
    expect(limitsAnswer(day).say).toBe('Sodium: 300mg over.');
    expect(limitsAnswer({ ...day, limits: [] }).say).toBe('You’ve logged 1,840 of 2,000 cal today.');
  });

  it('reads out a few foods and counts the rest', () => {
    const food = (title: string, daysLeft: number | null) => ({ title, daysLeft });
    expect(speakUseUp([food('Milk', -2), food('Spinach', 0), food('Chili', 1), food('Yogurt', 3)]).say)
      .toBe('Milk is 2 days past its use-by day. Use Spinach by today. Use Chili by tomorrow. Use Yogurt within 3 days.');
    expect(speakUseUp(Array.from({ length: 6 }, (_, i) => food(`Food ${i}`, 0))).say).toMatch(/1 more is in the pantry\.$/);
  });

  it('places a cook, and gives an ingredient that is in the dish twice both amounts', () => {
    const steps = [{ text: 'Chop.' }, { text: 'Fry.' }];
    expect(cookStepAnswer({ rawIndex: -1, finished: false }, steps, 'Soup').say).toContain('gathering the ingredients for Soup');
    expect(cookStepAnswer({ rawIndex: 1, finished: false }, steps, 'Soup').say).toBe('Step 2 of 2. Fry.');
    expect(ingredientAnswer('flour', [{ name: 'Flour', quantity: '2 cups' }, { name: 'Bread flour', quantity: '' }]).say)
      .toBe('Flour: 2 cups. Bread flour has no amount in the recipe.');
  });
});
