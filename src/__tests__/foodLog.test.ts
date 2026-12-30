import {
  amountExample,
  amountHint,
  servingMeaning,
  combineFoodNutrition,
  composeFoodAmount,
  convertAmountNumber,
  largeAmountWarning,
  describeFoodLogEntry,
  describeNutrientCoverage,
  foodSearchKeys,
  typedGrams,
  ESTIMATE_AMOUNTS,
  MAX_ESTIMATE_MULTIPLE,
  currentEstimateCount,
  currentEstimateFactor,
  describeEstimateCount,
  estimateAmountPatch,
  estimateAmountUnchanged,
  estimateAmountWords,
  estimateCount,
  wholeEstimateCount,
  estimateCountQuestion,
  estimateWholeGrams,
  estimateParts,
  estimatePartsPatch,
  currentPartFactors,
  splitDescriptionParts,
  foodLogEntryEdit,
  foodLogSections,
  foodLogTotals,
  savedMealRuns,
  foodUnitOptionsFor,
  isNutrientUnitOption,
  isBeverageName,
  logInstantFor,
  matchMealPlanEntry,
  nutrientContributions,
  helpingNutrition,
  parseFoodAmount,
  plannedEntryForRecipe,
  portionExamples,
  recallAmount,
  describeRecalledAmount,
  recipeHelpingNutrition,
  remeasureEntry,
  resolveFoodLogDrop,
  savedMealCalories,
  savedMealsMatching,
  scalePanelToAmount,
  wholeEstimate,
  type FoodLogListItem,
  isDescriptionDraft,
  remeasureDishEntry,
} from '../utils/foodLog';
import type { DishFigures } from '../utils/mealLog';
import type { FoodLogEntry, FoodNutrition, MealPlanEntry, NutrientKey, SavedMealItem } from '../types';
import { packageChoices } from '../utils/scanPortion';

const NOW = new Date('2026-04-02T18:30:00.000Z');

function panel(overrides: Partial<FoodNutrition> = {}): FoodNutrition {
  return {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 61, proteinG: 3.2, fatG: 3.3 },
    source: 'fdc',
    sourceId: '171265',
    portions: [{ amount: 1, label: 'cup', grams: 244 }],
    recordedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

let seq = 0;
function entry(overrides: Partial<FoodLogEntry> = {}): FoodLogEntry {
  seq += 1;
  return {
    id: `e${seq}`,
    dayKey: '2026-04-02',
    atISO: `2026-04-02T0${seq}:00:00.000Z`,
    slot: 'breakfast',
    label: `Food ${seq}`,
    recipeId: null,
    itemId: null,
    productId: null,
    mealPlanEntryId: null,
    quantity: '1 cup',
    grams: 244,
    nutrition: panel({ basis: 'perServing', amounts: { calorieKcal: 100, proteinG: 5 } }),
    healthSampleIds: [],
    sortOrder: 0,
    createdAt: '2026-04-02T00:00:00.000Z',
    ...overrides,
  };
}

let planSeq = 0;
function planEntry(overrides: Partial<MealPlanEntry> = {}): MealPlanEntry {
  planSeq += 1;
  return {
    id: `plan${planSeq}`,
    date: '2026-04-02',
    slot: 'breakfast',
    recipeId: null,
    title: `Meal ${planSeq}`,
    sortOrder: 0,
    createdAt: '2026-04-02T00:00:00.000Z',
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

beforeEach(() => { seq = 0; planSeq = 0; });

describe('scalePanelToAmount by other nutrient amounts and weights', () => {
  it('reads kJ as energy', () => {
    const r = scalePanelToAmount(panel({ amounts: { calorieKcal: 100, proteinG: 4 } }), '418.4 kJ', null);
    expect(r?.nutrition.amounts).toEqual({ calorieKcal: 100, proteinG: 4 });
  });

  it('scales by grams of protein, carbs or fat', () => {
    const p = panel({ amounts: { calorieKcal: 200, proteinG: 10, carbsG: 20, fatG: 5 } });
    expect(scalePanelToAmount(p, '20 g protein', null)?.nutrition.amounts)
      .toEqual({ calorieKcal: 400, proteinG: 20, carbsG: 40, fatG: 10 });
    expect(scalePanelToAmount(p, '10 g of carbs', null)?.nutrition.amounts.calorieKcal).toBe(100);
    expect(scalePanelToAmount(p, '5 g fat', null)?.nutrition.amounts.calorieKcal).toBe(200);
  });

  it('refuses a macro amount the panel does not state', () => {
    expect(scalePanelToAmount(panel({ amounts: { calorieKcal: 100 } }), '5 g protein', null)).toBeNull();
  });

  it('measures ounces and pounds on a per-100g panel', () => {
    expect(scalePanelToAmount(panel(), '4 oz', null)?.grams).toBe(113.4);
    expect(scalePanelToAmount(panel(), '1 lb', null)?.grams).toBe(453.6);
  });

  it('logs 1 serving of a drink whose label gives only a volume, whichever way the panel is stored', () => {
    const shake = { servingText: '1 bottle (414 ml)', servingGrams: null, portions: [], amounts: { calorieKcal: 160, proteinG: 26 } };
    // Per 100 ml with the volume only in the serving's words.
    const perMl = scalePanelToAmount(panel({ ...shake, basis: 'per100ml', servingGrams: 414 }), '1 serving', null, new Date(), 'Protein shake');
    expect(perMl?.nutrition.amounts.calorieKcal).toBe(662.4);
    // Per 100 g with a serving volume and no serving weight: water's density, flagged.
    const perG = scalePanelToAmount(panel({ ...shake, basis: 'per100g', servingMl: 414 }), '1 serving', null, new Date(), 'Protein shake');
    expect(perG?.approximate).toBe(true);
    expect(perG?.grams).toBe(414);
    expect(perG?.nutrition.amounts.calorieKcal).toBe(662.4);
    // No volume anywhere: still refused rather than guessed.
    expect(scalePanelToAmount(panel({ ...shake, servingText: '1 bottle', basis: 'per100g' }), '1 serving', null, new Date(), 'Protein shake')).toBeNull();
  });

  it('logs 1 serving of a per-100ml panel that states only a weight, flagged approximate', () => {
    const r = scalePanelToAmount(panel({ basis: 'per100ml', servingText: null, servingGrams: 414, portions: [], amounts: { calorieKcal: 50 } }), '1 serving', null);
    expect(r?.nutrition.amounts.calorieKcal).toBe(207);
    expect(r?.approximate).toBe(true);
    expect(r?.grams).toBe(414);
  });

  it('counts a weight of a per-100ml drink as water, flagged approximate', () => {
    const r = scalePanelToAmount(panel({ basis: 'per100ml', portions: [], amounts: { calorieKcal: 42 } }), '250 g', null);
    expect(r?.approximate).toBe(true);
    expect(r?.grams).toBe(250);
    expect(r?.nutrition.amounts.calorieKcal).toBe(105);
  });

  it('prefers a weighed density over water for a per-100ml drink', () => {
    const weighed = panel({ basis: 'per100ml', amounts: { calorieKcal: 100 }, portions: [{ amount: 1, label: 'cup', grams: 300 }] });
    const r = scalePanelToAmount(weighed, '300 g', null);
    expect(r?.approximate).toBe(false);
  });
});

describe('amountHint nutrient amounts', () => {
  it('names the nutrient amounts the panel states', () => {
    const hint = amountHint(panel({ amounts: { calorieKcal: 61, proteinG: 3.2, fatG: 3.3 } }));
    expect(hint).toContain('You can also enter calories (like 250 cal), kJ, grams of protein, or grams of fat.');
  });

  it('says nothing about them when the panel states none', () => {
    expect(amountHint(panel({ amounts: {} }))).not.toContain('You can also enter');
  });
});

describe('servingMeaning', () => {
  it('says what one serving is in the label\u2019s words', () => {
    expect(servingMeaning(panel({ basis: 'perServing', servingText: '3 bars (40 g)', servingGrams: 40 }))).toBe('1 serving = 3 bars (40 g).');
  });

  it('adds the weight when the text has none', () => {
    expect(servingMeaning(panel({ basis: 'perServing', servingText: '3 bars', servingGrams: 40 }))).toBe('1 serving = 3 bars (40 g).');
  });

  it('drops a leading "per"', () => {
    expect(servingMeaning(panel({ basis: 'perServing', servingText: 'Per 2 cookies (30 g)', servingGrams: 30 }))).toBe('1 serving = 2 cookies (30 g).');
  });

  it('is null with no text, or on a panel with no serving unit', () => {
    expect(servingMeaning(panel({ basis: 'perServing', servingText: null, servingGrams: 40 }))).toBeNull();
    expect(servingMeaning(panel({ basis: 'per100g', servingText: '3 bars', servingGrams: null }))).toBeNull();
  });
});

describe('scalePanelToAmount by calories', () => {
  it('scales every nutrient by the ratio of calories on a per-100g panel', () => {
    const r = scalePanelToAmount(panel(), '122 cal', null);
    expect(r?.nutrition.amounts).toEqual({ calorieKcal: 122, proteinG: 6.4, fatG: 6.6 });
    expect(r?.grams).toBe(200);
    expect(r?.nutrition.servingText).toBe('122 cal');
  });

  it('accepts kcal and calories as the unit', () => {
    expect(scalePanelToAmount(panel(), '61 kcal', null)?.nutrition.amounts.proteinG).toBe(3.2);
    expect(scalePanelToAmount(panel(), '61 calories', null)?.nutrition.amounts.proteinG).toBe(3.2);
  });

  it('works on a perServing panel and takes grams from the serving weight', () => {
    const r = scalePanelToAmount(
      panel({ basis: 'perServing', servingGrams: 30, amounts: { calorieKcal: 100, proteinG: 4 } }),
      '50 cal',
      null,
    );
    expect(r?.nutrition.amounts).toEqual({ calorieKcal: 50, proteinG: 2 });
    expect(r?.grams).toBe(15);
  });

  it('leaves grams unknown on a per-100ml panel', () => {
    const r = scalePanelToAmount(panel({ basis: 'per100ml', portions: [] }), '122 cal', null);
    expect(r?.grams).toBeNull();
    expect(r?.nutrition.amounts.calorieKcal).toBe(122);
  });

  it('refuses a panel that states no calories', () => {
    expect(scalePanelToAmount(panel({ amounts: { proteinG: 3 } }), '100 cal', null)).toBeNull();
  });

  it('refuses zero calories', () => {
    expect(scalePanelToAmount(panel(), '0 cal', null)).toBeNull();
  });
});

describe('scalePanelToAmount and the NOVA group', () => {
  it('carries the group onto the helping, unscaled, and adds none when the panel has none', () => {
    expect(scalePanelToAmount({ ...panel(), novaGroup: 4 }, '1 cup', null, NOW)?.nutrition.novaGroup).toBe(4);
    expect(scalePanelToAmount({ ...panel(), novaGroup: 4 }, '100 cal', null, NOW)?.nutrition.novaGroup).toBe(4);
    const plain = scalePanelToAmount(panel(), '1 cup', null, NOW);
    expect('novaGroup' in plain!.nutrition).toBe(false);
  });
});

describe('scalePanelToAmount', () => {
  it('scales a per-100g panel through the food\'s own portion table', () => {
    // A cup of milk is 244g, so the figures are 2.44 times the per-100g ones.
    const built = scalePanelToAmount(panel(), '1 cup', null, NOW);
    expect(built?.grams).toBe(244);
    expect(built?.nutrition.amounts.calorieKcal).toBeCloseTo(148.8, 1);
    expect(built?.nutrition.basis).toBe('perServing');
  });

  it('records the amount as written and the weight it resolved to, apart', () => {
    const built = scalePanelToAmount(panel(), '1 cup', null, NOW);
    expect(built?.nutrition.servingText).toBe('1 cup');
    expect(built?.nutrition.servingGrams).toBe(244);
  });

  it('refuses an amount it cannot measure rather than guessing one', () => {
    // No portion names a "handful", and there is no density to fall back on.
    // A guessed helping is a wrong calorie count with nothing to say so.
    expect(scalePanelToAmount(panel(), 'a handful', null, NOW)).toBeNull();
    expect(scalePanelToAmount(panel(), '', null, NOW)).toBeNull();
  });

  it('leaves a nutrient the food never stated absent, never zero', () => {
    const built = scalePanelToAmount(panel(), '200g', null, NOW);
    expect(built?.nutrition.amounts.calorieKcal).toBeCloseTo(122, 1);
    expect('fiberG' in (built?.nutrition.amounts ?? {})).toBe(false);
  });

  it('carries the source through, since who stated the figures is unchanged', () => {
    const built = scalePanelToAmount(panel({ source: 'manual', sourceId: null }), '200g', null, NOW);
    expect(built?.nutrition.source).toBe('manual');
  });

  it('drops the portion table, which describes the food and not the helping', () => {
    // Carrying the rows forward would invite something to scale an amount that
    // has already been scaled.
    const built = scalePanelToAmount(panel(), '200g', null, NOW);
    expect(built?.nutrition.portions).toEqual([]);
  });

  it('answers a helping where the panel is per volume, weighing it as water', () => {
    // A per-100ml panel is answered by a volume line, and nothing here knows a
    // density, so the weight is water's and says so.
    const built = scalePanelToAmount(
      panel({ basis: 'per100ml', portions: [], amounts: { calorieKcal: 42 } }),
      '250 ml',
      null,
      NOW,
    );
    expect(built?.nutrition.amounts.calorieKcal).toBeCloseTo(105, 1);
    expect(built?.grams).toBe(250);
    expect(built?.approximate).toBe(true);
  });

  it('prefers a weighed density to water for a volume of a per-100ml panel', () => {
    const weighed = panel({ basis: 'per100ml', amounts: { calorieKcal: 100 }, portions: [{ amount: 1, label: 'cup', grams: 300 }] });
    const built = scalePanelToAmount(weighed, '1 cup', null, NOW);
    expect(built?.grams).toBe(300);
    expect(built?.approximate).toBe(false);
  });

  it('scales a per-serving panel by a typed serving count, with no portion table needed', () => {
    // A packaged product's own panel is already one serving — the same amount
    // "1 serving (80 g)" offers as a tap, just typed and fractional.
    const built = scalePanelToAmount(
      panel({
        basis: 'perServing',
        portions: [],
        servingGrams: 80,
        amounts: { calorieKcal: 200, proteinG: 10 },
      }),
      '1.5 servings',
      null,
      NOW,
    );
    expect(built?.nutrition.amounts.calorieKcal).toBeCloseTo(300, 1);
    expect(built?.nutrition.amounts.proteinG).toBeCloseTo(15, 1);
    expect(built?.grams).toBe(120);
  });

  it('refuses a typed serving count against a panel with no serving to scale by', () => {
    expect(scalePanelToAmount(panel({ basis: 'per100g', servingGrams: null }), '2 servings', null, NOW))
      .toBeNull();
  });

  describe('the beverage density fallback', () => {
    // A weight-basis panel with no stated portions and no serving weight has
    // nothing to measure a volume against — the bug this fallback exists to
    // fix (a scanned drink whose label happens to be per-100g rather than
    // per-100ml).
    const beveragePanel = () => panel({
      basis: 'per100g',
      servingGrams: null,
      portions: [],
      amounts: { calorieKcal: 20, sugarG: 5 },
    });

    it('still refuses a solid food with no name to say it is a beverage', () => {
      expect(scalePanelToAmount(beveragePanel(), '355 ml', null, NOW)).toBeNull();
    });

    it('still refuses a non-beverage food, even by name', () => {
      expect(scalePanelToAmount(beveragePanel(), '355 ml', null, NOW, 'Chicken Breast')).toBeNull();
    });

    it('approximates 1 ml as 1 g for a beverage with no density of its own', () => {
      const built = scalePanelToAmount(beveragePanel(), '355 ml', null, NOW, 'Calamansi Sparkling Water, Sanzo');
      expect(built?.approximate).toBe(true);
      expect(built?.grams).toBe(355);
      // 355 g at 20 kcal/100g.
      expect(built?.nutrition.amounts.calorieKcal).toBeCloseTo(71, 0);
    });

    it('never overrides a real answer from the food\'s own data', () => {
      // A stated cup portion measures this exactly, so the fallback must not
      // even be consulted, let alone override it.
      const built = scalePanelToAmount(
        panel({ basis: 'per100g', portions: [{ amount: 1, label: 'cup', grams: 244 }] }),
        '1 cup',
        null,
        NOW,
        'Whole Milk',
      );
      expect(built?.approximate).toBe(false);
      expect(built?.grams).toBe(244);
    });

    it('needs no beverage name for a per-100ml panel, which measures volume directly and weighs as water', () => {
      const built = scalePanelToAmount(
        panel({ basis: 'per100ml', portions: [], amounts: { calorieKcal: 42 } }),
        '250 ml',
        null,
        NOW,
        'Cola',
      );
      expect(built?.approximate).toBe(true);
      expect(built?.grams).toBe(250);
    });
  });
});

describe('isBeverageName', () => {
  it('reads a name off the grocery aisle lexicon', () => {
    expect(isBeverageName('Calamansi Sparkling Water, Sanzo')).toBe(true);
    expect(isBeverageName('Orange Juice')).toBe(true);
    expect(isBeverageName('Chicken Breast')).toBe(false);
  });
});

describe('recipeHelpingNutrition', () => {
  // What `perServing` hands back for a dish of 1200 cal across four servings.
  const perServing = { calorieKcal: 300, proteinG: 10 };

  it('takes one serving from a dish that says how many it makes', () => {
    const built = recipeHelpingNutrition(perServing, 1, 'estimated', NOW);
    expect(built?.amounts.calorieKcal).toBe(300);
    expect(built?.servingText).toBe('1 serving');
  });

  it('scales to several helpings', () => {
    const built = recipeHelpingNutrition(perServing, 2, 'estimated', NOW);
    expect(built?.amounts.calorieKcal).toBe(600);
    expect(built?.servingText).toBe('2 servings');
  });

  it('refuses a dish that never said how many servings it makes', () => {
    // That is what `perServing` answers null for, and a whole tray of lasagne
    // logged as one serving is out by a factor of six while looking entirely
    // plausible on screen.
    expect(recipeHelpingNutrition(null, 1, 'estimated', NOW)).toBeNull();
  });

  it('refuses a helping of nothing', () => {
    expect(recipeHelpingNutrition(perServing, 0, 'estimated', NOW)).toBeNull();
  });

  it('is an estimate, since a dish is built from its ingredients through a floor', () => {
    expect(recipeHelpingNutrition(perServing, 1, 'estimated', NOW)?.source).toBe('estimated');
  });
});

describe('helpingNutrition', () => {
  it('records what the helping weighed, when the helping knows', () => {
    // A weighed plate arrives with its amounts already worked out against the
    // whole dish, and the grams it was measured as are what it is.
    const built = helpingNutrition({ calorieKcal: 300 }, '250 g', 250, 'estimated', NOW);
    expect(built?.servingGrams).toBe(250);
    expect(built?.servingText).toBe('250 g');
    expect(built?.basis).toBe('perServing');
  });

  it('leaves the weight absent when nothing says what the helping weighed', () => {
    expect(helpingNutrition({ calorieKcal: 300 }, '1 serving', null, 'estimated', NOW)?.servingGrams)
      .toBeNull();
  });

  it('refuses a helping with no figures at all', () => {
    expect(helpingNutrition({}, '250 g', 250, 'estimated', NOW)).toBeNull();
  });
});

describe('combineFoodNutrition', () => {
  const dish = panel({ basis: 'perServing', servingGrams: null, servingText: '1 serving', amounts: { calorieKcal: 300, proteinG: 10 } });

  it('returns the base panel unchanged when there is nothing to fold in', () => {
    expect(combineFoodNutrition(dish, [], NOW)).toBe(dish);
  });

  it('sums a key both sides state', () => {
    const extra = panel({ basis: 'perServing', amounts: { calorieKcal: 45 } });
    const combined = combineFoodNutrition(dish, [{ nutrition: extra }], NOW);
    expect(combined.amounts.calorieKcal).toBe(345);
  });

  it('keeps a key only one side states, rather than treating the other as zero', () => {
    // The dish states no fibre; the baguette's own panel does. Dropping it
    // because the dish didn't state it would be a silent-zero, the exact
    // mistake FoodNutrition.amounts is built to avoid.
    const extra = panel({ basis: 'perServing', amounts: { fiberG: 2 } });
    const combined = combineFoodNutrition(dish, [{ nutrition: extra }], NOW);
    expect(combined.amounts.calorieKcal).toBe(300);
    expect(combined.amounts.fiberG).toBe(2);
  });

  it('carries no single weight or provenance once more than one food is involved', () => {
    const extra = panel({ basis: 'perServing', amounts: { calorieKcal: 45 } });
    const combined = combineFoodNutrition(dish, [{ nutrition: extra }], NOW);
    expect(combined.servingGrams).toBeNull();
    expect(combined.source).toBe('estimated');
  });

  it('sums across more than one extra', () => {
    const a = panel({ basis: 'perServing', amounts: { calorieKcal: 45 } });
    const b = panel({ basis: 'perServing', amounts: { calorieKcal: 12 } });
    const combined = combineFoodNutrition(dish, [{ nutrition: a }, { nutrition: b }], NOW);
    expect(combined.amounts.calorieKcal).toBe(357);
  });
});

describe('describeNutrientCoverage', () => {
  const stated = (amounts: Partial<Record<NutrientKey, number>>) => entry({ nutrition: panel({ amounts }) });

  it('says how many food entries a total covers when some left the nutrient out', () => {
    const day = [stated({ sodiumMg: 400 }), stated({ sodiumMg: 600 }), stated({ calorieKcal: 90 })];
    expect(describeNutrientCoverage(day, 'sodiumMg')).toBe('From 2 of 3 entries');
  });

  it('says nothing when every entry stated it, or none did', () => {
    expect(describeNutrientCoverage([stated({ sodiumMg: 400 }), stated({ sodiumMg: 600 })], 'sodiumMg')).toBeNull();
    expect(describeNutrientCoverage([stated({ calorieKcal: 90 })], 'sodiumMg')).toBeNull();
  });

  it('does not count a water entry as a food that left the nutrient out', () => {
    const water = entry({ recipeId: null, itemId: null, productId: null, nutrition: panel({ amounts: { waterMl: 500 } }) });
    expect(describeNutrientCoverage([stated({ sodiumMg: 400 }), water], 'sodiumMg')).toBeNull();
  });

  it('does not count a supplement as an entry, whether or not it states the nutrient', () => {
    const vitamin = entry({
      recipeId: null, itemId: null, productId: null, slot: null,
      label: 'Multivitamin', nutrition: panel({ amounts: { vitaminDMcg: 20 }, sourceId: 'dose:one' }),
    });
    expect(describeNutrientCoverage([stated({ sodiumMg: 400 }), vitamin], 'sodiumMg')).toBeNull();
    // One food of two states it, and the supplement that also does is not a third entry.
    const day = [stated({ vitaminDMcg: 2 }), stated({ calorieKcal: 90 }), vitamin];
    expect(describeNutrientCoverage(day, 'vitaminDMcg')).toBe('From 1 of 2 entries');
  });
});

describe('foodLogTotals', () => {
  it('adds up what was stated and counts how many entries stated it', () => {
    const totals = foodLogTotals([
      entry({ nutrition: panel({ amounts: { calorieKcal: 100, proteinG: 5 } }) }),
      entry({ nutrition: panel({ amounts: { calorieKcal: 250, fiberG: 3 } }) }),
    ]);
    expect(totals.total.calorieKcal).toBe(350);
    expect(totals.reported.calorieKcal).toBe(2);
    expect(totals.reported.proteinG).toBe(1);
    expect(totals.entries).toBe(2);
  });

  it('never sums an absent figure as zero', () => {
    // A US label declares a short list, so a day of ordinary food has fibre on
    // some entries and not others. Adding the rest as zeroes gives a total that
    // looks like a measurement and is not one.
    const totals = foodLogTotals([
      entry({ nutrition: panel({ amounts: { calorieKcal: 100 } }) }),
      entry({ nutrition: panel({ amounts: { calorieKcal: 100 } }) }),
    ]);
    expect('fiberG' in totals.total).toBe(false);
  });

  it('answers an empty day with nothing rather than a row of zeroes', () => {
    const totals = foodLogTotals([]);
    expect(totals.total).toEqual({});
    expect(totals.entries).toBe(0);
  });
});

function savedItem(overrides: Partial<SavedMealItem> = {}): SavedMealItem {
  return {
    label: 'Milk',
    recipeId: null,
    itemId: null,
    productId: null,
    quantity: '1 cup',
    grams: 244,
    nutrition: panel({ basis: 'perServing', amounts: { calorieKcal: 100 } }),
    ...overrides,
  };
}

describe('savedMealCalories', () => {
  it('adds up what each item states', () => {
    const total = savedMealCalories([
      savedItem({ nutrition: panel({ amounts: { calorieKcal: 100 } }) }),
      savedItem({ nutrition: panel({ amounts: { calorieKcal: 250 } }) }),
    ]);
    expect(total).toBe(350);
  });

  it('answers null rather than zero when nothing in it states calories', () => {
    const total = savedMealCalories([
      savedItem({ nutrition: panel({ amounts: { proteinG: 5 } }) }),
    ]);
    expect(total).toBeNull();
  });

  it('answers null for an empty meal', () => {
    expect(savedMealCalories([])).toBeNull();
  });
});

describe('savedMealsMatching', () => {
  const meal = (id: string, name: string) => ({ id, name, items: [savedItem()], createdAt: '2026-01-01T00:00:00.000Z' });
  const meals = [meal('a', 'Protein shake'), meal('b', 'Oatmeal and berries'), meal('c', 'Shake and fries')];

  it('finds a meal whose name contains the typed text, in the list\'s own order', () => {
    expect(savedMealsMatching(meals, 'shake').map(m => m.id)).toEqual(['a', 'c']);
  });

  it('ignores case and spacing around the text', () => {
    expect(savedMealsMatching(meals, '  OATMEAL ').map(m => m.id)).toEqual(['b']);
  });

  it('offers nothing when nothing is typed', () => {
    expect(savedMealsMatching(meals, '')).toEqual([]);
    expect(savedMealsMatching(meals, '   ')).toEqual([]);
  });

  it('offers nothing when no name matches', () => {
    expect(savedMealsMatching(meals, 'pizza')).toEqual([]);
  });
});

describe('foodLogSections', () => {
  it('reads the day in meal order, whatever order things were logged in', () => {
    const sections = foodLogSections([
      entry({ slot: 'dinner', atISO: '2026-04-02T19:00:00.000Z' }),
      entry({ slot: 'breakfast', atISO: '2026-04-02T08:00:00.000Z' }),
    ]);
    expect(sections.map(s => s.slot)).toEqual(['breakfast', 'dinner']);
  });

  it('drops a meal nothing was eaten at rather than heading an empty one', () => {
    const sections = foodLogSections([entry({ slot: 'lunch' })]);
    expect(sections).toHaveLength(1);
    expect(sections[0].slot).toBe('lunch');
  });

  it('puts what was eaten outside a meal last, and only when there is any', () => {
    const sections = foodLogSections([
      entry({ slot: null, atISO: '2026-04-02T07:00:00.000Z' }),
      entry({ slot: 'dinner', atISO: '2026-04-02T19:00:00.000Z' }),
    ]);
    expect(sections.map(s => s.slot)).toEqual(['dinner', null]);
  });

  it('orders within a meal by when it was eaten', () => {
    const sections = foodLogSections([
      entry({ slot: 'snack', label: 'Second', atISO: '2026-04-02T16:00:00.000Z' }),
      entry({ slot: 'snack', label: 'First', atISO: '2026-04-02T11:00:00.000Z' }),
    ]);
    expect(sections[0].entries.map(e => e.label)).toEqual(['First', 'Second']);
  });

  it('gives each meal its own totals', () => {
    const sections = foodLogSections([
      entry({ slot: 'breakfast', nutrition: panel({ amounts: { calorieKcal: 300 } }) }),
      entry({ slot: 'dinner', nutrition: panel({ amounts: { calorieKcal: 700 } }) }),
    ]);
    expect(sections[0].totals.total.calorieKcal).toBe(300);
    expect(sections[1].totals.total.calorieKcal).toBe(700);
  });

  it('orders a hand-dragged meal by sortOrder rather than by when it was eaten', () => {
    const sections = foodLogSections([
      entry({ slot: 'snack', label: 'Second', atISO: '2026-04-02T11:00:00.000Z', sortOrder: 2 }),
      entry({ slot: 'snack', label: 'First', atISO: '2026-04-02T16:00:00.000Z', sortOrder: 1 }),
    ]);
    expect(sections[0].entries.map(e => e.label)).toEqual(['First', 'Second']);
  });
});

describe('resolveFoodLogDrop', () => {
  it('assigns one running rank across every section, in drop order', () => {
    const a = entry({ slot: 'breakfast', label: 'A' });
    const b = entry({ slot: 'breakfast', label: 'B' });
    const c = entry({ slot: 'lunch', label: 'C' });
    const items: FoodLogListItem[] = [
      { type: 'header', slot: 'breakfast' },
      { type: 'entry', entry: a },
      { type: 'entry', entry: b },
      { type: 'header', slot: 'lunch' },
      { type: 'entry', entry: c },
    ];
    const resolved = resolveFoodLogDrop(items);
    expect(resolved.map(e => [e.label, e.sortOrder])).toEqual([['A', 1], ['B', 2], ['C', 3]]);
  });

  it('re-slots an entry dragged past a header into the section it lands in', () => {
    const a = entry({ slot: 'breakfast', label: 'A' });
    const items: FoodLogListItem[] = [
      { type: 'header', slot: 'lunch' },
      { type: 'entry', entry: a },
    ];
    const resolved = resolveFoodLogDrop(items);
    expect(resolved[0].slot).toBe('lunch');
  });

  // A drop into gap 0 is above the first header, which is a real drop target
  // the list offers. Seeded from null it re-filed the entry as unslotted, and
  // since the loose run renders last, a row dragged to the very top of
  // breakfast reappeared at the bottom of the day.
  it('keeps an entry dropped above every header in the first section', () => {
    const a = entry({ slot: 'lunch', label: 'A' });
    const b = entry({ slot: 'breakfast', label: 'B' });
    const items: FoodLogListItem[] = [
      { type: 'entry', entry: a },
      { type: 'header', slot: 'breakfast' },
      { type: 'entry', entry: b },
    ];
    const resolved = resolveFoodLogDrop(items);
    expect(resolved.map(e => [e.label, e.slot])).toEqual([['A', 'breakfast'], ['B', 'breakfast']]);
  });

  it('re-slots into the unslotted "Other" section, not just a named meal', () => {
    const a = entry({ slot: 'breakfast', label: 'A' });
    const items: FoodLogListItem[] = [
      { type: 'header', slot: null },
      { type: 'entry', entry: a },
    ];
    const resolved = resolveFoodLogDrop(items);
    expect(resolved[0].slot).toBeNull();
  });
});

describe('describeFoodLogEntry', () => {
  it('says the amount and what it came to', () => {
    expect(describeFoodLogEntry(entry({
      quantity: '2 slices',
      nutrition: panel({ source: 'fdc', amounts: { calorieKcal: 260 } }),
    }))).toEqual(['2 slices', '260 cal', 'From a database']);
  });

  it('marks an estimate as one, since that decides what it may be taken for', () => {
    expect(describeFoodLogEntry(entry({
      quantity: '1 serving',
      nutrition: panel({ source: 'estimated', amounts: { calorieKcal: 300 } }),
    }))).toContain('Estimated');
  });

  it('does not mark a label as an estimate', () => {
    const described = describeFoodLogEntry(entry({
      nutrition: panel({ source: 'openFoodFacts', amounts: { calorieKcal: 300 } }),
    }));
    expect(described).not.toContain('Estimated');
  });

  // The row is the only place these four can be told apart, so naming one of
  // them left a transcription off a jar reading exactly like a manufacturer's
  // declared label.
  it('names every provenance, not only the estimate', () => {
    const described = (source: FoodNutrition['source']) => describeFoodLogEntry(entry({
      quantity: '1 cup',
      nutrition: panel({ source, amounts: { calorieKcal: 300 } }),
    }));
    expect(described('openFoodFacts')).toContain('From the label');
    expect(described('fdc')).toContain('From a database');
    expect(described('manual')).toContain('Typed in');
    expect(described('estimated')).toContain('Estimated');
  });

  it('takes the words a row would rather show in place of the stored ones', () => {
    const water = entry({
      quantity: '1.89 L',
      nutrition: panel({ source: 'manual', amounts: { waterMl: 1893 } }),
    });
    expect(describeFoodLogEntry(water, '64 fl oz')).toEqual(['64 fl oz']);
    expect(describeFoodLogEntry(water)).toEqual(['1.89 L']);
  });

  it('names no provenance for a nutrient logged on its own, such as a task\'s sodium', () => {
    const sodium = entry({
      label: 'Sodium',
      slot: null,
      quantity: '1200 mg',
      nutrition: panel({ source: 'manual', amounts: { sodiumMg: 1200 } }),
    });
    expect(describeFoodLogEntry(sodium)).toEqual(['1200 mg']);
  });
});

describe('nutrientContributions', () => {
  it('pairs each entry with its stated amount, highest first', () => {
    const a = entry({ label: 'Toast', nutrition: panel({ amounts: { calorieKcal: 120 } }) });
    const b = entry({ label: 'Eggs', nutrition: panel({ amounts: { calorieKcal: 300 } }) });
    const contributions = nutrientContributions([a, b], 'calorieKcal');
    expect(contributions).toEqual([
      { entry: b, amount: 300 },
      { entry: a, amount: 120 },
    ]);
  });

  it('sorts an entry that never stated the nutrient to the bottom, not out', () => {
    const stated = entry({ label: 'Toast', nutrition: panel({ amounts: { fiberG: 2 } }) });
    const unstated = entry({ label: 'Mystery soup', nutrition: panel({ amounts: { calorieKcal: 200 } }) });
    const contributions = nutrientContributions([unstated, stated], 'fiberG');
    expect(contributions).toEqual([
      { entry: stated, amount: 2 },
      { entry: unstated, amount: null },
    ]);
  });
});

describe('matchMealPlanEntry', () => {
  it('matches on a shared recipeId when it names exactly one candidate', () => {
    const dinner = planEntry({ slot: 'dinner', recipeId: 'r1' });
    const lunch = planEntry({ slot: 'lunch', recipeId: 'r2' });
    const match = matchMealPlanEntry([dinner, lunch], new Set(), { slot: null, recipeId: 'r1', names: [] });
    expect(match).toBe(dinner);
  });

  it('refuses a recipeId shared by two candidates rather than guessing', () => {
    // The same dish cooked twice in one day (leftovers for lunch too) — no
    // way to tell which one a log with no other signal belongs to.
    const first = planEntry({ slot: 'dinner', recipeId: 'r1' });
    const second = planEntry({ slot: 'lunch', recipeId: 'r1' });
    expect(matchMealPlanEntry([first, second], new Set(), { slot: null, recipeId: 'r1', names: [] })).toBeNull();
  });

  it('falls back to the slot and the dish\'s own name when there is no recipeId to go on', () => {
    const breakfast = planEntry({ slot: 'breakfast', title: 'Thai takeout' });
    const dinner = planEntry({ slot: 'dinner', title: 'Thai takeout' });
    const match = matchMealPlanEntry([breakfast, dinner], new Set(), {
      slot: 'dinner', recipeId: null, names: ['Pad see ew', 'thai takeout'],
    });
    expect(match).toBe(dinner);
  });

  it('leaves something else eaten at that meal unlinked', () => {
    const dinner = planEntry({ slot: 'dinner', title: 'Chicken tacos' });
    expect(matchMealPlanEntry([dinner], new Set(), { slot: 'dinner', recipeId: null, names: ['Tortilla chips', 'chips'] })).toBeNull();
    expect(matchMealPlanEntry([dinner], new Set(), { slot: 'dinner', recipeId: 'other', names: ['Lentil soup'] })).toBeNull();
  });

  it('tells two dishes at one meal apart by name, and refuses when the name fits both', () => {
    const chicken = planEntry({ slot: 'dinner', title: 'Roast chicken' });
    const salad = planEntry({ slot: 'dinner', title: 'Salad' });
    expect(matchMealPlanEntry([chicken, salad], new Set(), { slot: 'dinner', recipeId: null, names: ['Side salad'] })).toBe(salad);
    expect(matchMealPlanEntry([chicken, salad], new Set(), { slot: 'dinner', recipeId: null, names: ['Roast chicken salad'] })).toBeNull();
  });

  it('never matches a slot of null — the sheet\'s own "no meal" answer', () => {
    const dinner = planEntry({ slot: 'dinner' });
    expect(matchMealPlanEntry([dinner], new Set(), { slot: null, recipeId: null, names: ['Pasta'] })).toBeNull();
  });

  it('excludes a candidate another food log entry already claims', () => {
    const dinner = planEntry({ slot: 'dinner' });
    const match = matchMealPlanEntry([dinner], new Set([dinner.id]), { slot: 'dinner', recipeId: null, names: [dinner.title] });
    expect(match).toBeNull();
  });

  it('returns null against an empty plan', () => {
    expect(matchMealPlanEntry([], new Set(), { slot: 'dinner', recipeId: 'r1', names: [] })).toBeNull();
  });
});

describe('plannedEntryForRecipe', () => {
  // The recipe page's log button: tonight's chili, logged from the page, has
  // to cover tonight's planned chili or the Eat step asks again.
  it('links the one planned entry for the recipe, whatever slot it is in', () => {
    const lunch = planEntry({ slot: 'lunch', recipeId: 'r-salad' });
    const dinner = planEntry({ slot: 'dinner', recipeId: 'r-chili' });
    expect(plannedEntryForRecipe([lunch, dinner], [], 'r-chili')).toBe(dinner);
  });

  it('skips an entry a food log row already claims', () => {
    const dinner = planEntry({ slot: 'dinner', recipeId: 'r-chili' });
    const logged = entry({ slot: 'dinner', recipeId: 'r-chili', mealPlanEntryId: dinner.id });
    expect(plannedEntryForRecipe([dinner], [logged], 'r-chili')).toBeNull();
  });

  it('refuses a recipe planned twice that day rather than guessing', () => {
    const lunch = planEntry({ slot: 'lunch', recipeId: 'r-chili' });
    const dinner = planEntry({ slot: 'dinner', recipeId: 'r-chili' });
    expect(plannedEntryForRecipe([lunch, dinner], [], 'r-chili')).toBeNull();
  });

  it('takes the other one when the first of two is already logged', () => {
    const lunch = planEntry({ slot: 'lunch', recipeId: 'r-chili' });
    const dinner = planEntry({ slot: 'dinner', recipeId: 'r-chili' });
    const logged = entry({ slot: 'lunch', recipeId: 'r-chili', mealPlanEntryId: lunch.id });
    expect(plannedEntryForRecipe([lunch, dinner], [logged], 'r-chili')).toBe(dinner);
  });

  it('never falls back to a slot, since the page names no meal', () => {
    const dinner = planEntry({ slot: 'dinner', recipeId: 'r-other' });
    expect(plannedEntryForRecipe([dinner], [], 'r-chili')).toBeNull();
  });
});

describe('foodLogEntryEdit', () => {
  it('reopens a catalog food on the amount it was logged with', () => {
    const row = entry({ itemId: 'item-milk', quantity: '1 cup' });
    expect(foodLogEntryEdit(row)).toEqual({ amount: '1 cup', dishMeasure: null });
  });

  it('prefers the helping\'s own text over the entry\'s quantity', () => {
    // `quantity` is what the row renders and the helping is what was measured.
    // They match for every food today, so the helping is the one to trust.
    const row = entry({
      itemId: 'item-milk',
      quantity: 'one cup-ish',
      nutrition: panel({ basis: 'perServing', servingText: '1 cup' }),
    });
    expect(foodLogEntryEdit(row)?.amount).toBe('1 cup');
  });

  it('reopens a box on its own row', () => {
    const row = entry({ itemId: 'item-bread', productId: 'prod-sourdough', quantity: '2 slices' });
    expect(foodLogEntryEdit(row)).toEqual({ amount: '2 slices', dishMeasure: null });
  });

  it('reopens a scanned whole package on its serving count, which re-measures', () => {
    const label = packageChoices(panel({ basis: 'per100g', servingGrams: 45 }), '450 g')
      .find(c => c.key === 'package')!.label;
    const row = entry({
      productId: 'prod-1',
      quantity: label,
      nutrition: panel({ basis: 'per100g', servingGrams: 45, servingText: label }),
    });
    expect(foodLogEntryEdit(row)).toEqual({ amount: '10 servings', dishMeasure: null });
    expect(scalePanelToAmount(panel({ basis: 'per100g', servingGrams: 45 }), '10 servings', null, NOW)).not.toBeNull();
  });

  it('refuses an entry with no link, since there is no panel left to measure against', () => {
    // A described meal the model estimated, or a database food logged before
    // entries kept their panel.
    expect(foodLogEntryEdit(entry({ quantity: 'a bowl of ramen' }))).toBeNull();
  });

  it('reopens an unfiled database food on the panel it kept (#2914)', () => {
    // Logged as 200 g of a database's chicken, never filed. The per-100 g panel
    // rode onto the entry, so the amount can be re-measured against it.
    const kept = panel({ amounts: { calorieKcal: 165, proteinG: 31 }, portions: [] });
    const helping = scalePanelToAmount(kept, '200 g', null, NOW)!;
    const row = entry({ quantity: '200 g', grams: 200, nutrition: helping.nutrition, sourcePanel: kept });
    const plan = foodLogEntryEdit(row);
    expect(plan).toEqual({ amount: '200 g', dishMeasure: null });
    // And the correction measures against the kept panel exactly as the
    // original did, rather than multiplying the stored helping.
    const corrected = scalePanelToAmount(kept, '170 g', null, NOW)!;
    expect(corrected.nutrition.amounts.calorieKcal).toBe(280.5);
    expect(corrected.grams).toBe(170);
  });

  it('still refuses an unlinked entry whose kept panel is absent or null', () => {
    expect(foodLogEntryEdit(entry({ quantity: '200 g', sourcePanel: null }))).toBeNull();
    expect(foodLogEntryEdit(entry({ quantity: '200 g', sourcePanel: undefined }))).toBeNull();
  });

  it('refuses an entry carrying answered "Anything else?" lines', () => {
    // What was typed against each line isn't stored, only its name, so
    // reopening would show them blank and a save would drop them.
    const row = entry({ recipeId: 'r1', quantity: '2 servings, plus baguette' });
    expect(foodLogEntryEdit(row)).toBeNull();
  });

  it('refuses an entry with no amount recorded at all', () => {
    const row = entry({ itemId: 'item-milk', quantity: '  ' });
    expect(foodLogEntryEdit(row)).toBeNull();
  });

  it('reads a dish logged in servings back to a number', () => {
    const row = entry({
      recipeId: 'r1',
      quantity: '2 servings',
      nutrition: panel({ basis: 'perServing', servingText: '2 servings' }),
    });
    expect(foodLogEntryEdit(row)).toEqual({ amount: '2', dishMeasure: 'servings' });
  });

  it('reads the singular serving too', () => {
    const row = entry({ recipeId: 'r1', quantity: '1 serving' });
    expect(foodLogEntryEdit(row)).toEqual({ amount: '1', dishMeasure: 'servings' });
  });

  it('reads a weighed plate back as grams', () => {
    const row = entry({ recipeId: 'r1', quantity: '320 g' });
    expect(foodLogEntryEdit(row)).toEqual({ amount: '320', dishMeasure: 'weight' });
  });

  it('reads the phrasings an unserved dish uses instead of a servings count', () => {
    // `describeHelping` writes these for a dish with no servings count. The
    // amount field only ever held a number, so that is what comes back.
    const whole = entry({ recipeId: 'r1', quantity: 'the whole dish' });
    const half = entry({ recipeId: 'r1', quantity: 'half the dish' });
    const part = entry({ recipeId: 'r1', quantity: '1.5 of the dish' });
    expect(foodLogEntryEdit(whole)).toEqual({ amount: '1', dishMeasure: 'servings' });
    expect(foodLogEntryEdit(half)).toEqual({ amount: '0.5', dishMeasure: 'servings' });
    expect(foodLogEntryEdit(part)).toEqual({ amount: '1.5', dishMeasure: 'servings' });
  });

  it('refuses a dish whose helping does not parse', () => {
    expect(foodLogEntryEdit(entry({ recipeId: 'r1', quantity: 'a big plate' }))).toBeNull();
  });
});

describe('changing an estimate\'s amount (#2914)', () => {
  // The seeded "Five Guys" estimate's shape: a described meal, linked to
  // nothing, stating a short list and no weight, in words that count nothing.
  const burger = () => entry({
    label: 'Cheeseburger and fries',
    quantity: '1 burger and a regular fries',
    grams: null,
    nutrition: {
      basis: 'perServing',
      servingGrams: null,
      servingText: '1 burger and a regular fries',
      amounts: { calorieKcal: 1250, proteinG: 45, fatG: 68, sodiumMg: 1470 },
      source: 'estimated',
      sourceId: null,
      portions: [],
      recordedAt: '2026-04-02T13:00:00.000Z',
    },
  });

  // The one the report was about: an estimate whose words are a count.
  const pizza = () => entry({
    label: 'Pepperoni pizza',
    quantity: '2 slices',
    grams: null,
    nutrition: {
      basis: 'perServing',
      servingGrams: null,
      servingText: '2 slices',
      amounts: { calorieKcal: 600, proteinG: 26, fatG: 25 },
      source: 'estimated',
      sourceId: null,
      portions: [],
      recordedAt: '2026-04-02T19:00:00.000Z',
    },
  });

  /** The entry as `reviseEntry` would leave it after a patch. */
  const applied = (row: FoodLogEntry, factor: number): FoodLogEntry => {
    const patch = estimateAmountPatch(row, factor)!;
    return { ...row, ...patch };
  };

  it('is offered only for an estimate linked to nothing', () => {
    expect(wholeEstimate(burger())).not.toBeNull();
    // Linked: corrected by re-measuring against its row instead.
    expect(wholeEstimate({ ...burger(), itemId: 'item-a' })).toBeNull();
    expect(wholeEstimate({ ...burger(), recipeId: 'r1' })).toBeNull();
    // Not an estimate: a database food that kept its panel is re-measured,
    // and one that didn't claims figures a multiple would still be a guess at.
    expect(wholeEstimate(entry({ nutrition: panel({ basis: 'perServing' }) }))).toBeNull();
  });

  describe('estimateWholeGrams', () => {
    const panel = (servingText: string | null, servingGrams: number | null = null): FoodNutrition => ({
      basis: 'perServing', servingGrams, servingText, amounts: { calorieKcal: 267 }, source: 'estimated',
    } as FoodNutrition);

    it('reads the weight a meal\'s words open with', () => {
      expect(estimateWholeGrams(panel('56 g (15g pepitas, 27g walnuts, 14g almonds)'))).toBe(56);
      expect(estimateWholeGrams(panel('56g mixed nuts'))).toBe(56);
      expect(estimateWholeGrams(panel('12,5 grams of rice'))).toBe(12.5);
    });

    it('adds up a meal described as weighed parts', () => {
      expect(estimateWholeGrams(panel('82% of 276 g curry (microwaved), 51 g steamed white rice'))).toBe(277.3);
      expect(estimateWholeGrams(panel('120 g tofu, 51 g rice'))).toBe(171);
      expect(estimateWholeGrams(panel('50% of 200 g soup'))).toBe(100);
      // "and" before a weight joins parts like a comma does.
      expect(estimateWholeGrams(panel('113 g steamed basmati rice and 136 g paneer tikka masala'))).toBe(249);
      // A comma inside a part's parentheses doesn't start another part.
      expect(estimateWholeGrams(panel('56 g (15g pepitas, 27g walnuts, 14g almonds)'))).toBe(56);
    });

    it('gives no total when a part has no weight of its own', () => {
      expect(estimateWholeGrams(panel('1 burger, 100 g fries'))).toBeNull();
      expect(estimateWholeGrams(panel('82% of 276 g curry, a side salad'))).toBeNull();
    });

    it('prefers a stored weight, and gives none when no weight leads the words', () => {
      expect(estimateWholeGrams(panel('2 slices', 300))).toBe(300);
      // A weight inside the words is a part, not the whole.
      expect(estimateWholeGrams(panel('1 burger and 100 g fries'))).toBeNull();
      expect(estimateWholeGrams(panel('a bowl of pho'))).toBeNull();
      expect(estimateWholeGrams(panel('0 g'))).toBeNull();
      expect(estimateWholeGrams(panel(null))).toBeNull();
    });
  });

  describe('estimateCount', () => {
    it('reads a count of one thing, in its own noun', () => {
      expect(estimateCount('2 slices')).toMatchObject({ count: 2, noun: 'slices', rest: '', measure: false });
      expect(estimateCount('1 burger')).toMatchObject({ count: 1, noun: 'burger', rest: '' });
      expect(estimateCount('3 tacos')).toMatchObject({ count: 3, noun: 'tacos' });
      expect(estimateCount('1 1/2 cups')).toMatchObject({ count: 1.5, noun: 'cups', measure: true });
      expect(estimateCount('12 oz')).toMatchObject({ count: 12, noun: 'oz', measure: true });
      // "of" and the one thing counted still counts it.
      expect(estimateCount('2 slices of pepperoni pizza')).toMatchObject({ count: 2, noun: 'slices', rest: ' of pepperoni pizza' });
      expect(estimateCount('1 bowl of pho')).toMatchObject({ count: 1, noun: 'bowl', rest: ' of pho' });
    });

    it('gives none when the number counts only part of the meal, or nothing', () => {
      // The 1 is the burger's; doubling it would double the fries unsaid.
      expect(estimateCount('1 burger and a regular fries')).toBeNull();
      expect(estimateCount('1 plate of rice and beans')).toBeNull();
      expect(estimateCount('1 bowl of rice with 2 eggs')).toBeNull();
      expect(estimateCount('2 slices, large')).toBeNull();
      expect(estimateCount('rice, beans')).toBeNull();
      expect(estimateCount('1-2 slices')).toBeNull();
      expect(estimateCount('1 14 oz can')).toMatchObject({ servings: true });
      expect(estimateCount('3')).toBeNull();
      expect(estimateCount('')).toBeNull();
      expect(estimateCount(null)).toBeNull();
    });

    it('counts servings of one thing whose words give no count of their own', () => {
      // The case that asked for "% of the meal" of a single candy.
      expect(estimateCount("Reese's Peanut Butter Cup Miniature")).toMatchObject({
        count: 1, noun: 'serving', rest: " of Reese's Peanut Butter Cup Miniature", servings: true, measure: false,
      });
      expect(estimateCount('1 piece (9 g)')).toMatchObject({ count: 1, noun: 'serving', rest: ' of 1 piece (9 g)', servings: true });
      expect(estimateCount('1 large pizza')).toMatchObject({ servings: true });
      expect(estimateCount('a bowl of pho')).toMatchObject({ servings: true });
      // A real count is never replaced by servings.
      expect(estimateCount('2 slices')?.servings).toBeUndefined();
    });

    it('asks in grams, not servings, once the whole has a weight', () => {
      const whole = (servingGrams: number | null, servingText = 'walnut halves') => ({
        source: 'estimated', servingText, servingGrams, amounts: {},
      }) as unknown as FoodNutrition;
      expect(wholeEstimateCount(whole(null))).toMatchObject({ servings: true });
      expect(wholeEstimateCount(whole(33))).toBeNull();
      // A weight the words open with counts too (the Walnuts case).
      expect(wholeEstimateCount(whole(null, '33 g (about 1/3 cup halves)'))).toBeNull();
      // A count the words really give still wins over a weight.
      expect(wholeEstimateCount({ ...whole(60), servingText: '2 slices' })).toMatchObject({ count: 2 });
    });

    it('says a changed amount of such a thing as servings of the same words', () => {
      expect(estimateAmountWords("Reese's Peanut Butter Cup Miniature", 3)).toBe("3 servings of Reese's Peanut Butter Cup Miniature");
      expect(estimateAmountWords('1 piece (9 g)', 2)).toBe('2 servings of 1 piece (9 g)');
      expect(estimateAmountWords('1 piece (9 g)', 0.5)).toBe('1/2 serving of 1 piece (9 g)');
    });

    it('says a changed amount of one weighed food as the new weight, not as a multiple', () => {
      // null is what estimatePatch passes once a weight is known (wholeEstimateCount).
      expect(estimateAmountWords('32 g brownie', 52 / 32, null)).toBe('52 g brownie');
      expect(estimateAmountWords('32 g brownie', 0.5, null)).toBe('16 g brownie');
      expect(estimateAmountWords('32 g brownie', 1, null)).toBe('32 g brownie');
      // A gloss of the old weight is dropped rather than left in front of a "times".
      expect(estimateAmountWords('134 g (about 1 large slice or a small pizza portion)', 159 / 134, null)).toBe('159 g');
      // Several numbers in the words: scaling only some of them would lie.
      expect(estimateAmountWords('56 g (15g pepitas, 27g walnuts)', 1.5, null)).toBe('one and a half times 56 g (15g pepitas, 27g walnuts)');
      expect(estimateAmountWords('91 g rice and 220 g curry', 1.5, null)).toBe('one and a half times 91 g rice and 220 g curry');
    });

    it('asks in the plural of the noun, or in the unit for a measure', () => {
      expect(estimateCountQuestion(estimateCount('2 slices')!)).toBe('How many slices');
      expect(estimateCountQuestion(estimateCount('1 slice')!)).toBe('How many slices');
      expect(estimateCountQuestion(estimateCount('1 burger')!)).toBe('How many burgers');
      expect(estimateCountQuestion(estimateCount('12 oz')!)).toBe('How much, in oz');
      expect(estimateCountQuestion(estimateCount('1 cup')!)).toBe('How much, in cups');
    });

    it('writes a new count in agreement with its noun', () => {
      const say = (words: string, n: number) => describeEstimateCount(estimateCount(words)!, n);
      expect(say('2 slices', 3)).toBe('3 slices');
      expect(say('2 slices', 1)).toBe('1 slice');
      expect(say('1 slice', 1.5)).toBe('1 1/2 slices');
      expect(say('1 burger', 2)).toBe('2 burgers');
      expect(say('3 tacos', 1)).toBe('1 taco');
      expect(say('2 sandwiches', 1)).toBe('1 sandwich');
      expect(say('1 sandwich', 2)).toBe('2 sandwiches');
      expect(say('2 cookies', 1)).toBe('1 cookie');
      expect(say('1 patty', 3)).toBe('3 patties');
      expect(say('12 oz', 16)).toBe('16 oz');
      expect(say('1.5 cups', 2.5)).toBe('2.5 cups');
      expect(say('2 slices of pepperoni pizza', 3)).toBe('3 slices of pepperoni pizza');
    });
  });

  it('scales a counted estimate up in its own unit', () => {
    // "I actually ate 3 slices": one and a half times the meal as estimated.
    const patch = estimateAmountPatch(pizza(), 3 / 2)!;
    expect(patch.nutrition.amounts).toEqual({ calorieKcal: 900, proteinG: 39, fatG: 37.5 });
    expect(patch.quantity).toBe('3 slices');
    expect(patch.nutrition.servingText).toBe('3 slices');
    expect(patch.nutrition.source).toBe('estimated');
    expect(patch.nutrition.basis).toBe('perServing');
    // Stamped when the model estimated it, not when the count was changed.
    expect(patch.nutrition.recordedAt).toBe('2026-04-02T19:00:00.000Z');
    expect(patch.sourcePanel.amounts.calorieKcal).toBe(600);
  });

  it('scales an estimate\'s breakdown with its total and keeps the unscaled lines in the whole', () => {
    const row = pizza();
    row.nutrition.breakdown = [
      { label: 'Crust', amounts: { calorieKcal: 400 } },
      { label: 'Pepperoni', amounts: { calorieKcal: 200, fatG: 15 } },
    ];
    const patch = estimateAmountPatch(row, 3 / 2)!;
    expect(patch.nutrition.breakdown).toEqual([
      { label: 'Crust', amounts: { calorieKcal: 600 } },
      { label: 'Pepperoni', amounts: { calorieKcal: 300, fatG: 22.5 } },
    ]);
    expect(patch.sourcePanel.breakdown?.[0].amounts.calorieKcal).toBe(400);
    // Choosing the original amount again puts the lines back exactly.
    const back = estimateAmountPatch({ ...row, nutrition: patch.nutrition, sourcePanel: patch.sourcePanel }, 1)!;
    expect(back.nutrition.breakdown?.[0].amounts.calorieKcal).toBe(400);
  });

  describe('by part', () => {
    const curry = () => entry({
      label: 'Paneer tikka masala with steamed basmati rice',
      quantity: '113 g steamed basmati rice and 136 g paneer tikka masala',
      grams: null,
      nutrition: {
        basis: 'perServing',
        servingGrams: null,
        servingText: '113 g steamed basmati rice and 136 g paneer tikka masala',
        amounts: { calorieKcal: 419, proteinG: 14 },
        source: 'estimated',
        sourceId: null,
        portions: [],
        recordedAt: '2026-04-02T19:00:00.000Z',
        breakdown: [
          { label: 'steamed basmati rice', amounts: { calorieKcal: 147, proteinG: 3 } },
          { label: 'paneer tikka masala', amounts: { calorieKcal: 272, proteinG: 11 } },
        ],
      },
    });

    it('splits a description at commas and at "and" before a number only', () => {
      expect(splitDescriptionParts('113 g rice and 136 g paneer')).toEqual(['113 g rice', '136 g paneer']);
      expect(splitDescriptionParts('1 baguette and butter')).toEqual(['1 baguette and butter']);
      expect(splitDescriptionParts('56 g (15g pepitas, 27g walnuts and 2 g salt)')).toEqual(['56 g (15g pepitas, 27g walnuts and 2 g salt)']);
    });

    it('reads each part\'s weight, and offers parts only when words and breakdown agree', () => {
      expect(estimateParts(curry())).toEqual([
        { label: 'steamed basmati rice', grams: 113, words: 'steamed basmati rice' },
        { label: 'paneer tikka masala', grams: 136, words: 'paneer tikka masala' },
      ]);
      const mismatched = curry();
      mismatched.nutrition.breakdown = mismatched.nutrition.breakdown!.slice(0, 1);
      expect(estimateParts(mismatched)).toBeNull();
      expect(estimateParts(pizza())).toBeNull();
    });

    it('scales each part on its own and sums the total from the lines', () => {
      const patch = estimatePartsPatch(curry(), [90 / 113, 1])!;
      expect(patch.quantity).toBe('90 g steamed basmati rice and 136 g paneer tikka masala');
      expect(patch.nutrition.breakdown![0].amounts.calorieKcal).toBe(117.1);
      expect(patch.nutrition.breakdown![1].amounts.calorieKcal).toBe(272);
      expect(patch.nutrition.amounts.calorieKcal).toBe(389.1);
      expect(patch.nutrition.source).toBe('estimated');
      expect(patch.sourcePanel.amounts.calorieKcal).toBe(419);
    });

    it('logs a part at 0 as nothing eaten and leaves it out of the words', () => {
      const patch = estimatePartsPatch(curry(), [0, 1])!;
      expect(patch.quantity).toBe('136 g paneer tikka masala');
      expect(patch.nutrition.breakdown![0].amounts.calorieKcal).toBe(0);
      expect(patch.nutrition.amounts.calorieKcal).toBe(272);
      expect(currentPartFactors({ ...curry(), ...patch })).toEqual([0, 1]);
    });

    it('puts the entry back exactly when every part is back at its own weight', () => {
      const changed = { ...curry(), ...estimatePartsPatch(curry(), [0.5, 2])! };
      const back = estimatePartsPatch(changed, [1, 1])!;
      expect(back.nutrition.amounts).toEqual({ calorieKcal: 419, proteinG: 14 });
      expect(back.quantity).toBe('113 g steamed basmati rice and 136 g paneer tikka masala');
    });

    it('reads the factors an entry already stands at, and none for a whole-meal change', () => {
      const changed = { ...curry(), ...estimatePartsPatch(curry(), [0.5, 2])! };
      expect(currentPartFactors(changed)).toEqual([0.5, 2]);
      expect(currentPartFactors(curry())).toEqual([1, 1]);
    });

    it('refuses a factor the whole-meal change would', () => {
      expect(estimatePartsPatch(curry(), [-1, 1])).toBeNull();
      expect(estimatePartsPatch(curry(), [0, 0])).toBeNull();
      expect(estimatePartsPatch(curry(), [1, 11])).toBeNull();
      expect(estimatePartsPatch(curry(), [1])).toBeNull();
    });

    it('uses the breakdown lines as the parts when the words are one thing ("1 serving")', () => {
      const meal = entry({
        label: "Domino's pizza (300 g), cinnamon bites (100 g), garlic dipping sauce, icing cup",
        quantity: '1 serving',
        grams: null,
        nutrition: {
          basis: 'perServing',
          servingGrams: null,
          servingText: '1 serving',
          amounts: { calorieKcal: 1290, proteinG: 38 },
          source: 'estimated',
          sourceId: null,
          portions: [],
          recordedAt: '2026-04-02T19:00:00.000Z',
          breakdown: [
            { label: "Domino's pizza, 300 g (assumed cheese)", amounts: { calorieKcal: 780, proteinG: 30 } },
            { label: "Domino's cinnamon bites, 100 g", amounts: { calorieKcal: 330, proteinG: 5 } },
            { label: 'Garlic dipping sauce, half cup', amounts: { calorieKcal: 90, proteinG: 1 } },
            { label: 'Icing dipping cup, half', amounts: { calorieKcal: 90, proteinG: 2 } },
          ],
        },
      });
      const parts = estimateParts(meal)!;
      expect(parts.map(p => p.grams)).toEqual([300, 100, null, null]);
      // Ate 150 g of the pizza, none of the cinnamon bites' worth beyond a quarter, and all the sauces.
      const patch = estimatePartsPatch(meal, [0.5, 0.25, 1, 1])!;
      expect(patch.nutrition.amounts.calorieKcal).toBe(390 + 82.5 + 90 + 90);
      expect(patch.quantity).toBe("50% of Domino's pizza, 300 g (assumed cheese) and 25% of Domino's cinnamon bites, 100 g and Garlic dipping sauce, half cup and Icing dipping cup, half");
      // Every part at 1 puts the estimate back exactly.
      expect(estimatePartsPatch(meal, [1, 1, 1, 1])!.quantity).toBe('1 serving');
    });

    it('says a part with no weight as a percent of it', () => {
      const row = curry();
      row.nutrition.servingText = '113 g rice and a side salad';
      // "and a" has no number after it, so the words are one part against two lines
      // and the breakdown's own lines are the parts.
      expect(estimateParts({ ...row })!.map(p => p.label)).toEqual(['steamed basmati rice', 'paneer tikka masala']);
      row.nutrition.servingText = '113 g rice and 2 pieces of naan';
      const patch = estimatePartsPatch(row, [1, 0.5])!;
      expect(patch.quantity).toBe('113 g rice and 50% of 2 pieces of naan');
    });
  });

  it('scales it down the same way', () => {
    const patch = estimateAmountPatch(pizza(), 1 / 2)!;
    expect(patch.nutrition.amounts.calorieKcal).toBe(300);
    expect(patch.quantity).toBe('1 slice');
  });

  it('takes every change of the whole, and puts the entry back at the count the model described', () => {
    const three = applied(pizza(), 3 / 2);
    // Four slices of a two-slice meal, not four-thirds of three.
    const four = applied(three, 2);
    expect(four.nutrition.amounts.calorieKcal).toBe(1200);
    expect(four.quantity).toBe('4 slices');

    const original = pizza();
    const restored = applied(four, 1);
    expect(restored.nutrition.amounts).toEqual(original.nutrition.amounts);
    expect(restored.quantity).toBe(original.quantity);
    expect(restored.nutrition.servingText).toBe(original.nutrition.servingText);
  });

  it('scales an estimate with no count by a share or a multiple of the whole', () => {
    const twothirds = estimateAmountPatch(burger(), 2 / 3)!;
    expect(twothirds.nutrition.amounts).toEqual({ calorieKcal: 833.3, proteinG: 30, fatG: 45.3, sodiumMg: 980 });
    expect(twothirds.quantity).toBe('two-thirds of 1 burger and a regular fries');

    const twice = estimateAmountPatch(burger(), 2)!;
    expect(twice.nutrition.amounts).toEqual({ calorieKcal: 2500, proteinG: 90, fatG: 136, sodiumMg: 2940 });
    expect(twice.quantity).toBe('twice 1 burger and a regular fries');
    // No nutrient appears that the estimate did not state.
    expect(twice.nutrition.amounts.fiberG).toBeUndefined();

    expect(estimateAmountPatch(burger(), 3 / 2)!.quantity).toBe('one and a half times 1 burger and a regular fries');
  });

  it('keeps the whole meal, so a second change is of the whole rather than of the first', () => {
    const halved = applied(burger(), 1 / 2);
    expect(halved.sourcePanel?.amounts.calorieKcal).toBe(1250);
    expect(halved.nutrition.amounts.calorieKcal).toBe(625);

    const threeQuarters = applied(halved, 3 / 4);
    // Three-quarters of the meal, not three-eighths of it.
    expect(threeQuarters.nutrition.amounts.calorieKcal).toBe(937.5);
    expect(threeQuarters.quantity).toBe('three-quarters of 1 burger and a regular fries');
  });

  it('puts the entry back exactly as logged when All is chosen', () => {
    const original = burger();
    const restored = applied(applied(original, 3), 1);
    expect(restored.nutrition.amounts).toEqual(original.nutrition.amounts);
    expect(restored.quantity).toBe(original.quantity);
  });

  it('refuses nothing, a non-number, or more than the cap', () => {
    expect(estimateAmountPatch(burger(), 0)).toBeNull();
    expect(estimateAmountPatch(burger(), -0.5)).toBeNull();
    expect(estimateAmountPatch(burger(), Number.NaN)).toBeNull();
    expect(estimateAmountPatch(burger(), MAX_ESTIMATE_MULTIPLE)).not.toBeNull();
    expect(estimateAmountPatch(burger(), MAX_ESTIMATE_MULTIPLE + 1)).toBeNull();
    expect(estimateAmountPatch({ ...burger(), itemId: 'item-a' }, 0.5)).toBeNull();
  });

  it('scales a weight the estimate carried, and says the amount alone when it had no words', () => {
    const weighed = { ...burger(), quantity: '', grams: 400, nutrition: { ...burger().nutrition, servingText: null } };
    const quarter = estimateAmountPatch(weighed, 1 / 4)!;
    expect(quarter.grams).toBe(100);
    expect(quarter.nutrition.servingGrams).toBe(100);
    expect(quarter.quantity).toBe('a quarter');
    const twice = estimateAmountPatch(weighed, 2)!;
    expect(twice.grams).toBe(800);
    expect(twice.quantity).toBe('twice');
  });

  it('is not offered the editor once a change has been kept', () => {
    // The kept whole is an estimate, which has no amounts to re-measure.
    expect(foodLogEntryEdit(applied(burger(), 1 / 2))).toBeNull();
    expect(foodLogEntryEdit(applied(pizza(), 3 / 2))).toBeNull();
  });

  it('reads back how many times the whole an entry stands at', () => {
    expect(currentEstimateFactor(burger())).toBe(1);
    expect(currentEstimateFactor(applied(burger(), 1 / 3))).toBe(1 / 3);
    expect(currentEstimateFactor(applied(burger(), 3))).toBe(3);
    expect(currentEstimateFactor(applied(applied(burger(), 1 / 3), 1))).toBe(1);
    expect(currentEstimateFactor(applied(pizza(), 3 / 2))).toBe(3 / 2);
    // A count off the preset set, read back from the words the change wrote.
    expect(currentEstimateFactor(applied(pizza(), 7 / 2))).toBe(7 / 2);
    expect(currentEstimateFactor(entry({ itemId: 'item-a' }))).toBeNull();
  });

  it('reads back the count a counted estimate stands at, without division dust', () => {
    expect(currentEstimateCount(pizza())).toBe(2);
    expect(currentEstimateCount(applied(pizza(), 3 / 2))).toBe(3);
    expect(currentEstimateCount(applied(pizza(), 7 / 2))).toBe(7);
    // Words with no count have no count to stand at.
    expect(currentEstimateCount(burger())).toBeNull();
    expect(currentEstimateCount(entry({ itemId: 'item-a' }))).toBeNull();
  });

  it('reads an estimate of nothing but zeros as the whole rather than a quarter', () => {
    const water = { ...burger(), nutrition: { ...burger().nutrition, amounts: { calorieKcal: 0 } } };
    expect(currentEstimateFactor(water)).toBe(1);
  });

  it('says when a change would leave the entry as it is', () => {
    const three = applied(pizza(), 3 / 2);
    expect(estimateAmountUnchanged(three, estimateAmountPatch(three, 3 / 2)!)).toBe(true);
    expect(estimateAmountUnchanged(three, estimateAmountPatch(three, 1)!)).toBe(false);
    expect(estimateAmountUnchanged(pizza(), estimateAmountPatch(pizza(), 1)!)).toBe(true);
  });

  it('offers the amounts smallest first, from shares through the whole to multiples of it', () => {
    const values = ESTIMATE_AMOUNTS.map(a => a.value);
    expect(values).toEqual([...values].sort((a, b) => a - b));
    expect(values).toContain(1);
    expect(values.some(v => v < 1)).toBe(true);
    expect(values.some(v => v > 1)).toBe(true);
    expect(values.every(v => v > 0 && v <= MAX_ESTIMATE_MULTIPLE)).toBe(true);
  });
});

describe('portionExamples', () => {
  it('lists the food\'s own stated portions, up to the limit', () => {
    expect(portionExamples(panel())).toEqual(['1 cup']);
    expect(portionExamples(panel({ portions: [] }))).toEqual([]);
  });
});

/** A panel that states no nutrient figures, so only the unit rules are in play. */
const bare = (o: Partial<FoodNutrition> = {}) => panel({ amounts: {}, ...o });

describe('amountHint / amountExample', () => {
  it('says a weight and the food\'s own portions, for a per-100g panel', () => {
    expect(amountHint(bare())).toBe(
      'A weight (like 100g), or one of this food’s stated portions: 1 cup.',
    );
    expect(amountExample(bare())).toBe('1 cup');
  });

  it('falls back to a plain weight when there are no stated portions', () => {
    expect(amountHint(bare({ portions: [] }))).toBe(
      'A weight, like 100g. This food has no stated portions.',
    );
    expect(amountExample(bare({ portions: [] }))).toBe('100g');
  });

  it('says a weight is approximate for a per-100ml drink with no density', () => {
    expect(amountHint(bare({ basis: 'per100ml', portions: [] })))
      .toBe('A volume, like 250 ml or 1 cup. A weight also works, counted as water, so it is approximate.');
    expect(amountExample(bare({ basis: 'per100ml', portions: [] }))).toBe('250ml');
  });

  it('mentions servings too, once a per-100ml panel states a serving weight', () => {
    expect(amountHint(bare({ basis: 'per100ml', servingGrams: 240, portions: [] })))
      .toBe('A volume, like 250 ml or 1 cup, or a number of servings. A weight also works, counted as water, so it is approximate.');
  });

  it('mentions a weight too, once a per-100ml panel has had a volume weighed onto it', () => {
    const weighed = bare({ basis: 'per100ml', portions: [{ amount: 1, label: 'fl oz', grams: 20.45 }] });
    expect(amountHint(weighed)).toBe('A volume, like 250 ml or 1 cup, or a weight now that one has been weighed.');
  });

  it('asks for a serving count from a perServing panel with no serving weight', () => {
    expect(amountHint(bare({ basis: 'perServing', servingGrams: null, portions: [] })))
      .toBe('A number of servings, like 1 serving. This food has no weight per serving, so nothing else can be entered.');
    expect(amountExample(bare({ basis: 'perServing', servingGrams: null, portions: [] })))
      .toBe('1 serving');
  });

  it('falls back to a weight for a perServing panel that does state its serving weight', () => {
    expect(amountHint(bare({ basis: 'perServing', servingGrams: 30, portions: [] })))
      .toBe('A weight, like 100g. This food has no stated portions.');
  });

  it('mentions servings too, once a per-100g panel states a serving weight', () => {
    expect(amountHint(bare({ servingGrams: 25 }))).toBe(
      'A weight (like 100g), or one of this food’s stated portions: 1 cup, or a number of servings.',
    );
    expect(amountHint(bare({ servingGrams: 25, portions: [] }))).toBe(
      'A weight, like 100g, or a number of servings.',
    );
  });
});

describe('convertAmountNumber', () => {
  const powder = panel({ servingGrams: 31, portions: [{ amount: 1, label: 'scoop', grams: 31 }] });
  const options = foodUnitOptionsFor(powder);
  const unit = (key: string) => options.find(o => o.key === key);

  it('keeps the amount the same when grams become servings, and back', () => {
    expect(convertAmountNumber(powder, '57', unit('g'), unit('serving'))).toBe('1.84');
    expect(convertAmountNumber(powder, '62', unit('g'), unit('serving'))).toBe('2');
    expect(convertAmountNumber(powder, '2', unit('serving'), unit('g'))).toBe('62');
  });

  it('converts between weights', () => {
    expect(convertAmountNumber(powder, '100', unit('g'), unit('oz'))).toBe('3.53');
  });

  it('keeps what was typed when there is no number or no way to weigh a side', () => {
    expect(convertAmountNumber(powder, '', unit('g'), unit('serving'))).toBeNull();
    expect(convertAmountNumber(powder, 'abc', unit('g'), unit('serving'))).toBeNull();
    const perServing = bare({ basis: 'perServing', servingGrams: null, portions: [] });
    const serving = foodUnitOptionsFor(perServing)[0];
    expect(convertAmountNumber(perServing, '2', serving, unit('g'))).toBeNull();
    expect(convertAmountNumber(powder, '5', unit('g'), unit('g'))).toBeNull();
  });
});

describe('largeAmountWarning', () => {
  const powder = panel({ servingGrams: 31, portions: [{ amount: 1, label: 'scoop', grams: 31 }] });

  it('asks about 57 servings, and says what it comes to in grams', () => {
    const warning = largeAmountWarning(powder, '57 serving', 'Whey');
    expect(warning?.title).toBe('Log 57 servings?');
    expect(warning?.message).toContain('about 1,767 g of Whey');
  });

  it('asks about a large count of the food\'s own portions', () => {
    expect(largeAmountWarning(powder, '12 scoop', 'Whey')).not.toBeNull();
  });

  it('leaves ordinary counts alone', () => {
    expect(largeAmountWarning(powder, '2 serving', 'Whey')).toBeNull();
    expect(largeAmountWarning(powder, '9 scoop', 'Whey')).toBeNull();
  });

  it('never questions a weight, a volume or an amount it cannot read', () => {
    expect(largeAmountWarning(powder, '570g', 'Whey')).toBeNull();
    expect(largeAmountWarning(powder, '1500 oz', 'Whey')).toBeNull();
    expect(largeAmountWarning(powder, '1/2 serving', 'Whey')).toBeNull();
    expect(largeAmountWarning(powder, 'a handful', 'Whey')).toBeNull();
  });
});

describe('foodUnitOptionsFor', () => {
  it('offers the food\'s own portions, plus grams, for a per-100g panel', () => {
    expect(foodUnitOptionsFor(bare({ portions: [{ amount: 1, label: 'scoop', grams: 30 }] }))).toEqual([
      { key: 'scoop', label: 'scoop', suffix: ' scoop' },
      { key: 'g', label: 'g', suffix: 'g' },
      { key: 'oz', label: 'oz', suffix: ' oz' },
      { key: 'lb', label: 'lb', suffix: ' lb' },
    ]);
  });

  it('offers every volume once a stated portion is a weighed volume', () => {
    const keys = foodUnitOptionsFor(bare({ portions: [{ amount: 1, label: 'tbsp', grams: 15 }, { amount: 1, label: 'cup', grams: 240 }] })).map(o => o.key);
    expect(keys).toEqual(['tbsp', 'cup', 'g', 'oz', 'lb', 'tsp', 'fl oz', 'ml']);
  });

  it('offers volumes off a serving that is a weighed volume, with no portions', () => {
    const keys = foodUnitOptionsFor(bare({ portions: [], servingGrams: 46, servingText: '3 Tbsp (46g)' })).map(o => o.key);
    expect(keys).toEqual(['g', 'oz', 'lb', 'serving', 'cup', 'tbsp', 'tsp', 'fl oz', 'ml']);
  });

  it('offers grams and a serving pill for a perServing panel with a known weight', () => {
    expect(foodUnitOptionsFor(bare({ basis: 'perServing', servingGrams: 30, portions: [] }))).toEqual([
      { key: 'g', label: 'g', suffix: 'g' },
      { key: 'oz', label: 'oz', suffix: ' oz' },
      { key: 'lb', label: 'lb', suffix: ' lb' },
      { key: 'serving', label: 'serving', suffix: ' serving' },
    ]);
  });

  it('offers only a serving pill for a perServing panel with no stated weight', () => {
    expect(foodUnitOptionsFor(bare({ basis: 'perServing', servingGrams: null, portions: [] }))).toEqual([
      { key: 'serving', label: 'serving', suffix: ' serving' },
    ]);
  });

  it('offers a serving pill for a per-100g panel that also states a serving weight', () => {
    expect(foodUnitOptionsFor(bare({ servingGrams: 25, portions: [{ amount: 1, label: 'scoop', grams: 30 }] }))).toEqual([
      { key: 'scoop', label: 'scoop', suffix: ' scoop' },
      { key: 'g', label: 'g', suffix: 'g' },
      { key: 'oz', label: 'oz', suffix: ' oz' },
      { key: 'lb', label: 'lb', suffix: ' lb' },
      { key: 'serving', label: 'serving', suffix: ' serving' },
    ]);
  });

  it('offers the fixed volume units for a per-100ml panel, since unitConvert resolves any of them', () => {
    expect(foodUnitOptionsFor(bare({ basis: 'per100ml', portions: [] }))).toEqual([
      { key: 'g', label: 'g', suffix: 'g' },
      { key: 'oz', label: 'oz', suffix: ' oz' },
      { key: 'lb', label: 'lb', suffix: ' lb' },
      { key: 'cup', label: 'cup', suffix: ' cup' },
      { key: 'tbsp', label: 'tbsp', suffix: ' tbsp' },
      { key: 'tsp', label: 'tsp', suffix: ' tsp' },
      { key: 'fl oz', label: 'fl oz', suffix: ' fl oz' },
      { key: 'ml', label: 'ml', suffix: ' ml' },
    ]);
  });

  it('leaves the calorie pill off a panel that states no calories', () => {
    const options = foodUnitOptionsFor(panel({ amounts: { proteinG: 3 } }));
    expect(options.find(o => o.key === 'cal')).toBeUndefined();
    expect(options.find(o => o.key === 'kj')).toBeUndefined();
    expect(options.find(o => o.key === 'protein')).toBeDefined();
    expect(options.find(o => o.key === 'fat')).toBeUndefined();
  });

  it('tells a nutrient amount apart from a unit of the food', () => {
    const options = foodUnitOptionsFor(panel({ amounts: { calorieKcal: 100, proteinG: 3 } }));
    expect(options.filter(isNutrientUnitOption).map(o => o.key)).toEqual(['cal', 'kj', 'protein']);
    expect(isNutrientUnitOption(options.find(o => o.key === 'g')!)).toBe(false);
  });

  it('does not duplicate a volume unit the panel already states as a portion', () => {
    const options = foodUnitOptionsFor(panel({ basis: 'per100ml', portions: [{ amount: 1, label: 'cup', grams: 240 }] }));
    expect(options.filter(o => o.key === 'cup')).toHaveLength(1);
  });

  it('adds a grams pill for a per-100ml panel once a volume has been weighed onto it', () => {
    // The exact shape `handleSaveWeighedPortion` writes when someone weighs a
    // "fl oz" amount of a drink or an ice cream (#2968's bug was that weighing
    // never recorded a usable density in the first place).
    const weighed = panel({ basis: 'per100ml', portions: [{ amount: 1, label: 'fl oz', grams: 20.45 }] });
    const options = foodUnitOptionsFor(weighed);
    expect(options).toContainEqual({ key: 'g', label: 'g', suffix: 'g' });
  });
});

describe('composeFoodAmount / parseFoodAmount', () => {
  const options = foodUnitOptionsFor(panel({ basis: 'per100ml', portions: [] }));

  it('composes a typed number and a unit into the amount text the panel reads', () => {
    expect(composeFoodAmount('1.5', options.find(o => o.key === 'cup'))).toBe('1.5 cup');
    expect(composeFoodAmount('', options.find(o => o.key === 'cup'))).toBe('');
    expect(composeFoodAmount('1.5', undefined)).toBe('');
  });

  it('parses a composed amount back into its number and unit key', () => {
    expect(parseFoodAmount('1.5 cup', options)).toEqual({ number: '1.5', unitKey: 'cup' });
    expect(parseFoodAmount('250 ml', options)).toEqual({ number: '250', unitKey: 'ml' });
  });

  it('reads a number typed without its leading zero, as a duplicated ".5 serving" is saved', () => {
    expect(parseFoodAmount('.5 cup', options)).toEqual({ number: '.5', unitKey: 'cup' });
    expect(parseFoodAmount('.5', options)).toBeNull();
  });

  it('refuses an amount shaped nothing like what these sheets write', () => {
    expect(parseFoodAmount('a splash', options)).toBeNull();
    expect(parseFoodAmount('1 lemon', options)).toBeNull();
  });
});

describe('describeRecalledAmount', () => {
  const recalled = (amount: string, dishMeasure: 'weight' | 'servings' | null) =>
    ({ amount, unitKey: null, number: '', dishMeasure });

  it('names the unit of a dish amount, which is stored as a bare number', () => {
    expect(describeRecalledAmount(recalled('250', 'weight'))).toBe('250 g');
    expect(describeRecalledAmount(recalled('1', 'servings'))).toBe('1 serving');
    expect(describeRecalledAmount(recalled('1.5', 'servings'))).toBe('1.5 servings');
  });

  it("leaves a food's amount as its own text", () => {
    expect(describeRecalledAmount(recalled('1.5 cup', null))).toBe('1.5 cup');
  });
});

describe('recallAmount', () => {
  const yogurt = panel({ portions: [{ amount: 1, label: 'cup', grams: 245 }] });

  it('opens a food on its last amount, split into the unit pill and the number', () => {
    expect(recallAmount({ amount: '250g', dishMeasure: null }, { kind: 'food', panel: yogurt, name: 'Greek yogurt' }))
      .toEqual({ amount: '250g', unitKey: 'g', number: '250', dishMeasure: null });
    expect(recallAmount({ amount: '1.5 cup', dishMeasure: null }, { kind: 'food', panel: yogurt, name: 'Greek yogurt' }))
      .toEqual({ amount: '1.5 cup', unitKey: 'cup', number: '1.5', dishMeasure: null });
  });

  it('recalls nothing for a food that was never logged', () => {
    expect(recallAmount(undefined, { kind: 'food', panel: yogurt, name: 'Greek yogurt' })).toBeNull();
    expect(recallAmount(null, { kind: 'food', panel: yogurt, name: 'Greek yogurt' })).toBeNull();
  });

  it('falls back to the default when the unit it was logged in is gone from the panel', () => {
    // Logged as "2 cup" against a panel that has since been replaced by one
    // stating no cup. A pre-filled amount Save then refuses is worse than an
    // empty field.
    const noCup = panel({ portions: [] });
    expect(recallAmount({ amount: '2 cup', dishMeasure: null }, { kind: 'food', panel: noCup, name: 'Greek yogurt' }))
      .toBeNull();
  });

  it('opens an amount that resolves but is not one of the pills on "Something else", text intact', () => {
    const bread = panel({ portions: [{ amount: 1, label: 'slice', grams: 30 }] });
    const recalled = recallAmount({ amount: '1/2 slice', dishMeasure: null }, { kind: 'food', panel: bread, name: 'Bread' });
    expect(recalled).toEqual({ amount: '1/2 slice', unitKey: 'other', number: '', dishMeasure: null });
    expect(scalePanelToAmount(bread, '1/2 slice', null, NOW)).not.toBeNull();
  });

  it('puts a whole-package scan back on the serving pill it re-measures by', () => {
    // `foodLogEntryEdit` reads "The whole package (2 servings)" as "2 servings".
    const stated = panel({ basis: 'perServing', servingGrams: null, portions: [] });
    expect(recallAmount({ amount: '2 servings', dishMeasure: null }, { kind: 'food', panel: stated, name: null }))
      .toEqual({ amount: '2 serving', unitKey: 'serving', number: '2', dishMeasure: null });
  });

  it('refuses a dish amount for a food, and a food amount for a dish', () => {
    expect(recallAmount({ amount: '2', dishMeasure: 'servings' }, { kind: 'food', panel: yogurt, name: null })).toBeNull();
    expect(recallAmount({ amount: '1 cup', dishMeasure: null }, { kind: 'dish', weighed: true, served: true })).toBeNull();
  });

  it('opens a dish on the measure and number it was last logged in', () => {
    expect(recallAmount({ amount: '320', dishMeasure: 'weight' }, { kind: 'dish', weighed: true, served: true }))
      .toEqual({ amount: '320', unitKey: null, number: '', dishMeasure: 'weight' });
    expect(recallAmount({ amount: '0.5', dishMeasure: 'servings' }, { kind: 'dish', weighed: false, served: true }))
      .toEqual({ amount: '0.5', unitKey: null, number: '', dishMeasure: 'servings' });
  });

  it('falls back when the dish can no longer answer the measure it was logged in', () => {
    // A plate weighed against a dish nobody has weighed since, or servings of
    // one that no longer says how many it makes.
    expect(recallAmount({ amount: '320', dishMeasure: 'weight' }, { kind: 'dish', weighed: false, served: true })).toBeNull();
    expect(recallAmount({ amount: '2', dishMeasure: 'servings' }, { kind: 'dish', weighed: true, served: false })).toBeNull();
  });
});

const _keyCheck: NutrientKey = 'calorieKcal';
void _keyCheck;

describe('logInstantFor', () => {
  const now = new Date(2026, 8, 27, 19, 42);

  it('stamps the logical today with the real moment', () => {
    // A dinner logged from the after-meal prompt used to reach Health as noon.
    expect(logInstantFor('2026-09-27', '2026-09-27', now).getTime()).toBe(now.getTime());
  });

  it('keeps the real moment in the grace window, when the calendar date has moved on', () => {
    // 1:30 AM on the 28th under a 3 AM reset is still the logical 27th; the
    // entry keeps its real instant and addEntry keys it back onto the 27th.
    const small = new Date(2026, 8, 28, 1, 30);
    expect(logInstantFor('2026-09-27', '2026-09-27', small).getTime()).toBe(small.getTime());
  });

  it('stamps any other day at noon on that day', () => {
    const at = logInstantFor('2026-09-25', '2026-09-27', now);
    expect([at.getFullYear(), at.getMonth(), at.getDate(), at.getHours(), at.getMinutes()])
      .toEqual([2026, 8, 25, 12, 0]);
  });

  it('hands back a copy, never the clock it was given', () => {
    const at = logInstantFor('2026-09-27', '2026-09-27', now);
    at.setHours(0);
    expect(now.getHours()).toBe(19);
  });
});

describe('remeasureEntry', () => {
  const chocolate = panel({
    amounts: { calorieKcal: 500, proteinG: 10, fatG: 30, sugarG: 50 },
    portions: [{ amount: 1, label: 'square', grams: 5 }],
  });
  const at = (grams: number) => {
    const helping = scalePanelToAmount(chocolate, `${grams} g`, null, NOW)!;
    return entry({
      label: 'FILLED milk chocolate bar, TONY\'S CHOCOLONELY', quantity: `${grams} g`, grams,
      nutrition: helping.nutrition, sourcePanel: chocolate,
    });
  };

  it('scales an unfiled database food from its kept panel: 10 g to 23 g is 2.3 times the nutrients', () => {
    const before = at(10);
    const result = remeasureEntry(before, null, '23 g', NOW);
    if (!result.ok) throw new Error(result.reason);
    const { fields } = result;
    expect(before.nutrition.amounts).toEqual({ calorieKcal: 50, proteinG: 1, fatG: 3, sugarG: 5 });
    expect(fields.nutrition.amounts).toEqual({ calorieKcal: 115, proteinG: 2.3, fatG: 6.9, sugarG: 11.5 });
    for (const key of ['calorieKcal', 'proteinG', 'fatG', 'sugarG'] as const) {
      expect(fields.nutrition.amounts[key]! / before.nutrition.amounts[key]!).toBeCloseTo(2.3, 5);
    }
    expect(fields).toMatchObject({ quantity: '23 g', grams: 23, sourcePanel: chocolate });
    expect(result.approximate).toBe(false);
  });

  it('measures against the record, not the stored helping, so a round trip loses nothing', () => {
    const there = remeasureEntry(at(10), null, '23 g', NOW);
    if (!there.ok) throw new Error(there.reason);
    const back = remeasureEntry({ ...at(10), ...there.fields }, null, '10 g', NOW);
    expect(back.ok && back.fields.nutrition.amounts).toEqual(at(10).nutrition.amounts);
  });

  it('measures a portion the record lists', () => {
    const result = remeasureEntry(at(10), null, '2 square', NOW);
    if (!result.ok) throw new Error(result.reason);
    expect(result.fields.grams).toBe(10);
    expect(result.fields.nutrition.amounts.calorieKcal).toBe(50);
  });

  it('measures a linked entry against its catalog panel and drops the kept one, as Save does', () => {
    const linked = entry({ itemId: 'item-choc', quantity: '10 g', grams: 10, sourcePanel: null });
    const result = remeasureEntry(linked, chocolate, '23 g', NOW);
    expect(result.ok && result.fields.nutrition.amounts.calorieKcal).toBe(115);
    expect(result.ok && result.fields.sourcePanel).toBeNull();
  });

  it('refuses what the app would not reopen, each with its own reason', () => {
    const why = (r: ReturnType<typeof remeasureEntry>) => (r.ok ? 'ok' : r.reason);
    expect(why(remeasureEntry(entry({ recipeId: 'r1', quantity: '2 servings' }), null, '100 g', NOW))).toMatch(/dish/);
    expect(why(remeasureEntry(entry({ quantity: 'a bowl of ramen', sourcePanel: null }), null, '100 g', NOW))).toMatch(/no food record/);
    expect(why(remeasureEntry(entry({ itemId: 'gone', quantity: '10 g' }), null, '23 g', NOW))).toMatch(/no longer there/);
    expect(why(remeasureEntry(at(10), null, 'a handful', NOW))).toMatch(/cannot be measured/);
    expect(why(remeasureEntry(at(10), null, '  ', NOW))).toMatch(/cannot be measured/);
  });

  it('never keeps an estimate\'s whole as a record to measure against', () => {
    const estimate = entry({ quantity: '1 bowl', sourcePanel: panel({ source: 'estimated', basis: 'perServing' }) });
    expect(remeasureEntry(estimate, null, '200 g', NOW).ok).toBe(false);
  });
});

describe('isDescriptionDraft', () => {
  it('treats a food name as cheap to retype', () => {
    expect(isDescriptionDraft('')).toBe(false);
    expect(isDescriptionDraft('  egg ')).toBe(false);
    expect(isDescriptionDraft('oat milk')).toBe(false);
  });

  it('treats a meal description as a draft worth keeping', () => {
    expect(isDescriptionDraft('chicken burrito with rice')).toBe(true);
    expect(isDescriptionDraft('pad  thai   takeout')).toBe(true);
  });
});

describe('remeasureDishEntry', () => {
  const figures = (total: number): DishFigures => ({
    total: { calorieKcal: total, sodiumMg: total * 2 },
    perServing: { calorieKcal: total / 4, sodiumMg: total / 2 },
    servings: 4,
    cookedGrams: 2000,
  });
  const dishEntry = (over: Partial<FoodLogEntry> = {}): FoodLogEntry => ({
    id: 'e1', dayKey: '2026-10-13', atISO: '2026-10-13T20:00:00.000Z', slot: 'dinner', label: 'Hot pot',
    quantity: '1 serving', grams: 500, recipeId: 'r1', healthSampleIds: [],
    nutrition: {
      basis: 'perServing', servingGrams: 500, servingText: '1 serving', amounts: { calorieKcal: 9999 },
      source: 'estimated', sourceId: null, portions: [], recordedAt: '2026-10-13T20:00:00.000Z',
    },
    ...over,
  } as FoodLogEntry);

  it('works the same servings out again from the corrected figures', () => {
    const r = remeasureDishEntry(dishEntry(), figures(800));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.fields.quantity).toBe('1 serving');
      expect(r.fields.nutrition.amounts.calorieKcal).toBe(200);
      expect(r.fields.nutrition.amounts.sodiumMg).toBe(400);
      expect(r.fields.grams).toBe(500);
    }
  });

  it('keeps a weighed plate as the same weight of the dish', () => {
    const r = remeasureDishEntry(dishEntry({ quantity: '500 g', nutrition: { ...dishEntry().nutrition, servingText: '500 g' } }), figures(800));
    expect(r.ok && r.fields.nutrition.amounts.calorieKcal).toBe(200);
  });

  it('refuses a food, a dish with extra lines, and a dish the rollup declined', () => {
    expect(remeasureDishEntry(dishEntry({ recipeId: undefined }), figures(800)).ok).toBe(false);
    expect(remeasureDishEntry(dishEntry({ quantity: '1 serving, plus a baguette' }), figures(800)).ok).toBe(false);
    expect(remeasureDishEntry(dishEntry(), null).ok).toBe(false);
  });
});

describe('savedMealRuns', () => {
  const at = '2026-04-05T12:00:00.000Z';
  const part = (id: string, o: Partial<FoodLogEntry> = {}) => ({
    type: 'entry' as const,
    entry: entry({ id, savedMealId: 'm1', savedMealName: 'Usual lunch', atISO: at, slot: 'lunch', ...o }),
  });
  const header = { type: 'header' as const, slot: 'lunch' as const };

  it('trays neighbouring entries from one meal at one moment, named by the snapshot', () => {
    const runs = savedMealRuns([header, part('a'), part('b'), part('c')]);
    expect(runs.get('a')).toEqual({ position: 'first', name: 'Usual lunch', count: 3, entryIds: ['a', 'b', 'c'] });
    expect(runs.get('b')?.position).toBe('middle');
    expect(runs.get('c')?.position).toBe('last');
  });

  it('leaves a run of one, and entries with no saved meal, as plain rows', () => {
    const plain = { type: 'entry' as const, entry: entry({ id: 'p' }) };
    expect(savedMealRuns([header, part('a'), plain]).size).toBe(0);
    expect(savedMealRuns([header, plain, plain]).size).toBe(0);
  });

  it('makes two trays of the same meal logged at two moments, and splits a run an entry was dragged out of', () => {
    const later = '2026-04-05T18:00:00.000Z';
    const two = savedMealRuns([header, part('a'), part('b'), part('c', { atISO: later }), part('d', { atISO: later })]);
    expect(two.get('b')?.position).toBe('last');
    expect(two.get('c')?.position).toBe('first');
    const plain = { type: 'entry' as const, entry: entry({ id: 'p' }) };
    const split = savedMealRuns([header, part('a'), plain, part('b'), part('c')]);
    expect(split.has('a')).toBe(false);
    expect(split.get('b')?.count).toBe(2);
  });

  it('never carries a tray across a meal header', () => {
    const dinner = { type: 'header' as const, slot: 'dinner' as const };
    const runs = savedMealRuns([header, part('a'), dinner, part('b')]);
    expect(runs.size).toBe(0);
  });
});

describe('saved meals and the estimator', () => {
  const item = (calorieKcal: number, proteinG?: number) => ({
    label: 'x', recipeId: null, itemId: null, productId: null, quantity: '1', grams: null,
    nutrition: { amounts: { calorieKcal, ...(proteinG === undefined ? {} : { proteinG }) }, source: 'manual' },
  }) as never;

  it('sums only the nutrients every item states', () => {
    const { savedMealAmounts } = require('../utils/foodLog');
    expect(savedMealAmounts([item(100, 5), item(50)])).toEqual({ calorieKcal: 150 });
  });

  it('finds a saved meal through an amount and a typo', () => {
    const { savedMealsMatching } = require('../utils/foodLog');
    const meals = [{ id: '1', name: "Za'atar roasted vegetables", items: [], createdAt: '' }];
    expect(savedMealsMatching(meals, '122g zataar roasted vegetables')).toHaveLength(1);
  });
});

describe('foodSearchKeys', () => {
  it('searches nothing for empty text', () => {
    expect(foodSearchKeys('  ')).toEqual([]);
  });

  it('also searches the food after a leading amount', () => {
    expect(foodSearchKeys('10g sugar')).toEqual(['10g sugar', 'sugar']);
    expect(foodSearchKeys('2 cups oat milk')).toEqual(['2 cups oat milk', 'oat milk']);
  });

  it('keeps a number that is part of the name', () => {
    expect(foodSearchKeys('2% milk')).toEqual(['2% milk']);
    expect(foodSearchKeys('sugar')).toEqual(['sugar']);
  });
});

describe('typedGrams', () => {
  it('reads grams typed before a food', () => {
    expect(typedGrams('10g sugar')).toBe('10');
    expect(typedGrams('2.5 grams oat milk')).toBe('2.5');
  });

  it('reads nothing else', () => {
    expect(typedGrams('10g')).toBeNull();
    expect(typedGrams('2 cups sugar')).toBeNull();
    expect(typedGrams('10 sugar')).toBeNull();
    expect(typedGrams('gum 10g')).toBeNull();
  });
});

describe('1 serving of a drink whose label states a volume and no weight', () => {
  const drink = (over: Partial<FoodNutrition> = {}) =>
    panel({ basis: 'per100ml', servingGrams: null, servingMl: 355, servingText: '12 fl oz (355 mL)', portions: [], amounts: { calorieKcal: 42 }, ...over });

  it('is exact in calories and weighs as water, flagged approximate', () => {
    const r = scalePanelToAmount(drink(), '1 serving', null);
    expect(r?.nutrition.amounts.calorieKcal).toBe(149.1);
    expect(r?.grams).toBe(355);
    expect(r?.approximate).toBe(true);
  });

  it('scales a count of servings', () => {
    const r = scalePanelToAmount(drink(), '2 servings', null);
    expect(r?.nutrition.amounts.calorieKcal).toBe(298.2);
    expect(r?.grams).toBe(710);
  });

  it('refuses a serving of a drink with no stated volume, as before', () => {
    expect(scalePanelToAmount(drink({ servingMl: null, servingText: '1 bottle' }), '1 serving', null)).toBeNull();
  });

  it('keeps a stated serving weight in place of the water fallback', () => {
    const r = scalePanelToAmount(drink({ servingGrams: 360 }), '1 serving', null);
    expect(r?.approximate).toBe(false);
  });

  it('offers the serving unit and says so in the hint', () => {
    expect(foodUnitOptionsFor(drink()).some(o => o.key === 'serving')).toBe(true);
    expect(foodUnitOptionsFor(drink({ servingMl: null })).some(o => o.key === 'serving')).toBe(false);
    expect(amountHint(drink())).toContain('or a number of servings');
  });
});
