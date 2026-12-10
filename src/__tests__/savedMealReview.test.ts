import {
  addOptionLine,
  appendLine,
  clearLineChoice,
  itemAmountEdit,
  itemAtAmount,
  itemAtEstimateFactor,
  itemFromPick,
  replaceLine,
  reviewChanged,
  reviewedItems,
  reviewStockState,
  withoutMultipleLead,
  reviewLinesFor,
  sameItems,
  toggleRemoved,
} from '../utils/savedMealReview';
import { OUT_OF_IT_UNTIL } from '../utils/grocerySuggest';
import type { FoodNutrition, SavedMeal, SavedMealItem } from '../types';

function panel(overrides: Partial<FoodNutrition> = {}): FoodNutrition {
  return {
    basis: 'per100g',
    servingGrams: null,
    servingText: null,
    amounts: { calorieKcal: 100, proteinG: 20 },
    source: 'fdc',
    sourceId: '1',
    portions: [],
    recordedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

/** One helping of a database food nobody filed, which kept its own per-100 g panel. */
function chickenItem(): SavedMealItem {
  return {
    label: 'Chicken',
    recipeId: null,
    itemId: null,
    productId: null,
    quantity: '200 g',
    grams: 200,
    nutrition: panel({ basis: 'perServing', servingText: '200 g', servingGrams: 200, amounts: { calorieKcal: 200, proteinG: 40 }, portions: [] }),
    sourcePanel: panel(),
  };
}

function estimateItem(): SavedMealItem {
  return {
    label: 'Burrito bowl',
    recipeId: null,
    itemId: null,
    productId: null,
    quantity: '1 bowl',
    grams: null,
    nutrition: panel({ basis: 'perServing', source: 'estimated', servingText: '1 bowl', amounts: { calorieKcal: 600 }, portions: [] }),
  };
}

function describedItem(): SavedMealItem {
  return {
    label: 'Toast',
    recipeId: null,
    itemId: null,
    productId: null,
    quantity: '2 slices',
    grams: null,
    nutrition: panel({ basis: 'perServing', source: 'manual', amounts: { calorieKcal: 150 }, portions: [] }),
  };
}

const meal = (items: SavedMealItem[]): SavedMeal => ({ id: 'm1', name: 'Dinner', items, createdAt: '2026-01-01T00:00:00.000Z' });

describe('itemAmountEdit', () => {
  it('measures an item that kept a database panel', () => {
    expect(itemAmountEdit(chickenItem())).toEqual({ kind: 'measure', amount: '200 g' });
  });

  it('scales an estimate by a multiple instead of measuring it', () => {
    expect(itemAmountEdit(estimateItem()).kind).toBe('estimate');
  });

  it('says why an item with no record cannot change', () => {
    const edit = itemAmountEdit(describedItem());
    expect(edit.kind).toBe('none');
    if (edit.kind === 'none') expect(edit.reason).toMatch(/no record/);
  });

  it('says why a dish cannot change', () => {
    const edit = itemAmountEdit({ ...chickenItem(), recipeId: 'r1', sourcePanel: undefined });
    expect(edit.kind).toBe('none');
    if (edit.kind === 'none') expect(edit.reason).toMatch(/recipe/);
  });
});

describe('itemAtAmount', () => {
  it('re-measures against the kept panel, not the stored helping', () => {
    const result = itemAtAmount(chickenItem(), '100 g', () => null);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.item.quantity).toBe('100 g');
      expect(result.item.grams).toBe(100);
      expect(result.item.nutrition.amounts.calorieKcal).toBe(100);
      expect(result.item.sourcePanel).toBeTruthy();
    }
  });

  it('measures a linked item against the panel the caller supplies', () => {
    const item: SavedMealItem = { ...chickenItem(), itemId: 'i1', sourcePanel: undefined };
    const result = itemAtAmount(item, '50 g', () => panel());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.item.nutrition.amounts.calorieKcal).toBe(50);
      // Linked to a row, so the kept panel is not carried.
      expect(result.item.sourcePanel).toBeUndefined();
    }
  });

  it('puts what the food is made up with back on top of a new amount', () => {
    const item: SavedMealItem = { ...chickenItem(), itemId: 'i1', sourcePanel: undefined, extra: { waterMl: 240 } };
    const result = itemAtAmount(item, '50 g', () => panel());
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.item.nutrition.amounts).toMatchObject({ calorieKcal: 50, waterMl: 240 });
      expect(result.item.extra).toEqual({ waterMl: 240 });
    }
  });

  it('refuses a linked item whose record is gone', () => {
    const item: SavedMealItem = { ...chickenItem(), itemId: 'i1', sourcePanel: undefined };
    const result = itemAtAmount(item, '50 g', () => null);
    expect(result.ok).toBe(false);
  });

  it('refuses an amount the panel cannot measure, with a reason', () => {
    const result = itemAtAmount(chickenItem(), 'a handful', () => null);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toMatch(/cannot be measured/);
  });

  it('refuses an item with nothing to measure against', () => {
    expect(itemAtAmount(describedItem(), '1 slice', () => null).ok).toBe(false);
  });
});

describe('itemAtEstimateFactor', () => {
  it('scales every stated figure and keeps the whole to scale from again', () => {
    const half = itemAtEstimateFactor(estimateItem(), 1 / 2);
    expect(half.ok).toBe(true);
    if (!half.ok) return;
    expect(half.item.nutrition.amounts.calorieKcal).toBe(300);
    // A second change is a multiple of the whole, not of the half.
    const back = itemAtEstimateFactor(half.item, 1);
    expect(back.ok).toBe(true);
    if (back.ok) expect(back.item.nutrition.amounts.calorieKcal).toBe(600);
  });

  it('refuses an item that is not an estimate', () => {
    expect(itemAtEstimateFactor(chickenItem(), 2).ok).toBe(false);
  });
});

describe('review lines', () => {
  it('logs the saved meal unchanged when nothing was touched', () => {
    const m = meal([chickenItem(), estimateItem()]);
    const lines = reviewLinesFor(m);
    expect(sameItems(m.items, reviewedItems(lines))).toBe(true);
    expect(reviewChanged(m, lines)).toBe(false);
  });

  it('counts a renamed food as a change, and renaming it back as none', () => {
    const m = meal([chickenItem(), estimateItem()]);
    const lines = reviewLinesFor(m);
    const renamed = lines.map(l => (l.key === 'item-0' ? { ...l, item: { ...l.item, label: 'Grilled chicken' } } : l));
    expect(reviewedItems(renamed)[0].label).toBe('Grilled chicken');
    expect(reviewChanged(m, renamed)).toBe(true);
    const back = renamed.map(l => (l.key === 'item-0' ? { ...l, item: { ...l.item, label: m.items[0].label } } : l));
    expect(reviewChanged(m, back)).toBe(false);
  });

  it('leaves a food out and brings it back', () => {
    const m = meal([chickenItem(), estimateItem()]);
    const out = toggleRemoved(reviewLinesFor(m), 'item-0');
    expect(reviewedItems(out).map(i => i.label)).toEqual(['Burrito bowl']);
    expect(reviewChanged(m, out)).toBe(true);
    const back = toggleRemoved(out, 'item-0');
    expect(reviewChanged(m, back)).toBe(false);
  });

  it('swaps a food in place and counts as a change', () => {
    const m = meal([chickenItem(), estimateItem()]);
    const swapped = replaceLine(reviewLinesFor(m), 'item-0', describedItem(), 'new-0');
    expect(reviewedItems(swapped).map(i => i.label)).toEqual(['Toast', 'Burrito bowl']);
    expect(reviewChanged(m, swapped)).toBe(true);
  });

  it('adds a food at the end, and removing an added food deletes it outright', () => {
    const m = meal([chickenItem()]);
    const added = appendLine(reviewLinesFor(m), describedItem(), 'new-0');
    expect(reviewedItems(added)).toHaveLength(2);
    const gone = toggleRemoved(added, 'new-0');
    expect(gone).toHaveLength(1);
    expect(reviewChanged(m, gone)).toBe(false);
  });

  it('sees a changed amount as a change', () => {
    const m = meal([chickenItem()]);
    const changed = itemAtAmount(chickenItem(), '100 g', () => null);
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    const lines = reviewLinesFor(m).map(l => ({ ...l, item: changed.item }));
    expect(reviewChanged(m, lines)).toBe(true);
  });
});

describe('itemFromPick', () => {
  it('carries the links and the kept panel, and omits an absent one', () => {
    const plain = itemFromPick({ label: 'Rice', quantity: '1 cup', grams: 158, nutrition: panel() });
    expect(plain).toEqual({
      label: 'Rice', recipeId: null, itemId: null, productId: null, quantity: '1 cup', grams: 158, nutrition: panel(),
    });
    expect('sourcePanel' in plain).toBe(false);
    const kept = itemFromPick({ label: 'Rice', quantity: '1 cup', grams: 158, nutrition: panel(), sourcePanel: panel(), itemId: 'i1' });
    expect(kept.itemId).toBe('i1');
    expect(kept.sourcePanel).toBeTruthy();
  });
});

describe('reviewStockState', () => {
  const linked = { item: { itemId: 'i1' } as SavedMealItem, removed: false };
  const row = { onHandUntil: null };

  it('offers nothing for a food with no catalog row', () => {
    expect(reviewStockState({ item: { itemId: null } as SavedMealItem, removed: false }, row, false)).toBeNull();
    expect(reviewStockState(linked, undefined, false)).toBeNull();
  });

  it('offers nothing for a food left out of the log', () => {
    expect(reviewStockState({ ...linked, removed: true }, row, false)).toBeNull();
  });

  it('reads the row as it stands', () => {
    expect(reviewStockState(linked, row, false)).toEqual({ out: false, listed: false });
    expect(reviewStockState(linked, { onHandUntil: OUT_OF_IT_UNTIL }, true)).toEqual({ out: true, listed: true });
  });

  it('does not read a lapsed "Got it" as out', () => {
    expect(reviewStockState(linked, { onHandUntil: '2020-01-01T00:00:00.000Z' }, false)?.out).toBe(false);
  });
});

describe('withoutMultipleLead', () => {
  it('drops the multiplier a scaled estimate leads with', () => {
    expect(withoutMultipleLead('twice 10 g (about 2 tablespoons)')).toBe('10 g (about 2 tablespoons)');
    expect(withoutMultipleLead('half of 10 g')).toBe('10 g');
    expect(withoutMultipleLead('150% of 10 g')).toBe('10 g');
    expect(withoutMultipleLead('4 times 10 g')).toBe('10 g');
  });
  it('leaves an unscaled amount alone', () => {
    expect(withoutMultipleLead('10 g (about 1 tablespoon)')).toBe('10 g (about 1 tablespoon)');
  });
});

describe('either/or options in a review', () => {
  it('adds an option beside a line, starting the group on both', () => {
    const m = meal([chickenItem(), describedItem()]);
    const lines = addOptionLine(reviewLinesFor(m), 'item-0', estimateItem(), 'new-0', 'Protein');
    expect(lines.map(l => l.key)).toEqual(['item-0', 'new-0', 'item-1']);
    expect(lines.map(l => l.item.choice)).toEqual(['Protein', 'Protein', undefined]);
    expect(lines[1].fromMeal).toBe(false);
  });

  it('keeps the either/or a swapped food was an option of', () => {
    const grouped = addOptionLine(reviewLinesFor(meal([chickenItem()])), 'item-0', estimateItem(), 'new-0', 'Protein');
    const swapped = replaceLine(grouped, 'new-0', describedItem(), 'new-1');
    expect(swapped[1].key).toBe('new-1');
    expect(swapped[1].item.choice).toBe('Protein');
    expect(swapped[1].item.label).toBe('Toast');
  });

  it('does not make a swapped ordinary food an option', () => {
    const swapped = replaceLine(reviewLinesFor(meal([chickenItem()])), 'item-0', describedItem(), 'new-0');
    expect('choice' in swapped[0].item).toBe(false);
  });

  it('takes a line out of its group without touching the food', () => {
    const grouped = addOptionLine(reviewLinesFor(meal([chickenItem()])), 'item-0', estimateItem(), 'new-0', 'Protein');
    const cleared = clearLineChoice(grouped, 'new-0');
    expect('choice' in cleared[1].item).toBe(false);
    expect(cleared[1].item.label).toBe('Burrito bowl');
    expect(cleared[0].item.choice).toBe('Protein');
  });

  it('counts a changed group name as a change to the meal', () => {
    const m = meal([chickenItem(), describedItem()]);
    const grouped = addOptionLine(reviewLinesFor(m), 'item-0', estimateItem(), 'new-0', 'Protein');
    expect(reviewChanged(m, grouped)).toBe(true);
    const renamed = grouped.map(l => (l.item.choice ? { ...l, item: { ...l.item, choice: 'Mains' } } : l));
    const saved = meal(reviewedItems(grouped));
    expect(reviewChanged(saved, grouped)).toBe(false);
    expect(reviewChanged(saved, renamed)).toBe(true);
  });
});
