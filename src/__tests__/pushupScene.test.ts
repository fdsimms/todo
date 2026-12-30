import {
  CLIMB_NOTES,
  DEEPEST,
  NEARLY_DOWN,
  climbNote,
  colorAt,
  daylight,
  fuseLeft,
  inPosition,
  landedParts,
  repBeat,
  restingHeight,
  sceneLayout,
  starField,
  burstStars,
  messageBand,
  starSize,
  sunDescent,
  sunY,
  type RestingHeight,
} from '../utils/pushupScene';
import { DEPTH_AWAY_MS, PUSHUP_MAX_COUNT, feedDepth, initialDepthState, type DepthCounterState } from '../utils/pushupCounter';
import { MISSION_IDLE_SECONDS } from '../utils/missions';

/** A set as the camera sees it: what the counter and the sun each say at every reading. */
function watch(heights: (number | null)[], every = 66) {
  let state = initialDepthState();
  let rest: RestingHeight | null = null;
  return heights.map((distance, i) => {
    const at = 1000 + i * every;
    state = feedDepth(state, { distance, valid: distance === null ? 0 : 0.8, at });
    rest = restingHeight(rest, state, at);
    return { state, sun: sunDescent(state, rest) };
  });
}

/** Smoothly from one height to another in `steps` readings. */
const glide = (from: number, to: number, steps = 10) =>
  Array.from({ length: steps }, (_, i) => from + ((to - from) * (1 - Math.cos((Math.PI * (i + 1)) / steps))) / 2);

const rep = (top: number, bottom: number) => [...glide(top, bottom), ...glide(bottom, top)];

describe('sunDescent', () => {
  // The screen shows what the counter decided, so the two may never disagree.
  it.each([
    ['full reps', [0.6, ...rep(0.6, 0.18), ...rep(0.6, 0.15)]],
    ['reps too shallow to count', [0.6, ...rep(0.6, 0.42), ...rep(0.6, 0.3), ...rep(0.6, 0.18)]],
    ['long arms', [0.8, ...rep(0.8, 0.3), ...rep(0.8, 0.2)]],
    ['short arms', [0.42, ...rep(0.42, 0.16), ...rep(0.42, 0.12)]],
    ['a top that sinks as the arms tire', [0.62, ...rep(0.62, 0.18), ...glide(0.62, 0.5), ...rep(0.5, 0.17), ...rep(0.5, 0.18)]],
    ['kneeling over the phone first', [0.78, ...glide(0.78, 0.6), ...rep(0.6, 0.18), ...rep(0.6, 0.18)]],
    ['too close to measure at the bottom', [0.6, ...glide(0.6, 0.14), null, null, ...glide(0.14, 0.6)]],
  ])('is in the water exactly while the counter says down: %s', (_name, heights) => {
    const seen = watch(heights);
    for (const { state, sun } of seen) {
      expect(sun >= 1).toBe(state.phase === 'down');
      expect(sun).toBeGreaterThanOrEqual(0);
      expect(sun).toBeLessThanOrEqual(DEEPEST);
      if (state.phase === 'up') expect(sun).toBeLessThanOrEqual(NEARLY_DOWN);
    }
    expect(seen.some(s => s.state.phase === 'down')).toBe(true);
  });

  it('is at the top with straight arms, and partway for half a rep', () => {
    const heights = watch([0.6, 0.6, 0.6, ...glide(0.6, 0.45)]);
    expect(heights[2].sun).toBe(0);
    const half = heights[heights.length - 1].sun;
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.8);
  });

  it('comes back to the top after a rep, though the counter starts its own top over', () => {
    const seen = watch([0.6, ...rep(0.6, 0.18), ...Array(8).fill(0.6)]);
    const last = seen[seen.length - 1];
    expect(last.state.count).toBe(1);
    expect(last.sun).toBeLessThan(0.02);
  });

  it('settles at the top for someone who has come down from kneeling', () => {
    const seen = watch([0.78, ...Array(120).fill(0.6)]);
    expect(seen[1].sun).toBeGreaterThan(0.3);
    expect(seen[seen.length - 1].sun).toBeLessThan(0.05);
  });

  it('waits at the top with nobody there', () => {
    expect(sunDescent(initialDepthState(), null)).toBe(0);
    const gone = watch([0.6, 0.5, ...Array(Math.ceil(DEPTH_AWAY_MS / 66) + 2).fill(null)]);
    expect(gone[gone.length - 1].state.away).toBe(true);
    expect(gone[gone.length - 1].sun).toBe(0);
  });
});

describe('inPosition', () => {
  const lying: DepthCounterState = { ...initialDepthState(), seen: true };

  it('needs a face over a phone that is lying still', () => {
    expect(inPosition(lying)).toBe(true);
    expect(inPosition(initialDepthState())).toBe(false);
    expect(inPosition({ ...lying, away: true })).toBe(false);
  });

  it('is not somebody holding the phone to read the instructions', () => {
    expect(inPosition({ ...lying, motionSince: 1000 })).toBe(false);
  });
});

describe('daylight', () => {
  it('goes from night to morning, and never back', () => {
    for (const target of [1, 3, 10, 37, PUSHUP_MAX_COUNT]) {
      expect(daylight(0, target)).toBe(0);
      expect(daylight(target, target)).toBe(1);
      for (let r = 1; r <= target; r++) expect(daylight(r, target)).toBeGreaterThanOrEqual(daylight(r - 1, target));
    }
  });

  it('stays in range for a count past the target', () => {
    expect(daylight(12, 10)).toBe(1);
  });
});

describe('colorAt', () => {
  const stops = [0, 0.5, 1];
  const colors = ['#000000', '#FF0000', '#FFFFFF'];

  it('is each color at its stop, and a mix between', () => {
    expect(colorAt(stops, colors, 0)).toBe('#000000');
    expect(colorAt(stops, colors, 0.5)).toBe('#ff0000');
    expect(colorAt(stops, colors, 1)).toBe('#ffffff');
    expect(colorAt(stops, colors, 0.75)).toBe('#ff8080');
  });
});

describe('the last three', () => {
  it('are dot, dot, check, after a climb', () => {
    expect([5, 6, 7, 8, 9, 10].map(r => repBeat(r, 10))).toEqual(['climb', 'climb', 'climb', 'dot', 'dot', 'check']);
  });

  it('are the end of the beat in a set shorter than three', () => {
    expect([1, 2].map(r => repBeat(r, 2))).toEqual(['dot', 'check']);
    expect(repBeat(1, 1)).toBe('check');
  });

  it('land the mark a part at a time', () => {
    expect(landedParts(7, 10)).toEqual([false, false, false]);
    expect(landedParts(8, 10)).toEqual([true, false, false]);
    expect(landedParts(9, 10)).toEqual([true, true, false]);
    expect(landedParts(10, 10)).toEqual([true, true, true]);
  });

  it('leave the horizon empty until the first rep of a short set', () => {
    for (const target of [1, 2, 3]) expect(landedParts(0, target)).toEqual([false, false, false]);
    expect(landedParts(1, 2)).toEqual([true, true, false]);
    expect(landedParts(1, 1)).toEqual([true, true, true]);
  });
});

describe('climbNote', () => {
  it('only goes up, from the lowest, and stays within the notes there are', () => {
    for (const target of [4, 5, 10, 20, 50, PUSHUP_MAX_COUNT]) {
      const notes = Array.from({ length: target - 3 }, (_, i) => climbNote(i + 1, target));
      expect(notes[0]).toBe(0);
      expect(notes).toEqual([...notes].sort((a, b) => a - b));
      expect(Math.max(...notes)).toBeLessThan(CLIMB_NOTES);
    }
  });

  it('reaches the top note right before the last three', () => {
    expect(climbNote(17, 20)).toBe(CLIMB_NOTES - 1);
  });
});

describe('fuseLeft', () => {
  it('is what is left of the wait between rings', () => {
    expect(fuseLeft(MISSION_IDLE_SECONDS)).toBe(1);
    expect(fuseLeft(MISSION_IDLE_SECONDS / 2)).toBe(0.5);
    expect(fuseLeft(0)).toBe(0);
    expect(fuseLeft(-1)).toBe(0);
    expect(fuseLeft(MISSION_IDLE_SECONDS * 3)).toBe(1);
  });
});

/** The windows there are, with the header and the words under the horizon at two text sizes. */
const WINDOWS: [string, number, number, number, number][] = [
  ['iPhone SE', 375, 667, 84, 318],
  ['iPhone SE, large text', 375, 667, 106, 474],
  ['iPhone mini', 375, 812, 114, 352],
  ['iPhone', 390, 844, 111, 352],
  ['Pro Max', 440, 956, 126, 352],
  ['iPad', 820, 1180, 88, 338],
  ['a wide Mac window', 1400, 800, 64, 318],
];

describe('sceneLayout', () => {
  it.each(WINDOWS)('fits the sun between the header and the horizon: %s', (_name, width, height, skyTop, sea) => {
    const { horizon, restY, radius, sunX } = sceneLayout(width, height, skyTop, sea);
    expect(sunX).toBe(width / 2);
    expect(radius).toBeGreaterThanOrEqual(30);
    expect(restY - radius).toBeGreaterThan(skyTop);
    expect(restY + radius).toBeLessThan(horizon);
    expect(horizon).toBeLessThan(height);
  });

  it('leaves the words the room they need', () => {
    const { horizon } = sceneLayout(375, 667, 84, 318);
    expect(667 - horizon).toBeGreaterThanOrEqual(318);
  });
});

describe('sunY', () => {
  const { restY, horizon, radius } = sceneLayout(390, 844, 111, 352);

  it('goes from its place in the sky to the horizon, then a little under', () => {
    expect(sunY(0, restY, horizon, radius)).toBe(restY);
    expect(sunY(1, restY, horizon, radius)).toBe(horizon);
    const deepest = sunY(DEEPEST, restY, horizon, radius);
    expect(deepest).toBeGreaterThan(horizon);
    expect(deepest).toBeLessThan(horizon + radius);
  });
});

describe('starField', () => {
  it.each(WINDOWS)('has a star for every pushup, none hidden by the sun: %s', (_name, width, height, skyTop, sea) => {
    const layout = sceneLayout(width, height, skyTop, sea);
    for (const count of [1, 10, 30, 60, PUSHUP_MAX_COUNT]) {
      const stars = starField(count, layout);
      expect(stars).toHaveLength(count);
      for (const { x, y } of stars) {
        expect(x).toBeGreaterThan(0);
        expect(x).toBeLessThan(width);
        expect(y).toBeGreaterThan(skyTop);
        expect(y).toBeLessThan(layout.horizon);
        const reach = layout.radius + starSize(count) / 2;
        const inPath = Math.abs(x - layout.sunX) < reach && y > layout.restY - layout.radius;
        expect(inPath).toBe(false);
      }
      expect(new Set(stars.map(s => `${s.x},${s.y}`)).size).toBe(count);
    }
  });

  it('puts them in the same places every time', () => {
    const layout = sceneLayout(390, 844, 111, 352);
    expect(starField(20, layout)).toEqual(starField(20, layout));
  });
});

describe('the message and the burst', () => {
  const layout = sceneLayout(390, 844, 111, 320);

  it('leaves the middle of the sky above the sun clear of stars when there is a message', () => {
    for (const star of starField(20, layout, true)) {
      expect(Math.abs(star.x - layout.sunX) < layout.width * 0.42 && star.y < layout.restY).toBe(false);
    }
  });

  it('puts the message above the sun once it has risen, and lower before', () => {
    const risen = messageBand(layout, true);
    expect(risen.top + risen.height).toBeLessThanOrEqual(layout.restY - layout.radius);
    expect(messageBand(layout, false).height).toBeGreaterThan(risen.height);
  });

  it('keeps every star of a burst inside its radius', () => {
    const stars = burstStars(40, 200);
    expect(stars).toHaveLength(40);
    for (const s of stars) expect(Math.hypot(s.x, s.y) + s.size / 2).toBeLessThanOrEqual(200);
  });
});
