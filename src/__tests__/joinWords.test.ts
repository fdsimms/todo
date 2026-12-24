import { joinAnd, joinOr } from '../utils/joinWords';

describe('joinAnd', () => {
  it('reads as a sentence would, whatever the length', () => {
    expect(joinAnd([])).toBe('');
    expect(joinAnd(['Rewards'])).toBe('Rewards');
    expect(joinAnd(['Rewards', 'Workouts'])).toBe('Rewards and Workouts');
    expect(joinAnd(['Groceries', 'Rewards', 'Workouts'])).toBe('Groceries, Rewards and Workouts');
  });
});

describe('joinOr', () => {
  it('offers the same list as a choice', () => {
    expect(joinOr(['Work'])).toBe('Work');
    expect(joinOr(['Work', 'Vacation', 'Family'])).toBe('Work, Vacation or Family');
  });
});
