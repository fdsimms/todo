import type { ComplexPart, ExerciseKind, WorkoutSet } from '../types/workouts';
import type { WeightUnit } from './weightLog';
import type { DistanceUnit } from './distanceUnit';
import { formatSetLine, setFieldsFor } from './workoutSession';

// What a complex's rounds read as. Apart from `workoutComplex.ts` so that file can be
// imported by `workoutSession.ts` (which lays rounds out) without a cycle.

/**
 * A round as one line per part ("50 × 12", "70 × 40 m"), a part with nothing
 * filled in giving an empty string. One line each, never joined, so a phone
 * doesn't wrap one mid-figure.
 */
export function formatComplexRound(
  parts: readonly ComplexPart[],
  kindOf: (exerciseId: string) => ExerciseKind,
  unit: WeightUnit,
  distanceUnit: DistanceUnit,
  scaleOf: (exerciseId: string) => number = () => 1,
): string[] {
  return parts.map(p => formatSetLine(p, kindOf(p.exerciseId), unit, distanceUnit, true, scaleOf(p.exerciseId)) ?? '');
}

/** A target as the editor words it: "12 reps", "0:45", "40 m". Weight is never part of a plan. */
export function formatPartTarget(part: ComplexPart, kind: ExerciseKind, unit: WeightUnit, distanceUnit: DistanceUnit): string {
  const planned = { ...part, weightKg: null };
  return formatSetLine(planned, kind, unit, distanceUnit) ?? '';
}

/** Whether a done round has every part's figure the part's exercise records. */
export function roundIsFilled(
  set: Pick<WorkoutSet, 'parts'>,
  kindOf: (exerciseId: string) => ExerciseKind,
): boolean {
  if (!set.parts) return false;
  return set.parts.every(p => {
    const fields = setFieldsFor(kindOf(p.exerciseId));
    return fields.every(f => f === 'weight' ? true : f === 'reps' ? p.reps !== null : f === 'duration' ? p.durationSeconds !== null : p.distanceM !== null);
  });
}
