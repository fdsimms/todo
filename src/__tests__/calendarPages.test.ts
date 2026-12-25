import { alignedOffset, dayTitle, daySpanLabel, longestPeriodTitles, monthPageAt, monthTitle } from '../utils/calendarPages';
import { dayKeyOf } from '../utils/dateUtils';

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ dayResetTime: '00:00' }),
  },
}));

const today = new Date(2026, 11, 25);

describe('monthPageAt', () => {
  const january = { month: new Date(2027, 0, 1), selectedKey: '2027-01-18' };

  it('selects the 1st of the month turned to', () => {
    const page = monthPageAt(january, 'month', 1, today);
    expect(dayKeyOf(page.month)).toBe('2027-02-01');
    expect(page.selectedKey).toBe('2027-02-01');
  });

  it("selects today on the way back to today's month", () => {
    const page = monthPageAt(january, 'month', -1, today);
    expect(dayKeyOf(page.month)).toBe('2026-12-01');
    expect(page.selectedKey).toBe('2026-12-25');
  });

  it('keeps the month while a week or a day stays inside it', () => {
    expect(monthPageAt(january, 'week', 1, today)).toEqual({ month: january.month, selectedKey: '2027-01-25' });
    expect(monthPageAt(january, 'day', -1, today)).toEqual({ month: january.month, selectedKey: '2027-01-17' });
  });

  it('carries the month along when a week or a day leaves it', () => {
    const first = { month: january.month, selectedKey: '2027-01-01' };
    const back = monthPageAt(first, 'day', -1, today);
    expect(dayKeyOf(back.month)).toBe('2026-12-01');
    expect(back.selectedKey).toBe('2026-12-31');
    const late = { month: january.month, selectedKey: '2027-01-28' };
    const on = monthPageAt(late, 'week', 1, today);
    expect(dayKeyOf(on.month)).toBe('2027-02-01');
    expect(on.selectedKey).toBe('2027-02-04');
  });
});

describe('period titles', () => {
  it('names the second month only when the run crosses into it', () => {
    expect(daySpanLabel(new Date(2027, 0, 3), new Date(2027, 0, 9))).toBe('Jan 3 – 9');
    expect(daySpanLabel(new Date(2027, 0, 31), new Date(2027, 1, 6))).toBe('Jan 31 – Feb 6');
  });

  it('says Today for today and the weekday for any other day', () => {
    expect(dayTitle(today, true)).toBe('Today, Dec 25');
    expect(dayTitle(new Date(2026, 11, 26), false)).toBe('Sat, Dec 26');
    expect(monthTitle(today)).toBe('December 2026');
  });

  it('gives one candidate a month, in the shape its view uses', () => {
    expect(longestPeriodTitles('month')).toHaveLength(12);
    expect(longestPeriodTitles('month')[8]).toBe('September 2000');
    expect(longestPeriodTitles('days')[8]).toBe('Sep 28 – Oct 8');
    expect(longestPeriodTitles('days')[11]).toBe('Dec 28 – Jan 8');
    expect(longestPeriodTitles('day')[1]).toBe('Today, Feb 28');
  });
});

describe('alignedOffset', () => {
  const neighbor = { hoursTop: 40, contentHeight: 1500, viewHeight: 600 };

  it('puts the same hour at the same height', () => {
    expect(alignedOffset({ offset: 500, hoursTop: 100 }, neighbor)).toBe(440);
    expect(alignedOffset({ offset: 500, hoursTop: 0 }, neighbor)).toBe(540);
  });

  it('opens at the top while the day showing is at its top', () => {
    expect(alignedOffset({ offset: 0, hoursTop: 0 }, neighbor)).toBe(0);
    expect(alignedOffset({ offset: -30, hoursTop: 0 }, neighbor)).toBe(0);
  });

  it('stays inside what the neighbor can scroll', () => {
    expect(alignedOffset({ offset: 20, hoursTop: 100 }, neighbor)).toBe(0);
    expect(alignedOffset({ offset: 1200, hoursTop: 100 }, neighbor)).toBe(900);
    expect(alignedOffset({ offset: 50, hoursTop: 0 }, { hoursTop: 0, contentHeight: 300, viewHeight: 600 })).toBe(0);
  });
});
