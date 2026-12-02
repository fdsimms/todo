import {
  EVENT_TASK_LINK_GRACE_DAYS,
  anchorsForEvent,
  eventPickerSections,
  eventPickerWhen,
  eventTaskKey,
  movedLinkedEvents,
  movedEventNote,
  movedEventContextRows,
  parseEventTaskLinks,
  pruneStaleEventTaskLinks,
  rekeyEventTasks,
  tasksForEvent,
  withEventTasks,
} from '../utils/eventTaskLinks';
import type { BusyEvent } from '../utils/calendarBusy';

// eventPeople reaches calendarHistory, which reaches dateUtils and the
// settings store. Same stub eventPeople's own tests use.
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ dayResetTime: '00:00', weekStartsOn: 0 }),
  },
}));

const at = (d: number, h: number) => new Date(2026, 8, d, h).toISOString();

function event(over: Partial<BusyEvent> = {}): BusyEvent {
  return {
    id: 'e1',
    title: 'Dinner',
    start: at(26, 18),
    end: at(26, 20),
    allDay: false,
    calendarId: 'cal',
    location: null,
    status: 'confirmed',
    availability: 'busy',
    ...over,
  };
}

const windowStart = new Date(2026, 8, 25);
const windowEnd = new Date(2026, 9, 9);

describe('withEventTasks / tasksForEvent', () => {
  it('records tasks against one occurrence, adding without repeats', () => {
    let links = withEventTasks({}, event(), ['t1']);
    links = withEventTasks(links, event(), ['t1', 't2']);
    expect(tasksForEvent(links, event())).toEqual(['t1', 't2']);
    expect(tasksForEvent(links, event({ start: at(27, 18) }))).toEqual([]);
  });

  it('adds nothing for an empty list', () => {
    expect(withEventTasks({}, event(), [])).toEqual({});
  });
});

describe('rekeyEventTasks', () => {
  it('moves the tasks onto where the event now sits', () => {
    const links = withEventTasks({}, event(), ['t1']);
    const moved = event({ start: at(28, 18), end: at(28, 20) });
    const next = rekeyEventTasks(links, eventTaskKey(event()), moved);
    expect(tasksForEvent(next, event())).toEqual([]);
    expect(tasksForEvent(next, moved)).toEqual(['t1']);
  });

  it('leaves the record alone for an unknown key', () => {
    const links = withEventTasks({}, event(), ['t1']);
    expect(rekeyEventTasks(links, 'nope', event())).toEqual(links);
  });
});

describe('movedLinkedEvents', () => {
  const links = withEventTasks({}, event(), ['t1']);

  it('finds an event whose only occurrence now has a different start', () => {
    const moved = event({ start: at(28, 18), end: at(28, 20) });
    const out = movedLinkedEvents(links, [moved], windowStart, windowEnd);
    expect(out).toHaveLength(1);
    expect(out[0].event).toBe(moved);
  });

  it('says nothing while the event is still where it was', () => {
    expect(movedLinkedEvents(links, [event()], windowStart, windowEnd)).toEqual([]);
  });

  it('refuses a series: two occurrences of the id means no guess', () => {
    const a = event({ start: at(28, 18), end: at(28, 20) });
    const b = event({ start: at(5, 18), end: at(5, 20) });
    expect(movedLinkedEvents(links, [a, b], windowStart, windowEnd)).toEqual([]);
  });

  it('says nothing when the event is gone entirely', () => {
    expect(movedLinkedEvents(links, [], windowStart, windowEnd)).toEqual([]);
  });

  it('ignores a cancelled occurrence', () => {
    const moved = event({ start: at(28, 18), end: at(28, 20), status: 'canceled' });
    expect(movedLinkedEvents(links, [moved], windowStart, windowEnd)).toEqual([]);
  });

  it('says nothing when the old start is outside the window, so its absence means nothing', () => {
    const past = withEventTasks({}, event({ start: at(20, 18), end: at(20, 20) }), ['t1']);
    const later = event({ start: at(28, 18), end: at(28, 20) });
    expect(movedLinkedEvents(past, [later], windowStart, windowEnd)).toEqual([]);
  });
});

describe('pruneStaleEventTaskLinks', () => {
  it(`keeps a link for ${EVENT_TASK_LINK_GRACE_DAYS} days past the event, then drops it`, () => {
    const links = withEventTasks({}, event(), ['t1']);
    expect(pruneStaleEventTaskLinks(links, new Date(2026, 8, 30))).toEqual(links);
    expect(pruneStaleEventTaskLinks(links, new Date(2026, 9, 10))).toEqual({});
  });
});

describe('parseEventTaskLinks', () => {
  it('reads back what was written', () => {
    const links = withEventTasks({}, event(), ['t1']);
    expect(parseEventTaskLinks(JSON.stringify(links))).toEqual(links);
  });

  it('treats malformed data as nothing', () => {
    expect(parseEventTaskLinks(null)).toEqual({});
    expect(parseEventTaskLinks('{')).toEqual({});
    expect(parseEventTaskLinks('[]')).toEqual({});
    expect(parseEventTaskLinks(JSON.stringify({ k: { eventId: 'e1' } }))).toEqual({});
  });
});

describe('anchorsForEvent', () => {
  it('anchors a timed event on its start and end', () => {
    const { start, end } = anchorsForEvent(event());
    expect(start).toEqual(new Date(2026, 8, 26, 18));
    expect(end!.getDate()).toBe(26);
  });

  it("reads an all-day event's last day before its exclusive end", () => {
    const allDay = event({ allDay: true, start: new Date(2026, 8, 26).toISOString(), end: new Date(2026, 8, 28).toISOString() });
    const { start, end } = anchorsForEvent(allDay);
    expect(start!.getDate()).toBe(26);
    expect(end!.getDate()).toBe(27);
  });
});

describe('movedEventNote', () => {
  const links = withEventTasks({}, event(), ['t1', 't2']);
  const [moved] = movedLinkedEvents(links, [event({ start: at(28, 18), end: at(28, 20) })], windowStart, windowEnd);

  it('counts the planned tasks that still exist', () => {
    expect(movedEventNote(moved, new Set(['t1', 't2']))).toBe('Moved, 2 tasks');
    expect(movedEventNote(moved, new Set(['t1']))).toBe('Moved, 1 task');
  });

  it('says nothing once none are left', () => {
    expect(movedEventNote(moved, new Set())).toBeNull();
  });
});

describe('movedEventContextRows', () => {
  const links = withEventTasks({}, event(), ['t1']);
  const moved = movedLinkedEvents(links, [event({ start: at(28, 18), end: at(28, 20) })], windowStart, windowEnd);
  const base = { liveTaskIds: new Set(['t1']), category: 'Calendar', use24Hour: true };

  it('gives a moved-off-today event a row of its own, carrying the note', () => {
    const rows = movedEventContextRows(moved, { ...base, isOnToday: () => false });
    expect(rows).toHaveLength(1);
    expect(rows[0].title).toBe('Dinner');
    expect(rows[0].movedNote).toBe('Moved, 1 task');
    expect(rows[0].caption).toContain('18:00');
    expect(rows[0].category).toBe('Calendar');
  });

  it("leaves an event that moved onto today to its own row", () => {
    expect(movedEventContextRows(moved, { ...base, isOnToday: () => true })).toEqual([]);
  });

  it('draws nothing once none of its tasks are left', () => {
    expect(movedEventContextRows(moved, { ...base, liveTaskIds: new Set(), isOnToday: () => false })).toEqual([]);
  });
});


describe('eventPickerSections', () => {
  const now = new Date(2026, 8, 26, 12);
  const todayStart = new Date(2026, 8, 26);

  it('lists live events that are not over, nearest first, one copy per occurrence', () => {
    const sections = eventPickerSections(
      [
        [
          event({ id: 'late', title: 'Late', start: at(28, 9), end: at(28, 10) }),
          event({ id: 'over', title: 'Over', start: at(26, 8), end: at(26, 9) }),
          event({ id: 'cancelled', title: 'Cancelled', start: at(27, 9), end: at(27, 10), status: 'canceled' }),
          event({ id: 'soon', title: 'Soon', start: at(26, 18), end: at(26, 20) }),
        ],
        // The trip read repeats a multi-day event the fortnight read already holds.
        [event({ id: 'soon', title: 'Soon', start: at(26, 18), end: at(26, 20) })],
      ],
      now,
      todayStart
    );
    expect(sections).toHaveLength(1);
    expect(sections[0].key).toBe('week');
    expect(sections[0].events.map(e => e.title)).toEqual(['Soon', 'Late']);
  });

  it('keeps an event that is under way', () => {
    const [section] = eventPickerSections(
      [[event({ id: 'now', title: 'Now', start: at(26, 11), end: at(26, 13) })]],
      now,
      todayStart
    );
    expect(section.events.map(e => e.title)).toEqual(['Now']);
  });

  it('puts events a week or more out under Later', () => {
    const sections = eventPickerSections(
      [[
        event({ id: 'a', title: 'A', start: at(27, 9), end: at(27, 10) }),
        event({ id: 'b', title: 'B', start: at(30, 9), end: at(30, 10) }),
        event({ id: 'c', title: 'C', start: new Date(2026, 9, 3, 9).toISOString(), end: new Date(2026, 9, 3, 10).toISOString() }),
      ]],
      now,
      todayStart
    );
    expect(sections.map(s => s.key)).toEqual(['week', 'later']);
    expect(sections[0].events.map(e => e.title)).toEqual(['A', 'B']);
    expect(sections[1].events.map(e => e.title)).toEqual(['C']);
  });

  it('is empty when nothing is coming up', () => {
    expect(eventPickerSections([[]], now, todayStart)).toEqual([]);
  });
});

describe('eventPickerWhen', () => {
  it('names the day and the time for a timed event', () => {
    expect(eventPickerWhen(event({ start: at(26, 19), end: at(26, 20) }), false)).toBe('Sat, Sep 26 · 7:00 PM');
    expect(eventPickerWhen(event({ start: at(26, 19), end: at(26, 20) }), true)).toBe('Sat, Sep 26 · 19:00');
  });

  it('says all day for a one-day all-day event', () => {
    const when = eventPickerWhen(
      event({ allDay: true, start: new Date(2026, 8, 26).toISOString(), end: new Date(2026, 8, 27).toISOString() }),
      false
    );
    expect(when).toBe('Sat, Sep 26 · All day');
  });

  it('names the last day of a trip, not the midnight after it', () => {
    const when = eventPickerWhen(
      event({ allDay: true, start: new Date(2026, 8, 28).toISOString(), end: new Date(2026, 9, 3).toISOString() }),
      false
    );
    expect(when).toBe('Sep 28 to Oct 2 · All day');
  });
});
