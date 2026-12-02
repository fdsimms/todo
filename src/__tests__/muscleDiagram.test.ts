import { BACK_BODY, FRONT_BODY, HEAT_FLOOR, describeRoles, drawnMuscles, muscleHeat, muscleRoles } from '../utils/muscleDiagram';
import { MUSCLE_GROUPS } from '../utils/workoutData';
import { EXERCISE_LIBRARY } from '../utils/exerciseLibrary';

describe('muscleDiagram', () => {
  it('draws every muscle group in at least one view, so no exercise shows an empty body', () => {
    const drawn = drawnMuscles();
    expect(MUSCLE_GROUPS.filter(m => !drawn.has(m))).toEqual([]);
  });

  it('draws only muscle groups the app knows', () => {
    const known = new Set<string>(MUSCLE_GROUPS);
    for (const s of [...FRONT_BODY, ...BACK_BODY]) if (s.muscle) expect(known.has(s.muscle)).toBe(true);
  });

  it('shades something for every built-in exercise that has muscles', () => {
    const drawn = drawnMuscles();
    for (const e of EXERCISE_LIBRARY) {
      const muscles = [...e.primaryMuscles, ...e.secondaryMuscles];
      if (muscles.length > 0) expect(muscles.some(m => drawn.has(m))).toBe(true);
    }
  });

  it('gives a muscle listed as main and helping the main role', () => {
    const roles = muscleRoles(['lats'], ['lats', 'biceps']);
    expect(roles.get('lats')).toBe('primary');
    expect(roles.get('biceps')).toBe('secondary');
    expect(roles.has('chest')).toBe(false);
  });

  it('scales heat against the busiest muscle and keeps a floor under any muscle with sets', () => {
    const heat = muscleHeat([{ muscle: 'chest', sets: 10 }, { muscle: 'biceps', sets: 5 }, { muscle: 'abs', sets: 0.5 }, { muscle: 'calves', sets: 0 }]);
    expect(heat.get('chest')).toBe(1);
    expect(heat.get('biceps')).toBe(0.5);
    expect(heat.get('abs')).toBe(HEAT_FLOOR);
    expect(heat.has('calves')).toBe(false);
    expect(muscleHeat([]).size).toBe(0);
  });

  it('describes the muscles for a screen reader without repeating a muscle', () => {
    expect(describeRoles(['lats'], ['lats', 'biceps', 'rear_delts'])).toBe('Main muscles: lats. Helping muscles: biceps, rear delts.');
    expect(describeRoles([], [])).toBe('No muscles set for this exercise.');
  });
});
