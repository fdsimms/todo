import { format } from 'date-fns/format';
import type { Exercise, ExerciseKind, WorkoutSession, WorkoutSet } from '../types';
import { catalogExercise } from './exerciseCatalog';
import { formatWeightNumber } from './workoutData';
import { formatDistance, type DistanceUnit } from './distanceUnit';
import { formatComplexRound } from './workoutComplexText';
import type { WeightUnit } from './weightLog';

/**
 * A finished workout as rows for a spreadsheet, for the person whose trainer
 * keeps their log in a Google Sheet (docs/arch/workouts.md, "Sending workouts
 * to a trainer's sheet").
 *
 * **One row per exercise per workout**, with the sets in the shorthand a
 * hand-kept log uses: the weight once, then the reps ("95 × 10, 9, 9"), a new
 * group where the weight changes ("35 × 4 · 30 × 6, 8, 8"). That reads at a
 * glance and still filters and sorts as a table, where one row per set would
 * be thirty rows a workout for the trainer to scroll.
 *
 * **Nothing here is derived**: no volume, no estimated 1RM, no record. It says
 * what was done, the same rule the CSV export keeps (`workoutExportCsv`).
 *
 * **Weights are in the unit the person lifts in, one dumbbell's weight.** A
 * set stores one dumbbell either way (`dumbbellLoad.ts`), and a trainer reads
 * "50" as the dumbbell in each hand, so there is deliberately no pair-total
 * scaling here, whatever the in-app Dumbbell weights setting says.
 *
 * **The key makes a re-send an update.** A row's key is its workout's id and
 * the exercise's, so sending a workout again (after an edit, or a retry whose
 * first reply was lost) replaces its rows instead of adding a second set of
 * them; the script on the sheet's side finds them by it.
 */

export interface WorkoutSheetRow {
  /** `<session id>:<exercise id>`: what the script matches an earlier send on. */
  key: string;
  /** The day the workout started, local, as `yyyy-MM-dd`. */
  date: string;
  workout: string;
  exercise: string;
  /** The sets in shorthand, e.g. "95 × 10, 9, 9". */
  sets: string;
  /** The set notes and RPEs, and on the first row the workout's own note. Empty for none. */
  notes: string;
}

/** What goes over the wire. `version` lets the script refuse a shape it doesn't know. */
export interface WorkoutSheetPayload {
  version: 1;
  unit: WeightUnit;
  rows: WorkoutSheetRow[];
}

/** The multiplication sign the rest of the app's set text uses ("95 × 9"). */
const TIMES = '×';
/** Between groups of sets at different weights. */
const GROUP_SEP = ' · ';

function repsText(set: WorkoutSet): string {
  const reps = set.reps === null ? '?' : String(set.reps);
  return set.kind === 'amrap' ? `${reps} (AMRAP)` : reps;
}

/** The part of a set that sits before the reps: its weight, or "BW" where an exercise is moved by the body alone. */
function loadText(set: WorkoutSet, kind: ExerciseKind, unit: WeightUnit): string {
  const has = set.weightKg !== null && set.weightKg > 0;
  const weight = has ? formatWeightNumber(set.weightKg!, unit) : '';
  if (kind === 'assisted_reps') return has ? `assisted ${weight}` : 'BW';
  if (kind === 'bodyweight_reps') return has ? `BW + ${weight}` : 'BW';
  return weight;
}

/** "45s", "1:30" past a minute: how long a timed set was held. */
function secondsText(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * One exercise's sets in shorthand, in the order they were done. A warm-up is
 * kept but marked, since a trainer reading "45 × 10, 95 × 10, 9, 9" would
 * otherwise count five working sets.
 */
export function setsShorthand(sets: readonly WorkoutSet[], kind: ExerciseKind, unit: WeightUnit, distanceUnit: DistanceUnit, exercises: readonly Exercise[]): string {
  // A complex's round reads as its parts in order ("goblet squat 12 + farmer's carry 12 m + goblet squat 12"), rounds apart.
  if (kind === 'complex') {
    const kindOf = (id: string): ExerciseKind => catalogExercise(exercises, id)?.kind ?? 'weight_reps';
    return sets
      .map(set => {
        const lines = formatComplexRound(set.parts ?? [], kindOf, unit, distanceUnit);
        return (set.parts ?? []).map((p, i) => `${catalogExercise(exercises, p.exerciseId)?.name ?? 'Unknown exercise'} ${lines[i]}`.trim()).join(' + ');
      })
      .filter(Boolean)
      .join(GROUP_SEP);
  }
  const timed = kind === 'duration';
  const distance = kind === 'distance';
  const groups: { label: string; values: string[] }[] = [];
  for (const set of sets) {
    let label = '';
    let value: string;
    if (timed) {
      value = set.durationSeconds === null ? '?' : secondsText(set.durationSeconds);
    } else if (distance) {
      value = set.distanceM === null ? '?' : formatDistance(set.distanceM, distanceUnit);
    } else if (kind === 'weight_distance') {
      label = loadText(set, kind, unit);
      value = set.distanceM === null ? '?' : formatDistance(set.distanceM, distanceUnit);
    } else {
      label = loadText(set, kind, unit);
      value = repsText(set);
    }
    if (set.kind === 'warmup') label = `warm-up ${label}`.trim();
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.values.push(value);
    else groups.push({ label, values: [value] });
  }
  return groups
    .map(g => (g.label === '' ? g.values.join(', ') : `${g.label} ${TIMES} ${g.values.join(', ')}`))
    .join(GROUP_SEP);
}

/** The notes cell for one exercise: its set notes, then the RPEs when any set has one. */
function notesText(sets: readonly WorkoutSet[]): string {
  const notes: string[] = [];
  for (const s of sets) {
    const n = s.note?.trim();
    if (n && !notes.includes(n)) notes.push(n);
  }
  const rpes = sets.map(s => s.rpe).filter((r): r is number => r !== null);
  if (rpes.length > 0) notes.push(`RPE ${rpes.join(', ')}`);
  return notes.join('; ');
}

/**
 * A finished workout's rows, in the order its exercises were done. Only sets
 * that were done count (a planned set never ticked is not a record), a workout
 * still in progress has no rows, and an exercise with nothing done in it has
 * none. The same exercise done in two separate blocks is one row.
 */
export function workoutSheetRows(
  session: WorkoutSession,
  sets: readonly WorkoutSet[],
  exercises: readonly Exercise[],
  unit: WeightUnit,
  distanceUnit: DistanceUnit,
): WorkoutSheetRow[] {
  if (session.endedAt === null) return [];
  const done = sets
    .filter(s => s.completedAt !== null)
    .sort((a, b) => a.position - b.position || a.setIndex - b.setIndex);
  const order: string[] = [];
  const byExercise = new Map<string, WorkoutSet[]>();
  for (const s of done) {
    const list = byExercise.get(s.exerciseId);
    if (list) list.push(s);
    else {
      order.push(s.exerciseId);
      byExercise.set(s.exerciseId, [s]);
    }
  }
  const date = format(new Date(session.startedAt), 'yyyy-MM-dd');
  const workoutNote = session.notes.trim();
  return order.map((exerciseId, i) => {
    const own = byExercise.get(exerciseId)!;
    const exercise = catalogExercise(exercises, exerciseId);
    const notes = [i === 0 && workoutNote ? `Workout: ${workoutNote}` : '', notesText(own)].filter(Boolean).join('; ');
    return {
      key: `${session.id}:${exerciseId}`,
      date,
      workout: session.title,
      exercise: exercise?.name ?? 'Unknown exercise',
      sets: setsShorthand(own, exercise?.kind ?? 'weight_reps', unit, distanceUnit, exercises),
      notes,
    };
  });
}

/** The body sent to the sheet's script. Null when the workout has nothing to send. */
export function workoutSheetPayload(
  session: WorkoutSession,
  sets: readonly WorkoutSet[],
  exercises: readonly Exercise[],
  unit: WeightUnit,
  distanceUnit: DistanceUnit,
): WorkoutSheetPayload | null {
  const rows = workoutSheetRows(session, sets, exercises, unit, distanceUnit);
  return rows.length === 0 ? null : { version: 1, unit, rows };
}
