import type { GroceryItem, GroceryListEntry, MedicationLog } from '../types';
import {
  describeSearchAction,
  glassMl,
  isRunnable,
  MAX_GLASSES,
  withGlasses,
  doseStepper,
  withDoseCount,
  MAX_DOSE_STEPS,
  searchActions,
  QUICK_ACTION_LIMIT,
  type DescribeContext,
  type DoseAction,
  type GroceryAction,
  type MoodAction,
  type PantryAction,
  type SearchActionSources,
  type SymptomAction,
  type WaterAction,
} from '../utils/searchActions';
import { resolveClockTime } from '../utils/symptomQuickLog';
import type { MedicationSettingsMap } from '../utils/medicationSettings';

let seq = 0;

function dose(name: string, at: string, overrides: Partial<MedicationLog> = {}): MedicationLog {
  seq++;
  return {
    id: `d-${seq}`,
    name,
    takenAt: new Date(at).toISOString(),
    dayKey: at.slice(0, 10),
    amount: 220,
    unit: 'mg',
    asNeeded: true,
    taskId: null,
    note: null,
    ...overrides,
  };
}

function item(id: string, name: string): GroceryItem {
  return { id, name, nameKey: name.toLowerCase() } as GroceryItem;
}

function entry(itemId: string, listId: string | null, checked = false): GroceryListEntry {
  return { itemId, listId, checked } as GroceryListEntry;
}

const logs: MedicationLog[] = [
  dose('Aleve', '2026-10-01T09:00'),
  dose('Aleve', '2026-10-05T09:00', { amount: 440 }),
  dose('Advil', '2026-10-02T09:00', { amount: 200 }),
  dose('Vitamin D', '2026-10-03T09:00', { amount: 1, unit: 'tablet' }),
];

const meds = (from: MedicationLog[] = logs, archived: string[] = [], settings: MedicationSettingsMap = {}): SearchActionSources =>
  ({ medications: { logs: from, archived, settings } });

const doseNames = (query: string, sources: SearchActionSources = meds()) =>
  searchActions(query, sources).actions.map(a => (a as DoseAction).dose.name);

const groceries = (
  items: GroceryItem[] = [item('milk', 'Milk'), item('eggs', 'Eggs')],
  listEntries: GroceryListEntry[] = [],
  listId: string | null = null,
  listName = 'Groceries',
): SearchActionSources => ({ groceries: { items, listEntries, listId, listName } });

const only = <T,>(query: string, sources: SearchActionSources): T | null => {
  const { actions } = searchActions(query, sources);
  return actions.length === 1 ? (actions[0] as T) : null;
};

describe('searchActions: doses', () => {
  it('offers a dose of a logged medication named after a verb', () => {
    const { actions, onSubmit } = searchActions('take aleve', meds());
    expect(actions).toHaveLength(1);
    expect((actions[0] as DoseAction).dose).toEqual({ name: 'Aleve', amount: 440, unit: 'mg', asNeeded: true });
    expect(onSubmit).toBe(actions[0]);
    expect(doseNames('Took ALEVE.')).toEqual(['Aleve']);
    expect(doseNames('log my aleve')).toEqual(['Aleve']);
  });

  it('repeats the most recent dose when no amount is typed, and records a typed one', () => {
    expect(only<DoseAction>('take aleve 220mg', meds())!.dose).toEqual(
      { name: 'Aleve', amount: 220, unit: 'mg', asNeeded: true });
    expect(only<DoseAction>('take 2 tablets of vitamin d', meds())!.dose).toEqual(
      { name: 'Vitamin D', amount: 2, unit: 'tablet', asNeeded: true });
  });

  it('matches the start of a name or of one of its words', () => {
    expect(doseNames('take a')).toEqual([]); // "a" is a filler word, and nothing is left
    expect(doseNames('take al')).toEqual(['Aleve']);
    expect(doseNames('take ad')).toEqual(['Advil']);
    expect(doseNames('take d')).toEqual(['Vitamin D']);
    expect(doseNames('take leve')).toEqual([]);
  });

  it('puts an exact name ahead of a longer one it starts', () => {
    const more = [...logs, dose('Aleve PM', '2026-10-06T21:00'), dose('Aleve PM', '2026-10-07T21:00')];
    expect(doseNames('take aleve', meds(more))).toEqual(['Aleve', 'Aleve PM']);
    // Two rows, so Return doesn't pick one.
    expect(searchActions('take aleve', meds(more)).onSubmit).toBeNull();
  });

  it('offers a bare name once it is long enough, without letting Return run it', () => {
    expect(doseNames('ale')).toEqual(['Aleve']);
    expect(doseNames('al')).toEqual([]);
    expect(searchActions('aleve', meds()).onSubmit).toBeNull();
  });

  it('offers nothing for a search about something else, or a hidden screen', () => {
    expect(doseNames('buy aleve')).toEqual([]);
    expect(doseNames('take out the trash')).toEqual([]);
    expect(doseNames('take')).toEqual([]);
    expect(doseNames('')).toEqual([]);
    expect(doseNames('take aleve', meds([]))).toEqual([]);
    expect(doseNames('take aleve', { medications: null })).toEqual([]);
  });

  it('starts a first dose from the usual amount, and lets the last dose win after that', () => {
    const settings: MedicationSettingsMap = {
      sumatriptan: { limit: null, supply: null, usualDoses: [{ amount: 1, unit: 'tablet' }] },
    };
    const sources: SearchActionSources = { medications: { logs: [], archived: [], registered: ['Sumatriptan'], settings } };
    const first = searchActions('sumatriptan', sources).actions[0] as DoseAction;
    expect(first.dose).toMatchObject({ name: 'Sumatriptan', amount: 1, unit: 'tablet' });
    // Without one set, the first dose has no amount, as before.
    const bare = searchActions('sumatriptan', { medications: { logs: [], archived: [], registered: ['Sumatriptan'], settings: {} } }).actions[0] as DoseAction;
    expect(bare.dose).toMatchObject({ amount: null, unit: null });
    // Once a dose exists the usual amount no longer stands in: what was last taken is repeated.
    const taken = [dose('Sumatriptan', '2026-10-06T09:00', { amount: 2, unit: 'tablet' })];
    const again = searchActions('sumatriptan', { medications: { logs: taken, archived: [], settings } }).actions[0] as DoseAction;
    expect(again.dose).toMatchObject({ amount: 2, unit: 'tablet' });
  });

  it('leaves out archived medications', () => {
    expect(doseNames('take aleve', meds(logs, ['aleve']))).toEqual([]);
  });

  it('steps a measured dose by half the amount it would record', () => {
    const aleve = only<DoseAction>('take aleve', meds())!;
    expect(doseStepper(aleve)).toEqual({ step: 220, count: 2 });
    expect(withDoseCount(aleve, 1).dose.amount).toBe(220);
    expect(withDoseCount(aleve, 3).dose).toEqual({ name: 'Aleve', amount: 660, unit: 'mg', asNeeded: true });
  });

  it('steps a counted dose by one, starting from the amount typed', () => {
    const d = only<DoseAction>('take 2 tablets of vitamin d', meds())!;
    expect(doseStepper(d)).toEqual({ step: 1, count: 2 });
    expect(withDoseCount(d, 3).dose.amount).toBe(3);
    expect(withDoseCount(d, 1).dose.amount).toBe(1);
    const half = only<DoseAction>('take 1.5 tablets of vitamin d', meds())!;
    expect(doseStepper(half)).toEqual({ step: 0.5, count: 3 });
    expect(withDoseCount(half, 4).dose.amount).toBe(2);
  });

  it('keeps a stepped dose within range, and offers no stepper without an amount', () => {
    const aleve = only<DoseAction>('take aleve', meds())!;
    expect(withDoseCount(aleve, 0).dose.amount).toBe(220);
    expect(withDoseCount(aleve, MAX_DOSE_STEPS + 5).dose.amount).toBe(220 * MAX_DOSE_STEPS);
    const bare = { ...aleve, dose: { ...aleve.dose, amount: null, unit: null } };
    expect(doseStepper(bare)).toBeNull();
    expect(withDoseCount(bare, 3)).toBe(bare);
  });

  it('caps the rows it offers', () => {
    const many = ['Med A', 'Med B', 'Med C', 'Med D', 'Med E'].map(n => dose(n, '2026-10-01T09:00'));
    expect(doseNames('take med', meds(many))).toHaveLength(QUICK_ACTION_LIMIT);
    expect(searchActions('take med', meds(many), 1).actions).toHaveLength(1);
    expect(searchActions('take med', meds(many), 0)).toEqual({ actions: [], onSubmit: null });
  });
});

describe('searchActions: water', () => {
  const water: SearchActionSources = { water: { unit: 'ml' } };

  it('offers a glass, one step of the food log stepper', () => {
    expect(only<WaterAction>('water', water)).toMatchObject({ glasses: 1, ml: 250, explicit: false });
    expect(only<WaterAction>('drank water', water)).toMatchObject({ glasses: 1, ml: 250, explicit: true });
    expect(only<WaterAction>('Had a glass of water', water)).toMatchObject({ glasses: 1, explicit: true });
    expect(only<WaterAction>('2 glasses of water', water)).toMatchObject({ glasses: 2, ml: 500 });
    expect(only<WaterAction>('drank 3 cups water', water)).toMatchObject({ glasses: 3, ml: 750 });
  });

  it('counts a glass in ounces for someone who counts in ounces', () => {
    expect(glassMl('flOz')).toBe(237);
    expect(only<WaterAction>('water', { water: { unit: 'flOz' } })!.ml).toBe(237);
  });

  it('lets Return run it only when the words asked for it', () => {
    expect(searchActions('water', water).onSubmit).toBeNull();
    expect(searchActions('drank water', water).onSubmit?.kind).toBe('water');
  });

  it('resizes the row to another number of glasses, in the unit it was built in', () => {
    const one = only<WaterAction>('water', { water: { unit: 'flOz' } })!;
    expect(withGlasses(one, 3)).toMatchObject({ glasses: 3, ml: one.ml * 3 });
    const two = only<WaterAction>('2 glasses of water', water)!;
    expect(withGlasses(two, 5)).toMatchObject({ glasses: 5, ml: 1250 });
    expect(withGlasses(two, 1)).toMatchObject({ glasses: 1, ml: 250 });
  });

  it('keeps a stepped count within what a typed query could offer', () => {
    const one = only<WaterAction>('water', water)!;
    expect(withGlasses(one, 0).glasses).toBe(1);
    expect(withGlasses(one, MAX_GLASSES + 5)).toMatchObject({ glasses: MAX_GLASSES, ml: MAX_GLASSES * 250 });
  });

  it('leaves a search that only mentions water alone', () => {
    expect(searchActions('water the plants', water).actions).toEqual([]);
    expect(searchActions('drank 40 glasses of water', water).actions).toEqual([]);
    expect(searchActions('water', { water: null }).actions).toEqual([]);
  });
});

describe('searchActions: mood', () => {
  const mood: SearchActionSources = { mood: { symptoms: ['Tired', 'Headache'] } };

  it('opens the log from "mood"', () => {
    expect(only<MoodAction>('mood', mood)).toMatchObject({ mood: null, symptom: null, explicit: false });
    expect(only<MoodAction>('log my mood', mood)).toMatchObject({ mood: null, symptom: null, explicit: true });
  });

  // A known symptom also offers the write, so the log is the second row.
  const moodRow = (query: string) =>
    searchActions(query, mood).actions.find((a): a is MoodAction => a.kind === 'mood');

  it('fills in a symptom you have logged before, spelled your way', () => {
    expect(moodRow('feeling tired')).toMatchObject({ symptom: 'Tired', mood: null });
    expect(moodRow("I'm feeling a bit tired")).toMatchObject({ symptom: 'Tired' });
    expect(moodRow('i feel HEADACHE')).toMatchObject({ symptom: 'Headache' });
  });

  it("fills in a mood only from the scale's own labels", () => {
    expect(only<MoodAction>('feeling low', mood)).toMatchObject({ mood: 2, symptom: null });
    expect(only<MoodAction>('feeling very good', mood)).toMatchObject({ mood: 5 });
    expect(only<MoodAction>('feeling okay', mood)).toMatchObject({ mood: 3 });
    // Not the app's words, so not read as a mood.
    expect(only<MoodAction>('feeling bad', mood)).toMatchObject({ mood: null, symptom: null });
  });

  it('opens the log empty for words it has nothing for', () => {
    expect(only<MoodAction>('feeling like pizza', mood)).toMatchObject({ mood: null, symptom: null });
    expect(searchActions('feeling', mood).onSubmit?.kind).toBe('mood');
  });

  it('offers nothing while the Mood screen is hidden', () => {
    expect(searchActions('feeling tired', { mood: null }).actions).toEqual([]);
    expect(searchActions('log headache', { mood: null }).actions).toEqual([]);
  });
});

describe('searchActions: symptoms', () => {
  const mood: SearchActionSources = { mood: { symptoms: ['Tired', 'Headache'] } };

  it('offers a one-tap write beside the log for a symptom you have logged', () => {
    const { actions, onSubmit } = searchActions('feeling tired', mood);
    expect(actions.map(a => a.kind)).toEqual(['symptom', 'mood']);
    expect(actions[0]).toMatchObject({ symptom: 'Tired', explicit: false });
    // Return still opens the log: it writes nothing.
    expect(onSubmit?.kind).toBe('mood');
  });

  it('runs on Return after "log" or "record" only once a severity is stated, spelled the way the log has it', () => {
    const { actions, onSubmit } = searchActions('log my headache', mood);
    expect(actions).toHaveLength(1);
    expect(onSubmit).toBeNull();
    expect(actions[0]).toMatchObject({ kind: 'symptom', symptom: 'Headache', explicit: true, severity: null });
    expect(searchActions('record TIRED moderate', mood).onSubmit).toMatchObject({ symptom: 'Tired', severity: 2 });
  });

  describe('a 1 to 10 rating', () => {
    const rated: SearchActionSources = { mood: { symptoms: ['Brain fog', 'Headache', 'Vitamin 3 rash'], pinned: ['brain fog', 'Vitamin 3 rash'] } };

    it('is read from "log brain fog 6" for a symptom rated on the slider, with the severity it falls in', () => {
      const { actions, onSubmit } = searchActions('log brain fog 6', rated);
      expect(actions[0]).toMatchObject({ kind: 'symptom', symptom: 'Brain fog', rating: 6, severity: 2, explicit: true });
      expect(onSubmit).toMatchObject({ symptom: 'Brain fog', rating: 6, severity: 2 });
      expect(searchActions('log brain fog 9/10', rated).actions[0]).toMatchObject({ rating: 9, severity: 3 });
    });

    it('keeps a stated time, and puts the rating in the row title', () => {
      const row = searchActions('log brain fog 4 20 min ago', rated).actions[0];
      expect(row).toMatchObject({ symptom: 'Brain fog', rating: 4, severity: 2 });
      expect((row as { at: Date | null }).at).not.toBeNull();
    });

    it('offers no row for a number on a symptom that has no slider, rather than writing a level it was not given', () => {
      expect(searchActions('log headache 6', rated).actions).toEqual([]);
    });

    it('is ignored when the number is part of a name the log already has', () => {
      expect(searchActions('vitamin 3', rated).actions[0]).toMatchObject({ symptom: 'Vitamin 3 rash', severity: null });
    });

    it('offers no row when it is out of range, or when a word and a number both say the level', () => {
      expect(searchActions('log brain fog 11', rated).actions).toEqual([]);
      expect(searchActions('log severe brain fog 6', rated).actions).toEqual([]);
    });
  });

  it('offers the write as you start typing a symptom, without a verb', () => {
    const sources: SearchActionSources = { mood: { symptoms: ['Lightheaded', 'Headache'] } };
    const row = searchActions('light', sources);
    expect(row.actions).toHaveLength(1);
    expect(row.actions[0]).toMatchObject({ kind: 'symptom', symptom: 'Lightheaded', severity: null, at: null, explicit: false });
    // Two letters is too short to mean it, and Return never runs a bare name.
    expect(searchActions('li', sources).actions).toEqual([]);
    expect(row.onSubmit).toBeNull();
  });

  it('reads "I got ..." sentences and a stated severity', () => {
    const sources: SearchActionSources = { mood: { symptoms: ['Lightheaded'] } };
    expect(searchActions('I got lightheaded', sources).actions[0]).toMatchObject({ symptom: 'Lightheaded', severity: null });
    expect(searchActions("I'm really lightheaded", sources).actions[0]).toMatchObject({ symptom: 'Lightheaded' });
    expect(searchActions('severe lightheaded', sources).actions[0]).toMatchObject({ severity: 3 });
    expect(searchActions('log lightheaded, moderate', sources).onSubmit).toMatchObject({ severity: 2, explicit: true });
  });

  it('reads a time stated as a clock or as minutes ago, never in the future', () => {
    const sources: SearchActionSources = { mood: { symptoms: ['Lightheaded'] } };
    const at = (q: string) => (searchActions(q, sources).actions[0] as SymptomAction).at;
    const now = Date.now();
    expect(at('lightheaded 20 min ago')!.getTime()).toBeGreaterThan(now - 20 * 60_000 - 5_000);
    expect(at('lightheaded 20 min ago')!.getTime()).toBeLessThan(now - 20 * 60_000 + 5_000);
    const clock = at('I got lightheaded at 3:40pm')!;
    expect([clock.getHours(), clock.getMinutes()]).toEqual([15, 40]);
    expect(clock.getTime()).toBeLessThanOrEqual(now);
    expect(at('lightheaded 9 am')!.getHours()).toBe(9);
    expect(at('lightheaded')).toBeNull();
  });

  it('resolves a clock time without am/pm to the latest one that has happened', () => {
    const now = new Date(2026, 9, 16, 16, 0);
    expect(resolveClockTime(3, 40, null, now)).toEqual(new Date(2026, 9, 16, 15, 40));
    expect(resolveClockTime(5, 0, null, now)).toEqual(new Date(2026, 9, 16, 5, 0));
    expect(resolveClockTime(9, 0, 'pm', now)).toEqual(new Date(2026, 9, 15, 21, 0));
    expect(resolveClockTime(13, 0, 'pm', now)).toBeNull();
  });

  it('does not take a bare trailing number for a time', () => {
    const sources: SearchActionSources = { mood: { symptoms: ['Vitamin 3 rash'] } };
    expect(searchActions('vitamin 3', sources).actions[0]).toMatchObject({ symptom: 'Vitamin 3 rash', at: null });
  });

  it('never offers a write for a name the log has not seen or a mood label', () => {
    expect(searchActions('log nausea', mood).actions).toEqual([]);
    expect(searchActions('feeling nauseous', mood).actions.map(a => a.kind)).toEqual(['mood']);
    expect(searchActions('feeling low', mood).actions.map(a => a.kind)).toEqual(['mood']);
    expect(searchActions('log my mood', mood).actions.map(a => a.kind)).toEqual(['mood']);
  });
});

describe('searchActions: groceries', () => {
  it('offers to add a catalog item after "buy" or "add"', () => {
    const buy = only<GroceryAction>('buy milk', groceries())!;
    expect(buy).toMatchObject({ name: 'Milk', raw: 'milk', isNew: false, onList: null, listId: null, listName: 'Groceries' });
    expect(searchActions('buy milk', groceries()).onSubmit).toEqual(buy);
    expect(only<GroceryAction>('add eggs', groceries())).toMatchObject({ name: 'Eggs' });
  });

  it('keeps the quantity for the add to read', () => {
    expect(only<GroceryAction>('buy 2 gal milk', groceries())).toMatchObject({ name: 'Milk', raw: '2 gal milk', quantity: '2 gal' });
  });

  it('offers a new item only after "buy", or "add … to the list"', () => {
    expect(only<GroceryAction>('buy saffron', groceries())).toMatchObject({ name: 'saffron', isNew: true });
    expect(searchActions('add saffron', groceries()).actions).toEqual([]);
    expect(only<GroceryAction>('add saffron to the list', groceries())).toMatchObject({ name: 'saffron', raw: 'saffron', isNew: true });
    expect(only<GroceryAction>('add milk to my grocery list', groceries())).toMatchObject({ name: 'Milk', raw: 'milk' });
  });

  it('says so rather than offering an add when the item is already on that list', () => {
    const onList = only<GroceryAction>('buy milk', groceries(undefined, [entry('milk', null)]))!;
    expect(onList.onList).toBe('list');
    expect(isRunnable(onList)).toBe(false);
    expect(searchActions('buy milk', groceries(undefined, [entry('milk', null)])).onSubmit).toBeNull();
    expect(only<GroceryAction>('buy milk', groceries(undefined, [entry('milk', null, true)]))!.onList).toBe('cart');
    // On another list is not on this one.
    expect(only<GroceryAction>('buy milk', groceries(undefined, [entry('milk', 'trip')]))!.onList).toBeNull();
  });

  it('adds to the list it is given', () => {
    expect(only<GroceryAction>('buy milk', groceries(undefined, [], 'trip', 'Beach week')))
      .toMatchObject({ listId: 'trip', listName: 'Beach week' });
  });

  it('offers nothing while Groceries is hidden', () => {
    expect(searchActions('buy milk', { groceries: null }).actions).toEqual([]);
  });
});

describe('searchActions: pantry', () => {
  const pantry = (query: string, sources = groceries()) => only<PantryAction>(query, sources);

  it('offers out for "out of" and its spellings', () => {
    for (const q of ['out of milk', 'we ran out of milk', "I'm out of the milk", 'no more milk', 'just out of milk', 'running out of milk']) {
      expect(pantry(q)).toMatchObject({ kind: 'pantry', itemId: 'milk', name: 'Milk', answer: 'out' });
    }
  });

  it('offers running low for "low on" and "almost out of"', () => {
    for (const q of ['low on milk', 'running low on milk', "we're getting low on milk", 'almost out of milk', 'nearly out of the milk']) {
      expect(pantry(q)).toMatchObject({ itemId: 'milk', answer: 'low' });
    }
  });

  it('lets Return run it, since the line named the answer', () => {
    const action = pantry('out of milk')!;
    expect(isRunnable(action)).toBe(true);
    expect(searchActions('out of milk', groceries()).onSubmit).toEqual(action);
  });

  it('matches the catalog the way an add does, and never offers a new item', () => {
    expect(pantry('out of Eggs')).toMatchObject({ itemId: 'eggs' });
    expect(pantry('out of egg')).toMatchObject({ itemId: 'eggs' });
    expect(searchActions('out of saffron', groceries()).actions).toEqual([]);
    expect(searchActions('out of mi', groceries()).actions).toEqual([]);
  });

  it('is not confused with a sentence that only starts like one', () => {
    expect(searchActions('outside milk', groceries()).actions).toEqual([]);
    expect(searchActions('out of', groceries()).actions).toEqual([]);
  });

  it('offers nothing while Groceries is hidden', () => {
    expect(searchActions('out of milk', { groceries: null }).actions).toEqual([]);
  });

  it('is described by the answer the line named', () => {
    const ctx: DescribeContext = { medicationLogs: [], medicationSettings: {}, waterUnit: 'ml', waterTodayMl: 0, waterTargetMl: undefined, now: new Date('2026-10-05T12:00'), use24HourTime: false };
    expect(describeSearchAction(pantry('out of milk')!, ctx)).toMatchObject({ title: 'Mark Milk as out', meta: [] });
    expect(describeSearchAction(pantry('low on milk')!, ctx)).toMatchObject({ title: 'Mark Milk as running low' });
  });
});

describe('describeSearchAction', () => {
  const now = new Date('2026-10-05T12:00');
  const ctx = (overrides: Partial<DescribeContext> = {}): DescribeContext => ({
    medicationLogs: logs,
    medicationSettings: {},
    waterUnit: 'ml',
    waterTodayMl: 0,
    waterTargetMl: undefined,
    now,
    use24HourTime: false,
    ...overrides,
  });
  const aleve = only<DoseAction>('take aleve', meds())!;

  it('says the dose and when it was last taken', () => {
    expect(describeSearchAction(aleve, ctx())).toEqual({
      title: 'Record a dose of Aleve',
      meta: ['440 mg', 'Last taken 9:00 AM'],
      warn: false,
      icon: 'medkit-outline',
    });
    expect(describeSearchAction(aleve, ctx({ now: new Date('2026-10-08T12:00') })).meta[1])
      .toBe('Last taken Oct 5, 9:00 AM');
  });

  it('says the time in the 24-hour format when that is the setting', () => {
    expect(describeSearchAction(aleve, ctx({ use24HourTime: true })).meta[1]).toBe('Last taken 09:00');
    expect(describeSearchAction(aleve, ctx({ use24HourTime: true, now: new Date('2026-10-08T12:00') })).meta[1])
      .toBe('Last taken Oct 5, 09:00');
  });

  it('says when the limit you set allows the next dose, when that is not yet', () => {
    const medicationSettings: MedicationSettingsMap = {
      aleve: {
        limit: { minHours: 8, maxPer24h: null, notify: false, since: new Date('2026-01-01T00:00').toISOString() },
        supply: null,
      },
    };
    expect(describeSearchAction(aleve, ctx({ medicationSettings }))).toMatchObject({
      meta: ['440 mg', 'Within your limit at 5:00 PM'],
      warn: true,
    });
  });

  it('leaves out a dose amount nobody recorded', () => {
    const bare = [dose('Tums', '2026-10-05T08:00', { amount: null, unit: null })];
    const tums = only<DoseAction>('take tums', meds(bare))!;
    expect(describeSearchAction(tums, ctx({ medicationLogs: bare })).meta).toEqual(['Last taken 8:00 AM']);
  });

  it('says the glass and the day so far', () => {
    const water = only<WaterAction>('2 glasses of water', { water: { unit: 'ml' } })!;
    expect(describeSearchAction(water, ctx())).toMatchObject({ title: 'Log 2 glasses of water', meta: ['500 ml'] });
    expect(describeSearchAction(water, ctx({ waterTodayMl: 1250 })).meta).toEqual(['500 ml', '1.25 L today so far']);
    expect(describeSearchAction(water, ctx({ waterTodayMl: 1250, waterTargetMl: 2000 })).meta).toEqual(['500 ml', '1.25 L of 2 L today so far']);
    const oz = only<WaterAction>('water', { water: { unit: 'flOz' } })!;
    expect(describeSearchAction(oz, ctx({ waterUnit: 'flOz' }))).toMatchObject({ title: 'Log a glass of water', meta: ['8 fl oz'] });
  });

  it('says what the mood log will open with', () => {
    const mood = { mood: { symptoms: ['Tired'] } };
    const tired = searchActions('feeling tired', mood).actions;
    expect(describeSearchAction(tired[0], ctx())).toMatchObject({ title: 'Log Tired', meta: [] });
    expect(describeSearchAction(tired[1], ctx()).meta).toEqual(['Opens with Tired checked']);
    expect(describeSearchAction(only<MoodAction>('feeling low', mood)!, ctx()).meta).toEqual(['Opens with Low picked']);
    expect(describeSearchAction(only<MoodAction>('mood', mood)!, ctx())).toMatchObject({ title: 'Log your mood', meta: ['Opens the mood log'] });
  });

  it('puts a stated time in the symptom row title, with no line under it', () => {
    const row = only<SymptomAction>('lightheaded at 3:40pm', { mood: { symptoms: ['Lightheaded'] } })!;
    expect(describeSearchAction(row, ctx())).toMatchObject({ meta: [] });
    expect(describeSearchAction(row, ctx()).title).toMatch(/^Log Lightheaded at .*3:40 PM$/);
  });

  it('names the list, and says when the item is already on it', () => {
    expect(describeSearchAction(only<GroceryAction>('buy 2 gal milk', groceries())!, ctx()))
      .toMatchObject({ title: 'Add Milk to Groceries', meta: ['2 gal'] });
    expect(describeSearchAction(only<GroceryAction>('buy saffron', groceries())!, ctx()).meta)
      .toEqual(['New to your catalog']);
    expect(describeSearchAction(only<GroceryAction>('buy milk', groceries(undefined, [entry('milk', null)]))!, ctx()).title)
      .toBe('Milk is already on Groceries');
    expect(describeSearchAction(only<GroceryAction>('buy milk', groceries(undefined, [entry('milk', null, true)]))!, ctx()).title)
      .toBe('Milk is already in your cart');
  });
});
