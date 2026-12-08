import { asksAboutFood, foodReminderText, hoursSinceLastFood } from '../utils/moodFoodReminder';

const now = new Date(2026, 10, 30, 18, 0);
const at = (daysAgo: number, hour: number, minute = 0) => ({ atISO: new Date(2026, 10, 30 - daysAgo, hour, minute).toISOString() });
const dayStart = new Date(2026, 10, 30, 4, 0);
const noWater = () => false;

describe('asksAboutFood', () => {
  it('asks for a low mood or any symptom', () => {
    expect(asksAboutFood(2, 0)).toBe(true);
    expect(asksAboutFood(1, 0)).toBe(true);
    expect(asksAboutFood(null, 1)).toBe(true);
    expect(asksAboutFood(5, 1)).toBe(true);
  });
  it('does not ask for an OK or good mood, or an empty entry', () => {
    expect(asksAboutFood(3, 0)).toBe(false);
    expect(asksAboutFood(5, 0)).toBe(false);
    expect(asksAboutFood(null, 0)).toBe(false);
  });
});

describe('hoursSinceLastFood', () => {
  it('counts whole hours since the latest entry once past the threshold', () => {
    expect(hoursSinceLastFood([at(0, 8), at(0, 12, 30)], now, dayStart, noWater, false)).toBe(5);
  });
  it('is null under the threshold', () => {
    expect(hoursSinceLastFood([at(0, 13, 30)], now, dayStart, noWater, false)).toBeNull();
  });
  it('is null while a fast runs', () => {
    expect(hoursSinceLastFood([at(0, 8)], now, dayStart, noWater, true)).toBeNull();
  });
  it('is null when nothing was logged yet today', () => {
    expect(hoursSinceLastFood([], now, dayStart, noWater, false)).toBeNull();
  });
  it('ignores food from before the current day started', () => {
    expect(hoursSinceLastFood([at(1, 22), at(0, 3, 30)], now, dayStart, noWater, false)).toBeNull();
    expect(hoursSinceLastFood([at(1, 22), at(0, 8)], now, dayStart, noWater, false)).toBe(10);
  });
  it('ignores water', () => {
    const entries = [{ ...at(0, 8), water: false }, { ...at(0, 16), water: true }];
    expect(hoursSinceLastFood(entries, now, dayStart, e => e.water, false)).toBe(10);
  });
  it('ignores an entry planned for later', () => {
    expect(hoursSinceLastFood([at(0, 7), at(0, 19)], now, dayStart, noWater, false)).toBe(11);
  });
});

describe('foodReminderText', () => {
  it('asks a question without naming a feeling or a cause', () => {
    const text = foodReminderText(6);
    expect(text).toBe('You last logged food 6 hours ago. Have you eaten since?');
    expect(text).not.toMatch(/—|sugar|hungry|depress|anxi|unwell/i);
  });
});
