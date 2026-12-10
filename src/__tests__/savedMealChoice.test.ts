import {
  choiceGroups,
  choiceKey,
  hasChoices,
  NO_OPTION,
  renameChoice,
  picksFromLabels,
  resolveChoices,
  singleChoiceGroup,
  unansweredChoices,
  withOption,
  withoutChoice,
} from '../utils/savedMealChoice';
import type { FoodNutrition, SavedMealItem } from '../types';

const panel: FoodNutrition = {
  basis: 'perServing',
  servingGrams: null,
  servingText: null,
  amounts: { calorieKcal: 10 },
  source: 'manual',
  sourceId: null,
  portions: [],
  recordedAt: '2026-01-01T00:00:00.000Z',
};

const item = (label: string, choice?: string | null): SavedMealItem => ({
  label,
  recipeId: null,
  itemId: null,
  productId: null,
  quantity: '1 serving',
  grams: null,
  nutrition: panel,
  ...(choice !== undefined ? { choice } : {}),
});

const broth = [
  item('Oats'),
  item('Better Than Bouillon', 'Broth'),
  item('Chicken stock', 'broth '),
  item('Miso', 'Broth'),
];

describe('choiceGroups', () => {
  it('groups items by name, reading "Broth" and "broth " as one', () => {
    const groups = choiceGroups(broth);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toEqual({ key: 'broth', label: 'Broth', indexes: [1, 2, 3] });
  });

  it('does not count one option as a choice', () => {
    expect(choiceGroups([item('Oats'), item('Miso', 'Broth')])).toEqual([]);
    expect(hasChoices({ items: [item('Miso', 'Broth')] })).toBe(false);
  });

  it('ignores a blank name', () => {
    expect(choiceGroups([item('A', ' '), item('B', ''), item('C', null)])).toEqual([]);
  });

  it('keeps two groups apart, in the order they first appear', () => {
    const groups = choiceGroups([item('a', 'Milk'), item('b', 'Fruit'), item('c', 'milk'), item('d', 'Fruit')]);
    expect(groups.map(g => g.label)).toEqual(['Milk', 'Fruit']);
  });

  it('keys names with collapsed spaces and no case', () => {
    expect(choiceKey('  Cooking   Oil ')).toBe('cooking oil');
  });
});

describe('resolveChoices', () => {
  it('keeps the picked option and every ungrouped food, and drops the name', () => {
    const result = resolveChoices(broth, { broth: 2 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.items.map(i => i.label)).toEqual(['Oats', 'Chicken stock']);
    expect(result.items.every(i => !('choice' in i))).toBe(true);
  });

  it('never defaults: an unanswered choice is refused, naming the group', () => {
    const result = resolveChoices(broth, {});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.unanswered.map(g => g.label)).toEqual(['Broth']);
  });

  it('refuses a pick that is not in the group', () => {
    expect(resolveChoices(broth, { broth: 0 }).ok).toBe(false);
    expect(resolveChoices(broth, { broth: 9 }).ok).toBe(false);
  });

  it('passes a meal with no choices through untouched', () => {
    const plain = [item('Oats'), item('Milk')];
    const result = resolveChoices(plain, {});
    expect(result).toEqual({ ok: true, items: plain });
  });

  it('needs every group answered', () => {
    const two = [item('a', 'Milk'), item('b', 'Milk'), item('c', 'Fruit'), item('d', 'Fruit')];
    expect(unansweredChoices(two, { milk: 0 }).map(g => g.label)).toEqual(['Fruit']);
    const all = resolveChoices(two, { milk: 1, fruit: 2 });
    expect(all.ok && all.items.map(i => i.label)).toEqual(['b', 'c']);
  });

  it('reads a lone item that carries a name as an ordinary food', () => {
    const result = resolveChoices([item('Oats'), item('Miso', 'Broth')], {});
    expect(result.ok && result.items.map(i => i.label)).toEqual(['Oats', 'Miso']);
  });
});

describe('singleChoiceGroup', () => {
  it('answers for a meal with exactly one question', () => {
    expect(singleChoiceGroup({ items: broth })?.label).toBe('Broth');
  });

  it('is null for none, and for two', () => {
    expect(singleChoiceGroup({ items: [item('Oats')] })).toBeNull();
    const two = [item('a', 'Milk'), item('b', 'Milk'), item('c', 'Fruit'), item('d', 'Fruit')];
    expect(singleChoiceGroup({ items: two })).toBeNull();
  });
});

describe('withOption / withoutChoice', () => {
  it('starts a group on the food it sits beside and puts the new one after it', () => {
    const next = withOption([item('Oats'), item('Miso')], 1, item('Stock'), ' Broth ');
    expect(next.map(i => [i.label, i.choice])).toEqual([['Oats', undefined], ['Miso', 'Broth'], ['Stock', 'Broth']]);
    expect(choiceGroups(next)).toHaveLength(1);
  });

  it('takes one food out of its group, leaving the rest', () => {
    const rest = withoutChoice(item('Miso', 'Broth'));
    expect('choice' in rest).toBe(false);
    expect(choiceGroups([item('a', 'Broth'), item('b', 'Broth'), rest])).toHaveLength(1);
  });
});

describe('picksFromLabels', () => {
  it('turns a group name and an option label into a pick', () => {
    const result = picksFromLabels(broth, { Broth: 'chicken stock' });
    expect(result).toEqual({ ok: true, picks: { broth: 2 } });
  });

  it('names every unanswered choice and its options', () => {
    const result = picksFromLabels(broth, {});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toContain('Broth: say which one was had (Better Than Bouillon, Chicken stock, Miso)');
  });

  it('refuses an option that is not there, and a choice the meal does not have', () => {
    const noOption = picksFromLabels(broth, { Broth: 'water' });
    expect(!noOption.ok && noOption.reason).toContain('no option called "water"');
    const noGroup = picksFromLabels(broth, { Broth: 'Miso', Milk: 'oat' });
    expect(!noGroup.ok && noGroup.reason).toContain('no choice called "milk"');
  });

  it('is fine with no picks for a meal with no choices', () => {
    expect(picksFromLabels([item('Oats')], {})).toEqual({ ok: true, picks: {} });
  });
});

describe('NO_OPTION and renameChoice', () => {
  it('answers a group with none of its options, logging nothing from it', () => {
    const result = resolveChoices(broth, { broth: NO_OPTION });
    expect(result.ok && result.items.map(i => i.label)).toEqual(['Oats']);
    expect(unansweredChoices(broth, { broth: NO_OPTION })).toEqual([]);
  });

  it('renames every member of a group, however it was typed', () => {
    const renamed = renameChoice(broth, 'broth', ' Stock ');
    expect(renamed.map(i => i.choice)).toEqual([undefined, 'Stock', 'Stock', 'Stock']);
    expect(choiceGroups(renamed)[0].label).toBe('Stock');
  });
});
