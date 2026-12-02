import {
  measureLineAmount,
  gramsForLine,
  panelMultiplier,
  portionsWithServing,
  unfixableQuantityReason,
  weighableLine,
} from '../utils/ingredientGrams';
import { addCustomPortion } from '../utils/foodNutrition';
import { parseQuantity } from '../utils/quantity';
import type { FoodNutrition, FoodPortion } from '../types';

/**
 * Onion's real portion table, copied from FoodData Central's `/food/170000`
 * (SR Legacy, "Onions, raw"). Kept whole rather than trimmed to the convenient
 * rows: the two `cup` entries disagreeing by 45g and the `medium` sitting
 * beside `slice, medium` are exactly the ambiguities this module exists to
 * refuse, so a tidied fixture would test nothing.
 */
const ONION: FoodPortion[] = [
  { amount: 1, label: 'cup, chopped', grams: 160 },
  { amount: 1, label: 'cup, sliced', grams: 115 },
  { amount: 1, label: 'tbsp chopped', grams: 10 },
  { amount: 1, label: 'large', grams: 150 },
  { amount: 1, label: 'medium (2-1/2" dia)', grams: 110 },
  { amount: 1, label: 'small', grams: 70 },
  { amount: 1, label: 'slice, medium (1/8" thick)', grams: 14 },
  { amount: 1, label: 'slice, thin', grams: 9 },
  { amount: 10, label: 'rings', grams: 60 },
];

/** A food whose volume portions all agree, so no prep clause is needed. */
const FLOUR: FoodPortion[] = [{ amount: 1, label: 'cup', grams: 125 }];

function grams(quantity: string, prep: string | null = null, portions = ONION): number | null {
  return gramsForLine(parseQuantity(quantity), prep, portions);
}

describe('a line already written as a mass', () => {
  it('needs no portion table at all', () => {
    expect(grams('500 g', null, [])).toBe(500);
    expect(grams('1 kg', null, [])).toBe(1000);
  });

  it('converts an imperial mass', () => {
    expect(grams('1 lb', null, [])).toBeCloseTo(453.6, 1);
    expect(grams('8 oz', null, [])).toBeCloseTo(226.8, 1);
  });

  it('measures a bare sized container, which is a real weight', () => {
    // "14 oz can" is fourteen ounces.
    expect(grams('14 oz can', null, [])).toBeCloseTo(396.9, 1);
  });

  it('measures a counted container as the count times the size (#2918)', () => {
    // "2 14 oz cans" states how many tins and how much is in one. It is also
    // what a recipe's own "14 oz can" becomes at 2x, so refusing it dropped a
    // can that counted fine at 1x.
    expect(grams('2 14 oz cans', null, [])).toBeCloseTo(793.8, 1);
    expect(grams('3 400 g tins', null, [])).toBe(1200);
  });
});

describe('a drained sized container', () => {
  const BEANS: FoodPortion[] = [{ amount: 1, label: '14 oz can, drained', grams: 240 }];
  const DRAINED = 'drained and rinsed';

  it('weighs what the food\'s own table says one drained can holds', () => {
    expect(grams('14 oz can', DRAINED, BEANS)).toBe(240);
    expect(grams('2 14 oz cans', DRAINED, BEANS)).toBe(480);
  });

  it('scales a portion that states more than one can', () => {
    expect(grams('3 14 oz cans', 'drained', [{ amount: 2, label: '14 oz can, drained', grams: 480 }])).toBe(720);
  });

  it('keeps the whole net weight when the line is not drained', () => {
    expect(grams('2 14 oz cans', null, BEANS)).toBeCloseTo(793.8, 1);
    expect(grams('2 14 oz cans', 'rinsed', BEANS)).toBeCloseTo(793.8, 1);
  });

  it('keeps the whole net weight when the table has no drained row for that can', () => {
    expect(grams('2 14 oz cans', DRAINED, [])).toBeCloseTo(793.8, 1);
    // A different size must not borrow the 14 oz weight.
    expect(grams('2 28 oz cans', DRAINED, BEANS)).toBeCloseTo(1587.6, 1);
    // A plain "can" row is not a drained one.
    expect(grams('2 14 oz cans', DRAINED, [{ amount: 1, label: '14 oz can', grams: 400 }])).toBeCloseTo(793.8, 1);
  });

  it('refuses to pick between two drained rows that both fit', () => {
    const two: FoodPortion[] = [
      { amount: 1, label: '14 oz can, drained', grams: 240 },
      { amount: 1, label: 'can, 14 oz, drained and rinsed', grams: 225 },
    ];
    expect(grams('2 14 oz cans', DRAINED, two)).toBeCloseTo(793.8, 1);
  });
});

describe('a line written as a volume', () => {
  it('uses the food\'s own density when its portions agree', () => {
    // Flour lists one cup at 125g, so a half cup is 62.5g and two
    // tablespoons are that cup over eight.
    expect(grams('1 cup', null, FLOUR)).toBeCloseTo(125, 4);
    expect(grams('1/2 cup', null, FLOUR)).toBeCloseTo(62.5, 4);
    expect(grams('2 tbsp', null, FLOUR)).toBeCloseTo(15.6, 1);
  });

  it('refuses when the food\'s own portions disagree and nothing says which', () => {
    // A chopped cup of onion is 160g and a sliced one is 115g. Picking either
    // would be a 40% error on that line with nothing on screen to say so.
    expect(grams('2 cups')).toBeNull();
  });

  it('lets the prep clause settle a disagreement', () => {
    // The recipe already said which, in a field the line carries.
    expect(grams('2 cups', 'chopped')).toBeCloseTo(320, 4);
    expect(grams('2 cups', 'sliced')).toBeCloseTo(230, 4);
  });

  it('answers a unit the table does not list, from a prep that agrees', () => {
    // FoodData Central's own tbsp row for chopped onion is 10g, which is the
    // cup's 160 over sixteen, so this is reading the table rather than
    // extrapolating past it.
    expect(grams('3 tbsp', 'chopped')).toBeCloseTo(30, 1);
  });

  it('refuses a volume when the food lists no volume portion', () => {
    const bySizeOnly: FoodPortion[] = [{ amount: 1, label: 'large', grams: 150 }];
    expect(grams('1 cup', null, bySizeOnly)).toBeNull();
  });

  it('refuses a prep the table does not name', () => {
    expect(grams('2 cups', 'julienned')).toBeNull();
  });

  it('measures fl oz through the same density as cups, once it is a recognised volume', () => {
    // A cup of flour is 125g and a fluid ounce is a cup's own eighth, so 8 fl
    // oz should come back to the same weight as "1 cup" above.
    expect(grams('8 fl oz', null, FLOUR)).toBeCloseTo(125, 4);
    expect(grams('4 fl oz', null, FLOUR)).toBeCloseTo(62.5, 4);
  });

  it('reads a density off a portion whose own label is a two-word unit', () => {
    // A weighed custom portion is saved under the unit exactly as parsed —
    // "fl oz", not "fl" — so densityOf has to look up the whole label, not
    // just its first word ("fl" alone names nothing). This is the same food
    // as a cup of ice cream at roughly 0.69 g/ml.
    const iceCream: FoodPortion[] = [{ amount: 1, label: 'fl oz', grams: 20.45 }];
    expect(grams('1 fl oz', null, iceCream)).toBeCloseTo(20.45, 4);
    expect(grams('1 cup', null, iceCream)).toBeCloseTo(163.6, 1);
  });
});

describe('a line written as a count', () => {
  it('takes the size word as part of the match', () => {
    expect(grams('2 large')).toBeCloseTo(300, 4);
    expect(grams('1 small')).toBeCloseTo(70, 4);
  });

  it('prefers an exact label over one that merely contains the word', () => {
    // The table holds both `medium` and `slice, medium`. Matching the slice
    // would report a medium onion as fourteen grams.
    expect(grams('1 medium')).toBeCloseTo(110, 4);
  });

  it('divides a portion that states more than one', () => {
    // "10 rings = 60g", so one ring is six.
    expect(grams('5 rings')).toBeCloseTo(30, 4);
  });

  it('refuses a size the table has never heard of', () => {
    // The rule that matters: substituting the medium would silently shrink
    // what the recipe asked for.
    const mediumOnly: FoodPortion[] = [{ amount: 1, label: 'medium', grams: 110 }];
    expect(grams('2 large', null, mediumOnly)).toBeNull();
  });

  it('refuses a bare count while the table offers a choice of sizes', () => {
    // A table holding small, medium and large cannot answer "2 onions".
    expect(grams('2')).toBeNull();
  });

  it('answers a bare count when the food describes one whole item', () => {
    // "1 lemon" against a food offering only "1 fruit = 58g" substitutes
    // nothing: the recipe named no size and the table offers no choice. A
    // third of the demo seed's recipe lines are this shape.
    const lemon: FoodPortion[] = [{ amount: 1, label: 'fruit (2-1/8" dia)', grams: 58 }];
    expect(grams('2', null, lemon)).toBeCloseTo(116, 4);
  });

  it('does not answer a bare count off a volume row', () => {
    // "1 onion" is not one cup of onion.
    expect(grams('1', null, [{ amount: 1, label: 'cup, chopped', grams: 160 }])).toBeNull();
  });

  it('does not answer a bare count off a mass row either', () => {
    const table: FoodPortion[] = [
      { amount: 1, label: 'cup', grams: 172 },
      { amount: 1, label: 'oz', grams: 28.35 },
    ];
    expect(grams('2', null, table)).toBeNull();
    // A parenthesized size is a stated weight, not a bare count: 15 oz.
    expect(grams('1 (15-ounce) can', null, table)).toBeCloseTo(425.24, 1);
    // A whole-item row beside them still answers.
    expect(grams('2', null, [...table, { amount: 1, label: 'medium', grams: 110 }])).toBeCloseTo(220, 4);
  });

  it('is tolerant of plurals on both sides', () => {
    const cloves: FoodPortion[] = [{ amount: 1, label: 'clove', grams: 3 }];
    expect(grams('3 cloves', null, cloves)).toBeCloseTo(9, 4);
  });
});

describe('a range', () => {
  it('takes the low end rather than refusing', () => {
    // Matches what stepTimers decided for durations, and is the conservative
    // direction for a calorie count.
    expect(grams('1 to 2 cups', 'chopped')).toBeCloseTo(160, 4);
    expect(grams('100-200 g', null, [])).toBe(100);
  });
});

describe('the refusals', () => {
  it('refuses a line with no amount at all', () => {
    expect(grams('a pinch')).toBeNull();
    expect(grams('to taste')).toBeNull();
    expect(grams('')).toBeNull();
  });

  it('refuses the x2 notation, which parseQuantity already sets apart', () => {
    expect(grams('x2')).toBeNull();
  });

  it('never reads a counted container as its leading number', () => {
    // Two tins is not two ounces, and not fourteen either.
    expect(grams('2 14 oz cans', null, [])).not.toBeCloseTo(56.7, 0);
    expect(grams('2 14 oz cans', null, [])).not.toBeCloseTo(396.9, 0);
  });

  it('refuses a count when the food has no portions to match against', () => {
    expect(grams('2 large', null, [])).toBeNull();
  });

  it('refuses a zero or negative amount', () => {
    expect(grams('0 cups', 'chopped')).toBeNull();
  });
});

describe('weighableLine', () => {
  function panel(overrides: Partial<FoodNutrition> = {}): FoodNutrition {
    return {
      basis: 'per100g',
      servingGrams: null,
      servingText: null,
      amounts: { calorieKcal: 40 },
      portions: [],
      source: 'fdc',
      sourceId: '1',
      recordedAt: '2026-09-01T00:00:00.000Z',
      ...overrides,
    };
  }

  it('offers to weigh a volume the food has no portion for', () => {
    expect(weighableLine('2 cups', null, panel(), 'Onion'))
      .toEqual({ label: 'cup', amount: 2, text: '2 cups' });
  });

  it('offers to weigh a count the food has no portion for', () => {
    expect(weighableLine('3 cloves', null, panel(), 'Garlic'))
      .toEqual({ label: 'clove', amount: 3, text: '3 cloves' });
  });

  it('names the food itself when the line names no unit at all', () => {
    expect(weighableLine('2', null, panel(), 'Lemon')?.label).toBe('Lemon');
  });

  it('writes the amount back the way the line wrote it', () => {
    expect(weighableLine('1/2 cup', null, panel(), 'Flour')?.text).toBe('1/2 cup');
    expect(weighableLine('1.5 cups', null, panel(), 'Flour')?.text).toBe('1.5 cups');
  });

  it('does not offer where the line already resolves', () => {
    // A mass needs no portion table, so there is no gap to close.
    expect(weighableLine('200 g', null, panel(), 'Onion')).toBeNull();
    expect(weighableLine('1 cup', null, panel({ portions: FLOUR }), 'Flour')).toBeNull();
  });

  it('does not offer against a per-100ml panel, which portions cannot help', () => {
    // Relating a weight to a volume needs a density this app never has.
    expect(weighableLine('200 g', null, panel({ basis: 'per100ml' }), 'Milk')).toBeNull();
  });

  it('does not offer against a per-serving panel with no serving weight', () => {
    // The serving is what wants weighing there, not the ingredient.
    expect(weighableLine('2 cups', null, panel({ basis: 'perServing' }), 'Oats')).toBeNull();
  });

  it('does not offer a second whole-item row, which is what made the count ambiguous', () => {
    // Small, medium and large already on file: the recipe not saying which is
    // the problem, and one more row makes it worse rather than better.
    expect(weighableLine('2', null, panel({ portions: ONION }), 'Onion')).toBeNull();
  });

  it('has nothing to weigh for a counted container, which measures by its size', () => {
    expect(weighableLine('2 14 oz cans', null, panel(), 'Tomatoes')).toBeNull();
  });

  it('refuses an amount there is no number in', () => {
    expect(weighableLine('a pinch', null, panel(), 'Salt')).toBeNull();
    expect(weighableLine('', null, panel(), 'Salt')).toBeNull();
  });

  it('holds when the food already states a volume the line disagrees with', () => {
    // Onion's cups disagree by 45g, so its density is only settled by a prep
    // clause. A weighed cup with no clause cannot settle it either, and the
    // probe is what notices rather than a rule written here.
    expect(weighableLine('2 tbsp', null, panel({
      portions: [
        { amount: 1, label: 'cup, chopped', grams: 160 },
        { amount: 1, label: 'cup, sliced', grams: 115 },
      ],
    }), 'Onion')).toBeNull();
  });

  it('promises only a portion that resolves whatever it weighs', () => {
    // The offer is verified by re-running the refusal at two very different
    // weights, so a row that only resolves at one of them is never offered.
    const offered = weighableLine('2 cups', null, panel(), 'Onion')!;
    for (const g of [10, 240, 1000]) {
      const withRow = addCustomPortion(panel(), offered.label, offered.amount, g)!;
      expect(panelMultiplier('2 cups', null, withRow)).not.toBeNull();
    }
  });

  it('does not offer to weigh a serving, which no portion table can settle', () => {
    // "1.5 servings" against a per-serving panel already resolves (below), and
    // against any other basis with no serving weight, weighing the *food*
    // wouldn't help — it's the serving that's unweighed, not the ingredient.
    expect(weighableLine('1.5 servings', null, panel({ basis: 'perServing' }), 'Bar')).toBeNull();
    expect(weighableLine('1.5 servings', null, panel(), 'Bar')).toBeNull();
  });

  describe('a per-100ml panel and a volume amount', () => {
    // A per-100ml panel answers a volume line's nutrients straight from its
    // own volume math, with no portion table involved — so the line already
    // resolves and still has no weight. That's the one exception to "a
    // resolved line has nothing to weigh."
    it('offers to weigh it, even though the line already resolves for nutrients', () => {
      expect(weighableLine('500 ml', null, panel({ basis: 'per100ml' }), 'Juice'))
        .toEqual({ label: 'ml', amount: 500, text: '500 ml' });
    });

    it('does not offer once the food already states a weight for that volume', () => {
      const withWeight = panel({
        basis: 'per100ml',
        portions: [{ amount: 500, label: 'ml', grams: 515 }],
      });
      expect(weighableLine('500 ml', null, withWeight, 'Juice')).toBeNull();
      // A different volume the density still answers is just as settled.
      expect(weighableLine('1 l', null, withWeight, 'Juice')).toBeNull();
    });

    it('still refuses a weight-dimension amount, which no volume math can answer', () => {
      // Unchanged from before: relating a weight to a volume needs a density
      // this app never assumes, weighed or not.
      expect(weighableLine('200 g', null, panel({ basis: 'per100ml' }), 'Milk')).toBeNull();
    });
  });
});

describe('unfixableQuantityReason', () => {
  it('names a line with no leading number', () => {
    expect(unfixableQuantityReason('several large cloves')).toBe('noAmount');
    expect(unfixableQuantityReason('a pinch')).toBe('noAmount');
    expect(unfixableQuantityReason('to taste')).toBe('noAmount');
    expect(unfixableQuantityReason('')).toBe('noAmount');
  });

  it('is null for a counted container, which states how much one holds (#2918)', () => {
    // It used to be refused, and the sheet asked for "how much one holds"
    // off a line that says so.
    expect(unfixableQuantityReason('2 14 oz cans')).toBeNull();
  });

  it('is null for a bare container, which is a real weight', () => {
    expect(unfixableQuantityReason('14 oz can')).toBeNull();
  });

  it('is null once the line names a number a portion table could still answer', () => {
    expect(unfixableQuantityReason('3 cloves')).toBeNull();
    expect(unfixableQuantityReason('1.5 servings')).toBeNull();
    expect(unfixableQuantityReason('200 g')).toBeNull();
  });
});

describe('panelMultiplier and servings', () => {
  function panel(overrides: Partial<FoodNutrition> = {}): FoodNutrition {
    return {
      basis: 'per100g',
      servingGrams: null,
      servingText: null,
      amounts: { calorieKcal: 40 },
      portions: [],
      source: 'fdc',
      sourceId: '1',
      recordedAt: '2026-09-01T00:00:00.000Z',
      ...overrides,
    };
  }

  it('answers a serving count against a per-serving panel with no portion table at all', () => {
    // A packaged product states a serving, not a set of culinary measures, so
    // there is never a "serving" row to look up — the panel's own amounts
    // already are one serving.
    expect(panelMultiplier('1.5 servings', null, panel({ basis: 'perServing', portions: [] })))
      .toBe(1.5);
    expect(panelMultiplier('1 serving', null, panel({ basis: 'perServing', portions: [] })))
      .toBe(1);
  });

  it('scales a per-100g panel through its stated serving weight', () => {
    // 80g serving, 1.5 of them: 120g, i.e. 1.2x the per-100g figures.
    expect(panelMultiplier('1.5 servings', null, panel({ servingGrams: 80 })))
      .toBeCloseTo(1.2, 5);
  });

  it('refuses a serving count with no serving weight to scale by, apart from perServing', () => {
    expect(panelMultiplier('1.5 servings', null, panel({ basis: 'per100g', servingGrams: null })))
      .toBeNull();
    expect(panelMultiplier('1.5 servings', null, panel({ basis: 'per100ml', servingGrams: null })))
      .toBeNull();
  });

  it('reads a per-100ml panel’s serving weight as a mass, never as millilitres', () => {
    // A 40 g serving with no weighed volume can't become millilitres.
    expect(panelMultiplier('1 serving', null, panel({ basis: 'per100ml', servingGrams: 40 }))).toBeNull();
    // With a weighed cup (about 237 ml at 250 g), 40 g is about 38 ml.
    const weighed = panel({ basis: 'per100ml', servingGrams: 40, portions: [{ amount: 1, label: 'cup', grams: 250 }] });
    expect(panelMultiplier('1 serving', null, weighed)).toBeCloseTo(0.3785, 3);
  });

  it('refuses a zero or negative serving count', () => {
    expect(panelMultiplier('0 servings', null, panel({ basis: 'perServing' }))).toBeNull();
  });

  it('measures fl oz directly against a per-100ml panel, no portion table needed', () => {
    // A liquid needs no density: 12 fl oz is ~354.88 ml of it, straight off
    // the label's own basis.
    expect(panelMultiplier('12 fl oz', null, panel({ basis: 'per100ml' })))
      .toBeCloseTo(3.5488235475, 6);
  });

  it('measures a counted container of a liquid against a per-100ml panel', () => {
    expect(panelMultiplier('2 330 ml cans', null, panel({ basis: 'per100ml' }))).toBeCloseTo(6.6, 6);
  });

  it('still refuses a bare weight against a per-100ml panel', () => {
    // Oat milk's own drink is per 100ml, and a weight is a fact nobody
    // measured — this must not silently treat "12g" as "12ml".
    expect(panelMultiplier('12g', null, panel({ basis: 'per100ml' }))).toBeNull();
  });

  it('answers a weight against a per-100ml panel once a volume has been weighed onto it', () => {
    // The row `handleSaveWeighedPortion` writes after someone weighs "1 fl
    // oz" of a per-100ml food: 1 fl oz (29.5735 ml) at 20.45g is the same
    // ~0.69 g/ml as the ice cream in #2968. 100g of it is ~144.8 ml, so a
    // per-100ml panel's own figures scale by that over 100.
    const iceCream = panel({
      basis: 'per100ml',
      portions: [{ amount: 1, label: 'fl oz', grams: 20.45 }],
    });
    expect(panelMultiplier('100 g', null, iceCream)).toBeCloseTo(1.44614, 4);
    // A cup of it should agree with what a cup would measure directly, once
    // both are read off the same weighed density.
    expect(panelMultiplier('1 cup', null, iceCream))
      .toBeCloseTo(panelMultiplier('163.6 g', null, iceCream)!, 4);
  });
});

describe('a packaged food whose serving is a weighed volume', () => {
  const justEgg: FoodNutrition = {
    basis: 'perServing',
    servingGrams: 46,
    servingText: '3 Tbsp (46g)',
    amounts: { calorieKcal: 70 },
    portions: [],
    source: 'openFoodFacts',
    sourceId: '1',
    recordedAt: '2026-10-19T00:00:00.000Z',
  };

  it('answers a larger volume from the printed serving', () => {
    // 1/2 cup is 8 tbsp, so 8/3 servings.
    expect(panelMultiplier('1/2 cup', null, justEgg)).toBeCloseTo(8 / 3, 2);
    expect(weighableLine('1/2 cup', null, justEgg, 'Just Egg')).toBeNull();
  });

  it('adds nothing for a serving that is not a volume', () => {
    const pastries = { ...justEgg, servingText: '2 pastries' };
    expect(portionsWithServing(pastries)).toEqual([]);
    expect(panelMultiplier('1/2 cup', null, pastries)).toBeNull();
  });

  it('adds nothing without a serving weight', () => {
    expect(portionsWithServing({ ...justEgg, servingGrams: null })).toEqual([]);
  });

  it("never overrides a volume the table already states", () => {
    const stated = { ...justEgg, portions: FLOUR };
    expect(portionsWithServing(stated)).toBe(FLOUR);
  });
});

describe('measureLineAmount: a parenthesized container size', () => {
  it('weighs "2 (8-ounce) packages" as sixteen ounces, like "2 8-ounce packages"', () => {
    const a = measureLineAmount(parseQuantity('2 (8-ounce) packages'));
    const b = measureLineAmount(parseQuantity('2 8-ounce packages'));
    expect(a?.dimension).toBe('mass');
    expect(a?.base).toBeCloseTo(453.59, 1);
    expect(a).toEqual(b);
  });
});

describe('panelMultiplier with a serving stated as a volume', () => {
  const drink = (over: Partial<FoodNutrition> = {}): FoodNutrition => ({
    basis: 'per100ml',
    servingGrams: null,
    servingMl: 355,
    servingText: '12 fl oz (355 mL)',
    amounts: { calorieKcal: 42 },
    portions: [],
    source: 'openFoodFacts',
    sourceId: '1',
    recordedAt: '2026-09-01T00:00:00.000Z',
    ...over,
  });

  it('answers servings off a per-100ml panel', () => {
    expect(panelMultiplier('1 serving', null, drink())).toBeCloseTo(3.55);
    expect(panelMultiplier('2 servings', null, drink())).toBeCloseTo(7.1);
  });

  it('still refuses a serving with no stated volume or weight', () => {
    expect(panelMultiplier('1 serving', null, drink({ servingMl: null, servingText: '1 bottle' }))).toBeNull();
  });

  it('answers a volume against a per-serving panel with no serving weight', () => {
    const perServing = drink({ basis: 'perServing', amounts: { calorieKcal: 150 } });
    expect(panelMultiplier('355 ml', null, perServing)).toBeCloseTo(1);
    expect(panelMultiplier('177.5 ml', null, perServing)).toBeCloseTo(0.5);
  });
});
