import { distanceFromDisplay, distanceMax, distanceToDisplay, formatDistance } from '../utils/distanceUnit';
import { parseSetCell } from '../utils/workoutCell';

describe('distanceUnit', () => {
  it('shows meters and kilometers as it always did', () => {
    expect(formatDistance(400, 'm')).toBe('400 m');
    expect(formatDistance(1500, 'm')).toBe('1.5 km');
  });

  it('shows feet below a mile and miles above', () => {
    expect(formatDistance(3.66, 'ft')).toBe('12 ft');
    expect(formatDistance(12, 'ft')).toBe('39 ft');
    expect(formatDistance(2414, 'ft')).toBe('1.5 mi');
  });

  it('reads a typed figure back as the same figure', () => {
    for (const ft of [1, 12, 40, 100, 333, 5000]) expect(distanceToDisplay(distanceFromDisplay(ft, 'ft'), 'ft')).toBe(ft);
    expect(distanceFromDisplay(20, 'm')).toBe(20);
  });

  it('stores a distance typed in feet as meters, and caps it at the same distance', () => {
    expect(parseSetCell('distance', '40', 'kg', 'ft')).toEqual({ distanceM: 12.19 });
    expect(parseSetCell('distance', '40', 'kg', 'm')).toEqual({ distanceM: 40 });
    expect(parseSetCell('distance', '99999999', 'kg', 'ft')).toEqual({ distanceM: distanceFromDisplay(distanceMax('ft'), 'ft') });
  });
});
