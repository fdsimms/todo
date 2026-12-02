import type { MuscleGroup } from '../types';
import { MUSCLE_LABELS } from './workoutData';

/**
 * The body behind `MuscleDiagram`: a front and a back outline, each cut into
 * the regions an exercise's muscles are filed under (`MuscleGroup`), so any
 * exercise, built-in or custom, lights up from the muscles it already has. No
 * per-exercise table, no photo, no request.
 *
 * Every shape is drawn for the left half of its view (a 100 by 215 box with the
 * midline at x = 50) and mirrored across the midline when it is drawn, so the
 * two sides can't drift apart. A shape with `whole` is drawn as written (the
 * head). A shape with no `muscle` is the part of the body no muscle group
 * covers (hands, feet, knees) and is always the neutral colour.
 *
 * A muscle that shows in only one view (abs, chest and obliques at the front;
 * lats, upper back, lower back and glutes at the back) lights in that view
 * only, so the diagram always shows both views side by side.
 */
export interface BodyShape {
  d: string;
  muscle?: MuscleGroup;
  whole?: boolean;
}

export const BODY_WIDTH = 100;
export const BODY_HEIGHT = 215;
/** The gap between the two views in a diagram that draws both. */
export const BODY_GAP = 12;

const HEAD = 'M42 12 a8 10 0 1 0 16 0 a8 10 0 1 0 -16 0 Z';

export const FRONT_BODY: readonly BodyShape[] = [
  { d: HEAD, whole: true },
  { d: 'M44 23 L50 23 L50 33 L43 31 Z', muscle: 'neck' },
  { d: 'M43 31 L50 33 L50 38 L37 41 L31 36 L36 33 Z', muscle: 'traps' },
  { d: 'M31 36 L37 41 L36 50 L30 53 L27 45 L27 38 Z', muscle: 'front_delts' },
  { d: 'M27 38 L27 45 L30 53 L25 56 L19 51 L19 43 L22 38 Z', muscle: 'side_delts' },
  { d: 'M50 38 L37 41 L36 50 L37 58 L43 63 L50 61 Z', muscle: 'chest' },
  { d: 'M50 61 L43 63 L41 72 L42 84 L43 98 L50 101 Z', muscle: 'abs' },
  { d: 'M37 58 L43 63 L41 72 L42 84 L43 98 L38 103 L33 99 L32 80 L33 65 Z', muscle: 'obliques' },
  { d: 'M25 56 L30 53 L31 66 L30 80 L22 80 L18 66 L18 57 Z', muscle: 'biceps' },
  { d: 'M22 82 L30 82 L28 100 L25 118 L18 118 L16 100 Z', muscle: 'forearms' },
  { d: 'M18 120 L25 120 L25 131 L19 132 Z' },
  { d: 'M38 103 L43 98 L50 101 L50 112 L44 112 L40 112 Z' },
  { d: 'M33 99 L38 103 L40 112 L36 119 L31 108 Z', muscle: 'abductors' },
  { d: 'M40 112 L44 112 L44 142 L42 155 L35 154 L33 136 L36 119 Z', muscle: 'quads' },
  { d: 'M44 112 L50 112 L49 121 L48 143 L44 143 Z', muscle: 'adductors' },
  { d: 'M35 156 L42 157 L43 164 L36 164 Z' },
  { d: 'M36 166 L43 166 L44 190 L40 200 L35 198 L33 182 Z', muscle: 'calves' },
  { d: 'M35 201 L41 202 L42 209 L33 209 Z' },
];

export const BACK_BODY: readonly BodyShape[] = [
  { d: HEAD, whole: true },
  { d: 'M44 23 L50 23 L50 33 L43 31 Z', muscle: 'neck' },
  { d: 'M43 31 L50 33 L50 62 L45 55 L38 44 L31 37 L36 33 Z', muscle: 'traps' },
  { d: 'M31 37 L38 44 L36 52 L30 54 L24 54 L21 46 L25 38 Z', muscle: 'rear_delts' },
  { d: 'M38 44 L45 55 L45 63 L37 64 L32 56 L36 52 Z', muscle: 'upper_back' },
  { d: 'M32 56 L37 64 L45 64 L44 80 L40 90 L35 85 L32 68 Z', muscle: 'lats' },
  { d: 'M50 62 L45 64 L44 80 L46 95 L50 97 Z', muscle: 'lower_back' },
  { d: 'M24 56 L30 54 L31 66 L30 80 L22 80 L18 66 L18 58 Z', muscle: 'triceps' },
  { d: 'M22 82 L30 82 L28 100 L25 118 L18 118 L16 100 Z', muscle: 'forearms' },
  { d: 'M18 120 L25 120 L25 131 L19 132 Z' },
  { d: 'M50 97 L46 95 L40 99 L36 106 L36 117 L43 121 L50 119 Z', muscle: 'glutes' },
  { d: 'M50 120 L43 122 L36 119 L33 136 L35 154 L43 155 L48 143 L49 127 Z', muscle: 'hamstrings' },
  { d: 'M35 156 L42 157 L43 164 L36 164 Z' },
  { d: 'M36 166 L43 166 L45 178 L41 198 L36 198 L33 180 Z', muscle: 'calves' },
  { d: 'M35 201 L41 202 L42 209 L33 209 Z' },
];

/** How strongly a helping muscle is tinted, against 1 for a main one. The legend's dot uses it too. */
export const HELPING_OPACITY = 0.4;

/** How a muscle is shaded: the ones an exercise mainly works, the ones that help, or nothing. */
export type MuscleRole = 'primary' | 'secondary';

/**
 * Each muscle's role for one exercise. A muscle in both lists counts as a main
 * muscle, the way Stats credits it (`muscleWeeks`: once per set, primary wins).
 */
export function muscleRoles(
  primary: readonly MuscleGroup[],
  secondary: readonly MuscleGroup[],
): Map<MuscleGroup, MuscleRole> {
  const roles = new Map<MuscleGroup, MuscleRole>();
  for (const m of secondary) roles.set(m, 'secondary');
  for (const m of primary) roles.set(m, 'primary');
  return roles;
}

/**
 * How much of a week's work each muscle got, 0 to 1 against the muscle with the
 * most sets, for Stats' diagram. A muscle with any sets is never rendered as
 * if it had none, so the floor is `HEAT_FLOOR`.
 */
export const HEAT_FLOOR = 0.2;
export function muscleHeat(rows: readonly { muscle: MuscleGroup; sets: number }[]): Map<MuscleGroup, number> {
  const max = Math.max(0, ...rows.map(r => r.sets));
  const heat = new Map<MuscleGroup, number>();
  if (max <= 0) return heat;
  for (const r of rows) {
    if (r.sets > 0) heat.set(r.muscle, Math.max(HEAT_FLOOR, r.sets / max));
  }
  return heat;
}

/** The muscles drawn in at least one view. A test holds this to the whole `MuscleGroup` set. */
export function drawnMuscles(): Set<MuscleGroup> {
  const drawn = new Set<MuscleGroup>();
  for (const s of [...FRONT_BODY, ...BACK_BODY]) if (s.muscle) drawn.add(s.muscle);
  return drawn;
}

/** What a screen reader hears for an exercise's diagram. */
export function describeRoles(primary: readonly MuscleGroup[], secondary: readonly MuscleGroup[]): string {
  const names = (list: readonly MuscleGroup[]) => list.map(m => MUSCLE_LABELS[m].toLowerCase()).join(', ');
  const helping = secondary.filter(m => !primary.includes(m));
  const parts = [
    primary.length > 0 ? `Main muscles: ${names(primary)}.` : '',
    helping.length > 0 ? `Helping muscles: ${names(helping)}.` : '',
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : 'No muscles set for this exercise.';
}
