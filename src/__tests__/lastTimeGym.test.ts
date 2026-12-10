import { lastTimeGym, lastTimeSplit } from '../utils/lastTimeGym';
import type { WorkoutSet } from '../types';

const previous = [{ sessionId: 's1' }, { sessionId: 's1' }];
const gyms = [{ id: 'home', name: 'Home gym' }, { id: 'eq', name: 'Equinox' }];
const sessionAt = (gymId: string | null) => [{ id: 's1', startedAt: '2026-11-10T18:00', gymId }];

describe('lastTimeGym', () => {
  it('names the gym last time was done at when it is not this one', () => {
    expect(lastTimeGym(previous, sessionAt('home'), gyms, 'eq')).toEqual({ name: 'Home gym', at: '2026-11-10T18:00' });
  });

  it('names it when this workout has no gym chosen', () => {
    expect(lastTimeGym(previous, sessionAt('home'), gyms, null)?.name).toBe('Home gym');
  });

  it('says nothing at the same gym', () => {
    expect(lastTimeGym(previous, sessionAt('home'), gyms, 'home')).toBeNull();
  });

  it('says nothing when last time had no gym, or its gym was deleted', () => {
    expect(lastTimeGym(previous, sessionAt(null), gyms, 'eq')).toBeNull();
    expect(lastTimeGym(previous, sessionAt('gone'), gyms, 'eq')).toBeNull();
  });

  it('says nothing when the exercise has no previous sets or its session is unknown', () => {
    expect(lastTimeGym([], sessionAt('home'), gyms, 'eq')).toBeNull();
    expect(lastTimeGym([{ sessionId: 'other' }], sessionAt('home'), gyms, 'eq')).toBeNull();
  });
});

describe('lastTimeSplit', () => {
  const set = (sessionId: string, setIndex: number, weightKg: number, reps = 10): WorkoutSet => ({
    id: `${sessionId}-${setIndex}`, sessionId, exerciseId: 'lat', position: 0, setIndex, kind: 'working',
    weightKg, reps, durationSeconds: null, distanceM: null, rpe: null, completedAt: '2026-12-01T10:00',
    supersetKey: null, note: null,
  });
  const sessions = [
    { id: 'eq1', startedAt: '2026-12-03T18:00', gymId: 'eq' },
    { id: 'home1', startedAt: '2026-12-08T18:00', gymId: 'home' },
    { id: 'now', startedAt: '2026-12-10T18:00', gymId: 'eq' },
  ];
  const eq = [set('eq1', 0, 59), set('eq1', 1, 59)];
  const home = [set('home1', 0, 54), set('home1', 1, 54)];

  it('prefers this gym for PREVIOUS and offers the newer session at another gym', () => {
    const r = lastTimeSplit([...eq, ...home], sessions, gyms, 'now', 'eq');
    expect(r.previous.map(s => s.weightKg)).toEqual([59, 59]);
    expect(r.hereAt).toBe('2026-12-03T18:00');
    expect(r.elsewhere).toMatchObject({ at: '2026-12-08T18:00', gymName: 'Home gym' });
    expect(r.elsewhere?.sets.map(s => s.weightKg)).toEqual([54, 54]);
  });

  it('offers nothing when the last session anywhere was at this gym', () => {
    const r = lastTimeSplit([...eq, ...home], [{ ...sessions[0], startedAt: '2026-12-09T18:00' }, sessions[1], sessions[2]], gyms, 'now', 'eq');
    expect(r.previous.map(s => s.weightKg)).toEqual([59, 59]);
    expect(r.elsewhere).toBeNull();
  });

  it('offers nothing when the other gym did the same numbers', () => {
    const same = [set('home1', 0, 59), set('home1', 1, 59)];
    expect(lastTimeSplit([...eq, ...same], sessions, gyms, 'now', 'eq').elsewhere).toBeNull();
  });

  it('offers a different number of sets', () => {
    expect(lastTimeSplit([...eq, set('home1', 0, 59)], sessions, gyms, 'now', 'eq').elsewhere).not.toBeNull();
  });

  it('falls back to the last session anywhere, with no row, when this gym has no history', () => {
    const r = lastTimeSplit(home, sessions, gyms, 'now', 'eq');
    expect(r.previous.map(s => s.weightKg)).toEqual([54, 54]);
    expect(r.elsewhere).toBeNull();
    expect(r.hereAt).toBeNull();
  });

  it('behaves as before when the workout has no gym chosen', () => {
    const r = lastTimeSplit([...eq, ...home], sessions, gyms, 'now', null);
    expect(r.previous.map(s => s.weightKg)).toEqual([54, 54]);
    expect(r.elsewhere).toBeNull();
  });

  it('leaves out the session being logged and sets that are not done', () => {
    const undone = [{ ...set('home1', 0, 54), completedAt: null }];
    expect(lastTimeSplit([...eq, ...undone, set('now', 0, 70)], sessions, gyms, 'now', 'eq').elsewhere).toBeNull();
  });

  it('names no gym for a session with none, or whose gym was deleted', () => {
    const r = lastTimeSplit([...eq, ...home], [sessions[0], { ...sessions[1], gymId: null }, sessions[2]], gyms, 'now', 'eq');
    expect(r.elsewhere?.gymName).toBeNull();
  });
});
