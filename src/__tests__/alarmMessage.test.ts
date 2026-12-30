import { messageChoices } from '../utils/alarmMessage';
import type { BusyEvent } from '../utils/calendarBusy';

const DAY = new Date(2026, 9, 15);
const clock = (at: Date) => `${at.getHours()}:00`;
const event = (title: string, start: Date, over: Partial<BusyEvent> = {}): BusyEvent => ({
  id: title, title, start: start.toISOString(), end: start.toISOString(), allDay: false, calendarId: 'c',
  location: null, status: 'confirmed', availability: 'busy', ...over,
});
const task = (id: string, due: Date, over = {}) => ({
  id, title: id, dueDate: due.toISOString(), completed: false, archived: false, parentId: null, ...over,
});

describe('messageChoices', () => {
  it('offers that day’s events in time order, then its open tasks', () => {
    const choices = messageChoices(
      [event('Lunch', new Date(2026, 9, 15, 12)), event('Dentist', new Date(2026, 9, 15, 9)), event('Today', new Date(2026, 9, 14, 9))],
      [
        task('Trash', new Date(2026, 9, 15, 12)),
        task('Done', new Date(2026, 9, 15, 12), { completed: true }),
        task('Set alarm', new Date(2026, 9, 15, 12)),
        task('Later', new Date(2026, 9, 16, 12)),
      ],
      DAY, clock, 'Set alarm',
    );
    expect(choices.map(c => [c.kind, c.text, c.detail])).toEqual([
      ['event', 'Dentist', '9:00'], ['event', 'Lunch', '12:00'], ['task', 'Trash', null],
    ]);
  });

  it('gives an all-day event no time and leaves out a canceled one', () => {
    const choices = messageChoices(
      [event('Trip', DAY, { allDay: true }), event('Off', DAY, { status: 'canceled' })], [], DAY, clock, null);
    expect(choices.map(c => [c.text, c.detail])).toEqual([['Trip', null]]);
  });
});
