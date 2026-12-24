import type { ChainItem, MedicationLog } from '../types';
import {
  DOSE_UNITS,
  MIN_TREND_DOSES,
  STRENGTH_UNITS,
  amountInUnit,
  doseTotal,
  isCountedUnit,
  normalizeDoseUnit,
  canCarryMedication,
  doseCountInWindow,
  dosesOnDay,
  formatDose,
  frequencyTrend,
  hasScheduledTask,
  hasDoseOnDay,
  isAsNeededMedication,
  logsOnDay,
  medicationFor,
  medicationsFor,
  parseMedicationExtras,
  MAX_MEDICATION_EXTRAS,
  medicationKey,
  medicationLogSummary,
  medicationStats,
  medicationVocabulary,
  parseRegisteredMedications,
  milestoneOffers,
  parseArchivedMedications,
  repeatDose,
  scheduledDosesToday,
  taskSupplyFor,
  type MedicationSource,
} from '../utils/medicationLog';

let seq = 0;

function dose(overrides: Partial<MedicationLog> = {}): MedicationLog {
  seq++;
  const dayKey = overrides.dayKey ?? '2026-09-11';
  return {
    id: `dose-${seq}`,
    name: 'Ibuprofen',
    takenAt: `${dayKey}T09:00:00.000Z`,
    dayKey,
    amount: null,
    unit: null,
    asNeeded: false,
    taskId: null,
    note: null,
    ...overrides,
  };
}

describe('canCarryMedication', () => {
  const base = { completed: false, archived: false, parentId: null, recurrenceType: 'daily' as const, medicationName: null };

  it('accepts an open repeating task with no medication', () => {
    expect(canCarryMedication(base)).toBe(true);
  });

  it('refuses a one-off, a finished or archived task, a subtask, and one already recording a medication', () => {
    expect(canCarryMedication({ ...base, recurrenceType: 'none' })).toBe(false);
    expect(canCarryMedication({ ...base, completed: true })).toBe(false);
    expect(canCarryMedication({ ...base, archived: true })).toBe(false);
    expect(canCarryMedication({ ...base, parentId: 'p' })).toBe(false);
    expect(canCarryMedication({ ...base, medicationName: 'Sertraline' })).toBe(false);
  });
});

describe('medicationKey', () => {
  it('folds case and surrounding space', () => {
    expect(medicationKey('  Ibuprofen ')).toBe('ibuprofen');
    expect(medicationKey('IBUPROFEN')).toBe(medicationKey('ibuprofen'));
  });

  it('refuses to fold two strengths of one medicine together', () => {
    // The whole point of the no-fuzzy-matching rule: these are different doses
    // and treating them as one medicine would misstate a record.
    expect(medicationKey('Ibuprofen 200')).not.toBe(medicationKey('Ibuprofen 400'));
  });

  it('does not de-pluralise or stem', () => {
    expect(medicationKey('vitamin')).not.toBe(medicationKey('vitamins'));
  });
});

describe('medicationVocabulary', () => {
  it('ranks most-logged first, then alphabetically', () => {
    const logs = [
      dose({ name: 'Sertraline' }),
      dose({ name: 'Ibuprofen' }),
      dose({ name: 'Ibuprofen' }),
      dose({ name: 'Antihistamine' }),
    ];
    expect(medicationVocabulary(logs)).toEqual(['Ibuprofen', 'Antihistamine', 'Sertraline']);
  });

  it('collapses spellings onto one entry', () => {
    const logs = [dose({ name: 'Ibuprofen' }), dose({ name: 'ibuprofen' })];
    expect(medicationVocabulary(logs)).toEqual(['Ibuprofen']);
  });

  it('ignores a blank name rather than producing an empty pill', () => {
    expect(medicationVocabulary([dose({ name: '   ' })])).toEqual([]);
  });

  it('leaves out an archived medication but keeps the rest', () => {
    const logs = [dose({ name: 'Sertraline' }), dose({ name: 'Ibuprofen' })];
    expect(medicationVocabulary(logs, ['sertraline'])).toEqual(['Ibuprofen']);
  });
});

describe('parseArchivedMedications', () => {
  it('reads a stored list and drops duplicates and non-strings', () => {
    expect(parseArchivedMedications('["a","a",3,"","b"]')).toEqual(['a', 'b']);
  });

  it('treats a missing, malformed or non-list value as nothing archived', () => {
    expect(parseArchivedMedications(null)).toEqual([]);
    expect(parseArchivedMedications('{oops')).toEqual([]);
    expect(parseArchivedMedications('{"a":1}')).toEqual([]);
  });
});

describe('day reads', () => {
  const logs = [
    dose({ dayKey: '2026-09-11', takenAt: '2026-09-11T20:00:00.000Z' }),
    dose({ dayKey: '2026-09-11', takenAt: '2026-09-11T08:00:00.000Z' }),
    dose({ dayKey: '2026-09-10' }),
    dose({ dayKey: '2026-09-11', name: 'Sertraline' }),
  ];

  it('reads a day oldest first', () => {
    const day = logsOnDay(logs, '2026-09-11');
    expect(day).toHaveLength(3);
    expect(day[0].takenAt < day[1].takenAt).toBe(true);
  });

  it('counts doses of one medicine on a day', () => {
    expect(dosesOnDay(logs, '2026-09-11', 'ibuprofen')).toBe(2);
    expect(dosesOnDay(logs, '2026-09-11', 'sertraline')).toBe(1);
    expect(dosesOnDay(logs, '2026-09-09', 'ibuprofen')).toBe(0);
  });

  it('answers whether something was taken at all on a day', () => {
    expect(hasDoseOnDay(logs, '2026-09-10', 'ibuprofen')).toBe(true);
    expect(hasDoseOnDay(logs, '2026-09-10', 'sertraline')).toBe(false);
  });
});

describe('formatDose', () => {
  it('pluralises a countable unit and leaves a measure alone', () => {
    expect(formatDose(dose({ amount: 2, unit: 'tablet' }))).toBe('2 tablets');
    expect(formatDose(dose({ amount: 1, unit: 'tablet' }))).toBe('1 tablet');
    expect(formatDose(dose({ amount: 200, unit: 'mg' }))).toBe('200 mg');
  });

  it('is null when no amount was stated', () => {
    expect(formatDose(dose())).toBeNull();
    expect(formatDose(dose({ amount: 2, unit: null }))).toBeNull();
    expect(formatDose(dose({ amount: null, unit: 'mg' }))).toBeNull();
  });

  it('renders a zero rather than treating it as absent', () => {
    // 0 and null are different in the schema and must stay different here.
    expect(formatDose(dose({ amount: 0, unit: 'mg' }))).toBe('0 mg');
  });

  it('has a plural for every countable unit it offers', () => {
    for (const unit of DOSE_UNITS) {
      const formatted = formatDose(dose({ amount: 3, unit: unit.value }));
      expect(formatted).toBe(`3 ${unit.plural ?? unit.value}`);
    }
  });
});

describe('medicationLogSummary', () => {
  it('leads with the name and adds the dose where there is one', () => {
    expect(medicationLogSummary(dose({ name: 'Ibuprofen', amount: 400, unit: 'mg' })))
      .toBe('Ibuprofen 400 mg');
  });

  it('says when a dose was taken as needed', () => {
    expect(medicationLogSummary(dose({ name: 'Ibuprofen', asNeeded: true })))
      .toBe('Ibuprofen as needed');
  });

  it('is just the name when nothing else was recorded', () => {
    expect(medicationLogSummary(dose({ name: 'Sertraline' }))).toBe('Sertraline');
  });
});

describe('isAsNeededMedication', () => {
  it('is true when any dose said so', () => {
    const logs = [
      dose({ name: 'Ibuprofen', asNeeded: false }),
      dose({ name: 'Ibuprofen', asNeeded: true }),
    ];
    expect(isAsNeededMedication(logs, 'ibuprofen')).toBe(true);
  });

  it('is false for a medicine only ever taken on schedule', () => {
    expect(isAsNeededMedication([dose({ name: 'Sertraline' })], 'sertraline')).toBe(false);
  });
});

describe('medicationStats', () => {
  it('counts doses and days separately', () => {
    const logs = [
      dose({ dayKey: '2026-09-11' }),
      dose({ dayKey: '2026-09-11' }),
      dose({ dayKey: '2026-09-10' }),
    ];
    const [stat] = medicationStats(logs);
    expect(stat.doses).toBe(3);
    expect(stat.days).toBe(2);
  });

  it('has no minimum — one dose still gets a row', () => {
    // Tallies have no threshold; only comparisons do.
    expect(medicationStats([dose()])).toHaveLength(1);
  });

  it('reports the most common dose as typical', () => {
    const logs = [
      dose({ amount: 400, unit: 'mg' }),
      dose({ amount: 400, unit: 'mg' }),
      dose({ amount: 200, unit: 'mg' }),
    ];
    expect(medicationStats(logs)[0].typicalDose).toBe('400 mg');
  });

  it('has a null typical dose when no amount was ever stated', () => {
    expect(medicationStats([dose(), dose()])[0].typicalDose).toBeNull();
  });

  it('labels by the most recent spelling', () => {
    const logs = [
      dose({ name: 'ibuprofen', takenAt: '2026-09-01T09:00:00.000Z' }),
      dose({ name: 'Ibuprofen', takenAt: '2026-09-11T09:00:00.000Z' }),
    ];
    expect(medicationStats(logs)[0].name).toBe('Ibuprofen');
  });

  it('sorts most recently taken first', () => {
    const logs = [
      dose({ name: 'Sertraline', takenAt: '2026-09-01T09:00:00.000Z' }),
      dose({ name: 'Ibuprofen', takenAt: '2026-09-11T09:00:00.000Z' }),
    ];
    expect(medicationStats(logs).map(s => s.name)).toEqual(['Ibuprofen', 'Sertraline']);
  });
});

describe('doseCountInWindow', () => {
  it('counts the window inclusive of its last day', () => {
    const logs = [
      dose({ dayKey: '2026-09-11' }),
      dose({ dayKey: '2026-09-05' }),
      dose({ dayKey: '2026-09-04' }),
    ];
    // 7 days ending 2026-09-11 covers 09-05..09-11.
    expect(doseCountInWindow(logs, 'ibuprofen', '2026-09-11', 7)).toBe(2);
  });
});

describe('frequencyTrend', () => {
  // A log running since 2026-08-01 so both windows are covered.
  const anchor = dose({ name: 'Ibuprofen', dayKey: '2026-08-01' });

  it('compares the recent window against the one before it', () => {
    const logs = [
      anchor,
      dose({ dayKey: '2026-09-11' }),
      dose({ dayKey: '2026-09-10' }),
      dose({ dayKey: '2026-09-09' }),
      dose({ dayKey: '2026-09-01' }),
    ];
    const trend = frequencyTrend(logs, 'ibuprofen', '2026-09-11', 7);
    expect(trend).toEqual({ recent: 3, previous: 1, days: 7 });
  });

  it('refuses when the log had not started for the earlier window', () => {
    // Every dose is inside the recent window; the earlier one is empty because
    // the log did not exist, not because nothing was taken.
    const logs = [
      dose({ dayKey: '2026-09-11' }),
      dose({ dayKey: '2026-09-10' }),
      dose({ dayKey: '2026-09-09' }),
      dose({ dayKey: '2026-09-08' }),
    ];
    expect(frequencyTrend(logs, 'ibuprofen', '2026-09-11', 7)).toBeNull();
  });

  it('refuses below the dose floor', () => {
    const logs = [anchor, dose({ dayKey: '2026-09-11' })];
    expect(frequencyTrend(logs, 'ibuprofen', '2026-09-11', 7)).toBeNull();
  });

  it('draws once the floor is met', () => {
    const logs = [
      anchor,
      dose({ dayKey: '2026-09-11' }),
      dose({ dayKey: '2026-09-10' }),
      dose({ dayKey: '2026-09-03' }),
      dose({ dayKey: '2026-09-02' }),
    ];
    const trend = frequencyTrend(logs, 'ibuprofen', '2026-09-11', 7);
    expect(trend).not.toBeNull();
    expect(trend!.recent + trend!.previous).toBe(MIN_TREND_DOSES);
  });

  it('is null for an empty log', () => {
    expect(frequencyTrend([], 'ibuprofen', '2026-09-11', 7)).toBeNull();
  });

  it('counts a fall as readily as a rise', () => {
    const logs = [
      anchor,
      dose({ dayKey: '2026-09-01' }),
      dose({ dayKey: '2026-09-02' }),
      dose({ dayKey: '2026-09-03' }),
      dose({ dayKey: '2026-09-11' }),
    ];
    const trend = frequencyTrend(logs, 'ibuprofen', '2026-09-11', 7);
    expect(trend).toEqual({ recent: 1, previous: 3, days: 7 });
  });
});

describe('medicationsFor and extras', () => {
  const base = { medicationName: 'Iron', medicationAmount: 1, medicationUnit: 'capsule' as string | null, medicationExtras: [
    { name: 'Vitamin C', amount: 500, unit: 'mg' },
    { name: ' iron ', amount: null, unit: null },
    { name: 'Zinc', amount: null, unit: null },
  ] };

  it('records the main dose and each distinct extra, and drops one naming the main medicine again', () => {
    expect(medicationsFor(base)).toEqual([
      { name: 'Iron', amount: 1, unit: 'capsule' },
      { name: 'Vitamin C', amount: 500, unit: 'mg' },
      { name: 'Zinc', amount: null, unit: null },
    ]);
  });

  it('records nothing without a main medicine: the name is the switch', () => {
    expect(medicationsFor({ ...base, medicationName: null })).toEqual([]);
    expect(medicationsFor({ ...base, medicationName: '  ' })).toEqual([]);
  });

  it('leaves the extras out beside a chain step that names its own medicine', () => {
    const chainItems = [
      { id: 's1', title: 'Step', estimatedMinutes: null, deliverableKind: null, medicationName: 'Sertraline' },
      { id: 's2', title: 'Next', estimatedMinutes: null, deliverableKind: null },
    ] as unknown as ChainItem[];
    expect(medicationsFor({ ...base, chainEnabled: true, chainIndex: 0, chainItems } as never)).toEqual([
      { name: 'Sertraline', amount: null, unit: null },
    ]);
  });

  it('counts a task as scheduling every medicine it records', () => {
    const task = { ...base, completed: false, archived: false, parentId: null, recurrenceType: 'daily' as const };
    expect(hasScheduledTask([task], 'Vitamin C')).toBe(true);
    expect(hasScheduledTask([task], 'Iron')).toBe(true);
    expect(hasScheduledTask([task], 'Magnesium')).toBe(false);
  });

  it('reads a stored list back: well-formed entries only, a dose as a pair or not at all', () => {
    expect(parseMedicationExtras(JSON.stringify([
      { name: 'A', amount: 5, unit: 'mg' },
      { name: 'B', amount: 5, unit: null },
      { name: 'C', amount: 0, unit: 'mg' },
      { name: '', amount: 1, unit: 'mg' },
      'junk',
    ]))).toEqual([
      { name: 'A', amount: 5, unit: 'mg' },
      { name: 'B', amount: null, unit: null },
      { name: 'C', amount: null, unit: null },
    ]);
    expect(parseMedicationExtras('not json')).toEqual([]);
    expect(parseMedicationExtras(null)).toEqual([]);
    const many = Array.from({ length: MAX_MEDICATION_EXTRAS + 3 }, (_, i) => ({ name: `M${i}`, amount: null, unit: null }));
    expect(parseMedicationExtras(many)).toHaveLength(MAX_MEDICATION_EXTRAS);
  });
});

describe('medicationFor', () => {
  const step = (overrides: Partial<ChainItem> = {}): ChainItem => ({
    id: 'step-1',
    title: 'Step',
    estimatedMinutes: null,
    deliverableKind: null,
    ...overrides,
  });

  const source = (overrides: Partial<MedicationSource> = {}): MedicationSource => ({
    medicationName: null,
    medicationAmount: null,
    medicationUnit: null,
    ...overrides,
  });

  it('is null for a task recording nothing', () => {
    expect(medicationFor(source())).toBeNull();
  });

  it('reads the task when there is no chain', () => {
    expect(medicationFor(source({
      medicationName: 'Sertraline', medicationAmount: 50, medicationUnit: 'mg',
    }))).toEqual({ name: 'Sertraline', amount: 50, unit: 'mg' });
  });

  it('treats a blank name as recording nothing', () => {
    expect(medicationFor(source({ medicationName: '   ', medicationAmount: 50 }))).toBeNull();
  });

  it('prefers the active chain step', () => {
    // "morning pills / evening pills" must not log the morning dose at night.
    expect(medicationFor(source({
      medicationName: 'Morning pills',
      chainEnabled: true,
      chainIndex: 1,
      chainItems: [step({ id: 'a', medicationName: 'Morning pills' }), step({ id: 'b', medicationName: 'Evening pills' })],
    }))).toEqual({ name: 'Evening pills', amount: null, unit: null });
  });

  it('falls back to the task for a step carrying nothing of its own', () => {
    expect(medicationFor(source({
      medicationName: 'Sertraline', medicationAmount: 50, medicationUnit: 'mg',
      chainEnabled: true,
      chainIndex: 0,
      chainItems: [step({ id: 'a' }), step({ id: 'b' })],
    }))).toEqual({ name: 'Sertraline', amount: 50, unit: 'mg' });
  });

  it('resolves the step as a set, never field by field', () => {
    // The rule that matters: a step naming only "Ibuprofen" must NOT inherit
    // the task's 50 mg and report a dose of one medicine at another's
    // strength — a number nobody entered under a name somebody did.
    expect(medicationFor(source({
      medicationName: 'Sertraline', medicationAmount: 50, medicationUnit: 'mg',
      chainEnabled: true,
      chainIndex: 0,
      chainItems: [step({ id: 'a', medicationName: 'Ibuprofen' }), step({ id: 'b' })],
    }))).toEqual({ name: 'Ibuprofen', amount: null, unit: null });
  });

  it('ignores a single-item chain, like every other step reader', () => {
    expect(medicationFor(source({
      medicationName: 'Sertraline',
      chainEnabled: true,
      chainIndex: 0,
      chainItems: [step({ id: 'a', medicationName: 'Ignored' })],
    }))).toEqual({ name: 'Sertraline', amount: null, unit: null });
  });

  it('ignores chain steps while the chain is off', () => {
    expect(medicationFor(source({
      medicationName: 'Sertraline',
      chainEnabled: false,
      chainIndex: 0,
      chainItems: [step({ id: 'a', medicationName: 'Ignored' }), step({ id: 'b' })],
    }))).toEqual({ name: 'Sertraline', amount: null, unit: null });
  });
});

describe('repeatDose', () => {
  it('repeats the most recent dose of that medication, as needed', () => {
    const logs = [
      dose({ takenAt: '2026-09-10T09:00:00.000Z', amount: 200, unit: 'mg' }),
      dose({ takenAt: '2026-09-11T09:00:00.000Z', amount: 400, unit: 'mg', asNeeded: false }),
      dose({ name: 'Other', takenAt: '2026-09-12T09:00:00.000Z', amount: 1, unit: 'tablet' }),
    ];
    expect(repeatDose(logs, 'ibuprofen')).toEqual({ name: 'Ibuprofen', amount: 400, unit: 'mg', asNeeded: true });
  });

  it('falls back to the name alone', () => {
    expect(repeatDose([], ' Ibuprofen ')).toEqual({ name: 'Ibuprofen', amount: null, unit: null, asNeeded: true });
  });
});

describe('scheduledDosesToday', () => {
  it('counts a task once however many medicines it recorded, and leaves out doses with no task', () => {
    const taken = [dose({ taskId: 'a' }), dose({ taskId: 'a', name: 'Zinc' }), dose({ taskId: null }), dose({ taskId: 'b' })];
    expect(scheduledDosesToday(taken, ['c'])).toEqual({ done: 2, total: 3 });
  });

  it('keeps a task that is still open as due, whatever it has logged', () => {
    expect(scheduledDosesToday([dose({ taskId: 'a' })], ['a'])).toEqual({ done: 0, total: 1 });
    expect(scheduledDosesToday([dose({ taskId: null })], [])).toEqual({ done: 0, total: 0 });
  });
});

describe('milestoneOffers', () => {
  const today = '2026-09-20';

  it('offers a medication first taken in the last two weeks', () => {
    const logs = [dose({ name: 'Sertraline', dayKey: '2026-09-15' }), dose({ name: 'Sertraline', dayKey: '2026-09-18' })];
    expect(milestoneOffers(logs, [], [], today)).toEqual([
      { key: 'sertraline', name: 'Sertraline', firstDayKey: '2026-09-15' },
    ]);
  });

  it('skips one started longer ago, dismissed, or already named by a milestone', () => {
    const logs = [
      dose({ name: 'Old', dayKey: '2026-09-01' }),
      dose({ name: 'Old', dayKey: '2026-09-19' }),
      dose({ name: 'Dismissed', dayKey: '2026-09-19' }),
      dose({ name: 'Sertraline', dayKey: '2026-09-19' }),
    ];
    expect(milestoneOffers(logs, ['Started SERTRALINE'], ['dismissed'], today)).toEqual([]);
  });
});

describe('taskSupplyFor', () => {
  const task = (over: Record<string, unknown>) => ({
    id: 't', completed: false, archived: false, parentId: null, supplyCount: 10, createdAt: '2026-09-01T00:00:00.000Z',
    medicationName: 'Sertraline', medicationAmount: 50, medicationUnit: 'mg', chainItems: [], chainIndex: 0,
    ...over,
  }) as unknown as Parameters<typeof taskSupplyFor>[0][number];

  it('finds the newest live task counting this medication', () => {
    const tasks = [
      task({ id: 'old' }),
      task({ id: 'new', createdAt: '2026-09-05T00:00:00.000Z' }),
      task({ id: 'done', completed: true, createdAt: '2026-09-09T00:00:00.000Z' }),
      task({ id: 'nosupply', supplyCount: null, createdAt: '2026-09-09T00:00:00.000Z' }),
      task({ id: 'other', medicationName: 'Ibuprofen', createdAt: '2026-09-09T00:00:00.000Z' }),
    ];
    expect(taskSupplyFor(tasks, ' sertraline ')?.id).toBe('new');
    expect(taskSupplyFor(tasks, 'Melatonin')).toBeNull();
  });
});

describe('medications added by name', () => {
  it('are in the vocabulary with no doses, after the ones with doses', () => {
    const logs = [dose({ name: 'Ibuprofen' })];
    expect(medicationVocabulary(logs, [], ['Zinc', 'ibuprofen'])).toEqual(['Ibuprofen', 'Zinc']);
  });

  it('leave out an archived one', () => {
    expect(medicationVocabulary([], ['zinc'], ['Zinc'])).toEqual([]);
  });

  it('appear in the stats with no doses, last, and no last-taken date', () => {
    const stats = medicationStats([dose({ name: 'Ibuprofen' })], ['Zinc']);
    expect(stats.map(s => s.name)).toEqual(['Ibuprofen', 'Zinc']);
    expect(stats[1]).toMatchObject({ doses: 0, days: 0, lastTakenAt: null, asNeeded: false, typicalDose: null });
  });

  it('parse back, tolerating junk and keeping the first spelling per key', () => {
    expect(parseRegisteredMedications(null)).toEqual([]);
    expect(parseRegisteredMedications('nope')).toEqual([]);
    expect(parseRegisteredMedications('["Zinc"," zinc ",3,"","Iron"]')).toEqual(['Zinc', 'Iron']);
  });
});

describe('how a medication is taken, and its usual amount', () => {
  it('lets a stated answer override what the doses say', () => {
    const logs = [dose({ name: 'Ibuprofen', asNeeded: true })];
    expect(medicationStats(logs)[0].asNeeded).toBe(true);
    expect(medicationStats(logs, [], { ibuprofen: { asNeeded: false } })[0].asNeeded).toBe(false);
    expect(medicationStats([dose({ name: 'Ibuprofen' })], [], { ibuprofen: { asNeeded: true } })[0].asNeeded).toBe(true);
  });

  it('marks a medication with no doses as needed when told so', () => {
    expect(medicationStats([], ['Zinc'], { zinc: { asNeeded: true } })[0].asNeeded).toBe(true);
  });

  it('shows the usual amount until a dose states one', () => {
    const usual = { zinc: { usualDoses: [{ amount: 50, unit: 'mg' }, { amount: 25, unit: 'mg' }] } };
    expect(medicationStats([], ['Zinc'], usual)[0].typicalDose).toBe('50 mg');
    const logs = [dose({ name: 'Zinc', amount: 25, unit: 'mg' })];
    expect(medicationStats(logs, [], usual)[0].typicalDose).toBe('25 mg');
  });

  it('records the usual amount before any dose, and the last dose after', () => {
    expect(repeatDose([], 'Zinc', { amount: 50, unit: 'mg' })).toMatchObject({ amount: 50, unit: 'mg' });
    const logs = [dose({ name: 'Zinc', amount: 25, unit: 'mg' })];
    expect(repeatDose(logs, 'Zinc', { amount: 50, unit: 'mg' })).toMatchObject({ amount: 25, unit: 'mg' });
  });
});

describe('hasScheduledTask', () => {
  const task = (over: Record<string, unknown>) => ({
    completed: false, archived: false, parentId: null, recurrenceType: 'daily',
    medicationName: 'Vitamin D', medicationAmount: null, medicationUnit: null, chainItems: [], chainIndex: 0,
    ...over,
  }) as unknown as Parameters<typeof hasScheduledTask>[0][number];

  it('is true for an open repeating task recording the medication', () => {
    expect(hasScheduledTask([task({})], ' vitamin d ')).toBe(true);
  });

  it('ignores one-off, finished, archived, subtask and other-medication tasks', () => {
    const tasks = [
      task({ recurrenceType: 'none' }),
      task({ completed: true }),
      task({ archived: true }),
      task({ parentId: 'p' }),
      task({ medicationName: 'Zinc' }),
    ];
    expect(hasScheduledTask(tasks, 'Vitamin D')).toBe(false);
    expect(hasScheduledTask([], '')).toBe(false);
  });
});

describe('strength', () => {
  const capsule = (amount: number | null, strength?: { amount: number; unit: string } | null) =>
    ({ amount, unit: amount === null ? null : 'capsule', strength });

  it('reads a capsule dose as its total in the strength unit', () => {
    expect(formatDose(capsule(1, { amount: 125, unit: 'mcg' }))).toBe('1 capsule (125 mcg)');
    expect(formatDose(capsule(2, { amount: 125, unit: 'mcg' }))).toBe('2 capsules (250 mcg)');
    expect(doseTotal(capsule(1.5, { amount: 100, unit: 'mg' }))).toEqual({ amount: 150, unit: 'mg' });
  });

  it('leaves a dose with no stamped strength as it was', () => {
    expect(formatDose(capsule(1))).toBe('1 capsule');
    expect(formatDose(capsule(1, null))).toBe('1 capsule');
    expect(doseTotal(capsule(1))).toBeNull();
  });

  it('never multiplies a measured dose, even one that carries a strength', () => {
    const mg = { amount: 400, unit: 'mg', strength: { amount: 125, unit: 'mcg' } };
    expect(formatDose(mg)).toBe('400 mg');
    expect(doseTotal(mg)).toBeNull();
  });

  it('knows which units are counted and which can state a strength', () => {
    expect(isCountedUnit('capsule')).toBe(true);
    expect(isCountedUnit('puff')).toBe(true);
    expect(isCountedUnit('unit')).toBe(false);
    expect(isCountedUnit('mg')).toBe(false);
    expect(isCountedUnit(null)).toBe(false);
    expect([...STRENGTH_UNITS]).toEqual(['mg', 'mcg', 'g', 'ml']);
  });

  it('contributes to a total only in the unit it was stated in', () => {
    const c = capsule(2, { amount: 125, unit: 'mcg' });
    expect(amountInUnit(c, 'mcg')).toBe(250);
    expect(amountInUnit(c, 'mg')).toBeNull();
    expect(amountInUnit(c, 'capsule')).toBe(2);
    expect(amountInUnit(capsule(2), 'mcg')).toBeNull();
    expect(amountInUnit({ amount: 400, unit: 'mg' }, 'mg')).toBe(400);
  });
});

describe('normalizeDoseUnit', () => {
  it('maps plurals and capitals onto the unit the menu lists', () => {
    expect(normalizeDoseUnit('sprays')).toBe('spray');
    expect(normalizeDoseUnit(' Tablets ')).toBe('tablet');
    expect(normalizeDoseUnit('MG')).toBe('mg');
  });

  it('keeps a unit the list does not know, and returns null for none', () => {
    expect(normalizeDoseUnit('IU')).toBe('IU');
    expect(normalizeDoseUnit('  ')).toBeNull();
    expect(normalizeDoseUnit(null)).toBeNull();
  });

  it('is what a task logs when its stored unit is a plural', () => {
    expect(medicationFor({ medicationName: 'Flonase', medicationAmount: 2, medicationUnit: 'sprays' } as never))
      .toEqual({ name: 'Flonase', amount: 2, unit: 'spray' });
  });
});
