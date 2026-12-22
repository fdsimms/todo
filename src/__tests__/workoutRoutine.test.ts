import type { WorkoutRoutineItem, WorkoutSet } from '../types';
import {
  MAX_ROUTINE_SETS,
  MAX_WARMUP_SETS,
  addSet,
  addWarmup,
  withAlternate,
  canDuplicateSet,
  canRemoveSet,
  defaultTargets,
  routineFacts,
  routineItemFacts,
  setFacts,
  describeTargetReps,
  droppedIntoSuperset,
  duplicateSet,
  itemShape,
  joinPrevious,
  kindsFor,
  leaveSuperset,
  newRoutineItem,
  normalizeSupersets,
  removeSet,
  routineItemsFromSets,
  routineSetLabels,
  sameKindIndices,
  settleOpenSlots,
  supersetRoles,
  withProgression,
  withSetDuration,
  withSetKind,
  withSetReps,
  withSetWeight,
  warmupMode,
  withWarmupMode,
  withWarmups,
} from '../utils/workoutRoutine';

const bench: WorkoutRoutineItem = {
  exerciseId: 'lib:barbell-bench-press',
  supersetKey: null,
  restSeconds: 150,
  progression: { scheme: 'double', incrementKg: 2.5 },
  targets: [
    { kind: 'warmup', repsMin: 10, repsMax: 10, weightKg: 40 },
    { kind: 'working', repsMin: 6, repsMax: 8, weightKg: 80 },
    { kind: 'working', repsMin: 6, repsMax: 8, weightKg: 80 },
    { kind: 'amrap', repsMin: 6, repsMax: null, weightKg: 75 },
  ],
};

describe('itemShape', () => {
  it('counts each kind and reads the working sets\' values', () => {
    expect(itemShape(bench)).toEqual({
      warmups: 1, workingSets: 2, dropSets: 0, failureSets: 1,
      repsMin: 6, repsMax: 8, weightKg: 80, durationSeconds: null,
    });
    expect(itemShape({ targets: [] })).toMatchObject({ warmups: 0, workingSets: 0, repsMin: null });
  });

  it('reads a pyramid as the span of its reps', () => {
    const pyramid = { targets: [12, 10, 8].map(n => ({ kind: 'working' as const, repsMin: n, repsMax: n })) };
    expect(itemShape(pyramid)).toMatchObject({ repsMin: 8, repsMax: 12 });
  });

  it('falls back to drop or failure sets when there is no plain working set', () => {
    expect(itemShape({ targets: [{ kind: 'amrap', repsMin: 5, repsMax: 5, weightKg: 100 }] }))
      .toMatchObject({ workingSets: 0, failureSets: 1, repsMin: 5, weightKg: 100 });
  });
});

describe('one set at a time', () => {
  it('labels sets the way workout mode numbers them', () => {
    expect(routineSetLabels(bench.targets)).toEqual(['W', '1', '2', 'F']);
    expect(routineSetLabels([{ kind: 'working' }, { kind: 'drop' }, { kind: 'working' }])).toEqual(['1', 'D', '2']);
  });

  it('writes weight, reps and time on the one set it names', () => {
    const edited = withSetReps(withSetWeight(bench, 2, 82.5), 2, 10, 8);
    expect(edited.targets[2]).toMatchObject({ weightKg: 82.5, repsMin: 8, repsMax: 10 });
    expect(edited.targets.filter((_, i) => i !== 2)).toEqual(bench.targets.filter((_, i) => i !== 2));
    expect(withSetReps(bench, 1, 5, null).targets[1]).toMatchObject({ repsMin: 5, repsMax: 5 });
    expect(withSetReps(bench, 1, null, null).targets[1]).toMatchObject({ repsMin: null, repsMax: null });
    expect(withSetWeight(bench, 1, null).targets[1].weightKg).toBeNull();
    expect(withSetWeight(bench, 1, 0).targets[1].weightKg).toBeNull();
    expect(withSetDuration(newRoutineItem('plank', 'duration'), 0, 45).targets[0].durationSeconds).toBe(45);
    // An index past the end changes nothing.
    expect(withSetWeight(bench, 9, 100)).toBe(bench);
  });

  it('keeps a field it has no control for, such as a percentage of the training max', () => {
    const wave: WorkoutRoutineItem = { ...bench, targets: [{ kind: 'working', repsMin: 5, repsMax: 5, pctOfTm: 65 }] };
    expect(withSetReps(wave, 0, 3, 3).targets[0]).toEqual({ kind: 'working', repsMin: 3, repsMax: 3, pctOfTm: 65 });
  });

  it('changes a set\'s kind, moving a new warm-up up among the warm-ups and turning a ramp off', () => {
    const dropped = withSetKind(bench, 2, 'drop');
    expect(dropped.targets.map(t => t.kind)).toEqual(['warmup', 'working', 'drop', 'amrap']);
    const warm = withSetKind({ ...bench, warmupRamp: true }, 2, 'warmup');
    expect(warm.targets.map(t => t.kind)).toEqual(['warmup', 'warmup', 'working', 'amrap']);
    expect('warmupRamp' in warm).toBe(false);
  });

  it('takes a set to failure from the low end of its range', () => {
    expect(withSetKind(bench, 1, 'amrap').targets[1]).toMatchObject({ kind: 'amrap', repsMin: 6, repsMax: 6 });
  });

  it('never leaves an item without a set that isn\'t a warm-up', () => {
    const one: WorkoutRoutineItem = { ...bench, targets: [bench.targets[0], bench.targets[1]] };
    expect(canRemoveSet(one, 1)).toBe(false);
    expect(canRemoveSet(one, 0)).toBe(true);
    expect(removeSet(one, 1)).toBe(one);
    expect(kindsFor(one, 1)).toEqual(['working', 'drop', 'amrap']);
    expect(withSetKind(one, 1, 'warmup')).toBe(one);
    expect(kindsFor(bench, 1)).toEqual(['warmup', 'working', 'drop', 'amrap']);
  });

  it('duplicates a set straight after itself, up to the cap', () => {
    expect(duplicateSet(bench, 1).targets.map(t => t.kind)).toEqual(['warmup', 'working', 'working', 'working', 'amrap']);
    const full: WorkoutRoutineItem = { ...bench, targets: Array.from({ length: MAX_ROUTINE_SETS }, () => ({ kind: 'working' as const, repsMin: 5, repsMax: 5 })) };
    expect(canDuplicateSet(full, 0)).toBe(false);
    expect(duplicateSet(full, 0)).toBe(full);
    expect(addSet(full)).toBe(full);
  });

  it('adds a working set after the last one, so a set to failure stays at the end', () => {
    const more = addSet(bench);
    expect(more.targets.map(t => t.kind)).toEqual(['warmup', 'working', 'working', 'working', 'amrap']);
    expect(more.targets[3]).toEqual(bench.targets[2]);
    // With only a set to failure to copy, the copy is a plain working set.
    const failureOnly: WorkoutRoutineItem = { ...bench, targets: [{ kind: 'amrap', repsMin: 5, repsMax: 5 }] };
    expect(addSet(failureOnly).targets).toEqual([{ kind: 'amrap', repsMin: 5, repsMax: 5 }, { kind: 'working', repsMin: 5, repsMax: 5 }]);
  });

  it('adds a warm-up after the warm-ups, turning a ramp off', () => {
    const two = addWarmup(bench);
    expect(two.targets.slice(0, 2)).toEqual([bench.targets[0], bench.targets[0]]);
    const first = addWarmup({ ...withWarmupMode(bench, 'ramp') });
    expect(first.targets[0]).toEqual({ kind: 'warmup', repsMin: null, repsMax: null });
    expect('warmupRamp' in first).toBe(false);
    const full = withWarmups(bench, MAX_WARMUP_SETS);
    expect(addWarmup(full)).toBe(full);
  });

  it('reads a set\'s reps for its cell', () => {
    expect(describeTargetReps({ kind: 'working', repsMin: 6, repsMax: 8 })).toBe('6–8');
    expect(describeTargetReps({ kind: 'working', repsMin: 10, repsMax: 10 })).toBe('10');
    expect(describeTargetReps({ kind: 'warmup', repsMin: null, repsMax: null })).toBeNull();
    expect(describeTargetReps({ kind: 'amrap', repsMin: 6, repsMax: 6 })).toBe('6+');
    expect(describeTargetReps({ kind: 'amrap', repsMin: null, repsMax: null })).toBe('Max');
  });
});

describe('withAlternate', () => {
  it('sets and clears the alternate, leaving the field off when none', () => {
    const set = withAlternate(bench, 'goblet');
    expect(set.alternateId).toBe('goblet');
    const cleared = withAlternate(set, null);
    expect('alternateId' in cleared).toBe(false);
    expect(cleared).toEqual(bench);
  });
  it('refuses the exercise itself as its own alternate', () => {
    expect('alternateId' in withAlternate(bench, bench.exerciseId)).toBe(false);
  });
});

describe('editing an item', () => {
  it('adds warm-ups ahead of the work, naming no weight, and keeps the ones there', () => {
    const two = withWarmups(bench, 2);
    expect(two.targets.slice(0, 2)).toEqual([
      { kind: 'warmup', repsMin: 10, repsMax: 10, weightKg: 40 },
      { kind: 'warmup', repsMin: null, repsMax: null },
    ]);
    expect(withWarmups(bench, 0).targets.map(t => t.kind)).toEqual(['working', 'working', 'amrap']);
  });

  it('switches between no warm-up, a ramp and a count of warm-ups', () => {
    expect(warmupMode(bench)).toBe('sets');
    const ramp = withWarmupMode(bench, 'ramp');
    expect(ramp.warmupRamp).toBe(true);
    expect(ramp.targets.map(t => t.kind)).toEqual(['working', 'working', 'amrap']);
    expect(warmupMode(ramp)).toBe('ramp');
    // Counting warm-ups again starts at two, and the ramp key goes rather than turning false.
    const sets = withWarmupMode(ramp, 'sets');
    expect('warmupRamp' in sets).toBe(false);
    expect(itemShape(sets).warmups).toBe(2);
    expect(itemShape(withWarmupMode(bench, 'sets')).warmups).toBe(1);
    const none = withWarmupMode(ramp, 'none');
    expect(warmupMode(none)).toBe('none');
    expect('warmupRamp' in none).toBe(false);
    expect('warmupRamp' in withWarmups(ramp, 3)).toBe(false);
  });

  it('stores a scheme choice, keeping its step, and clears it', () => {
    expect(withProgression(bench, 'linear').progression).toEqual({ scheme: 'linear', incrementKg: 2.5 });
    expect(withProgression(newRoutineItem('x', 'weight_reps'), 'rpe').progression).toEqual({ scheme: 'rpe', incrementKg: null });
    expect(withProgression(bench, null).progression).toBeNull();
  });

  it('starts a new item from what the exercise records', () => {
    expect(newRoutineItem('a', 'weight_reps')).toEqual({
      exerciseId: 'a', supersetKey: null, restSeconds: null, progression: null,
      targets: [0, 1, 2].map(() => ({ kind: 'working', repsMin: 8, repsMax: 12 })),
    });
    expect(defaultTargets('duration')[0]).toMatchObject({ durationSeconds: 30, repsMin: null });
    expect(defaultTargets('distance')[0]).toMatchObject({ repsMin: null, repsMax: null });
  });
});

describe('supersets', () => {
  const items = (...keys: (string | null)[]) => keys.map(supersetKey => ({ supersetKey }));

  it('gives each item its place in its run', () => {
    expect(supersetRoles(items(null, 'a', 'a', 'a', null, 'b'))).toEqual(['none', 'first', 'middle', 'last', 'none', 'none']);
  });

  it('clears a key left on its own and a second run reusing one', () => {
    expect(normalizeSupersets(items('a', null, 'b', 'b', 'a', 'a')).map(i => i.supersetKey))
      .toEqual([null, null, 'b', 'b', null, null]);
  });

  it('joins an item to the one before, starting a superset or growing one', () => {
    expect(joinPrevious(items(null, null, null), 1, 'new').map(i => i.supersetKey)).toEqual(['new', 'new', null]);
    expect(joinPrevious(items('a', 'a', null), 2, 'new').map(i => i.supersetKey)).toEqual(['a', 'a', 'a']);
    expect(joinPrevious(items(null), 0, 'new').map(i => i.supersetKey)).toEqual([null]);
  });

  it('takes an item out, and a partner left alone with it', () => {
    expect(leaveSuperset(items('a', 'a'), 1).map(i => i.supersetKey)).toEqual([null, null]);
    expect(leaveSuperset(items('a', 'a', 'a'), 0).map(i => i.supersetKey)).toEqual([null, 'a', 'a']);
    // Out of the middle of three: the two ends are each alone, so neither is a superset.
    expect(leaveSuperset(items('a', 'a', 'a'), 1).map(i => i.supersetKey)).toEqual([null, null, null]);
    // Out of the middle of four: the half below is a superset of its own.
    const split = leaveSuperset(items('a', 'a', 'a', 'a', 'a'), 2).map(i => i.supersetKey);
    expect(split.slice(0, 3)).toEqual(['a', 'a', null]);
    expect(split[3]).toBeTruthy();
    expect(split[3]).toBe(split[4]);
    expect(split[3]).not.toBe('a');
  });
});

describe('describing an item', () => {
  const opts = { kind: 'weight_reps' as const, unit: 'kg' as const, distanceUnit: 'm' as const, defaultRestSeconds: 90, role: 'none' as const };

  it('reads warm-ups, sets, weight, the scheme and the rest', () => {
    expect(routineItemFacts(bench, opts)).toEqual(['1 warm-up set', '2 × 6–8 at 80 kg', '1 to failure', 'Rep range', 'Rest 2:30']);
    expect(routineItemFacts(withWarmupMode(bench, 'ramp'), opts)).toEqual(['Ramp warm-up', '2 × 6–8 at 80 kg', '1 to failure', 'Rep range', 'Rest 2:30']);
    // A pair total, said as the set table says it.
    expect(routineItemFacts(bench, { ...opts, scale: 2, weightSuffix: ' pair' }).join(' ')).toContain('160 kg pair');
    expect(routineItemFacts(newRoutineItem('a', 'weight_reps'), opts)).toEqual(['3 × 8–12', 'Rest 1:30']);
    expect(routineItemFacts({ ...newRoutineItem('a', 'weight_reps'), restSeconds: 0 }, opts)).toEqual(['3 × 8–12', 'No rest']);
    expect(routineItemFacts(withSetWeight(bench, 1, 61.235), { ...opts, unit: 'lb' }).join(' ')).toContain('135 lb');
  });

  it('says the rest only on the last of a superset, as coming after it', () => {
    expect(routineItemFacts(newRoutineItem('a', 'weight_reps'), { ...opts, role: 'first' })).toEqual(['3 × 8–12']);
    expect(routineItemFacts(newRoutineItem('a', 'weight_reps'), { ...opts, role: 'last' })).toEqual(['3 × 8–12', 'Rest 1:30 after the superset']);
  });

  it('reads a hold as a time and an item with nothing set as a count', () => {
    expect(setFacts(newRoutineItem('plank', 'duration'), 'duration', 'm')).toEqual(['3 × 0:30']);
    expect(setFacts(newRoutineItem('run', 'distance'), 'distance', 'm')).toEqual(['3 sets']);
    expect(setFacts({ targets: [{ kind: 'working', repsMin: 5, repsMax: 5 }] }, 'weight_reps', 'm')).toEqual(['1 × 5']);
    expect(setFacts({ targets: [
      { kind: 'working', repsMin: 8, repsMax: 8 }, { kind: 'drop', repsMin: 12, repsMax: 12 }, { kind: 'drop', repsMin: 12, repsMax: 12 },
    ] }, 'weight_reps', 'm')).toEqual(['1 × 8', '2 drop sets']);
  });
});

describe('routineFacts', () => {
  const muscles: Record<string, ('chest' | 'triceps' | 'front_delts' | 'side_delts')[]> = {
    bench: ['chest', 'triceps'],
    press: ['front_delts', 'triceps'],
    raise: ['side_delts'],
  };
  const of = (id: string) => muscles[id] ?? [];

  it('counts the exercises and names the first three muscles they work', () => {
    expect(routineFacts([{ exerciseId: 'bench' }, { exerciseId: 'press' }, { exerciseId: 'raise' }], of))
      .toEqual(['3 exercises', 'Chest, Triceps, Front delts']);
    expect(routineFacts([{ exerciseId: 'unknown' }], of)).toEqual(['1 exercise']);
    expect(routineFacts([], of)).toEqual(['No exercises yet']);
  });
});

describe('dropping into a superset', () => {
  const v = (id: string, key: string | null = null, open = false) => ({ id, key, open });

  it('joins a row dropped between two members', () => {
    const prev = [v('a', 'k'), v('b', 'k'), v('x')];
    const next = [v('a', 'k'), v('x'), v('b', 'k')];
    expect(droppedIntoSuperset(prev, next)).toEqual({ id: 'x', key: 'k' });
  });

  it('joins from further away, and from above', () => {
    const prev = [v('x'), v('y'), v('a', 'k'), v('b', 'k')];
    const next = [v('y'), v('a', 'k'), v('x'), v('b', 'k')];
    expect(droppedIntoSuperset(prev, next)).toEqual({ id: 'x', key: 'k' });
  });

  it('leaves a row dropped beside a superset out of it', () => {
    const prev = [v('a', 'k'), v('b', 'k'), v('x')];
    expect(droppedIntoSuperset(prev, [v('x'), v('a', 'k'), v('b', 'k')])).toBeNull();
    expect(droppedIntoSuperset(prev, prev)).toBeNull();
  });

  it('does not split a superset by moving one of its own members', () => {
    const prev = [v('a', 'k'), v('b', 'k'), v('c', 'k')];
    expect(droppedIntoSuperset(prev, [v('b', 'k'), v('a', 'k'), v('c', 'k')])).toBeNull();
  });

  it('joins a row dropped next to an empty slot, on either side', () => {
    const prev = [v('s', 'k', true), v('x')];
    expect(droppedIntoSuperset(prev, [v('x'), v('s', 'k', true)])).toEqual({ id: 'x', key: 'k' });
    const prev2 = [v('x'), v('y'), v('s', 'k', true)];
    expect(droppedIntoSuperset(prev2, [v('y'), v('s', 'k', true), v('x')])).toEqual({ id: 'x', key: 'k' });
  });

  it('joins a row dropped between the last member and the slot', () => {
    const prev = [v('a', 'k'), v('s', 'k', true), v('x')];
    expect(droppedIntoSuperset(prev, [v('a', 'k'), v('x'), v('s', 'k', true)])).toEqual({ id: 'x', key: 'k' });
  });

  it('keeps an empty slot at the end of its superset', () => {
    expect(settleOpenSlots([v('s', 'k', true), v('a', 'k'), v('b', 'k'), v('z')])).toEqual(['a', 'b', 's', 'z']);
    expect(settleOpenSlots([v('s', 'k', true), v('z')])).toEqual(['s', 'z']);
  });

  it('keeps a lone key for a slot that is still open', () => {
    const rows = [{ supersetKey: 'k' }, { supersetKey: 'k' }];
    expect(normalizeSupersets([{ supersetKey: 'k' }], i => i === 0).map(i => i.supersetKey)).toEqual(['k']);
    expect(normalizeSupersets(rows, i => i === 1).map(i => i.supersetKey)).toEqual(['k', 'k']);
    expect(normalizeSupersets([{ supersetKey: 'k' }]).map(i => i.supersetKey)).toEqual([null]);
  });
});

describe('routineItemsFromSets', () => {
  const done = '2026-10-17T10:00:00.000Z';
  const set = (over: Partial<WorkoutSet>): WorkoutSet => ({
    id: 's', sessionId: 'w', exerciseId: 'a', position: 0, setIndex: 0, kind: 'working',
    weightKg: null, reps: null, durationSeconds: null, distanceM: null, rpe: null,
    completedAt: done, supersetKey: null, note: null, ...over,
  });

  it('makes one item per exercise, in the order done, with a target per set', () => {
    const items = routineItemsFromSets([
      set({ id: '3', exerciseId: 'b', position: 1, setIndex: 0, weightKg: 20, reps: 12 }),
      set({ id: '2', exerciseId: 'a', position: 0, setIndex: 1, weightKg: 60, reps: 6 }),
      set({ id: '1', exerciseId: 'a', position: 0, setIndex: 0, weightKg: 60, reps: 8 }),
    ]);
    expect(items.map(i => i.exerciseId)).toEqual(['a', 'b']);
    expect(items[0].targets).toEqual([
      { kind: 'working', repsMin: 8, repsMax: 8, weightKg: 60 },
      { kind: 'working', repsMin: 6, repsMax: 6, weightKg: 60 },
    ]);
    expect(items[0]).toMatchObject({ restSeconds: null, progression: null });
  });

  it('leaves out warm-ups, sets never ticked, and an exercise with nothing else', () => {
    const items = routineItemsFromSets([
      set({ id: '1', exerciseId: 'a', setIndex: 0, kind: 'warmup', weightKg: 20, reps: 10 }),
      set({ id: '2', exerciseId: 'a', setIndex: 1, weightKg: 60, reps: 8 }),
      set({ id: '3', exerciseId: 'a', setIndex: 2, weightKg: 60, reps: 8, completedAt: null }),
      set({ id: '4', exerciseId: 'b', position: 1, kind: 'warmup', reps: 10 }),
    ]);
    expect(items).toHaveLength(1);
    expect(items[0].targets).toHaveLength(1);
  });

  it('keeps drop and failure sets, and time and distance', () => {
    const [item] = routineItemsFromSets([
      set({ id: '1', setIndex: 0, kind: 'drop', weightKg: 40, reps: 10 }),
      set({ id: '2', setIndex: 1, kind: 'amrap', weightKg: 40, reps: 12 }),
      set({ id: '3', setIndex: 2, durationSeconds: 45, distanceM: 500 }),
    ]);
    expect(item.targets.map(t => t.kind)).toEqual(['drop', 'amrap', 'working']);
    expect(item.targets[2]).toMatchObject({ durationSeconds: 45, distanceM: 500 });
  });

  it('keeps a superset of neighbours and clears a key left on one exercise', () => {
    const items = routineItemsFromSets([
      set({ id: '1', exerciseId: 'a', position: 0, supersetKey: 'k' }),
      set({ id: '2', exerciseId: 'b', position: 1, supersetKey: 'k' }),
      set({ id: '3', exerciseId: 'c', position: 2, supersetKey: 'z' }),
    ]);
    expect(items.map(i => i.supersetKey)).toEqual(['k', 'k', null]);
  });

  it('is empty for a workout with no done working sets', () => {
    expect(routineItemsFromSets([])).toEqual([]);
  });
});

describe('sameKindIndices', () => {
  it('keeps warm-ups apart from the working sets', () => {
    expect(sameKindIndices(bench, 0)).toEqual([0]);
    expect(sameKindIndices(bench, 1)).toEqual([1, 2, 3]);
  });

  it('names nothing for a position the item does not have', () => {
    expect(sameKindIndices(bench, 9)).toEqual([]);
  });
});
