import {
  applyFoodNutrition,
  applyLabelReading,
  buildPanelNutrition,
  emptyPanelForm,
  foodNutritionFieldCount,
  gramsToServingWeight,
  labelColumnFieldCount,
  invalidPanelFields,
  panelFormChanges,
  panelFormDirty,
  panelFormFrom,
  readPanelNumber,
  servingWeightToGrams,
  preferPerServing,
  switchPanelBasis,
  type PanelForm,
} from '../utils/nutritionPanelForm';
import type { FoodNutrition } from '../types';

describe('the processing group on the form', () => {
  const withGroup = (novaGroup: PanelForm['novaGroup']) => form({ amounts: { calorieKcal: '100' }, novaGroup });

  it('reads a stored group into the form and builds it back', () => {
    const stored = panelFormFrom({ ...panel(), novaGroup: 3 });
    expect(stored.novaGroup).toBe('3');
    expect(buildPanelNutrition(stored, null, NOW)?.novaGroup).toBe(3);
  });

  it('adds no key when blank, so clearing it clears it', () => {
    expect('novaGroup' in buildPanelNutrition(withGroup(''), { ...panel(), novaGroup: 2 }, NOW)!).toBe(false);
  });

  it('counts a change of group as dirty', () => {
    expect(panelFormDirty(withGroup('4'), withGroup(''))).toBe(true);
    expect(panelFormDirty(withGroup('4'), withGroup('4'))).toBe(false);
  });

  it('names what changed for the discard alert', () => {
    expect(panelFormChanges(withGroup('4'), withGroup(''))).toBe('NOVA group');
    expect(panelFormChanges(withGroup('4'), withGroup('4'))).toBe('');
  });

  it('lets a scan that states a group set it, and one that does not leave what was typed', () => {
    expect(applyFoodNutrition(withGroup(''), { ...panel(), novaGroup: 4 }).novaGroup).toBe('4');
    expect(applyFoodNutrition(withGroup('2'), panel()).novaGroup).toBe('2');
  });
});

describe('the package weight on the form', () => {
  const withPack = (packageGrams: string) => form({ amounts: { calorieKcal: '100' }, packageGrams });

  it('reads a stored weight into the form and builds it back', () => {
    const stored = panelFormFrom({ ...panel(), packageGrams: 227 });
    expect(stored.packageGrams).toBe('227');
    expect(buildPanelNutrition(stored, null, NOW)?.packageGrams).toBe(227);
  });

  it('adds no key when blank, so clearing it clears it', () => {
    expect('packageGrams' in buildPanelNutrition(withPack(''), { ...panel(), packageGrams: 227 }, NOW)!).toBe(false);
  });

  it('refuses a weight it cannot read or that is zero, like a serving weight', () => {
    expect(invalidPanelFields(withPack('8 oz'))).toEqual(['packageGrams']);
    expect(invalidPanelFields(withPack('0'))).toEqual(['packageGrams']);
    expect(invalidPanelFields(withPack('227'))).toEqual([]);
  });

  it('counts a change as dirty', () => {
    expect(panelFormDirty(withPack('227'), withPack(''))).toBe(true);
    expect(panelFormDirty(withPack('227'), withPack('227'))).toBe(false);
  });

  it('is left alone by a barcode fill, which never states one', () => {
    expect(applyFoodNutrition(withPack('227'), panel()).packageGrams).toBe('227');
  });
});

const NOW = new Date('2026-03-04T09:00:00.000Z');

type FormOverrides = Partial<Omit<PanelForm, 'amounts'>> & { amounts?: Partial<PanelForm['amounts']> };

function form(overrides: FormOverrides = {}): PanelForm {
  const base = emptyPanelForm();
  return { ...base, ...overrides, amounts: { ...base.amounts, ...overrides.amounts } };
}

function panel(overrides: Partial<FoodNutrition> = {}): FoodNutrition {
  return {
    basis: 'per100g',
    servingGrams: 30,
    servingText: '2 cookies (30g)',
    amounts: { calorieKcal: 480, fatG: 21 },
    source: 'fdc',
    sourceId: '167512',
    portions: [{ amount: 1, label: 'cookie', grams: 15 }],
    recordedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('the raw and cooked ratio on the form', () => {
  const withRatio = (cookedPerRaw: string, cookedState: PanelForm['cookedState'] = 'raw', basis: PanelForm['basis'] = 'per100g') =>
    form({ amounts: { calorieKcal: '100' }, basis, cookedPerRaw, cookedState });

  it('reads a stored ratio into the form and builds it back', () => {
    const stored = panelFormFrom({ ...panel(), cooking: { panelState: 'cooked', cookedPerRaw: 2.8 } });
    expect(stored.cookedPerRaw).toBe('2.8');
    expect(stored.cookedState).toBe('cooked');
    expect(buildPanelNutrition(stored, null, NOW)?.cooking).toEqual({ panelState: 'cooked', cookedPerRaw: 2.8 });
  });

  it('adds no key when blank, so clearing it clears it', () => {
    const built = buildPanelNutrition(withRatio(''), { ...panel(), cooking: { panelState: 'raw', cookedPerRaw: 2.8 } }, NOW)!;
    expect('cooking' in built).toBe(false);
  });

  it('refuses a ratio it cannot read or that is out of range', () => {
    expect(invalidPanelFields(withRatio('2,8x'))).toEqual(['cookedPerRaw']);
    expect(invalidPanelFields(withRatio('0'))).toEqual(['cookedPerRaw']);
    expect(invalidPanelFields(withRatio('280'))).toEqual(['cookedPerRaw']);
    expect(invalidPanelFields(withRatio('2,8'))).toEqual([]);
  });

  it('drops the ratio from a drink, which has no weight to scale', () => {
    expect('cooking' in buildPanelNutrition(withRatio('2.8', 'raw', 'per100ml'), null, NOW)!).toBe(false);
  });

  it('counts a changed ratio or state as an edit, but not the state of a blank one', () => {
    const base = withRatio('');
    expect(panelFormDirty(withRatio('2.8'), base)).toBe(true);
    expect(panelFormDirty({ ...base, cookedState: 'cooked' }, base)).toBe(false);
    expect(panelFormDirty(withRatio('2.8', 'cooked'), withRatio('2.8'))).toBe(true);
  });

  it('keeps a typed ratio when a barcode or a photo fills the form', () => {
    const typed = withRatio('2.8', 'cooked');
    expect(applyFoodNutrition(typed, panel()).cookedPerRaw).toBe('2.8');
    expect(applyFoodNutrition(typed, panel()).cookedState).toBe('cooked');
  });
});

describe('readPanelNumber', () => {
  it('reads a blank field as unknown rather than as zero', () => {
    // The distinction the whole record is shaped around: a label that didn't
    // state fibre is not a food containing none.
    expect(readPanelNumber('')).toBeNull();
    expect(readPanelNumber('   ')).toBeNull();
  });

  it('keeps a typed zero, which is a real thing for a label to say', () => {
    expect(readPanelNumber('0')).toBe(0);
  });

  it('reads decimals, in either separator', () => {
    expect(readPanelNumber('2.5')).toBe(2.5);
    expect(readPanelNumber('2,5')).toBe(2.5);
    expect(readPanelNumber('.5')).toBe(0.5);
  });

  it('refuses anything it would have to guess at', () => {
    // "12g" in particular: dropping the unit assumes which figure was meant,
    // which is the approximation this feature exists not to make.
    expect(readPanelNumber('12g')).toBe('invalid');
    expect(readPanelNumber('abt 12')).toBe('invalid');
    expect(readPanelNumber('-4')).toBe('invalid');
    expect(readPanelNumber('-')).toBe('invalid');
    expect(readPanelNumber('1e3')).toBe('invalid');
  });
});

describe('panelFormFrom', () => {
  it('brings back every stated figure and leaves the rest blank', () => {
    const f = panelFormFrom(panel());
    expect(f.amounts.calorieKcal).toBe('480');
    expect(f.amounts.fatG).toBe('21');
    expect(f.amounts.fiberG).toBe('');
    expect(f.servingText).toBe('2 cookies (30g)');
    expect(f.servingGrams).toBe('30');
    expect(f.basis).toBe('per100g');
  });

  it('is blank throughout for a food with no record', () => {
    const f = panelFormFrom(null);
    expect(f.servingGrams).toBe('');
    expect(Object.values(f.amounts).every(v => v === '')).toBe(true);
  });

  it('round-trips a stated zero as a zero and an absence as a blank', () => {
    const f = panelFormFrom(panel({ amounts: { fatG: 0 } }));
    expect(f.amounts.fatG).toBe('0');
    expect(f.amounts.proteinG).toBe('');
    expect(buildPanelNutrition(f, null, NOW)?.amounts).toEqual({ fatG: 0 });
  });
});

describe('emptyPanelForm', () => {
  it('starts on per serving, the US label column', () => {
    expect(emptyPanelForm().basis).toBe('perServing');
    expect(panelFormFrom(null).basis).toBe('perServing');
  });
});

describe('invalidPanelFields', () => {
  it('names nothing for a blank form', () => {
    expect(invalidPanelFields(emptyPanelForm())).toEqual([]);
  });

  it('names each unreadable nutrient in label order', () => {
    const bad = invalidPanelFields(form({ amounts: { proteinG: 'lots', fatG: '3g' } }));
    expect(bad).toEqual(['fatG', 'proteinG']);
  });

  it('refuses a serving that weighs nothing, which scales nothing', () => {
    expect(invalidPanelFields(form({ servingGrams: '0' }))).toEqual(['servingGrams']);
    expect(invalidPanelFields(form({ servingGrams: 'about 30' }))).toEqual(['servingGrams']);
    expect(invalidPanelFields(form({ servingGrams: '30' }))).toEqual([]);
  });
});

describe('panelFormDirty', () => {
  it('is false for an untouched form and true once anything changes', () => {
    const baseline = panelFormFrom(panel());
    expect(panelFormDirty(panelFormFrom(panel()), baseline)).toBe(false);
    expect(panelFormDirty(form({ ...baseline, basis: 'perServing' }), baseline)).toBe(true);
    expect(panelFormDirty(
      { ...baseline, amounts: { ...baseline.amounts, fiberG: '2' } },
      baseline,
    )).toBe(true);
  });

  it('ignores whitespace, which is not an edit', () => {
    const baseline = panelFormFrom(panel());
    expect(panelFormDirty({ ...baseline, servingGrams: ' 30 ' }, baseline)).toBe(false);
  });
});

describe('buildPanelNutrition', () => {
  it('stores only what was filled in', () => {
    const built = buildPanelNutrition(
      form({ amounts: { calorieKcal: '120', sodiumMg: '0' } }),
      null,
      NOW,
    );
    expect(built?.amounts).toEqual({ calorieKcal: 120, sodiumMg: 0 });
    expect(built?.recordedAt).toBe(NOW.toISOString());
  });

  it('answers null when nothing was stated, which is a record to clear', () => {
    expect(buildPanelNutrition(form({ servingText: '1 slice' }), null, NOW)).toBeNull();
  });

  it('calls it the person\'s number, even when they were editing a database one', () => {
    // Once a figure is corrected it is theirs. Keeping 'fdc' on it would both
    // misreport who declared it and invite a re-fetch to overwrite the fix.
    const built = buildPanelNutrition(panelFormFrom(panel()), panel(), NOW);
    expect(built?.source).toBe('manual');
    expect(built?.sourceId).toBeNull();
  });

  it('keeps the source\'s portion table, which the form never edits', () => {
    // These are what turn "1 cookie" into a weight. Losing them to a corrected
    // calorie count costs a recipe its coverage with nothing on screen to say so.
    const built = buildPanelNutrition(panelFormFrom(panel()), panel(), NOW);
    expect(built?.portions).toEqual([{ amount: 1, label: 'cookie', grams: 15 }]);
  });

  it('drops a serving weight of zero rather than storing it', () => {
    const built = buildPanelNutrition(
      form({ servingGrams: '0', amounts: { calorieKcal: '90' } }),
      null,
      NOW,
    );
    expect(built?.servingGrams).toBeNull();
  });

  it('keeps the serving as written apart from the number to compute with', () => {
    const built = buildPanelNutrition(
      form({ servingText: ' 1 cup (240ml) ', basis: 'per100ml', amounts: { calorieKcal: '42' } }),
      null,
      NOW,
    );
    expect(built?.servingText).toBe('1 cup (240ml)');
    expect(built?.basis).toBe('per100ml');
  });
});

describe('applyLabelReading', () => {
  const reading = {
    servingText: '2 cookies (30g)',
    servingGrams: 30,
    columns: [
      { basis: 'per100g' as const, amounts: { calorieKcal: 140, fatG: 6, satFatG: 2.5 } },
      { basis: 'perServing' as const, amounts: { calorieKcal: 42, fatG: 1.8 } },
    ],
  };

  it('lays the figures it read into the form as text', () => {
    const form = applyLabelReading(emptyPanelForm(), reading);
    expect(form.amounts.calorieKcal).toBe('140');
    expect(form.amounts.fatG).toBe('6');
    expect(form.amounts.satFatG).toBe('2.5');
  });

  it('leaves a nutrient the panel did not state blank rather than zero', () => {
    // The rule the whole record is shaped around: blank is "the label didn't
    // say", and a 0 written here would be the app claiming the label did.
    const form = applyLabelReading(emptyPanelForm(), reading);
    expect(form.amounts.fiberG).toBe('');
    expect(form.amounts.sodiumMg).toBe('');
  });

  it('does not blank a figure already typed that the read did not find', () => {
    const typed = { ...emptyPanelForm() };
    typed.amounts = { ...typed.amounts, fiberG: '2.7' };
    expect(applyLabelReading(typed, reading).amounts.fiberG).toBe('2.7');
  });

  it('replaces a figure the read did find', () => {
    const typed = { ...emptyPanelForm() };
    typed.amounts = { ...typed.amounts, fatG: '99' };
    expect(applyLabelReading(typed, reading).amounts.fatG).toBe('6');
  });

  it('takes the serving line and its weight', () => {
    const form = applyLabelReading(emptyPanelForm(), reading);
    expect(form.servingText).toBe('2 cookies (30g)');
    expect(form.servingGrams).toBe('30');
  });

  it('takes the first column by default', () => {
    expect(applyLabelReading(emptyPanelForm(), reading).basis).toBe('per100g');
  });

  it('takes the column it is asked for, with that column own basis', () => {
    const form = applyLabelReading(emptyPanelForm(), reading, 1);
    expect(form.amounts.calorieKcal).toBe('42');
    expect(form.amounts.fatG).toBe('1.8');
    expect(form.basis).toBe('perServing');
  });

  it('leaves a figure the chosen column does not state as the other column left it', () => {
    // Switching columns re-lays only what the new column states, which is what
    // lets the sheet move between them without blanking the form each time.
    const first = applyLabelReading(emptyPanelForm(), reading, 0);
    expect(applyLabelReading(first, reading, 1).amounts.satFatG).toBe('2.5');
  });

  it('leaves the form untouched for a column that is not there', () => {
    const form = emptyPanelForm();
    expect(applyLabelReading(form, reading, 7)).toBe(form);
  });

  it('keeps the chosen basis when the column stated no heading', () => {
    const chosen = { ...emptyPanelForm(), basis: 'perServing' as const };
    const headless = { ...reading, columns: [{ basis: null, amounts: { fatG: 6 } }] };
    expect(applyLabelReading(chosen, headless).basis).toBe('perServing');
  });

  it('keeps a typed serving weight when the panel stated none', () => {
    const typed = { ...emptyPanelForm(), servingGrams: '45' };
    expect(applyLabelReading(typed, { ...reading, servingGrams: null }).servingGrams).toBe('45');
  });

  it('round-trips through the builder without inventing a figure', () => {
    // The two halves together are what the sheet actually does, so the
    // absent-is-not-zero rule is worth pinning across both rather than in each.
    const panel = buildPanelNutrition(applyLabelReading(emptyPanelForm(), reading), null)!;
    expect(panel.amounts).toEqual({ calorieKcal: 140, fatG: 6, satFatG: 2.5 });
    expect(panel.source).toBe('manual');
  });
});

describe('labelColumnFieldCount', () => {
  it('counts the figures a column filled in', () => {
    expect(labelColumnFieldCount({
      basis: null, amounts: { calorieKcal: 140, fatG: 6, satFatG: 2.5 },
    })).toBe(3);
  });

  it('counts a stated zero, which is a figure', () => {
    expect(labelColumnFieldCount({ basis: null, amounts: { fatG: 0 } })).toBe(1);
  });
});

describe('applyFoodNutrition', () => {
  it('lays a fetched panel\'s figures into the form as text', () => {
    const form = applyFoodNutrition(emptyPanelForm(), panel());
    expect(form.amounts.calorieKcal).toBe('480');
    expect(form.amounts.fatG).toBe('21');
    expect(form.basis).toBe('per100g');
  });

  it('leaves a nutrient the source did not state blank rather than zero', () => {
    const form = applyFoodNutrition(emptyPanelForm(), panel());
    expect(form.amounts.fiberG).toBe('');
    expect(form.amounts.sodiumMg).toBe('');
  });

  it('does not blank a figure already typed that the source did not state', () => {
    const typed = { ...emptyPanelForm() };
    typed.amounts = { ...typed.amounts, fiberG: '2.7' };
    expect(applyFoodNutrition(typed, panel()).amounts.fiberG).toBe('2.7');
  });

  it('replaces a figure the source did state', () => {
    const typed = { ...emptyPanelForm() };
    typed.amounts = { ...typed.amounts, fatG: '99' };
    expect(applyFoodNutrition(typed, panel()).amounts.fatG).toBe('21');
  });

  it('takes the serving line and its weight', () => {
    const form = applyFoodNutrition(emptyPanelForm(), panel());
    expect(form.servingText).toBe('2 cookies (30g)');
    expect(form.servingGrams).toBe('30');
  });

  it('always takes the basis, which a fetched record must state', () => {
    const chosen = { ...emptyPanelForm(), basis: 'perServing' as const };
    expect(applyFoodNutrition(chosen, panel({ basis: 'per100ml' })).basis).toBe('per100ml');
  });

  it('keeps a typed serving weight when the source stated none', () => {
    const typed = { ...emptyPanelForm(), servingGrams: '45' };
    expect(applyFoodNutrition(typed, panel({ servingGrams: null })).servingGrams).toBe('45');
  });

  it('round-trips through the builder without inventing a figure', () => {
    const built = buildPanelNutrition(applyFoodNutrition(emptyPanelForm(), panel()), null)!;
    expect(built.amounts).toEqual({ calorieKcal: 480, fatG: 21 });
    expect(built.source).toBe('manual');
  });
});

describe('foodNutritionFieldCount', () => {
  it('counts the figures a fetched panel would fill', () => {
    expect(foodNutritionFieldCount(panel())).toBe(2);
  });

  it('counts a stated zero, which is a figure', () => {
    expect(foodNutritionFieldCount(panel({ amounts: { fatG: 0 } }))).toBe(1);
  });
});

describe('servingWeightToGrams / gramsToServingWeight', () => {
  it('passes grams through untouched', () => {
    expect(servingWeightToGrams('30', 'g')).toBe('30');
    expect(gramsToServingWeight('30', 'g')).toBe('30');
  });

  it('converts an ounce figure to grams', () => {
    expect(servingWeightToGrams('1', 'oz')).toBe('28.35');
  });

  it('converts grams back to ounces', () => {
    expect(gramsToServingWeight('28.35', 'oz')).toBe('1');
  });

  it('leaves blank and unreadable text alone in either direction', () => {
    expect(servingWeightToGrams('', 'oz')).toBe('');
    expect(servingWeightToGrams('abt 1', 'oz')).toBe('abt 1');
    expect(gramsToServingWeight('', 'oz')).toBe('');
    expect(gramsToServingWeight('abt 30', 'oz')).toBe('abt 30');
  });
});

describe('the serving volume on the form', () => {
  const typed = (servingText: string) => form({ basis: 'per100ml', servingText, amounts: { calorieKcal: '42' } });

  it('reads the volume the serving line states into servingMl', () => {
    expect(buildPanelNutrition(typed('12 fl oz (355 mL)'), null, NOW)?.servingMl).toBe(355);
  });

  it('adds no key for a serving line that states none', () => {
    expect('servingMl' in buildPanelNutrition(typed('1 can'), null, NOW)!).toBe(false);
  });

  it('keeps a volume a source stated while the serving line is unchanged, and drops it once edited', () => {
    const stored = panel({ basis: 'per100ml', servingText: '1 can', servingMl: 330 });
    expect(buildPanelNutrition(typed('1 can'), stored, NOW)?.servingMl).toBe(330);
    expect('servingMl' in buildPanelNutrition(typed('1 bottle'), stored, NOW)!).toBe(false);
  });
});

describe('moving the basis selector', () => {
  const per100 = (extra: FormOverrides = {}) =>
    form({ basis: 'per100g', servingGrams: '120', amounts: { calorieKcal: '83.3333', carbsG: '33.3333', fatG: '0' }, ...extra });

  it('converts per 100 g to per serving using the serving weight', () => {
    const { form: next, note } = switchPanelBasis(per100(), 'perServing');
    expect(next.basis).toBe('perServing');
    expect(next.amounts.calorieKcal).toBe('100');
    expect(next.amounts.carbsG).toBe('40');
    expect(next.amounts.fatG).toBe('0');
    expect(note).toBe('Converted using the 120 g serving.');
  });

  it('converts per serving to per 100 g', () => {
    const { form: next } = switchPanelBasis(form({ basis: 'perServing', servingGrams: '120', amounts: { calorieKcal: '100' } }), 'per100g');
    expect(next.amounts.calorieKcal).toBe('83.3333');
  });

  it('comes back to the same figure after a round trip', () => {
    const there = switchPanelBasis(form({ basis: 'perServing', servingGrams: '120', amounts: { calorieKcal: '100' } }), 'per100g').form;
    expect(switchPanelBasis(there, 'perServing').form.amounts.calorieKcal).toBe('100');
  });

  it('leaves a blank figure blank rather than writing a zero', () => {
    const { form: next } = switchPanelBasis(per100(), 'perServing');
    expect(next.amounts.transFatG).toBe('');
  });

  it('changes nothing, basis included, with no serving weight or volume', () => {
    const start = per100({ servingGrams: '' });
    expect(switchPanelBasis(start, 'perServing')).toEqual({
      form: start, note: 'Enter the serving weight to convert these.', converted: false, needs: 'size',
    });
  });

  it('treats a serving weight of zero as no weight', () => {
    expect(switchPanelBasis(per100({ servingGrams: '0' }), 'perServing').needs).toBe('size');
  });

  it('converts per serving and per 100 ml using the serving volume', () => {
    const base = form({ basis: 'perServing', servingText: '1 cup (240 ml)', amounts: { calorieKcal: '120' } });
    const { form: next, note } = switchPanelBasis(base, 'per100ml');
    expect(next.amounts.calorieKcal).toBe('50');
    expect(note).toBe('Converted using the 240 ml serving.');
  });

  it('reads a volume unit in the serving size, not only milliliters', () => {
    const { form: next, note } = switchPanelBasis(form({ basis: 'perServing', servingText: '1 cup', amounts: { calorieKcal: '120' } }), 'per100ml');
    expect(next.amounts.calorieKcal).toBe('50.7207');
    expect(note).toBe('Converted using the 236.59 ml serving.');
  });

  it('asks for the volume rather than relabeling when neither size is stated', () => {
    const start = form({ basis: 'perServing', servingText: '1 bar', amounts: { calorieKcal: '120' } });
    const { form: next, note, needs } = switchPanelBasis(start, 'per100ml');
    expect(next).toEqual(start);
    expect(needs).toBe('size');
    expect(note).toBe('Enter the serving volume to convert these.');
  });

  it('takes 1 g as 1 ml when only the weight is stated, and says it is a guess', () => {
    const start = form({ basis: 'per100ml', servingGrams: '414', amounts: { calorieKcal: '55.5556', proteinG: '7.25', sugarG: '12' } });
    const { form: next, note } = switchPanelBasis(start, 'perServing');
    expect(next.amounts).toMatchObject({ calorieKcal: '230', proteinG: '30', sugarG: '49.7' });
    expect(note).toContain('guess from the 414 g weight');
    expect(switchPanelBasis(next, 'per100ml').form.amounts.calorieKcal).toBe('55.5556');
  });

  it('uses a typed volume over the weight', () => {
    const start = form({ basis: 'per100ml', servingGrams: '414', servingMl: '400', amounts: { calorieKcal: '50' } });
    expect(switchPanelBasis(start, 'perServing').form.amounts.calorieKcal).toBe('200');
  });

  it('converts between per 100 g and per 100 ml, by the serving when both sizes are stated', () => {
    expect(switchPanelBasis(per100(), 'per100ml').form.amounts.calorieKcal).toBe('83.3333');
    const dense = switchPanelBasis(per100({ servingMl: '100', amounts: { calorieKcal: '100' } }), 'per100ml');
    expect(dense.form.amounts.calorieKcal).toBe('120');
  });

  it('refuses the whole conversion when one figure is unreadable', () => {
    const { form: next, note } = switchPanelBasis(per100({ amounts: { calorieKcal: '83.3333', fatG: 'abt 2' } }), 'perServing');
    expect(next.amounts.calorieKcal).toBe('83.3333');
    expect(note).toBe('One of the figures isn’t a number. Fix it to convert them.');
  });

  it('says nothing when nothing was typed, and nothing when the basis did not move', () => {
    expect(switchPanelBasis(form({ servingGrams: '120' }), 'per100g').note).toBeNull();
    const same = per100();
    expect(switchPanelBasis(same, 'per100g')).toEqual({ form: same, note: null, converted: false });
  });
});

describe('showing a filled form per serving', () => {
  const filled = (extra: FormOverrides = {}) =>
    form({ basis: 'per100g', servingGrams: '30', amounts: { calorieKcal: '480', fatG: '21' }, ...extra });

  it('converts a per 100 g fill when the serving weight is known', () => {
    const { form: next, note } = preferPerServing(filled());
    expect(next.basis).toBe('perServing');
    expect(next.amounts.calorieKcal).toBe('144');
    expect(note).toBe('Converted using the 30 g serving.');
  });

  it('leaves a fill with no serving weight per 100 g, with no note', () => {
    const start = filled({ servingGrams: '' });
    expect(preferPerServing(start)).toEqual({ form: start, note: null, converted: false });
  });

  it('leaves a per 100 ml fill alone when the serving has no volume', () => {
    const start = filled({ basis: 'per100ml', servingText: '1 can' });
    expect(preferPerServing(start).form.basis).toBe('per100ml');
  });

  it('leaves a per serving fill alone', () => {
    const start = form({ basis: 'perServing', amounts: { calorieKcal: '100' } });
    expect(preferPerServing(start).form).toBe(start);
  });
});

describe('the serving volume on the form', () => {
  it('saves a typed volume, and saves no guessed one', () => {
    const start = form({ basis: 'per100ml', servingGrams: '414', amounts: { calorieKcal: '50' } });
    expect('servingMl' in buildPanelNutrition(start, null, NOW)!).toBe(false);
    expect(buildPanelNutrition({ ...start, servingMl: '414' }, null, NOW)?.servingMl).toBe(414);
  });

  it('reads a recorded volume the serving text does not state, and clearing it clears it', () => {
    const stored = { ...panel(), servingText: '1 bottle', servingMl: 414 };
    const opened = panelFormFrom(stored);
    expect(opened.servingMl).toBe('414');
    expect('servingMl' in buildPanelNutrition({ ...opened, servingMl: '' }, stored, NOW)!).toBe(false);
  });

  it('refuses a volume it cannot read', () => {
    expect(invalidPanelFields(form({ servingMl: 'abt 2' }))).toContain('servingMl');
  });
});
