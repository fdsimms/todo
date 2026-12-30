import {
  DEPTH_BOTTOM_M,
  DEPTH_DOWN_M,
  type DepthCounterState,
} from './pushupCounter';
import { MISSION_IDLE_SECONDS } from './missions';

/**
 * The numbers behind the pushup counter's picture (`PushupSky`): a sun that
 * sinks as the person goes down and has to reach the water for the rep to
 * count, a sky that gets lighter with each one, and a star per pushup left.
 *
 * What counts is decided in `pushupCounter.ts` and nowhere else. The picture
 * only follows it: the sun is in the water exactly while `feedDepth` says the
 * person is down (`sunDescent`), however the distances fall, so it can't show
 * a rep the counter won't count.
 *
 * A function here that starts with `'worklet'` is also called on the UI thread.
 */

/** How long the resting height takes to catch up with a face that has stopped climbing. */
const REST_SETTLE_MS = 2500;

/** The nearest the sun comes to the water while the counter says the person isn't down yet. */
export const NEARLY_DOWN = 0.94;

/** The deepest the sun is drawn: past 1 it sinks a little further into the water. */
export const DEEPEST = 1.4;

/** The height the sun hangs highest at, and when it was last worked out. */
export interface RestingHeight {
  height: number;
  at: number;
}

/**
 * The height of the face the sun is at the top for. It jumps up to a higher
 * face at once and comes down to a lower one slowly, so someone who knelt over
 * the phone before getting into position, or whose arms tire partway through,
 * still sees the sun at the top while their arms are straight. The counter's
 * own `top` won't do: it starts over at the bottom of every rep that counts.
 */
export function restingHeight(prev: RestingHeight | null, state: DepthCounterState, at: number): RestingHeight | null {
  if (state.last === null || !state.seen) return prev;
  if (prev === null || state.last >= prev.height) return { height: state.last, at };
  if (state.phase === 'down') return { ...prev, at };
  const settle = 1 - Math.exp(-Math.max(0, at - prev.at) / REST_SETTLE_MS);
  return { height: prev.height + (state.last - prev.height) * settle, at };
}

/**
 * How far down the sun is: 0 at the top, 1 at the water, a little more under
 * it. The distances say where it is in between; the counter's `phase` alone
 * says which side of the water it is on.
 */
export function sunDescent(state: DepthCounterState, rest: RestingHeight | null): number {
  if (!state.seen || state.away || state.last === null || rest === null) return 0;
  const top = Math.max(rest.height, state.top ?? 0);
  const bottom = Math.min(DEPTH_BOTTOM_M, top - DEPTH_DOWN_M);
  const fraction = (rest.height - state.last) / Math.max(0.01, rest.height - bottom);
  if (state.phase === 'down') return Math.min(DEEPEST, Math.max(1, fraction));
  return Math.min(NEARLY_DOWN, Math.max(0, fraction));
}

/**
 * Whether the phone is lying still and flat with a face over it, which is when
 * the instructions can go. A face alone isn't enough: whoever is reading them
 * is holding the phone in front of theirs.
 */
export function inPosition(state: DepthCounterState): boolean {
  return state.seen && !state.away && state.motionSince === null;
}

/**
 * The part of the morning when the sky is too light for the header's white
 * words and still too dark for ink ones.
 */
const UNREADABLE = { from: 0.58, to: 0.68 };

/**
 * How much of the night is over, 0 to 1. No rep leaves the sky in the stretch
 * nothing can be read on: it stops short of it, or goes past
 * (`themeContrast.test.ts` holds every rep of every set to AA).
 */
export function daylight(reps: number, target: number): number {
  const day = target <= 0 ? 1 : Math.min(1, Math.max(0, reps / target));
  if (day <= UNREADABLE.from || day >= UNREADABLE.to) return day;
  return day - UNREADABLE.from < UNREADABLE.to - day ? UNREADABLE.from : UNREADABLE.to;
}

/** `a` to `b` by `t`, for two `#RRGGBB` colors. */
function mixHex(a: string, b: string, t: number): string {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return '#' + [0, 1, 2]
    .map(i => Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t).toString(16).padStart(2, '0'))
    .join('');
}

/** The color a run of colors has reached at `at`, `stops` being where each one sits. */
export function colorAt(stops: readonly number[], colors: readonly string[], at: number): string {
  let i = 0;
  while (i < stops.length - 2 && at > stops[i + 1]) i++;
  const t = (at - stops[i]) / (stops[i + 1] - stops[i]);
  return mixHex(colors[i], colors[i + 1], Math.min(1, Math.max(0, t)));
}

/**
 * What a counted rep is in the set. The last three are the app's own beat,
 * dun, dun, DUN: two dots of the mark and then its check. `climb` is every rep
 * before them.
 */
export type RepBeat = 'climb' | 'dot' | 'check';

export function repBeat(rep: number, target: number): RepBeat {
  const left = target - rep;
  if (left <= 0) return 'check';
  return left <= 2 ? 'dot' : 'climb';
}

/**
 * Which parts of the mark (dot, dot, check) have landed on the horizon. None
 * before the first rep, so a set shorter than three lands two or more at once.
 */
export function landedParts(reps: number, target: number): [boolean, boolean, boolean] {
  const landed = (left: number) => reps > 0 && target - reps <= left;
  return [landed(2), landed(1), landed(0)];
}

/** How many notes the climb has. */
export const CLIMB_NOTES = 5;

/** Which note of the climb a rep plays, 0 the lowest, spread over the reps before the last three. */
export function climbNote(rep: number, target: number): number {
  const climbing = Math.max(1, target - 3);
  return Math.min(CLIMB_NOTES - 1, Math.max(0, Math.floor(((rep - 1) * CLIMB_NOTES) / climbing)));
}

/** How much of the horizon is still lit when the alarm is `seconds` from sounding again. */
export function fuseLeft(seconds: number): number {
  return Math.min(1, Math.max(0, seconds / MISSION_IDLE_SECONDS));
}

/** Where everything in the picture goes, for one size of window. */
export interface SceneLayout {
  width: number;
  height: number;
  /** The line between the sky and the water, from the top. */
  horizon: number;
  /** The sun's center across, and from the top while the person's arms are straight. */
  sunX: number;
  restY: number;
  radius: number;
  /** The top of the part of the sky with nothing written over it. */
  skyTop: number;
}

/**
 * `skyTop` is what the header takes and `seaHeight` the least the words under
 * the horizon need; the sun gets what is left, so on a short phone or with
 * large text it is smaller rather than covered.
 */
export function sceneLayout(width: number, height: number, skyTop: number, seaHeight: number): SceneLayout {
  const horizon = Math.round(Math.max(skyTop + 140, Math.min(height * 0.616, height - seaHeight)));
  const sky = horizon - skyTop;
  const radius = Math.round(Math.min(140, width * 0.256, sky * 0.244));
  return { width, height, horizon, sunX: width / 2, restY: Math.round(skyTop + sky * 0.463), radius, skyTop };
}

/** The sun's center from the top, for how far down it is (`sunDescent`). */
export function sunY(descent: number, restY: number, horizon: number, radius: number): number {
  'worklet';
  if (descent <= 1) return restY + (horizon - restY) * descent;
  const under = Math.min(1, (descent - 1) / 0.4);
  return horizon + radius * 0.34 * (1 - (1 - under) ** 3);
}

export interface Star {
  x: number;
  y: number;
}

/** How wide a star is drawn: smaller as there are more of them. */
export function starSize(count: number): number {
  if (count <= 12) return 18;
  if (count <= 30) return 14;
  return count <= 60 ? 11 : 8;
}

/** The `i`th number of a sequence that fills 0..1 evenly without looking like a grid. */
function halton(i: number, base: number): number {
  let result = 0;
  let f = 1;
  for (let n = i; n > 0; n = Math.floor(n / base)) {
    f /= base;
    result += f * (n % base);
  }
  return result;
}

/**
 * A place for each star, the same every time for a size of window. None is
 * where the sun travels, since a star behind it is a pushup left that nobody
 * can see.
 */
export function starField(count: number, layout: SceneLayout, clearTop = false): Star[] {
  const size = starSize(count);
  const margin = size / 2 + 8;
  const clear = layout.radius * 1.1 + size / 2;
  const sunTop = layout.restY - clear;
  const stars: Star[] = [];
  for (let i = 1; stars.length < count && i < count * 20 + 100; i++) {
    const x = margin + halton(i, 2) * (layout.width - margin * 2);
    const y = layout.skyTop + margin + halton(i, 3) * (layout.horizon - layout.skyTop - margin * 2);
    if (Math.abs(x - layout.sunX) < clear && y > sunTop) continue;
    // With a message up, the middle of the sky above the sun is its.
    if (clearTop && Math.abs(x - layout.sunX) < layout.width * 0.42 && y < layout.restY) continue;
    stars.push({ x: Math.round(x), y: Math.round(y) });
  }
  return stars;
}

/**
 * Where the message an alarm wakes you to goes (`PushupMessage`): in the
 * middle of the sky while the instructions are up, and above the sun once it
 * has risen.
 */
export function messageBand(layout: SceneLayout, risen: boolean): { top: number; height: number } {
  const height = risen
    ? layout.restY - layout.radius * 1.2 - layout.skyTop
    : (layout.horizon - layout.skyTop) * 0.75;
  return { top: layout.skyTop, height: Math.round(Math.max(44, height)) };
}

export interface BurstStar {
  /** From the center of the burst. */
  x: number;
  y: number;
  size: number;
  /** Which of the burst's colors it is. */
  color: number;
}

/**
 * The stars of one of the bursts a counted rep sets off (`PushupBurst`): spread
 * all the way round, none past `radius`, the same every time.
 */
export function burstStars(count: number, radius: number): BurstStar[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = ((i + halton(i + 1, 2) * 0.6) / count) * Math.PI * 2;
    const size = 14 + halton(i + 1, 5) * 22;
    const out = (radius - size / 2) * (0.5 + 0.5 * halton(i + 1, 3));
    return { x: Math.cos(angle) * out, y: Math.sin(angle) * out, size, color: i % 3 };
  });
}
