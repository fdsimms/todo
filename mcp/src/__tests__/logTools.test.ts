/**
 * The recording writes against a real database, through the app's own stores
 * and builders: a recipe's lines read as the app reads them, a food estimate
 * previews before it is stored, and a symptom or medicine lands on the
 * spelling the log already uses rather than starting a second one.
 */
import { openShimDatabase, type ShimDatabase } from '../expoSqliteShim';
import { openReplica } from '../replica';
import { listFoodLog, listFoodLogByMeal } from '../tools';
import { useMedicationStore } from '../../../src/store/useMedicationStore';
import { atFrom, pastAtFrom, deleteMedicationLog, deleteSavedMeal, setSupplementNutrients, duplicateFoodEntry, listSavedMeals, logFood, markFoodDay, logRecipe, logMedication, logMood, logSavedMeal, logWater, moveFoodEntry, renameMedication, renameMoodTag, saveMeal, saveMealFromEntries, saveRecipe, patchRecipe, updateRecipe, setMedicationArchived, addMedication, removeMedication, setMedicationProfile, setMedicationLimit, setMedicationSupply, setNutritionTargets, updateFoodEntry, updateMedicationLog, updateMoodLog, setSymptomDetails } from '../logTools';
import { SETTINGS_SPEC } from '../settingsSpec';
import { updateSettings } from '../settingsTools';
import { HEALTH_SYNC_SETTING_KEYS } from '../../../src/db/syncTracking';

let mockRaw: ShimDatabase;

jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { openShimDatabase } = require('../expoSqliteShim');
  mockRaw = openShimDatabase(':memory:');
  return { openDatabaseSync: () => mockRaw };
});

let replica: ReturnType<typeof openReplica>;

beforeAll(() => {
  replica = openReplica(':memory:');
});

// The food log is read across every day by the logFood tests, so a glass of
// water the logWater tests left on another day would read as an entry the
// write under test had made.
beforeEach(() => {
  mockRaw.runSync('DELETE FROM food_logs');
  replica.refresh();
});

describe('saveRecipe', () => {
  it('reads each ingredient line, keeps alternatives as separate lines, and refuses a name already in the book', () => {
    const saved = saveRecipe(replica, {
      name: 'Salsa verde',
      cookbook: 'Weeknights',
      ingredients: [
        { text: '1 lb tomatillos, husked' },
        { text: '1 serrano pepper', alternativeGroup: 'chile' },
        { text: '1 jalapeño', alternativeGroup: 'chile' },
      ],
      steps: [{ text: 'Broil the tomatillos.' }, { text: 'Blend everything.' }],
      servings: 4,
      mealType: 'condiment',
      tags: ['mexican'],
    });
    expect(saved).toMatchObject({ name: 'Salsa verde', ingredientsRead: 3, ingredientsGiven: 3 });
    expect(saved.ingredients[0]).toMatchObject({ name: expect.stringMatching(/tomatillo/i), quantity: '1 lb' });
    expect(saved.steps).toHaveLength(2);
    expect(() => saveRecipe(replica, { name: 'salsa verde', cookbook: 'Weeknights' })).toThrow(/already/);
    // Another book may have its own.
    expect(saveRecipe(replica, { name: 'Salsa verde', cookbook: 'Summer' }).name).toBe('Salsa verde');
  });
});

describe('leaving an ingredient out of a recipe\'s nutrition', () => {
  let n = 0;
  const seed = () => saveRecipe(replica, {
    name: `Stock ${++n}`,
    ingredients: [{ text: '2 cups water' }, { text: '2 squares kombu' }],
  });
  const flagged = (detail: { ingredients: { name: string; notCountedInNutrition?: boolean }[] }) =>
    detail.ingredients.filter(i => i.notCountedInNutrition).map(i => i.name);

  it('sets it on a new line, flips it on an existing one, and shows it in the recipe', () => {
    const saved = saveRecipe(replica, {
      name: 'Broth for exclusion',
      ingredients: [{ text: '1 qt water' }, { text: '1 bay leaf', excludeFromNutrition: true }],
    });
    expect(flagged(saved)).toEqual(['bay leaf']);

    const stock = seed();
    expect(flagged(stock)).toEqual([]);
    const set = patchRecipe(replica, stock.id, [{ op: 'setIngredientNutrition', ingredient: 2, expect: 'kombu', excludeFromNutrition: true }]);
    expect(flagged(set)).toEqual(['squares kombu']);
    const cleared = patchRecipe(replica, stock.id, [{ op: 'setIngredientNutrition', ingredient: 2, expect: 'kombu', excludeFromNutrition: false }]);
    expect(flagged(cleared)).toEqual([]);
  });

  it('keeps a kept line\'s answer when a rewrite does not name it', () => {
    const stock = seed();
    patchRecipe(replica, stock.id, [{ op: 'setIngredientNutrition', ingredient: 2, excludeFromNutrition: true }]);
    const rewritten = updateRecipe(replica, stock.id, { ingredients: [{ text: '2 cups water' }, { text: '2 squares kombu' }] });
    expect(flagged(rewritten)).toEqual(['squares kombu']);
    const named = updateRecipe(replica, stock.id, { ingredients: [{ text: '2 cups water' }, { text: '2 squares kombu', excludeFromNutrition: false }] });
    expect(flagged(named)).toEqual([]);
  });

  it('needs a value for setIngredientNutrition', () => {
    const stock = seed();
    expect(() => patchRecipe(replica, stock.id, [{ op: 'setIngredientNutrition', ingredient: 2 }])).toThrow(/excludeFromNutrition or cookedInPan/);
  });
});

describe('a cooking oil cooked in a pan', () => {
  const panNote = (detail: { ingredients: { name: string; cookedInPan?: string }[] }) =>
    detail.ingredients.find(i => i.name === 'olive oil')?.cookedInPan;

  it('shows the share when the steps cook it, and lets patch_recipe answer either way', () => {
    const saved = saveRecipe(replica, {
      name: 'Pan onions',
      ingredients: [{ text: '2 tbsp olive oil' }, { text: '1 onion' }],
      steps: [{ text: 'Heat the oil in a skillet and cook the onion.' }],
    });
    expect(panNote(saved)).toMatch(/75%/);
    const off = patchRecipe(replica, saved.id, [{ op: 'setIngredientNutrition', ingredient: 1, expect: 'olive oil', cookedInPan: false }]);
    expect(panNote(off)).toBeUndefined();
    const on = patchRecipe(replica, saved.id, [{ op: 'setIngredientNutrition', ingredient: 1, expect: 'olive oil', cookedInPan: true }]);
    expect(panNote(on)).toMatch(/75%/);
  });

  it('says nothing for a dressing', () => {
    const saved = saveRecipe(replica, {
      name: 'Dressing',
      ingredients: [{ text: '2 tbsp olive oil' }, { text: '1 lemon' }],
      steps: [{ text: 'Whisk the oil into the lemon juice.' }],
    });
    expect(panNote(saved)).toBeUndefined();
  });
});

describe('logFood', () => {
  it('previews the figures as the app reads them and writes nothing until applied', () => {
    const preview = logFood(replica, { label: 'Burrito bowl', quantity: '1 bowl', amounts: { calorieKcal: 750, proteinG: 35, vibes: 3 } });
    expect(preview).toMatchObject({ applied: false, amounts: { calorieKcal: 750, proteinG: 35 }, ignored: ['vibes'] });
    expect(replica.foodLogEntries('2000-01-01', '2100-01-01')).toHaveLength(0);

    const logged = logFood(replica, { label: 'Burrito bowl', quantity: '1 bowl', amounts: { calorieKcal: 750 }, slot: 'lunch', apply: true });
    const [entry] = replica.foodLogEntries('2000-01-01', '2100-01-01');
    expect(entry).toMatchObject({ id: logged.id, label: 'Burrito bowl', slot: 'lunch', healthSampleIds: [] });
    expect(entry.nutrition.source).toBe('estimated');
    expect(logged.note).toMatch(/Apple Health/);
  });

  it('holds an entry back from Health when asked, and does not flag it for the phone to write', () => {
    const logged = logFood(replica, { label: 'Burger', amounts: { calorieKcal: 680 }, hold: true, apply: true });
    const entry = replica.foodLogEntries('2000-01-01', '2100-01-01').find(e => e.id === logged.id);
    expect(entry?.healthHeldUntil).toEqual(expect.any(String));
    expect(entry?.healthWritePending).toBeFalsy();
    expect(logged.note).toMatch(/held/);
    expect(logged.note).toMatch(/Do not say it is in Health/);
  });

  it('holds an entry by default, and writes it through the phone only when hold is false', () => {
    const held = logFood(replica, { label: 'Toast', amounts: { calorieKcal: 120 }, apply: true });
    const eaten = logFood(replica, { label: 'Soup', amounts: { calorieKcal: 200 }, hold: false, apply: true });
    const entries = replica.foodLogEntries('2000-01-01', '2100-01-01');
    const heldEntry = entries.find(e => e.id === held.id);
    const eatenEntry = entries.find(e => e.id === eaten.id);
    expect(heldEntry?.healthHeldUntil).toEqual(expect.any(String));
    expect(heldEntry?.healthWritePending).toBeFalsy();
    expect(eatenEntry?.healthHeldUntil).toBeFalsy();
    expect(eatenEntry?.healthWritePending).toBe(true);
    expect(eaten.note).toMatch(/next time the app is opened/);
  });

  it('keeps a breakdown on the entry, previews it, and says when a part was dropped', () => {
    const parts: { label: string; amounts: Record<string, number> }[] = [
      { label: 'Birch beer', amounts: { calorieKcal: 250, vibes: 1 } },
      { label: 'Soft pretzel', amounts: { calorieKcal: 300 } },
      { label: '   ', amounts: { calorieKcal: 5 } },
    ];
    const preview = logFood(replica, { label: 'Lunch', amounts: { calorieKcal: 550 }, breakdown: parts });
    expect(preview.breakdown).toEqual([
      { label: 'Birch beer', amounts: { calorieKcal: 250 } },
      { label: 'Soft pretzel', amounts: { calorieKcal: 300 } },
    ]);
    expect(preview.breakdownDropped).toBe(1);
    expect(replica.foodLogEntries('2000-01-01', '2100-01-01')).toHaveLength(0);

    const logged = logFood(replica, { label: 'Lunch', amounts: { calorieKcal: 550 }, breakdown: parts, apply: true });
    const entry = replica.foodLogEntries('2000-01-01', '2100-01-01').find(e => e.id === logged.id)!;
    expect(entry.nutrition.breakdown).toHaveLength(2);
    expect(entry.nutrition.source).toBe('estimated');
  });

  it('refuses a breakdown that does not add up to the total, on log and on update', () => {
    const off = [{ label: 'Birch beer', amounts: { calorieKcal: 250 } }, { label: 'Pretzel', amounts: { calorieKcal: 400 } }];
    expect(() => logFood(replica, { label: 'Lunch', amounts: { calorieKcal: 550 }, breakdown: off, apply: true }))
      .toThrow(/has to add up.*calorieKcal: the parts add up to 650 but the total is 550/);
    // A preview refuses too, so the person is never shown a split that is wrong.
    expect(() => logFood(replica, { label: 'Lunch', amounts: { calorieKcal: 550 }, breakdown: off })).toThrow(/has to add up/);
    expect(replica.foodLogEntries('2000-01-01', '2100-01-01')).toHaveLength(0);
    // Rounding is allowed for; a real gap is not.
    expect(logFood(replica, {
      label: 'Lunch', amounts: { calorieKcal: 550 }, apply: true,
      breakdown: [{ label: 'Birch beer', amounts: { calorieKcal: 250.4 } }, { label: 'Pretzel', amounts: { calorieKcal: 299.8 } }],
    }).applied).toBe(true);
    const logged = logFood(replica, { label: 'Tea', amounts: { calorieKcal: 10 }, apply: true });
    expect(() => updateFoodEntry(replica, logged.id!, { amounts: { calorieKcal: 900 }, breakdown: [{ label: 'Rice', amounts: { calorieKcal: 500 } }] }))
      .toThrow(/has to add up/);
    expect(() => updateFoodEntry(replica, logged.id!, { breakdown: [{ label: 'Rice', amounts: { calorieKcal: 10 } }] }))
      .toThrow(/give the amounts/);
  });

  it('logs with no breakdown key when none was given', () => {
    const logged = logFood(replica, { label: 'Tea', amounts: { calorieKcal: 2 }, apply: true });
    const entry = replica.foodLogEntries('2000-01-01', '2100-01-01').find(e => e.id === logged.id)!;
    expect('breakdown' in entry.nutrition).toBe(false);
    expect(logged.breakdownDropped).toBeUndefined();
  });

  it('takes a new breakdown with restated amounts on an estimated entry', () => {
    const logged = logFood(replica, { label: 'Lunch', amounts: { calorieKcal: 600 }, apply: true });
    updateFoodEntry(replica, logged.id!, {
      amounts: { calorieKcal: 900 },
      breakdown: [{ label: 'Rice', amounts: { calorieKcal: 900 } }],
    });
    const entry = replica.foodLogEntries('2000-01-01', '2100-01-01').find(e => e.id === logged.id)!;
    expect(entry.nutrition.breakdown).toEqual([{ label: 'Rice', amounts: { calorieKcal: 900 } }]);
  });

  it('refuses an entry with no figures', () => {
    expect(() => logFood(replica, { label: 'Tea', amounts: {} })).toThrow(/at least one amount/);
  });

  it('refuses a name longer than the reader keeps, rather than saving it cut short', () => {
    const long = 'Panera You Pick Two: half Caesar salad, half Toasted Caprese Focaccia, Asiago twists';
    expect(long.length).toBeGreaterThan(80);
    expect(() => logFood(replica, { label: long, amounts: { calorieKcal: 880 } })).toThrow(/80 characters at most, and the label is 84/);
    expect(() => logFood(replica, {
      label: 'Lunch', amounts: { calorieKcal: 880 },
      breakdown: [{ label: 'Twists', amounts: { calorieKcal: 210 } }, { label: long, amounts: { calorieKcal: 670 } }],
    })).toThrow(/breakdown line 2/);
    // Exactly at the limit is kept whole.
    const atLimit = 'x'.repeat(80);
    expect(logFood(replica, { label: atLimit, amounts: { calorieKcal: 1 } }).label).toBe(atLimit);

    const logged = logFood(replica, { label: 'Lunch', amounts: { calorieKcal: 600 }, apply: true });
    expect(() => updateFoodEntry(replica, logged.id!, { amounts: { calorieKcal: 600 }, breakdown: [{ label: long, amounts: { calorieKcal: 600 } }] }))
      .toThrow(/breakdown line 1/);
    expect(() => saveMeal(replica, { name: 'Panera', foods: [{ label: long, amounts: { calorieKcal: 880 } }] }))
      .toThrow(/Food 1: A food log name keeps 80/);
    expect(replica.foodLogEntries('2000-01-01', '2100-01-01').find(e => e.id === logged.id)!.nutrition.breakdown).toBeUndefined();
  });

  it('sends water to log_water rather than adding a row beside the day\'s water entry', () => {
    expect(() => logFood(replica, { label: 'Water', amounts: { waterMl: 250 }, apply: true })).toThrow(/log_water/);
    // A drink stating anything else is a food, not the day's water.
    expect(logFood(replica, { label: 'Juice', amounts: { waterMl: 200, calorieKcal: 90 } }).applied).toBe(false);
  });
});

describe('markFoodDay', () => {
  it('marks a day, says when nothing changed, and counts it again', () => {
    markFoodDay(replica, { day: '2026-09-02', fullyLogged: false });
    expect(replica.unloggedFoodDays()).toContain('2026-09-02');
    expect(markFoodDay(replica, { day: '2026-09-02', fullyLogged: false }).note).toMatch(/^No change/);
    markFoodDay(replica, { day: '2026-09-02', fullyLogged: true });
    expect(replica.unloggedFoodDays()).not.toContain('2026-09-02');
  });

  it('refuses a day still to come and one that is not a date', () => {
    expect(() => markFoodDay(replica, { day: '2099-01-01', fullyLogged: false })).toThrow(/future/);
    expect(() => markFoodDay(replica, { day: 'yesterday', fullyLogged: false })).toThrow();
  });
});

describe('logWater', () => {
  const dayEntries = (day: string) => replica.foodLogEntries(day, day);

  it('starts the day\'s water entry on the first glass and steps it on the next, reporting the day\'s total', () => {
    const first = logWater(replica, { ml: 250, at: '2026-09-02' });
    expect(first).toMatchObject({ day: '2026-09-02', added: '250 ml', dayTotal: '250 ml', dayTotalMl: 250 });
    expect(first.note).toMatch(/first water/);

    const second = logWater(replica, { ml: 500, at: '2026-09-02' });
    expect(second).toMatchObject({ id: first.id, dayTotal: '750 ml', dayTotalMl: 750 });
    expect(second.note).toMatch(/stepper/);
    // One row for the day, stating the whole volume, the way the stepper leaves it.
    const rows = dayEntries('2026-09-02');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ label: 'Water', quantity: '750 ml', healthSampleIds: [] });
    expect(rows[0].nutrition.amounts).toEqual({ waterMl: 750 });
  });

  it('takes fluid ounces, and answers in the unit the person counts water in', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { useSettingsStore } = require('../../../src/store/useSettingsStore') as typeof import('../../../src/store/useSettingsStore');
    useSettingsStore.getState().setWaterUnit('flOz');
    try {
      const glass = logWater(replica, { flOz: 8, at: '2026-09-03' });
      expect(glass).toMatchObject({ added: '8 fl oz', dayTotal: '8 fl oz' });
      expect(dayEntries('2026-09-03')[0].nutrition.amounts.waterMl).toBe(237);
    } finally {
      useSettingsStore.getState().setWaterUnit('ml');
    }
    expect(() => logWater(replica, { ml: 100, flOz: 4 })).toThrow(/one of the two/);
    expect(() => logWater(replica, {})).toThrow(/one of the two/);
    expect(() => logWater(replica, { ml: 0 })).toThrow(/positive/);
  });
});

// The phone moves a water target only for water written on that phone, and
// never for water that arrives by sync (src/utils/waterQuotaProgress.ts), so
// water logged here has to move it here.
describe('logWater and a daily water target', () => {
  const today = () => new Date();
  const waterTarget = () => replica.createTask({
    title: 'Drink water', dueDate: today().toISOString(),
    targetCount: 8, quotaPeriod: 'day', logHealthMetric: 'waterMl', logHealthAmount: 250,
  });
  const count = (id: string) => replica.tasks().find(t => t.id === id)!.progressCount;

  it('moves today\'s target by the glasses logged, and back down when the entry is deleted', () => {
    const task = waterTarget();
    try {
      const first = logWater(replica, { ml: 500 });
      expect(count(task.id)).toBe(2);
      logWater(replica, { ml: 100 });
      expect(count(task.id)).toBe(2); // 600 ml, still two whole glasses
      logWater(replica, { ml: 150 });
      expect(count(task.id)).toBe(3); // 750 ml crosses the third
      replica.deleteFoodEntry(first.id);
      expect(count(task.id)).toBe(0);
    } finally {
      replica.deleteTask(task.id);
    }
  });

  it('leaves the target alone for water logged on another day', () => {
    const task = waterTarget();
    try {
      logWater(replica, { ml: 500, at: '2026-09-02' });
      expect(count(task.id)).toBe(0);
    } finally {
      replica.deleteTask(task.id);
    }
  });
});

describe('logMood', () => {
  it('uses the spellings already in the log, and leaves an unrated check-in unrated', () => {
    logMood(replica, { mood: 2, symptoms: [{ name: 'Headache', severity: 3 }], contextTags: ['Poor sleep'] });
    const second = logMood(replica, { symptoms: [{ name: 'headache' }], contextTags: ['poor sleep'] });
    expect(second.mood).toBeUndefined();
    expect(second.symptoms).toEqual([{ name: 'Headache', severity: 2 }]);
    expect(second.contextTags).toEqual(['Poor sleep']);
  });

  it('stores a 1 to 10 rating with the severity it falls in, and lets a correction change it', () => {
    const made = logMood(replica, { mood: 3, symptoms: [{ name: 'Brain fog', rating: 5 }, { name: 'Fatigue', rating: 9, severity: 1 }] });
    // The rating wins over a severity given beside it.
    expect(made.symptoms).toEqual([
      { name: 'Brain fog', severity: 2, rating: 5 },
      { name: 'Fatigue', severity: 3, rating: 9 },
    ]);
    const fixed = updateMoodLog(replica, made.id, { symptoms: [{ name: 'brain fog', rating: 2 }] });
    expect(fixed.symptoms).toEqual([{ name: 'Brain fog', severity: 1, rating: 2 }]);
  });

  it('refuses a rating outside 1 to 10, naming how to say none', () => {
    expect(() => logMood(replica, { symptoms: [{ name: 'Brain fog', rating: 0 }] })).toThrow(/leave the symptom out/);
    expect(() => logMood(replica, { symptoms: [{ name: 'Brain fog', rating: 11 }] })).toThrow(/1 to 10/);
  });

  it('records the change since the last check-in beside the rating, and lets it be corrected', () => {
    const made = logMood(replica, { mood: 3, change: 'better' });
    expect(made.mood).toBe(3);
    expect(made.change).toBe('better');
    expect(updateMoodLog(replica, made.id, { change: 'worse' }).change).toBe('worse');
    expect(updateMoodLog(replica, made.id, { change: null }).change).toBeUndefined();
  });

  it('refuses to clear the only thing on a check-in', () => {
    const made = logMood(replica, { note: 'Long day' });
    expect(() => updateMoodLog(replica, made.id, { note: null })).toThrow(/empty/);
  });

  it('refuses a rating off the scale and an empty check-in', () => {
    expect(() => logMood(replica, { mood: 7 })).toThrow(/1 \(low\) to 5/);
    expect(() => logMood(replica, {})).toThrow(/needs/);
  });
});

describe('logMedication', () => {
  it('matches the existing spelling, keeps amount and unit together, and backdates to the day named', () => {
    logMedication(replica, { name: 'Ibuprofen', amount: 400, unit: 'mg' });
    const dose = logMedication(replica, { name: 'ibuprofen', amount: 200, unit: 'mg', asNeeded: true, at: '2026-09-01' });
    expect(dose.summary).toMatch(/^Ibuprofen/);
    expect(dose.day).toBe('2026-09-01');
    expect(() => logMedication(replica, { name: 'Ibuprofen', amount: 200 })).toThrow(/together/);
  });
});

describe('a dose of a supplement with a panel', () => {
  const panel = { servingAmount: 2, servingUnit: 'tablet', amounts: { magnesiumMg: 100, vitaminDMcg: 25 } };
  const entries = () => replica.foodLogEntries('2000-01-01', '2100-01-01');

  afterEach(() => useMedicationStore.getState().setSupplementPanel('Multivitamin', null));

  it('adds its nutrients to the food log, flagged for the phone to write to Health', () => {
    useMedicationStore.getState().setSupplementPanel('Multivitamin', panel);
    logMedication(replica, { name: 'Multivitamin', amount: 1, unit: 'tablet' });
    expect(entries()).toHaveLength(1);
    expect(entries()[0]).toMatchObject({ label: 'Multivitamin', slot: null, healthWritePending: true });
    expect(entries()[0].nutrition.amounts).toEqual({ magnesiumMg: 50, vitaminDMcg: 12.5 });
  });

  it('takes the entry away with the dose, unless the phone has already written it to Health', () => {
    useMedicationStore.getState().setSupplementPanel('Multivitamin', panel);
    const dose = logMedication(replica, { name: 'Multivitamin', amount: 2, unit: 'tablet' });
    deleteMedicationLog(replica, dose.id);
    expect(entries()).toHaveLength(0);

    const kept = logMedication(replica, { name: 'Multivitamin', amount: 2, unit: 'tablet' });
    mockRaw.runSync('UPDATE food_logs SET health_sample_ids = ?', ['["sample-1"]']);
    replica.refresh();
    deleteMedicationLog(replica, kept.id);
    expect(entries()).toHaveLength(1);
  });

  it('writes nothing for a medicine with no panel', () => {
    logMedication(replica, { name: 'Ibuprofen', amount: 200, unit: 'mg' });
    expect(entries()).toHaveLength(0);
  });
});

describe('atFrom', () => {
  it('reads a bare date as noon that day', () => {
    const at = atFrom('2026-09-01')!;
    expect([at.getDate(), at.getHours()]).toEqual([1, 12]);
    expect(atFrom(undefined)).toBeUndefined();
    expect(() => atFrom('soon')).toThrow();
  });
});

describe('pastAtFrom', () => {
  const now = new Date(2026, 10, 4, 9, 0);

  it('reads a bare earlier date as noon that day, and a bare date for today as now', () => {
    expect(pastAtFrom('2026-11-03', now)).toEqual(new Date(2026, 10, 3, 12));
    // Today's noon is still ahead at 9:00; asking for today is not asking for the future.
    expect(pastAtFrom('2026-11-04', now)).toBe(now);
  });

  it('keeps an explicit time that has passed', () => {
    expect(pastAtFrom('2026-11-04T08:00:00', now)).toEqual(new Date(2026, 10, 4, 8));
  });

  it('refuses a later day and a later time today, naming the input', () => {
    expect(() => pastAtFrom('2026-11-05', now)).toThrow(/"2026-11-05" is in the future/);
    expect(() => pastAtFrom('2026-11-04T15:00:00', now)).toThrow(/in the future/);
  });

  it('refuses text that is not a date', () => {
    expect(() => pastAtFrom('yesterday', now)).toThrow(/not a date/);
  });
});

describe('archive_medication and rename_mood_tag', () => {
  it('archives a medicine by the log\'s spelling and brings it back', () => {
    logMedication(replica, { name: 'Ibuprofen' });
    expect(setMedicationArchived(replica, 'ibuprofen', true)).toEqual({ medicine: 'Ibuprofen', archived: true });
    expect(setMedicationArchived(replica, 'Ibuprofen', false).archived).toBe(false);
    expect(() => setMedicationArchived(replica, 'Nothing', true)).toThrow(/No medicine called/);
  });

  it('renames a medicine, fills a strength, and combines into an existing one', () => {
    logMedication(replica, { name: 'Naproxen 200' });
    logMedication(replica, { name: 'Naproxen', amount: 400, unit: 'mg' });
    const out = renameMedication(replica, 'naproxen 200', 'naproxen', { amount: 200, unit: 'mg' });
    expect(out).toEqual({ from: 'Naproxen 200', to: 'naproxen', doses: 1 });
    const doses = replica.medicationLogs('2000-01-01', '2100-01-01').filter(l => l.name === 'Naproxen');
    expect(doses.map(l => l.amount).sort()).toEqual([200, 400]);
    expect(() => renameMedication(replica, 'Nothing', 'X')).toThrow(/No medicine called/);
    expect(() => renameMedication(replica, 'Naproxen', 'X', { amount: 5 })).toThrow(/together/);
  });

  it('renames a context tag on every check-in that has it', () => {
    logMood(replica, { mood: 3, contextTags: ['Wrok'] });
    logMood(replica, { mood: 4, contextTags: ['wrok', 'Gym'] });
    expect(renameMoodTag(replica, 'wrok', 'Work').checkIns).toBe(2);
    expect(() => renameMoodTag(replica, 'wrok', 'Work')).toThrow(/No check-in has the tag/);
  });
});

describe('setSymptomDetails', () => {
  it('stores a start date, note and doctor day under the log\'s spelling, and keeps what is not passed', () => {
    logMood(replica, { mood: 3, symptoms: [{ name: 'Foot pain', severity: 1 }] });
    const first = setSymptomDetails(replica, { name: 'foot pain', startedOn: '2030-01-01', note: 'Left foot' });
    expect(first.details).toMatchObject({ name: 'Foot pain', startedOn: '2030-01-01', note: 'Left foot' });
    const second = setSymptomDetails(replica, { name: 'FOOT PAIN', seeDoctorBy: '2030-01-10' });
    expect(second.details).toMatchObject({ startedOn: '2030-01-01', note: 'Left foot', seeDoctorBy: '2030-01-10' });
    expect(setSymptomDetails(replica, { name: 'Foot pain', seeDoctorBy: null }).details?.seeDoctorBy).toBeUndefined();
    expect(setSymptomDetails(replica, { name: 'Foot pain', resolvedOn: '2030-01-05' }).details?.resolvedOn).toBe('2030-01-05');
  });

  it('refuses a symptom no check-in has, an empty call and a bad date', () => {
    logMood(replica, { mood: 3, symptoms: [{ name: 'Foot pain', severity: 1 }] });
    expect(() => setSymptomDetails(replica, { name: 'Nope', note: 'x' })).toThrow(/No check-in has the symptom/);
    expect(() => setSymptomDetails(replica, { name: 'Foot pain' })).toThrow();
    expect(() => setSymptomDetails(replica, { name: 'Foot pain', startedOn: '01/02/2030' })).toThrow(/YYYY-MM-DD/);
  });

});

describe('while the phone is not sending its health logs', () => {
  /** The settings held back with them, stamps included: a save of the same value still replaces the phone's. */
  const heldBack = () => mockRaw.getAllSync(
    `SELECT key, value, updated_at FROM settings WHERE key IN (${HEALTH_SYNC_SETTING_KEYS.map(() => '?').join(', ')}) ORDER BY key`,
    [...HEALTH_SYNC_SETTING_KEYS],
  );
  const sharing = (healthLogs: boolean) => mockRaw.runSync(
    "INSERT OR REPLACE INTO settings (key, value) VALUES ('syncServerSharing:p1', ?)", [JSON.stringify({ healthLogs, journal: false })],
  );

  const clear = () => {
    mockRaw.runSync('DELETE FROM medication_logs');
    for (const key of [...HEALTH_SYNC_SETTING_KEYS, 'syncServerSharing:p1']) mockRaw.runSync('DELETE FROM settings WHERE key = ?', [key]);
    replica.refresh();
  };

  beforeEach(() => {
    clear();
    logMood(replica, { mood: 3, symptoms: [{ name: 'Foot pain', severity: 1 }] });
    setSymptomDetails(replica, { name: 'Foot pain', note: 'Left foot' });
    logMedication(replica, { name: 'Advil', at: '2030-03-10T09:00:00' });
    setMedicationLimit(replica, { name: 'Advil', minHours: 4 });
    addMedication(replica, 'Zinc');
    logMedication(replica, { name: 'Iron', at: '2030-03-10T09:00:00' });
    setMedicationArchived(replica, 'Iron', true);
    setNutritionTargets(replica, { fiberG: 30 });
    sharing(false);
  });
  afterAll(clear);

  // Each saves a whole setting, and the copy here may be an old one.
  const SAVES: [string, () => unknown][] = [
    ['set_symptom_details', () => setSymptomDetails(replica, { name: 'Foot pain', note: 'Right foot' })],
    ['set_nutrition_targets', () => setNutritionTargets(replica, { proteinG: 90 })],
    ['set_medication_limit', () => setMedicationLimit(replica, { name: 'Advil', minHours: 6 })],
    ['set_medication_limit, clearing it', () => setMedicationLimit(replica, { name: 'Advil', clear: true })],
    ['set_medication_supply', () => setMedicationSupply(replica, { name: 'Advil', count: 30 })],
    ['set_medication_profile', () => setMedicationProfile(replica, { name: 'Advil', asNeeded: true })],
    ['set_supplement_nutrients', () => setSupplementNutrients(replica, { name: 'Zinc', servingAmount: 1, servingUnit: 'tablet', amounts: { zincMg: 15 } })],
    ['set_supplement_nutrients, clearing them', () => setSupplementNutrients(replica, { name: 'Zinc', clear: true })],
    ['add_medication', () => addMedication(replica, 'Magnesium')],
    ['archive_medication', () => setMedicationArchived(replica, 'Advil', true)],
    ['archive_medication, bringing one back', () => setMedicationArchived(replica, 'Iron', false)],
    ['delete_medication', () => removeMedication(replica, 'Zinc')],
    ['rename_medication', () => renameMedication(replica, 'Advil', 'Ibuprofen')],
    ...Object.keys(SETTINGS_SPEC).filter(k => HEALTH_SYNC_SETTING_KEYS.includes(k))
      .map((k): [string, () => unknown] => [`update_settings with ${k}`, () => updateSettings(replica, { weekStartsOn: 1, [k]: replica.settingValues()[k] })]),
  ];

  it.each(SAVES)('%s is refused, and saves nothing', (_name, save) => {
    const before = heldBack();
    expect(before.length).toBeGreaterThanOrEqual(5);
    expect(save).toThrow(/Include health logs is off on the phone, so .* The person can change them /);
    expect(heldBack()).toEqual(before);
    sharing(true);
    expect(save).not.toThrow();
  });

  it('settings that travel anyway can still be changed', () => {
    expect(updateSettings(replica, { weekStartsOn: 1 }).changed).toEqual([expect.objectContaining({ setting: 'weekStartsOn', to: 1 })]);
  });

  it('a dose is still recorded, corrected and deleted, and leaves the lists of names alone', () => {
    const before = heldBack();
    const dose = logMedication(replica, { name: 'Iron', at: '2030-03-11T09:00:00' });
    updateMedicationLog(replica, dose.id, { name: 'Magnesium' });
    deleteMedicationLog(replica, dose.id);
    expect(replica.medicationLogs('2030-03-11', '2030-03-11')).toEqual([]);
    updateMedicationLog(replica, logMedication(replica, { name: 'Advil', at: '2030-03-12T09:00:00' }).id, { name: 'Iron' });
    expect(heldBack()).toEqual(before);

    // Sent again, so the lists are the phone's own and follow the doses as they do there.
    sharing(true);
    logMedication(replica, { name: 'Iron', at: '2030-03-13T09:00:00' });
    expect(heldBack()).not.toEqual(before);
  });
});

describe('moving, copying and saving food', () => {
  const all = () => replica.foodLogEntries('2000-01-01', '2100-01-01');

  it('moves an entry to another day as a new row, and refuses one already in Apple Health', () => {
    const logged = logFood(replica, { label: 'Soup', amounts: { calorieKcal: 300 }, at: '2030-03-10', apply: true });
    const out = moveFoodEntry(replica, logged.id!, '2030-03-09');
    expect(out).toMatchObject({ fromDay: '2030-03-10', moved: { day: '2030-03-09', label: 'Soup' } });
    expect(all().map(e => e.id)).toEqual([out.moved.id]);
    // Still held back from Apple Health, as the app keeps it: moving it isn't the person's go-ahead.
    expect(all()[0].healthHeldUntil).toBeTruthy();
    expect(all()[0].healthWritePending).toBe(false);

    mockRaw.runSync(`UPDATE food_logs SET health_sample_ids = '["s1"]' WHERE id = ?`, [out.moved.id]);
    replica.refresh();
    expect(() => moveFoodEntry(replica, out.moved.id, '2030-03-11')).toThrow(/Apple Health/);
  });

  it('copies an entry and leaves the original, but not water', () => {
    const logged = logFood(replica, { label: 'Oats', amounts: { calorieKcal: 200 }, at: '2030-03-10', apply: true });
    duplicateFoodEntry(replica, logged.id!, '2030-03-11');
    expect(all().map(e => e.dayKey).sort()).toEqual(['2030-03-10', '2030-03-11']);
    const water = logWater(replica, { ml: 250, at: '2030-03-10' });
    expect(() => duplicateFoodEntry(replica, water.id, '2030-03-11')).toThrow(/log_water/);
  });

  it('saves entries as a meal and logs it again in one go', () => {
    const a = logFood(replica, { label: 'Toast', amounts: { calorieKcal: 150 }, at: '2030-03-10', apply: true });
    const b = logFood(replica, { label: 'Eggs', amounts: { calorieKcal: 140 }, at: '2030-03-10', apply: true });
    const { saved } = saveMealFromEntries(replica, 'Usual breakfast', [a.id!, b.id!]);
    expect(listSavedMeals(replica).meals.find(m => m.id === saved.id)?.foods.map(f => f.label)).toEqual(['Toast', 'Eggs']);
    const { logged } = logSavedMeal(replica, saved.id, 'breakfast', '2030-03-12');
    expect(logged.map(e => [e.label, e.day, e.slot])).toEqual([['Toast', '2030-03-12', 'breakfast'], ['Eggs', '2030-03-12', 'breakfast']]);
    deleteSavedMeal(replica, saved.id);
    expect(listSavedMeals(replica).meals.find(m => m.id === saved.id)).toBeUndefined();
  });

  it('saves foods as options of an either/or, and logs only the one that was had', () => {
    const { saved } = saveMeal(replica, {
      name: 'Bouillon broth',
      foods: [
        { label: 'Better Than Bouillon', quantity: '1 serving', amounts: { calorieKcal: 5 }, choice: 'Broth' },
        { label: 'Chicken stock', quantity: '1 cup', amounts: { calorieKcal: 10 }, choice: 'Broth' },
        { label: 'Oats', quantity: '1 serving', amounts: { calorieKcal: 150 } },
      ],
    });
    expect(saved.foods.map(f => [f.label, f.choice])).toEqual([['Better Than Bouillon', 'Broth'], ['Chicken stock', 'Broth'], ['Oats', undefined]]);
    expect(listSavedMeals(replica).meals.find(m => m.id === saved.id)?.foods.map(f => f.choice)).toEqual(['Broth', 'Broth', undefined]);

    // Never defaulted: the refusal names the choice and its options.
    expect(() => logSavedMeal(replica, saved.id, 'breakfast', '2030-03-12')).toThrow(/Broth: say which one was had \(Better Than Bouillon, Chicken stock\)/);
    expect(() => logSavedMeal(replica, saved.id, 'breakfast', '2030-03-12', { Broth: 'water' })).toThrow(/no option called "water"/);

    const { logged } = logSavedMeal(replica, saved.id, 'breakfast', '2030-03-12', { broth: 'Chicken stock' });
    expect(logged.map(e => e.label)).toEqual(['Chicken stock', 'Oats']);
  });

  it('saves foods as a meal without logging them, and logs each catalog food at its panel as it is now', () => {
    const [base] = replica.addToPantry(['Broth base']).map(x => x.item);
    const perTsp = (sodiumMg: number) => ({
      basis: 'perServing' as const, servingGrams: 6, servingText: '1 tsp (6 g)', amounts: { calorieKcal: 5, sodiumMg },
      portions: [{ amount: 1, label: 'tsp', grams: 6 }], source: 'manual' as const, sourceId: null, recordedAt: '2030-01-01T00:00:00.000Z',
    });
    replica.setNutritionPanel(base.id, null, perTsp(600));
    const { saved } = saveMeal(replica, {
      name: 'Broth mug',
      foods: [{ item: 'Broth base', quantity: '2 tsp', extra: { waterMl: 240 } }],
    });
    expect(saved.foods[0]).toMatchObject({ label: 'Broth base', quantity: '2 tsp', amounts: { calorieKcal: 10, sodiumMg: 1200, waterMl: 240 } });

    // The label is corrected afterwards: the meal follows it, and keeps its water.
    replica.setNutritionPanel(base.id, null, perTsp(700));
    expect(listSavedMeals(replica).meals.find(m => m.id === saved.id)?.total).toMatchObject({ sodiumMg: 1400, waterMl: 240 });
    const { logged } = logSavedMeal(replica, saved.id, null, '2030-03-12');
    expect(all().find(e => e.id === logged[0].id)?.nutrition.amounts).toMatchObject({ sodiumMg: 1400, waterMl: 240 });

    // Replacing its foods keeps the meal, and its name.
    const changed = saveMeal(replica, { id: saved.id, foods: [{ item: 'Broth base', quantity: '1 tsp' }] }).saved;
    expect(changed).toMatchObject({ id: saved.id, name: 'Broth mug', created: false });
    expect(changed.total).toMatchObject({ sodiumMg: 700 });
    deleteSavedMeal(replica, saved.id);
  });

  it('refuses a food it could not measure or would log as the day\'s water, saying why', () => {
    const [plain] = replica.addToPantry(['Plain thing']).map(x => x.item);
    replica.setNutritionPanel(plain.id, null, {
      basis: 'perServing', servingGrams: null, servingText: '1 piece', amounts: { calorieKcal: 50 },
      portions: [], source: 'manual', sourceId: null, recordedAt: '2030-01-01T00:00:00.000Z',
    });
    expect(() => saveMeal(replica, { name: 'X', foods: [{ item: 'Plain thing', quantity: '200 g' }] })).toThrow(/Food 1: "200 g" can't be measured/);
    expect(() => saveMeal(replica, { name: 'X', foods: [{ label: 'Water', amounts: { waterMl: 240 } }] })).toThrow(/extra/);
    expect(() => saveMeal(replica, { name: 'X', foods: [{ label: 'Toast', amounts: { vibes: 3 } }] })).toThrow(/not a nutrient/);
    // A described food keeps the figures it was given.
    const { saved } = saveMeal(replica, { name: 'Toast', foods: [{ label: 'Toast', quantity: '2 slices', amounts: { calorieKcal: 150 } }] });
    expect(saved.total).toEqual({ calorieKcal: 150 });
    expect(listSavedMeals(replica).meals.find(m => m.id === saved.id)?.foods[0]).toMatchObject({ figures: 'as saved' });
    deleteSavedMeal(replica, saved.id);
  });

  it('sets and clears targets within the Settings range', () => {
    expect(setNutritionTargets(replica, { proteinG: 120, waterMl: 2500 }).targets).toMatchObject({ proteinG: 120, waterMl: 2500 });
    expect(setNutritionTargets(replica, { proteinG: null }).targets.proteinG).toBeUndefined();
    expect(() => setNutritionTargets(replica, { calorieKcal: 90000 })).toThrow(/from 0 to 6000/);
    expect(() => setNutritionTargets(replica, { vibes: 3 })).toThrow(/not a nutrient/);
  });
});

describe('changing the amount of a measured food entry', () => {
  const choc: import('../../../src/types').FoodNutrition = {
    basis: 'per100g', servingGrams: null, servingText: null,
    amounts: { calorieKcal: 500, proteinG: 10, fatG: 30 },
    source: 'fdc', sourceId: '1', portions: [], recordedAt: '2026-01-01T00:00:00.000Z',
  };
  const all = () => replica.foodLogEntries('2000-01-01', '2100-01-01');

  /** An entry measured at `grams` against a database record it kept, as a lookup in the app logs one. */
  function logMeasured(grams: number, extra: Partial<import('../../../src/types').FoodLogEntry> = {}) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const db = require('../../../src/db/database') as typeof import('../../../src/db/database');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { scalePanelToAmount } = require('../../../src/utils/foodLog') as typeof import('../../../src/utils/foodLog');
    const helping = scalePanelToAmount(choc, `${grams} g`, null)!;
    const entry = {
      id: `measured-${Math.random().toString(36).slice(2)}`, dayKey: '2030-03-10', atISO: '2030-03-10T12:00:00.000Z', slot: null,
      label: 'FILLED milk chocolate bar, TONY\'S CHOCOLONELY', recipeId: null, itemId: null, productId: null, mealPlanEntryId: null,
      quantity: `${grams} g`, grams, nutrition: helping.nutrition, sourcePanel: choc, healthSampleIds: [], sortOrder: 0,
      createdAt: '2030-03-10T12:00:00.000Z', ...extra,
    } as import('../../../src/types').FoodLogEntry;
    db.dbInsertFoodLogEntry(entry);
    replica.refresh();
    return entry;
  }

  it('re-measures a measured entry from its record when grams change: 10 g to 23 g is 2.3 times the nutrients', () => {
    const entry = logMeasured(10);
    const out = updateFoodEntry(replica, entry.id, { grams: 23 });
    expect(out).toMatchObject({ quantity: '23 g', grams: 23, calorieKcal: 115 });
    const saved = all().find(e => e.id === entry.id)!;
    expect(saved.nutrition.amounts).toEqual({ calorieKcal: 115, proteinG: 2.3, fatG: 6.9 });
    expect(entry.nutrition.amounts).toEqual({ calorieKcal: 50, proteinG: 1, fatG: 3 });
    // Still re-measurable afterwards, and still the database's own record.
    expect(saved.sourcePanel).toMatchObject({ source: 'fdc' });
    expect(saved.id).toBe(entry.id);
  });

  it('takes quantity as the amount on a measured entry, and refuses grams together with amounts or quantity', () => {
    const entry = logMeasured(10);
    expect(updateFoodEntry(replica, entry.id, { quantity: '40 g' })).toMatchObject({ grams: 40, calorieKcal: 200 });
    expect(() => updateFoodEntry(replica, entry.id, { grams: 5, quantity: '6 g' })).toThrow(/grams or as quantity/);
    expect(() => updateFoodEntry(replica, entry.id, { grams: 5, amounts: { calorieKcal: 1 } })).toThrow(/not both/);
    expect(() => updateFoodEntry(replica, entry.id, { amounts: { calorieKcal: 1 } })).toThrow(/measured/);
    expect(() => updateFoodEntry(replica, entry.id, { grams: 0 })).toThrow(/positive/);
    expect(() => updateFoodEntry(replica, entry.id, { quantity: 'a handful' })).toThrow(/cannot be measured/);
  });

  it('refuses an entry already in Apple Health, and one with no record to measure against', () => {
    const synced = logMeasured(10, { healthSampleIds: ['s1'] });
    expect(() => updateFoodEntry(replica, synced.id, { grams: 23 })).toThrow(/Apple Health/);
    const bare = logMeasured(10, { sourcePanel: null });
    expect(() => updateFoodEntry(replica, bare.id, { grams: 23 })).toThrow(/no food record/);
  });

  it('drops an estimate\'s breakdown when its figures are restated, since the lines no longer add up', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const db = require('../../../src/db/database') as typeof import('../../../src/db/database');
    const logged = logFood(replica, { label: 'Lunch', quantity: '1 plate', amounts: { calorieKcal: 600 }, apply: true });
    const row = all().find(e => e.id === logged.id)!;
    db.dbUpdateFoodLogEntry({
      ...row,
      nutrition: { ...row.nutrition, breakdown: [{ label: 'Rice', amounts: { calorieKcal: 600 } }] },
    });
    replica.refresh();
    // A new amount text alone leaves the figures, and so the lines, as they were.
    updateFoodEntry(replica, row.id, { quantity: '1 big plate' });
    expect(all().find(e => e.id === row.id)!.nutrition.breakdown).toHaveLength(1);
    updateFoodEntry(replica, row.id, { amounts: { calorieKcal: 900 } });
    expect(all().find(e => e.id === row.id)!.nutrition.breakdown).toBeUndefined();
  });

  it('leaves estimated entries as they were: quantity and amounts still restate, grams is refused', () => {
    const logged = logFood(replica, { label: 'Burrito', quantity: '1', amounts: { calorieKcal: 600 }, at: '2030-03-10', apply: true });
    expect(updateFoodEntry(replica, logged.id!, { quantity: '2', amounts: { calorieKcal: 1200 } })).toEqual(
      { id: logged.id, day: '2030-03-10', label: 'Burrito', quantity: '2', slot: undefined },
    );
    expect(() => updateFoodEntry(replica, logged.id!, { grams: 200 })).toThrow(/estimated entry has none/);
    expect(all().find(e => e.id === logged.id)!.nutrition.amounts.calorieKcal).toBe(1200);
  });

  it('measures an entry linked to a catalog item against that item\'s panel', () => {
    const added = replica.addGroceryItem('Dark chocolate');
    mockRaw.runSync('UPDATE grocery_items SET nutrition = ? WHERE id = ?', [JSON.stringify(choc), (added as { item: { id: string } }).item.id]);
    replica.refresh();
    const entry = logMeasured(10, { itemId: (added as { item: { id: string } }).item.id, sourcePanel: null, label: 'Dark chocolate' });
    expect(updateFoodEntry(replica, entry.id, { grams: 23 })).toMatchObject({ grams: 23, calorieKcal: 115 });
    expect(all().find(e => e.id === entry.id)!.sourcePanel).toBeNull();
  });

  it('copies a measured entry at a new amount, scaled from the record, and leaves the original', () => {
    const entry = logMeasured(10);
    const out = duplicateFoodEntry(replica, entry.id, '2030-03-11', { grams: 23 });
    expect(out.logged).toMatchObject({ day: '2030-03-11', quantity: '23 g', grams: 23, calorieKcal: 115 });
    const rows = all();
    expect(rows).toHaveLength(2);
    expect(rows.find(e => e.id === entry.id)!.nutrition.amounts.calorieKcal).toBe(50);
    const copy = rows.find(e => e.id === out.logged.id)!;
    expect(copy.nutrition.amounts).toEqual({ calorieKcal: 115, proteinG: 2.3, fatG: 6.9 });
    expect(copy.sourcePanel).toMatchObject({ source: 'fdc' });
    expect(copy.healthWritePending).toBe(true);
  });

  it('copies and moves under another meal, and keeps the meal when none is named', () => {
    const entry = logMeasured(10);
    const copy = duplicateFoodEntry(replica, entry.id, '2030-03-11', undefined, 'snack').logged;
    expect(copy.slot).toBe('snack');
    expect(duplicateFoodEntry(replica, copy.id, '2030-03-12').logged.slot).toBe('snack');
    expect(duplicateFoodEntry(replica, copy.id, '2030-03-13', undefined, null).logged.slot).toBeUndefined();
    expect(moveFoodEntry(replica, copy.id, '2030-03-14', 'dinner').moved.slot).toBe('dinner');
  });

  it('copies at the original amount when none is given, and refuses an amount for an estimate', () => {
    const entry = logMeasured(10);
    expect(duplicateFoodEntry(replica, entry.id, '2030-03-11').logged).toMatchObject({ quantity: '10 g' });
    expect(all().find(e => e.dayKey === '2030-03-11')!.nutrition.amounts.calorieKcal).toBe(50);
    const est = logFood(replica, { label: 'Soup', amounts: { calorieKcal: 300 }, at: '2030-03-10', apply: true });
    expect(() => duplicateFoodEntry(replica, est.id!, '2030-03-11', { grams: 100 })).toThrow(/no food record/);
    expect(() => duplicateFoodEntry(replica, entry.id, '2030-03-11', { grams: 5, quantity: '6 g' })).toThrow(/grams or as quantity/);
  });
});

describe('log_food quantity the phone can count', () => {
  const log = (quantity?: string) => logFood(replica, { label: "Reese's Peanut Butter Cup Miniature", quantity, amounts: { calorieKcal: 23 } });

  it('says nothing for a count the app reads', () => {
    expect(log('1 piece').quantityAdvice).toBeUndefined();
    expect(log('3 slices of pizza').quantityAdvice).toBeUndefined();
    expect(log().quantityAdvice).toBeUndefined();
  });

  it('says how to write one thing given as a description', () => {
    expect(log('1 miniature peanut butter cup (9 g)').quantityAdvice).toMatch(/number and one unit word/);
  });

  it('leaves several foods to the percent chips', () => {
    expect(log('1 burger and a regular fries').quantityAdvice).toBeUndefined();
  });
});

describe('log_food and the vitamins and minerals', () => {
  it('reports a vitamin figure as ignored: a meal\'s figures are estimates and these are read off a label', () => {
    const preview = logFood(replica, { label: 'Fortified cereal', amounts: { calorieKcal: 120, vitaminDMcg: 2, magnesiumMg: 40 } });
    expect(preview.amounts).toEqual({ calorieKcal: 120 });
    expect(preview.ignored).toEqual(['vitaminDMcg', 'magnesiumMg']);
  });
});

describe('set_supplement_nutrients', () => {
  const entries = () => replica.foodLogEntries('2000-01-01', '2100-01-01');
  afterEach(() => useMedicationStore.getState().setSupplementPanel('Multivitamin', null));

  it('sets a panel that later doses use, and reports it beside the limit and supply', () => {
    const set = setSupplementNutrients(replica, {
      name: 'multivitamin', servingAmount: 2, servingUnit: 'tablet', amounts: { vitaminCMg: 90, zincMg: 11, omega3G: 1 },
    });
    expect(set).toMatchObject({ nutrients: 'Per 2 tablets: 2 nutrients', ignored: ['omega3G'] });
    logMedication(replica, { name: 'Multivitamin', amount: 2, unit: 'tablet' });
    expect(entries()[0].nutrition.amounts).toEqual({ vitaminCMg: 90, zincMg: 11 });
    expect(replica.medicationSettings().find(m => m.name === 'Multivitamin')).toMatchObject({ nutrients: 'Per 2 tablets: 2 nutrients' });
  });

  it('refuses what the app\'s sheet refuses', () => {
    expect(() => setSupplementNutrients(replica, { name: 'Multivitamin', servingUnit: 'tablet', amounts: { zincMg: 1 } })).toThrow(/servingAmount/);
    expect(() => setSupplementNutrients(replica, { name: 'Multivitamin', servingAmount: 1, servingUnit: 'mg', amounts: { zincMg: 1 } })).toThrow(/servingUnit/);
    expect(() => setSupplementNutrients(replica, { name: 'Multivitamin', servingAmount: 1, servingUnit: 'tablet', amounts: { zincMg: -1 } })).toThrow(/zero or more/);
    expect(() => setSupplementNutrients(replica, { name: 'Multivitamin', servingAmount: 1, servingUnit: 'tablet', amounts: {} })).toThrow(/at least one/);
  });

  it('keeps other ingredients beside the nutrients, or on their own', () => {
    const both = setSupplementNutrients(replica, {
      name: 'Multivitamin', servingAmount: 1, servingUnit: 'capsule', amounts: { zincMg: 11 },
      otherIngredients: [{ name: 'L-theanine', amount: 200, unit: 'mg' }],
    });
    expect(both).toMatchObject({ nutrients: 'Per 1 capsule: 1 nutrient, 1 other ingredient' });
    expect(both).toMatchObject({ detail: expect.stringContaining('L-theanine 200 mg') });
    // Only the nutrients reach the food log: an herb has nowhere to go there.
    logMedication(replica, { name: 'Multivitamin', amount: 1, unit: 'capsule' });
    expect(entries()[0].nutrition.amounts).toEqual({ zincMg: 11 });

    setSupplementNutrients(replica, {
      name: 'Multivitamin', servingAmount: 1, servingUnit: 'capsule',
      otherIngredients: [{ name: 'Ashwagandha', amount: 80, unit: 'mg' }],
    });
    expect(replica.medicationSettings().find(m => m.name === 'Multivitamin')).toMatchObject({ nutrients: 'Per 1 capsule: 1 other ingredient' });

    // A dose carries what it took, scaled to the dose and read from the panel.
    logMedication(replica, { name: 'Multivitamin', amount: 2, unit: 'capsule' });
    const two = replica.medicationLogs('0000-01-01', '9999-12-31').find(l => l.name === 'Multivitamin' && l.amount === 2);
    expect(replica.medicationIngredients(two!)).toBe('Ashwagandha 160 mg');
  });

  it('refuses an ingredient the app\'s sheet would', () => {
    const base = { name: 'Multivitamin', servingAmount: 1, servingUnit: 'capsule' };
    expect(() => setSupplementNutrients(replica, { ...base, otherIngredients: [{ name: ' ', amount: 5, unit: 'mg' }] })).toThrow(/otherIngredients/);
    expect(() => setSupplementNutrients(replica, { ...base, otherIngredients: [{ name: 'X', amount: 0, unit: 'mg' }] })).toThrow(/otherIngredients/);
    expect(() => setSupplementNutrients(replica, { ...base, otherIngredients: [{ name: 'X', amount: 5, unit: 'oz' }] })).toThrow(/otherIngredients/);
  });

  it('clears a panel without touching another medicine\'s', () => {
    setSupplementNutrients(replica, { name: 'Multivitamin', servingAmount: 1, servingUnit: 'tablet', amounts: { zincMg: 11 } });
    setSupplementNutrients(replica, { name: 'Fish oil', servingAmount: 1, servingUnit: 'capsule', amounts: { vitaminEMg: 2 } });
    setSupplementNutrients(replica, { name: 'Multivitamin', clear: true });
    const names = replica.medicationSettings().map(m => m.name);
    expect(names).toContain('fish oil');
    expect(names).not.toContain('Multivitamin');
    setSupplementNutrients(replica, { name: 'Fish oil', clear: true });
  });
});

describe('add_medication and set_medication_profile', () => {
  it('adds a medicine with no dose, once, and lists it', () => {
    expect(addMedication(replica, ' Zinc ')).toMatchObject({ medicine: 'Zinc', added: true });
    expect(addMedication(replica, 'zinc')).toMatchObject({ medicine: 'Zinc', added: false });
    expect(replica.medicationSettings().find(m => m.name === 'Zinc')).toMatchObject({ noDosesYet: true });
    expect(() => addMedication(replica, '  ')).toThrow(/needs a name/);
  });

  it('sets instructions as free text, lists them, and clears them', () => {
    addMedication(replica, 'Sumatriptan');
    const text = 'Take 1 tablet by mouth once as needed for headache. May repeat dose if no response.';
    expect(setMedicationProfile(replica, { name: 'sumatriptan', instructions: `  ${text} ` }))
      .toEqual({ medicine: 'Sumatriptan', instructions: text });
    expect(replica.medicationSettings().find(m => m.name === 'Sumatriptan')).toMatchObject({ instructions: text });
    setMedicationProfile(replica, { name: 'Sumatriptan', instructions: null });
    expect(replica.medicationSettings().find(m => m.name === 'Sumatriptan')?.instructions).toBeUndefined();
    expect(() => setMedicationProfile(replica, { name: 'Sumatriptan', instructions: 'x'.repeat(501) })).toThrow(/at most 500/);
  });

  it('removes a medicine with no doses, and refuses one that has doses', () => {
    addMedication(replica, 'Biotin');
    expect(removeMedication(replica, 'biotin')).toEqual({ removed: 'Biotin' });
    expect(replica.medicationSettings().some(m => m.name === 'Biotin')).toBe(false);
    logMedication(replica, { name: 'Ibuprofen' });
    expect(() => removeMedication(replica, 'Ibuprofen')).toThrow(/recorded doses/);
    expect(() => removeMedication(replica, 'Nothing')).toThrow(/No medicine called/);
  });

  it('sets how it is taken and the usual amounts, and reports them', () => {
    addMedication(replica, 'Magnesium');
    expect(setMedicationProfile(replica, {
      name: 'magnesium', asNeeded: true, usualAmounts: [{ amount: 200, unit: 'mg' }, { amount: 100, unit: 'mg' }],
    })).toEqual({ medicine: 'Magnesium', asNeeded: true, usualAmounts: ['200 mg', '100 mg'] });
    expect(replica.medicationSettings().find(m => m.name === 'Magnesium'))
      .toMatchObject({ takenAsNeeded: true, usualAmounts: ['200 mg', '100 mg'] });
    // Left out is unchanged; null goes back to the doses and [] clears the amounts.
    setMedicationProfile(replica, { name: 'Magnesium', asNeeded: null, usualAmounts: [] });
    expect(replica.medicationSettings().find(m => m.name === 'Magnesium')).toMatchObject({ noDosesYet: true });
    expect(replica.medicationSettings().find(m => m.name === 'Magnesium')?.takenAsNeeded).toBeUndefined();
  });

  it('sets the days a medicine is taken and reports where it stands', () => {
    addMedication(replica, 'Vitamin C');
    expect(setMedicationProfile(replica, { name: 'vitamin c', schedule: { everyDays: 2 } }))
      .toEqual({ medicine: 'Vitamin C', schedule: 'Every other day' });
    // No dose yet, so it is due now; a dose today moves it two days on.
    expect(replica.medicationSettings().find(m => m.name === 'Vitamin C'))
      .toMatchObject({ schedule: 'Every other day', scheduleStatus: 'Due today' });
    logMedication(replica, { name: 'Vitamin C' });
    expect(replica.medicationSettings().find(m => m.name === 'Vitamin C')?.scheduleStatus).toMatch(/^Taken today\. Next on /);

    expect(setMedicationProfile(replica, { name: 'Vitamin C', schedule: { weekdays: [5, 1, 3] } }).schedule).toBe('Mon, Wed, Fri');
    // An as-needed medicine keeps its days but has no status to report.
    setMedicationProfile(replica, { name: 'Vitamin C', asNeeded: true });
    expect(replica.medicationSettings().find(m => m.name === 'Vitamin C')).toMatchObject({ schedule: 'Mon, Wed, Fri' });
    expect(replica.medicationSettings().find(m => m.name === 'Vitamin C')?.scheduleStatus).toBeUndefined();

    expect(setMedicationProfile(replica, { name: 'Vitamin C', schedule: null })).toEqual({ medicine: 'Vitamin C', schedule: null });
    expect(replica.medicationSettings().find(m => m.name === 'Vitamin C')?.schedule).toBeUndefined();
  });

  it('refuses a schedule that is neither or both kinds, or out of range', () => {
    addMedication(replica, 'Zinc picolinate');
    const name = 'Zinc picolinate';
    expect(() => setMedicationProfile(replica, { name, schedule: {} as never })).toThrow(/either/);
    expect(() => setMedicationProfile(replica, { name, schedule: { everyDays: 2, weekdays: [1] } as never })).toThrow(/either/);
    expect(() => setMedicationProfile(replica, { name, schedule: { everyDays: 0 } })).toThrow(/whole number/);
    expect(() => setMedicationProfile(replica, { name, schedule: { everyDays: 2.5 } })).toThrow(/whole number/);
    expect(() => setMedicationProfile(replica, { name, schedule: { weekdays: [7] } })).toThrow(/0 to 6/);
  });

  it('refuses an unlisted medicine and an incomplete or unknown dose', () => {
    expect(() => setMedicationProfile(replica, { name: 'Nothing', asNeeded: true })).toThrow(/No medicine called/);
    addMedication(replica, 'Iron');
    expect(() => setMedicationProfile(replica, { name: 'Iron' })).toThrow(/Give asNeeded/);
    expect(() => setMedicationProfile(replica, { name: 'Iron', usualAmounts: [{ amount: 5, unit: '' }] })).toThrow(/needs a unit/);
    expect(() => setMedicationProfile(replica, { name: 'Iron', usualAmounts: [{ amount: 5, unit: 'furlongs' }] })).toThrow(/one of/);
    expect(() => setMedicationProfile(replica, { name: 'Iron', usualAmounts: [{ amount: 0, unit: 'mg' }] })).toThrow(/greater than 0/);
  });
});

describe('set_medication_limit and set_medication_supply', () => {
  it('sets each cap, keeps the ones left out, and clears', () => {
    logMedication(replica, { name: 'Ibuprofen', amount: 200, unit: 'mg' });
    expect(setMedicationLimit(replica, { name: 'ibuprofen', minHours: 6, maxAmount24h: { amount: 1200, unit: 'mg' } }))
      .toMatchObject({ medicine: 'Ibuprofen', limit: 'At least 6 hours apart, at most 1,200 mg in 24 hours' });
    // A cap left out is kept; null removes one.
    expect(setMedicationLimit(replica, { name: 'Ibuprofen', maxPer24h: 4 }).limit)
      .toBe('At least 6 hours apart, at most 4 in 24 hours, at most 1,200 mg in 24 hours');
    expect(setMedicationLimit(replica, { name: 'Ibuprofen', minHours: null, maxAmount24h: null }).limit)
      .toBe('At most 4 in 24 hours');
    expect(replica.medicationSettings().find(m => m.name === 'Ibuprofen')?.limit).toBe('At most 4 in 24 hours');
    expect(setMedicationLimit(replica, { name: 'Ibuprofen', clear: true })).toMatchObject({ limit: null });
  });

  it('sets a cap on one dose, keeps it when other caps change, and refuses a bad unit', () => {
    addMedication(replica, 'Acetaminophen');
    expect(setMedicationLimit(replica, { name: 'Acetaminophen', minHours: 8, maxDose: { amount: 2, unit: 'tablet' } }).limit)
      .toBe('At least 8 hours apart, at most 2 tablets in one dose');
    expect(setMedicationLimit(replica, { name: 'Acetaminophen', maxAmount24h: { amount: 3, unit: 'tablet' } }).limit)
      .toBe('At least 8 hours apart, at most 2 tablets in one dose, at most 3 tablets in 24 hours');
    expect(setMedicationLimit(replica, { name: 'Acetaminophen', maxDose: null }).limit)
      .toBe('At least 8 hours apart, at most 3 tablets in 24 hours');
    expect(() => setMedicationLimit(replica, { name: 'Acetaminophen', maxDose: { amount: 2, unit: 'furlongs' } })).toThrow(/maxDose.unit/);
  });

  it('refuses a limit that is empty, mixed or out of range, and an unlisted medicine', () => {
    addMedication(replica, 'Naproxen');
    expect(() => setMedicationLimit(replica, { name: 'Naproxen' })).toThrow(/Give minHours/);
    expect(() => setMedicationLimit(replica, { name: 'Naproxen', clear: true, minHours: 4 })).toThrow(/on its own/);
    expect(() => setMedicationLimit(replica, { name: 'Naproxen', maxPer24h: 2.5 })).toThrow(/whole number/);
    expect(() => setMedicationLimit(replica, { name: 'Naproxen', maxAmount24h: { amount: 5, unit: 'furlongs' } })).toThrow(/one of/);
    expect(() => setMedicationLimit(replica, { name: 'Nothing', minHours: 4 })).toThrow(/No medicine called/);
  });

  it('keeps the notification switch as it was', () => {
    addMedication(replica, 'Aspirin');
    setMedicationLimit(replica, { name: 'Aspirin', minHours: 4 });
    const { useMedicationStore: meds } = require('../../../src/store/useMedicationStore');
    meds.getState().setLimit('Aspirin', { minHours: 4, maxPer24h: null, notify: true });
    setMedicationLimit(replica, { name: 'Aspirin', maxPer24h: 3 });
    meds.getState().initialize();
    expect(meds.getState().settings.aspirin.limit.notify).toBe(true);
  });

  it('sets a supply counted from now, keeps unspecified fields, and clears', () => {
    addMedication(replica, 'Selenium');
    expect(setMedicationSupply(replica, { name: 'selenium', count: 30, unit: 'tablet', refillCount: 60, reorderAt: 7 }))
      .toMatchObject({ medicine: 'Selenium', left: '30 tablets left' });
    // Only the count changed: the unit and reorder point stay.
    expect(setMedicationSupply(replica, { name: 'Selenium', count: 25 }).left).toBe('25 tablets left');
    const { useMedicationStore: meds } = require('../../../src/store/useMedicationStore');
    meds.getState().initialize();
    expect(meds.getState().settings.selenium.supply).toMatchObject({ unit: 'tablet', refillCount: 60, reorderAt: 7 });
    expect(setMedicationSupply(replica, { name: 'Selenium', clear: true }).left).toBeNull();
  });

  it('refuses a supply with no count, a bad unit or an unlisted medicine', () => {
    addMedication(replica, 'Iron');
    expect(() => setMedicationSupply(replica, { name: 'Iron' })).toThrow(/Give count/);
    expect(() => setMedicationSupply(replica, { name: 'Iron', count: -1 })).toThrow(/zero or more/);
    expect(() => setMedicationSupply(replica, { name: 'Iron', count: 5, unit: 'mg' })).toThrow(/one of/);
    expect(() => setMedicationSupply(replica, { name: 'Iron', clear: true, count: 5 })).toThrow(/on its own/);
    expect(() => setMedicationSupply(replica, { name: 'Nothing', count: 5 })).toThrow(/No medicine called/);
  });
});

describe('finding and logging food by name', () => {
  it('narrows the food log to entries whose name holds every word, and says the totals then cover only those', () => {
    logFood(replica, { label: "Homesteader's New England Baked Beans", amounts: { calorieKcal: 440 }, apply: true });
    logFood(replica, { label: 'Corn bread with salted butter', amounts: { calorieKcal: 290 }, apply: true });
    const found = listFoodLog(replica, { days: 7, query: 'baked BEANS' });
    expect(found.entries.map(e => e.label)).toEqual(["Homesteader's New England Baked Beans"]);
    expect(found.filteredBy).toEqual({ query: 'baked BEANS', matched: 1, inRange: 2 });
    expect(found.totals.total.calorieKcal).toBe(440);
    expect(listFoodLog(replica, { days: 7 }).filteredBy).toBeUndefined();
    expect(listFoodLog(replica, { days: 7, query: 'baked pizza' }).entries).toEqual([]);
  });

  it('groups the log by meal: food names and calories per meal, entries outside a meal counted apart', () => {
    logFood(replica, { label: 'Protein shake', slot: 'breakfast', amounts: { calorieKcal: 200 }, apply: true });
    logFood(replica, { label: 'Oat milk', slot: 'breakfast', amounts: { calorieKcal: 120.4 }, apply: true });
    logFood(replica, { label: 'Popcorn chicken', slot: 'lunch', amounts: { proteinG: 20 }, apply: true });
    logFood(replica, { label: 'Popcorn chicken', slot: 'lunch', amounts: { calorieKcal: 300 }, apply: true });
    logFood(replica, { label: 'Pretzel', amounts: { calorieKcal: 110 }, apply: true });

    const byMeal = listFoodLogByMeal(replica, { days: 7 });
    expect(byMeal.meals.map(m => [m.slot, m.foods, m.kcal, m.noKcal])).toEqual([
      ['breakfast', ['Protein shake', 'Oat milk'], 320, undefined],
      // Named once, and the entry that stated no calories is counted, not read as zero.
      ['lunch', ['Popcorn chicken'], 300, 1],
    ]);
    expect(byMeal.unfiled.map(u => u.entries)).toEqual([1]);
    expect(byMeal).not.toHaveProperty('entries');
    // The day's totals are the full listing's own.
    expect(byMeal.totals).toEqual(listFoodLog(replica, { days: 7 }).totals);
  });

  it('narrows the grouped log by the same query', () => {
    logFood(replica, { label: 'Baked beans', slot: 'dinner', amounts: { calorieKcal: 440 }, apply: true });
    logFood(replica, { label: 'Corn bread', slot: 'dinner', amounts: { calorieKcal: 290 }, apply: true });
    const found = listFoodLogByMeal(replica, { days: 7, query: 'beans' });
    expect(found.meals.map(m => m.foods)).toEqual([['Baked beans']]);
    expect(found.filteredBy).toEqual({ query: 'beans', matched: 1, inRange: 2 });
  });

  it('logs a recipe by the weight on the plate and reports the figures it came to', () => {
    const [item] = replica.addToPantry(['Pinto beans']).map(x => x.item);
    replica.setNutritionPanel(item.id, null, {
      basis: 'per100g', servingGrams: null, servingText: null, amounts: { calorieKcal: 100 },
      portions: [], source: 'estimated', sourceId: null, recordedAt: '2030-01-01T00:00:00.000Z',
    });
    const recipe = replica.createRecipe({ name: 'Bean pot', servings: 2, cookedWeightG: 800, ingredients: [{ text: '400 g Pinto beans' }] });
    const out = logRecipe(replica, { recipeId: recipe.id, grams: 400, slot: 'dinner', at: '2030-03-12' });
    expect(out.logged).toMatchObject({ label: 'Bean pot', quantity: '400 g', grams: 400, slot: 'dinner', day: '2030-03-12' });
    expect(out.logged.amounts.calorieKcal).toBe(200);
    expect(out.note).toMatch(/not in Apple Health yet/i);
  });
});
