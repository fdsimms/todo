import type { WorkoutSession, WorkoutSet } from '../types';
import { setsShorthand, workoutSheetPayload, workoutSheetRows } from '../utils/workoutSheet';
import { unitToKg } from '../utils/weightLog';

const lb = (n: number) => unitToKg(n, 'lb');

const session = (over: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id: 's1', routineId: null, programId: null, taskId: null, title: 'Pull / Push / Legs',
  startedAt: new Date(2026, 11, 2, 16, 39, 0).toISOString(),
  endedAt: new Date(2026, 11, 2, 17, 30, 0).toISOString(),
  notes: '', effort: null, healthWorkoutId: null, healthWritePending: false, measuredOnWatch: false, timesEdited: false,
  ...over,
});

let n = 0;
const set = (over: Partial<WorkoutSet>): WorkoutSet => ({
  id: `x${n++}`, sessionId: 's1', exerciseId: 'lib:goblet-squat', position: 0, setIndex: 0, kind: 'working',
  weightKg: null, reps: null, durationSeconds: null, distanceM: null, rpe: null,
  completedAt: '2026-12-02T21:00:00.000Z', supersetKey: null, note: null, ...over,
});

describe('setsShorthand', () => {
  it('writes the weight once, then the reps', () => {
    const sets = [10, 9, 9].map((reps, i) => set({ setIndex: i, weightKg: lb(95), reps }));
    expect(setsShorthand(sets, 'weight_reps', 'lb', 'm', [])).toBe('95 × 10, 9, 9');
  });

  it('starts a new group where the weight changes', () => {
    const sets = [
      set({ weightKg: lb(35), reps: 4 }),
      set({ setIndex: 1, weightKg: lb(30), reps: 6 }),
      set({ setIndex: 2, weightKg: lb(30), reps: 8 }),
      set({ setIndex: 3, weightKg: lb(30), reps: 8 }),
    ];
    expect(setsShorthand(sets, 'weight_reps', 'lb', 'm', [])).toBe('35 × 4 · 30 × 6, 8, 8');
  });

  it('writes the weight in the unit asked for', () => {
    expect(setsShorthand([set({ weightKg: 50, reps: 5 })], 'weight_reps', 'kg', 'm', [])).toBe('50 × 5');
  });

  it('says BW for a body-moved exercise, with an added load or an assist named', () => {
    const bare = [5, 5, 4].map((reps, i) => set({ setIndex: i, reps }));
    expect(setsShorthand(bare, 'bodyweight_reps', 'lb', 'm', [])).toBe('BW × 5, 5, 4');
    expect(setsShorthand([set({ weightKg: lb(25), reps: 8 })], 'bodyweight_reps', 'lb', 'm', [])).toBe('BW + 25 × 8');
    expect(setsShorthand([set({ weightKg: lb(30), reps: 6 })], 'assisted_reps', 'lb', 'm', [])).toBe('assisted 30 × 6');
  });

  it('marks a warm-up so it is not counted as a working set', () => {
    const sets = [
      set({ kind: 'warmup', weightKg: lb(45), reps: 10 }),
      set({ setIndex: 1, weightKg: lb(95), reps: 10 }),
      set({ setIndex: 2, weightKg: lb(95), reps: 9 }),
    ];
    expect(setsShorthand(sets, 'weight_reps', 'lb', 'm', [])).toBe('warm-up 45 × 10 · 95 × 10, 9');
  });

  it('marks a set taken to failure', () => {
    expect(setsShorthand([set({ kind: 'amrap', weightKg: lb(95), reps: 12 })], 'weight_reps', 'lb', 'm', [])).toBe('95 × 12 (AMRAP)');
  });

  it('writes timed and distance sets', () => {
    expect(setsShorthand([set({ durationSeconds: 45 }), set({ durationSeconds: 90 })], 'duration', 'lb', 'm', [])).toBe('45s, 1:30');
    expect(setsShorthand([set({ distanceM: 400 })], 'distance', 'lb', 'm', [])).toBe('400 m');
    expect(setsShorthand([set({ distanceM: 5000 })], 'distance', 'lb', 'm', [])).toBe('5 km');
    expect(setsShorthand([set({ weightKg: lb(100), distanceM: 20 })], 'weight_distance', 'lb', 'm', [])).toBe('100 × 20 m');
  });

  it('shows a missing rep count as a question mark rather than leaving it out', () => {
    expect(setsShorthand([set({ weightKg: lb(95), reps: null })], 'weight_reps', 'lb', 'm', [])).toBe('95 × ?');
  });
});

describe('workoutSheetRows', () => {
  it('writes one row per exercise, in the order done, with a local date', () => {
    const sets = [
      set({ position: 1, exerciseId: 'lib:pull-up', reps: 5 }),
      set({ position: 0, weightKg: lb(95), reps: 10 }),
      set({ position: 0, setIndex: 1, weightKg: lb(95), reps: 9 }),
      set({ position: 1, setIndex: 1, exerciseId: 'lib:pull-up', reps: 4 }),
    ];
    const rows = workoutSheetRows(session(), sets, [], 'lb', 'm');
    expect(rows).toEqual([
      { key: 's1:lib:goblet-squat', date: '2026-12-02', workout: 'Pull / Push / Legs', exercise: 'Goblet squat', sets: '95 × 10, 9', notes: '' },
      { key: 's1:lib:pull-up', date: '2026-12-02', workout: 'Pull / Push / Legs', exercise: 'Pull-up', sets: 'BW × 5, 4', notes: '' },
    ]);
  });

  it('leaves out sets that were never done, and an exercise with none done', () => {
    const sets = [
      set({ weightKg: lb(95), reps: 10 }),
      set({ setIndex: 1, weightKg: lb(95), reps: 9, completedAt: null }),
      set({ position: 1, exerciseId: 'lib:pull-up', reps: 5, completedAt: null }),
    ];
    const rows = workoutSheetRows(session(), sets, [], 'lb', 'm');
    expect(rows.map(r => r.exercise)).toEqual(['Goblet squat']);
    expect(rows[0].sets).toBe('95 × 10');
  });

  it('is one row when an exercise is done in two blocks', () => {
    const sets = [
      set({ position: 0, weightKg: lb(95), reps: 10 }),
      set({ position: 1, exerciseId: 'lib:pull-up', reps: 5 }),
      set({ position: 2, weightKg: lb(95), reps: 9 }),
    ];
    const rows = workoutSheetRows(session(), sets, [], 'lb', 'm');
    expect(rows.map(r => r.exercise)).toEqual(['Goblet squat', 'Pull-up']);
    expect(rows[0].sets).toBe('95 × 10, 9');
  });

  it('has no rows for a workout still in progress', () => {
    expect(workoutSheetRows(session({ endedAt: null }), [set({ weightKg: lb(95), reps: 10 })], [], 'lb', 'm')).toEqual([]);
  });

  it('carries set notes and RPEs, and the workout note on the first row only', () => {
    const sets = [
      set({ weightKg: lb(95), reps: 10, note: 'felt heavy', rpe: 8 }),
      set({ setIndex: 1, weightKg: lb(95), reps: 9, note: 'felt heavy', rpe: 9 }),
      set({ position: 1, exerciseId: 'lib:pull-up', reps: 5 }),
    ];
    const rows = workoutSheetRows(session({ notes: 'slept badly' }), sets, [], 'lb', 'm');
    expect(rows[0].notes).toBe('Workout: slept badly; felt heavy; RPE 8, 9');
    expect(rows[1].notes).toBe('');
  });

  it('names an exercise it cannot find rather than dropping its sets', () => {
    const rows = workoutSheetRows(session(), [set({ exerciseId: 'gone', weightKg: lb(95), reps: 10 })], [], 'lb', 'm');
    expect(rows[0].exercise).toBe('Unknown exercise');
  });

  it('dates the workout by the day it started, in local time', () => {
    const late = session({ startedAt: new Date(2026, 11, 2, 23, 50, 0).toISOString(), endedAt: new Date(2026, 11, 3, 0, 40, 0).toISOString() });
    expect(workoutSheetRows(late, [set({ weightKg: lb(95), reps: 10 })], [], 'lb', 'm')[0].date).toBe('2026-12-02');
  });
});

describe('workoutSheetPayload', () => {
  it('is versioned and carries the unit', () => {
    const payload = workoutSheetPayload(session(), [set({ weightKg: lb(95), reps: 10 })], [], 'lb', 'm');
    expect(payload).toMatchObject({ version: 1, unit: 'lb' });
    expect(payload!.rows).toHaveLength(1);
  });

  it('is null when there is nothing to send', () => {
    expect(workoutSheetPayload(session(), [], [], 'lb', 'm')).toBeNull();
    expect(workoutSheetPayload(session({ endedAt: null }), [set({ reps: 5 })], [], 'lb', 'm')).toBeNull();
  });
});

describe('a complex in the sheet', () => {
  const squat = { exerciseId: 'lib:goblet-squat', name: 'Goblet squat', kind: 'weight_reps' } as never;
  const carry = { exerciseId: 'lib:farmers-carry', name: 'Farmer\'s carry', kind: 'distance' } as never;
  const eagles = { id: 'c1', name: 'Eagles', kind: 'complex' } as never;
  const parts = (kg: number) => [
    { exerciseId: 'lib:goblet-squat', weightKg: kg, reps: 12, durationSeconds: null, distanceM: null },
    { exerciseId: 'lib:farmers-carry', weightKg: null, reps: null, durationSeconds: null, distanceM: 12 },
    { exerciseId: 'lib:goblet-squat', weightKg: kg, reps: 12, durationSeconds: null, distanceM: null },
  ];
  const catalog = [squat, carry, eagles];

  it('reads a round as its parts in order, rounds apart', () => {
    const rounds = [set({ exerciseId: 'c1', parts: parts(20) }), set({ exerciseId: 'c1', parts: parts(24) })];
    expect(setsShorthand(rounds, 'complex', 'kg', 'm', catalog)).toBe(
      "Goblet squat 20 kg × 12 + Farmer’s carry 12 m + Goblet squat 20 kg × 12 · Goblet squat 24 kg × 12 + Farmer’s carry 12 m + Goblet squat 24 kg × 12",
    );
  });

  it('shows distances in feet when that is the unit', () => {
    expect(setsShorthand([set({ exerciseId: 'c1', parts: parts(20) })], 'complex', 'kg', 'ft', catalog)).toContain("Farmer’s carry 39 ft");
  });
});
