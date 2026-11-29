import { completionLogChips } from '../utils/completionLogChip';
import type { Task } from '../types';

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => ({ dayResetTime: '00:00', vacationMode: false }) },
}));
jest.mock('../store/useCategoryStore', () => ({
  useCategoryStore: { getState: jest.fn(() => ({ categories: [], getCategoryByName: jest.fn().mockReturnValue(null) })) },
}));

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Take a pill',
    completed: false,
    parentId: null,
    chainEnabled: false,
    chainItems: [],
    chainIndex: 0,
    generatedKind: null,
    generatedSourceId: null,
    medicationName: null,
    medicationAmount: null,
    medicationUnit: null,
    logMealSlot: null,
    logSavedMealId: null,
    ...overrides,
  } as unknown as Task;
}

describe('completionLogChips', () => {
  it('says nothing for a task that logs nothing', () => {
    expect(completionLogChips(task(), true)).toEqual([]);
  });

  it('names a dose with its amount and unit', () => {
    const t = task({ medicationName: 'Sodium Chloride', medicationAmount: 1, medicationUnit: 'tablet' });
    expect(completionLogChips(t, true)).toEqual([
      { kind: 'dose', text: 'Logs 1 tablet', editable: true, stepper: { amount: 1, unit: 'tablet', step: 1 } },
    ]);
  });

  it('pluralizes a counted unit', () => {
    const t = task({ medicationName: 'Iron', medicationAmount: 2, medicationUnit: 'capsule' });
    expect(completionLogChips(t, true)[0].text).toBe('Logs 2 capsules');
  });

  it('does not offer to edit a chain step\'s dose from the row', () => {
    const t = task({
      medicationName: 'Iron',
      chainEnabled: true,
      chainIndex: 0,
      chainItems: [{ id: 's1', title: 'Morning', medicationName: 'Zinc', medicationAmount: 1, medicationUnit: 'tablet' }, { id: 's2', title: 'Evening' }],
    } as Partial<Task>);
    expect(completionLogChips(t, true)[0].editable).toBeUndefined();
  });

  it('steps a measured dose by a size that suits its unit', () => {
    const step = (amount: number, unit: string) =>
      completionLogChips(task({ medicationName: 'Metamucil', medicationAmount: amount, medicationUnit: unit }), true)[0].stepper;
    expect(step(6, 'g')).toEqual({ amount: 6, unit: 'g', step: 1 });
    expect(step(5, 'ml')).toEqual({ amount: 5, unit: 'ml', step: 1 });
    expect(step(20, 'mg')).toEqual({ amount: 20, unit: 'mg', step: 5 });
    expect(step(50, 'mg')).toEqual({ amount: 50, unit: 'mg', step: 25 });
    expect(step(500, 'mg')).toEqual({ amount: 500, unit: 'mg', step: 50 });
    expect(step(2.5, 'g')).toEqual({ amount: 2.5, unit: 'g', step: 1 });
  });

  it('offers no stepper for a measured dose with no amount, or a chain step\'s dose', () => {
    expect(completionLogChips(task({ medicationName: 'Iron', medicationUnit: 'mg' }), true)[0].stepper).toBeUndefined();
    const zero = task({ medicationName: 'Iron', medicationAmount: 0, medicationUnit: 'mg' });
    expect(completionLogChips(zero, true)[0].stepper).toBeUndefined();
  });

  it('offers a counted stepper only for a whole amount', () => {
    const fraction = task({ medicationName: 'Iron', medicationAmount: 0.5, medicationUnit: 'tablet' });
    expect(completionLogChips(fraction, true)[0].stepper).toBeUndefined();
    const sprays = task({ medicationName: 'Flonase', medicationAmount: 2, medicationUnit: 'spray' });
    expect(completionLogChips(sprays, true)[0].stepper).toEqual({ amount: 2, unit: 'spray', step: 1 });
  });

  it('says "Logs dose" when no amount is set', () => {
    expect(completionLogChips(task({ medicationName: 'Iron' }), true)).toEqual([{ kind: 'dose', text: 'Logs dose', editable: true }]);
  });

  it('counts several medicines', () => {
    const t = task({
      medicationName: 'Iron',
      medicationExtras: [{ name: 'Vitamin C', amount: null, unit: null }],
    });
    expect(completionLogChips(t, true)).toEqual([{ kind: 'dose', text: 'Logs 2 doses' }]);
  });

  it('says a saved meal is logged by the tick', () => {
    const t = task({ logMealSlot: 'breakfast', logSavedMealId: 'm1' });
    expect(completionLogChips(t, true)).toEqual([{ kind: 'food', text: 'Logs to food log', servings: 1 }]);
  });

  it('carries a saved meal\'s servings for the row to step', () => {
    const t = task({ logMealSlot: 'breakfast', logSavedMealId: 'm1', logSavedMealServings: 2.5 });
    expect(completionLogChips(t, true)[0].servings).toBe(2.5);
  });

  it('says a meal slot task asks what you ate, even with the prompt setting off', () => {
    const t = task({ logMealSlot: 'breakfast' });
    expect(completionLogChips(t, false)).toEqual([{ kind: 'food', text: 'Asks what you ate' }]);
  });

  it('shows nothing once the task is done', () => {
    const t = task({ completed: true, medicationName: 'Iron', logSavedMealId: 'm1' });
    expect(completionLogChips(t, true)).toEqual([]);
  });
});
