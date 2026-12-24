/**
 * The workout write tools against a real replica, since every write goes
 * through `useWorkoutStore`'s own actions and a stub would test the stub. The
 * store's own rules are tested where it lives; this holds what the tools add,
 * say and refuse, and that each write lands in Activity.
 */
import { openShimDatabase, type ShimDatabase } from '../expoSqliteShim';
import { openReplica } from '../replica';
import { withAgentLedger, type AgentLedgerEntry } from '../agentLedger';
import {
  copyRoutineVersionOut, deleteGym, deleteProgram, saveRoutineGroup, deleteRoutine, deleteWorkout, listWorkouts, mergeRoutinesOut, programHistoryOut, saveGym,
  logWorkout, nextWorkout, restoreProgramVersionOut, restoreRoutineVersionOut, routineHistoryOut, routineItemsFrom, saveProgram, saveRoutine,
  updateWorkout, scaleWorkoutWeights, createExercise, updateExercise,
} from '../workoutTools';
import { describeEffects } from '../confirmWrites';
import { createTask, getTask, updateTask } from '../tools';

let mockRaw: ShimDatabase;

jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { openShimDatabase } = require('../expoSqliteShim');
  mockRaw = openShimDatabase(':memory:');
  return { openDatabaseSync: () => mockRaw };
});

const BENCH = 'lib:barbell-bench-press';
const FLY = 'lib:cable-fly';

describe('the workout write tools', () => {
  let replica: ReturnType<typeof openReplica>;
  let entries: AgentLedgerEntry[];
  let ledgered: ReturnType<typeof openReplica>;

  beforeAll(() => {
    replica = openReplica(':memory:');
  });

  beforeEach(() => {
    for (const t of ['workout_routines', 'workout_programs', 'workout_routine_versions', 'workout_program_versions', 'workout_sessions', 'workout_sets', 'exercises', 'gyms', 'gym_exercises']) mockRaw.runSync(`DELETE FROM ${t}`);
    replica.refresh();
    entries = [];
    ledgered = withAgentLedger(replica, e => { entries.push(...e); });
  });

  describe('create_exercise', () => {
    it('makes a custom exercise that a workout can then log, and records it', () => {
      const { exercise } = createExercise(ledgered, {
        name: 'Tib bar raise', kind: 'weight_reps', equipment: 'other', primaryMuscles: [], otherNames: ['Tibialis raise'],
      });
      expect(exercise).toMatchObject({ name: 'Tib bar raise', custom: true, otherNames: ['Tibialis raise'] });
      expect(entries).toEqual([expect.objectContaining({ action: 'created', subject: 'exercise', title: 'Tib bar raise' })]);
      const { workout } = logWorkout(replica, {
        startedAt: new Date(2026, 9, 7, 18).toISOString(), exercises: [{ exerciseId: exercise.id, sets: [{ weightKg: 30, reps: 10 }] }],
      }, new Date(2026, 9, 8));
      expect(workout.exercises[0].name).toBe('Tib bar raise');
    });

    it('makes a complex from its parts and logs a round of figures per part', () => {
      const { exercise } = createExercise(replica, {
        name: 'Eagles', kind: 'complex', equipment: 'other', primaryMuscles: [],
        parts: [{ exerciseId: BENCH, reps: 12 }, { exerciseId: FLY, reps: 8 }],
      });
      expect(exercise.parts).toHaveLength(2);
      const { workout } = logWorkout(replica, {
        startedAt: new Date(2026, 9, 7, 18).toISOString(),
        exercises: [{ exerciseId: exercise.id, sets: [{ parts: [{ exerciseId: BENCH, weightKg: 40, reps: 12 }, { exerciseId: FLY, reps: 8 }] }] }],
      }, new Date(2026, 9, 8));
      expect(workout.exercises[0].sets[0].parts).toHaveLength(2);
      expect(() => createExercise(replica, { name: 'Empty', kind: 'complex', equipment: 'other', primaryMuscles: [], parts: [] })).toThrow();
    });

    it('corrects and archives one it made, and records each change', () => {
      const { exercise } = createExercise(replica, { name: 'Tib bar raise', kind: 'weight_reps', equipment: 'other', primaryMuscles: [] });
      const changed = updateExercise(ledgered, exercise.id, { name: 'Tibialis raise', equipment: 'machine', notes: 'Toes up' }).exercise;
      expect(changed).toMatchObject({ name: 'Tibialis raise', equipment: 'machine', notes: 'Toes up', custom: true });
      expect(updateExercise(ledgered, exercise.id, { archived: true }).exercise.archived).toBe(true);
      expect(entries).toEqual([
        expect.objectContaining({ action: 'edited', subject: 'exercise', title: 'Tibialis raise' }),
        expect.objectContaining({ action: 'edited', subject: 'exercise', title: 'Tibialis raise' }),
      ]);
    });

    it('keeps a built-in\'s movement and a logged exercise\'s kind, and refuses an empty change', () => {
      expect(() => updateExercise(replica, BENCH, { equipment: 'machine' })).toThrow(/built-in exercise keeps/);
      expect(updateExercise(replica, BENCH, { notes: 'Pause on the chest' }).exercise).toMatchObject({ notes: 'Pause on the chest', changedByYou: true });
      const { exercise } = createExercise(replica, { name: 'Tib bar raise', kind: 'weight_reps', equipment: 'other', primaryMuscles: [] });
      logWorkout(replica, {
        startedAt: new Date(2026, 9, 7, 18).toISOString(), exercises: [{ exerciseId: exercise.id, sets: [{ weightKg: 10, reps: 15 }] }],
      }, new Date(2026, 9, 8));
      expect(() => updateExercise(replica, exercise.id, { kind: 'duration' })).toThrow(/sets logged/);
      expect(() => updateExercise(replica, exercise.id, {})).toThrow(/Nothing to change/);
      expect(() => updateExercise(replica, 'gone', { notes: 'x' })).toThrow(/No exercise with id gone/);
    });

    it('refuses a name another exercise already goes by', () => {
      createExercise(replica, { name: 'Tib bar raise', kind: 'weight_reps', equipment: 'barbell', primaryMuscles: [] });
      expect(() => createExercise(replica, { name: 'tib bar raise', kind: 'weight_reps', equipment: 'barbell', primaryMuscles: [] }))
        .toThrow(/already taken/);
    });
  });

  describe('the body weight behind the estimated bodyweight volume', () => {
    const at = new Date(2026, 9, 7, 18).toISOString();
    const pullups = { exerciseId: 'lib:pull-up', sets: [{ reps: 8 }, { reps: 7 }] };

    it('stamps the body weight a logged workout was given, reads it back, and counts it on the phone\'s side', () => {
      const { workout } = logWorkout(replica, { startedAt: at, bodyweightKg: 80, exercises: [pullups] }, new Date(2026, 9, 8));
      expect(workout.bodyweightKg).toBe(80);
      expect(replica.workoutSession(workout.id)?.bodyweightKg).toBe(80);
    });

    it('leaves a workout without one when none is given', () => {
      const { workout } = logWorkout(replica, { startedAt: at, exercises: [pullups] }, new Date(2026, 9, 8));
      expect(workout).not.toHaveProperty('bodyweightKg');
    });

    it('changes it on an existing workout, and clears it with null', () => {
      const { workout } = logWorkout(replica, { startedAt: at, exercises: [pullups] }, new Date(2026, 9, 8));
      expect(updateWorkout(replica, workout.id, { bodyweightKg: 82.5 }, new Date(2026, 9, 8)).workout.bodyweightKg).toBe(82.5);
      expect(updateWorkout(replica, workout.id, { bodyweightKg: null }, new Date(2026, 9, 8)).workout).not.toHaveProperty('bodyweightKg');
    });

    it('sets an exercise\'s share of body weight on a custom one and on a built-in, and shows it only where it was set', () => {
      const { exercise } = createExercise(replica, {
        name: 'Ring row', kind: 'bodyweight_reps', equipment: 'other', primaryMuscles: ['lats'], bodyweightFraction: 0.6,
      });
      expect(exercise.bodyweightFraction).toBe(0.6);
      expect(updateExercise(replica, 'lib:push-up', { bodyweightFraction: 0.5 }).exercise.bodyweightFraction).toBe(0.5);
      expect(updateExercise(replica, 'lib:push-up', { bodyweightFraction: null }).exercise).not.toHaveProperty('bodyweightFraction');
      // A share is not a change to the movement, so a built-in takes it.
      expect(() => updateExercise(replica, 'lib:push-up', { bodyweightFraction: 0.5, equipment: 'machine' })).toThrow(/built-in exercise keeps/);
    });
  });

  describe('save_gym', () => {
    it('creates a gym with equipment and an exercise note, lists it and records it', () => {
      const { gym, note } = saveGym(ledgered, {
        name: ' Planet Fitness ', equipment: ['cable', 'dumbbell'], exerciseNotes: [{ exerciseId: FLY, notes: ' Seat 4 ' }],
      });
      expect(gym).toMatchObject({ name: 'Planet Fitness', equipment: ['dumbbell', 'cable'] });
      expect(gym.exerciseNotes).toEqual([{ exerciseId: FLY, name: expect.any(String), notes: 'Seat 4' }]);
      expect(note).toMatch(/Where a gym is can only be set on the phone/);
      expect(listWorkouts(replica).gyms.map(g => g.name)).toEqual(['Planet Fitness']);
      expect(entries).toEqual([expect.objectContaining({ action: 'created', subject: 'gym', title: 'Planet Fitness' })]);
    });

    it('changes only what it names, clears a note with an empty string, and refuses bad input', () => {
      const { gym } = saveGym(ledgered, { name: 'Home', equipment: ['barbell'], exerciseNotes: [{ exerciseId: BENCH, notes: 'Left rack' }] });
      const renamed = saveGym(ledgered, { id: gym.id, name: 'Garage', exerciseNotes: [{ exerciseId: BENCH, notes: '' }] }).gym;
      expect(renamed).toMatchObject({ name: 'Garage', equipment: ['barbell'] });
      expect(renamed.exerciseNotes).toBeUndefined();
      expect(() => saveGym(ledgered, { equipment: ['cable'] })).toThrow(/needs a name/);
      expect(() => saveGym(ledgered, { name: 'garage' })).toThrow(/already has that name/);
      expect(() => saveGym(ledgered, { id: 'gone', name: 'Y' })).toThrow(/No gym with id gone/);
      expect(() => saveGym(ledgered, { id: gym.id, exerciseNotes: [{ exerciseId: 'nope', notes: 'x' }] })).toThrow(/No exercise with id nope/);
    });

    it('keeps a bar and a load step per exercise, leaves a note alone when only those are given, and clears them with null', () => {
      const { gym } = saveGym(ledgered, { name: 'Big', exerciseNotes: [{ exerciseId: BENCH, notes: 'Rack 2' }] });
      const set = saveGym(ledgered, { id: gym.id, exerciseNotes: [{ exerciseId: BENCH, barKg: 15, incrementKg: 2 }] }).gym;
      expect(set.exerciseNotes).toEqual([{ exerciseId: BENCH, name: expect.any(String), notes: 'Rack 2', barKg: 15, incrementKg: 2 }]);
      const cleared = saveGym(ledgered, { id: gym.id, exerciseNotes: [{ exerciseId: BENCH, barKg: null, incrementKg: null }] }).gym;
      expect(cleared.exerciseNotes).toEqual([{ exerciseId: BENCH, name: expect.any(String), notes: 'Rack 2' }]);
    });

    it('makes one gym the default, moves it, and clears it only from the gym that has it', () => {
      const a = saveGym(ledgered, { name: 'Home', isDefault: true }).gym;
      expect(a.isDefault).toBe(true);
      const b = saveGym(ledgered, { name: 'Work' }).gym;
      expect(listWorkouts(replica).gyms.map(g => [g.name, g.isDefault])).toEqual([['Home', true], ['Work', undefined]]);
      saveGym(ledgered, { id: b.id, isDefault: true });
      expect(replica.defaultGymId()).toBe(b.id);
      saveGym(ledgered, { id: a.id, isDefault: false });
      expect(replica.defaultGymId()).toBe(b.id);
      saveGym(ledgered, { id: b.id, isDefault: false });
      expect(replica.defaultGymId()).toBeNull();
    });

    it('deletes a gym and its notes, and says what that leaves', () => {
      const { gym } = saveGym(ledgered, { name: 'Hotel', exerciseNotes: [{ exerciseId: BENCH, notes: 'x' }] });
      expect(deleteGym(ledgered, gym.id)).toMatchObject({ removed: { name: 'Hotel' }, note: expect.stringMatching(/keep their history/) });
      expect(listWorkouts(replica).gyms).toEqual([]);
      expect(replica.gymExercises()).toEqual([]);
      expect(entries.map(e => e.action)).toEqual(['created', 'cleared']);
    });
  });

  describe('save_routine', () => {
    it('creates a routine with its sets, supersets and scheme, and lists it', () => {
      const { routine, note } = saveRoutine(ledgered, {
        name: '  Push A ',
        notes: 'Heavy day',
        exercises: [
          { exerciseId: BENCH, restSeconds: 150, progression: 'double', sets: [
            { kind: 'warmup' }, { repsMin: 6, repsMax: 8 }, { repsMin: 6, repsMax: 8, weightKg: 85 },
          ] },
          { exerciseId: 'lib:incline-dumbbell-bench-press', sets: [{ repsMin: 10, repsMax: 12 }] },
          { exerciseId: FLY, supersetWithPrevious: true, sets: [{ repsMin: 12 }] },
        ],
      });
      expect(routine).toMatchObject({ name: 'Push A', notes: 'Heavy day' });
      expect(routine.exercises.map(e => [e.exerciseId, e.restSeconds, e.progression, e.targets.length])).toEqual([
        [BENCH, 150, 'double', 3], ['lib:incline-dumbbell-bench-press', undefined, undefined, 1], [FLY, undefined, undefined, 1],
      ]);
      expect(routine.exercises[1].supersetKey).toBeTruthy();
      expect(routine.exercises[2].supersetKey).toBe(routine.exercises[1].supersetKey);
      expect(routine.exercises[2].targets[0]).toEqual({ kind: 'working', repsMin: 12, repsMax: 12 });
      expect(note).toMatch(/nothing applies one unasked/);
      expect(listWorkouts(replica).routines.map(r => r.name)).toEqual(['Push A']);
      expect(entries).toEqual([expect.objectContaining({ action: 'created', subject: 'routine', title: 'Push A' })]);
    });

    it('stores an exercise\'s alternate, reads it back by name, and refuses one that does not exist', () => {
      const { routine } = saveRoutine(ledgered, {
        name: 'Push A',
        exercises: [{ exerciseId: BENCH, alternateId: 'lib:dumbbell-bench-press', sets: [{ repsMin: 8 }] }],
      });
      expect(routine.exercises[0].alternate).toEqual({ exerciseId: 'lib:dumbbell-bench-press', name: 'Dumbbell bench press' });
      expect(() => saveRoutine(ledgered, {
        id: routine.id,
        exercises: [{ exerciseId: BENCH, alternateId: 'lib:nope', sets: [{ repsMin: 8 }] }],
      })).toThrow(/No exercise with id lib:nope/);
      const { routine: cleared } = saveRoutine(ledgered, {
        id: routine.id,
        exercises: [{ exerciseId: BENCH, alternateId: null, sets: [{ repsMin: 8 }] }],
      });
      expect(cleared.exercises[0].alternate).toBeUndefined();
    });

    it('keeps the agent\'s plan as a version: amending it until a workout is done on it, a new one after', () => {
      const { routine } = saveRoutine(ledgered, { name: 'Legs', exercises: [{ exerciseId: 'lib:back-squat', sets: [{ repsMin: 5 }] }] });
      const versions = () => replica.routineVersions().filter(v => v.routineId === routine.id);
      expect(versions().map(v => v.source)).toEqual(['agent']);
      saveRoutine(ledgered, { id: routine.id, exercises: [{ exerciseId: 'lib:back-squat', sets: [{ repsMin: 5 }, { repsMin: 5 }] }] });
      expect(versions()).toHaveLength(1);
      logWorkout(replica, {
        routineId: routine.id, startedAt: new Date(Date.now() - 3600_000).toISOString(),
        exercises: [{ exerciseId: 'lib:back-squat', sets: [{ weightKg: 100, reps: 5 }] }],
      });
      saveRoutine(ledgered, { id: routine.id, exercises: [{ exerciseId: 'lib:back-squat', sets: [{ repsMin: 3 }] }] });
      expect(versions().map(v => [v.source, v.items[0].targets.length])).toEqual([['agent', 2], ['agent', 1]]);
      expect(listWorkouts(replica).routines.find(r => r.id === routine.id)?.version).toBe(2);
    });

    it('restores, copies and merges by version number, recording each in Activity', () => {
      const trainOn = (routineId: string) => logWorkout(replica, {
        routineId, startedAt: new Date(Date.now() - 3600_000).toISOString(),
        exercises: [{ exerciseId: 'lib:back-squat', sets: [{ weightKg: 100, reps: 5 }] }],
      });
      const { routine } = saveRoutine(replica, { name: 'Day One', exercises: [{ exerciseId: 'lib:back-squat', sets: [{ repsMin: 5 }] }] });
      trainOn(routine.id);
      saveRoutine(replica, { id: routine.id, exercises: [{ exerciseId: BENCH, sets: [{ repsMin: 8 }] }] });

      const restored = restoreRoutineVersionOut(ledgered, { routineId: routine.id, version: 1 });
      expect(restored.routine).toMatchObject({ version: 3 });
      expect(restored.routine.exercises.map(e => e.exerciseId)).toEqual(['lib:back-squat']);
      expect(routineHistoryOut(replica, { routineId: routine.id }).versions.map(v => [v.version, v.source])).toEqual([
        [3, 'restore'], [2, 'agent'], [1, 'agent'],
      ]);
      expect(() => restoreRoutineVersionOut(ledgered, { routineId: routine.id, version: 3 })).toThrow(/already the current one/);
      expect(() => restoreRoutineVersionOut(ledgered, { routineId: routine.id, version: 9 })).toThrow(/no version 9.*routine_history/);

      const copy = copyRoutineVersionOut(ledgered, { routineId: routine.id, version: 2 });
      expect(copy.routine).toMatchObject({ name: 'Day One (version 2)', version: 1 });
      expect(copy.routine.exercises.map(e => e.exerciseId)).toEqual([BENCH]);

      const linked = createTask(replica, { title: 'Lift', category: 'Gym', newCategory: true, workoutRoutineId: copy.routine.id }).task;
      const merged = mergeRoutinesOut(ledgered, { fromId: copy.routine.id, intoId: routine.id });
      // The open task moves to the routine that was kept, through the replica's own task write.
      expect(mockRaw.getFirstSync<{ workout_routine_id: string }>('SELECT workout_routine_id FROM tasks WHERE id = ?', [linked.id])?.workout_routine_id)
        .toBe(routine.id);
      expect(merged.removed).toEqual({ id: copy.routine.id, name: 'Day One (version 2)' });
      expect(listWorkouts(replica).routines.map(r => r.name)).toEqual(['Day One']);
      expect(routineHistoryOut(replica, { routineId: routine.id }).versions).toHaveLength(4);
      expect(() => mergeRoutinesOut(ledgered, { fromId: routine.id, intoId: routine.id })).toThrow(/into itself/);
      expect(entries.map(e => [e.action, e.subject])).toEqual([
        ['edited', 'routine'], ['created', 'routine'], ['edited', 'routine'],
      ]);
      expect(entries[2].note).toMatch(/cannot be undone/);
    });

    it('reads and restores a program\'s versions', () => {
      const a = saveRoutine(replica, { name: 'A', exercises: [{ exerciseId: 'lib:back-squat', sets: [{ repsMin: 5 }] }] }).routine;
      const b = saveRoutine(replica, { name: 'B', exercises: [{ exerciseId: BENCH, sets: [{ repsMin: 5 }] }] }).routine;
      const { program } = saveProgram(replica, { name: 'HW', routineIds: [a.id, b.id], weeks: 8 });
      logWorkout(replica, {
        routineId: a.id, startedAt: new Date(Date.now() - 3600_000).toISOString(),
        exercises: [{ exerciseId: 'lib:back-squat', sets: [{ weightKg: 100, reps: 5 }] }],
      });
      saveProgram(replica, { id: program.id, routineIds: [a.id], weeks: 4 });
      const history = programHistoryOut(replica, { programId: program.id });
      expect(history.versions.map(v => [v.version, v.weeks, v.rotation.map(r => r.name)])).toEqual([[2, 4, ['A']], [1, 8, ['A', 'B']]]);
      expect(history.versions[0].changes).toBe('Removed B; 8 weeks → 4 weeks');
      const restored = restoreProgramVersionOut(ledgered, { programId: program.id, version: 1 });
      expect(restored.program).toMatchObject({ weeks: 8, rotation: ['A', 'B'] });
      expect(programHistoryOut(replica, { programId: program.id }).versions).toHaveLength(3);
      expect(entries).toEqual([expect.objectContaining({ action: 'edited', subject: 'program', title: 'HW' })]);
    });

    it('changes only what it names, and refuses an unknown exercise, a nameless new one and a set-less exercise', () => {
      const { routine } = saveRoutine(ledgered, { name: 'Pull', exercises: [{ exerciseId: 'lib:barbell-row', sets: [{ repsMin: 8 }] }] });
      const renamed = saveRoutine(ledgered, { id: routine.id, name: 'Pull A' }).routine;
      expect(renamed).toMatchObject({ name: 'Pull A' });
      expect(renamed.exercises).toHaveLength(1);
      expect(() => saveRoutine(ledgered, { id: routine.id, exercises: [{ exerciseId: 'nope', sets: [{}] }] })).toThrow(/No exercise with id nope/);
      expect(() => saveRoutine(ledgered, { exercises: [] })).toThrow(/needs a name/);
      expect(() => saveRoutine(ledgered, { name: 'X', exercises: [{ exerciseId: BENCH, sets: [] }] })).toThrow(/at least one set/);
      expect(() => saveRoutine(ledgered, { id: 'gone', name: 'Y' })).toThrow(/No routine with id gone/);
    });

    it('deletes a routine and says what that leaves', () => {
      const { routine } = saveRoutine(ledgered, { name: 'Legs' });
      expect(deleteRoutine(ledgered, routine.id)).toMatchObject({ removed: { name: 'Legs' }, note: expect.stringMatching(/keep their history/) });
      expect(listWorkouts(replica).routines).toEqual([]);
      expect(entries.map(e => e.action)).toEqual(['created', 'cleared']);
    });

    it('refuses a warm-up ramp on an exercise that does not record weight and reps', () => {
      expect(() => saveRoutine(ledgered, {
        name: 'Pull', exercises: [{ exerciseId: 'lib:assisted-pull-up', warmupRamp: true, sets: [{ repsMin: 8 }] }],
      })).toThrow(/warm-up ramp is only for exercises that record weight and reps, and Assisted pull-up does not/);
      expect(() => saveRoutine(ledgered, { name: 'Core', exercises: [{ exerciseId: 'lib:copenhagen-plank', warmupRamp: true, sets: [{}] }] }))
        .toThrow(/Copenhagen plank/);
      expect(entries).toEqual([]);
      const { routine } = saveRoutine(ledgered, { name: 'Push', exercises: [{ exerciseId: BENCH, warmupRamp: true, sets: [{ repsMin: 5 }] }] });
      expect(routine.exercises[0].warmupRamp).toBe(true);
      // The same assisted exercise without the ramp is fine.
      expect(saveRoutine(ledgered, { name: 'Pull', exercises: [{ exerciseId: 'lib:assisted-pull-up', sets: [{ repsMin: 8 }] }] }).routine.exercises).toHaveLength(1);
    });

    it('keys a superset of three as one run', () => {
      let n = 0;
      const items = routineItemsFrom([
        { exerciseId: 'a', sets: [{}] },
        { exerciseId: 'b', supersetWithPrevious: true, sets: [{}] },
        { exerciseId: 'c', supersetWithPrevious: true, sets: [{}] },
        { exerciseId: 'd', sets: [{}] },
      ], () => `k${n++}`);
      expect(items.map(i => i.supersetKey)).toEqual(['k0', 'k0', 'k0', null]);
    });
  });

  describe('a task linked to a routine', () => {
    it('links on create and on update, shows the routine on get_task, and refuses one that is not there', () => {
      const { routine } = saveRoutine(replica, { name: 'Push A' });
      const created = createTask(replica, { title: 'Push day', category: 'Gym', newCategory: true, workoutRoutineId: routine.id });
      expect(getTask(replica, created.task.id)?.workout).toEqual({ routineId: routine.id, name: 'Push A' });
      expect(() => createTask(replica, { title: 'Pull day', category: 'Gym', workoutRoutineId: 'gone' }))
        .toThrow(/no routine with id gone/);
      updateTask(replica, created.task.id, { workoutRoutineId: null });
      expect(getTask(replica, created.task.id)?.workout).toBeUndefined();
    });
  });

  describe('a task linked to a program', () => {
    it('links a program in place of a routine, names its next routine, and never holds both', () => {
      const a = saveRoutine(replica, { name: 'Upper A' }).routine;
      const b = saveRoutine(replica, { name: 'Lower A' }).routine;
      const { program } = saveProgram(replica, { name: 'Upper / Lower', routineIds: [a.id, b.id] });
      const created = createTask(replica, { title: 'Lift', category: 'Gym', newCategory: true, workoutRoutineId: a.id });
      updateTask(replica, created.task.id, { workoutProgramId: program.id });
      expect(getTask(replica, created.task.id)?.workout).toEqual({ programId: program.id, name: 'Upper / Lower', next: 'Upper A' });
      updateTask(replica, created.task.id, { workoutRoutineId: b.id });
      expect(getTask(replica, created.task.id)?.workout).toEqual({ routineId: b.id, name: 'Lower A' });
      expect(() => updateTask(replica, created.task.id, { workoutRoutineId: a.id, workoutProgramId: program.id })).toThrow(/not both/);
      expect(() => createTask(replica, { title: 'Gym', category: 'Gym', workoutProgramId: 'gone' })).toThrow(/no program with id gone/);
    });
  });

  describe('save_program and delete_program', () => {
    it('creates a program over routines, files them under it, and records it in Activity', () => {
      const a = saveRoutine(replica, { name: 'Push' }).routine;
      const b = saveRoutine(replica, { name: 'Pull' }).routine;
      const { program, note } = saveProgram(ledgered, {
        name: 'Push / Pull', routineIds: [a.id, b.id, a.id], scheme: 'percent', weeks: 4,
        trainingMaxes: [{ exerciseId: BENCH, kg: 100 }],
      });
      expect(program).toMatchObject({
        name: 'Push / Pull', scheme: 'percent', weeks: 4, rotation: ['Push', 'Pull', 'Push'], rotationIds: [a.id, b.id, a.id],
        trainingMaxes: [{ exerciseId: BENCH, name: 'Barbell bench press', kg: 100 }], week: 1, workoutsDone: 0,
        next: { routineId: a.id, name: 'Push' },
      });
      expect(note).toMatch(/worked out from the workouts finished/);
      expect(listWorkouts(replica).routines.map(r => r.program)).toEqual(['Push / Pull', 'Push / Pull']);
      expect(entries).toEqual([expect.objectContaining({ action: 'created', subject: 'program', title: 'Push / Pull' })]);
    });

    it('changes only what it names, and refuses an unknown routine, exercise or program', () => {
      const a = saveRoutine(replica, { name: 'Push' }).routine;
      const { program } = saveProgram(replica, { name: 'P', routineIds: [a.id] });
      expect(saveProgram(ledgered, { id: program.id, weeks: 6 }).program).toMatchObject({ name: 'P', weeks: 6, rotationIds: [a.id] });
      expect(entries).toEqual([expect.objectContaining({ action: 'edited', subject: 'program' })]);
      expect(() => saveProgram(replica, { id: program.id, routineIds: ['gone'] })).toThrow(/No routine with id gone/);
      expect(() => saveProgram(replica, { id: program.id, trainingMaxes: [{ exerciseId: 'nope', kg: 50 }] })).toThrow(/No exercise with id nope/);
      expect(() => saveProgram(replica, { routineIds: [a.id] })).toThrow(/needs a name/);
      expect(() => saveProgram(replica, { id: 'gone', weeks: 2 })).toThrow(/No program with id gone/);
    });

    it('deletes a program and leaves its routines', () => {
      const a = saveRoutine(replica, { name: 'Push' }).routine;
      const { program } = saveProgram(replica, { name: 'P', routineIds: [a.id] });
      const { removed, note } = deleteProgram(ledgered, program.id);
      expect(removed).toEqual({ id: program.id, name: 'P' });
      expect(note).toMatch(/routines stay/);
      expect(listWorkouts(replica).programs).toEqual([]);
      expect(listWorkouts(replica).routines.map(r => [r.name, r.program])).toEqual([['Push', undefined]]);
      expect(entries).toEqual([expect.objectContaining({ action: 'cleared', subject: 'program' })]);
      expect(() => deleteProgram(replica, program.id)).toThrow(/No program with id/);
    });
  });

  describe('save_program, starting the next cycle', () => {
    it('counts the weeks again from now, so a finished cycle stops offering its raise', () => {
      const a = saveRoutine(replica, { name: 'Squat day', exercises: [{ exerciseId: 'lib:back-squat', sets: [{ repsMin: 5, repsMax: 5 }] }] }).routine;
      const { program } = saveProgram(replica, {
        name: 'Wave', routineIds: [a.id], scheme: 'percent', weeks: 1, trainingMaxes: [{ exerciseId: 'lib:back-squat', kg: 100 }],
      });
      logWorkout(replica, {
        routineId: a.id, startedAt: new Date(2026, 9, 6, 18).toISOString(), exercises: [{ exerciseId: 'lib:back-squat', sets: [{ weightKg: 65, reps: 5 }] }],
      }, new Date(2026, 9, 8, 20));
      const ended = nextWorkout(replica, { programId: program.id });
      expect(ended.program).toMatchObject({ cycleDone: true, trainingMaxRaises: [{ fromKg: 100, toKg: 105 }] });
      expect(ended.note).toMatch(/startNextCycle: true/);

      const started = saveProgram(ledgered, {
        id: program.id, trainingMaxes: [{ exerciseId: 'lib:back-squat', kg: 105 }], startNextCycle: true,
      }, new Date(2026, 9, 9, 9));
      expect(started.note).toMatch(/starts again with the new cycle/);
      expect(started.program.cycleDone).toBeUndefined();
      expect(started.program).toMatchObject({ week: 1, workoutsDone: 0, trainingMaxes: [{ exerciseId: 'lib:back-squat', kg: 105 }] });
      expect(replica.workoutPrograms()[0].startedAt).toBe(new Date(2026, 9, 9, 9).toISOString());
      // No second raise is offered, and the next workout is read from the new maxes.
      const after = nextWorkout(replica, { programId: program.id });
      expect(after.program?.trainingMaxRaises).toBeUndefined();
      expect(after.program?.cycleDone).toBeUndefined();
      expect(after.exercises[0].proposal?.sets[0].weightKg).toBe(67.5);
      expect(entries).toEqual([expect.objectContaining({ action: 'edited', subject: 'program', title: 'Wave' })]);
    });

    it('counts from the new cycle\'s first workout when one is already done', () => {
      const a = saveRoutine(replica, { name: 'Squat day', exercises: [{ exerciseId: 'lib:back-squat', sets: [{ repsMin: 5, repsMax: 5 }] }] }).routine;
      const { program } = saveProgram(replica, {
        name: 'Wave', routineIds: [a.id], scheme: 'percent', weeks: 1, trainingMaxes: [{ exerciseId: 'lib:back-squat', kg: 100 }],
      });
      const sets = [{ exerciseId: 'lib:back-squat', sets: [{ weightKg: 65, reps: 5 }] }];
      logWorkout(replica, { routineId: a.id, startedAt: new Date(2026, 9, 6, 18).toISOString(), exercises: sets }, new Date(2026, 9, 8, 20));
      const firstOfNext = new Date(2026, 9, 8, 18).toISOString();
      logWorkout(replica, { routineId: a.id, startedAt: firstOfNext, exercises: sets }, new Date(2026, 9, 8, 20));
      expect(nextWorkout(replica, { programId: program.id }).program).toMatchObject({ cycleDone: true });

      const started = saveProgram(replica, { id: program.id, startNextCycle: true }, new Date(2026, 9, 9, 9));
      expect(replica.workoutPrograms()[0].startedAt).toBe(firstOfNext);
      expect(started.program).toMatchObject({ workoutsDone: 1 });
    });

    it('leaves the count alone without it, and needs a program that exists', () => {
      const a = saveRoutine(replica, { name: 'A' }).routine;
      const { program } = saveProgram(replica, { name: 'P', routineIds: [a.id] });
      saveProgram(replica, { id: program.id, weeks: 4 });
      expect(replica.workoutPrograms()[0].startedAt).toBeNull();
      expect(() => saveProgram(replica, { name: 'New', startNextCycle: true })).toThrow(/give its id/);
    });
  });

  describe('next_workout', () => {
    it('reads last time from finished workouts only, not one in progress on the phone', () => {
      const a = saveRoutine(replica, { name: 'Upper A', exercises: [
        { exerciseId: BENCH, progression: 'double', sets: [{ repsMin: 6, repsMax: 8 }, { repsMin: 6, repsMax: 8 }] },
      ] }).routine;
      logWorkout(replica, {
        routineId: a.id, startedAt: new Date(2026, 9, 6, 18).toISOString(),
        exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }, { weightKg: 80, reps: 8 }] }],
      }, new Date(2026, 9, 8, 20));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { useWorkoutStore } = require('../../../src/store/useWorkoutStore');
      useWorkoutStore.getState().initialize();
      const live = useWorkoutStore.getState().startSession({ title: 'Live', at: new Date(2026, 9, 9, 9) });
      useWorkoutStore.getState().logSet(live.id, { exerciseId: BENCH, weightKg: 120, reps: 8 });
      const next = nextWorkout(replica, { routineId: a.id });
      expect(next.exercises[0].proposal?.sets.map(st => st.weightKg)).toEqual([82.5, 82.5]);
      expect(next.exercises[0].proposal?.reason).toBe('Up 2.5 kg because every set last time reached 8.');
    });

    it('says the week and the history are unknown when the replica holds no workouts at all', () => {
      const a = saveRoutine(replica, { name: 'Squat day', exercises: [{ exerciseId: 'lib:back-squat', progression: 'percent', sets: [{ repsMin: 5, repsMax: 5 }] }] }).routine;
      const { program } = saveProgram(replica, { name: 'Wave', routineIds: [a.id], scheme: 'percent', trainingMaxes: [{ exerciseId: 'lib:back-squat', kg: 100 }] });
      // A percentage lift needs no history, so the per-exercise note stays quiet; the empty log is what matters.
      const none = nextWorkout(replica, { programId: program.id });
      expect(none.program).toMatchObject({ week: 1, workoutsDone: 0 });
      expect(none.note).toMatch(/holds no workouts/);
      expect(none.note).toMatch(/Include health logs/);
      logWorkout(replica, {
        routineId: a.id, startedAt: new Date(2026, 9, 6, 18).toISOString(), exercises: [{ exerciseId: 'lib:back-squat', sets: [{ weightKg: 65, reps: 5 }] }],
      }, new Date(2026, 9, 8, 20));
      expect(nextWorkout(replica, { programId: program.id }).note).not.toMatch(/holds no workouts/);
    });


    it('proposes the next routine\'s loads from history, and moves on as workouts are logged', () => {
      const a = saveRoutine(replica, { name: 'Upper A', exercises: [
        { exerciseId: BENCH, progression: 'double', warmupRamp: true, sets: [{ repsMin: 6, repsMax: 8 }, { repsMin: 6, repsMax: 8 }] },
      ] }).routine;
      const b = saveRoutine(replica, { name: 'Lower A', exercises: [{ exerciseId: 'lib:back-squat', sets: [{ repsMin: 5, repsMax: 5 }] }] }).routine;
      const { program } = saveProgram(replica, { name: 'Upper / Lower', routineIds: [a.id, b.id], scheme: 'linear' });
      expect(nextWorkout(replica).routine).toEqual({ id: a.id, name: 'Upper A' });
      logWorkout(replica, {
        routineId: a.id, startedAt: new Date(2026, 9, 6, 18).toISOString(),
        exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }, { weightKg: 80, reps: 8 }] }],
      }, new Date(2026, 9, 8, 20));
      const next = nextWorkout(replica, { programId: program.id });
      expect(next.routine.name).toBe('Lower A');
      expect(next.program).toMatchObject({ week: 1, workoutsDone: 1 });
      const upper = nextWorkout(replica, { routineId: a.id });
      expect(upper.exercises[0]).toMatchObject({
        exerciseId: BENCH, scheme: 'double',
        proposal: { move: 'up', headline: 'Today 2 × 6–8 at 82.5 kg.', reason: 'Up 2.5 kg because every set last time reached 8.' },
      });
      expect(upper.exercises[0].proposal!.sets).toEqual([{ kind: 'working', weightKg: 82.5, reps: 6 }, { kind: 'working', weightKg: 82.5, reps: 6 }]);
      expect(upper.exercises[0].proposal!.warmups?.map(w => w.weightKg)).toEqual([32.5, 50, 65]);
      // The squat follows the program's scheme and has no history to move on from.
      expect(next.exercises[0]).toEqual({ exerciseId: 'lib:back-squat', name: 'Barbell back squat', scheme: 'linear' });
      expect(next.note).toMatch(/Proposals only/);
    });

    it('asks which program when there are several, and says when there is none', () => {
      expect(() => nextWorkout(replica)).toThrow(/No program/);
      const a = saveRoutine(replica, { name: 'A' }).routine;
      saveProgram(replica, { name: 'One', routineIds: [a.id] });
      saveProgram(replica, { name: 'Two', routineIds: [a.id] });
      expect(() => nextWorkout(replica)).toThrow(/Several programs/);
      expect(() => nextWorkout(replica, { programId: 'gone' })).toThrow(/No program with id gone/);
    });

    it('defaults to the current program once one is picked, and marks it in list_workouts', () => {
      const a = saveRoutine(replica, { name: 'A' }).routine;
      const b = saveRoutine(replica, { name: 'B' }).routine;
      const one = saveProgram(replica, { name: 'One', routineIds: [a.id] }).program;
      const two = saveProgram(replica, { name: 'Two', routineIds: [b.id] }).program;
      expect(() => nextWorkout(replica)).toThrow(/none is current/);
      expect(saveProgram(replica, { id: two.id, isCurrent: true }).program.isCurrent).toBe(true);
      expect(nextWorkout(replica).program?.id).toBe(two.id);
      const listed = listWorkouts(replica).programs;
      expect(listed.find(p => p.id === two.id)?.isCurrent).toBe(true);
      expect(listed.find(p => p.id === one.id)?.isCurrent).toBeUndefined();
      // Clearing it goes back to asking; clearing another program's pick does nothing.
      saveProgram(replica, { id: one.id, isCurrent: false });
      expect(nextWorkout(replica).program?.id).toBe(two.id);
      saveProgram(replica, { id: two.id, isCurrent: false });
      expect(() => nextWorkout(replica)).toThrow(/none is current/);
    });

    it('saves a program with no routines but says it is not current', () => {
      const empty = saveProgram(replica, { name: 'Empty', isCurrent: true });
      expect(empty.note).toMatch(/not made current/);
      expect(empty.program.isCurrent).toBeUndefined();
    });
  });

  describe('log_workout', () => {
    const now = new Date(2026, 9, 8, 20);

    it('writes a finished workout with what was done, all sets done, and records it as a workout', () => {
      const { workout } = logWorkout(ledgered, {
        startedAt: new Date(2026, 9, 7, 18).toISOString(),
        durationMinutes: 50,
        effort: 7,
        exercises: [
          { exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }, { weightKg: 80, reps: 7 }] },
          { exerciseId: FLY, sets: [{ weightKg: 15, reps: 12, note: ' slow ' }] },
        ],
      }, now);
      expect(workout).toMatchObject({ title: 'Workout', effort: 7, endedAt: new Date(2026, 9, 7, 18, 50).toISOString() });
      expect(workout.inProgress).toBeUndefined();
      expect(workout.exercises.map(e => e.sets.map(st => [st.weightKg, st.reps, st.done]))).toEqual([
        [[80, 8, true], [80, 7, true]], [[15, 12, true]],
      ]);
      expect(workout.exercises[1].sets[0].note).toBe('slow');
      expect(entries).toEqual([expect.objectContaining({ action: 'created', subject: 'workout', title: 'Workout' })]);
    });

    it('leaves it flagged for the phone to write to Apple Health, which this process cannot reach', () => {
      const { workout } = logWorkout(ledgered, {
        startedAt: new Date(2026, 9, 7, 18).toISOString(), durationMinutes: 30,
        exercises: [{ exerciseId: BENCH, sets: [{ reps: 5 }] }],
      }, now);
      expect(replica.workoutSession(workout.id)).toMatchObject({ healthWritePending: true, healthWorkoutId: null });
      expect(workout.inAppleHealth).toBeUndefined();
      // Said, so the agent can tell the person it reaches Health when the phone next opens.
      expect(workout.pendingAppleHealth).toBe(true);
    });

    it('refuses a second workout starting in the same minute, naming the first', () => {
      const input = { startedAt: new Date(2026, 9, 7, 18).toISOString(), exercises: [{ exerciseId: BENCH, sets: [{ reps: 5 }] }] };
      const { workout } = logWorkout(ledgered, input, now);
      expect(() => logWorkout(ledgered, { ...input, startedAt: new Date(2026, 9, 7, 18, 0, 40).toISOString() }, now))
        .toThrow(new RegExp(`id ${workout.id}`));
      expect(replica.workoutSessions('2026-10-07', '2026-10-07')).toHaveLength(1);
    });

    it('logs a superset as one, as save_routine says it', () => {
      const { workout } = logWorkout(ledgered, {
        startedAt: new Date(2026, 9, 7, 18).toISOString(),
        exercises: [
          { exerciseId: BENCH, sets: [{ reps: 8 }] },
          { exerciseId: FLY, sets: [{ reps: 12 }], supersetWithPrevious: true },
        ],
      }, now);
      const keys = replica.workoutSets(workout.id).map(st => st.supersetKey);
      expect(keys[0]).not.toBeNull();
      expect(keys).toEqual([keys[0], keys[0]]);
    });

    it('takes its title from the routine it followed', () => {
      const { routine } = saveRoutine(ledgered, { name: 'Push A' });
      const { workout } = logWorkout(ledgered, {
        startedAt: '2026-10-05', routineId: routine.id, exercises: [{ exerciseId: BENCH, sets: [{ reps: 5 }] }],
      }, now);
      expect(workout).toMatchObject({ title: 'Push A', routine: 'Push A', date: '2026-10-05' });
    });

    it('takes a bare date of today as now, not noon, so a morning workout can be logged', () => {
      const morning = new Date(2026, 9, 18, 8);
      const { workout } = logWorkout(ledgered, {
        startedAt: '2026-10-18', exercises: [{ exerciseId: BENCH, sets: [{ reps: 5 }] }],
      }, morning);
      expect(new Date(workout.startedAt).getTime()).toBe(morning.getTime());
      expect(() => logWorkout(ledgered, {
        startedAt: '2026-10-19', exercises: [{ exerciseId: BENCH, sets: [{ reps: 5 }] }],
      }, morning)).toThrow(/in the future/);
    });

    it('refuses a workout that has not happened, an unknown exercise and an unknown routine', () => {
      expect(() => logWorkout(ledgered, {
        startedAt: new Date(2026, 9, 9, 18).toISOString(), exercises: [{ exerciseId: BENCH, sets: [{ reps: 5 }] }],
      }, now)).toThrow(/has not happened|in the future/);
      expect(() => logWorkout(ledgered, {
        startedAt: '2026-10-05', exercises: [{ exerciseId: 'nope', sets: [{ reps: 5 }] }],
      }, now)).toThrow(/No exercise with id nope/);
      expect(() => logWorkout(ledgered, {
        startedAt: '2026-10-05', routineId: 'gone', exercises: [{ exerciseId: BENCH, sets: [{ reps: 5 }] }],
      }, now)).toThrow(/No routine with id gone/);
      expect(entries).toEqual([]);
    });
  });

  describe('update_workout and delete_workout', () => {
    const log = () => logWorkout(ledgered, {
      startedAt: new Date(2026, 9, 7, 18).toISOString(), durationMinutes: 40,
      exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }] }],
    }, new Date(2026, 9, 8)).workout;

    it('corrects the fields named, keeps the length when moving the start, and replaces sets whole', () => {
      const w = log();
      expect(replica.workoutSession(w.id)?.timesEdited).toBe(false);
      const moved = updateWorkout(ledgered, w.id, { startedAt: new Date(2026, 9, 6, 7).toISOString(), effort: 6 }).workout;
      expect(moved).toMatchObject({ effort: 6, endedAt: new Date(2026, 9, 6, 7, 40).toISOString() });
      // Recorded on the row, which carries it to the phone: a watch's copy
      // arriving later at the old times is then rewritten, never kept.
      expect(replica.workoutSession(w.id)?.timesEdited).toBe(true);
      const resetSets = updateWorkout(ledgered, w.id, { exercises: [{ exerciseId: FLY, sets: [{ weightKg: 10, reps: 15 }] }] }).workout;
      expect(resetSets.exercises.map(e => e.exerciseId)).toEqual([FLY]);
      expect(() => updateWorkout(ledgered, w.id, {})).toThrow(/Nothing to change/);
      expect(() => updateWorkout(ledgered, 'gone', { notes: 'x' })).toThrow(/No workout with id gone/);
    });

    it('reads an exercise named in two blocks in order, not the first set twice', () => {
      const w = logWorkout(ledgered, {
        startedAt: new Date(2026, 9, 7, 18).toISOString(), durationMinutes: 40,
        exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }, { weightKg: 80, reps: 8 }] }],
      }, new Date(2026, 9, 8)).workout;
      const first = new Date(2026, 9, 7, 18, 10).toISOString();
      const second = new Date(2026, 9, 7, 18, 20).toISOString();
      const rows = replica.workoutSets(w.id);
      mockRaw.runSync('UPDATE workout_sets SET completed_at = ? WHERE id = ?', [first, rows[0].id]);
      mockRaw.runSync('UPDATE workout_sets SET completed_at = ? WHERE id = ?', [second, rows[1].id]);
      replica.refresh();
      updateWorkout(ledgered, w.id, { exercises: [
        { exerciseId: BENCH, sets: [{ weightKg: 82, reps: 8 }] },
        { exerciseId: BENCH, sets: [{ weightKg: 84, reps: 8 }] },
      ] });
      expect(replica.workoutSets(w.id).map(s => [s.weightKg, s.completedAt])).toEqual([[82, first], [84, second]]);
    });

    it('moves a kept set time with the start when both are given', () => {
      const w = log();
      mockRaw.runSync('UPDATE workout_sets SET completed_at = ? WHERE session_id = ?', [new Date(2026, 9, 7, 18, 20).toISOString(), w.id]);
      replica.refresh();
      updateWorkout(ledgered, w.id, {
        startedAt: new Date(2026, 9, 6, 7).toISOString(),
        exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 85, reps: 8 }] }],
      });
      expect(replica.workoutSets(w.id)[0].completedAt).toBe(new Date(2026, 9, 6, 7, 20).toISOString());
    });

    it('keeps a set\'s note, RPE and kind when its sets are resent without them, and clears one sent as null', () => {
      const w = logWorkout(ledgered, {
        startedAt: new Date(2026, 9, 7, 18).toISOString(),
        exercises: [{ exerciseId: BENCH, sets: [{ kind: 'warmup', weightKg: 40, reps: 10 }, { weightKg: 85, reps: 5, rpe: 8, note: 'left shoulder twinge' }] }],
      }, new Date(2026, 9, 8)).workout;
      updateWorkout(ledgered, w.id, { exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 40, reps: 10 }, { weightKg: 87.5, reps: 5 }] }] });
      expect(replica.workoutSets(w.id).map(st => [st.kind, st.weightKg, st.rpe, st.note])).toEqual([
        ['warmup', 40, null, null],
        ['working', 87.5, 8, 'left shoulder twinge'],
      ]);
      updateWorkout(ledgered, w.id, { exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 40 }, { note: null, rpe: null }] }] });
      expect(replica.workoutSets(w.id).map(st => [st.reps, st.weightKg, st.rpe, st.note])).toEqual([
        [10, 40, null, null],
        [5, 87.5, null, null],
      ]);
    });

    it('moves a workout to a bare day at the time it started, not noon', () => {
      const w = log();
      const moved = updateWorkout(ledgered, w.id, { startedAt: '2026-10-06' }, new Date(2026, 9, 8)).workout;
      expect(moved.startedAt).toBe(new Date(2026, 9, 6, 18).toISOString());
      expect(moved.endedAt).toBe(new Date(2026, 9, 6, 18, 40).toISOString());
    });

    it('keeps an exercise\'s superset and a set\'s time when its sets are replaced', () => {
      const w = log();
      const done = '2026-10-07T18:20:00.000Z';
      mockRaw.runSync('UPDATE workout_sets SET superset_key = ?, completed_at = ? WHERE session_id = ?', ['ss-1', done, w.id]);
      replica.refresh();
      updateWorkout(ledgered, w.id, { exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 40, reps: 8 }, { weightKg: 45, reps: 8 }] }] });
      const sets = replica.workoutSets(w.id);
      expect(sets.map(s => [s.weightKg, s.supersetKey, s.completedAt])).toEqual([[40, 'ss-1', done], [45, 'ss-1', expect.any(String)]]);
      // An exercise the replacement adds has no superset to inherit.
      updateWorkout(ledgered, w.id, { exercises: [{ exerciseId: FLY, sets: [{ weightKg: 10, reps: 15 }] }] });
      expect(replica.workoutSets(w.id)[0].supersetKey).toBeNull();
    });

    it('moves the sets with the start, and refuses a start in the future', () => {
      const w = log();
      const before = replica.workoutSets(w.id)[0].completedAt!;
      updateWorkout(ledgered, w.id, { startedAt: new Date(2026, 9, 6, 18).toISOString() }, new Date(2026, 9, 8));
      const after = replica.workoutSets(w.id)[0].completedAt!;
      expect(new Date(before).getTime() - new Date(after).getTime()).toBe(24 * 3600 * 1000);
      expect(() => updateWorkout(ledgered, w.id, { startedAt: new Date(2026, 9, 20, 9).toISOString() }, new Date(2026, 9, 8)))
        .toThrow(/in the future/);
    });

    it('refuses to change or delete a workout in progress on the phone', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { useWorkoutStore } = require('../../../src/store/useWorkoutStore');
      useWorkoutStore.getState().initialize();
      const live = useWorkoutStore.getState().startSession({ title: 'Live' });
      expect(() => updateWorkout(ledgered, live.id, { notes: 'x' })).toThrow(/in progress on the phone/);
      expect(() => deleteWorkout(ledgered, live.id)).toThrow(/in progress on the phone/);
    });

    it('refuses a new time for, or a delete of, a workout the phone wrote to Apple Health, and allows the rest', () => {
      const w = log();
      // As the phone leaves it once Health has the workout.
      mockRaw.runSync('UPDATE workout_sessions SET health_workout_id = ?, health_write_pending = 0 WHERE id = ?', ['HK-1', w.id]);
      replica.refresh();
      expect(() => updateWorkout(ledgered, w.id, { startedAt: new Date(2026, 9, 6, 7).toISOString() }, new Date(2026, 9, 8)))
        .toThrow(/only the phone can correct/);
      expect(() => updateWorkout(ledgered, w.id, { durationMinutes: 55 })).toThrow(/only the phone can correct/);
      expect(updateWorkout(ledgered, w.id, { notes: 'Felt strong', effort: 8 }).workout)
        .toMatchObject({ notes: 'Felt strong', effort: 8, inAppleHealth: true });
      expect(() => deleteWorkout(ledgered, w.id)).toThrow(/only the phone can remove/);
      expect(replica.workoutSession(w.id)).toMatchObject({ healthWorkoutId: 'HK-1' });
    });

    it('leaves the workout row alone for a sets-only change, so a sync cannot send a stale copy over the phone\'s', () => {
      const w = log();
      const stamp = '2000-01-01T00:00:00.000Z';
      mockRaw.runSync('UPDATE workout_sessions SET updated_at = ? WHERE id = ?', [stamp, w.id]);
      replica.refresh();
      const updated = updateWorkout(ledgered, w.id, { exercises: [{ exerciseId: FLY, sets: [{ weightKg: 10, reps: 15 }] }] }).workout;
      expect(updated.exercises.map(e => e.exerciseId)).toEqual([FLY]);
      const row = () => mockRaw.getFirstSync<{ updated_at: string }>('SELECT updated_at FROM workout_sessions WHERE id = ?', [w.id]);
      expect(row()?.updated_at).toBe(stamp);
      updateWorkout(ledgered, w.id, { notes: 'Felt strong' });
      expect(row()?.updated_at).not.toBe(stamp);
    });

    it('deletes a finished workout with its sets, naming what it removed', () => {
      const w = log();
      const { removed, note } = deleteWorkout(ledgered, w.id);
      expect(removed.exercises[0].sets).toHaveLength(1);
      expect(note).toMatch(/cannot be restored/);
      expect(replica.workoutSession(w.id)).toBeNull();
      expect(entries.map(e => [e.action, e.subject])).toEqual([['created', 'workout'], ['cleared', 'workout']]);
    });
  });

  describe('scale_workout_weights', () => {
    const SQUAT = 'lib:back-squat';
    const log = (day: number) => logWorkout(ledgered, {
      startedAt: new Date(2026, 9, day, 18).toISOString(), durationMinutes: 40,
      exercises: [
        { exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }, { weightKg: 90, reps: 5, kind: 'amrap', note: 'grindy' }] },
        { exerciseId: SQUAT, sets: [{ weightKg: 100, reps: 5 }] },
      ],
    }, new Date(2026, 9, 20)).workout;
    const weights = (id: string) => replica.workoutSets(id).map(s => [s.exerciseId, s.weightKg]);

    it('only describes the change until apply is true', () => {
      const w = log(7);
      const preview = scaleWorkoutWeights(ledgered, { exerciseIds: [BENCH], factor: 0.5 });
      expect(preview).toMatchObject({ applied: false, sets: 2, workouts: [{ id: w.id, sets: 2 }] });
      expect(preview.workouts[0].example).toBe('Barbell bench press: 80 kg to 40 kg');
      expect(weights(w.id)).toEqual([[BENCH, 80], [BENCH, 90], [SQUAT, 100]]);
    });

    it('scales the named exercises across workouts and keeps every other field', () => {
      const a = log(7);
      const b = log(8);
      const result = scaleWorkoutWeights(ledgered, { exerciseIds: [BENCH], factor: 0.5, apply: true });
      expect(result).toMatchObject({ applied: true, sets: 4 });
      expect(weights(a.id)).toEqual([[BENCH, 40], [BENCH, 45], [SQUAT, 100]]);
      expect(weights(b.id)).toEqual([[BENCH, 40], [BENCH, 45], [SQUAT, 100]]);
      const sets = replica.workoutSets(a.id);
      expect(sets[1]).toMatchObject({ reps: 5, kind: 'amrap', note: 'grindy' });
      expect(sets[0].completedAt).not.toBeNull();
    });

    it('scales the weights inside a complex\'s rounds too', () => {
      const { exercise } = createExercise(replica, {
        name: 'Press and squat', kind: 'complex', equipment: 'other', primaryMuscles: [],
        parts: [{ exerciseId: BENCH, reps: 5 }, { exerciseId: SQUAT, reps: 5 }],
      });
      const w = logWorkout(replica, {
        startedAt: new Date(2026, 9, 7, 18).toISOString(),
        exercises: [{ exerciseId: exercise.id, sets: [{ parts: [{ exerciseId: BENCH, weightKg: 60, reps: 5 }, { exerciseId: SQUAT, weightKg: 100, reps: 5 }] }] }],
      }, new Date(2026, 9, 20)).workout;
      const result = scaleWorkoutWeights(ledgered, { exerciseIds: [BENCH], factor: 0.5, apply: true });
      expect(result.sets).toBe(1);
      expect(replica.workoutSets(w.id)[0].parts?.map(p => p.weightKg)).toEqual([30, 100]);
    });

    it('leaves a workout with nothing to change alone, honors the range, and refuses nonsense', () => {
      const old = log(2);
      const recent = log(9);
      const stamp = '2000-01-01T00:00:00.000Z';
      mockRaw.runSync('UPDATE workout_sessions SET updated_at = ? WHERE id = ?', [stamp, recent.id]);
      replica.refresh();
      const result = scaleWorkoutWeights(ledgered, { exerciseIds: [BENCH], factor: 2, from: '2026-10-05', to: '2026-10-20', apply: true });
      expect(result.workouts.map(x => x.id)).toEqual([recent.id]);
      expect(weights(old.id)).toEqual([[BENCH, 80], [BENCH, 90], [SQUAT, 100]]);
      // A sets-only rewrite does not restamp the session, or a sync could send a stale copy over the phone's.
      expect(mockRaw.getFirstSync<{ updated_at: string }>('SELECT updated_at FROM workout_sessions WHERE id = ?', [recent.id])?.updated_at).toBe(stamp);
      expect(() => scaleWorkoutWeights(ledgered, { exerciseIds: [BENCH], factor: 1 })).toThrow(/not 1/);
      expect(() => scaleWorkoutWeights(ledgered, { exerciseIds: [BENCH], factor: 0 })).toThrow(/above 0/);
      expect(() => scaleWorkoutWeights(ledgered, { exerciseIds: ['nope'], factor: 0.5 })).toThrow(/No exercise with id nope/);
    });

    it('skips a workout still in progress on the phone', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { useWorkoutStore } = require('../../../src/store/useWorkoutStore');
      useWorkoutStore.getState().initialize();
      const live = useWorkoutStore.getState().startSession({ title: 'Live' });
      useWorkoutStore.getState().logSet(live.id, { exerciseId: BENCH, kind: 'working', weightKg: 60, reps: 5 });
      replica.refresh();
      const result = scaleWorkoutWeights(ledgered, { exerciseIds: [BENCH], factor: 0.5, apply: true });
      expect(result).toMatchObject({ sets: 0, skippedInProgress: 1 });
      expect(replica.workoutSets(live.id)[0].weightKg).toBe(60);
    });
  });

  // The person agrees to these lines and never sees the arguments, so each one
  // names everything the call would change, and nothing it wouldn't.
  describe('what each preview says', () => {
    const SQUAT = 'lib:back-squat';
    const day = new Date(2026, 9, 7, 18).toISOString();
    /** The lines a write tool answers with, from the same dry run the server makes (server.ts, `preview`). */
    const willDo = (write: (r: typeof replica) => unknown): string[] =>
      describeEffects(replica.dryRun(() => write(replica)).effects, replica.dayKeyOf);
    const push = () => saveRoutine(ledgered, { name: 'Push', exercises: [{ exerciseId: BENCH, sets: [{ repsMin: 5, repsMax: 8 }] }] }).routine;

    it('an exercise: what it changes, and when it comes back from the archive', () => {
      const { exercise } = createExercise(replica, { name: 'Tib bar raise', kind: 'weight_reps', equipment: 'other', primaryMuscles: [] });
      expect(willDo(r => createExercise(r, { name: 'Preview exercise', kind: 'distance', equipment: 'other', primaryMuscles: [] }))).toEqual(['Add the exercise "Preview exercise"']);
      expect(willDo(r => updateExercise(r, exercise.id, { name: 'Tibialis raise', equipment: 'other', archived: true })))
        .toEqual(['Change the exercise "Tib bar raise": name from "Tib bar raise" to "Tibialis raise"; archived']);
      updateExercise(replica, exercise.id, { archived: true });
      expect(willDo(r => updateExercise(r, exercise.id, { notes: 'Slow' }))).toEqual(['Change the exercise "Tib bar raise": notes from "" to "Slow"']);
      expect(willDo(r => updateExercise(r, exercise.id, { archived: false }))).toEqual(['Change the exercise "Tib bar raise": restored from the archive']);
      expect(willDo(r => updateExercise(r, BENCH, { otherNames: ['Bench'] }))).toEqual(['Change the exercise "Barbell bench press": other names from 0 to 1']);
    });

    it('a routine: its plan, name, group and archive, and nothing when the save changes nothing', () => {
      const routine = push();
      const same = [{ exerciseId: BENCH, sets: [{ repsMin: 5, repsMax: 8 }] }];
      expect(willDo(r => saveRoutine(r, { name: 'Pull', exercises: same, group: 'Strength' }))).toEqual(['Add the routine "Pull" (1 exercise, in Strength)']);
      expect(willDo(r => saveRoutine(r, { id: routine.id, name: 'Push A', group: 'Strength', archived: true, exercises: [...same, { exerciseId: FLY, sets: [{}, {}] }] })))
        .toEqual(['Change the routine "Push": Added Cable fly; renamed to "Push A"; moved to the group "Strength"; archived']);
      expect(willDo(r => saveRoutine(r, { id: routine.id, exercises: [{ exerciseId: BENCH, sets: [{ repsMin: 5, repsMax: 8 }, { repsMin: 5, repsMax: 8 }] }] })))
        .toEqual(['Change the routine "Push": Barbell bench press 1 → 2 sets']);
      // A detail History has no words for is still said to change.
      expect(willDo(r => saveRoutine(r, { id: routine.id, exercises: [{ ...same[0], alternateId: FLY }] })))
        .toEqual(['Change the routine "Push": details of its planned sets changed']);
      expect(willDo(r => saveRoutine(r, { id: routine.id, name: 'Push', exercises: same }))).toEqual([]);
    });

    it('a routine group: a rename onto another group says the two are joined', () => {
      saveRoutineGroup(replica, { name: 'Preview one' });
      saveRoutineGroup(replica, { name: 'Preview two' });
      expect(willDo(r => saveRoutineGroup(r, { name: 'Preview one', renameTo: 'Preview three' }))).toEqual(['Rename the routine group "Preview one" to "Preview three"']);
      expect(willDo(r => saveRoutineGroup(r, { name: 'Preview one', renameTo: 'preview one' }))).toEqual(['Rename the routine group "Preview one" to "preview one"']);
      expect(willDo(r => saveRoutineGroup(r, { name: 'Preview one', renameTo: 'Preview two' })))
        .toEqual(['Move the routines in the group "Preview one" to "Preview two", and remove "Preview one"']);
    });

    it('a merge: what moves over, and that the copy is deleted', () => {
      const from = push();
      const into = saveRoutine(ledgered, { name: 'Push day', exercises: [{ exerciseId: BENCH, sets: [{}] }] }).routine;
      expect(willDo(r => mergeRoutinesOut(r, { fromId: from.id, intoId: into.id })))
        .toEqual(['Merge the routine "Push" into "Push day" as its earlier history. Its workouts, its place in any program and its open tasks move over, and "Push" is deleted. It cannot be undone from here.']);
    });

    it('a gym: the equipment by name, the dumbbells, an exercise\'s settings and the default', () => {
      const home = saveGym(ledgered, { name: 'Home', equipment: ['dumbbell'], isDefault: true }).gym;
      const club = saveGym(ledgered, { name: 'Club', equipment: ['barbell', 'cable'] }).gym;
      expect(willDo(r => saveGym(r, { id: club.id, equipment: ['barbell', 'leg_press'], dumbbells: { minKg: 2, maxKg: 40, stepKg: 2 }, exerciseNotes: [{ exerciseId: FLY, notes: 'Pin 6' }], isDefault: true })))
        .toEqual(['Change the gym "Club": equipment added: Leg press; equipment removed: Cable; dumbbells 2 to 40 kg, 2 kg apart; settings for Cable fly; made the default gym in place of "Home"']);
      expect(willDo(r => saveGym(r, { id: home.id, isDefault: false }))).toEqual(['Change the gym "Home": no longer the default gym']);
      expect(willDo(r => saveGym(r, { id: club.id, isDefault: false }))).toEqual([]);
      expect(willDo(r => saveGym(r, { name: 'Hotel', isDefault: true }))).toEqual(['Add the gym "Hotel" (0 kinds of equipment; made the default gym in place of "Home")']);
      // The dry run put the default back, in memory as well as in the database.
      expect(replica.defaultGymId()).toBe(home.id);
      deleteGym(replica, home.id);
    });

    it('a program: its structure, training maxes, a new cycle, and which one is current', () => {
      const routine = push();
      const a = saveProgram(ledgered, { name: 'Block A', routineIds: [routine.id], weeks: 4, isCurrent: true }).program;
      const b = saveProgram(ledgered, { name: 'Block B', routineIds: [routine.id] }).program;
      expect(willDo(r => saveProgram(r, { id: a.id, weeks: 6, trainingMaxes: [{ exerciseId: BENCH, kg: 100 }], startNextCycle: true }, new Date(2026, 9, 7, 12))))
        .toEqual(['Change the program "Block A": 4 weeks → 6 weeks; training maxes set to Barbell bench press 100 kg; its weeks counted again from 2026-10-07']);
      expect(willDo(r => saveProgram(r, { id: b.id, isCurrent: true }))).toEqual(['Make "Block B" the current program in place of "Block A"']);
      expect(willDo(r => saveProgram(r, { id: a.id, isCurrent: false }))).toEqual(['Stop "Block A" being the current program']);
      expect(willDo(r => saveProgram(r, { id: a.id, isCurrent: true }))).toEqual([]);
      expect(willDo(r => saveProgram(r, { name: 'Block C', routineIds: [routine.id], weeks: 1 }))).toEqual(['Add the program "Block C" (1 routine; 1 week)']);
      expect(replica.currentProgramId()).toBe(a.id);
      replica.setCurrentProgramId(null);
    });

    it('a workout: the day it moves to, its new figures, and only what differs', () => {
      const now = new Date(2026, 9, 20);
      const exercises = [{ exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }, { weightKg: 80, reps: 8 }] }];
      expect(willDo(r => logWorkout(r, { title: 'Push', startedAt: day, exercises }, now))).toEqual(['Log the workout "Push" on 2026-10-07 with 2 sets']);
      const { workout } = logWorkout(ledgered, { title: 'Push', startedAt: day, durationMinutes: 40, exercises }, now);
      expect(willDo(r => updateWorkout(r, workout.id, { exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }, { weightKg: 75, reps: 8 }] }] }, now)))
        .toEqual(['Change the workout "Push" on 2026-10-07: 1 of its 2 sets changed (Barbell bench press 80 kg × 8 reps to 75 kg × 8 reps)']);
      expect(willDo(r => updateWorkout(r, workout.id, { startedAt: '2026-10-08', durationMinutes: 50, title: 'Push A', effort: 7 }, now)))
        .toEqual(['Change the workout "Push" on 2026-10-07: renamed to "Push A"; moved to 2026-10-08 at 6:00 PM; length from 40 to 50 minutes; effort from none to 7']);
      expect(willDo(r => updateWorkout(r, workout.id, { exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }] }] }, now)))
        .toEqual(['Change the workout "Push" on 2026-10-07: sets from 2 to 1']);
      expect(willDo(r => updateWorkout(r, workout.id, { exercises }, now))).toEqual([]);
      expect(willDo(r => deleteWorkout(r, workout.id))).toEqual(['Delete the workout "Push" from 2026-10-07 and its 2 sets. It cannot be restored from here.']);
    });

    it('scaling weights: one line for every workout it touches, with the factor, the days and an example', () => {
      const now = new Date(2026, 9, 20);
      for (const d of [7, 9]) {
        logWorkout(ledgered, {
          startedAt: new Date(2026, 9, d, 18).toISOString(),
          exercises: [{ exerciseId: BENCH, sets: [{ weightKg: 80, reps: 8 }, { weightKg: 90, reps: 5 }] }, { exerciseId: SQUAT, sets: [{ weightKg: 100, reps: 5 }] }],
        }, now);
      }
      entries.length = 0;
      const range = { from: '2026-10-01', to: '2026-10-20' };
      expect(willDo(r => scaleWorkoutWeights(r, { ...range, exerciseIds: [BENCH], factor: 0.5, apply: true })))
        .toEqual(['Multiply the recorded weights of Barbell bench press by 0.5 in 2 finished workouts (4 sets) from 2026-10-07 to 2026-10-09. For example, Barbell bench press: 80 kg to 40 kg on 2026-10-09.']);
      expect(willDo(r => scaleWorkoutWeights(r, { ...range, exerciseIds: [FLY], factor: 0.5, apply: true }))).toEqual([]);
      scaleWorkoutWeights(ledgered, { ...range, exerciseIds: [BENCH], factor: 0.5, apply: true });
      expect(entries).toEqual([expect.objectContaining({ action: 'edited', subject: 'workout', title: 'Workout', count: 2 })]);
    });
  });
});
