import { SIRI_MAX_UNITS, parseSiriRequests } from '../utils/siriRequests';

const one = (raw: object) => parseSiriRequests(JSON.stringify([{ id: 'r1', ...raw }]))[0];

describe('parseSiriRequests', () => {
  it('reads each request with its fields', () => {
    expect(one({ kind: 'nextTask' })).toEqual({ id: 'r1', kind: 'nextTask' });
    expect(one({ kind: 'useUp' })).toEqual({ id: 'r1', kind: 'useUp' });
    expect(one({ kind: 'lastDose', medicationId: 'ibuprofen', name: 'Ibuprofen' }))
      .toEqual({ id: 'r1', kind: 'lastDose', medicationId: 'ibuprofen', name: 'Ibuprofen' });
    expect(one({ kind: 'meal', slot: 'dinner', day: 'tomorrow' })).toEqual({ id: 'r1', kind: 'meal', slot: 'dinner', day: 'tomorrow' });
    expect(one({ kind: 'nutrition', nutrient: 'sodium' })).toEqual({ id: 'r1', kind: 'nutrition', nutrient: 'sodium' });
    expect(one({ kind: 'addTask', title: ' Buy stamps ', project: 'Errands', when: 'Friday' }))
      .toEqual({ id: 'r1', kind: 'addTask', title: 'Buy stamps', project: 'Errands', when: 'Friday', chosen: null });
    expect(one({ kind: 'giftIdea', person: 'Sam', idea: 'a pan' }))
      .toEqual({ id: 'r1', kind: 'giftIdea', person: 'Sam', idea: 'a pan', chosen: null });
    expect(one({ kind: 'completeTask', task: 'laundry', chosen: 't2' }))
      .toEqual({ id: 'r1', kind: 'completeTask', task: 'laundry', chosen: 't2' });
    expect(one({ kind: 'moveTask', task: 'laundry', when: 'tomorrow' }))
      .toEqual({ id: 'r1', kind: 'moveTask', task: 'laundry', when: 'tomorrow', chosen: null });
    expect(one({ kind: 'cookStep', move: 'next' })).toEqual({ id: 'r1', kind: 'cookStep', move: 'next' });
    expect(one({ kind: 'cookAmount', ingredient: 'flour' })).toEqual({ id: 'r1', kind: 'cookAmount', ingredient: 'flour' });
    expect(one({ kind: 'logSet', reps: 8, weight: 135 })).toEqual({ id: 'r1', kind: 'logSet', reps: 8, weight: 135 });
    expect(one({ kind: 'gotGrocery', item: 'milk' })).toEqual({ id: 'r1', kind: 'gotGrocery', item: 'milk', chosen: null });
    expect(one({ kind: 'capture', queue: 'dose' })).toEqual({ id: 'r1', kind: 'capture', queue: 'dose' });
  });

  it('fills in what was left out, and reads an empty string as left out', () => {
    expect(one({ kind: 'meal' })).toEqual({ id: 'r1', kind: 'meal', slot: null, day: 'today' });
    expect(one({ kind: 'meal', slot: 'brunch', day: 'Friday' })).toMatchObject({ slot: null, day: 'today' });
    expect(one({ kind: 'addTask', title: 'X', project: ' ', when: '' })).toMatchObject({ project: null, when: null });
    expect(one({ kind: 'logSet', reps: null, weight: 'heavy' })).toMatchObject({ reps: null, weight: null });
  });

  it('keeps an amount to whole units between one and the most a sentence logs', () => {
    const amount = (n: unknown) => (one({ kind: 'logUnit', task: 'water', amount: n }) as { amount: number }).amount;
    expect(amount(undefined)).toBe(1);
    expect(amount(3)).toBe(3);
    expect(amount(0)).toBe(1);
    expect(amount(500)).toBe(SIRI_MAX_UNITS);
  });

  it('answers what it can’t read as unknown, so nobody is left waiting', () => {
    for (const raw of [
      { kind: 'somethingNewer' }, {}, { kind: 'addTask', title: '  ' }, { kind: 'moveTask', task: 'laundry' },
      { kind: 'giftIdea', person: 'Sam' }, { kind: 'cookStep', move: 'sideways' }, { kind: 'capture', queue: 'coins' },
    ]) {
      expect(one(raw)).toEqual({ id: 'r1', kind: 'unknown' });
    }
  });

  it('leaves out only a record nobody could be answered for', () => {
    expect(parseSiriRequests('nonsense')).toEqual([]);
    expect(parseSiriRequests('{}')).toEqual([]);
    expect(parseSiriRequests(JSON.stringify([null, 3, { kind: 'nextTask' }, { id: 'r2', kind: 'nextTask' }])))
      .toEqual([{ id: 'r2', kind: 'nextTask' }]);
  });
});
