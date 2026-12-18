import { daysOverdue, overdueLabel, landsOnToday } from '../utils/overdueLabel';

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ dayResetTime: '00:00', weekStartsOn: 0, holidaySet: 'none', customHolidays: [] }),
  },
}));

// Wed Dec 16 2026, 10:57 PM local.
const NOW = new Date(2026, 11, 16, 22, 57);
const noon = (m: number, d: number) => new Date(2026, m, d, 12).toISOString();

describe('overdueLabel', () => {
  it('says nothing for today or a later day', () => {
    expect(overdueLabel({ dueDate: noon(11, 16), deferUntil: null, completed: false }, '00:00', NOW)).toBeNull();
    expect(overdueLabel({ dueDate: noon(11, 17), deferUntil: null, completed: false }, '00:00', NOW)).toBeNull();
  });

  it('says nothing for a task with no date or a finished one', () => {
    expect(overdueLabel({ dueDate: null, deferUntil: null, completed: false }, '00:00', NOW)).toBeNull();
    expect(overdueLabel({ dueDate: noon(11, 10), deferUntil: null, completed: true }, '00:00', NOW)).toBeNull();
  });

  it('names yesterday, then the number of days', () => {
    expect(overdueLabel({ dueDate: noon(11, 15), deferUntil: null, completed: false }, '00:00', NOW)).toBe('From yesterday');
    expect(overdueLabel({ dueDate: noon(11, 13), deferUntil: null, completed: false }, '00:00', NOW)).toBe('From 3 days ago');
  });

  it('measures from the deferred day, since a task you moved is not late', () => {
    const task = { dueDate: noon(11, 10), deferUntil: noon(11, 16), completed: false };
    expect(overdueLabel(task, '00:00', NOW)).toBeNull();
  });

  it('counts the small hours as the previous day under a late day start', () => {
    // 1:30 AM Dec 17 with a 4 AM reset is still Dec 16, so Dec 16 is not late.
    const small = new Date(2026, 11, 17, 1, 30);
    expect(daysOverdue({ dueDate: noon(11, 16), deferUntil: null }, '04:00', small)).toBe(0);
    expect(daysOverdue({ dueDate: noon(11, 15), deferUntil: null }, '04:00', small)).toBe(1);
  });
});

describe('landsOnToday', () => {
  it('is true for a successor dated today or earlier, false for tomorrow or no date', () => {
    expect(landsOnToday({ dueDate: noon(11, 16) }, '00:00', NOW)).toBe(true);
    expect(landsOnToday({ dueDate: noon(11, 17) }, '00:00', NOW)).toBe(false);
    expect(landsOnToday({ dueDate: null }, '00:00', NOW)).toBe(false);
    expect(landsOnToday(null, '00:00', NOW)).toBe(false);
  });
});
