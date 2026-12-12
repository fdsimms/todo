import { medicationChecklistPlan } from '../utils/medicationChecklistSync';
import { medicationKey } from '../utils/medicationLog';

const line = (id: string, title: string, completed = false) => ({ id, title, completed });
const keys = (...names: string[]) => names.map(medicationKey);

describe('medicationChecklistPlan', () => {
  it('adds a medicine started since the list was made', () => {
    const plan = medicationChecklistPlan(keys('Naltrexone'), [line('a', 'Naltrexone')], ['Naltrexone', 'Ritual Omega-3']);
    expect(plan.add).toEqual(['Ritual Omega-3']);
    expect(plan.seen).toEqual(keys('Naltrexone', 'Ritual Omega-3'));
    expect(plan.removeIds).toEqual([]);
    expect(plan.changed).toBe(true);
  });

  it('removes an unchecked line for a medicine you stopped, and keeps a checked one', () => {
    const lines = [line('a', 'Naltrexone'), line('b', 'Tums'), line('c', 'Dramamine', true)];
    const plan = medicationChecklistPlan(keys('Naltrexone', 'Tums', 'Dramamine'), lines, ['Naltrexone']);
    expect(plan.removeIds).toEqual(['b']);
    expect(plan.seen).toEqual(keys('Naltrexone'));
  });

  it('never removes a line the checklist did not offer', () => {
    const lines = [line('a', 'Pill organizer'), line('b', 'Tums')];
    const plan = medicationChecklistPlan(keys('Tums'), lines, []);
    expect(plan.removeIds).toEqual(['b']);
  });

  it('leaves a line you deleted by hand deleted', () => {
    const plan = medicationChecklistPlan(keys('Naltrexone', 'Tums'), [line('a', 'Naltrexone')], ['Naltrexone', 'Tums']);
    expect(plan.add).toEqual([]);
    expect(plan.changed).toBe(false);
  });

  it('does not double a name a line already carries, checked or not', () => {
    const plan = medicationChecklistPlan([], [line('a', 'naltrexone', true)], ['Naltrexone']);
    expect(plan.add).toEqual([]);
    expect(plan.seen).toEqual(keys('Naltrexone'));
  });

  it('brings a line back when a stopped medicine is taken again', () => {
    const stopped = medicationChecklistPlan(keys('Tums'), [line('b', 'Tums')], []);
    expect(stopped.seen).toEqual([]);
    const resumed = medicationChecklistPlan(stopped.seen, [], ['Tums']);
    expect(resumed.add).toEqual(['Tums']);
  });

  it('does nothing when the list already matches', () => {
    const plan = medicationChecklistPlan(keys('A', 'B'), [line('1', 'A'), line('2', 'B')], ['A', 'B']);
    expect(plan.changed).toBe(false);
  });
});
