/**
 * Against a real schema (expo-sqlite swapped for an in-memory better-sqlite3,
 * as database.test.ts does), because half of what this store promises is
 * about the rows: that a reload reads back what was written, that a deleted
 * session takes its sets with it, and that a renumber after a delete lands in
 * the database and not only in memory.
 */
import { ALL_RESTS_OFF_KEY } from '../utils/workoutSession';
import { initDatabase, dbGetWorkoutSets, dbGetAllExercises, dbGetWorkoutSession, dbSaveWorkoutSession } from '../db/database';
import { useSettingsStore } from '../store/useSettingsStore';
import { WATCH_FINISH_SKEW_MS } from '../utils/watchHealthWorkout';
import {
  WATCH_WORKOUT_WAIT_MINUTES,
  dropWatchMeasurement,
  logWorkoutToHealth,
  retractWatchWorkouts,
  retractWorkoutFromHealth,
  workoutHealthWriteOn,
} from '../utils/healthWorkoutSync';
import { useWorkoutStore, workoutContentCount, type FinishOptions, type WatchSessionInput } from '../store/useWorkoutStore';
import { useWatchClashStore } from '../store/useWatchClashStore';
import { catalogExercise, searchExercises } from '../utils/exerciseCatalog';
import { newTaskFromDraft } from '../utils/taskDraft';
import { sessionPlan } from '../utils/routineVersions';
import type { Task, TaskDraft, WorkoutRoutineItem } from '../types';
import {
  buildImportPlan,
  distinctExerciseNames,
  parseWorkoutCsv,
  workoutExportCsv,
  type PlannedImportSession,
} from '../utils/workoutCsv';
import { resetStore } from '../testSupport/resetStore';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let mockRawDb: any;

jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const BS = require('better-sqlite3');
  mockRawDb = new BS(':memory:');
  return {
    openDatabaseSync: () => ({
      execSync(sql: string) { mockRawDb.exec(sql); },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      runSync(sql: string, params: any[] = []) { return mockRawDb.prepare(sql).run(...params); },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getAllSync<T>(sql: string, params: any[] = []): T[] { return mockRawDb.prepare(sql).all(...params) as T[]; },
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      getFirstSync<T>(sql: string, params: any[] = []): T | null { return (mockRawDb.prepare(sql).get(...params) as T) ?? null; },
      withTransactionSync(fn: () => void) {
        mockRawDb.exec('BEGIN');
        try { fn(); mockRawDb.exec('COMMIT'); } catch (e) { mockRawDb.exec('ROLLBACK'); throw e; }
      },
    }),
  };
});

// The task store as a fake: the real one loads the notification and native
// bridges, and what is under test here is only that finishing asks it to
// complete the right task.
const mockCompleteTask = jest.fn();
const mockLogQuotaUnit = jest.fn();
const mockLogRotationUnit = jest.fn();
const mockUpdateTask = jest.fn();
let mockTasks: Task[] = [];
jest.mock('../store/useTaskStore', () => ({
  useTaskStore: { getState: () => ({
    tasks: mockTasks, completeTask: mockCompleteTask, logQuotaUnit: mockLogQuotaUnit, logRotationUnit: mockLogRotationUnit,
    updateTask: mockUpdateTask,
  }) },
}));
// The Health store's weight read, as a fake: what is under test is what the
// workout store does with each answer when a workout starts.
const mockReadRecentWeights = jest.fn();
jest.mock('../store/useHealthStore', () => ({
  useHealthStore: { getState: () => ({ readRecentWeights: mockReadRecentWeights }) },
}));
// The Health writer's two native calls and its switch, as fakes: what is
// under test here is what the store does with each answer. The pure rules
// (`pendingWorkoutWriteAction`) stay real.
jest.mock('../utils/healthWorkoutSync', () => ({
  ...jest.requireActual('../utils/healthWorkoutSync'),
  logWorkoutToHealth: jest.fn(),
  retractWorkoutFromHealth: jest.fn(),
  workoutHealthWriteOn: jest.fn(),
  retractWatchWorkouts: jest.fn(),
  dropWatchMeasurement: jest.fn(),
}));
const mockWrite = logWorkoutToHealth as jest.Mock;
const mockRetract = retractWorkoutFromHealth as jest.Mock;
const mockWriteOn = workoutHealthWriteOn as jest.Mock;
const mockWatchRetract = retractWatchWorkouts as jest.Mock;
const mockWatchDrop = dropWatchMeasurement as jest.Mock;
const written = (workoutId: string | null) => ({ outcome: 'written', workoutId, sampleIds: [] });
const flush = async () => { for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r)); };

const task = (id: string, draft: Partial<TaskDraft> = {}, extra: Partial<Task> = {}): Task =>
  ({ ...newTaskFromDraft({ title: id, dueDate: new Date(2026, 0, 1).toISOString(), ...draft }, new Date(2026, 0, 1).toISOString(), 0, false, id), ...extra });

beforeAll(() => {
  initDatabase();
});

beforeEach(() => {
  for (const t of ['exercises', 'workout_routines', 'workout_programs', 'workout_routine_versions', 'workout_program_versions', 'workout_sessions', 'workout_sets']) {
    mockRawDb.exec(`DELETE FROM ${t}`);
  }
  resetStore(useWorkoutStore);
  useWorkoutStore.getState().initialize();
  mockTasks = [];
  jest.clearAllMocks();
  mockWrite.mockResolvedValue({ outcome: 'off', workoutId: null, sampleIds: [] });
  mockRetract.mockResolvedValue(true);
  mockWriteOn.mockReturnValue(false);
  mockReadRecentWeights.mockResolvedValue(null);
});

const state = () => useWorkoutStore.getState();
const reload = () => state().initialize();
const ok = <T,>(v: T | string): T => {
  if (typeof v === 'string') throw new Error(`refused: ${v}`);
  return v;
};
/** Finishes a live session, ticking one set first if none is done: a finish with nothing done is a discard. */
const finish = (id: string, options?: FinishOptions) => {
  const live = state().sessions.find(x => x.id === id)?.endedAt === null;
  if (live && !state().loadSets(id).some(x => x.completedAt !== null)) ok(state().logSet(id, { exerciseId: 'lib:back-squat', reps: 5 }));
  return state().finishSession(id, options);
};

describe('custom exercises', () => {
  const fly = { name: 'Cable fly crossover', kind: 'weight_reps' as const, equipment: 'cable' as const, primaryMuscles: ['chest' as const] };

  it('adds one that survives a reload', () => {
    const e = ok(state().addExercise({ ...fly, secondaryMuscles: ['front_delts'], notes: ' Low pulleys ' }));
    reload();
    expect(state().exercises).toEqual([e]);
    expect(e).toMatchObject({ isCustom: true, notes: 'Low pulleys', archived: false });
  });

  it('refuses a blank name, and one already on offer, built-in or custom', () => {
    expect(state().addExercise({ ...fly, name: '  ' })).toBe('blank');
    expect(state().addExercise({ ...fly, name: 'cable FLY' })).toBe('taken');
    ok(state().addExercise(fly));
    expect(state().addExercise({ ...fly, name: 'Cable  fly crossover ' })).toBe('taken');
  });

  // Archiving keeps the exercise and its history, so its name stays its own.
  it('keeps an archived custom exercise\'s name taken, but frees an archived built-in\'s', () => {
    const e = ok(state().addExercise(fly));
    ok(state().updateExercise(e.id, { archived: true }));
    expect(state().addExercise(fly)).toBe('taken');
    ok(state().updateExercise('lib:pec-deck', { archived: true }));
    expect(state().addExercise({ ...fly, name: 'Pec deck' })).not.toBe('taken');
  });

  it('edits every field of a custom exercise, refusing a taken name', () => {
    const e = ok(state().addExercise(fly));
    const edited = ok(state().updateExercise(e.id, { name: 'Standing fly', equipment: 'band', primaryMuscles: ['chest', 'front_delts'] }));
    expect(edited).toMatchObject({ name: 'Standing fly', equipment: 'band', primaryMuscles: ['chest', 'front_delts'] });
    expect(state().updateExercise(e.id, { name: 'Pec deck' })).toBe('taken');
    expect(state().updateExercise('nobody', { name: 'x' })).toBe('notFound');
  });

  it('refuses to change what a set records once a set is logged, but not before', () => {
    const e = ok(state().addExercise(fly));
    // No sets yet: the kind can still change.
    expect(ok(state().updateExercise(e.id, { kind: 'duration' })).kind).toBe('duration');
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: e.id, durationSeconds: 45 }));
    expect(state().updateExercise(e.id, { kind: 'weight_reps' })).toBe('hasHistory');
    expect(state().exercises.find(x => x.id === e.id)?.kind).toBe('duration');
    // Naming the kind it already has is not a change, and the rest stays editable.
    expect(ok(state().updateExercise(e.id, { kind: 'duration', equipment: 'band', primaryMuscles: ['lats'], name: 'Standing fly' })))
      .toMatchObject({ kind: 'duration', equipment: 'band', primaryMuscles: ['lats'], name: 'Standing fly' });
  });

  it('archives a custom exercise rather than removing it, with or without sets here', () => {
    // Another device's sets never arrive over iCloud, so "no sets" on this
    // device is not evidence there are none: a removal would sync out and
    // leave them pointing at nothing.
    const unused = ok(state().addExercise(fly));
    expect(state().deleteExercise(unused.id)).toBe(true);
    expect(dbGetAllExercises()).toEqual([expect.objectContaining({ id: unused.id, archived: true })]);
    expect(state().deleteExercise(unused.id)).toBe(true);

    const used = ok(state().addExercise({ ...fly, name: 'Landmine row' }));
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: used.id, weightKg: 20, reps: 12 }));
    expect(state().deleteExercise(used.id)).toBe(true);
    reload();
    expect(state().exercises.find(e => e.id === used.id)).toMatchObject({ archived: true });
    expect(dbGetAllExercises()).toHaveLength(2);
  });
});

describe('changes to a built-in exercise', () => {
  it('writes one row under the built-in id, carrying only what the person changed', () => {
    ok(state().updateExercise('lib:barbell-bench-press', { name: 'Flat bench', notes: 'Pause on the chest', primaryMuscles: ['calves'] }));
    reload();
    expect(state().exercises).toHaveLength(1);
    expect(state().exercises[0]).toMatchObject({ id: 'lib:barbell-bench-press', isCustom: false });
    const bench = catalogExercise(state().exercises, 'lib:barbell-bench-press')!;
    expect(bench).toMatchObject({ name: 'Flat bench', notes: 'Pause on the chest' });
    // The muscles stay the library's.
    expect(bench.primaryMuscles).toEqual(['chest']);
  });

  it('keeps other names for a built-in across a reload, cleaned, and finds it by them', () => {
    ok(state().updateExercise('lib:barbell-row', { otherNames: [' Hinged  barbell pull', 'hinged  BARBELL pull', 'Barbell row', ''] }));
    reload();
    const row = catalogExercise(state().exercises, 'lib:barbell-row')!;
    expect(row.otherNames).toEqual(['Hinged barbell pull']);
    expect(searchExercises(state().exercises, 'hinged barbell').map(r => r.exercise.id)).toEqual(['lib:barbell-row']);
  });

  it('keeps the other names through an edit that does not mention them, and clears them when asked', () => {
    ok(state().updateExercise('lib:barbell-row', { otherNames: ['DB row'] }));
    ok(state().updateExercise('lib:barbell-row', { notes: 'Flat back' }));
    expect(catalogExercise(state().exercises, 'lib:barbell-row')!.otherNames).toEqual(['DB row']);
    ok(state().updateExercise('lib:barbell-row', { otherNames: [] }));
    expect(catalogExercise(state().exercises, 'lib:barbell-row')!.otherNames).toEqual([]);
  });

  it('refuses an other name another exercise on offer already goes by', () => {
    ok(state().updateExercise('lib:barbell-row', { otherNames: ['DB row'] }));
    // Another exercise's name, another's other name, and a custom exercise made with one.
    expect(state().updateExercise('lib:back-squat', { otherNames: ['Barbell bench press'] })).toBe('otherNameTaken');
    expect(state().updateExercise('lib:back-squat', { otherNames: ['db ROW'] })).toBe('otherNameTaken');
    expect(state().addExercise({ name: 'Sled row', kind: 'weight_reps', equipment: 'other', primaryMuscles: ['lats'], otherNames: ['DB row'] })).toBe('otherNameTaken');
    expect(catalogExercise(state().exercises, 'lib:back-squat')!.otherNames).toEqual([]);
  });

  it('lets the same exercise keep an other name when it is saved again', () => {
    ok(state().updateExercise('lib:barbell-row', { otherNames: ['DB row'] }));
    expect(typeof state().updateExercise('lib:barbell-row', { otherNames: ['DB row', 'Two arm row'] })).toBe('object');
  });

  it('puts the library back when the changes are deleted', () => {
    ok(state().updateExercise('lib:back-squat', { notes: 'High bar' }));
    expect(state().deleteExercise('lib:back-squat')).toBe(true);
    expect(state().exercises).toEqual([]);
    expect(catalogExercise([], 'lib:back-squat')?.notes).toBe('');
  });

  it('keeps the dumbbell count and weight entry on a built-in dumbbell exercise, through a reload', () => {
    ok(state().updateExercise('lib:goblet-squat', { dumbbells: 2, loadEntry: 'pair' }));
    reload();
    expect(catalogExercise(state().exercises, 'lib:goblet-squat')).toMatchObject({ dumbbells: 2, loadEntry: 'pair' });
    // Taking it back to nothing follows the library and the setting again.
    ok(state().updateExercise('lib:goblet-squat', { dumbbells: null, loadEntry: null }));
    expect(catalogExercise(state().exercises, 'lib:goblet-squat')).toMatchObject({ dumbbells: null, loadEntry: null });
  });

  it('keeps nothing of either for equipment that is not a dumbbell', () => {
    ok(state().updateExercise('lib:back-squat', { dumbbells: 1, loadEntry: 'pair', notes: 'x' }));
    expect(catalogExercise(state().exercises, 'lib:back-squat')).toMatchObject({ dumbbells: null, loadEntry: null });
  });

  it('does not count as content the person made', () => {
    ok(state().updateExercise('lib:back-squat', { notes: 'High bar' }));
    expect(workoutContentCount(state())).toBe(0);
  });
});

describe('routines and programs', () => {
  const item = { exerciseId: 'lib:back-squat', restSeconds: 180, progression: null, targets: [{ kind: 'working' as const, repsMin: 5, repsMax: 5, weightKg: 100 }] };

  it('adds routines in order, with their items, surviving a reload', () => {
    const a = ok(state().addRoutine('Push A', [item]));
    const b = ok(state().addRoutine('Pull A'));
    reload();
    expect(state().routines.map(r => r.name)).toEqual(['Push A', 'Pull A']);
    expect(b.sortOrder).toBeGreaterThan(a.sortOrder);
    expect(state().routines[0].items).toEqual([{ ...item, supersetKey: null }]);
    expect(state().addRoutine('   ')).toBe('blank');
  });

  it('edits a routine', () => {
    const r = ok(state().addRoutine('Push A'));
    const edited = ok(state().updateRoutine(r.id, { name: 'Push B', notes: 'Shoulders first', items: [item] }));
    expect(edited).toMatchObject({ name: 'Push B', notes: 'Shoulders first' });
    expect(edited.items).toHaveLength(1);
    expect(state().updateRoutine(r.id, { name: '' })).toBe('blank');
  });

  it('files a routine under a group, spelled as an existing group is, and takes it out again', () => {
    const a = ok(state().addRoutine('Push'));
    const b = ok(state().addRoutine('Pull'));
    expect(a).toMatchObject({ groupName: null, archived: false });
    ok(state().updateRoutine(a.id, { groupName: '  Gym ' }));
    expect(ok(state().updateRoutine(b.id, { groupName: 'gym' })).groupName).toBe('Gym');
    reload();
    expect(state().routines.map(r => r.groupName)).toEqual(['Gym', 'Gym']);
    expect(ok(state().updateRoutine(a.id, { groupName: '  ' })).groupName).toBeNull();
    expect(ok(state().updateRoutine(b.id, { name: 'Pull B' })).groupName).toBe('Gym');
  });

  it('keeps an empty group, renames it with its routines, joins another, and deletes it', () => {
    const a = ok(state().addRoutine('Push'));
    expect(state().addRoutineGroup('  Travel ')).toBe('Travel');
    expect(state().addRoutineGroup('travel')).toBe('taken');
    expect(state().addRoutineGroup('   ')).toBe('blank');
    ok(state().updateRoutine(a.id, { groupName: 'travel' }));
    expect(state().routines[0].groupName).toBe('Travel');
    reload();
    expect(state().routineGroups).toEqual(['Travel']);
    expect(state().renameRoutineGroup('Travel', 'Hotel')).toBe('Hotel');
    expect(state().routineGroups).toEqual(['Hotel']);
    expect(state().routines[0].groupName).toBe('Hotel');
    state().addRoutineGroup('Gym');
    expect(state().renameRoutineGroup('Gym', 'hotel')).toBe('Hotel');
    expect(state().routineGroups).toEqual(['Hotel']);
    state().deleteRoutineGroup('Hotel');
    reload();
    expect(state().routineGroups).toEqual([]);
    expect(state().routines[0].groupName).toBeNull();
  });

  it('lays a drag out as an order and a group per routine, leaving the rest in place', () => {
    const a = ok(state().addRoutine('A'));
    const b = ok(state().addRoutine('B'));
    const c = ok(state().addRoutine('C'));
    const old = ok(state().addRoutine('Old'));
    ok(state().updateRoutine(old.id, { archived: true }));
    state().arrangeRoutines([
      { id: c.id, groupName: null },
      { id: a.id, groupName: 'Gym' },
      { id: b.id, groupName: 'Gym' },
    ]);
    const rows = [...state().routines].sort((x, y) => x.sortOrder - y.sortOrder);
    expect(rows.map(r => r.name)).toEqual(['C', 'A', 'B', 'Old']);
    expect(rows.map(r => r.groupName)).toEqual([null, 'Gym', 'Gym', null]);
    expect(state().routines.find(r => r.id === old.id)?.sortOrder).toBe(old.sortOrder);
    reload();
    expect(state().routines.find(r => r.id === a.id)?.groupName).toBe('Gym');
  });

  it('archives and restores a routine without touching its program or its sets', () => {
    const r = ok(state().addRoutine('Push', [item]));
    const program = ok(state().addProgram({ name: 'PPL', rotation: [r.id] }));
    ok(state().updateRoutine(r.id, { archived: true }));
    reload();
    expect(state().routines[0]).toMatchObject({ archived: true, programId: program.id, items: [{ ...item, supersetKey: null }] });
    expect(state().programs[0].rotation).toEqual([r.id]);
    expect(ok(state().updateRoutine(r.id, { archived: false })).archived).toBe(false);
  });

  it('takes a deleted routine out of every rotation it was in', () => {
    const a = ok(state().addRoutine('Upper'));
    const b = ok(state().addRoutine('Lower'));
    const p = ok(state().addProgram({ name: 'Upper and lower', rotation: [a.id, b.id, a.id] }));
    state().deleteRoutine(a.id);
    reload();
    expect(state().programs.find(x => x.id === p.id)?.rotation).toEqual([b.id]);
  });

  it('leaves a deleted program\'s routines as routines on their own', () => {
    const p = ok(state().addProgram({ name: '5x5', weeks: 12, scheme: 'linear', trainingMaxes: [{ exerciseId: 'lib:back-squat', kg: 120 }] }));
    expect(p).toMatchObject({ weeks: 12, scheme: 'linear', trainingMaxes: [{ exerciseId: 'lib:back-squat', kg: 120 }] });
    const r = ok(state().addRoutine('Day A', [], p.id));
    state().deleteProgram(p.id);
    reload();
    expect(state().programs).toEqual([]);
    expect(state().routines.find(x => x.id === r.id)?.programId).toBeNull();
  });

  it('keeps a program with no progression chosen, and lets one be chosen again', () => {
    const p = ok(state().addProgram({ name: 'My own', scheme: null }));
    expect(p.scheme).toBeNull();
    reload();
    expect(state().programs.find(x => x.id === p.id)?.scheme).toBeNull();
    ok(state().updateProgram(p.id, { name: 'My own again' }));
    expect(state().programs.find(x => x.id === p.id)?.scheme).toBeNull();
    ok(state().updateProgram(p.id, { scheme: 'linear' }));
    expect(state().programs.find(x => x.id === p.id)?.scheme).toBe('linear');
    ok(state().updateProgram(p.id, { scheme: null }));
    reload();
    expect(state().programs.find(x => x.id === p.id)?.scheme).toBeNull();
  });

  it('files a rotation\'s routines under the program, and frees the ones taken out of it', () => {
    const a = ok(state().addRoutine('Upper'));
    const b = ok(state().addRoutine('Lower'));
    const other = ok(state().addProgram({ name: 'Other' }));
    const c = ok(state().addRoutine('Elsewhere', [], other.id));
    const p = ok(state().addProgram({ name: 'Upper and lower', rotation: [a.id, b.id, c.id] }));
    const programOf = (id: string) => state().routines.find(r => r.id === id)?.programId;
    expect([programOf(a.id), programOf(b.id), programOf(c.id)]).toEqual([p.id, p.id, other.id]);
    ok(state().updateProgram(p.id, { rotation: [a.id] }));
    reload();
    expect([programOf(a.id), programOf(b.id), programOf(c.id)]).toEqual([p.id, null, other.id]);
  });

  it('adds a built-in program as routines and a program of the person\'s own', () => {
    const added = ok(state().addLibraryProgram('push-pull-legs'));
    reload();
    const program = state().programs.find(x => x.id === added.program.id)!;
    expect(program).toMatchObject({ name: 'Push / Pull / Legs', scheme: 'double', trainingMaxes: [], startedAt: null });
    expect(program.rotation.map(id => state().routines.find(r => r.id === id)?.name)).toEqual(['Push', 'Pull', 'Legs']);
    expect(state().routines.every(r => r.programId === program.id && r.items.length > 0)).toBe(true);
    expect(state().routines.find(r => r.name === 'Legs')!.items[0]).toMatchObject({ exerciseId: 'lib:back-squat', warmupRamp: true });
    expect(state().addLibraryProgram('nope')).toBe('notFound');
  });

  it('names a second copy of a library program apart rather than writing twins', () => {
    const first = ok(state().addLibraryProgram('push-pull-legs'));
    const second = ok(state().addLibraryProgram('push-pull-legs'));
    const third = ok(state().addLibraryProgram('push-pull-legs'));
    expect(first.program.name).toBe('Push / Pull / Legs');
    expect(second.program.name).toBe('Push / Pull / Legs (2)');
    expect(third.program.name).toBe('Push / Pull / Legs (3)');
    expect(second.routines.map(r => r.name)).toEqual(['Push (2)', 'Pull (2)', 'Legs (2)']);
    reload();
    const names = state().routines.map(r => r.name);
    expect(new Set(names.map(n => n.toLowerCase())).size).toBe(names.length);
    // A name held with other spacing or case still counts as taken.
    ok(state().updateRoutine(second.routines[0].id, { name: 'Chest day' }));
    ok(state().updateRoutine(third.routines[0].id, { name: '  PUSH   (2) ' }));
    expect(ok(state().addLibraryProgram('push-pull-legs')).routines[0].name).toBe('Push (3)');
  });

  it('refuses a warm-up ramp on an exercise that does not record weight and reps', () => {
    const ramp = (exerciseId: string) => [{ exerciseId, supersetKey: null, restSeconds: null, progression: null, warmupRamp: true, targets: [{ kind: 'working' as const, repsMin: 8, repsMax: 8 }] }];
    expect(state().addRoutine('Assisted', ramp('lib:assisted-pull-up'))).toBe('rampKind');
    expect(state().addRoutine('Plank', ramp('lib:plank'))).toBe('rampKind');
    expect(state().routines).toEqual([]);
    const ok1 = ok(state().addRoutine('Squat', ramp('lib:back-squat')));
    expect(ok1.items[0].warmupRamp).toBe(true);
    expect(state().updateRoutine(ok1.id, { items: ramp('lib:assisted-pull-up') })).toBe('rampKind');
    expect(state().routines[0].items[0].exerciseId).toBe('lib:back-squat');
    // Without the ramp the same exercise is fine.
    expect(ok(state().addRoutine('Pull-ups', [{ ...ramp('lib:assisted-pull-up')[0], warmupRamp: undefined }])).items).toHaveLength(1);
  });

  it('edits a program, and refuses one nobody knows', () => {
    const p = ok(state().addProgram({ name: 'Wave' }));
    expect(ok(state().updateProgram(p.id, { weeks: 4, archived: true }))).toMatchObject({ weeks: 4, archived: true });
    expect(state().updateProgram('nope', { weeks: 4 })).toBe('notFound');
    expect(state().addProgram({ name: '' })).toBe('blank');
  });
});

describe('setting a progression from inside the workout', () => {
  const press: WorkoutRoutineItem = {
    exerciseId: 'lib:push-up', restSeconds: null, progression: null,
    targets: [{ kind: 'working', repsMin: 8, repsMax: 12 }],
  };
  const schemeOf = (sessionId: string, exerciseId = 'lib:push-up') => {
    const plan = sessionPlan(state().sessions.find(x => x.id === sessionId)!, state().routines, state().routineVersions);
    return plan?.items.find(i => i.exerciseId === exerciseId)?.progression?.scheme ?? null;
  };
  const versionCount = (routineId: string) => state().routineVersions.filter(v => v.routineId === routineId).length;

  it('saves it on the routine and reaches the live workout, in place while nothing was finished on that version', () => {
    const r = ok(state().addRoutine('Push A', [press]));
    const s = ok(state().startSession({ routineId: r.id }));
    const before = versionCount(r.id);
    expect(state().setExerciseProgression(s.id, 'lib:push-up', 'double')).toBe(true);
    expect(state().routines.find(x => x.id === r.id)?.items[0].progression?.scheme).toBe('double');
    expect(schemeOf(s.id)).toBe('double');
    expect(versionCount(r.id)).toBe(before);
  });

  it('starts a new version once a workout was finished on the current one, and moves only the live workout onto it', () => {
    const r = ok(state().addRoutine('Push A', [press]));
    const done = ok(state().startSession({ routineId: r.id }));
    finish(done.id);
    const live = ok(state().startSession({ routineId: r.id }));
    const before = versionCount(r.id);
    expect(state().setExerciseProgression(live.id, 'lib:push-up', 'linear')).toBe(true);
    expect(versionCount(r.id)).toBe(before + 1);
    expect(schemeOf(live.id)).toBe('linear');
    // The finished workout still names the version it was done on.
    expect(schemeOf(done.id)).toBeNull();
    reload();
    expect(schemeOf(live.id)).toBe('linear');
  });

  it('keeps the increment the item already had, and clears the scheme with null', () => {
    const r = ok(state().addRoutine('Push A', [{ ...press, progression: { scheme: 'double', incrementKg: 1.25 } }]));
    const s = ok(state().startSession({ routineId: r.id }));
    expect(state().setExerciseProgression(s.id, 'lib:push-up', 'rpe')).toBe(true);
    expect(state().routines[0].items[0].progression).toEqual({ scheme: 'rpe', incrementKg: 1.25 });
    expect(state().setExerciseProgression(s.id, 'lib:push-up', null)).toBe(true);
    expect(state().routines[0].items[0].progression).toBeNull();
    expect(schemeOf(s.id)).toBeNull();
  });

  it('saves a rep range and its scheme to the routine, into each working set', () => {
    const bare: WorkoutRoutineItem = { ...press, targets: [{ kind: 'warmup', repsMin: null, repsMax: null }, { kind: 'working', repsMin: null, repsMax: null }] };
    const r = ok(state().addRoutine('Push A', [bare]));
    const s = ok(state().startSession({ routineId: r.id }));
    expect(state().setExerciseProgression(s.id, 'lib:push-up', 'linear', { repsMin: 8, repsMax: 8 })).toBe(true);
    const item = state().routines.find(x => x.id === r.id)!.items[0];
    expect(item.progression?.scheme).toBe('linear');
    expect(item.targets.map(t => [t.kind, t.repsMin])).toEqual([['warmup', null], ['working', 8]]);
    expect(state().sessions.find(x => x.id === s.id)).not.toHaveProperty('repTargetOverrides');
    expect(state().sessions.find(x => x.id === s.id)).not.toHaveProperty('progressionOverrides');
  });

  it('keeps a rep range and its scheme on a workout with no routine', () => {
    const s = ok(state().startSession());
    expect(state().setExerciseProgression(s.id, 'lib:push-up', 'double', { repsMin: 8, repsMax: 12 })).toBe(true);
    const live = state().sessions.find(x => x.id === s.id)!;
    expect(live.progressionOverrides).toEqual({ 'lib:push-up': 'double' });
    expect(live.repTargetOverrides).toEqual({ 'lib:push-up': { repsMin: 8, repsMax: 12 } });
    reload();
    expect(state().sessions.find(x => x.id === s.id)?.repTargetOverrides).toEqual({ 'lib:push-up': { repsMin: 8, repsMax: 12 } });
  });

  it('drops the rep range when another scheme, or none, is chosen', () => {
    const s = ok(state().startSession());
    state().setExerciseProgression(s.id, 'lib:push-up', 'linear', { repsMin: 5, repsMax: 5 });
    expect(state().setExerciseProgression(s.id, 'lib:push-up', 'rpe')).toBe(true);
    expect(state().sessions.find(x => x.id === s.id)).not.toHaveProperty('repTargetOverrides');
    state().setExerciseProgression(s.id, 'lib:push-up', 'double', { repsMin: 8, repsMax: 12 });
    expect(state().setExerciseProgression(s.id, 'lib:push-up', null)).toBe(true);
    expect(state().sessions.find(x => x.id === s.id)).not.toHaveProperty('repTargetOverrides');
  });

  it('leaves the other exercises of the routine alone', () => {
    const squat: WorkoutRoutineItem = { ...press, exerciseId: 'lib:back-squat', progression: { scheme: 'linear', incrementKg: null } };
    const r = ok(state().addRoutine('Mixed', [press, squat]));
    const s = ok(state().startSession({ routineId: r.id }));
    expect(state().setExerciseProgression(s.id, 'lib:push-up', 'double')).toBe(true);
    expect(schemeOf(s.id, 'lib:back-squat')).toBe('linear');
  });

  it('refuses a finished workout and an unknown one', () => {
    const r = ok(state().addRoutine('Push A', [press]));
    const s = ok(state().startSession({ routineId: r.id }));
    expect(state().setExerciseProgression('nope', 'lib:push-up', 'double')).toBe('notFound');
    finish(s.id);
    expect(state().setExerciseProgression(s.id, 'lib:push-up', 'double')).toBe('finished');
    expect(state().routines[0].items[0].progression).toBeNull();
  });

  describe('where the routine cannot take it', () => {
    const overrideOf = (sessionId: string) => state().sessions.find(x => x.id === sessionId)?.progressionOverrides;

    it('keeps it on a workout with no routine, and reads it back after a reload', () => {
      const s = ok(state().startSession());
      expect(state().setExerciseProgression(s.id, 'lib:push-up', 'double')).toBe(true);
      expect(overrideOf(s.id)).toEqual({ 'lib:push-up': 'double' });
      reload();
      expect(overrideOf(s.id)).toEqual({ 'lib:push-up': 'double' });
      expect(state().setExerciseProgression(s.id, 'lib:push-up', null)).toBe(true);
      expect(dbGetWorkoutSession(s.id)).not.toHaveProperty('progressionOverrides');
    });

    it('keeps it on a workout started on an older version, and leaves the routine and its versions alone', () => {
      const r = ok(state().addRoutine('Push A', [press]));
      const first = ok(state().startSession({ routineId: r.id }));
      finish(first.id);
      ok(state().updateRoutine(r.id, { items: [{ ...press, restSeconds: 90 }] }, { version: 'new' }));
      const old = ok(state().startSession({ routineId: r.id, routineVersionId: first.routineVersionId }));
      const before = versionCount(r.id);
      expect(state().setExerciseProgression(old.id, 'lib:push-up', 'double')).toBe(true);
      expect(overrideOf(old.id)).toEqual({ 'lib:push-up': 'double' });
      expect(state().routines[0].items[0].progression).toBeNull();
      expect(versionCount(r.id)).toBe(before);
      expect(state().sessions.find(x => x.id === old.id)?.routineVersionId).toBe(first.routineVersionId);
    });

    it('keeps it for an exercise the routine lacks, such as one added mid-workout', () => {
      const r = ok(state().addRoutine('Push A', [press]));
      const s = ok(state().startSession({ routineId: r.id }));
      expect(state().setExerciseProgression(s.id, 'lib:back-squat', 'linear')).toBe(true);
      expect(overrideOf(s.id)).toEqual({ 'lib:back-squat': 'linear' });
      expect(state().routines[0].items).toHaveLength(1);
    });

    it('drops a workout-only choice once the routine holds one for that exercise', () => {
      const r = ok(state().addRoutine('Push A', [press]));
      const s = ok(state().startSession({ routineId: r.id }));
      // Force a stale choice the way an older build or a restored version could leave one.
      dbSaveWorkoutSession({ ...dbGetWorkoutSession(s.id)!, progressionOverrides: { 'lib:push-up': 'rpe' } });
      reload();
      expect(state().setExerciseProgression(s.id, 'lib:push-up', 'double')).toBe(true);
      expect(overrideOf(s.id)).toBeUndefined();
      expect(schemeOf(s.id)).toBe('double');
    });
  });
});

describe('a live session', () => {
  describe('left with nothing done', () => {
    const later = (s: { startedAt: string }, minutes: number) => new Date(Date.parse(s.startedAt) + minutes * 60_000);
    const routineSession = () => {
      const r = ok(state().addRoutine('Pushups', [{
        exerciseId: 'lib:push-up', restSeconds: null, progression: null,
        targets: [{ kind: 'working', repsMin: 8, repsMax: 12 }],
      }]));
      return ok(state().startSession({ routineId: r.id }));
    };

    it('is thrown away once half an hour has passed', () => {
      const s = routineSession();
      expect(state().discardIdleSession(later(s, 29))).toBe(false);
      expect(state().liveSession()?.id).toBe(s.id);
      expect(state().discardIdleSession(later(s, 30))).toBe(true);
      expect(state().liveSession()).toBeNull();
      expect(state().loadSets(s.id)).toEqual([]);
    });

    it('is kept for good once any set is done', () => {
      const s = routineSession();
      const first = state().loadSets(s.id)[0];
      state().replaceSets(s.id, [{ ...first, completedAt: later(s, 5).toISOString() }]);
      expect(state().discardIdleSession(later(s, 600))).toBe(false);
      expect(state().liveSession()?.id).toBe(s.id);
    });

    it('keeps one the Apple Watch is measuring', () => {
      const s = routineSession();
      dbSaveWorkoutSession({ ...dbGetWorkoutSession(s.id)!, measuredOnWatch: true });
      reload();
      expect(state().discardIdleSession(later(s, 600))).toBe(false);
      expect(state().liveSession()?.id).toBe(s.id);
    });

    it('keeps one that synced in from another device', () => {
      const s = routineSession();
      // Arriving by sync writes the row without this device starting it.
      dbSaveWorkoutSession({ ...dbGetWorkoutSession(s.id)!, id: 'from-ipad' });
      state().deleteSession(s.id);
      reload();
      expect(state().liveSession()?.id).toBe('from-ipad');
      expect(state().discardIdleSession(later(s, 600))).toBe(false);
      expect(state().liveSession()?.id).toBe('from-ipad');
    });

    it('does nothing with no live session, and never touches a finished one', () => {
      expect(state().discardIdleSession()).toBe(false);
      const s = routineSession();
      finish(s.id);
      expect(state().discardIdleSession(later(s, 600))).toBe(false);
    });
  });

  it('starts one at a time, titled after its routine', () => {
    const r = ok(state().addRoutine('Push A'));
    const s = ok(state().startSession({ routineId: r.id }));
    expect(s).toMatchObject({ title: 'Push A', endedAt: null, routineId: r.id });
    expect(state().liveSession()?.id).toBe(s.id);
    expect(state().startSession()).toBe('live');
  });

  it('lays out the sets it is handed when no routine is named, leaving out a deleted exercise', () => {
    const values = { kind: 'working' as const, weightKg: 70, reps: 6, durationSeconds: null, distanceM: null, supersetKey: null };
    const s = ok(state().startSession({
      title: 'Monday again',
      planned: [
        { exerciseId: 'lib:back-squat', position: 0, setIndex: 0, values },
        { exerciseId: 'gone', position: 1, setIndex: 0, values },
      ],
    }));
    expect(s).toMatchObject({ title: 'Monday again', routineId: null, taskId: null });
    expect(state().loadSets(s.id).map(x => [x.exerciseId, x.weightKg, x.reps, x.completedAt])).toEqual([
      ['lib:back-squat', 70, 6, null],
    ]);
  });

  it('lays out a ramp ahead of the work, from the working weight, on loadable plates', () => {
    const r = ok(state().addRoutine('Squat day', [{
      exerciseId: 'lib:back-squat', restSeconds: null, progression: null, warmupRamp: true,
      targets: [{ kind: 'working', repsMin: 5, repsMax: 5, weightKg: 100 }],
    }]));
    const s = ok(state().startSession({ routineId: r.id }));
    expect(state().loadSets(s.id).map(x => [x.kind, x.weightKg, x.reps, x.completedAt])).toEqual([
      ['warmup', 40, 8, null], ['warmup', 60, 5, null], ['warmup', 80, 3, null], ['working', 100, 5, null],
    ]);
  });

  it('lays out no ramp for an exercise whose kind changed away from weight and reps', () => {
    // The kind can still change before any set is logged, and the routine's
    // ramp was accepted while it was weight and reps.
    const e = ok(state().addExercise({ name: 'Garage press variant', kind: 'weight_reps', equipment: 'barbell', primaryMuscles: ['front_delts'] }));
    const r = ok(state().addRoutine('Press day', [{
      exerciseId: e.id, restSeconds: null, progression: null, warmupRamp: true,
      targets: [{ kind: 'working', repsMin: 8, repsMax: 8, weightKg: 30 }],
    }]));
    ok(state().updateExercise(e.id, { kind: 'assisted_reps' }));
    const s = ok(state().startSession({ routineId: r.id }));
    expect(state().loadSets(s.id).map(x => x.kind)).toEqual(['working']);
  });

  it('reloads with the live session\'s sets already loaded', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
    useWorkoutStore.setState({ setsBySession: {} });
    reload();
    expect(state().setsBySession[s.id]).toHaveLength(1);
    expect(state().setCounts[s.id]).toBe(1);
  });

  it('keeps each session\'s lifted volume in step with its sets, and the same after a reload', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 80, reps: 5 }));
    expect(state().volumeKgBySession[s.id]).toBe(900);
    reload();
    expect(state().volumeKgBySession[s.id]).toBe(900);
  });

  describe('bodyweight volume', () => {
    const bodyweightSets = (id: string) => {
      ok(state().logSet(id, { exerciseId: 'lib:pull-up', reps: 8 }));
      ok(state().logSet(id, { exerciseId: 'lib:pull-up', reps: 7 }));
    };

    it('is kept apart from the lifted volume, in step with the sets, and the same after a reload', () => {
      const s = ok(state().startSession({ bodyweightKg: 80 }));
      ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
      bodyweightSets(s.id);
      expect(state().sessions.find(x => x.id === s.id)?.bodyweightKg).toBe(80);
      expect(state().volumeKgBySession[s.id]).toBe(500);
      expect(state().bodyweightVolumeKgBySession[s.id]).toBe(1200);
      reload();
      expect(state().volumeKgBySession[s.id]).toBe(500);
      expect(state().bodyweightVolumeKgBySession[s.id]).toBe(1200);
      expect(dbGetWorkoutSession(s.id)?.bodyweightKg).toBe(80);
    });

    it('uses the person\'s share over the library\'s, and counts a custom exercise at the whole body', () => {
      ok(state().updateExercise('lib:push-up', { bodyweightFraction: 0.5 }));
      const custom = ok(state().addExercise({ name: 'Ring row', kind: 'bodyweight_reps', equipment: 'other', primaryMuscles: ['lats'] }));
      const s = ok(state().startSession({ bodyweightKg: 100 }));
      ok(state().logSet(s.id, { exerciseId: 'lib:push-up', reps: 10 }));
      ok(state().logSet(s.id, { exerciseId: custom.id, reps: 10 }));
      expect(state().bodyweightVolumeKgBySession[s.id]).toBe(500 + 1000);
      reload();
      expect(state().bodyweightVolumeKgBySession[s.id]).toBe(1500);
    });

    it('subtracts an assisted set\'s help', () => {
      const s = ok(state().startSession({ bodyweightKg: 80 }));
      ok(state().logSet(s.id, { exerciseId: 'lib:assisted-pull-up', weightKg: 30, reps: 5 }));
      expect(state().bodyweightVolumeKgBySession[s.id]).toBe(250);
    });

    it('has no entry when the workout has no body weight, however many bodyweight sets it holds', () => {
      const s = ok(state().startSession({ bodyweightKg: null }));
      bodyweightSets(s.id);
      expect(state().bodyweightVolumeKgBySession[s.id]).toBeUndefined();
      reload();
      expect(state().bodyweightVolumeKgBySession[s.id]).toBeUndefined();
    });

    it('takes the body weight a start was given as it is, and does not ask Health', () => {
      useSettingsStore.setState({ healthReadEnabled: true });
      try {
        ok(state().startSession({ bodyweightKg: 0 }));
        expect(mockReadRecentWeights).not.toHaveBeenCalled();
        expect(state().liveSession()?.bodyweightKg).toBeNull();
      } finally {
        useSettingsStore.setState({ healthReadEnabled: false });
      }
    });

    it('stamps the latest weigh-in from Health after the start, and counts the sets already logged', async () => {
      useSettingsStore.setState({ healthReadEnabled: true });
      mockReadRecentWeights.mockResolvedValue([{ dayKey: '2026-01-01', kilograms: 82 }, { dayKey: '2026-01-04', kilograms: 80 }]);
      try {
        const s = ok(state().startSession());
        bodyweightSets(s.id);
        await flush();
        expect(mockReadRecentWeights).toHaveBeenCalledTimes(1);
        expect(dbGetWorkoutSession(s.id)?.bodyweightKg).toBe(80);
        expect(state().sessions.find(x => x.id === s.id)?.bodyweightKg).toBe(80);
        expect(state().bodyweightVolumeKgBySession[s.id]).toBe(1200);
      } finally {
        useSettingsStore.setState({ healthReadEnabled: false });
      }
    });

    it('stamps nothing when reading Health is off, it can\'t be asked, or it holds no weigh-in', async () => {
      const startAndFlush = async () => {
        const s = ok(state().startSession());
        await flush();
        const stamped = dbGetWorkoutSession(s.id)?.bodyweightKg ?? null;
        state().deleteSession(s.id);
        return stamped;
      };
      // Off: Health is not asked at all.
      expect(await startAndFlush()).toBeNull();
      expect(mockReadRecentWeights).not.toHaveBeenCalled();
      useSettingsStore.setState({ healthReadEnabled: true });
      try {
        mockReadRecentWeights.mockResolvedValue(null);
        expect(await startAndFlush()).toBeNull();
        mockReadRecentWeights.mockResolvedValue([]);
        expect(await startAndFlush()).toBeNull();
        mockReadRecentWeights.mockRejectedValue(new Error('locked'));
        expect(await startAndFlush()).toBeNull();
      } finally {
        useSettingsStore.setState({ healthReadEnabled: false });
      }
    });

    describe('the typed body weight in Settings', () => {
      const setTyped = (kg: number | null) => useSettingsStore.setState({ workoutBodyweightKg: kg });
      afterEach(() => { setTyped(null); useSettingsStore.setState({ healthReadEnabled: false }); });

      it('stamps a workout when reading Health is off', async () => {
        setTyped(75);
        const s = ok(state().startSession());
        bodyweightSets(s.id);
        await flush();
        expect(mockReadRecentWeights).not.toHaveBeenCalled();
        expect(dbGetWorkoutSession(s.id)?.bodyweightKg).toBe(75);
        expect(state().bodyweightVolumeKgBySession[s.id]).toBe(75 * 15);
      });

      it('stamps a workout when Health holds no weigh-in, or can\'t be asked', async () => {
        useSettingsStore.setState({ healthReadEnabled: true });
        setTyped(75);
        mockReadRecentWeights.mockResolvedValue([]);
        const a = ok(state().startSession());
        await flush();
        expect(dbGetWorkoutSession(a.id)?.bodyweightKg).toBe(75);
        state().deleteSession(a.id);
        mockReadRecentWeights.mockResolvedValue(null);
        const b = ok(state().startSession());
        await flush();
        expect(dbGetWorkoutSession(b.id)?.bodyweightKg).toBe(75);
      });

      it('lets a weigh-in from Health outrank it', async () => {
        useSettingsStore.setState({ healthReadEnabled: true });
        setTyped(75);
        mockReadRecentWeights.mockResolvedValue([{ dayKey: '2026-01-04', kilograms: 80 }]);
        const s = ok(state().startSession());
        await flush();
        expect(dbGetWorkoutSession(s.id)?.bodyweightKg).toBe(80);
      });

      it('is not used by a start that was given a body weight, null included', async () => {
        setTyped(75);
        const s = ok(state().startSession({ bodyweightKg: null }));
        await flush();
        expect(dbGetWorkoutSession(s.id)?.bodyweightKg).toBeNull();
      });
    });

    it('takes a body weight on a workout logged after the fact', () => {
      const added = ok(state().addFinishedSession({
        startedAt: '2026-10-07T18:00:00.000Z', endedAt: '2026-10-07T19:00:00.000Z', bodyweightKg: 80,
        sets: [{ exerciseId: 'lib:pull-up', reps: 8 }, { exerciseId: 'lib:pull-up', reps: 7 }],
      }));
      expect(added.session.bodyweightKg).toBe(80);
      expect(state().bodyweightVolumeKgBySession[added.session.id]).toBe(1200);
      reload();
      expect(state().bodyweightVolumeKgBySession[added.session.id]).toBe(1200);
    });

    it('works the figure out again when a workout\'s body weight is changed or cleared', () => {
      const s = ok(state().startSession({ bodyweightKg: 80 }));
      bodyweightSets(s.id);
      ok(state().updateSession(s.id, { bodyweightKg: 90 }));
      expect(state().bodyweightVolumeKgBySession[s.id]).toBe(1350);
      expect(dbGetWorkoutSession(s.id)?.bodyweightKg).toBe(90);
      ok(state().updateSession(s.id, { bodyweightKg: null }));
      expect(state().bodyweightVolumeKgBySession[s.id]).toBeUndefined();
    });

    it('works every logged workout\'s figure out again when an exercise\'s share changes', () => {
      const s = ok(state().startSession({ bodyweightKg: 100 }));
      ok(state().logSet(s.id, { exerciseId: 'lib:push-up', reps: 10 }));
      expect(state().bodyweightVolumeKgBySession[s.id]).toBe(640);
      ok(state().updateExercise('lib:push-up', { bodyweightFraction: 0.5 }));
      expect(state().bodyweightVolumeKgBySession[s.id]).toBe(500);
      ok(state().updateExercise('lib:push-up', { bodyweightFraction: null }));
      expect(state().bodyweightVolumeKgBySession[s.id]).toBe(640);
    });

    it('does not stamp a workout that was deleted while Health was answering', async () => {
      useSettingsStore.setState({ healthReadEnabled: true });
      mockReadRecentWeights.mockResolvedValue([{ dayKey: '2026-01-04', kilograms: 80 }]);
      try {
        const s = ok(state().startSession());
        state().deleteSession(s.id);
        await flush();
        expect(dbGetWorkoutSession(s.id)).toBeNull();
        expect(state().sessions.find(x => x.id === s.id)).toBeUndefined();
      } finally {
        useSettingsStore.setState({ healthReadEnabled: false });
      }
    });

    it('drops a deleted workout\'s figure', () => {
      const s = ok(state().startSession({ bodyweightKg: 80 }));
      bodyweightSets(s.id);
      state().deleteSession(s.id);
      expect(state().bodyweightVolumeKgBySession[s.id]).toBeUndefined();
    });
  });

  it('has no volume entry for a session with no weighted sets', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', reps: 5 }));
    expect(state().volumeKgBySession[s.id]).toBeUndefined();
  });

  it('keeps an exercise in its place and counts its sets from 0', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
    ok(state().logSet(s.id, { exerciseId: 'lib:romanian-deadlift', weightKg: 80, reps: 8 }));
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
    const sets = dbGetWorkoutSets(s.id);
    expect(sets.map(x => [x.exerciseId, x.position, x.setIndex])).toEqual([
      ['lib:back-squat', 0, 0], ['lib:back-squat', 0, 1], ['lib:romanian-deadlift', 1, 0],
    ]);
  });

  it('cleans what a set records, and refuses an unknown session or exercise', () => {
    const s = ok(state().startSession());
    const set = ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: -5, reps: 5.4, rpe: 8.3, note: '  ' }));
    expect(set).toMatchObject({ weightKg: null, reps: 5, rpe: 8.5, note: null, kind: 'working' });
    expect(set.completedAt).not.toBeNull();
    expect(state().logSet('nope', { exerciseId: 'lib:back-squat' })).toBe('notFound');
    expect(state().logSet(s.id, { exerciseId: 'nobody' })).toBe('notFound');
  });

  it("files a note dictated on any set as the exercise's note, on its first set", () => {
    const s = ok(state().startSession());
    const a = ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5, note: 'old' }));
    const b = ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
    const other = ok(state().logSet(s.id, { exerciseId: 'lib:romanian-deadlift', weightKg: 80, reps: 8, note: 'keep' }));
    state().noteExerciseOfSet(s.id, b.id, ' knees caved ');
    const notes = Object.fromEntries(dbGetWorkoutSets(s.id).map(x => [x.id, x.note]));
    expect(notes).toEqual({ [a.id]: 'knees caved', [b.id]: null, [other.id]: 'keep' });
    state().noteExerciseOfSet(s.id, 'nope', 'ignored');
    expect(dbGetWorkoutSets(s.id).find(x => x.id === a.id)?.note).toBe('knees caved');
  });

  it('lays a set out as planned when completedAt is null', () => {
    const s = ok(state().startSession());
    expect(ok(state().logSet(s.id, { exerciseId: 'lib:plank', durationSeconds: 60, completedAt: null })).completedAt).toBeNull();
  });

  it('edits a set, and the edit is what reloads', () => {
    const s = ok(state().startSession());
    const set = ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
    ok(state().editSet(s.id, set.id, { weightKg: 102.5, reps: 4, kind: 'amrap' }));
    expect(dbGetWorkoutSets(s.id)[0]).toMatchObject({ weightKg: 102.5, reps: 4, kind: 'amrap' });
    expect(state().editSet(s.id, 'nope', { reps: 1 })).toBe('notFound');
  });

  it('closes the gap a deleted set leaves, in the database too', () => {
    const s = ok(state().startSession());
    const first = ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', reps: 5 }));
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', reps: 5 }));
    const only = ok(state().logSet(s.id, { exerciseId: 'lib:leg-press', reps: 10 }));
    state().deleteSet(s.id, first.id);
    expect(dbGetWorkoutSets(s.id).map(x => [x.exerciseId, x.position, x.setIndex])).toEqual([
      ['lib:back-squat', 0, 0], ['lib:leg-press', 1, 0],
    ]);
    state().deleteSet(s.id, only.id);
    expect(state().setCounts[s.id]).toBe(1);
  });

  it('puts exercises in a new order, keeping the ones not named after', () => {
    const s = ok(state().startSession());
    for (const id of ['lib:back-squat', 'lib:leg-press', 'lib:leg-extension']) ok(state().logSet(s.id, { exerciseId: id, reps: 5 }));
    state().reorderExercises(s.id, ['lib:leg-extension', 'lib:back-squat']);
    expect(dbGetWorkoutSets(s.id).map(x => x.exerciseId)).toEqual(['lib:leg-extension', 'lib:back-squat', 'lib:leg-press']);
  });

  it('finishes once, with the effort typed and nothing derived', () => {
    const s = ok(state().startSession());
    const done = ok(finish(s.id, { effort: 7.6, notes: ' Felt strong ' }));
    expect(done).toMatchObject({ effort: 8, notes: 'Felt strong' });
    expect(done.endedAt).not.toBeNull();
    expect(state().liveSession()).toBeNull();
    expect(state().finishSession(s.id)).toBe('finished');
  });

  it('discards a finish with nothing done, so it completes no task and writes nothing to Health', () => {
    mockTasks = [task('t1')];
    mockWriteOn.mockReturnValue(true);
    const s = ok(state().startSession({ taskId: 't1' }));
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', reps: 5, completedAt: null }));
    expect(state().finishSession(s.id)).toBe('empty');
    expect(state().sessions).toEqual([]);
    expect(dbGetWorkoutSets(s.id)).toEqual([]);
    expect(mockCompleteTask).not.toHaveBeenCalled();
    expect(mockWrite).not.toHaveBeenCalled();
  });

  it('keeps the planned sets when a finish is refused for ending before it started', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', reps: 5 }));
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', reps: 5, completedAt: null }));
    const early = new Date(new Date(s.startedAt).getTime() - 60000).toISOString();
    expect(state().finishSession(s.id, { endedAt: early })).toBe('order');
    expect(state().liveSession()?.id).toBe(s.id);
    expect(dbGetWorkoutSets(s.id)).toHaveLength(2);
    expect(state().loadSets(s.id)).toHaveLength(2);
  });

  it('throws the live session away with its sets', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', reps: 5 }));
    state().discardSession();
    expect(state().sessions).toEqual([]);
    expect(dbGetWorkoutSets(s.id)).toEqual([]);
    expect(state().setCounts[s.id]).toBeUndefined();
    expect(state().volumeKgBySession[s.id]).toBeUndefined();
  });
});

describe('a session from a routine', () => {
  const bench = 'lib:barbell-bench-press';
  const fly = 'lib:cable-fly';
  const items = [
    { exerciseId: bench, supersetKey: null, restSeconds: 150, progression: null, targets: [
      { kind: 'warmup' as const, repsMin: null, repsMax: null },
      { kind: 'working' as const, repsMin: 6, repsMax: 8 },
      { kind: 'working' as const, repsMin: 6, repsMax: 8, weightKg: 85 },
    ] },
    { exerciseId: fly, supersetKey: 'ss', restSeconds: null, progression: null, targets: [
      { kind: 'working' as const, repsMin: 12, repsMax: 15 },
    ] },
    { exerciseId: 'not-an-exercise', supersetKey: null, restSeconds: null, progression: null, targets: [
      { kind: 'working' as const, repsMin: 5, repsMax: 5 },
    ] },
  ];

  it('lays the routine\'s sets out as planned, from the routine and from last time', () => {
    const r = ok(state().addRoutine('Push A', items));
    const before = ok(state().startSession({ routineId: r.id, at: new Date(2026, 9, 1, 18) }));
    for (const s of state().loadSets(before.id)) {
      ok(state().editSet(before.id, s.id, { weightKg: s.kind === 'warmup' ? 40 : 80, reps: 8, completedAt: new Date(2026, 9, 1, 18, 10).toISOString() }));
    }
    ok(finish(before.id));

    const s = ok(state().startSession({ routineId: r.id }));
    const sets = dbGetWorkoutSets(s.id);
    expect(sets.map(x => [x.exerciseId, x.position, x.setIndex, x.kind, x.weightKg, x.reps, x.completedAt])).toEqual([
      [bench, 0, 0, 'warmup', 40, 8, null],
      [bench, 0, 1, 'working', 80, 8, null],
      // The routine's own weight wins over last time's.
      [bench, 0, 2, 'working', 85, 8, null],
      [fly, 1, 0, 'working', 80, 8, null],
    ]);
    expect(sets[3].supersetKey).toBe('ss');
    expect(state().setsBySession[s.id]).toHaveLength(4);
    expect(state().lastTimeFor(bench, s.id, null).map(x => x.weightKg)).toEqual([40, 80, 80]);
  });

  // The Apple Watch's start list carries this plan, so a workout started
  // there lays out what starting it here would.
  it('plans exactly what starting the routine lays out, and writes nothing to plan', () => {
    const r = ok(state().addRoutine('Push A', items));
    const plan = state().plannedSetsForRoutine(r.id, null, null, null);
    expect(state().sessions).toHaveLength(0);
    const s = ok(state().startSession({ routineId: r.id }));
    expect(dbGetWorkoutSets(s.id).map(x => [x.exerciseId, x.position, x.setIndex, x.kind, x.weightKg, x.reps, x.supersetKey]))
      .toEqual(plan.map(p => [p.exerciseId, p.position, p.setIndex, p.values.kind, p.values.weightKg, p.values.reps, p.values.supersetKey]));
    expect(state().plannedSetsForRoutine('nobody', null, null, null)).toEqual([]);
  });

  // PREVIOUS prefers this gym, so what a workout starts from has to agree with it.
  it('starts from last time at the workout\'s gym, falling back to the last session anywhere', () => {
    const r = ok(state().addRoutine('Push A', items));
    const at = (gymId: string | null, weightKg: number, day: number) => {
      const s = ok(state().startSession({ routineId: r.id, gymId, at: new Date(2026, 10, day, 18) }));
      for (const set of dbGetWorkoutSets(s.id).filter(x => x.exerciseId === bench && x.kind === 'working')) {
        state().editSet(s.id, set.id, { weightKg, reps: 8, completedAt: new Date(2026, 10, day, 19).toISOString() });
      }
      ok(finish(s.id));
    };
    at('eq', 59, 3);
    at('home', 54, 8);
    const working = (gymId: string | null) =>
      state().plannedSetsForRoutine(r.id, null, null, gymId).filter(p => p.exerciseId === bench && p.values.kind === 'working').map(p => p.values.weightKg);
    // The routine's own weight wins over last time's on its second working set, as above.
    expect(working('eq')[0]).toBe(59);
    expect(working('home')[0]).toBe(54);
    expect(working(null)[0]).toBe(54);
    expect(working('somewhere new')[0]).toBe(54);
    expect(state().lastTimeFor(bench, null, 'eq').map(x => x.weightKg)).toEqual([59, 59]);
  });

  // What the Apple Watch adds to the phone's workout keeps the ids the watch
  // drew it under, so the watch can settle its own drawing by them.
  it('takes a set id from the caller, and refuses one the session already has', () => {
    const s = ok(state().startSession());
    const first = ok(state().logSet(s.id, { id: 'WATCH-SET-1', exerciseId: bench, weightKg: 60, reps: 8, completedAt: null }));
    expect(first.id).toBe('WATCH-SET-1');
    expect(state().logSet(s.id, { id: 'WATCH-SET-1', exerciseId: bench })).toBe('taken');
    expect(state().logSet(s.id, { id: ' ', exerciseId: bench })).toBe('taken');
    const added = ok(state().addPlannedSet(s.id, bench, { id: 'WATCH-SET-2' }));
    expect(added).toMatchObject({ id: 'WATCH-SET-2', weightKg: 60, reps: 8, completedAt: null, setIndex: 1 });
    expect(state().addPlannedSet(s.id, bench, { id: 'WATCH-SET-2' })).toBe('taken');
    expect(dbGetWorkoutSets(s.id).map(x => x.id)).toEqual(['WATCH-SET-1', 'WATCH-SET-2']);
  });

  it('lays an added exercise out under the ids given, refusing any the session has', () => {
    const r = ok(state().addRoutine('Push A', items));
    const before = ok(state().startSession({ routineId: r.id }));
    for (const x of state().loadSets(before.id)) ok(state().editSet(before.id, x.id, { completedAt: new Date().toISOString() }));
    ok(finish(before.id));
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { id: 'TAKEN', exerciseId: 'lib:back-squat' }));
    expect(state().addSessionExercise(s.id, bench, { ids: ['TAKEN', 'B'] })).toBe('taken');
    expect(state().addSessionExercise(s.id, bench, { ids: ['A', 'A'] })).toBe('taken');
    const added = ok(state().addSessionExercise(s.id, bench, { ids: ['A', 'B'] }));
    // Last time had three bench sets: two take the ids given, the third its own.
    expect(added.map(x => x.id).slice(0, 2)).toEqual(['A', 'B']);
    expect(added).toHaveLength(3);
    expect(added[2].id).not.toMatch(/^[AB]$/);
  });

  it('moves an exercise a place, with its sets, and a superset as one block', () => {
    const s = ok(state().startSession());
    for (const id of ['lib:back-squat', bench, fly]) ok(state().logSet(s.id, { exerciseId: id, completedAt: null }));
    expect(state().moveSessionExercise(s.id, fly, 'up')).toBe(true);
    expect(dbGetWorkoutSets(s.id).sort((a, b) => a.position - b.position).map(x => x.exerciseId)).toEqual(['lib:back-squat', fly, bench]);
    expect(state().moveSessionExercise(s.id, 'lib:back-squat', 'up')).toBe(false);
    expect(state().moveSessionExercise('nobody', fly, 'up')).toBe(false);
  });

  it('makes a superset of two exercises mid-workout, saves it, and takes it apart again', () => {
    const s = ok(state().startSession());
    for (const id of ['lib:back-squat', bench, fly]) ok(state().logSet(s.id, { exerciseId: id, completedAt: null }));
    expect(state().joinSessionSuperset(s.id, 'lib:back-squat', fly)).toBe(true);
    const saved = dbGetWorkoutSets(s.id).sort((a, b) => a.position - b.position);
    expect(saved.map(x => x.exerciseId)).toEqual(['lib:back-squat', fly, bench]);
    expect(saved[0].supersetKey).not.toBeNull();
    expect(saved[1].supersetKey).toBe(saved[0].supersetKey);
    expect(saved[2].supersetKey).toBeNull();
    expect(state().joinSessionSuperset(s.id, 'lib:back-squat', fly)).toBe(false);
    expect(state().leaveSessionSuperset(s.id, fly)).toBe(true);
    expect(dbGetWorkoutSets(s.id).every(x => x.supersetKey === null)).toBe(true);
    expect(state().leaveSessionSuperset(s.id, fly)).toBe(false);
  });

  it('sets a rest for one exercise in this workout, and clears it again', () => {
    const s = ok(state().startSession());
    expect(state().setSessionRest(s.id, bench, 45)).toBe(true);
    expect(state().setSessionRest(s.id, bench, 45)).toBe(false);
    expect(state().setSessionRest(s.id, fly, 0)).toBe(true);
    expect(state().liveSession()?.restOverrides).toEqual({ [bench]: 45, [fly]: 0 });
    expect(dbGetWorkoutSession(s.id)?.restOverrides).toEqual({ [bench]: 45, [fly]: 0 });
    expect(state().setSessionRest(s.id, bench, null)).toBe(true);
    expect(state().setSessionRest(s.id, bench, null)).toBe(false);
    expect(state().setSessionRest(s.id, fly, null)).toBe(true);
    expect(dbGetWorkoutSession(s.id)).not.toHaveProperty('restOverrides');
    expect(state().setSessionRest('nope', bench, 30)).toBe(false);
  });

  it('turns every rest off for this workout through the reserved key, keeping the per-exercise ones, and back on', () => {
    const s = ok(state().startSession());
    expect(state().setSessionRest(s.id, bench, 45)).toBe(true);
    expect(state().setSessionRest(s.id, ALL_RESTS_OFF_KEY, 0)).toBe(true);
    expect(state().setSessionRest(s.id, ALL_RESTS_OFF_KEY, 0)).toBe(false);
    expect(dbGetWorkoutSession(s.id)?.restOverrides).toEqual({ [bench]: 45, [ALL_RESTS_OFF_KEY]: 0 });
    expect(state().setSessionRest(s.id, ALL_RESTS_OFF_KEY, null)).toBe(true);
    expect(dbGetWorkoutSession(s.id)?.restOverrides).toEqual({ [bench]: 45 });
  });

  it('refuses a rest on a workout that is over', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: bench }));
    finish(s.id);
    expect(state().setSessionRest(s.id, bench, 30)).toBe(false);
  });

  it('finishes by dropping the sets never ticked', () => {
    const r = ok(state().addRoutine('Push A', items));
    const s = ok(state().startSession({ routineId: r.id }));
    const [, second] = state().loadSets(s.id);
    ok(state().editSet(s.id, second.id, { completedAt: new Date().toISOString() }));
    ok(finish(s.id));
    expect(dbGetWorkoutSets(s.id).map(x => [x.exerciseId, x.setIndex])).toEqual([[bench, 0]]);
    expect(state().setCounts[s.id]).toBe(1);
  });

  it('completes the task it was started from, once, and only an open one', () => {
    mockTasks = [task('t1'), task('t2', {}, { completed: true, completedAt: new Date().toISOString() })];
    const a = ok(state().startSession({ taskId: 't1' }));
    ok(finish(a.id));
    expect(mockCompleteTask).toHaveBeenCalledWith('t1');
    const b = ok(state().startSession({ taskId: 't2' }));
    ok(finish(b.id));
    const c = ok(state().startSession({ taskId: 'gone' }));
    ok(finish(c.id));
    expect(mockCompleteTask).toHaveBeenCalledTimes(1);
  });

  it('logs one workout on a target below its count, the way its checkbox would', () => {
    mockTasks = [task('t3', { targetCount: 3, quotaPeriod: 'week', recurrenceType: 'weekly', recurrenceInterval: 1 })];
    const s = ok(state().startSession({ taskId: 't3' }));
    ok(finish(s.id));
    expect(mockLogQuotaUnit).toHaveBeenCalledWith('t3');
    expect(mockCompleteTask).not.toHaveBeenCalled();
  });

  it('logs the rotation member whose routine it ran, and leaves a rotation with no such member alone', () => {
    const r = ok(state().addRoutine('Cardio A', items));
    const members = [
      { id: 'cardio', title: 'Cardio', linkUrl: null, workoutRoutineId: r.id },
      { id: 'rest', title: 'Rest day', linkUrl: null },
    ];
    mockTasks = [task('rot', { rotationEnabled: true, rotationItems: members, recurrenceType: 'weekly', recurrenceInterval: 1 })];
    const s = ok(state().startSession({ routineId: r.id, taskId: 'rot' }));
    ok(finish(s.id));
    expect(mockLogRotationUnit).toHaveBeenCalledWith('rot', 'cardio');
    expect(mockCompleteTask).not.toHaveBeenCalled();
    mockLogRotationUnit.mockClear();
    mockTasks = [task('rot2', { rotationEnabled: true, rotationItems: members.slice(1).concat({ id: 'x', title: 'X', linkUrl: null }), recurrenceType: 'weekly', recurrenceInterval: 1 })];
    const other = ok(state().startSession({ routineId: r.id, taskId: 'rot2' }));
    ok(finish(other.id));
    expect(mockLogRotationUnit).not.toHaveBeenCalled();
  });

  it('leaves the task alone when asked to, for a task that asks a question first', () => {
    mockTasks = [task('t1')];
    const s = ok(state().startSession({ taskId: 't1' }));
    ok(finish(s.id, { completeLinkedTask: false }));
    expect(mockCompleteTask).not.toHaveBeenCalled();
  });

  it('reads an exercise\'s history once between writes, and again after one', () => {
    const s = ok(state().startSession());
    const added = ok(state().addSessionExercise(s.id, 'lib:back-squat'));
    const first = state().exerciseHistory('lib:back-squat');
    expect(state().exerciseHistory('lib:back-squat')).toBe(first);
    expect(first.map(x => x.weightKg)).toEqual([null]);

    ok(state().editSet(s.id, added[0].id, { weightKg: 60, reps: 5 }));
    const after = state().exerciseHistory('lib:back-squat');
    expect(after).not.toBe(first);
    expect(after.map(x => x.weightKg)).toEqual([60]);
  });

  it('adds an exercise mid-session laid out like last time, once', () => {
    const s = ok(state().startSession());
    const added = ok(state().addSessionExercise(s.id, 'lib:back-squat'));
    expect(added.map(x => [x.position, x.setIndex, x.kind, x.completedAt])).toEqual([[0, 0, 'working', null]]);
    expect(state().addSessionExercise(s.id, 'lib:back-squat')).toBe('taken');
    expect(state().addSessionExercise(s.id, 'nobody')).toBe('notFound');
  });

  describe('adding described exercises', () => {
    const item = (exerciseId: string, targets: WorkoutRoutineItem['targets'], supersetKey: string | null = null): WorkoutRoutineItem =>
      ({ exerciseId, supersetKey, restSeconds: null, progression: null, targets });
    const bench = 'lib:barbell-bench-press';
    const squat = 'lib:back-squat';
    const target = (repsMin: number, weightKg: number | null) => ({ kind: 'working' as const, repsMin, repsMax: repsMin, weightKg });

    it('appends after what is there, planned, and names an exercise already in the workout', () => {
      const s = ok(state().startSession());
      ok(state().addSessionExercise(s.id, squat));
      const r = ok(state().addRoutineItems(s.id, [item(bench, [target(5, 80), target(5, 80)]), item(squat, [target(5, 100)])]));
      expect(r).toEqual({ added: [bench], skipped: [squat] });
      const sets = state().loadSets(s.id).filter(x => x.exerciseId === bench);
      expect(sets.map(x => [x.position, x.setIndex, x.weightKg, x.reps, x.completedAt])).toEqual([[1, 0, 80, 5, null], [1, 1, 80, 5, null]]);
    });

    it('drops a superset key whose partner was left out', () => {
      const s = ok(state().startSession());
      ok(state().addSessionExercise(s.id, squat));
      ok(state().addRoutineItems(s.id, [item(bench, [target(5, 80)], 'k'), item(squat, [target(5, 100)], 'k')]));
      expect(state().loadSets(s.id).filter(x => x.exerciseId === bench)[0].supersetKey).toBeNull();
    });
  });

  describe('swapping an exercise', () => {
    const bench = 'lib:barbell-bench-press';
    const dbPress = 'lib:dumbbell-bench-press';
    const tick = '2026-10-01T18:10:00.000Z';

    it('moves the unticked sets to the other exercise, in its place, with its own last weights', () => {
      const before = ok(state().startSession({ at: new Date(2026, 9, 1, 18) }));
      ok(state().logSet(before.id, { exerciseId: dbPress, kind: 'working', weightKg: 30, reps: 10, completedAt: tick }));
      ok(finish(before.id));

      const s = ok(state().startSession());
      ok(state().logSet(s.id, { exerciseId: bench, kind: 'working', weightKg: 60, reps: 8, completedAt: null }));
      ok(state().logSet(s.id, { exerciseId: bench, kind: 'working', weightKg: 60, reps: 8, completedAt: null }));
      ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', kind: 'working', weightKg: 100, reps: 5, completedAt: null }));

      const moved = ok(state().swapSessionExercise(s.id, bench, dbPress));
      expect(moved.map(x => [x.exerciseId, x.position, x.setIndex, x.weightKg, x.reps])).toEqual([
        [dbPress, 0, 0, 30, 10],
        [dbPress, 0, 1, null, 8],
      ]);
      // Written through, not only in memory, and the squat keeps its slot.
      expect(dbGetWorkoutSets(s.id).map(x => [x.exerciseId, x.position])).toEqual([
        [dbPress, 0], [dbPress, 0], ['lib:back-squat', 1],
      ]);
    });

    it('leaves a set already done under the original, and puts the new exercise right after it', () => {
      const s = ok(state().startSession());
      ok(state().logSet(s.id, { exerciseId: bench, kind: 'working', weightKg: 60, reps: 8, completedAt: tick }));
      ok(state().logSet(s.id, { exerciseId: bench, kind: 'working', weightKg: 60, reps: 8, completedAt: null }));
      ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', kind: 'working', weightKg: 100, reps: 5, completedAt: null }));

      ok(state().swapSessionExercise(s.id, bench, dbPress));
      expect(dbGetWorkoutSets(s.id).map(x => [x.exerciseId, x.position, x.completedAt !== null])).toEqual([
        [bench, 0, true], [dbPress, 1, false], ['lib:back-squat', 2, false],
      ]);
    });

    it('refuses an exercise already in the workout, an unknown one, and one with nothing left to move', () => {
      const s = ok(state().startSession());
      ok(state().logSet(s.id, { exerciseId: bench, kind: 'working', weightKg: 60, reps: 8, completedAt: tick }));
      ok(state().logSet(s.id, { exerciseId: dbPress, kind: 'working', weightKg: 30, reps: 8, completedAt: null }));
      expect(state().swapSessionExercise(s.id, dbPress, bench)).toBe('taken');
      expect(state().swapSessionExercise(s.id, dbPress, 'nobody')).toBe('notFound');
      expect(state().swapSessionExercise(s.id, bench, 'lib:back-squat')).toBe('notFound');
    });
  });

  describe('removeSessionExercise', () => {
    const bench = 'lib:barbell-bench-press';
    const squat = 'lib:back-squat';
    const row = 'lib:barbell-row';

    it('deletes every set of the exercise, logged ones too, and closes the gap in the order', () => {
      const s = ok(state().startSession());
      ok(state().logSet(s.id, { exerciseId: bench, kind: 'working', weightKg: 60, reps: 8, completedAt: '2026-10-01T18:10:00.000Z' }));
      ok(state().logSet(s.id, { exerciseId: bench, kind: 'working', weightKg: 60, reps: 8, completedAt: null }));
      ok(state().logSet(s.id, { exerciseId: squat, kind: 'working', weightKg: 100, reps: 5, completedAt: null }));
      ok(state().logSet(s.id, { exerciseId: row, kind: 'working', weightKg: 50, reps: 8, completedAt: null }));

      expect(state().removeSessionExercise(s.id, squat)).toBe(true);
      // Written through, and the exercise after it moves up a place.
      expect(dbGetWorkoutSets(s.id).map(x => [x.exerciseId, x.position, x.setIndex])).toEqual([
        [bench, 0, 0], [bench, 0, 1], [row, 1, 0],
      ]);
      expect(state().removeSessionExercise(s.id, bench)).toBe(true);
      expect(dbGetWorkoutSets(s.id).map(x => [x.exerciseId, x.position])).toEqual([[row, 0]]);
    });

    it('refuses an exercise the workout does not have, and a session that is not there', () => {
      const s = ok(state().startSession());
      ok(state().logSet(s.id, { exerciseId: bench, kind: 'working', weightKg: 60, reps: 8, completedAt: null }));
      expect(state().removeSessionExercise(s.id, squat)).toBe('notFound');
      expect(state().removeSessionExercise('nobody', bench)).toBe('notFound');
    });
  });

  it('lays warm-ups out ahead of an exercise\'s sets, which move down to make room', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5, completedAt: null }));
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5, completedAt: null }));
    ok(state().logSet(s.id, { exerciseId: 'lib:leg-press', weightKg: 150, reps: 10, completedAt: null }));
    const added = ok(state().addPlannedWarmups(s.id, 'lib:back-squat', [{ kg: 40, reps: 8 }, { kg: 60, reps: 5 }]));
    expect(added.map(x => [x.kind, x.weightKg, x.completedAt])).toEqual([['warmup', 40, null], ['warmup', 60, null]]);
    const rows = dbGetWorkoutSets(s.id);
    expect(rows.map(x => [x.exerciseId, x.position, x.setIndex, x.kind, x.weightKg])).toEqual([
      ['lib:back-squat', 0, 0, 'warmup', 40], ['lib:back-squat', 0, 1, 'warmup', 60],
      ['lib:back-squat', 0, 2, 'working', 100], ['lib:back-squat', 0, 3, 'working', 100],
      ['lib:leg-press', 1, 0, 'working', 150],
    ]);
    expect(state().setsBySession[s.id]).toHaveLength(5);
    expect(state().addPlannedWarmups(s.id, 'lib:pec-deck', [{ kg: 10, reps: 8 }])).toBe('notFound');
    expect(state().addPlannedWarmups('nope', 'lib:back-squat', [{ kg: 10, reps: 8 }])).toBe('notFound');
  });

  it('lays warm-ups out under the ids given, and refuses ids already in the session', () => {
    const s = ok(state().startSession());
    const first = ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
    const added = ok(state().addPlannedWarmups(s.id, 'lib:back-squat', [{ kg: 40, reps: 8 }, { kg: 60, reps: 5 }], { ids: ['tap-w0'] }));
    expect(added.map(x => x.id)).toEqual(['tap-w0', expect.any(String)]);
    expect(added[1].id).not.toBe('tap-w0');
    expect(state().addPlannedWarmups(s.id, 'lib:back-squat', [{ kg: 20, reps: 8 }], { ids: [first.id] })).toBe('taken');
    expect(state().addPlannedWarmups(s.id, 'lib:back-squat', [{ kg: 20, reps: 8 }], { ids: ['x', 'x'] })).toBe('taken');
    expect(dbGetWorkoutSets(s.id)).toHaveLength(3);
  });

  it('adds a set like the exercise\'s last', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', kind: 'warmup', weightKg: 60, reps: 5 }));
    const added = ok(state().addPlannedSet(s.id, 'lib:back-squat'));
    expect(added).toMatchObject({ kind: 'working', weightKg: 60, reps: 5, setIndex: 1, completedAt: null });
    expect(state().addPlannedSet(s.id, 'lib:leg-press')).toBe('notFound');
  });
});

describe('a workout logged after the fact', () => {
  const at = (h: number, m = 0) => new Date(2026, 9, 5, h, m).toISOString();

  it('writes a finished session with its sets in order, all done, while another is live', () => {
    ok(state().startSession());
    const { session, sets } = ok(state().addFinishedSession({
      title: '  Legs ', startedAt: at(7), endedAt: at(8), effort: 7, notes: ' Heavy ',
      sets: [
        { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 },
        { exerciseId: 'lib:leg-press', weightKg: 200, reps: 10 },
        { exerciseId: 'lib:back-squat', weightKg: 100, reps: 4 },
      ],
    }));
    expect(session).toMatchObject({ title: 'Legs', endedAt: at(8), effort: 7, notes: 'Heavy', taskId: null });
    expect(sets.map(x => [x.exerciseId, x.position, x.setIndex, x.completedAt])).toEqual([
      ['lib:back-squat', 0, 0, at(8)], ['lib:leg-press', 1, 0, at(8)], ['lib:back-squat', 0, 1, at(8)],
    ]);
    reload();
    expect(state().sessions.find(x => x.id === session.id)?.endedAt).toBe(at(8));
    expect(mockCompleteTask).not.toHaveBeenCalled();
  });

  it('refuses one with no sets, one that ends first, and an unknown exercise', () => {
    expect(state().addFinishedSession({ startedAt: at(7), endedAt: at(8), sets: [] })).toBe('empty');
    expect(state().addFinishedSession({ startedAt: at(8), endedAt: at(7), sets: [{ exerciseId: 'lib:back-squat' }] })).toBe('order');
    expect(state().addFinishedSession({ startedAt: at(7), endedAt: at(8), sets: [{ exerciseId: 'nobody' }] })).toBe('notFound');
    expect(state().sessions).toEqual([]);
  });

  it('replaces a session\'s sets to correct it', () => {
    const { session } = ok(state().addFinishedSession({
      startedAt: at(7), endedAt: at(8), sets: [{ exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }],
    }));
    const sets = ok(state().replaceSets(session.id, [{ exerciseId: 'lib:front-squat', weightKg: 80, reps: 3 }]));
    expect(dbGetWorkoutSets(session.id)).toEqual(sets);
    expect(sets[0]).toMatchObject({ exerciseId: 'lib:front-squat', completedAt: at(8) });
    expect(state().replaceSets('nope', [])).toBe('notFound');
  });
});

describe('importing sessions from a file', () => {
  const at = (h: number) => new Date(2026, 8, 5, h).toISOString();
  const planned = (id: string, h: number, extra: Partial<PlannedImportSession> = {}): PlannedImportSession => ({
    id, title: 'Push', startedAt: at(h), startPrecisionMs: 1000, endedAt: at(h + 1), notes: ' felt good ',
    sets: [
      { exerciseRef: 'lib:back-squat', kind: 'working', weightKg: 100, reps: 5, durationSeconds: null, distanceM: null, rpe: null, note: null, supersetKey: null },
      { exerciseRef: 'new:sled drag', kind: 'working', weightKg: 40, reps: 10, durationSeconds: null, distanceM: null, rpe: null, note: null, supersetKey: null },
      { exerciseRef: 'new:sled drag', kind: 'drop', weightKg: 30, reps: 10, durationSeconds: null, distanceM: null, rpe: null, note: null, supersetKey: null },
    ],
    ...extra,
  });
  const creates = { 'sled drag': { name: 'Sled drag', kind: 'weight_reps' as const, equipment: 'other' as const, primaryMuscles: [] } };

  it('flags only the sessions a described workout asked to send to Health, and leaves a file\'s alone', () => {
    state().importSessions([planned('imp-a', 7), planned('imp-b', 9, { healthWritePending: true })], creates);
    reload();
    expect(state().sessions.find(x => x.id === 'imp-a')!.healthWritePending).toBe(false);
    expect(state().sessions.find(x => x.id === 'imp-b')!.healthWritePending).toBe(true);
  });

  it('writes the sessions, their sets and the custom exercise together, and reads back after a reload', () => {
    const result = state().importSessions([planned('imp-a', 7), planned('imp-b', 9)], creates);
    expect(result).toEqual({ sessions: 2, sets: 6, created: 1, duplicates: 0 });
    const sled = state().exercises.find(e => e.name === 'Sled drag')!;
    expect(sled.isCustom).toBe(true);
    reload();
    expect(state().sessions.map(x => x.id)).toEqual(['imp-b', 'imp-a']);
    expect(state().sessions[1]).toMatchObject({ title: 'Push', notes: 'felt good', routineId: null, taskId: null, endedAt: at(8) });
    const sets = dbGetWorkoutSets('imp-a');
    expect(sets.map(x => [x.exerciseId === sled.id ? 'sled' : x.exerciseId, x.position, x.setIndex, x.kind])).toEqual([
      ['lib:back-squat', 0, 0, 'working'], ['sled', 1, 0, 'working'], ['sled', 1, 1, 'drop'],
    ]);
    expect(sets.every(x => x.completedAt === at(8))).toBe(true);
    expect(state().setCounts['imp-a']).toBe(3);
  });

  it('adds nothing the second time', () => {
    state().importSessions([planned('imp-a', 7)], creates);
    const again = state().importSessions([planned('imp-a', 7), planned('another-id', 7)], creates);
    expect(again).toEqual({ sessions: 0, sets: 0, created: 0, duplicates: 2 });
    expect(state().sessions).toHaveLength(1);
    expect(state().exercises.filter(e => e.name === 'Sled drag')).toHaveLength(1);
  });

  it('skips a workout that started at the same time under another title', () => {
    state().importSessions([planned('imp-a', 7)], creates);
    const again = state().importSessions([planned('imp-c', 7, { title: 'Renamed since' })], creates);
    expect(again).toMatchObject({ sessions: 0, duplicates: 1 });
  });

  it('does not double the app\'s own export when it is imported back into the same log', () => {
    // A session keeps its milliseconds; the export writes whole seconds.
    const started = new Date(2026, 8, 5, 7, 15, 20, 789);
    const first = ok(state().addFinishedSession({
      title: 'Leg day', startedAt: started.toISOString(), endedAt: new Date(started.getTime() + 3_600_000).toISOString(),
      sets: [
        { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 },
        { exerciseId: 'lib:leg-press', weightKg: 180, reps: 10 },
      ],
    }));
    const second = ok(state().addFinishedSession({
      title: 'Push', startedAt: new Date(2026, 8, 7, 18, 0, 0, 5).toISOString(), endedAt: new Date(2026, 8, 7, 19, 0, 0, 5).toISOString(),
      sets: [{ exerciseId: 'lib:barbell-bench-press', weightKg: 80, reps: 8 }],
    }));
    const csv = workoutExportCsv(
      [first, second].map(({ session }) => ({ session, sets: state().loadSets(session.id) })),
      state().exercises,
      'kg',
    );
    const parsed = parseWorkoutCsv(csv);
    if (!parsed.ok) throw new Error('export did not parse');
    expect(parsed.sessions).toHaveLength(2);
    const resolutions = Object.fromEntries(
      distinctExerciseNames(parsed.sessions).map(n => [n.key, { kind: 'create' as const }]),
    );
    const plan = buildImportPlan(parsed.sessions, resolutions, state().sessions);
    expect(plan.sessions).toHaveLength(0);
    expect(plan.duplicates).toBe(2);
    // And the store's own check, for a plan made before the log had them.
    const fresh = buildImportPlan(parsed.sessions, resolutions, []);
    const creates2 = Object.fromEntries(fresh.createKeys.map(k => [k, { name: k, kind: 'weight_reps' as const, equipment: 'other' as const, primaryMuscles: [] }]));
    expect(state().importSessions(fresh.sessions, creates2)).toEqual({ sessions: 0, sets: 0, created: 0, duplicates: 2 });
    expect(state().sessions).toHaveLength(2);
  });

  it('uses the exercise already holding a name rather than making a second', () => {
    ok(state().addExercise({ name: 'sled DRAG', kind: 'weight_reps', equipment: 'other', primaryMuscles: [] }));
    const result = state().importSessions([planned('imp-a', 7)], creates);
    expect(result.created).toBe(0);
    expect(state().exercises.filter(e => e.name.toLowerCase() === 'sled drag')).toHaveLength(1);
  });

  it('drops a set whose exercise cannot be resolved, and a session left with none', () => {
    const bad = planned('imp-bad', 11, {
      sets: [{ exerciseRef: 'nobody', kind: 'working', weightKg: 1, reps: 1, durationSeconds: null, distanceM: null, rpe: null, note: null, supersetKey: null }],
    });
    const result = state().importSessions([bad, planned('imp-a', 7)], {});
    expect(result.sessions).toBe(1);
    expect(dbGetWorkoutSets('imp-a')).toHaveLength(1);
    expect(state().sessions.map(x => x.id)).toEqual(['imp-a']);
  });
});

describe('history', () => {
  it('lists sessions newest first and loads a finished one\'s sets on demand', () => {
    const older = ok(state().startSession({ title: 'Older', at: new Date(2026, 9, 1, 18) }));
    ok(state().logSet(older.id, { exerciseId: 'lib:back-squat', reps: 5, completedAt: new Date(2026, 9, 1, 18, 5).toISOString() }));
    ok(finish(older.id));
    const newer = ok(state().startSession({ title: 'Newer', at: new Date(2026, 9, 3, 18) }));
    ok(state().logSet(newer.id, { exerciseId: 'lib:leg-press', reps: 10 }));
    ok(state().finishSession(newer.id));
    reload();
    expect(state().sessions.map(s => s.title)).toEqual(['Newer', 'Older']);
    expect(state().setsBySession[older.id]).toBeUndefined();
    expect(state().setCounts[older.id]).toBe(1);
    expect(state().loadSets(older.id)).toHaveLength(1);
    expect(state().exerciseHistory('lib:back-squat')).toHaveLength(1);
  });

  it('reads every done set across sessions, leaving planned ones out', () => {
    const a = ok(state().startSession({ at: new Date(2026, 9, 1, 18) }));
    ok(state().logSet(a.id, { exerciseId: 'lib:back-squat', reps: 5, completedAt: new Date(2026, 9, 1, 18, 5).toISOString() }));
    ok(finish(a.id));
    const b = ok(state().startSession({ at: new Date(2026, 9, 3, 18) }));
    ok(state().logSet(b.id, { exerciseId: 'lib:barbell-bench-press', reps: 8, completedAt: new Date(2026, 9, 3, 18, 5).toISOString() }));
    ok(state().logSet(b.id, { exerciseId: 'lib:barbell-bench-press', reps: 8, completedAt: null }));
    const all = state().allSets();
    expect(all.map(x => x.exerciseId)).toEqual(['lib:back-squat', 'lib:barbell-bench-press']);
    expect(all.every(x => x.completedAt !== null)).toBe(true);
  });

  it('deletes a finished session and its sets', () => {
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: 'lib:back-squat', reps: 5 }));
    ok(finish(s.id));
    state().deleteSession(s.id);
    reload();
    expect(state().sessions).toEqual([]);
    expect(dbGetWorkoutSets(s.id)).toEqual([]);
  });

  it('edits a session, refusing a blank title', () => {
    const s = ok(state().startSession({ title: 'Legs' }));
    expect(ok(state().updateSession(s.id, { title: 'Leg day', effort: 11 }))).toMatchObject({ title: 'Leg day', effort: null });
    expect(state().updateSession(s.id, { title: ' ' })).toBe('blank');
    expect(state().updateSession(s.id, { endedAt: new Date(2000, 0, 1).toISOString() })).toBe('order');
    expect(state().updateSession('nope', {})).toBe('notFound');
  });

  it('counts sessions, routines, programs and custom exercises as content', () => {
    ok(state().startSession());
    ok(state().addRoutine('A'));
    ok(state().addProgram({ name: 'P' }));
    ok(state().addExercise({ name: 'Landmine row', kind: 'weight_reps', equipment: 'barbell', primaryMuscles: ['upper_back'] }));
    expect(workoutContentCount(state())).toBe(4);
  });
});

/**
 * Writing a workout to Apple Health (docs/arch/health-data.md, "The fourth
 * write"): on Save, retracted on delete, rewritten when a written workout's
 * times move, and the pending pass for a workout an agent logged.
 */
describe('Apple Health', () => {
  const at = (h: number, m = 0) => new Date(2026, 9, 5, h, m).toISOString();
  const finishOne = () => {
    const live = ok(state().startSession({ title: 'Upper', at: new Date(2026, 9, 5, 9) }));
    ok(state().logSet(live.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
    return ok(finish(live.id, { endedAt: at(10) }));
  };
  const logged = (extra: Record<string, unknown> = {}) => ok(state().addFinishedSession({
    startedAt: at(7), endedAt: at(8), sets: [{ exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }], ...extra,
  })).session;
  const stampId = (id: string, healthWorkoutId: string) => {
    dbSaveWorkoutSession({ ...dbGetWorkoutSession(id)!, healthWorkoutId });
    reload();
  };

  it('writes a workout once on Save and keeps the id Health gave it', async () => {
    mockWrite.mockResolvedValue(written('HK-1'));
    const done = finishOne();
    expect(mockWrite).toHaveBeenCalledTimes(1);
    expect(mockWrite.mock.calls[0][0]).toMatchObject({ id: done.id, endedAt: at(10) });
    await flush();
    expect(dbGetWorkoutSession(done.id)).toMatchObject({ healthWorkoutId: 'HK-1', healthWritePending: false });
    expect(state().sessions.find(x => x.id === done.id)?.healthWorkoutId).toBe('HK-1');
  });

  // A Finish tapped on the watch and applied with the app in the background.
  it('leaves Save’s write for the next pass in front when told to, while writing is on', () => {
    mockWriteOn.mockReturnValue(true);
    const live = ok(state().startSession({ title: 'Upper', at: new Date(2026, 9, 5, 9) }));
    ok(state().logSet(live.id, { exerciseId: 'lib:back-squat', weightKg: 100, reps: 5 }));
    ok(finish(live.id, { endedAt: at(10), deferHealthWrite: true }));
    expect(mockWrite).not.toHaveBeenCalled();
    expect(dbGetWorkoutSession(live.id)).toMatchObject({ healthWorkoutId: null, healthWritePending: true });
  });

  it('takes the write back out when the workout was deleted before Health answered', async () => {
    let land: (v: unknown) => void = () => {};
    mockWrite.mockReturnValue(new Promise(r => { land = r; }));
    const done = finishOne();
    state().deleteSession(done.id);
    land(written('HK-2'));
    await flush();
    expect(mockRetract).toHaveBeenCalledWith(['HK-2']);
    expect(dbGetWorkoutSession(done.id)).toBeNull();
  });

  it('writes it again when its times moved before Health answered, and drops the first', async () => {
    let land: (v: unknown) => void = () => {};
    mockWrite.mockReturnValueOnce(new Promise(r => { land = r; })).mockResolvedValueOnce(written('HK-4'));
    const done = finishOne();
    ok(state().updateSession(done.id, { endedAt: at(11) }));
    land(written('HK-3'));
    await flush();
    expect(mockRetract).toHaveBeenCalledWith(['HK-3']);
    expect(mockWrite).toHaveBeenLastCalledWith(expect.objectContaining({ endedAt: at(11) }));
    expect(dbGetWorkoutSession(done.id)?.healthWorkoutId).toBe('HK-4');
  });

  it('moves to its own id when another write of the session landed first, and retracts the older one', async () => {
    // Both carry the session's sync identifier, so this one replaced the
    // other in Health; retracting it would leave neither.
    let land: (v: unknown) => void = () => {};
    mockWrite.mockReturnValue(new Promise(r => { land = r; }));
    const done = finishOne();
    stampId(done.id, 'HK-OTHER');
    land(written('HK-13'));
    await flush();
    expect(mockRetract).toHaveBeenCalledWith(['HK-OTHER']);
    expect(mockRetract).not.toHaveBeenCalledWith(['HK-13']);
    expect(dbGetWorkoutSession(done.id)?.healthWorkoutId).toBe('HK-13');
  });

  it('keeps the id it has when the later write saved locked, with no id to move to', async () => {
    let land: (v: unknown) => void = () => {};
    mockWrite.mockReturnValue(new Promise(r => { land = r; }));
    const done = finishOne();
    stampId(done.id, 'HK-OTHER');
    land(written(null));
    await flush();
    expect(mockRetract).not.toHaveBeenCalled();
    expect(dbGetWorkoutSession(done.id)?.healthWorkoutId).toBe('HK-OTHER');
  });

  it('writes nothing for an edit that changes nothing', () => {
    const s = logged();
    const before = state().sessions;
    expect(state().updateSession(s.id, {})).toBe(state().sessions.find(x => x.id === s.id));
    expect(state().updateSession(s.id, { title: s.title, notes: s.notes, startedAt: s.startedAt, endedAt: s.endedAt })).toBe(before.find(x => x.id === s.id));
    expect(state().sessions).toBe(before);
  });

  it('says a refusal once, and again only after a write has landed', async () => {
    useSettingsStore.getState().setHealthWorkoutWriteRefusalSeen(false);
    mockWrite.mockResolvedValue({ outcome: 'refused', workoutId: null, sampleIds: [] });
    finishOne();
    await flush();
    expect(state().pendingHealthWriteRefusal).toBe(true);
    state().setPendingHealthWriteRefusal(false);
    finishOne();
    await flush();
    expect(state().pendingHealthWriteRefusal).toBe(false);
    mockWrite.mockResolvedValue(written('HK-5'));
    finishOne();
    await flush();
    expect(useSettingsStore.getState().healthWorkoutWriteRefusalSeen).toBe(false);
  });

  it('retracts a deleted workout whatever the switches say, and asks nothing of one never written', async () => {
    const plain = logged();
    state().deleteSession(plain.id);
    expect(mockRetract).not.toHaveBeenCalled();
    const inHealth = logged();
    stampId(inHealth.id, 'HK-6');
    state().deleteSession(inHealth.id);
    expect(mockRetract).toHaveBeenCalledWith(['HK-6']);
  });

  it('rewrites a written workout whose times change, while writing is on', async () => {
    mockWriteOn.mockReturnValue(true);
    mockWrite.mockResolvedValue(written('HK-8'));
    const s = logged();
    stampId(s.id, 'HK-7');
    ok(state().updateSession(s.id, { startedAt: at(6, 30) }));
    // Still in Health while the rewrite is on its way, so the page keeps
    // saying so and a second edit is checked against Health's limits.
    expect(dbGetWorkoutSession(s.id)?.healthWorkoutId).toBe('HK-7');
    await flush();
    expect(mockRetract).toHaveBeenCalledWith(['HK-7']);
    expect(mockWrite).toHaveBeenCalledWith(expect.objectContaining({ startedAt: at(6, 30), endedAt: at(8) }));
    expect(dbGetWorkoutSession(s.id)?.healthWorkoutId).toBe('HK-8');
  });

  it('keeps pointing at the old workout when a rewrite is refused and the retract failed', async () => {
    mockWriteOn.mockReturnValue(true);
    mockRetract.mockResolvedValue(false);
    mockWrite.mockResolvedValue({ outcome: 'refused', workoutId: null, sampleIds: [] });
    const s = logged();
    stampId(s.id, 'HK-20');
    ok(state().updateSession(s.id, { endedAt: at(9) }));
    await flush();
    expect(dbGetWorkoutSession(s.id)?.healthWorkoutId).toBe('HK-20');
  });

  it('lets go of the old id when a rewrite is refused after the retract took it out', async () => {
    mockWriteOn.mockReturnValue(true);
    mockWrite.mockResolvedValue({ outcome: 'refused', workoutId: null, sampleIds: [] });
    const s = logged();
    stampId(s.id, 'HK-21');
    ok(state().updateSession(s.id, { endedAt: at(9) }));
    await flush();
    expect(mockRetract).toHaveBeenCalledWith(['HK-21']);
    expect(dbGetWorkoutSession(s.id)?.healthWorkoutId).toBeNull();
  });

  it('rewrites again for a second retime while the first is on its way, and ends on one id', async () => {
    mockWriteOn.mockReturnValue(true);
    let land: (v: unknown) => void = () => {};
    mockWrite.mockReturnValueOnce(new Promise(r => { land = r; })).mockResolvedValue(written('HK-23'));
    const s = logged();
    stampId(s.id, 'HK-22');
    ok(state().updateSession(s.id, { endedAt: at(9) }));
    await flush();
    ok(state().updateSession(s.id, { endedAt: at(9, 30) }));
    await flush();
    land(written('HK-STALE'));
    await flush();
    await flush();
    expect(mockWrite).toHaveBeenLastCalledWith(expect.objectContaining({ endedAt: at(9, 30) }));
    expect(mockRetract).toHaveBeenCalledWith(['HK-STALE']);
    expect(dbGetWorkoutSession(s.id)?.healthWorkoutId).toBe('HK-23');
  });

  it('leaves Health alone for an edit with writing off, one that keeps the times, and one never written', async () => {
    const s = logged();
    stampId(s.id, 'HK-9');
    ok(state().updateSession(s.id, { endedAt: at(9) }));
    mockWriteOn.mockReturnValue(true);
    ok(state().updateSession(s.id, { notes: 'Heavy', effort: 8 }));
    ok(state().replaceSets(s.id, [{ exerciseId: 'lib:front-squat', weightKg: 80, reps: 3 }]));
    const never = logged();
    ok(state().updateSession(never.id, { endedAt: at(9) }));
    await flush();
    expect(mockRetract).not.toHaveBeenCalled();
    expect(mockWrite).not.toHaveBeenCalled();
    expect(dbGetWorkoutSession(s.id)?.healthWorkoutId).toBe('HK-9');
  });

  it('never writes an imported workout', () => {
    state().importSessions([{
      id: 'imp-h', title: 'Push', startedAt: at(7), startPrecisionMs: 1000, endedAt: at(8), notes: '',
      sets: [{ exerciseRef: 'lib:back-squat', kind: 'working', weightKg: 100, reps: 5, durationSeconds: null, distanceM: null, rpe: null, note: null, supersetKey: null }],
    }], {});
    expect(mockWrite).not.toHaveBeenCalled();
    expect(dbGetWorkoutSession('imp-h')).toMatchObject({ healthWorkoutId: null, healthWritePending: false });
  });

  describe('a workout an agent logged', () => {
    const recent = () => {
      const end = new Date(Date.now() - 3_600_000);
      return logged({ startedAt: new Date(end.getTime() - 3_600_000).toISOString(), endedAt: end.toISOString(), healthWritePending: true });
    };

    it('is written by the pending pass, which keeps the id and clears the flag', async () => {
      const s = recent();
      expect(s.healthWritePending).toBe(true);
      mockWrite.mockResolvedValue(written('HK-10'));
      await state().writePendingHealthSessions();
      expect(dbGetWorkoutSession(s.id)).toMatchObject({ healthWorkoutId: 'HK-10', healthWritePending: false });
    });

    it('stays flagged while writing is off or refused, so a later pass can send it', async () => {
      const s = recent();
      for (const outcome of ['off', 'unavailable', 'refused']) {
        mockWrite.mockResolvedValue({ outcome, workoutId: null, sampleIds: [] });
        await state().writePendingHealthSessions();
        expect(dbGetWorkoutSession(s.id)?.healthWritePending).toBe(true);
      }
    });

    it('is dropped unwritten once it ended over a week ago', async () => {
      const old = logged({ healthWritePending: true });
      await state().writePendingHealthSessions();
      expect(mockWrite).not.toHaveBeenCalled();
      expect(dbGetWorkoutSession(old.id)?.healthWritePending).toBe(false);
    });

    it('waits, still flagged, while it has no length, and is written once one is added', async () => {
      const end = new Date(Date.now() - 3_600_000).toISOString();
      const s = logged({ startedAt: end, endedAt: end, healthWritePending: true });
      await state().writePendingHealthSessions();
      expect(mockWrite).not.toHaveBeenCalled();
      expect(dbGetWorkoutSession(s.id)?.healthWritePending).toBe(true);
      ok(state().updateSession(s.id, { endedAt: new Date(Date.now() - 600_000).toISOString() }));
      mockWrite.mockResolvedValue(written('HK-12'));
      await state().writePendingHealthSessions();
      expect(mockWrite).toHaveBeenCalledTimes(1);
      expect(dbGetWorkoutSession(s.id)).toMatchObject({ healthWorkoutId: 'HK-12', healthWritePending: false });
    });

    it('keeps the flag when the writer calls the span unwritable', async () => {
      const s = recent();
      mockWrite.mockResolvedValue({ outcome: 'notWritable', workoutId: null, sampleIds: [] });
      await state().writePendingHealthSessions();
      expect(dbGetWorkoutSession(s.id)?.healthWritePending).toBe(true);
    });

    it('is written once when two passes overlap', async () => {
      recent();
      mockWrite.mockResolvedValue(written('HK-11'));
      await Promise.all([state().writePendingHealthSessions(), state().writePendingHealthSessions()]);
      expect(mockWrite).toHaveBeenCalledTimes(1);
    });

    it('skips a row further down the list that was deleted or written while an earlier one was on its way', async () => {
      // Started an hour apart, so the list (oldest first) has them in this order.
      const startedHoursAgo = (h: number) => logged({
        startedAt: new Date(Date.now() - h * 3_600_000).toISOString(),
        endedAt: new Date(Date.now() - (h - 0.5) * 3_600_000).toISOString(),
        healthWritePending: true,
      });
      const first = startedHoursAgo(4);
      const second = startedHoursAgo(3);
      const third = startedHoursAgo(2);
      // The first write's round trip: meanwhile the second is deleted and
      // the third written by another pass.
      mockWrite.mockImplementationOnce(async () => {
        state().deleteSession(second.id);
        dbSaveWorkoutSession({ ...dbGetWorkoutSession(third.id)!, healthWorkoutId: 'HK-ELSEWHERE', healthWritePending: false });
        return written('HK-FIRST');
      });
      await state().writePendingHealthSessions();
      expect(mockWrite).toHaveBeenCalledTimes(1);
      expect(mockWrite.mock.calls[0][0]).toMatchObject({ id: first.id });
      expect(dbGetWorkoutSession(third.id)).toMatchObject({ healthWorkoutId: 'HK-ELSEWHERE', healthWritePending: false });
    });
  });
});

// Phase 9: the Apple Watch measures a workout and saves it itself, with its
// heart rate and energy; the phone never leaves a second copy in Health.
describe('a workout the Apple Watch measured', () => {
  // A live session on the phone, started an hour ago, with one set done.
  const going = () => {
    const live = ok(state().startSession({ title: 'Push A', at: new Date(Date.now() - 3_600_000) }));
    ok(state().logSet(live.id, { exerciseId: 'lib:barbell-bench-press', weightKg: 80, reps: 8 }));
    return live;
  };
  const row = (id: string) => dbGetWorkoutSession(id)!;
  const endedAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  beforeEach(() => mockWriteOn.mockReturnValue(true));

  it('holds Save’s write back while the watch measures it, and writes nothing yet', async () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    expect(row(live.id).measuredOnWatch).toBe(true);
    ok(finish(live.id, { endedAt: endedAgo(1) }));
    expect(mockWrite).not.toHaveBeenCalled();
    expect(row(live.id)).toMatchObject({ healthWorkoutId: null, healthWritePending: true, measuredOnWatch: true });
    // The pending pass waits for the watch's copy.
    await state().writePendingHealthSessions();
    expect(mockWrite).not.toHaveBeenCalled();
  });

  it('takes the watch’s workout when it arrives, and the pending pass then has nothing to write', async () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    ok(finish(live.id, { endedAt: endedAgo(1) }));
    state().recordWatchHealthWorkout(live.id, 'HK-WATCH');
    expect(row(live.id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', healthWritePending: false, measuredOnWatch: true });
    await state().writePendingHealthSessions();
    expect(mockWrite).not.toHaveBeenCalled();
    expect(mockRetract).not.toHaveBeenCalled();
  });

  it('writes the phone’s own once the watch has been silent past the wait, and the watch’s still takes over later', async () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    ok(finish(live.id, { endedAt: endedAgo(WATCH_WORKOUT_WAIT_MINUTES + 1) }));
    mockWrite.mockResolvedValue(written('HK-PHONE'));
    await state().writePendingHealthSessions();
    await flush();
    expect(row(live.id)).toMatchObject({ healthWorkoutId: 'HK-PHONE', healthWritePending: false, measuredOnWatch: false });
    // The watch comes back in reach with its own: that one is kept, with the
    // heart rate, and the phone takes its copy back out.
    state().recordWatchHealthWorkout(live.id, 'HK-WATCH');
    expect(mockRetract).toHaveBeenCalledWith(['HK-PHONE']);
    expect(row(live.id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true });
  });

  it('retracts the phone’s write when it lands after the watch’s arrived', async () => {
    let land: (v: unknown) => void = () => {};
    mockWrite.mockReturnValue(new Promise(r => { land = r; }));
    const live = going();
    // Finished before the watch said it was measuring, so the phone wrote.
    ok(finish(live.id, { endedAt: endedAgo(1) }));
    state().markWatchMeasuring(live.id, true);
    state().recordWatchHealthWorkout(live.id, 'HK-WATCH');
    land(written('HK-PHONE'));
    await flush();
    expect(mockRetract).toHaveBeenCalledWith(['HK-PHONE']);
    expect(row(live.id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true });
  });

  it('writes nothing on Save when the watch’s workout arrived before the finish did', () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    state().recordWatchHealthWorkout(live.id, 'HK-WATCH');
    ok(finish(live.id, { endedAt: endedAgo(0) }));
    expect(mockWrite).not.toHaveBeenCalled();
    expect(row(live.id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', healthWritePending: false });
  });

  it('asks the watch to retract a workout whose session is gone, and a second one for the same session', () => {
    state().recordWatchHealthWorkout('deleted-meanwhile', 'HK-ORPHAN');
    expect(mockWatchRetract).toHaveBeenCalledWith(['HK-ORPHAN']);
    const live = going();
    state().recordWatchHealthWorkout(live.id, 'HK-1');
    state().recordWatchHealthWorkout(live.id, 'HK-1');
    state().recordWatchHealthWorkout(live.id, 'HK-2');
    expect(mockWatchRetract).toHaveBeenLastCalledWith(['HK-2']);
    expect(row(live.id).healthWorkoutId).toBe('HK-1');
  });

  it('leaves the phone’s copy alone when the watch only says it is measuring, and lets the watch’s take over later', () => {
    const s = ok(state().addFinishedSession({ startedAt: endedAgo(60), endedAt: endedAgo(5), sets: [{ exerciseId: 'lib:back-squat', reps: 5 }] })).session;
    dbSaveWorkoutSession({ ...row(s.id), healthWorkoutId: 'HK-PHONE' });
    reload();
    state().markWatchMeasuring(s.id, true);
    expect(row(s.id)).toMatchObject({ healthWorkoutId: 'HK-PHONE', measuredOnWatch: false });
    expect(mockRetract).not.toHaveBeenCalled();
    // The watch's arrives at the row's own times: it takes over, with the
    // heart rate, and the phone's copy comes out through the phone's bridge.
    const span = { start: row(s.id).startedAt, end: row(s.id).endedAt! };
    state().recordWatchHealthWorkout(s.id, 'HK-WATCH', span);
    expect(mockRetract).toHaveBeenCalledWith(['HK-PHONE']);
    expect(mockWatchRetract).not.toHaveBeenCalled();
    expect(row(s.id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true, healthWritePending: false });
  });

  it('lets the phone write as Save would once the watch stops without saving', () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    ok(finish(live.id, { endedAt: endedAgo(1) }));
    state().markWatchMeasuring(live.id, false);
    expect(row(live.id)).toMatchObject({ measuredOnWatch: false, healthWritePending: true });
  });

  it('asks the watch, never the phone’s bridge, to retract what the watch saved when the workout is deleted', () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    state().recordWatchHealthWorkout(live.id, 'HK-WATCH');
    state().deleteSession(live.id);
    expect(mockWatchRetract).toHaveBeenCalledWith(['HK-WATCH']);
    expect(mockRetract).not.toHaveBeenCalled();
  });

  it('tells the watch to throw its measurement away when the workout is deleted before it saved', () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    state().deleteSession(live.id);
    expect(mockWatchDrop).toHaveBeenCalledWith(live.id);
    expect(mockWatchRetract).not.toHaveBeenCalled();
  });

  it('rewrites a retimed watch workout as the phone’s own, and asks the watch to retract its copy only once that lands', async () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    ok(finish(live.id, { endedAt: endedAgo(10) }));
    state().recordWatchHealthWorkout(live.id, 'HK-WATCH');
    let land: (v: unknown) => void = () => {};
    mockWrite.mockReturnValue(new Promise(r => { land = r; }));
    ok(state().updateSession(live.id, { endedAt: endedAgo(5) }));
    await flush();
    // Nothing retracted up front: Health holds the watch's until the phone's is in.
    expect(mockWrite).toHaveBeenCalledTimes(1);
    expect(mockWatchRetract).not.toHaveBeenCalled();
    expect(row(live.id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true });
    land(written('HK-PHONE'));
    await flush();
    expect(mockWatchRetract).toHaveBeenCalledWith(['HK-WATCH']);
    expect(mockRetract).not.toHaveBeenCalled();
    expect(row(live.id)).toMatchObject({ healthWorkoutId: 'HK-PHONE', measuredOnWatch: false });
  });

  it('keeps the watch’s copy when Health refuses a retime’s rewrite, so Health is never left with neither', async () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    ok(finish(live.id, { endedAt: endedAgo(10) }));
    state().recordWatchHealthWorkout(live.id, 'HK-WATCH');
    mockWrite.mockResolvedValue({ outcome: 'refused', workoutId: null, sampleIds: [] });
    const movedTo = endedAgo(5);
    ok(state().updateSession(live.id, { endedAt: movedTo }));
    await flush();
    expect(mockWatchRetract).not.toHaveBeenCalled();
    expect(mockRetract).not.toHaveBeenCalled();
    expect(row(live.id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true, endedAt: movedTo });
  });

  it('still asks the watch to retract its copy when the rewrite was saved with the phone locked', async () => {
    const live = going();
    state().markWatchMeasuring(live.id, true);
    ok(finish(live.id, { endedAt: endedAgo(10) }));
    state().recordWatchHealthWorkout(live.id, 'HK-WATCH');
    mockWrite.mockResolvedValue(written(null));
    ok(state().updateSession(live.id, { endedAt: endedAgo(5) }));
    await flush();
    // The phone's copy is in Health with no id to keep; the watch's goes, so
    // there is one copy, not two.
    expect(mockWatchRetract).toHaveBeenCalledWith(['HK-WATCH']);
    expect(row(live.id)).toMatchObject({ healthWorkoutId: null, measuredOnWatch: false, healthWritePending: false });
  });

  describe('retimed while the phone waited for the watch’s copy', () => {
    // Finished ten minutes ago with the watch measuring; the watch saves at
    // those times, and the person moves the end to five minutes ago first.
    const retimedWhileWaiting = () => {
      const live = going();
      state().markWatchMeasuring(live.id, true);
      ok(finish(live.id, { endedAt: endedAgo(10) }));
      const savedAt = { start: row(live.id).startedAt, end: row(live.id).endedAt! };
      const movedTo = endedAgo(5);
      ok(state().updateSession(live.id, { endedAt: movedTo }));
      expect(mockWrite).not.toHaveBeenCalled();
      return { id: live.id, savedAt, movedTo };
    };

    it('writes the phone’s own at the row’s times, and has the watch retract its copy once that lands', async () => {
      const { id, savedAt, movedTo } = retimedWhileWaiting();
      mockWrite.mockResolvedValue(written('HK-PHONE'));
      state().recordWatchHealthWorkout(id, 'HK-WATCH', savedAt);
      expect(mockWrite).toHaveBeenCalledTimes(1);
      expect(mockWrite.mock.calls[0][0]).toMatchObject({ id, endedAt: movedTo });
      await flush();
      expect(mockWatchRetract).toHaveBeenCalledWith(['HK-WATCH']);
      expect(mockRetract).not.toHaveBeenCalled();
      expect(row(id)).toMatchObject({ healthWorkoutId: 'HK-PHONE', measuredOnWatch: false, healthWritePending: false });
    });

    it('keeps the watch’s copy, at its old times, when Health refuses the phone’s', async () => {
      const { id, savedAt } = retimedWhileWaiting();
      mockWrite.mockResolvedValue({ outcome: 'refused', workoutId: null, sampleIds: [] });
      state().recordWatchHealthWorkout(id, 'HK-WATCH', savedAt);
      await flush();
      expect(mockWrite).toHaveBeenCalledTimes(1);
      expect(mockWatchRetract).not.toHaveBeenCalled();
      expect(row(id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true });
    });

    it('keeps the watch’s copy and writes nothing once writing is off, as a retime would', async () => {
      const { id, savedAt } = retimedWhileWaiting();
      mockWriteOn.mockReturnValue(false);
      state().recordWatchHealthWorkout(id, 'HK-WATCH', savedAt);
      await flush();
      expect(mockWrite).not.toHaveBeenCalled();
      expect(mockWatchRetract).not.toHaveBeenCalled();
      expect(row(id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true });
    });

    it('keeps a copy the phone already wrote at the new times, and has the watch retract its out-of-date one', () => {
      const { id, savedAt } = retimedWhileWaiting();
      dbSaveWorkoutSession({ ...row(id), healthWorkoutId: 'HK-PHONE', measuredOnWatch: false });
      reload();
      state().recordWatchHealthWorkout(id, 'HK-WATCH', savedAt);
      expect(mockWatchRetract).toHaveBeenCalledWith(['HK-WATCH']);
      expect(mockRetract).not.toHaveBeenCalled();
      expect(mockWrite).not.toHaveBeenCalled();
      expect(row(id)).toMatchObject({ healthWorkoutId: 'HK-PHONE', measuredOnWatch: false });
    });

    it('takes a copy saved at the row’s own times as it is', () => {
      const live = going();
      state().markWatchMeasuring(live.id, true);
      ok(finish(live.id, { endedAt: endedAgo(10) }));
      state().recordWatchHealthWorkout(live.id, 'HK-WATCH', { start: row(live.id).startedAt, end: row(live.id).endedAt! });
      expect(mockWrite).not.toHaveBeenCalled();
      expect(mockWatchRetract).not.toHaveBeenCalled();
      expect(row(live.id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true });
    });
  });

  describe('a copy whose end is a little off the row’s', () => {
    // Finished ten minutes ago with the watch measuring. The watch's copy
    // starts when the row does and ends `offMs` from it.
    const finishedWithWatch = () => {
      const live = going();
      state().markWatchMeasuring(live.id, true);
      ok(finish(live.id, { endedAt: endedAgo(10) }));
      return live.id;
    };
    const copy = (id: string, offMs: number, startOffMs = 0) => ({
      start: new Date(Date.parse(row(id).startedAt) + startOffMs).toISOString(),
      end: new Date(Date.parse(row(id).endedAt!) + offMs).toISOString(),
    });

    it('keeps the watch’s copy, heart rate and all, when a Finish tapped on both devices left the end within the bound', async () => {
      const id = finishedWithWatch();
      const endedAt = row(id).endedAt;
      state().recordWatchHealthWorkout(id, 'HK-WATCH', copy(id, 90_000));
      await flush();
      expect(mockWrite).not.toHaveBeenCalled();
      expect(mockWatchRetract).not.toHaveBeenCalled();
      expect(mockRetract).not.toHaveBeenCalled();
      // The row keeps its own end; nothing is rewritten.
      expect(row(id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true, healthWritePending: false, endedAt, timesEdited: false });
    });

    it('lets that copy take over from one the phone wrote meanwhile', () => {
      const id = finishedWithWatch();
      dbSaveWorkoutSession({ ...row(id), healthWorkoutId: 'HK-PHONE', measuredOnWatch: false, healthWritePending: false });
      reload();
      state().recordWatchHealthWorkout(id, 'HK-WATCH', copy(id, -60_000));
      expect(mockRetract).toHaveBeenCalledWith(['HK-PHONE']);
      expect(mockWatchRetract).not.toHaveBeenCalled();
      expect(row(id)).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true });
    });

    it('rewrites it as now when the end is further off than the bound', async () => {
      const id = finishedWithWatch();
      mockWrite.mockResolvedValue(written('HK-PHONE'));
      state().recordWatchHealthWorkout(id, 'HK-WATCH', copy(id, WATCH_FINISH_SKEW_MS + 60_000));
      expect(mockWrite).toHaveBeenCalledTimes(1);
      await flush();
      expect(mockWatchRetract).toHaveBeenCalledWith(['HK-WATCH']);
      expect(row(id)).toMatchObject({ healthWorkoutId: 'HK-PHONE', measuredOnWatch: false });
    });

    it('rewrites it as now when the person moved the times, however little', async () => {
      const id = finishedWithWatch();
      // The watch saved at the end the phone first had; the person then
      // moved it a minute, which is within the bound but is an edit.
      const savedAt = copy(id, 0);
      ok(state().updateSession(id, { endedAt: new Date(Date.parse(row(id).endedAt!) + 60_000).toISOString() }));
      expect(row(id).timesEdited).toBe(true);
      mockWrite.mockResolvedValue(written('HK-PHONE'));
      state().recordWatchHealthWorkout(id, 'HK-WATCH', savedAt);
      expect(mockWrite).toHaveBeenCalledTimes(1);
      await flush();
      expect(mockWatchRetract).toHaveBeenCalledWith(['HK-WATCH']);
      expect(row(id)).toMatchObject({ healthWorkoutId: 'HK-PHONE', measuredOnWatch: false });
    });

    it('rewrites it as now when the start differs, whatever the end', async () => {
      const id = finishedWithWatch();
      mockWrite.mockResolvedValue(written('HK-PHONE'));
      state().recordWatchHealthWorkout(id, 'HK-WATCH', copy(id, 0, -60_000));
      expect(mockWrite).toHaveBeenCalledTimes(1);
      await flush();
      expect(mockWatchRetract).toHaveBeenCalledWith(['HK-WATCH']);
      expect(row(id)).toMatchObject({ healthWorkoutId: 'HK-PHONE', measuredOnWatch: false });
    });
  });

  it('records that the times were edited only when an edit moves them', () => {
    const live = going();
    ok(finish(live.id, { endedAt: endedAgo(10) }));
    // Finishing writes the first end through the same action, and isn't an edit.
    expect(row(live.id).timesEdited).toBe(false);
    ok(state().updateSession(live.id, { title: 'Push B', notes: 'Felt strong' }));
    ok(state().updateSession(live.id, { endedAt: row(live.id).endedAt }));
    expect(row(live.id).timesEdited).toBe(false);
    ok(state().updateSession(live.id, { startedAt: new Date(Date.parse(row(live.id).startedAt) - 60_000).toISOString() }));
    expect(row(live.id).timesEdited).toBe(true);
    // Never cleared by a later edit that leaves the times alone.
    ok(state().updateSession(live.id, { title: 'Push C' }));
    expect(row(live.id).timesEdited).toBe(true);
  });
});

describe('a workout the Apple Watch ran on its own', () => {
  const squat = 'lib:back-squat';
  const at = (h: number, m = 0, day = 18) => new Date(2026, 9, day, h, m).toISOString();
  const watchWorkout = (extra: Partial<WatchSessionInput> = {}): WatchSessionInput => ({
    id: 'WATCH-1',
    routineId: 'r-gone',
    programId: null,
    taskId: null,
    title: ' Legs ',
    startedAt: at(6, 0),
    endedAt: at(6, 50),
    sets: [
      { id: 'WS-2', exerciseId: squat, position: 0, setIndex: 2, kind: 'working', weightKg: 100, reps: 5, durationSeconds: null, distanceM: null, completedAt: at(6, 20), note: ' Knees in ', supersetKey: 'ss-1' },
      { id: 'WS-1', exerciseId: squat, position: 0, setIndex: 0, kind: 'warmup', weightKg: 60, reps: 5, durationSeconds: null, distanceM: null, completedAt: at(6, 10), note: null, supersetKey: null },
    ],
    ...extra,
  });
  const NOW = new Date(2026, 9, 18, 8, 0);

  beforeEach(() => {
    mockRawDb.exec(`DELETE FROM settings WHERE key = 'watchWorkoutClashes'`);
    useWatchClashStore.getState().reload();
  });

  it('writes it with the watch’s ids and stamps, finished, sets renumbered', () => {
    const result = ok(state().addWatchSession(watchWorkout(), { now: NOW }));
    expect(result.duplicate).toBe(false);
    expect(result.session).toMatchObject({
      id: 'WATCH-1', title: 'Legs', routineId: 'r-gone', startedAt: at(6, 0), endedAt: at(6, 50), healthWritePending: false,
    });
    reload();
    expect(state().sessions.map(x => x.id)).toEqual(['WATCH-1']);
    expect(dbGetWorkoutSets('WATCH-1').map(x => [x.id, x.setIndex, x.kind, x.weightKg, x.completedAt, x.note, x.supersetKey])).toEqual([
      ['WS-1', 0, 'warmup', 60, at(6, 10), null, null],
      ['WS-2', 1, 'working', 100, at(6, 20), 'Knees in', 'ss-1'],
    ]);
  });

  it('writes a workout delivered twice once', () => {
    ok(state().addWatchSession(watchWorkout(), { now: NOW }));
    const again = ok(state().addWatchSession(watchWorkout({ title: 'Changed' }), { now: NOW }));
    expect(again.duplicate).toBe(true);
    expect(again.session.title).toBe('Legs');
    expect(dbGetWorkoutSets('WATCH-1')).toHaveLength(2);
    expect(mockWrite).toHaveBeenCalledTimes(1);
  });

  it('refuses one with no sets, and keeps one whose watch clock put the end first', () => {
    expect(state().addWatchSession(watchWorkout({ sets: [] }), { now: NOW })).toBe('empty');
    const backwards = ok(state().addWatchSession(watchWorkout({ endedAt: at(5, 0) }), { now: NOW }));
    expect(backwards.session.endedAt).toBe(at(6, 0));
  });

  it('writes it to Health under Save’s switches', () => {
    const result = ok(state().addWatchSession(watchWorkout(), { now: NOW }));
    expect(mockWrite).toHaveBeenCalledWith(result.session);
  });

  it('keeps what the watch saved to Health itself, a locked save included, and writes nothing of its own', () => {
    mockWriteOn.mockReturnValue(true);
    const saved = ok(state().addWatchSession(watchWorkout({ health: { workoutId: 'HK-WATCH' } }), { now: NOW }));
    expect(saved.session).toMatchObject({ healthWorkoutId: 'HK-WATCH', measuredOnWatch: true, healthWritePending: false });
    const locked = ok(state().addWatchSession(watchWorkout({ id: 'WATCH-2', health: { workoutId: null } }), { now: NOW }));
    expect(locked.session).toMatchObject({ healthWorkoutId: null, measuredOnWatch: true, healthWritePending: false });
    expect(mockWrite).not.toHaveBeenCalled();
  });

  it('leaves one that arrives more than a week late out of Health, in front as in the background', () => {
    const late = new Date(2026, 9, 26, 8, 0);
    mockWriteOn.mockReturnValue(true);
    ok(state().addWatchSession(watchWorkout(), { now: late }));
    ok(state().addWatchSession(watchWorkout({ id: 'WATCH-2' }), { now: late, deferHealthWrite: true }));
    expect(mockWrite).not.toHaveBeenCalled();
    expect(dbGetWorkoutSession('WATCH-2')?.healthWritePending).toBe(false);
    // Six days is still written.
    ok(state().addWatchSession(watchWorkout({ id: 'WATCH-3' }), { now: new Date(2026, 9, 24, 6, 0) }));
    expect(mockWrite).toHaveBeenCalledTimes(1);
  });

  // Applied in the background, where the time borrowed ends before Health may
  // answer: the write waits for the next pass in front, as an agent's does.
  it('leaves the write pending in the background while writing is on, and not otherwise', () => {
    mockWriteOn.mockReturnValue(true);
    ok(state().addWatchSession(watchWorkout(), { now: NOW, deferHealthWrite: true }));
    expect(mockWrite).not.toHaveBeenCalled();
    expect(dbGetWorkoutSession('WATCH-1')?.healthWritePending).toBe(true);
    mockWriteOn.mockReturnValue(false);
    ok(state().addWatchSession(watchWorkout({ id: 'WATCH-2' }), { now: NOW, deferHealthWrite: true }));
    expect(dbGetWorkoutSession('WATCH-2')?.healthWritePending).toBe(false);
  });

  it('completes its task at the time it ended, as finishing would', () => {
    mockTasks = [task('lift')];
    ok(state().addWatchSession(watchWorkout({ taskId: 'lift' }), { now: NOW }));
    expect(mockCompleteTask).toHaveBeenCalledWith('lift', { completedAt: at(6, 50) });
  });

  it('logs a target’s unit only when the workout ended today', () => {
    mockTasks = [task('three-a-week', { targetCount: 3 })];
    ok(state().addWatchSession(watchWorkout({ taskId: 'three-a-week' }), { now: NOW }));
    expect(mockLogQuotaUnit).toHaveBeenCalledWith('three-a-week');
    mockLogQuotaUnit.mockClear();
    ok(state().addWatchSession(watchWorkout({ id: 'WATCH-OLD', taskId: 'three-a-week', startedAt: at(6, 0, 15), endedAt: at(6, 50, 15) }), { now: NOW }));
    expect(mockLogQuotaUnit).not.toHaveBeenCalled();
  });

  it('logs the rotation member whose routine it ran, only when the workout ended today', () => {
    const r = ok(state().addRoutine('Cardio A'));
    const members = [{ id: 'cardio', title: 'Cardio', linkUrl: null, workoutRoutineId: r.id }, { id: 'rest', title: 'Rest day', linkUrl: null }];
    mockTasks = [task('rot', { rotationEnabled: true, rotationItems: members, recurrenceType: 'weekly', recurrenceInterval: 1 })];
    ok(state().addWatchSession(watchWorkout({ taskId: 'rot', routineId: r.id }), { now: NOW }));
    expect(mockLogRotationUnit).toHaveBeenCalledWith('rot', 'cardio');
    mockLogRotationUnit.mockClear();
    ok(state().addWatchSession(watchWorkout({ id: 'WATCH-OLD', taskId: 'rot', routineId: r.id, startedAt: at(6, 0, 15), endedAt: at(6, 50, 15) }), { now: NOW }));
    expect(mockLogRotationUnit).not.toHaveBeenCalled();
  });

  it('leaves a task already done, or one that asks a question, alone', () => {
    mockTasks = [task('done', {}, { completed: true, completedAt: at(7) }), task('asks', { deliverableKind: 'text' })];
    ok(state().addWatchSession(watchWorkout({ taskId: 'done' }), { now: NOW }));
    ok(state().addWatchSession(watchWorkout({ id: 'WATCH-2', taskId: 'asks' }), { now: NOW }));
    expect(mockCompleteTask).not.toHaveBeenCalled();
    expect(mockLogQuotaUnit).not.toHaveBeenCalled();
  });

  it('keeps both when it overlaps a workout the phone logged, and records the pair once', () => {
    const phone = ok(state().addFinishedSession({
      startedAt: at(6, 30), endedAt: at(7, 10), sets: [{ exerciseId: squat, weightKg: 90, reps: 5 }],
    })).session;
    ok(state().addFinishedSession({ startedAt: at(9), endedAt: at(10), sets: [{ exerciseId: squat, weightKg: 90, reps: 5 }] }));
    const result = ok(state().addWatchSession(watchWorkout(), { now: NOW }));
    expect(result.clashesWith).toEqual([phone.id]);
    expect(state().sessions).toHaveLength(3);
    expect(useWatchClashStore.getState().pending).toEqual([{ watchSessionId: 'WATCH-1', otherSessionId: phone.id }]);
    ok(state().addWatchSession(watchWorkout(), { now: NOW }));
    useWatchClashStore.getState().reload();
    expect(useWatchClashStore.getState().pending).toHaveLength(1);
  });

  it('counts a workout still going on the phone as overlapping', () => {
    const going = ok(state().startSession({ at: new Date(2026, 9, 18, 6, 40) }));
    expect(ok(state().addWatchSession(watchWorkout(), { now: NOW })).clashesWith).toEqual([going.id]);
  });
});

describe('routine and program history', () => {
  const squat = 'lib:back-squat';
  const bench = 'lib:barbell-bench-press';
  const work = (exerciseId: string, sets = 3) => ({
    exerciseId, supersetKey: null, restSeconds: null, progression: null,
    targets: Array.from({ length: sets }, () => ({ kind: 'working' as const, repsMin: 5, repsMax: 5 })),
  });
  const versionsOf = (routineId: string) => state().routineVersions.filter(v => v.routineId === routineId);
  const train = (routineId: string, extra: { routineVersionId?: string } = {}) => {
    const s = ok(state().startSession({ routineId, ...extra }));
    ok(finish(s.id));
    return state().sessions.find(x => x.id === s.id)!;
  };

  it('writes a first version with a new routine, and stamps a workout with the version it was done on', () => {
    const r = ok(state().addRoutine('Day One', [work(squat)]));
    expect(versionsOf(r.id)).toHaveLength(1);
    expect(versionsOf(r.id)[0]).toMatchObject({ id: r.currentVersionId, source: 'created', items: r.items });
    expect(train(r.id).routineVersionId).toBe(r.currentVersionId);
    reload();
    expect(state().routineVersions).toHaveLength(1);
  });

  it('amends the current version until it has been trained on, then starts a new one', () => {
    const r = ok(state().addRoutine('Day One', [work(squat)]));
    ok(state().updateRoutine(r.id, { items: [work(squat, 4)] }));
    expect(versionsOf(r.id)).toHaveLength(1);
    expect(versionsOf(r.id)[0].items[0].targets).toHaveLength(4);
    expect(state().routineVersionTrained(r.id)).toBe(false);

    train(r.id);
    expect(state().routineVersionTrained(r.id)).toBe(true);
    const next = ok(state().updateRoutine(r.id, { items: [work(squat, 5)] }));
    expect(versionsOf(r.id)).toHaveLength(2);
    expect(next.currentVersionId).toBe(versionsOf(r.id)[1].id);
    expect(versionsOf(r.id)[0].items[0].targets).toHaveLength(4);
  });

  it('does what the person chose when asked', () => {
    const r = ok(state().addRoutine('Day One', [work(squat)]));
    train(r.id);
    ok(state().updateRoutine(r.id, { items: [work(squat, 4)] }, { version: 'amend' }));
    expect(versionsOf(r.id)).toHaveLength(1);
    ok(state().updateRoutine(r.id, { notes: 'Seat 4' }, { version: 'new', source: 'restore' }));
    expect(versionsOf(r.id).map(v => v.source)).toEqual(['created', 'restore']);
    expect(versionsOf(r.id)[1].notes).toBe('Seat 4');
  });

  it('keeps no version for a rename, archiving or grouping, beyond the current one taking the name', () => {
    const r = ok(state().addRoutine('Day One', [work(squat)]));
    train(r.id);
    ok(state().updateRoutine(r.id, { name: 'Day 1', archived: true, groupName: 'Gym' }));
    expect(versionsOf(r.id)).toHaveLength(1);
    expect(versionsOf(r.id)[0].name).toBe('Day 1');
  });

  it('writes the implicit first version of a routine saved before versions were kept, from its old plan', () => {
    const r = ok(state().addRoutine('Day One', [work(squat)]));
    // As an older build left it: no version, and the routine naming none.
    mockRawDb.exec('DELETE FROM workout_routine_versions');
    mockRawDb.exec('UPDATE workout_routines SET current_version_id = NULL');
    reload();
    const legacy = train(r.id);
    expect(state().routineVersions).toHaveLength(0);
    ok(state().updateRoutine(r.id, { items: [work(squat, 5)] }));
    const [first, second] = versionsOf(r.id);
    expect(first).toMatchObject({ id: legacy.routineVersionId, source: 'initial' });
    expect(first.items[0].targets).toHaveLength(3);
    expect(second.items[0].targets).toHaveLength(5);
  });

  it('starts a workout from an old version, laying out that version\'s sets', () => {
    const r = ok(state().addRoutine('Day One', [work(squat, 2)]));
    const v1 = r.currentVersionId!;
    train(r.id);
    ok(state().updateRoutine(r.id, { items: [work(bench, 4)] }));
    const s = ok(state().startSession({ routineId: r.id, routineVersionId: v1 }));
    expect(s.routineVersionId).toBe(v1);
    expect(dbGetWorkoutSets(s.id).map(x => x.exerciseId)).toEqual([squat, squat]);
  });

  it('copies a version into a routine of its own', () => {
    const r = ok(state().addRoutine('Day One', [work(squat)]));
    ok(state().updateRoutine(r.id, { notes: 'Old notes', groupName: 'Gym' }));
    train(r.id);
    ok(state().updateRoutine(r.id, { items: [work(bench)] }));
    const copy = ok(state().copyRoutineVersion(versionsOf(r.id)[0].id));
    expect(copy).toMatchObject({ name: 'Day One (version 1)', notes: 'Old notes', groupName: 'Gym' });
    expect(copy.items.map(i => i.exerciseId)).toEqual([squat]);
    expect(versionsOf(copy.id).map(v => v.source)).toEqual(['copy']);
    expect(state().copyRoutineVersion('nope')).toBe('notFound');
  });

  it('names a version, and a blank name clears it', () => {
    const r = ok(state().addRoutine('Day One', [work(squat)]));
    expect(ok(state().labelRoutineVersion(r.currentVersionId!, ' Shoulder-friendly ')).label).toBe('Shoulder-friendly');
    expect(ok(state().labelRoutineVersion(r.currentVersionId!, ' ')).label).toBeNull();
  });

  it('merges one routine into another as its earlier history', () => {
    // Versions sort by createdAt, then id. Made in one tick, the two routines'
    // versions tie and the random ids decide their order, which failed CI now
    // and then. Only Date is faked, so nothing else the store schedules moves.
    jest.useFakeTimers({ doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask'] });
    jest.setSystemTime(new Date(2026, 7, 1, 9));
    const old = ok(state().addRoutine('HW Day One', [work(squat)]));
    const s1 = train(old.id);
    jest.setSystemTime(new Date(2026, 7, 1, 9, 0, 1));
    const into = ok(state().addRoutine('HW Day One v2', [work(bench)]));
    train(into.id);
    jest.useRealTimers();
    const p = ok(state().addProgram({ name: 'HW', rotation: [old.id] }));
    const member = { id: 'm1', title: 'Day one', linkUrl: null, workoutRoutineId: old.id };
    mockTasks = [
      { id: 't1', completed: false, workoutRoutineId: old.id, rotationItems: [] } as unknown as Task,
      { id: 't2', completed: true, workoutRoutineId: old.id, rotationItems: [] } as unknown as Task,
      { id: 't3', completed: false, workoutRoutineId: null, rotationItems: [member] } as unknown as Task,
    ];

    const merged = ok(state().mergeRoutines(old.id, into.id));
    expect(state().routines.map(r => r.id)).toEqual([into.id]);
    expect(merged.currentVersionId).toBe(into.currentVersionId);
    expect(versionsOf(into.id).map(v => v.name)).toEqual(['HW Day One', 'HW Day One v2']);
    expect(state().sessions.find(s => s.id === s1.id)).toMatchObject({ routineId: into.id, routineVersionId: old.currentVersionId });
    expect(state().programs.find(x => x.id === p.id)!.rotation).toEqual([into.id]);
    expect(mockUpdateTask).toHaveBeenCalledTimes(2);
    expect(mockUpdateTask).toHaveBeenCalledWith('t1', { workoutRoutineId: into.id });
    // A rotation member that named the old routine names the kept one.
    expect(mockUpdateTask).toHaveBeenCalledWith('t3', { rotationItems: [{ ...member, workoutRoutineId: into.id }] });
    mockTasks = [];

    expect(state().mergeRoutines(into.id, into.id)).toBe('same');
    expect(state().mergeRoutines('gone', into.id)).toBe('notFound');
  });

  it('won\'t merge a routine with a workout in progress', () => {
    const a = ok(state().addRoutine('A', [work(squat)]));
    const b = ok(state().addRoutine('B', [work(squat)]));
    ok(state().startSession({ routineId: a.id }));
    expect(state().mergeRoutines(a.id, b.id)).toBe('live');
  });

  it('deletes a routine\'s versions with it, and a workout keeps naming its version', () => {
    const r = ok(state().addRoutine('Day One', [work(squat)]));
    const s = train(r.id);
    state().deleteRoutine(r.id);
    reload();
    expect(state().routineVersions).toEqual([]);
    expect(state().sessions.find(x => x.id === s.id)!.routineVersionId).toBe(r.currentVersionId);
  });

  it('versions a program\'s structure, recording each routine\'s version, by the same rule', () => {
    const a = ok(state().addRoutine('A', [work(squat)]));
    const b = ok(state().addRoutine('B', [work(bench)]));
    const p = ok(state().addProgram({ name: 'HW', rotation: [a.id] }));
    const pv = () => state().programVersions.filter(v => v.programId === p.id);
    expect(pv()).toHaveLength(1);
    expect(pv()[0].routineVersionIds).toEqual({ [a.id]: a.currentVersionId });

    ok(state().updateProgram(p.id, { rotation: [a.id, b.id] }));
    expect(pv()).toHaveLength(1);
    expect(pv()[0].routineVersionIds).toEqual({ [a.id]: a.currentVersionId, [b.id]: b.currentVersionId });

    const s = ok(state().startSession({ routineId: a.id, programId: p.id }));
    ok(finish(s.id));
    expect(state().programVersionTrained(p.id)).toBe(true);
    ok(state().updateProgram(p.id, { trainingMaxes: [{ exerciseId: squat, kg: 100 }], name: 'HW 2' }));
    expect(pv()).toHaveLength(1);
    expect(pv()[0].name).toBe('HW 2');
    ok(state().updateProgram(p.id, { weeks: 6 }));
    expect(pv()).toHaveLength(2);
    expect(state().programs.find(x => x.id === p.id)!.currentVersionId).toBe(pv()[1].id);

    state().deleteProgram(p.id);
    expect(state().programVersions).toEqual([]);
  });

  it('restores an older version as the newest, never rewriting it, and refuses the current one', () => {
    const r = ok(state().addRoutine('Day One', [work(squat)]));
    ok(state().updateRoutine(r.id, { notes: 'v1 notes' }));
    const v1 = versionsOf(r.id)[0].id;
    train(r.id);
    ok(state().updateRoutine(r.id, { items: [work(bench)], notes: '' }));
    const restored = ok(state().restoreRoutineVersion(v1));
    expect(restored.items.map(i => i.exerciseId)).toEqual([squat]);
    expect(restored.notes).toBe('v1 notes');
    expect(versionsOf(r.id).map(v => v.source)).toEqual(['created', 'edit', 'restore']);
    expect(versionsOf(r.id)[0].id).toBe(v1);
    expect(state().restoreRoutineVersion(restored.currentVersionId!)).toBe('same');
    expect(state().restoreRoutineVersion('nope')).toBe('notFound');
  });

  it('names and restores a program version, leaving a deleted routine out of the rotation', () => {
    const a = ok(state().addRoutine('A', [work(squat)]));
    const b = ok(state().addRoutine('B', [work(bench)]));
    const p = ok(state().addProgram({ name: 'HW', rotation: [a.id, b.id], weeks: 8 }));
    const first = p.currentVersionId!;
    expect(ok(state().labelProgramVersion(first, ' Block one ')).label).toBe('Block one');
    const s = ok(state().startSession({ routineId: a.id, programId: p.id }));
    ok(finish(s.id));
    ok(state().updateProgram(p.id, { rotation: [a.id], weeks: 4 }));
    state().deleteRoutine(b.id);
    const restored = ok(state().restoreProgramVersion(first));
    expect(restored).toMatchObject({ rotation: [a.id], weeks: 8 });
    expect(state().programVersions.filter(v => v.programId === p.id)).toHaveLength(3);
    expect(state().restoreProgramVersion(restored.currentVersionId!)).toBe('same');
  });

  it('writes versions for a library program and its routines', () => {
    const made = ok(state().addLibraryProgram('push-pull-legs'));
    expect(made.routines.every(r => versionsOf(r.id).length === 1)).toBe(true);
    expect(state().programVersions).toHaveLength(1);
    expect(Object.keys(state().programVersions[0].routineVersionIds).sort()).toEqual(made.routines.map(r => r.id).sort());
  });
});

describe('complexes', () => {
  const SQUAT = 'lib:goblet-squat';
  const CARRY = 'lib:farmers-carry';
  const plan = [
    { exerciseId: SQUAT, weightKg: null, reps: 12, durationSeconds: null, distanceM: null },
    { exerciseId: CARRY, weightKg: null, reps: null, durationSeconds: null, distanceM: 12 },
    { exerciseId: SQUAT, weightKg: null, reps: 12, durationSeconds: null, distanceM: null },
  ];
  const eagles = () => ok(state().addExercise({
    name: 'Eagles', kind: 'complex', equipment: 'barbell', primaryMuscles: [], parts: plan,
  }));

  it('takes its muscles and equipment from its parts and reads back after a reload', () => {
    const e = eagles();
    expect(e.equipment).toBe('other');
    expect(e.primaryMuscles.length).toBeGreaterThan(0);
    reload();
    expect(catalogExercise(state().exercises, e.id)?.parts).toEqual(plan);
  });

  it('refuses too few parts and a part that is itself a complex', () => {
    expect(state().addExercise({ name: 'One', kind: 'complex', equipment: 'other', primaryMuscles: [], parts: [plan[0]] })).toBe('badParts');
    expect(state().addExercise({ name: 'None', kind: 'complex', equipment: 'other', primaryMuscles: [] })).toBe('badParts');
    const e = eagles();
    const nested = [{ ...plan[0], exerciseId: e.id }, plan[1]];
    expect(state().addExercise({ name: 'Nested', kind: 'complex', equipment: 'other', primaryMuscles: [], parts: nested })).toBe('badParts');
  });

  it('can have its parts replaced, but never changes into another kind or back', () => {
    const e = eagles();
    const edited = ok(state().updateExercise(e.id, { parts: [plan[0], plan[1]] }));
    expect(edited.parts).toHaveLength(2);
    expect(state().updateExercise(e.id, { parts: [plan[0]] })).toBe('badParts');
    expect(state().updateExercise(e.id, { kind: 'weight_reps' })).toBe('badParts');
    const plain = ok(state().addExercise({ name: 'Plain', kind: 'weight_reps', equipment: 'barbell', primaryMuscles: ['chest'] }));
    expect(state().updateExercise(plain.id, { kind: 'complex', parts: plan })).toBe('badParts');
  });

  it('lays out one row per round from a routine, with last time\'s weights on the same part', () => {
    const e = eagles();
    const routine = ok(state().addRoutine('Legs', [
      { exerciseId: e.id, supersetKey: null, restSeconds: null, progression: null, targets: [
        { kind: 'working', repsMin: null, repsMax: null }, { kind: 'working', repsMin: null, repsMax: null },
      ] },
    ]));
    const first = ok(state().startSession({ routineId: routine.id }));
    const rounds = state().loadSets(first.id);
    expect(rounds).toHaveLength(2);
    expect(rounds[0].parts?.map(p => [p.exerciseId, p.reps, p.distanceM])).toEqual([[SQUAT, 12, null], [CARRY, null, 12], [SQUAT, 12, null]]);
    // Ticked at 20 / 32 / 18 kg, one round is one set row.
    ok(state().editSet(first.id, rounds[0].id, {
      parts: [{ ...plan[0], weightKg: 20 }, { ...plan[1], weightKg: 32 }, { ...plan[2], weightKg: 18 }],
      completedAt: new Date().toISOString(),
    }));
    ok(finish(first.id));
    const again = ok(state().startSession({ routineId: routine.id }));
    const next = state().loadSets(again.id);
    expect(next[0].parts?.map(p => p.weightKg)).toEqual([20, 32, 18]);
    // A round with nothing last time starts with no weight.
    expect(next[1].parts?.map(p => p.weightKg)).toEqual([null, null, null]);
    // Rows keep their parts through a reload, and a plain set keeps none.
    reload();
    expect(dbGetWorkoutSets(first.id)[0].parts).toHaveLength(3);
    expect(dbGetWorkoutSets(first.id).every(s => s.weightKg === null && s.reps === null)).toBe(true);
  });

  it('adds a round like the last one', () => {
    const e = eagles();
    const s = ok(state().startSession());
    ok(state().logSet(s.id, { exerciseId: e.id, completedAt: null, parts: plan }));
    const added = ok(state().addPlannedSet(s.id, e.id));
    expect(added.parts).toEqual(plan);
  });
});
