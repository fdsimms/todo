import { MAX_DOSE_STEPS, doseSteps, parseQuickDose, steppedDose, withUsualAmount } from '../utils/quickDose';

const vocab = ['Ibuprofen', 'Vitamin D'];

describe('parseQuickDose', () => {
  it('reads a known medication with an amount', () => {
    expect(parseQuickDose('took ibuprofen 400mg', vocab)).toEqual({ name: 'Ibuprofen', amount: 400, unit: 'mg' });
    expect(parseQuickDose('Took 400 mg of ibuprofen', vocab)).toEqual({ name: 'Ibuprofen', amount: 400, unit: 'mg' });
  });

  it('reads a known medication with no amount', () => {
    expect(parseQuickDose('took vitamin d', vocab)).toEqual({ name: 'Vitamin D', amount: null, unit: null });
  });

  it('records a new medication only when an amount says it is one', () => {
    expect(parseQuickDose('took 2 tablets of melatonin', vocab)).toEqual({ name: 'melatonin', amount: 2, unit: 'tablet' });
    expect(parseQuickDose('took melatonin', vocab)).toBeNull();
  });

  it('normalises unit words', () => {
    expect(parseQuickDose('took 2 pills ibuprofen', vocab)?.unit).toBe('tablet');
    expect(parseQuickDose('took ibuprofen 1.5 ml.', vocab)).toEqual({ name: 'Ibuprofen', amount: 1.5, unit: 'ml' });
  });

  it('leaves everything else as a task', () => {
    expect(parseQuickDose('take ibuprofen 400mg', vocab)).toBeNull();
    expect(parseQuickDose('took the car in', vocab)).toBeNull();
    expect(parseQuickDose('ibuprofen 400mg', vocab)).toBeNull();
    expect(parseQuickDose('took', vocab)).toBeNull();
  });
});

describe('withUsualAmount', () => {
  const usual = { amount: 1, unit: 'tablet' };

  it('fills in the usual amount when none was typed', () => {
    expect(withUsualAmount({ name: 'Sumatriptan', amount: null, unit: null }, usual))
      .toEqual({ name: 'Sumatriptan', amount: 1, unit: 'tablet' });
  });

  it('keeps an amount that was typed', () => {
    const typed = { name: 'Ibuprofen', amount: 400, unit: 'mg' };
    expect(withUsualAmount(typed, usual)).toBe(typed);
  });

  it('leaves a dose with no amount alone when the medication has no usual one', () => {
    const bare = { name: 'Vitamin D', amount: null, unit: null };
    expect(withUsualAmount(bare, null)).toBe(bare);
  });
});

describe('doseSteps and steppedDose', () => {
  it('steps a counted unit by one, and a fractional one by a half', () => {
    expect(doseSteps({ name: 'Sumatriptan', amount: 1, unit: 'tablet' })).toEqual({ step: 1, count: 1 });
    expect(doseSteps({ name: 'Sumatriptan', amount: 1.5, unit: 'tablet' })).toEqual({ step: 0.5, count: 3 });
    expect(steppedDose({ name: 'Sumatriptan', amount: 1, unit: 'tablet' }, 2).amount).toBe(2);
  });

  it('steps a measured unit by half the amount it started at, so a half dose is reachable', () => {
    expect(doseSteps({ name: 'Ibuprofen', amount: 400, unit: 'mg' })).toEqual({ step: 200, count: 2 });
    expect(steppedDose({ name: 'Ibuprofen', amount: 400, unit: 'mg' }, 3).amount).toBe(600);
    expect(steppedDose({ name: 'DayQuil', amount: 30, unit: 'ml' }, 1).amount).toBe(15);
  });

  it('has nothing to step on a dose with no amount', () => {
    const bare = { name: 'Vitamin D', amount: null, unit: null };
    expect(doseSteps(bare)).toBeNull();
    expect(steppedDose(bare, 3)).toBe(bare);
  });

  it('never goes below one step or past the most a row offers', () => {
    const one = { name: 'Sumatriptan', amount: 1, unit: 'tablet' };
    expect(steppedDose(one, 0).amount).toBe(1);
    expect(steppedDose(one, 500).amount).toBe(MAX_DOSE_STEPS);
  });
});
