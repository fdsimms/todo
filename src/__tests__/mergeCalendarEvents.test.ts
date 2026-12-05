import type { BusyEvent } from '../utils/calendarBusy';
import {
  calendarCountText,
  mergedBadgeLabel,
  otherCopiesOf,
  mergeDuplicateEvents,
  mergedForList,
  normalizeEventTitle,
} from '../utils/mergeCalendarEvents';

let n = 0;
const ev = (title: string, calendarId: string, start: string, end: string, extra: Partial<BusyEvent> = {}): BusyEvent => ({
  id: `e${++n}`,
  title,
  start: `2026-12-04T${start}`,
  end: `2026-12-04T${end}`,
  allDay: false,
  calendarId,
  location: null,
  status: 'confirmed',
  availability: 'busy',
  ...extra,
});

describe('normalizeEventTitle', () => {
  it('ignores case, accents, punctuation and spacing', () => {
    expect(normalizeEventTitle('  Café  –  DÎNER! ')).toBe('cafe diner');
  });
});

describe('mergeDuplicateEvents', () => {
  it('merges identical events on different calendars into one, covering both', () => {
    const a = ev('Dinner at Dirt Candy', 'work', '21:00', '22:00');
    const b = ev('Dinner at Dirt Candy', 'home', '21:00', '22:00');
    const out = mergeDuplicateEvents([a, b]);
    expect(out).toHaveLength(1);
    expect(out[0].calendarCount).toBe(2);
    expect(out[0].ids.sort()).toEqual([a.id, b.id].sort());
  });

  it('merges the looser cluster: a title inside another, different lengths', () => {
    const res = ev('Reservation at Dirt Candy', 'a', '21:00', '21:25');
    const d1 = ev('Dinner at Dirt Candy', 'b', '21:00', '22:00');
    const d2 = ev('Dinner at Dirt Candy', 'c', '21:00', '22:00');
    const candy = ev('Dirt Candy', 'd', '21:05', '23:00');
    const out = mergeDuplicateEvents([res, d1, d2, candy]);
    expect(out).toHaveLength(1);
    expect(out[0].calendarCount).toBe(4);
    // The longest copy stands for the group.
    expect(out[0].event.id).toBe(candy.id);
    expect(out[0].ids[0]).toBe(candy.id);
  });

  it('gives the same groups whatever order the events arrive in', () => {
    const list = [
      ev('Reservation at Dirt Candy', 'a', '21:00', '21:25'),
      ev('Dinner at Dirt Candy', 'b', '21:00', '22:00'),
      ev('Dirt Candy', 'd', '21:05', '23:00'),
    ];
    expect(mergeDuplicateEvents(list)).toHaveLength(1);
    expect(mergeDuplicateEvents([...list].reverse())).toHaveLength(1);
    expect(mergeDuplicateEvents([list[1], list[0], list[2]])).toHaveLength(1);
  });

  it('merges events linked through a third one even when two share a calendar', () => {
    // Two calendars, four events: "Dinner" is on both, and a confirmation and the
    // restaurant's own entry each sit on one. That is one dinner, not three blocks.
    const list = [
      ev('Dinner at Dirt Candy', 'a', '20:45', '22:00'),
      ev('Dinner at Dirt Candy', 'b', '20:45', '22:00'),
      ev('Reservation at Dirt Candy', 'a', '20:45', '21:15'),
      ev('Dirt Candy', 'b', '20:45', '23:30'),
    ];
    for (const order of [list, [...list].reverse(), [list[2], list[3], list[0], list[1]]]) {
      const out = mergeDuplicateEvents(order);
      expect(out).toHaveLength(1);
      expect(out[0].calendarCount).toBe(2);
      expect(out[0].ids).toHaveLength(4);
      expect(out[0].event.title).toBe('Dirt Candy');
    }
  });

  it('counts calendars, not events, when a calendar holds two of a group', () => {
    const out = mergeDuplicateEvents([
      ev('Standup', 'work', '10:00', '10:30'),
      ev('Standup', 'work', '10:00', '10:30'),
      ev('Standup', 'home', '10:00', '10:30'),
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].calendarCount).toBe(2);
    expect(out[0].ids).toHaveLength(3);
  });

  it('never merges two events on the same calendar', () => {
    const out = mergeDuplicateEvents([
      ev('Standup', 'work', '10:00', '10:30'),
      ev('Standup', 'work', '10:00', '10:30'),
    ]);
    expect(out).toHaveLength(2);
    expect(out.every(m => m.calendarCount === 1)).toBe(true);
  });

  it('does not merge unrelated titles at the same time', () => {
    expect(mergeDuplicateEvents([
      ev('Dentist', 'a', '10:00', '11:00'),
      ev('Lunch', 'b', '10:00', '11:00'),
    ])).toHaveLength(2);
  });

  it('matches whole words only, so "Art" does not sit inside "Party"', () => {
    expect(mergeDuplicateEvents([
      ev('Party', 'a', '10:00', '11:00'),
      ev('Art', 'b', '10:00', '11:00'),
      ev('Hi', 'c', '10:00', '11:00'),
      ev('Hi there', 'd', '10:00', '11:00'),
    ])).toHaveLength(4);
  });

  it('does not merge events that start far apart or do not overlap', () => {
    expect(mergeDuplicateEvents([
      ev('Gym', 'a', '10:00', '11:00'),
      ev('Gym', 'b', '10:30', '11:30'),
    ])).toHaveLength(2);
    expect(mergeDuplicateEvents([
      ev('Gym', 'a', '10:00', '10:05'),
      ev('Gym', 'b', '10:08', '10:30'),
    ])).toHaveLength(2);
  });

  it('leaves all-day events alone', () => {
    const out = mergeDuplicateEvents([
      ev('Holiday', 'a', '00:00', '23:59', { allDay: true }),
      ev('Holiday', 'b', '00:00', '23:59', { allDay: true }),
    ]);
    expect(out).toHaveLength(2);
  });

  it('keeps first-seen order', () => {
    const a = ev('Alpha', 'a', '09:00', '10:00');
    const b = ev('Beta', 'a', '11:00', '12:00');
    const c = ev('Alpha', 'b', '09:00', '10:00');
    expect(mergeDuplicateEvents([a, b, c]).map(m => m.event.title)).toEqual(['Alpha', 'Beta']);
  });
});

describe('mergedBadgeLabel', () => {
  it('spells it out in a row where there is room and shortens it where there is not', () => {
    expect(mergedBadgeLabel(3, 120, 200)).toEqual({ text: '3 calendars', layout: 'row' });
    expect(mergedBadgeLabel(3, 30, 200)).toEqual({ text: '×3', layout: 'corner' });
  });

  it('keeps a narrow lane to a row or nothing, never the corner that squeezes the title', () => {
    expect(mergedBadgeLabel(2, 120, 40)).toEqual({ text: '×2', layout: 'row' });
    expect(mergedBadgeLabel(2, 30, 40)).toEqual({ text: '×2', layout: 'none' });
  });
});

describe('otherCopiesOf', () => {
  it('lists the other copies of a merged event, and none for a lone one', () => {
    const a = ev('Dinner', 'work', '21:00', '22:00');
    const b = ev('Dinner at Dirt Candy', 'home', '21:00', '22:00');
    const c = ev('Dentist', 'work', '09:00', '10:00');
    expect(otherCopiesOf([a, b, c], a.id).map(e => e.id)).toEqual([b.id]);
    expect(otherCopiesOf([a, b, c], b.id).map(e => e.id)).toEqual([a.id]);
    expect(otherCopiesOf([a, b, c], c.id)).toEqual([]);
    expect(otherCopiesOf([a, b, c], 'missing')).toEqual([]);
  });
});

describe('calendarCountText', () => {
  it('is the wording the block and the agenda line share', () => {
    expect(calendarCountText(3)).toBe('3 calendars');
  });
});

describe('mergedForList', () => {
  const dinner = () => [
    ev('Dinner at Dirt Candy', 'bf', '20:45', '22:00'),
    ev('Dirt Candy', 'bf', '20:45', '22:00'),
    ev('Dinner at Dirt Candy', 'personal', '20:45', '22:00'),
    ev('Reservation at Dirt Candy', 'personal', '20:45', '22:00'),
    ev('Outlast', 'bf', '19:00', '23:00'),
  ];

  it('collapses the same dinner on two calendars to one event and reports 2 calendars', () => {
    const events = dinner();
    const out = mergedForList(events, true);
    expect(out.events).toHaveLength(2);
    const candy = out.events.find(e => e.title.includes('Candy'))!;
    expect(out.calendarCountOf(candy)).toBe(2);
    expect(out.calendarCountOf(out.events.find(e => e.title === 'Outlast')!)).toBe(1);
  });

  it('leaves every event alone when the setting is off', () => {
    const events = dinner();
    const out = mergedForList(events, false);
    expect(out.events).toHaveLength(5);
    expect(out.calendarCountOf(events[0])).toBe(1);
  });
});
