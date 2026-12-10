import { applyCalendarColors, parseCalendarColors, withCalendarColor } from '../utils/calendarColors';

const cal = (color: string) => ({ title: 'Work', color, readOnly: false });

describe('parseCalendarColors', () => {
  it('reads a stored map and drops anything that is not a hex color', () => {
    expect(parseCalendarColors(JSON.stringify({ a: '#0A84FF', b: 'red', c: 5, '': '#000000' }))).toEqual({ a: '#0A84FF' });
  });
  it('treats missing, malformed and non-object values as no overrides', () => {
    expect(parseCalendarColors(null)).toEqual({});
    expect(parseCalendarColors('not json')).toEqual({});
    expect(parseCalendarColors('["#0A84FF"]')).toEqual({});
    expect(parseCalendarColors('null')).toEqual({});
  });
});

describe('withCalendarColor', () => {
  it('sets, replaces and removes one calendar without touching the others', () => {
    const one = withCalendarColor({ b: '#30D158' }, 'a', '#0A84FF');
    expect(one).toEqual({ a: '#0A84FF', b: '#30D158' });
    expect(withCalendarColor(one, 'a', '#FF9F0A')).toEqual({ a: '#FF9F0A', b: '#30D158' });
    expect(withCalendarColor(one, 'a', null)).toEqual({ b: '#30D158' });
  });
  it('does not mutate its input', () => {
    const input = { a: '#0A84FF' };
    withCalendarColor(input, 'a', null);
    expect(input).toEqual({ a: '#0A84FF' });
  });
});

describe('applyCalendarColors', () => {
  it('replaces the color of an overridden calendar and keeps the rest of its info', () => {
    const out = applyCalendarColors({ a: cal('#111111'), b: cal('#222222') }, { a: '#0A84FF' });
    expect(out.a).toEqual({ title: 'Work', color: '#0A84FF', readOnly: false });
    expect(out.b.color).toBe('#222222');
  });
  it('returns the same object when nothing is overridden or the color already matches', () => {
    const calendars = { a: cal('#111111') };
    expect(applyCalendarColors(calendars, {})).toBe(calendars);
    expect(applyCalendarColors(calendars, { a: '#111111' })).toBe(calendars);
  });
  it('ignores an override for a calendar that is not in the read', () => {
    const calendars = { a: cal('#111111') };
    expect(applyCalendarColors(calendars, { gone: '#0A84FF' })).toBe(calendars);
  });
});
