import { activeChainStep, nextChainStep, nextChainStepTitle, parseChainItems, chainPreview, isChainFinish, chainStepAdvancesInPlace, chainStepsLeft } from '../utils/chain';
import type { ChainItem } from '../types';

const step = (title: string, estimatedMinutes: number | null = null): ChainItem =>
  ({ id: title, title, estimatedMinutes });

describe('activeChainStep', () => {
  const items = [step('Warm up', 5), step('Main set', 45), step('Cool down')];

  it('returns the step at chainIndex', () => {
    expect(activeChainStep({ chainEnabled: true, chainIndex: 1, chainItems: items })?.title).toBe('Main set');
  });

  it('wraps past the end, the way a repeating chain resets', () => {
    expect(activeChainStep({ chainEnabled: true, chainIndex: 3, chainItems: items })?.title).toBe('Warm up');
    expect(activeChainStep({ chainEnabled: true, chainIndex: 7, chainItems: items })?.title).toBe('Main set');
  });

  it('is null when the chain is off', () => {
    expect(activeChainStep({ chainEnabled: false, chainIndex: 1, chainItems: items })).toBeNull();
  });

  it('is null for a single-item chain — it reads as a plain task everywhere else', () => {
    expect(activeChainStep({ chainEnabled: true, chainIndex: 0, chainItems: [step('Only')] })).toBeNull();
  });

  it('is null for an empty chain, and for a caller carrying no chain fields at all', () => {
    expect(activeChainStep({ chainEnabled: true, chainIndex: 0, chainItems: [] })).toBeNull();
    expect(activeChainStep({})).toBeNull();
  });

  it('defaults a missing index to the first step', () => {
    expect(activeChainStep({ chainEnabled: true, chainItems: items })?.title).toBe('Warm up');
  });
});

describe('chainPreview', () => {
  const items = [step('Put laundry in washers'), step('Remove non-dry items'), step('Fold laundry')];

  it('leads with the current step and previews the next one', () => {
    expect(chainPreview({ chainEnabled: true, chainIndex: 1, chainItems: items })).toEqual({
      currentIdx: 1,
      total: 3,
      currentTitle: 'Remove non-dry items',
      nextTitle: 'Fold laundry',
    });
  });

  it('has no next title when the current step is the last one', () => {
    expect(chainPreview({ chainEnabled: true, chainIndex: 2, chainItems: items })).toEqual({
      currentIdx: 2,
      total: 3,
      currentTitle: 'Fold laundry',
      nextTitle: null,
    });
  });

  it('never surfaces a step before the current one, finished or not', () => {
    const preview = chainPreview({ chainEnabled: true, chainIndex: 1, chainItems: items });
    expect(preview?.currentTitle).not.toBe('Put laundry in washers');
    expect(preview?.nextTitle).not.toBe('Put laundry in washers');
  });

  it('wraps the index past the end, the way a repeating chain resets', () => {
    expect(chainPreview({ chainEnabled: true, chainIndex: 3, chainItems: items })?.currentTitle).toBe('Put laundry in washers');
  });

  it('is null for an empty chain', () => {
    expect(chainPreview({ chainEnabled: true, chainIndex: 0, chainItems: [] })).toBeNull();
  });

  it('defaults a missing index to the first step', () => {
    expect(chainPreview({ chainEnabled: true, chainItems: items })?.currentTitle).toBe('Put laundry in washers');
  });

  // Same gate as activeChainStep/nextChainStep, and for the same reason: a
  // single-item or disabled chain isn't a chain anywhere else in the UI.
  it('is null when the chain is off', () => {
    expect(chainPreview({ chainEnabled: false, chainIndex: 1, chainItems: items })).toBeNull();
  });

  it('is null for a single-item chain — it reads as a plain task everywhere else', () => {
    expect(chainPreview({ chainEnabled: true, chainIndex: 0, chainItems: [step('Only')] })).toBeNull();
  });
});

describe('isChainFinish', () => {
  const items = [step('Warm up'), step('Main set'), step('Cool down')];

  it('is true on the last step of a chain with no Repeat', () => {
    expect(isChainFinish({ chainEnabled: true, chainIndex: 2, chainItems: items, recurrenceType: 'none' })).toBe(true);
  });

  it('is false mid-chain — that step spawns the next one, it does not finish anything', () => {
    expect(isChainFinish({ chainEnabled: true, chainIndex: 0, chainItems: items, recurrenceType: 'none' })).toBe(false);
    expect(isChainFinish({ chainEnabled: true, chainIndex: 1, chainItems: items, recurrenceType: 'none' })).toBe(false);
  });

  it('is false on the last step when Repeat is set — the chain loops instead of ending', () => {
    expect(isChainFinish({ chainEnabled: true, chainIndex: 2, chainItems: items, recurrenceType: 'daily' })).toBe(false);
  });

  it('is false when the chain is off, or carries no items', () => {
    expect(isChainFinish({ chainEnabled: false, chainIndex: 2, chainItems: items, recurrenceType: 'none' })).toBe(false);
    expect(isChainFinish({ chainEnabled: true, chainIndex: 0, chainItems: [], recurrenceType: 'none' })).toBe(false);
    expect(isChainFinish({})).toBe(false);
  });

  it('defaults a missing recurrenceType to none, like a task carrying no chain fields at all would read', () => {
    expect(isChainFinish({ chainEnabled: true, chainIndex: 2, chainItems: items })).toBe(true);
  });
});

describe('nextChainStep', () => {
  const items = [
    { id: 'a', title: 'Book haircut', estimatedMinutes: null },
    { id: 'b', title: 'Get haircut', estimatedMinutes: null },
  ];

  it('names the step after the active one', () => {
    expect(nextChainStep({ chainEnabled: true, chainIndex: 0, chainItems: items })?.id).toBe('b');
  });

  it('does not wrap round at the last step', () => {
    // A repeating chain's wrap is placed by the recurrence, not by the step
    // that finished the run — see completeTask's atChainEnd.
    expect(nextChainStep({ chainEnabled: true, chainIndex: 1, chainItems: items })).toBeNull();
  });

  it('is null when the task is not stepping through a chain', () => {
    expect(nextChainStep({ chainEnabled: false, chainIndex: 0, chainItems: items })).toBeNull();
    expect(nextChainStep({ chainEnabled: true, chainIndex: 0, chainItems: [items[0]] })).toBeNull();
    expect(nextChainStep({})).toBeNull();
  });
});

describe('chainStepAdvancesInPlace', () => {
  const items = [step('Chop vegetables'), step('Cook rice'), step('Plate up')];

  it('is true mid-chain on a plain, non-recurring chain — the common case', () => {
    expect(chainStepAdvancesInPlace({ chainEnabled: true, chainIndex: 0, chainItems: items, recurrenceType: 'none' })).toBe(true);
  });

  it('is false on the last step — it ends, or waits for the recurrence to wrap it', () => {
    expect(chainStepAdvancesInPlace({ chainEnabled: true, chainIndex: 2, chainItems: items, recurrenceType: 'none' })).toBe(false);
  });

  it('is false mid-chain when the step is gated behind its own recurrence schedule', () => {
    expect(chainStepAdvancesInPlace({
      chainEnabled: true, chainIndex: 0, chainItems: items, recurrenceType: 'daily', chainStepOnSchedule: true,
    })).toBe(false);
  });

  it('is true mid-chain when chainStepOnSchedule is set but the chain has no recurrence to wait for', () => {
    expect(chainStepAdvancesInPlace({
      chainEnabled: true, chainIndex: 0, chainItems: items, recurrenceType: 'none', chainStepOnSchedule: true,
    })).toBe(true);
  });

  it('is false when the chain is off, or carries no items', () => {
    expect(chainStepAdvancesInPlace({ chainEnabled: false, chainIndex: 0, chainItems: items })).toBe(false);
    expect(chainStepAdvancesInPlace({ chainEnabled: true, chainIndex: 0, chainItems: [] })).toBe(false);
    expect(chainStepAdvancesInPlace({})).toBe(false);
  });

  it('defaults a missing index to the first step', () => {
    expect(chainStepAdvancesInPlace({ chainEnabled: true, chainItems: items, recurrenceType: 'none' })).toBe(true);
  });
});

describe('nextChainStepTitle', () => {
  const items = [
    { id: 'a', title: 'Book haircut', estimatedMinutes: null },
    { id: 'b', title: 'Get haircut', estimatedMinutes: null },
  ];

  it('names the step after the given one', () => {
    expect(nextChainStepTitle(items, 'a')).toBe('Get haircut');
  });

  it('is null for the last step, an unknown id, and no id at all', () => {
    expect(nextChainStepTitle(items, 'b')).toBeNull();
    expect(nextChainStepTitle(items, 'gone')).toBeNull();
    expect(nextChainStepTitle(items, null)).toBeNull();
  });
});

describe('parseChainItems', () => {
  it('fills in defaults for rows stored before the fields existed', () => {
    expect(parseChainItems([{ id: 'c1', title: 'Stretch' }])).toEqual([
      {
        id: 'c1', title: 'Stretch', estimatedMinutes: null, deliverableKind: null,
        deliverableDatesNextStep: false,
        medicationName: null, medicationAmount: null, medicationUnit: null,
        linkUrl: null, notes: null,
      },
    ]);
  });

  it('keeps a stored step note and drops a blank one', () => {
    const [a, b] = parseChainItems([
      { id: 'c1', title: 'Get cash', notes: 'Bring $60' },
      { id: 'c2', title: 'Get haircut', notes: '   ' },
    ]);
    expect(a.notes).toBe('Bring $60');
    expect(b.notes).toBeNull();
  });

  it('keeps a stored estimate', () => {
    expect(parseChainItems([{ id: 'c1', title: 'Stretch', estimatedMinutes: 5 }])).toEqual([
      {
        id: 'c1', title: 'Stretch', estimatedMinutes: 5, deliverableKind: null,
        deliverableDatesNextStep: false,
        medicationName: null, medicationAmount: null, medicationUnit: null,
        linkUrl: null, notes: null,
      },
    ]);
  });

  it('keeps a stored question and its dates-next-step flag', () => {
    expect(parseChainItems([
      { id: 'c1', title: 'Book haircut', deliverableKind: 'date', deliverableDatesNextStep: true },
    ])).toEqual([
      {
        id: 'c1', title: 'Book haircut', estimatedMinutes: null,
        deliverableKind: 'date', deliverableDatesNextStep: true,
        medicationName: null, medicationAmount: null, medicationUnit: null,
        linkUrl: null, notes: null,
      },
    ]);
  });

  it('keeps a stored link', () => {
    const [item] = parseChainItems([
      { id: 'c1', title: 'Check email', linkUrl: 'googlegmail://' },
    ]);
    expect(item.linkUrl).toBe('googlegmail://');
  });

  it('drops a non-string link rather than passing it through', () => {
    expect(parseChainItems([{ id: 'c1', title: 'x', linkUrl: 42 }])[0].linkUrl).toBeNull();
  });

  it('keeps a stored medication and its dose', () => {
    const [item] = parseChainItems([
      { id: 'c1', title: 'Morning pills', medicationName: 'Sertraline', medicationAmount: 50, medicationUnit: 'mg' },
    ]);
    expect(item.medicationName).toBe('Sertraline');
    expect(item.medicationAmount).toBe(50);
    expect(item.medicationUnit).toBe('mg');
  });

  it('drops an amount with no medication to belong to', () => {
    // The name is the switch, so an orphan amount could never be read back and
    // would reappear the moment a name was typed — under a medicine nobody
    // entered it for.
    const [item] = parseChainItems([
      { id: 'c1', title: 'x', medicationAmount: 50, medicationUnit: 'mg' },
    ]);
    expect(item.medicationName).toBeNull();
    expect(item.medicationAmount).toBeNull();
    expect(item.medicationUnit).toBeNull();
  });

  it('drops an amount with no unit to be read in', () => {
    const [item] = parseChainItems([
      { id: 'c1', title: 'x', medicationName: 'Sertraline', medicationAmount: 50 },
    ]);
    expect(item.medicationName).toBe('Sertraline');
    expect(item.medicationAmount).toBeNull();
  });

  it('rejects a stored kind that is not one of the three', () => {
    // JSON off disk, so it can say anything — a value the pickers can't
    // produce must not reach deliverableMeta, which would return undefined
    // and take the row down with it.
    expect(parseChainItems([{ id: 'c1', title: 'x', deliverableKind: 'colour' }])[0].deliverableKind).toBeNull();
    expect(parseChainItems([{ id: 'c1', title: 'x', deliverableKind: 3 }])[0].deliverableKind).toBeNull();
  });

  it('coerces a truthy-but-not-true dates-next-step flag to false', () => {
    expect(parseChainItems([{ id: 'c1', title: 'x', deliverableDatesNextStep: 1 }])[0].deliverableDatesNextStep)
      .toBe(false);
  });

  it('coerces a non-numeric estimate to null rather than passing it through', () => {
    expect(parseChainItems([{ id: 'c1', title: 'Stretch', estimatedMinutes: '5' }])[0].estimatedMinutes).toBeNull();
  });

  it('returns an empty list for anything that is not an array', () => {
    expect(parseChainItems(undefined)).toEqual([]);
    expect(parseChainItems(null)).toEqual([]);
    expect(parseChainItems('[]')).toEqual([]);
  });
});

describe('chainStepsLeft', () => {
  const items = ['a', 'b', 'c'].map(id => ({ id, title: id, estimatedMinutes: null }));

  it('counts the steps after the active one', () => {
    expect(chainStepsLeft({ chainEnabled: true, chainItems: items, chainIndex: 0 })).toBe(2);
    expect(chainStepsLeft({ chainEnabled: true, chainItems: items, chainIndex: 2 })).toBe(0);
  });

  it('is 0 for a chain that takes one step per repeat', () => {
    expect(chainStepsLeft({ chainEnabled: true, chainItems: items, chainIndex: 0, recurrenceType: 'daily', chainStepOnSchedule: true })).toBe(0);
  });
});

