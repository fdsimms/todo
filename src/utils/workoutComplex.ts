import type { ComplexPart, ExerciseKind } from '../types/workouts';

/**
 * Complexes: a trainer's combination ("eagles": 12 squats, a carry, 12 more
 * squats) done in order as one round. The exercise holds the parts
 * (`Exercise.parts`, the plan) and each set of it is one round, holding what
 * every part came to (`WorkoutSet.parts`), so a round is ticked, rested and
 * counted as one set and nothing that reads sets has to know about parts.
 * Rules and the reasoning: docs/arch/workouts.md, "Complexes".
 */

/** The most parts one complex holds. A round past this stops fitting a phone's card. */
export const COMPLEX_PARTS_MAX = 8;

export const isComplexKind = (kind: ExerciseKind): boolean => kind === 'complex';

const numOrNull = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;

/**
 * Parts as stored (a JSON string, or the array already parsed). Resolve or
 * shrug like every reader in `workoutData.ts`: a part with no exercise is
 * dropped, and nothing readable is null rather than an empty list.
 */
export function readParts(raw: unknown): ComplexPart[] | null {
  let value: unknown = raw;
  if (typeof raw === 'string') {
    if (!raw) return null;
    try { value = JSON.parse(raw); } catch { return null; }
  }
  if (!Array.isArray(value)) return null;
  const parts: ComplexPart[] = [];
  for (const p of value) {
    if (!p || typeof p !== 'object') continue;
    const o = p as Record<string, unknown>;
    if (typeof o.exerciseId !== 'string' || o.exerciseId === '') continue;
    parts.push({
      exerciseId: o.exerciseId,
      weightKg: numOrNull(o.weightKg),
      reps: numOrNull(o.reps),
      durationSeconds: numOrNull(o.durationSeconds),
      distanceM: numOrNull(o.distanceM),
    });
  }
  return parts.length > 0 ? parts.slice(0, COMPLEX_PARTS_MAX) : null;
}

/** A part of an exercise with nothing filled in yet. */
export const blankPart = (exerciseId: string): ComplexPart => (
  { exerciseId, weightKg: null, reps: null, durationSeconds: null, distanceM: null }
);

/**
 * Why a list of parts can't be a complex's, in words for the editor, or null
 * when it can. `kindOf` is the part exercise's kind; a complex inside a
 * complex is refused because a round would then have no flat list of figures.
 */
export function partsProblem(
  parts: readonly ComplexPart[],
  kindOf: (exerciseId: string) => ExerciseKind | null,
): string | null {
  if (parts.length < 2) return 'Add at least two parts.';
  if (parts.length > COMPLEX_PARTS_MAX) return `A complex can have up to ${COMPLEX_PARTS_MAX} parts.`;
  for (const p of parts) {
    const kind = kindOf(p.exerciseId);
    if (kind === null) return 'One of the parts is an exercise that no longer exists.';
    if (kind === 'complex') return 'A part can’t be another complex.';
  }
  return null;
}

/**
 * A round laid out for one set: each part's target from the plan, with the
 * weight (and any figure the plan leaves blank) from the same part of last
 * time's matching round, but only where that part was the same exercise, so
 * editing the plan never carries a squat's weight onto a carry.
 */
export function roundPartsFor(
  plan: readonly ComplexPart[],
  last: readonly ComplexPart[] | null | undefined,
): ComplexPart[] {
  return plan.map((p, i) => {
    const before = last?.[i]?.exerciseId === p.exerciseId ? last[i] : null;
    return {
      exerciseId: p.exerciseId,
      weightKg: p.weightKg ?? before?.weightKg ?? null,
      reps: before?.reps ?? p.reps,
      durationSeconds: before?.durationSeconds ?? p.durationSeconds,
      distanceM: before?.distanceM ?? p.distanceM,
    };
  });
}

/** The values of one part changed, as a new list. A part past the end is ignored. */
export function withPart(
  parts: readonly ComplexPart[],
  index: number,
  patch: Partial<Omit<ComplexPart, 'exerciseId'>>,
): ComplexPart[] {
  return parts.map((p, i) => (i === index ? { ...p, ...patch } : p));
}

/** A round kept when its parts still match the plan's exercises, in order. */
export function matchesPlan(parts: readonly ComplexPart[] | null | undefined, plan: readonly ComplexPart[]): boolean {
  return !!parts && parts.length === plan.length && parts.every((p, i) => p.exerciseId === plan[i].exerciseId);
}
