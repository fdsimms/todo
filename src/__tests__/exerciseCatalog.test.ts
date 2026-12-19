import type { Exercise } from '../types';
import {
  activeExercises, buildCatalog, catalogExercise, describeExercise, equipmentFilterOptions, exerciseName,
  muscleFilterOptions, namesOf, searchExercises,
} from '../utils/exerciseCatalog';
import { EXERCISE_LIBRARY } from '../utils/exerciseLibrary';
import { EQUIPMENT_LABELS, MUSCLE_LABELS, equipmentGroup } from '../utils/workoutData';

const row = (overrides: Partial<Exercise>): Exercise => ({
  id: 'c1',
  name: 'Landmine row',
  kind: 'weight_reps',
  primaryMuscles: ['upper_back'],
  secondaryMuscles: ['biceps'],
  equipment: 'barbell',
  barKg: null,
  dumbbells: null,
  loadEntry: null,
  notes: '',
  archived: false,
  isCustom: true,
  createdAt: '2026-10-01T10:00:00.000Z',
  ...overrides,
});

const names = (list: { name: string }[]) => list.map(e => e.name);

describe('buildCatalog', () => {
  it('is the whole library on an install with no rows, sorted by name', () => {
    const catalog = buildCatalog([]);
    expect(catalog).toHaveLength(EXERCISE_LIBRARY.length);
    expect(catalog.every(e => e.builtIn && !e.overridden && e.cue)).toBe(true);
    const sorted = [...names(catalog)].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
    expect(names(catalog)).toEqual(sorted);
  });

  it('takes the other names from an override, and has none without one', () => {
    const rows = [row({ id: 'lib:back-squat', name: 'Back squat', otherNames: ['High bar squat'], isCustom: false })];
    const catalog = buildCatalog(rows);
    expect(catalog.find(e => e.id === 'lib:back-squat')!.otherNames).toEqual(['High bar squat']);
    expect(catalog.find(e => e.id === 'lib:barbell-bench-press')!.otherNames).toEqual([]);
  });

  it('reads a row from before the column as having no other names', () => {
    expect(buildCatalog([row({})]).find(e => e.id === 'c1')!.otherNames).toEqual([]);
  });

  it('adds a custom exercise whole, with no cue of its own', () => {
    const catalog = buildCatalog([row({})]);
    const custom = catalog.find(e => e.id === 'c1')!;
    expect(custom).toMatchObject({ name: 'Landmine row', builtIn: false, cue: null, isCustom: true });
  });

  // The person's words win; what the movement is stays the library's, so a
  // corrected muscle list in a later build still reaches a renamed exercise.
  it('takes only the name, notes, bar and archived flag from an override', () => {
    const override = row({
      id: 'lib:barbell-bench-press', name: 'Flat bench', notes: 'Pause on the chest', barKg: 15, isCustom: false,
      primaryMuscles: ['calves'], equipment: 'band',
    });
    const bench = catalogExercise([override], 'lib:barbell-bench-press')!;
    expect(bench).toMatchObject({ name: 'Flat bench', notes: 'Pause on the chest', barKg: 15, overridden: true, builtIn: true });
    expect(bench.primaryMuscles).toEqual(['chest']);
    expect(bench.equipment).toBe('barbell');
    expect(bench.cue).toBeTruthy();
    // One entry, not the library's and the override's both.
    expect(buildCatalog([override]).filter(e => e.id === 'lib:barbell-bench-press')).toHaveLength(1);
  });

  it('keeps the library name when an override left the name blank', () => {
    const override = row({ id: 'lib:back-squat', name: '  ', isCustom: false, notes: 'High bar' });
    expect(catalogExercise([override], 'lib:back-squat')?.name).toBe('Barbell back squat');
  });

  it('keeps a built-in this build does not know, as its row describes it', () => {
    const newer = row({ id: 'lib:from-a-newer-build', name: 'Belt squat march', isCustom: false });
    expect(catalogExercise([newer], newer.id)?.name).toBe('Belt squat march');
    expect(names(buildCatalog([newer]))).toContain('Belt squat march');
  });

  it('hands back the same list for the same rows', () => {
    const rows = [row({})];
    expect(buildCatalog(rows)).toBe(buildCatalog(rows));
  });
});

describe('activeExercises and catalogExercise', () => {
  it('leaves archived exercises off the list but still names them', () => {
    const rows = [row({ archived: true }), row({ id: 'lib:pec-deck', name: 'Pec deck', archived: true, isCustom: false })];
    expect(names(activeExercises(rows))).not.toContain('Landmine row');
    expect(names(activeExercises(rows))).not.toContain('Pec deck');
    expect(exerciseName(rows, 'c1')).toBe('Landmine row');
    expect(exerciseName(rows, 'lib:pec-deck')).toBe('Pec deck');
  });

  it('names an exercise nobody can resolve rather than throwing', () => {
    expect(catalogExercise([], 'gone')).toBeNull();
    expect(exerciseName([], 'gone')).toBe('Unknown exercise');
  });
});

describe('searchExercises filters', () => {
  const ids = (f: Parameters<typeof searchExercises>[2]) => searchExercises([], '', f).map(r => r.exercise);

  it('narrows by equipment group', () => {
    const machines = ids({ group: 'machine' });
    expect(machines.map(e => e.id)).toContain('lib:leg-press');
    expect(machines.every(e => equipmentGroup(e.equipment) === 'machine')).toBe(true);
    expect(ids({ group: 'bodyweight' }).every(e => e.equipment === 'bodyweight')).toBe(true);
    expect(ids({ group: 'free' }).map(e => e.equipment)).not.toContain('bodyweight');
  });

  it('takes any of several muscles and equipment, and combines with a group', () => {
    const both = ids({ muscles: ['chest', 'biceps'] });
    expect(both.every(e => e.primaryMuscles.some(m => m === 'chest' || m === 'biceps'))).toBe(true);
    expect(both.length).toBeGreaterThan(ids({ muscles: ['chest'] }).length);
    const dbOrBb = ids({ equipments: ['dumbbell', 'barbell'] });
    expect(dbOrBb.every(e => e.equipment === 'dumbbell' || e.equipment === 'barbell')).toBe(true);
    expect(ids({ group: 'machine', muscles: ['quads'] }).every(e => equipmentGroup(e.equipment) === 'machine')).toBe(true);
  });

  it('treats empty lists as no narrowing', () => {
    expect(ids({ muscles: [], equipments: [] })).toHaveLength(ids({}).length);
  });
});

describe('searchExercises typos', () => {
  const names = (q: string) => searchExercises([], q).map(r => r.exercise.name);

  it('finds an exercise from a misspelled word', () => {
    expect(names('chesr press')).toEqual(names('chest press'));
    expect(names('benhc')).toContain('Barbell bench press');
    expect(names('bech press')).toContain('Barbell bench press');
  });

  it('tolerates a swapped pair and a half-typed word', () => {
    expect(names('deadlfit')).toContain('Barbell deadlift');
    expect(names('romainian')).toEqual(expect.arrayContaining(names('romanian')));
  });

  it('finds the chest dip from the screenshot typo', () => {
    expect(names('chesr dip')).toContain('Chest dip');
  });

  it('ranks a correctly spelled match above a typo match', () => {
    const results = searchExercises([], 'bench');
    const typo = searchExercises([], 'benhc');
    expect(results[0].score).toBeGreaterThan(typo[0].score);
  });

  it('leaves short words and unrelated words alone', () => {
    expect(names('xq')).toEqual([]);
    expect(names('zzzzzz')).toEqual([]);
  });
});

describe('searchExercises plurals', () => {
  it('finds the singular names from a plural search', () => {
    const curls = searchExercises([], 'curls').map(r => r.exercise.name);
    expect(curls.length).toBeGreaterThan(0);
    expect(curls).toEqual(searchExercises([], 'curl').map(r => r.exercise.name));
  });

  it('still matches a word ending in s as typed', () => {
    expect(searchExercises([], 'press').length).toBeGreaterThan(0);
  });
});

describe('searchExercises', () => {
  it('still finds a specific machine by the word machine, and by its own name', () => {
    const machine = searchExercises([], 'machine').map(r => r.exercise.id);
    expect(machine).toContain('lib:leg-press');
    expect(machine).toContain('lib:treadmill-run');
    expect(searchExercises([], 'leg press')[0].exercise.id).toBe('lib:leg-press');
    expect(searchExercises([], 'barbell').map(r => r.exercise.id)).not.toContain('lib:leg-press');
  });

  it('lists everything on offer for an empty query, by name', () => {
    expect(searchExercises([], '  ')).toHaveLength(EXERCISE_LIBRARY.length);
  });

  it('finds by name, best match first, and marks where it matched', () => {
    const results = searchExercises([], 'lateral raise');
    expect(results[0].exercise.name).toMatch(/lateral raise/i);
    expect(results[0].nameMatches.length).toBeGreaterThan(0);
    expect(results.every(r => /lateral/i.test(r.exercise.name))).toBe(true);
  });

  it('needs every word to land, in the name, a muscle or the equipment', () => {
    const found = names(searchExercises([], 'dumbbell chest').map(r => r.exercise));
    expect(found).toContain('Dumbbell bench press');
    // Both words in the name count too.
    expect(found).toContain('Chest-supported dumbbell row');
    expect(found).not.toContain('Barbell bench press');
    expect(found).not.toContain('Dumbbell curl');
  });

  it('ranks a name hit above an exercise that only trains the muscle', () => {
    const results = searchExercises([], 'chest');
    expect(results[0].exercise.name).toMatch(/chest/i);
    expect(names(results.map(r => r.exercise))).toContain('Barbell bench press');
  });

  it('ignores punctuation and spacing in a name', () => {
    expect(names(searchExercises([], 'pullup').map(r => r.exercise))).toContain('Pull-up');
    expect(names(searchExercises([], 't bar').map(r => r.exercise))).toContain('T-bar row');
  });

  it('ranks the exact name first when punctuation is ignored', () => {
    const results = searchExercises([], 'pushup').map(r => r.exercise.name);
    expect(results[0]).toBe('Push-up');
    expect(results).toContain('Decline push-up');
  });

  it('does not match letters scattered through a name', () => {
    // "curl" in order across "Cable crunch" and the like would be most of the library.
    expect(searchExercises([], 'curl').every(r => /curl/i.test(r.exercise.name))).toBe(true);
  });

  it('applies muscle and equipment filters, with or without a query', () => {
    const biceps = searchExercises([], '', { muscle: 'biceps' });
    expect(biceps.length).toBeGreaterThan(0);
    expect(biceps.every(r => r.exercise.primaryMuscles.includes('biceps'))).toBe(true);
    const cableBiceps = searchExercises([], 'curl', { muscle: 'biceps', equipment: 'cable' });
    expect(names(cableBiceps.map(r => r.exercise))).toEqual(['Cable curl', 'Cable hammer curl', 'Cable preacher curl']);
  });

  it('searches archived exercises only when asked to', () => {
    const rows = [row({ archived: true })];
    expect(names(searchExercises(rows, 'landmine row').map(r => r.exercise))).toEqual([]);
    expect(names(searchExercises(rows, 'landmine row', { includeArchived: true }).map(r => r.exercise))).toEqual(['Landmine row']);
  });

  it('finds a custom exercise and a renamed built-in by their own names', () => {
    const rows = [row({}), row({ id: 'lib:barbell-bench-press', name: 'Flat bench', isCustom: false })];
    expect(names(searchExercises(rows, 'landmine row').map(r => r.exercise))).toContain('Landmine row');
    expect(names(searchExercises(rows, 'flat bench').map(r => r.exercise))).toEqual(['Flat bench']);
  });

  it('finds a built-in by another name the person gave it, and says it did', () => {
    const rows = [row({ id: 'lib:barbell-row', name: 'Barbell row', otherNames: ['Hinged barbell pull'], isCustom: false })];
    const found = searchExercises(rows, 'hinged pull');
    expect(found.map(r => r.exercise.id)).toEqual(['lib:barbell-row']);
    expect(found[0].viaOtherName).toBe('Hinged barbell pull');
    expect(found[0].nameMatches).toEqual([]);
    expect(describeExercise(found[0].exercise, found[0].viaOtherName)).toMatch(/^Also called Hinged barbell pull · /);
  });

  it('finds a built-in by the library\'s own alias, with no override row', () => {
    const ohp = searchExercises([], 'ohp');
    expect(ohp.map(r => r.exercise.id)).toContain('lib:overhead-press');
    expect(ohp.find(r => r.exercise.id === 'lib:overhead-press')!.viaOtherName).toBe('OHP');
    const db = searchExercises([], 'dumbbell overhead press');
    expect(db[0].exercise.id).toBe('lib:dumbbell-shoulder-press');
    expect(db[0].viaOtherName).toBe('Dumbbell overhead press');
    expect(db.map(r => r.exercise.id)).not.toContain('lib:overhead-press');
  });

  it('keeps the library\'s aliases out of the person\'s other names', () => {
    const e = buildCatalog([]).find(x => x.id === 'lib:overhead-press')!;
    expect(e.aliases).toContain('OHP');
    expect(e.otherNames).toEqual([]);
  });

  it('gives no two exercises the same name or alias', () => {
    const seen = new Map<string, string>();
    for (const e of buildCatalog([])) {
      for (const n of namesOf(e)) {
        const key = n.toLowerCase().replace(/[^a-z0-9]/g, '');
        expect([key, seen.get(key) ?? e.id]).toEqual([key, e.id]);
        seen.set(key, e.id);
      }
    }
  });

  it('does not say "also called" when the name itself matched', () => {
    const rows = [row({ otherNames: ['Sled row'] })];
    expect(searchExercises(rows, 'landmine')[0].viaOtherName).toBeUndefined();
  });

  it('needs every word to land, across the name and the other names', () => {
    const rows = [row({ otherNames: ['Sled row'] })];
    expect(names(searchExercises(rows, 'landmine sled').map(r => r.exercise))).toEqual(['Landmine row']);
    expect(searchExercises(rows, 'landmine zebra')).toEqual([]);
  });
});

describe('filter options and descriptions', () => {
  it('offers only the muscles and equipment something on offer uses', () => {
    expect(muscleFilterOptions([])).toContain('chest');
    expect(equipmentFilterOptions([])).toContain('barbell');
    expect(equipmentFilterOptions([]).length).toBeGreaterThan(5);
  });

  it('lists the options A to Z by label', () => {
    const muscles = muscleFilterOptions([]).map(m => MUSCLE_LABELS[m]);
    const equipment = equipmentFilterOptions([]).map(q => EQUIPMENT_LABELS[q]);
    expect(muscles).toEqual([...muscles].sort((a, b) => a.localeCompare(b)));
    expect(equipment).toEqual([...equipment].sort((a, b) => a.localeCompare(b)));
  });

  it('says what an exercise trains and with what', () => {
    expect(describeExercise({ primaryMuscles: ['chest', 'triceps'], equipment: 'barbell' })).toBe('Chest, Triceps · Barbell');
    expect(describeExercise({ primaryMuscles: [], equipment: 'band' })).toBe('Band');
  });
});
