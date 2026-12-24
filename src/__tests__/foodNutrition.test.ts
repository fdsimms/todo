import {
  addCustomPortion,
  catalogPanelWrite,
  describeFoodPanel,
  flOzToMl,
  mlToFlOz,
  nutritionFor,
  parseFoodNutrition,
  serializeFoodNutrition,
  describePanelFigures,
  panelLooksWrongFor,
} from '../utils/foodNutrition';
import { NUTRIENT_KEYS } from '../types';
import { HEALTH_NUTRIENT_METRICS } from '../utils/healthRules';
import type { FoodNutrition } from '../types';

const RECORDED_AT = '2026-09-09T12:00:00.000Z';

function nutrition(overrides: Partial<FoodNutrition> = {}): FoodNutrition {
  return {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 52, proteinG: 1.4 },
    portions: [],
    source: 'fdc',
    sourceId: '170000',
    recordedAt: RECORDED_AT,
    ...overrides,
  };
}

/** The stored column value for a blob, so a test can hand `parseFoodNutrition` something hand-shaped. */
function stored(blob: unknown): string {
  return JSON.stringify(blob);
}

describe('parseFoodNutrition', () => {
  it('reads back what serializeFoodNutrition wrote', () => {
    const original = nutrition({
      basis: 'perServing',
      servingGrams: 170,
      servingText: '1 container (170g)',
      amounts: { calorieKcal: 90, proteinG: 15, sugarG: 4, sodiumMg: 55 },
      source: 'openFoodFacts',
      sourceId: '0894700010045',
    });
    expect(parseFoodNutrition(serializeFoodNutrition(original))).toEqual(original);
  });

  it('keeps a food category through a round trip, and adds no key when there is none', () => {
    const withCategory = nutrition({ foodCategory: 'Vegetables and Vegetable Products' });
    expect(parseFoodNutrition(serializeFoodNutrition(withCategory))?.foodCategory)
      .toBe('Vegetables and Vegetable Products');
    const without = parseFoodNutrition(serializeFoodNutrition(nutrition({})));
    expect(without).not.toBeNull();
    expect('foodCategory' in without!).toBe(false);
  });

  it('keeps a NOVA group through a round trip, drops anything that is not 1 to 4, and adds no key otherwise', () => {
    expect(parseFoodNutrition(serializeFoodNutrition(nutrition({ novaGroup: 4 })))?.novaGroup).toBe(4);
    const bad = parseFoodNutrition(JSON.stringify({ ...nutrition({}), novaGroup: 7 }));
    expect(bad).not.toBeNull();
    expect('novaGroup' in bad!).toBe(false);
    expect('novaGroup' in parseFoodNutrition(serializeFoodNutrition(nutrition({})))!).toBe(false);
  });

  it('keeps an estimate\'s breakdown through a round trip, and adds no key when there is none', () => {
    const lines = [
      { label: 'Birch beer', amounts: { calorieKcal: 250, sugarG: 60 } },
      { label: 'Soft pretzel', amounts: { calorieKcal: 300 } },
    ];
    const withLines = nutrition({ source: 'estimated', breakdown: lines });
    expect(parseFoodNutrition(serializeFoodNutrition(withLines))?.breakdown).toEqual(lines);
    const without = parseFoodNutrition(serializeFoodNutrition(nutrition({})));
    expect('breakdown' in without!).toBe(false);
  });

  it('drops an unreadable breakdown line rather than failing the record', () => {
    const parsed = parseFoodNutrition(stored({
      ...nutrition({}),
      breakdown: [
        { label: '  ', amounts: { calorieKcal: 10 } },
        { label: 'No figures', amounts: {} },
        { label: 'Kept', amounts: { calorieKcal: 10, fatG: -1 } },
        'nonsense',
      ],
    }));
    expect(parsed?.breakdown).toEqual([{ label: 'Kept', amounts: { calorieKcal: 10 } }]);
    expect('breakdown' in parseFoodNutrition(stored({ ...nutrition({}), breakdown: [{ label: 'x', amounts: {} }] }))!).toBe(false);
  });

  it('answers null for an empty column, which is every row predating the migration', () => {
    expect(parseFoodNutrition(null)).toBeNull();
    expect(parseFoodNutrition(undefined)).toBeNull();
    expect(parseFoodNutrition('')).toBeNull();
  });

  it('shrugs at a blob it cannot read rather than throwing', () => {
    expect(parseFoodNutrition('not json at all')).toBeNull();
    expect(parseFoodNutrition('null')).toBeNull();
    expect(parseFoodNutrition('[]')).toBeNull();
    expect(parseFoodNutrition('"a string"')).toBeNull();
  });

  describe('the three things it refuses to do without', () => {
    it('refuses a record with no basis, since the figures would be unreadable', () => {
      expect(parseFoodNutrition(stored({ ...nutrition(), basis: undefined }))).toBeNull();
    });

    it('reads per100ml back, which is a drink and not a mistyped per100g', () => {
      // The two are not interchangeable: a beverage's panel is per 100ml, and
      // reading it as per 100g would be wrong by the drink's own density. A
      // record measured by volume also has no serving *weight* to carry.
      const drink = nutrition({
        basis: 'per100ml',
        servingGrams: null,
        servingText: '250ml',
        amounts: { calorieKcal: 46, sugarG: 11, caffeineMg: 32 },
      });
      // A volume in the serving text is read into `servingMl` on the way back
      // (a record saved before that field existed), and nothing else changes.
      expect(parseFoodNutrition(serializeFoodNutrition(drink))).toEqual({ ...drink, servingMl: 250 });
    });

    it('reads a portion table back, and drops only the rows it cannot use', () => {
      // A portion table is a set of independent facts, so one bad row costs
      // that one conversion where a missing basis would cost every figure.
      const withPortions = parseFoodNutrition(stored({
        ...nutrition(),
        portions: [
          { amount: 1, label: 'cup, chopped', grams: 160 },
          { amount: 10, label: 'rings', grams: 60 },
          { amount: 1, label: '', grams: 50 },
          { amount: 0, label: 'slice', grams: 9 },
          { amount: 1, label: 'slice', grams: 0 },
          'nope',
        ],
      }));
      expect(withPortions!.portions).toEqual([
        { amount: 1, label: 'cup, chopped', grams: 160 },
        { amount: 10, label: 'rings', grams: 60 },
      ]);
    });

    it('carries a self-weighed row\'s `custom` flag through, and never invents one', () => {
      const parsed = parseFoodNutrition(stored({
        ...nutrition(),
        portions: [
          { amount: 1, label: 'cup', grams: 240, custom: true },
          { amount: 1, label: 'cup, chopped', grams: 160 },
        ],
      }));
      expect(parsed!.portions).toEqual([
        { amount: 1, label: 'cup', grams: 240, custom: true },
        { amount: 1, label: 'cup, chopped', grams: 160 },
      ]);
    });

    it('reads a record written before portions existed as having none', () => {
      const legacy = { ...nutrition() } as Partial<FoodNutrition>;
      delete legacy.portions;
      expect(parseFoodNutrition(stored(legacy))!.portions).toEqual([]);
    });

    it('refuses a basis it does not recognise rather than picking one', () => {
      expect(parseFoodNutrition(stored({ ...nutrition(), basis: 'perOunce' }))).toBeNull();
    });

    it('refuses a record with no figures in it', () => {
      expect(parseFoodNutrition(stored({ ...nutrition(), amounts: {} }))).toBeNull();
      expect(parseFoodNutrition(stored({ ...nutrition(), amounts: undefined }))).toBeNull();
    });

    it('refuses a record this app never stamped', () => {
      expect(parseFoodNutrition(stored({ ...nutrition(), recordedAt: undefined }))).toBeNull();
      expect(parseFoodNutrition(stored({ ...nutrition(), recordedAt: '' }))).toBeNull();
    });
  });

  describe('an absent figure is unknown, never zero', () => {
    it('leaves a nutrient the source never mentioned absent', () => {
      const parsed = parseFoodNutrition(stored(nutrition({ amounts: { calorieKcal: 52 } })));
      expect(parsed!.amounts.calorieKcal).toBe(52);
      expect(parsed!.amounts.fiberG).toBeUndefined();
      expect('fiberG' in parsed!.amounts).toBe(false);
    });

    it('keeps a real zero, because a food containing no fat is a thing a source can state', () => {
      const parsed = parseFoodNutrition(stored(nutrition({ amounts: { calorieKcal: 52, fatG: 0 } })));
      expect(parsed!.amounts.fatG).toBe(0);
    });

    it('drops a figure that is not a usable number', () => {
      const parsed = parseFoodNutrition(
        stored(nutrition({ amounts: { calorieKcal: 52, proteinG: 'lots', fiberG: NaN, sugarG: -3 } as never }))
      );
      expect(parsed!.amounts).toEqual({ calorieKcal: 52 });
    });

    it('drops a nutrient this build has no unit for', () => {
      const parsed = parseFoodNutrition(
        stored(nutrition({ amounts: { calorieKcal: 52, omega3G: 2.4 } as never }))
      );
      expect(parsed!.amounts).toEqual({ calorieKcal: 52 });
    });
  });

  describe('serving weight', () => {
    it('keeps one the source stated', () => {
      expect(parseFoodNutrition(stored(nutrition({ servingGrams: 170 })))!.servingGrams).toBe(170);
    });

    it('refuses a weight of nothing, which could not scale anything', () => {
      expect(parseFoodNutrition(stored(nutrition({ servingGrams: 0 })))!.servingGrams).toBeNull();
      expect(parseFoodNutrition(stored(nutrition({ servingGrams: -5 })))!.servingGrams).toBeNull();
    });

    it('degrades an unreadable weight rather than dropping the whole record', () => {
      const parsed = parseFoodNutrition(stored(nutrition({ servingGrams: 'about 6oz' as never })));
      expect(parsed).not.toBeNull();
      expect(parsed!.servingGrams).toBeNull();
    });

    it('keeps the printed serving as text and never treats it as the number', () => {
      const parsed = parseFoodNutrition(stored(nutrition({ servingText: '2 cookies', servingGrams: 30 })));
      expect(parsed!.servingText).toBe('2 cookies');
      expect(parsed!.servingGrams).toBe(30);
    });
  });

  describe('package weight', () => {
    it('keeps one the person typed, and adds no key without one', () => {
      expect(parseFoodNutrition(stored(nutrition({ packageGrams: 227 })))!.packageGrams).toBe(227);
      expect('packageGrams' in parseFoodNutrition(stored(nutrition()))!).toBe(false);
    });

    it('drops a weight of nothing or an unreadable one without dropping the record', () => {
      for (const bad of [0, -5, '8 oz']) {
        const parsed = parseFoodNutrition(stored(nutrition({ packageGrams: bad as never })));
        expect(parsed).not.toBeNull();
        expect('packageGrams' in parsed!).toBe(false);
      }
    });
  });

  describe('provenance', () => {
    it.each(['fdc', 'openFoodFacts', 'manual', 'estimated'] as const)('keeps a known source (%s)', source => {
      expect(parseFoodNutrition(stored(nutrition({ source })))!.source).toBe(source);
    });

    it('demotes a source it cannot explain to the weakest claim rather than dropping the record', () => {
      const parsed = parseFoodNutrition(stored({ ...nutrition(), source: 'someFutureDatabase' }));
      expect(parsed).not.toBeNull();
      expect(parsed!.source).toBe('estimated');
    });

    it('never promotes an unknown source to one that asserts a person typed it', () => {
      expect(parseFoodNutrition(stored({ ...nutrition(), source: undefined }))!.source).not.toBe('manual');
    });

    it('drops a source id that is not one', () => {
      expect(parseFoodNutrition(stored(nutrition({ sourceId: 12345 as never })))!.sourceId).toBeNull();
    });
  });
});

describe('serializeFoodNutrition', () => {
  it('writes an empty column for no record, which is what parse answers null for', () => {
    expect(serializeFoodNutrition(null)).toBeNull();
  });

  it('writes something parse can read', () => {
    expect(parseFoodNutrition(serializeFoodNutrition(nutrition()))).toEqual(nutrition());
  });
});

describe('addCustomPortion', () => {
  it('appends a self-weighed row and marks it custom', () => {
    const base = nutrition({ portions: [{ amount: 1, label: 'container', grams: 150 }] });
    const updated = addCustomPortion(base, 'cup', 1, 240);
    expect(updated!.portions).toEqual([
      { amount: 1, label: 'container', grams: 150 },
      { amount: 1, label: 'cup', grams: 240, custom: true },
    ]);
    // Everything else about the record is untouched.
    expect(updated!.amounts).toBe(base.amounts);
    expect(updated!.source).toBe(base.source);
  });

  it('divides through the amount actually weighed, not just "1"', () => {
    // "2 cups weighed 480g" is a fact about one cup, same as a stated
    // FoodPortion row where `amount` isn't always 1 ("10 rings = 60g").
    const updated = addCustomPortion(nutrition(), 'cup', 2, 480);
    expect(updated!.portions).toEqual([{ amount: 2, label: 'cup', grams: 480, custom: true }]);
  });

  it('refuses a blank label, and a zero or negative amount or weight', () => {
    expect(addCustomPortion(nutrition(), '  ', 1, 240)).toBeNull();
    expect(addCustomPortion(nutrition(), 'cup', 0, 240)).toBeNull();
    expect(addCustomPortion(nutrition(), 'cup', -1, 240)).toBeNull();
    expect(addCustomPortion(nutrition(), 'cup', 1, 0)).toBeNull();
    expect(addCustomPortion(nutrition(), 'cup', 1, -240)).toBeNull();
    expect(addCustomPortion(nutrition(), 'cup', NaN, 240)).toBeNull();
  });

  it('trims the label', () => {
    expect(addCustomPortion(nutrition(), '  cup  ', 1, 240)!.portions).toEqual([
      { amount: 1, label: 'cup', grams: 240, custom: true },
    ]);
  });
});

describe('nutritionFor', () => {
  const itemFigures = nutrition({ amounts: { calorieKcal: 59 }, source: 'fdc' });
  const boxFigures = nutrition({ amounts: { calorieKcal: 90 }, source: 'openFoodFacts' });

  it('prefers the box in hand over the generic catalog row', () => {
    expect(nutritionFor({ nutrition: itemFigures }, { nutrition: boxFigures })).toBe(boxFigures);
  });

  it('falls back to the item when the box has nothing of its own', () => {
    expect(nutritionFor({ nutrition: itemFigures }, { nutrition: null })).toBe(itemFigures);
  });

  it('answers the item when there is no box at all', () => {
    expect(nutritionFor({ nutrition: itemFigures })).toBe(itemFigures);
    expect(nutritionFor({ nutrition: itemFigures }, null)).toBe(itemFigures);
  });

  it('answers null when neither knows anything, rather than an empty panel', () => {
    expect(nutritionFor({ nutrition: null }, { nutrition: null })).toBeNull();
    expect(nutritionFor(null)).toBeNull();
    expect(nutritionFor(undefined)).toBeNull();
  });
});

describe('the vocabulary lines up with the health rules', () => {
  // The containment itself — a home in NutrientKey for every nutrient a health
  // rule can watch — is enforced by the compiler now, by HealthNutrientMetric's
  // own constraint in types/index.ts. A ninth metric with nowhere to live fails
  // `tsc` on that line rather than failing here, which is the stronger place
  // for it: the build can't be skipped and it names the offending metric.
  //
  // What is still worth asserting at runtime is that NUTRIENT_KEYS actually
  // lists what the type declares. The array is hand-written beside the union,
  // and nothing about the type stops it going stale — a key added to one and
  // not the other type-checks perfectly and silently drops that nutrient from
  // every walk over the list, which is how a panel loses a row.
  it('lists every metric a health rule can watch', () => {
    for (const metric of HEALTH_NUTRIENT_METRICS) {
      expect(NUTRIENT_KEYS).toContain(metric);
    }
  });

  it('lists each key exactly once', () => {
    expect(new Set(NUTRIENT_KEYS).size).toBe(NUTRIENT_KEYS.length);
  });
});

describe('describeFoodPanel', () => {
  it('leads with calories, which is what somebody is looking for', () => {
    expect(describeFoodPanel(nutrition({ amounts: { calorieKcal: 77, proteinG: 2 } })))
      .toBe('77 cal per 100g, 2 nutrients');
  });

  it('names the basis a drink is measured in', () => {
    expect(describeFoodPanel(nutrition({ basis: 'per100ml', amounts: { calorieKcal: 46 } })))
      .toBe('46 cal per 100ml, 1 nutrient');
  });

  it('falls back to a count when the food reports no calories at all', () => {
    // Real rows do this: FoodData Central's Foundation entry for butter lists
    // 130 analysed nutrients with no energy among them.
    expect(describeFoodPanel(nutrition({ amounts: { fatG: 81, satFatG: 51 } })))
      .toBe('2 nutrients');
  });

  it('is null for a food with no record, which is not a food containing nothing', () => {
    expect(describeFoodPanel(null)).toBeNull();
  });
});

describe('catalogPanelWrite', () => {
  it('writes onto a row that has no figures of its own', () => {
    expect(catalogPanelWrite(null, nutrition())).toBe('write');
    expect(catalogPanelWrite(undefined, nutrition())).toBe('write');
  });

  it('calls it a replacement when the row already states figures, rather than refusing', () => {
    // A row carrying a bad transcription is exactly the row somebody wants to
    // correct from a database, so the answer is "ask", never "no".
    expect(catalogPanelWrite(nutrition(), nutrition({ source: 'openFoodFacts' }))).toBe('replace');
  });

  it('refuses a panel with nothing in it, whatever the row holds', () => {
    const empty = nutrition({ amounts: {} });
    expect(catalogPanelWrite(null, empty)).toBe('refuse');
    expect(catalogPanelWrite(nutrition(), empty)).toBe('refuse');
    expect(catalogPanelWrite(null, null)).toBe('refuse');
  });
});

describe('mlToFlOz / flOzToMl', () => {
  it('converts a known real-world amount', () => {
    // A US cup is 8 fl oz and 236.5882365 ml.
    expect(mlToFlOz(236.5882365)).toBeCloseTo(8, 5);
    expect(flOzToMl(8)).toBeCloseTo(236.5882365, 5);
  });

  it('round-trips without drifting', () => {
    expect(flOzToMl(mlToFlOz(300))).toBeCloseTo(300, 10);
    expect(mlToFlOz(flOzToMl(10))).toBeCloseTo(10, 10);
  });
});

describe('describePanelFigures', () => {
  const panel = (over: Partial<FoodNutrition>): FoodNutrition => ({
    basis: 'per100g', servingGrams: null, servingText: null, amounts: {}, source: 'fdc',
    sourceId: null, portions: [], recordedAt: '2026-10-08T12:00:00.000Z', ...over,
  } as FoodNutrition);

  it('reads a per-serving panel as printed', () => {
    expect(describePanelFigures(
      panel({ basis: 'perServing', servingText: '2 cookies', amounts: { satFatG: 2.5, sugarG: 11 } }),
      ['satFatG', 'sugarG'],
    )).toEqual(['Per serving (2 cookies)', 'Saturated fat 2.5g', 'Total sugars 11g']);
  });

  it('scales a per-100g panel to its stated serving, and says when one is not stated', () => {
    expect(describePanelFigures(
      panel({ servingGrams: 30, servingText: '1 bar (30g)', amounts: { satFatG: 10 } }),
      ['satFatG', 'addedSugarG'],
    )).toEqual(['Per serving (1 bar (30g))', 'Saturated fat 3g', 'Added sugars not stated']);
  });

  it('stays per 100g with no serving to scale to, and says nothing with nothing asked', () => {
    expect(describePanelFigures(panel({ amounts: { satFatG: 10 } }), ['satFatG'])).toEqual(['Per 100g', 'Saturated fat 10g']);
    expect(describePanelFigures(panel({}), [])).toBeNull();
    expect(describePanelFigures(null, ['satFatG'])).toBeNull();
  });
});

describe('panelLooksWrongFor', () => {
  const panel = (basis: FoodNutrition['basis'], calorieKcal: number, servingGrams: number | null = null): FoodNutrition =>
    ({ basis, servingGrams, amounts: { calorieKcal }, source: 'openFoodFacts', recordedAt: '2026-01-01T00:00:00.000Z' }) as unknown as FoodNutrition;

  it('flags chips scanned onto ketchup, and not two flavors of one food', () => {
    expect(panelLooksWrongFor(panel('per100g', 520), panel('per100g', 100))).toBe(true);
    expect(panelLooksWrongFor(panel('per100g', 437), panel('per100g', 468))).toBe(false);
  });

  it('works a per-serving panel out only when the serving weighs something, and says nothing when unsure', () => {
    expect(panelLooksWrongFor(panel('perServing', 260, 50), panel('per100g', 100))).toBe(true);
    expect(panelLooksWrongFor(panel('perServing', 260, null), panel('per100g', 100))).toBe(false);
    expect(panelLooksWrongFor(null, panel('per100g', 100))).toBe(false);
    expect(panelLooksWrongFor(panel('per100g', 520), undefined)).toBe(false);
  });

  it('does not compare a per-100ml panel with a per-100g one', () => {
    expect(panelLooksWrongFor(panel('per100ml', 500), panel('per100g', 100))).toBe(false);
  });
});

describe('serving volume', () => {
  it('keeps a stated one through a round trip, and adds no key without one', () => {
    const drink = nutrition({ basis: 'per100ml', servingGrams: null, servingMl: 355 });
    expect(parseFoodNutrition(serializeFoodNutrition(drink))!.servingMl).toBe(355);
    expect('servingMl' in parseFoodNutrition(serializeFoodNutrition(nutrition()))!).toBe(false);
  });

  it('reads one off the serving text of a record saved without it, when no serving weight is stated', () => {
    const old = (over: Partial<FoodNutrition>) => parseFoodNutrition(serializeFoodNutrition(nutrition({ basis: 'per100ml', servingGrams: null, ...over })))!;
    expect(old({ servingText: '12 fl oz (355 mL)' }).servingMl).toBe(355);
    expect(old({ servingText: '1 can (330ml)' }).servingMl).toBe(330);
    expect(old({ servingText: '12 fl oz' }).servingMl).toBeCloseTo(354.88, 1);
    expect('servingMl' in old({ servingText: '1 can' })).toBe(false);
    expect('servingMl' in old({ servingText: '2 cookies (30g)' })).toBe(false);
    expect('servingMl' in old({ servingText: null })).toBe(false);
  });

  it('leaves a record with a serving weight to answer through it', () => {
    const parsed = parseFoodNutrition(serializeFoodNutrition(nutrition({ servingGrams: 245, servingText: '1 cup (240ml)' })))!;
    expect('servingMl' in parsed).toBe(false);
  });

  it('prefers a stored volume to the one in the text', () => {
    const parsed = parseFoodNutrition(serializeFoodNutrition(nutrition({ servingGrams: null, servingMl: 330, servingText: '12 fl oz (355 mL)' })))!;
    expect(parsed.servingMl).toBe(330);
  });

  it('drops one that is not a positive number', () => {
    for (const bad of [0, -5, 'abc', null]) {
      expect('servingMl' in parseFoodNutrition(serializeFoodNutrition(nutrition({ servingMl: bad as never })))!).toBe(false);
    }
  });
});
