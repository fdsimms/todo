import { routineItemsFromSets } from '../utils/workoutRoutine';
import type { ComplexPart, ExerciseKind } from '../types';
import {
  COMPLEX_PARTS_MAX, blankPart, matchesPlan, partsProblem, readParts, roundPartsFor, withPart,
} from '../utils/workoutComplex';
import { formatComplexRound } from '../utils/workoutComplexText';
import { plannedSetsFor, setFieldsFor, formatSetLine } from '../utils/workoutSession';
import type { WorkoutSet } from '../types';

const part = (exerciseId: string, extra: Partial<ComplexPart> = {}): ComplexPart => ({ ...blankPart(exerciseId), ...extra });
const kinds: Record<string, ExerciseKind> = { squat: 'weight_reps', carry: 'weight_distance', eagles: 'complex' };
const kindOf = (id: string): ExerciseKind | null => kinds[id] ?? null;

describe('readParts', () => {
  it('reads stored JSON, drops a part with no exercise and reads nothing as null', () => {
    const raw = JSON.stringify([{ exerciseId: 'squat', reps: 12 }, { reps: 3 }, { exerciseId: 'carry', distanceM: 12, weightKg: -1 }]);
    expect(readParts(raw)).toEqual([part('squat', { reps: 12 }), part('carry', { distanceM: 12 })]);
    expect(readParts(null)).toBeNull();
    expect(readParts('not json')).toBeNull();
    expect(readParts('[]')).toBeNull();
    expect(readParts('{"a":1}')).toBeNull();
  });

  it('keeps at most the most parts a complex holds', () => {
    const many = Array.from({ length: COMPLEX_PARTS_MAX + 3 }, () => ({ exerciseId: 'squat' }));
    expect(readParts(many)).toHaveLength(COMPLEX_PARTS_MAX);
  });
});

describe('partsProblem', () => {
  it('needs two to eight parts that exist and are not complexes', () => {
    expect(partsProblem([part('squat')], kindOf)).toMatch(/at least two/);
    expect(partsProblem([part('squat'), part('carry')], kindOf)).toBeNull();
    expect(partsProblem([part('squat'), part('squat')], kindOf)).toBeNull();
    expect(partsProblem([part('squat'), part('gone')], kindOf)).toMatch(/no longer exists/);
    expect(partsProblem([part('squat'), part('eagles')], kindOf)).toMatch(/another complex/);
    expect(partsProblem(Array.from({ length: COMPLEX_PARTS_MAX + 1 }, () => part('squat')), kindOf)).toMatch(/up to/);
  });
});

describe('roundPartsFor', () => {
  const plan = [part('squat', { reps: 12 }), part('carry', { distanceM: 12 }), part('squat', { reps: 12 })];

  it('lays the plan out with no weight when there is no last time', () => {
    expect(roundPartsFor(plan, null)).toEqual(plan);
  });

  it('takes weights and figures from the same part last time, only where the exercise matches', () => {
    const last = [part('squat', { weightKg: 20, reps: 10 }), part('squat', { weightKg: 99 }), part('squat', { weightKg: 18, reps: 12 })];
    const round = roundPartsFor(plan, last);
    expect(round[0]).toMatchObject({ weightKg: 20, reps: 10 });
    // Last time's second part was a different exercise, so nothing carries onto the carry.
    expect(round[1]).toMatchObject({ weightKg: null, distanceM: 12 });
    expect(round[2]).toMatchObject({ weightKg: 18, reps: 12 });
  });
});

describe('a complex as a set', () => {
  it('is one planned round per target, with the round\'s own figures empty', () => {
    const plan = [part('squat', { reps: 12 }), part('carry', { distanceM: 12 })];
    const rounds = plannedSetsFor(
      { targets: [{ kind: 'working', repsMin: null, repsMax: null }, { kind: 'warmup', repsMin: null, repsMax: null }] },
      [], undefined, plan,
    );
    expect(rounds).toHaveLength(2);
    expect(rounds.every(r => r.weightKg === null && r.reps === null && r.parts?.length === 2)).toBe(true);
    // A warm-up round makes no sense for a complex, so it is laid out as a working one.
    expect(rounds[1].kind).toBe('working');
  });

  it('matches last time\'s round by position, carrying its weights', () => {
    const last: WorkoutSet = {
      id: 'a', sessionId: 's', exerciseId: 'eagles', position: 0, setIndex: 0, kind: 'working', weightKg: null, reps: null,
      durationSeconds: null, distanceM: null, rpe: null, completedAt: '2026-01-01T10:00:00', supersetKey: null, note: null,
      parts: [part('squat', { weightKg: 20, reps: 12 }), part('carry', { weightKg: 32, distanceM: 12 })],
    };
    const [round] = plannedSetsFor(
      { targets: [{ kind: 'working', repsMin: null, repsMax: null }] }, [last], undefined,
      [part('squat', { reps: 12 }), part('carry', { distanceM: 12 })],
    );
    expect(round.parts?.map(p => p.weightKg)).toEqual([20, 32]);
  });

  it('has no cells of its own and no line of its own', () => {
    expect(setFieldsFor('complex')).toEqual([]);
    expect(formatSetLine({ weightKg: null, reps: null, durationSeconds: null, distanceM: null }, 'complex', 'kg', 'm')).toBeNull();
  });
});

describe('formatComplexRound', () => {
  it('is one line per part, in the part\'s own exercise\'s terms', () => {
    const lines = formatComplexRound(
      [part('squat', { weightKg: 20, reps: 12 }), part('carry', { weightKg: 32, distanceM: 12 }), part('squat', { reps: 12 })],
      id => kinds[id], 'kg', 'm',
    );
    expect(lines).toEqual(['20 kg × 12', '32 kg × 12 m', '12 reps']);
  });
});

describe('matchesPlan and withPart', () => {
  it('compares exercises in order', () => {
    const plan = [part('squat'), part('carry')];
    expect(matchesPlan([part('squat', { reps: 3 }), part('carry')], plan)).toBe(true);
    expect(matchesPlan([part('carry'), part('squat')], plan)).toBe(false);
    expect(matchesPlan(null, plan)).toBe(false);
  });

  it('changes one part and leaves the rest', () => {
    const parts = [part('squat'), part('carry')];
    expect(withPart(parts, 1, { distanceM: 20 })).toEqual([parts[0], { ...parts[1], distanceM: 20 }]);
    expect(withPart(parts, 5, { distanceM: 20 })).toEqual(parts);
  });
});

describe('a routine saved from a finished complex', () => {
  it('plans one reps-free working round per round done', () => {
    const round = (i: number) => ({
      id: `r${i}`, sessionId: 's', exerciseId: 'c1', position: 0, setIndex: i, kind: 'working' as const, weightKg: null, reps: null,
      durationSeconds: null, distanceM: null, rpe: null, completedAt: '2026-12-02T10:00:00.000Z', supersetKey: null, note: null,
      parts: [{ exerciseId: 'squat', weightKg: 20, reps: 12, durationSeconds: null, distanceM: null }],
    });
    const items = routineItemsFromSets([round(0), round(1)]);
    expect(items).toHaveLength(1);
    expect(items[0].targets.map(t => [t.kind, t.repsMin, t.weightKg])).toEqual([['working', null, undefined], ['working', null, undefined]]);
  });
});

