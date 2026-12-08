// The unit a workout's distances are shown and typed in. A distance is stored in meters either way
// (`WorkoutSet.distanceM`), the split `WeightUnit` keeps for weights: this decides what a screen
// reads and steps in, never what a set holds.

export type DistanceUnit = 'm' | 'ft';

const M_PER_FT = 0.3048;
const FT_PER_MILE = 5280;

/** A stored distance as the number a cell or stepper shows: meters as they are, feet to the whole foot. */
export function distanceToDisplay(meters: number, unit: DistanceUnit): number {
  return unit === 'ft' ? Math.round(meters / M_PER_FT) : Math.round(meters);
}

/** A typed or stepped distance as the meters stored: to the centimeter for feet, so 12 ft reads back as 12 ft. */
export function distanceFromDisplay(value: number, unit: DistanceUnit): number {
  return unit === 'ft' ? Math.round(value * M_PER_FT * 100) / 100 : Math.round(value);
}

/** The largest distance a cell takes, in the unit shown. */
export function distanceMax(unit: DistanceUnit): number {
  return unit === 'ft' ? Math.round(100000 / M_PER_FT) : 100000;
}

/** A distance as a set shows it: "400 m", "1.2 km", "40 ft", "1.5 mi". */
export function formatDistance(meters: number, unit: DistanceUnit): string {
  if (unit === 'ft') {
    const ft = meters / M_PER_FT;
    return ft >= FT_PER_MILE ? `${Number((ft / FT_PER_MILE).toFixed(2))} mi` : `${Math.round(ft)} ft`;
  }
  return meters >= 1000 ? `${Number((meters / 1000).toFixed(2))} km` : `${Math.round(meters)} m`;
}

/** The word beside a distance cell: "m" or "ft". */
export function distanceSuffix(unit: DistanceUnit): string {
  return unit;
}

/** What one tap of a distance stepper moves, in the unit shown. */
export function distanceStep(unit: DistanceUnit): number {
  return unit === 'ft' ? 10 : 5;
}
