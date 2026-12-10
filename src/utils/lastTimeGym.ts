import type { Gym, WorkoutSession, WorkoutSet } from '../types';
import { previousSets } from './workoutSession';

/**
 * Where last time's sets were done, shown above the PREVIOUS column when it was
 * not at the gym this workout is at: a dumbbell or machine at one gym says
 * little about another, so the numbers need that said. `previous` is
 * `previousSets`, which all come from one session, so there is one gym per
 * exercise, not one per set.
 *
 * Null (nothing shown) when last time was at this gym, had no gym chosen, or
 * its gym has since been deleted (`WorkoutSession.gymId` is allowed to dangle).
 * A workout with no gym chosen counts as a different one, so last time's gym
 * is still named.
 */
export interface LastTimeGym {
  name: string;
  /** When that workout started, for "Last time · Nov 10". */
  at: string;
}

export function lastTimeGym(
  previous: readonly Pick<WorkoutSet, 'sessionId'>[],
  sessions: readonly Pick<WorkoutSession, 'id' | 'startedAt' | 'gymId'>[],
  gyms: readonly Pick<Gym, 'id' | 'name'>[],
  currentGymId: string | null,
): LastTimeGym | null {
  const sessionId = previous[0]?.sessionId;
  if (!sessionId) return null;
  const session = sessions.find(s => s.id === sessionId);
  if (!session?.gymId || session.gymId === currentGymId) return null;
  const gym = gyms.find(g => g.id === session.gymId);
  return gym ? { name: gym.name, at: session.startedAt } : null;
}

// ==== last time here and elsewhere ====

/** The same numbers, set for set: kind, weight, reps, time and distance. */
function sameNumbers(a: readonly WorkoutSet[], b: readonly WorkoutSet[]): boolean {
  return a.length === b.length && a.every((x, i) => {
    const y = b[i];
    return x.kind === y.kind && x.weightKg === y.weightKg && x.reps === y.reps
      && x.durationSeconds === y.durationSeconds && x.distanceM === y.distanceM;
  });
}

export interface LastTimeSplit {
  /** What the PREVIOUS column shows: the last session at this gym, else the last one anywhere. */
  previous: WorkoutSet[];
  /**
   * A newer session at another gym, offered beside PREVIOUS. Null unless
   * `previous` came from this gym and the other session did something different:
   * an identical one adds nothing, and with no history here `previous` already
   * is the other gym's (named by `lastTimeGym`).
   */
  elsewhere: {
    sets: WorkoutSet[];
    at: string;
    /** Null when that workout had no gym chosen or its gym was deleted. */
    gymName: string | null;
  } | null;
  /** When the session behind `previous` started, for the "This gym" row. Null when `elsewhere` is. */
  hereAt: string | null;
}

/**
 * The sets a new workout at `gymId` starts from, and PREVIOUS shows: this gym's
 * last session, else the last one anywhere. `null` is a workout with no gym
 * chosen, which gets the last one anywhere.
 */
export function previousAtGym(
  history: readonly WorkoutSet[],
  sessions: readonly Pick<WorkoutSession, 'id' | 'startedAt' | 'gymId'>[],
  exceptSessionId: string | null,
  gymId: string | null,
): WorkoutSet[] {
  return lastTimeSplit(history, sessions, [], exceptSessionId, gymId).previous;
}

/**
 * Last time for an exercise, split by gym: a machine or dumbbell at one gym
 * says little about another, so PREVIOUS prefers this gym's last session
 * (`previousSets` over this gym's sessions only). A workout with no gym chosen
 * has nothing to prefer, so it gets the last session anywhere, as before.
 */
export function lastTimeSplit(
  history: readonly WorkoutSet[],
  sessions: readonly Pick<WorkoutSession, 'id' | 'startedAt' | 'gymId'>[],
  gyms: readonly Pick<Gym, 'id' | 'name'>[],
  exceptSessionId: string | null,
  currentGymId: string | null,
): LastTimeSplit {
  const overall = previousSets(history, sessions, exceptSessionId);
  const none: LastTimeSplit = { previous: overall, elsewhere: null, hereAt: null };
  if (!currentGymId) return none;
  const here = previousSets(history, sessions.filter(s => s.gymId === currentGymId), exceptSessionId);
  if (here.length === 0) return none;
  const hereSession = sessions.find(s => s.id === here[0].sessionId);
  const overallSession = overall.length > 0 ? sessions.find(s => s.id === overall[0].sessionId) : undefined;
  const base = { previous: here, elsewhere: null, hereAt: hereSession?.startedAt ?? null };
  if (!overallSession || overallSession.id === hereSession?.id || sameNumbers(here, overall)) return base;
  return {
    ...base,
    elsewhere: {
      sets: overall,
      at: overallSession.startedAt,
      gymName: gyms.find(g => g.id === overallSession.gymId)?.name ?? null,
    },
  };
}
