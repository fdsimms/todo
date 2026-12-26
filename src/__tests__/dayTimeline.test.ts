import type { Task } from '../types';
import type { BusyEvent } from '../utils/calendarBusy';
import {
  buildDayTimeline,
  openingMinute,
  cascadeEntries,
  MAX_CASCADE_DEPTH,
  MIN_CASCADE_VISIBLE_MINUTES,
  clockToDayMinutes,
  dayLengthMinutes,
  draggedColumn,
  draggedRange,
  instantToDayMinutes,
  isRailEntry,
  LANE_GAP,
  laneBox,
  railHeaderRoomMinutes,
  railInsetFor,
  RAIL_HEADER_MINUTES,
  RAIL_MIN_MINUTES,
  MINUTES_IN_DAY,
  slotMinutesAt,
  TASK_BOX_MIN_BLOCK_WIDTH,
  taskBoxFits,
} from '../utils/dayTimeline';
import { sunAnchorHHMM } from '../utils/sunTimes';

// A local minimum rather than a shared fixture, same as timeBlock.test.ts.
function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Write the report',
    completed: false,
    archived: false,
    parentId: null,
    windowStart: null,
    windowEnd: null,
    reminderTime: null,
    estimatedMinutes: null,
    effort: 0,
    timeBlockEventId: null,
    dueDate: null,
    chainEnabled: false,
    chainItems: [],
    chainIndex: 0,
    ...overrides,
  } as unknown as Task;
}

function makeEvent(start: string, end: string, overrides: Partial<BusyEvent> = {}): BusyEvent {
  return {
    id: `e-${start}`,
    title: 'Standup',
    start,
    end,
    allDay: false,
    calendarId: 'cal',
    location: null,
    status: 'confirmed',
    availability: 'busy',
    ...overrides,
  };
}

const MIDNIGHT = new Date(2026, 8, 15, 0, 0);
const FOUR_AM = new Date(2026, 8, 15, 4, 0);
const at = (h: number, m = 0) => new Date(2026, 8, 15, h, m).toISOString();

describe('clockToDayMinutes', () => {
  it('measures from the day start, not from midnight', () => {
    expect(clockToDayMinutes('09:00', MIDNIGHT)).toBe(9 * 60);
    expect(clockToDayMinutes('09:00', FOUR_AM)).toBe(5 * 60);
  });

  // The whole reason the origin is the day start: under a 4am reset, 2am is
  // the far end of the logical day rather than the beginning of it.
  it('wraps a clock time earlier than the reset to the end of the day', () => {
    expect(clockToDayMinutes('02:00', FOUR_AM)).toBe(22 * 60);
    expect(clockToDayMinutes('00:00', FOUR_AM)).toBe(20 * 60);
  });
});

describe('instantToDayMinutes', () => {
  it('places an instant inside the day and refuses one outside it', () => {
    expect(instantToDayMinutes(at(9, 30), MIDNIGHT)).toBe(9 * 60 + 30);
    expect(instantToDayMinutes(at(2), FOUR_AM)).toBeNull();
    expect(instantToDayMinutes(new Date(2026, 8, 16, 5).toISOString(), FOUR_AM)).toBeNull();
  });
});

describe('buildDayTimeline placement', () => {
  it('places a task at its own window, using both ends the user typed', () => {
    const task = makeTask({ windowStart: '09:00', windowEnd: '11:00' });
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ startMinutes: 540, endMinutes: 660, instant: false });
  });

  it('marks a checked-off task done, and never an event', () => {
    const open = makeTask({ id: 'open', windowStart: '09:00', windowEnd: '10:00' });
    const checked = makeTask({ id: 'checked', windowStart: '11:00', windowEnd: '12:00', completed: true });
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [open, checked],
      events: [makeEvent(at(13), at(14), { id: 'e' })],
    });
    expect(entries.map(e => [e.key, e.done])).toEqual([
      ['task:open', false],
      ['task:checked', true],
      ['event:e', false],
    ]);
  });

  // effectiveWindowEndTime's rule: a window that doesn't close on its own day
  // is open-ended, not inverted, so it must not produce a negative block.
  it('carries an event\'s address onto its entry, trimmed, and null when it has none', () => {
    const events = [
      makeEvent(at(10), at(11), { id: 'a', location: '  12 Main St\n' }),
      makeEvent(at(12), at(13), { id: 'b', location: '   ' }),
      makeEvent(at(14), at(15), { id: 'c', location: null }),
    ];
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events });
    expect(entries.map((e) => e.location)).toEqual(['12 Main St', null, null]);
  });

  it('treats a window running into the small hours as open-ended', () => {
    const task = makeTask({ windowStart: '22:00', windowEnd: '02:00', estimatedMinutes: 30 });
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(entries[0].startMinutes).toBe(22 * 60);
    expect(entries[0].endMinutes).toBe(22 * 60 + 30);
    expect(entries[0].endMinutes).toBeGreaterThan(entries[0].startMinutes);
  });

  it('places a window that follows the sun at that day\'s sunset, not the saved clock time', () => {
    const longitude = ((-MIDNIGHT.getTimezoneOffset() / 60) * 15 + 540) % 360 - 180;
    const here = { latitude: 0, longitude };
    const task = makeTask({ windowStart: '08:00', windowStartSun: 'sunset', estimatedMinutes: 30 });
    const sunset = sunAnchorHHMM('sunset', MIDNIGHT, here)!;
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [], sunLocation: here });
    expect(entries[0].startMinutes).toBe(clockToDayMinutes(sunset, MIDNIGHT));
    // With no location it keeps the clock time it was saved with.
    const fallback = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(fallback.entries[0].startMinutes).toBe(8 * 60);
  });

  it('places a task at its reminder when it has no window', () => {
    const task = makeTask({ reminderTime: at(14, 15), estimatedMinutes: 45 });
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(entries[0]).toMatchObject({ startMinutes: 855, endMinutes: 900, instant: false });
  });

  // "No length means no height."
  it('draws a placed task with no estimate as an instant, not a block', () => {
    const task = makeTask({ reminderTime: at(14), estimatedMinutes: null, effort: 0 });
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(entries[0].instant).toBe(true);
    expect(entries[0].endMinutes).toBe(entries[0].startMinutes);
  });

  it('reads the live chain step for the length, not the whole chain', () => {
    const task = makeTask({
      reminderTime: at(9),
      estimatedMinutes: 120,
      chainEnabled: true,
      chainIndex: 0,
      chainItems: [{ title: 'Step one', estimatedMinutes: 15 }, { title: 'Step two' }],
    } as Partial<Task>);
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(entries[0].endMinutes - entries[0].startMinutes).toBe(15);
  });

  // "No time means no position."
  it('sends a task with nothing saying when to unplaced', () => {
    const task = makeTask({ estimatedMinutes: 30 });
    const { entries, unplaced } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(entries).toHaveLength(0);
    expect(unplaced.map(t => t.id)).toEqual(['t1']);
  });

  // A dueDate is stored at local noon and means a day. Reading its clock would
  // put every task at midday and call that a plan.
  it('never places a task from its due date alone', () => {
    const task = makeTask({ dueDate: at(12) });
    const { entries, unplaced } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(entries).toHaveLength(0);
    expect(unplaced).toHaveLength(1);
  });

  it('sends a reminder that falls on another day to unplaced', () => {
    const task = makeTask({ reminderTime: new Date(2026, 8, 16, 9).toISOString() });
    const { unplaced } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(unplaced).toHaveLength(1);
  });
});

describe('buildDayTimeline events', () => {
  it('keeps all-day events off the axis entirely', () => {
    const allDay = makeEvent(at(0), at(0), { id: 'e-allday', allDay: true, title: 'Bank holiday' });
    const { entries, allDay: band } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT, tasks: [], events: [allDay, makeEvent(at(10), at(11))],
    });
    expect(band.map(e => e.id)).toEqual(['e-allday']);
    expect(entries.map(e => e.kind)).toEqual(['event']);
  });

  it('puts a timed event that runs a day or longer in the all-day band, not on the axis', () => {
    const week = makeEvent(new Date(2026, 8, 11, 18).toISOString(), new Date(2026, 8, 18, 18).toISOString(), { id: 'e-oncall', title: 'On Call' });
    const { entries, allDay: band } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT, tasks: [], events: [week, makeEvent(at(10), at(11))],
    });
    expect(band.map(e => e.id)).toEqual(['e-oncall']);
    expect(entries.map(e => e.kind)).toEqual(['event']);
  });

  it('clamps an event that runs past the end of the day rather than dropping it', () => {
    const late = makeEvent(at(23), new Date(2026, 8, 16, 1).toISOString());
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events: [late] });
    expect(entries[0].startMinutes).toBe(23 * 60);
    expect(entries[0].endMinutes).toBe(MINUTES_IN_DAY);
  });

  // The mirror of the case above, and the one that used to be dropped outright:
  // `eventsIn` selects by overlap, so a night shift reaches this builder, and
  // skipping it drew the morning it covers as free.
  it('clamps an event that began before the day rather than dropping it', () => {
    const overnight = makeEvent(
      new Date(2026, 8, 14, 22).toISOString(),
      at(6),
      { id: 'e-night', title: 'Night shift' },
    );
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events: [overnight] });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ eventId: 'e-night', startMinutes: 0, endMinutes: 6 * 60 });
    expect(entries[0].instant).toBe(false);
  });

  // Straddling a whole day means running over 24 hours, so it is an all-day band
  // event rather than a full-height strip on the axis.
  it('moves an event that straddles the day at both ends to the all-day band', () => {
    const through = makeEvent(
      new Date(2026, 8, 14, 20).toISOString(),
      new Date(2026, 8, 16, 3).toISOString(),
      { id: 'e-through' },
    );
    const { entries, allDay } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events: [through] });
    expect(entries).toHaveLength(0);
    expect(allDay.map(e => e.id)).toEqual(['e-through']);
  });

  // Under a 04:00 reset, "the day" runs 04:00–04:00, so yesterday's evening is
  // genuinely before this day starts and gets the same clamp.
  it('clamps against the logical day start, not midnight', () => {
    const early = makeEvent(at(2), at(6), { id: 'e-early' });
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: FOUR_AM, tasks: [], events: [early] });
    expect(entries[0]).toMatchObject({ startMinutes: 0, endMinutes: 2 * 60 });
  });

  it('leaves out an event that finished before the day began', () => {
    const yesterday = makeEvent(
      new Date(2026, 8, 14, 9).toISOString(),
      new Date(2026, 8, 14, 10).toISOString(),
      { id: 'e-yesterday' },
    );
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events: [yesterday] });
    expect(entries).toEqual([]);
  });

  // Without this it failed the `end > start` test and fell through to the
  // trailing clamp, drawing a mark on the axis as a block to midnight.
  it('draws a zero-length event as an instant, not a block to midnight', () => {
    const mark = makeEvent(at(10), at(10), { id: 'e-mark', title: 'Renewal date' });
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events: [mark] });
    expect(entries[0]).toMatchObject({ startMinutes: 600, endMinutes: 600, instant: true });
  });

  // The event owns the time and the task is the actionable half, so a blocked
  // out task is one entry, not two.
  it('draws a time-blocked task once, at the event hours', () => {
    const event = makeEvent(at(13), at(14), { id: 'blk-1', title: 'Write the report' });
    const task = makeTask({ timeBlockEventId: 'blk-1' });
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [event] });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'task', taskId: 't1', eventId: 'blk-1', startMinutes: 780, endMinutes: 840 });
  });

  it('still places the task when its block event is outside the loaded window', () => {
    const task = makeTask({ timeBlockEventId: 'missing', windowStart: '09:00', windowEnd: '10:00' });
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [task], events: [] });
    expect(entries[0]).toMatchObject({ startMinutes: 540, endMinutes: 600, eventId: null });
  });
});

describe('buildDayTimeline lanes', () => {
  it('gives overlapping entries their own column', () => {
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [],
      events: [
        makeEvent(at(9), at(11), { id: 'a' }),
        makeEvent(at(10), at(12), { id: 'b' }),
      ],
    });
    expect(entries.map(e => [e.laneLeft, e.laneWidth])).toEqual([[0, 0.5], [0.5, 0.5]]);
  });

  it('sizes a pair by their own overlap, not by a crowd elsewhere in the same chain', () => {
    // a and b meet only each other; c runs through b's end and has two more beside it.
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [],
      events: [
        makeEvent(at(12), at(12, 30), { id: 'a' }),
        makeEvent(at(12, 15), at(13), { id: 'b' }),
        makeEvent(at(12, 50), at(15), { id: 'c' }),
        makeEvent(at(13), at(15), { id: 'd' }),
        makeEvent(at(13), at(15), { id: 'e' }),
        makeEvent(at(13), at(15), { id: 'f' }),
      ],
    });
    const slot = (id: string) => entries.find(e => e.eventId === id)!;
    expect(slot('a')).toMatchObject({ laneLeft: 0, laneWidth: 0.5 });
    expect(slot('b')).toMatchObject({ laneLeft: 0.5, laneWidth: 0.5 });
    expect(slot('d').laneWidth).toBe(0.25);
  });

  it('keeps the full width for two blocks that only brush each other', () => {
    // a runs 7:00 to 8:10 and b starts at 8:00: ten minutes of a's empty tail.
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [],
      events: [
        makeEvent(at(7), at(8, 10), { id: 'a' }),
        makeEvent(at(8), at(9), { id: 'b' }),
      ],
    });
    expect(entries.map(e => [e.laneLeft, e.laneWidth])).toEqual([[0, 1], [0, 1]]);
  });

  it('still splits when the later block starts too soon after the earlier one', () => {
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [],
      events: [
        makeEvent(at(8), at(8, 30), { id: 'a' }),
        makeEvent(at(8, 15), at(9), { id: 'b' }),
      ],
    });
    expect(entries.map(e => e.laneWidth)).toEqual([0.5, 0.5]);
  });

  it('never lets two overlapping blocks share space', () => {
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [],
      events: [
        makeEvent(at(9), at(12), { id: 'a' }),
        makeEvent(at(9), at(10), { id: 'b' }),
        makeEvent(at(9, 30), at(11), { id: 'c' }),
        makeEvent(at(10), at(12), { id: 'd' }),
        makeEvent(at(10, 30), at(11, 30), { id: 'e' }),
        makeEvent(at(11), at(12), { id: 'f' }),
      ],
    });
    for (const x of entries) {
      for (const y of entries) {
        if (x === y || x.endMinutes <= y.startMinutes || y.endMinutes <= x.startMinutes) continue;
        const apart = x.laneLeft + x.laneWidth <= y.laneLeft + 1e-9 || y.laneLeft + y.laneWidth <= x.laneLeft + 1e-9;
        expect(apart).toBe(true);
      }
    }
  });

  it('reuses a column once the earlier entry has finished', () => {
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [],
      events: [
        makeEvent(at(9), at(10), { id: 'a' }),
        makeEvent(at(10), at(11), { id: 'b' }),
      ],
    });
    expect(entries.map(e => [e.laneLeft, e.laneWidth])).toEqual([[0, 1], [0, 1]]);
  });

  it('sets an instant beside the block it lands inside, not on top of it', () => {
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [makeTask({ reminderTime: at(10) })],
      events: [makeEvent(at(9), at(11), { id: 'a' })],
    });
    expect(entries.map(e => e.laneLeft).sort()).toEqual([0, 0.5]);
  });

  it('keeps a block starting shortly after an instant off the instant\'s wrapped title', () => {
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [makeTask({ reminderTime: at(11, 50) })],
      events: [makeEvent(at(12), at(13), { id: 'a' })],
    });
    expect(entries.map(e => e.laneLeft).sort()).toEqual([0, 0.5]);
    expect(entries.every(e => e.laneWidth === 0.5)).toBe(true);
  });

  it('packs a short block by the height it is drawn at, so a mark just after it gets its own column', () => {
    const { entries } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [makeTask({ reminderTime: at(21, 10) })],
      events: [makeEvent(at(21), at(21, 5), { id: 'a' })],
    });
    expect(entries.map(e => e.laneLeft).sort()).toEqual([0, 0.5]);
  });
});

describe('buildDayTimeline span', () => {
  it('draws the whole day, so any slot can be tapped', () => {
    const { firstMinute, lastMinute } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events: [] });
    expect(firstMinute).toBe(0);
    expect(lastMinute).toBe(MINUTES_IN_DAY);
  });

  it('draws the whole day however early or late the entries run', () => {
    const { firstMinute, lastMinute } = buildDayTimeline({
      mergeDuplicates: false,
      dayStart: MIDNIGHT,
      tasks: [],
      events: [makeEvent(at(6, 30), at(7)), makeEvent(at(23), at(23, 30))],
    });
    expect(firstMinute).toBe(0);
    expect(lastMinute).toBe(MINUTES_IN_DAY);
  });
});

describe('openingMinute', () => {
  it('opens an hour before now on today', () => {
    expect(openingMinute({ dayStart: MIDNIGHT, nowMinutes: 11 * 60 + 2, entryStarts: [9 * 60] })).toBe(10 * 60 + 2);
  });

  it('never opens before the start of the day', () => {
    expect(openingMinute({ dayStart: MIDNIGHT, nowMinutes: 20, entryStarts: [] })).toBe(0);
  });

  it('opens half an hour before the earliest entry on another day', () => {
    expect(openingMinute({ dayStart: MIDNIGHT, nowMinutes: null, entryStarts: [14 * 60, 6 * 60] })).toBe(5 * 60 + 30);
  });

  it('opens at 8 AM on the clock for an empty day, counted from the day start', () => {
    expect(openingMinute({ dayStart: MIDNIGHT, nowMinutes: null, entryStarts: [] })).toBe(8 * 60);
    const fourAm = new Date(2026, 8, 14, 4);
    expect(openingMinute({ dayStart: fourAm, nowMinutes: null, entryStarts: [] })).toBe(4 * 60);
  });
});

describe('slotMinutesAt', () => {
  // An axis drawn from 08:00 to 22:00 at 56pt an hour.
  const first = 8 * 60;
  const last = 22 * 60;

  it('snaps a tap down to the quarter hour it falls in', () => {
    expect(slotMinutesAt(0, first, last, 56)).toBe(8 * 60);
    expect(slotMinutesAt(56 * 6.5, first, last, 56)).toBe(14 * 60 + 30);
    expect(slotMinutesAt(56 * 6.5 + 13, first, last, 56)).toBe(14 * 60 + 30);
  });

  it('keeps the slot inside the drawn span', () => {
    expect(slotMinutesAt(-20, first, last, 56)).toBe(first);
    expect(slotMinutesAt(56 * 30, first, last, 56)).toBe(21 * 60 + 45);
  });
});

describe('draggedRange', () => {
  const block = { start: 9 * 60, end: 10 * 60 };

  it('moves both ends together, snapped to the quarter hour', () => {
    expect(draggedRange('move', block, 50)).toEqual({ start: 9 * 60 + 45, end: 10 * 60 + 45 });
    expect(draggedRange('move', block, -7)).toEqual({ start: 9 * 60, end: 10 * 60 });
  });

  it('stops a moved block at either edge of the day with its length kept', () => {
    expect(draggedRange('move', block, -2000)).toEqual({ start: 0, end: 60 });
    expect(draggedRange('move', block, 5000)).toEqual({ start: MINUTES_IN_DAY - 60, end: MINUTES_IN_DAY });
  });

  it('stretches the end alone for a resize or a new event, never below one step', () => {
    expect(draggedRange('resize', block, 38)).toEqual({ start: 9 * 60, end: 10 * 60 + 45 });
    expect(draggedRange('create', block, -300)).toEqual({ start: 9 * 60, end: 9 * 60 + 15 });
    expect(draggedRange('resize', block, 10000)).toEqual({ start: 9 * 60, end: MINUTES_IN_DAY });
  });
});

describe('draggedRange off the quarter-hour grid', () => {
  const offGrid = { start: 9 * 60 + 10, end: 10 * 60 };

  it('leaves a block where it is until the finger has moved it a step', () => {
    expect(draggedRange('move', offGrid, 2)).toEqual(offGrid);
    expect(draggedRange('resize', offGrid, -6)).toEqual(offGrid);
    expect(draggedRange('move', offGrid, 8)).toEqual({ start: 9 * 60 + 25, end: 10 * 60 + 15 });
  });

  it('moves an event shorter than a step by its own length', () => {
    expect(draggedRange('move', { start: 600, end: 610 }, 15)).toEqual({ start: 615, end: 625 });
    expect(draggedRange('move', { start: 600, end: 600 }, 15)).toEqual({ start: 615, end: 615 });
  });

  it('stops at the end of a day that is not 24 hours long', () => {
    const springForward = 23 * 60;
    expect(draggedRange('move', { start: 600, end: 660 }, 5000, undefined, springForward)).toEqual({ start: springForward - 60, end: springForward });
    expect(draggedRange('resize', { start: 600, end: 660 }, 5000, undefined, springForward)).toEqual({ start: 600, end: springForward });
  });
});

describe('dayLengthMinutes', () => {
  it('is 24 hours on an ordinary day', () => {
    expect(dayLengthMinutes(new Date(2026, 6, 4))).toBe(MINUTES_IN_DAY);
  });
});

describe('draggedColumn', () => {
  it('changes day once the finger is past halfway into the next column', () => {
    expect(draggedColumn(0, 49, 100, 3)).toBe(0);
    expect(draggedColumn(0, 51, 100, 3)).toBe(1);
    expect(draggedColumn(2, -160, 100, 3)).toBe(0);
  });

  it('stays inside the columns drawn', () => {
    expect(draggedColumn(1, 900, 100, 3)).toBe(2);
    expect(draggedColumn(1, -900, 100, 3)).toBe(0);
  });

  it('keeps the event where it was before the columns are laid out', () => {
    expect(draggedColumn(1, 300, 0, 3)).toBe(1);
  });
});

describe('buildDayTimeline rails', () => {
  const build = (events: BusyEvent[]) =>
    buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events }).entries;
  const byId = (entries: ReturnType<typeof build>, id: string) => entries.find(e => e.eventId === id)!;

  it('draws an entry of four hours or more as a rail and a shorter one as a block', () => {
    const entries = build([
      makeEvent(at(8), at(12), { id: 'shift' }),
      makeEvent(at(13), at(16, 59), { id: 'deep' }),
    ]);
    expect(byId(entries, 'shift').rail).toBe(0);
    expect(byId(entries, 'deep').rail).toBeNull();
    expect(isRailEntry({ instant: false, startMinutes: 0, endMinutes: RAIL_MIN_MINUTES })).toBe(true);
    expect(isRailEntry({ instant: true, startMinutes: 0, endMinutes: RAIL_MIN_MINUTES })).toBe(false);
  });

  it('leaves the blocks beside a rail one lane each, inset past its line', () => {
    const entries = build([
      makeEvent(at(0), at(23), { id: 'oncall' }),
      makeEvent(at(9), at(10), { id: 'a' }),
      makeEvent(at(14), at(15), { id: 'b' }),
    ]);
    for (const id of ['a', 'b']) {
      expect(byId(entries, id)).toMatchObject({ laneLeft: 0, laneWidth: 1, inset: 1 });
    }
    expect(cascadeEntries(entries).every(c => !c.split)).toBe(true);
  });

  it('only packs a rail\'s header, so a block starting with it shares that line alone', () => {
    const entries = build([
      makeEvent(at(9), at(17), { id: 'shift' }),
      makeEvent(at(9), at(10), { id: 'standup' }),
      makeEvent(at(11), at(12), { id: 'later' }),
    ]);
    expect(byId(entries, 'standup').laneWidth).toBe(0.5);
    expect(byId(entries, 'later')).toMatchObject({ laneWidth: 1, inset: 1 });
  });

  it('puts a rail\'s header on its own line: the first lane, inset to its slot', () => {
    const entries = build([
      makeEvent(at(9), at(9, 30), { id: 'standup' }),
      makeEvent(at(9), at(17), { id: 'shift' }),
    ]);
    expect(byId(entries, 'shift')).toMatchObject({ rail: 0, laneLeft: 0, inset: 0 });
    expect(byId(entries, 'standup').laneLeft).toBe(0.5);
    const cascade = cascadeEntries(entries);
    expect(cascade[entries.indexOf(byId(entries, 'shift'))].depth).toBe(0);
  });

  it('stacks the headers of rails that start together and gives each its own line', () => {
    const entries = build([
      makeEvent(at(0), at(23), { id: 'tele' }),
      makeEvent(at(0), at(23, 30), { id: 'primary' }),
      makeEvent(at(9), at(10), { id: 'a' }),
    ]);
    const tele = byId(entries, 'tele');
    const primary = byId(entries, 'primary');
    expect([tele.rail, primary.rail].sort()).toEqual([0, 1]);
    const [first, second] = [tele, primary].sort((x, y) => x.labelMinutes - y.labelMinutes);
    expect(first.labelMinutes).toBe(0);
    expect(second.labelMinutes).toBe(RAIL_HEADER_MINUTES);
    expect(first.laneWidth).toBe(1);
    expect(second.inset).toBe(first.rail! + 1);
    expect(byId(entries, 'a').inset).toBe(2);
  });

  it('lets a rail header grow only until the next entry starts', () => {
    const entries = build([
      makeEvent(at(9), at(17), { id: 'shift' }),
      makeEvent(at(10), at(11), { id: 'meeting' }),
      makeEvent(at(13), at(14), { id: 'later' }),
    ]);
    expect(railHeaderRoomMinutes(entries, byId(entries, 'shift'))).toBe(60);
  });

  it('gives a rail header the whole rail when nothing starts under it, and a line at the least', () => {
    const alone = build([makeEvent(at(9), at(17), { id: 'shift' })]);
    expect(railHeaderRoomMinutes(alone, byId(alone, 'shift'))).toBe(8 * 60);
    const crowded = build([
      makeEvent(at(9), at(17), { id: 'shift' }),
      makeEvent(at(9, 10), at(9, 40), { id: 'soon' }),
    ]);
    expect(railHeaderRoomMinutes(crowded, byId(crowded, 'shift'))).toBe(RAIL_HEADER_MINUTES);
  });

  it('keeps the entries in start order for the agenda, whatever a stacked header did', () => {
    const entries = build([
      makeEvent(at(0), at(23), { id: 'tele' }),
      makeEvent(at(0), at(23, 30), { id: 'primary' }),
      makeEvent(at(0, 10), at(0, 40), { id: 'early' }),
    ]);
    expect(entries.map(e => e.eventId)).toEqual(['tele', 'primary', 'early']);
  });

  it('reuses a rail slot once the earlier rail has ended', () => {
    const entries = build([
      makeEvent(at(0), at(6), { id: 'night' }),
      makeEvent(at(8), at(16), { id: 'day' }),
    ]);
    expect(byId(entries, 'day').rail).toBe(0);
    expect(byId(entries, 'day').inset).toBe(0);
  });
});

describe('taskBoxFits', () => {
  it('needs the width a title and its box share, and none before the column is measured', () => {
    expect(taskBoxFits(TASK_BOX_MIN_BLOCK_WIDTH)).toBe(true);
    expect(taskBoxFits(TASK_BOX_MIN_BLOCK_WIDTH - 1)).toBe(false);
    expect(taskBoxFits(0)).toBe(false);
  });

  it('gives a lone task in a three-day column its box and drops it for two side by side', () => {
    // A phone's column: about 115pt across, so a second lane (about 57pt) is too narrow.
    expect(taskBoxFits(laneBox({ laneLeft: 0, laneWidth: 1, inset: 0 }, 115, 5).width)).toBe(true);
    expect(taskBoxFits(laneBox({ laneLeft: 0, laneWidth: 0.5, inset: 0 }, 115, 5).width)).toBe(false);
  });
});

describe('laneBox', () => {
  it('splits what is left past the rails between the slots, leaving a gap between them', () => {
    expect(laneBox({ laneLeft: 0.5, laneWidth: 0.5, inset: 2 }, 110, 5)).toEqual({ left: 10 + 50 + LANE_GAP / 2, width: 50 - LANE_GAP / 2 });
    expect(laneBox({ laneLeft: 0, laneWidth: 0.5, inset: 2 }, 110, 5)).toEqual({ left: 10, width: 50 - LANE_GAP / 2 });
    expect(laneBox({ laneLeft: 0, laneWidth: 1, inset: 0 }, 110, 5)).toEqual({ left: 0, width: 110 });
  });

  it('never goes negative in a column narrower than its rails', () => {
    expect(laneBox({ laneLeft: 0, laneWidth: 1, inset: 3 }, 10, 5).width).toBe(0);
  });
});

describe('cascadeEntries', () => {
  const place = (events: BusyEvent[]) => {
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events });
    return { entries, cascade: cascadeEntries(entries) };
  };

  it('leaves a lone entry flush left and on nothing', () => {
    const { cascade } = place([makeEvent(at(9), at(10), { id: 'a' })]);
    expect(cascade).toEqual([{ depth: 0, order: 1, overlays: false, titleFrom: 0, visibleMinutes: null, split: false }]);
  });

  it('steps an overlapping entry in and paints it on top', () => {
    const { cascade } = place([
      makeEvent(at(9), at(12), { id: 'a' }),
      makeEvent(at(10), at(11), { id: 'b' }),
    ]);
    expect(cascade.map(c => c.depth)).toEqual([0, 1]);
    expect(cascade.map(c => c.order)).toEqual([1, 2]);
    expect(cascade.map(c => c.overlays)).toEqual([false, true]);
  });

  it('keeps the left edge for an entry that only meets the empty tail of an earlier one', () => {
    // A five-minute entry is packed as 24 minutes, so it runs a little past 1:30.
    const { cascade } = place([
      makeEvent(at(13, 10), at(13, 15), { id: 'leave' }),
      makeEvent(at(13, 30), at(16, 15), { id: 'hangout' }),
    ]);
    expect(cascade.map(c => c.depth)).toEqual([0, 0]);
    expect(cascade.map(c => c.overlays)).toEqual([false, true]);
    expect(cascade.map(c => c.split)).toEqual([false, false]);
  });

  it('says how much of an earlier entry its title keeps before a later one starts', () => {
    const { cascade } = place([
      makeEvent(at(9), at(12), { id: 'a' }),
      makeEvent(at(9, 45), at(11), { id: 'b' }),
    ]);
    expect(cascade[0].visibleMinutes).toBe(45);
    expect(cascade[1].visibleMinutes).toBeNull();
  });

  it('puts a short entry back at the left edge once the earlier short one is over', () => {
    // Deep work ends before noon, so the noon entry only overlaps the long one.
    const { cascade } = place([
      makeEvent(at(9), at(11, 45), { id: 'work' }),
      makeEvent(at(9, 45), at(13, 30), { id: 'vote' }),
      makeEvent(at(12), at(12, 30), { id: 'wani' }),
    ]);
    expect(cascade.map(c => c.depth)).toEqual([0, 1, 0]);
    expect(cascade[2].overlays).toBe(true);
    expect(cascade[2].order).toBe(3);
  });

  it('paints the shorter of two entries that start together on top', () => {
    const { cascade } = place([
      makeEvent(at(9), at(9, 30), { id: 'short' }),
      makeEvent(at(9), at(11), { id: 'long' }),
    ]);
    expect(cascade[0].order).toBeGreaterThan(cascade[1].order);
    expect(cascade[0].depth).toBe(1);
    expect(cascade[1].depth).toBe(0);
  });

  it('stacks overlaps whose titles stay readable', () => {
    const { cascade } = place([
      makeEvent(at(9), at(12), { id: 'a' }),
      makeEvent(at(10), at(12), { id: 'b' }),
      makeEvent(at(11), at(12), { id: 'c' }),
    ]);
    expect(cascade.map(c => c.split)).toEqual([false, false, false]);
  });

  it('splits the column when two entries start together', () => {
    const { entries, cascade } = place([
      makeEvent(at(9), at(10), { id: 'a' }),
      makeEvent(at(9), at(10), { id: 'b' }),
    ]);
    expect(cascade.map(c => c.split)).toEqual([true, true]);
    expect(entries.map(e => [e.laneLeft, e.laneWidth])).toEqual([[0, 0.5], [0.5, 0.5]]);
  });

  it('splits when a later start covers a title with no uncovered line anywhere in it', () => {
    const { cascade } = place([
      makeEvent(at(9), at(10), { id: 'a' }),
      makeEvent(at(9, 15), at(10), { id: 'b' }),
    ]);
    expect(cascade.map(c => c.split)).toEqual([true, true]);
  });

  it('moves a covered title below the entry that covers it instead of splitting', () => {
    // Fr and D start together at 9: D (short) paints over Fr's top, so Fr's title goes under D.
    const { entries, cascade } = place([
      makeEvent(at(9), at(10, 30), { id: 'fr' }),
      makeEvent(at(9), at(9, 24), { id: 'd' }),
    ]);
    const of = (id: string) => cascade[entries.findIndex(e => e.eventId === id)];
    expect(cascade.map(c => c.split)).toEqual([false, false]);
    expect(of('fr').titleFrom).toBe(24);
    expect(of('fr').visibleMinutes).toBeNull();
    expect(of('d').titleFrom).toBe(0);
  });

  it('keeps the title at the top when a later start leaves a full line', () => {
    const { cascade } = place([
      makeEvent(at(9), at(11), { id: 'a' }),
      makeEvent(at(9, 30), at(10), { id: 'b' }),
    ]);
    expect(cascade[0].titleFrom).toBe(0);
    expect(cascade[0].visibleMinutes).toBe(30);
  });

  it('stacks when the later start leaves a full line', () => {
    const { cascade } = place([
      makeEvent(at(9), at(11), { id: 'a' }),
      makeEvent(at(9, MIN_CASCADE_VISIBLE_MINUTES), at(10), { id: 'b' }),
    ]);
    expect(cascade.map(c => c.split)).toEqual([false, false]);
  });

  it('splits rather than bury an entry past the deepest offset', () => {
    const { cascade } = place(
      // Half an hour apart, so each keeps a line and none runs long enough to be a rail.
      [0, 1, 2, 3, 4].map(i => makeEvent(at(9, 30 * i), at(12, 30), { id: `e${i}` })),
    );
    expect(Math.max(...cascade.map(c => c.depth))).toBe(MAX_CASCADE_DEPTH + 1);
    expect(cascade.every(c => c.split)).toBe(true);
  });

  it('keeps the stack at the deepest offset itself', () => {
    const { cascade } = place(
      [0, 1, 2, 3].map(i => makeEvent(at(9, 30 * i), at(12, 30), { id: `e${i}` })),
    );
    expect(Math.max(...cascade.map(c => c.depth))).toBe(MAX_CASCADE_DEPTH);
    expect(cascade.some(c => c.split)).toBe(false);
  });

  it('decides each run on its own', () => {
    const { cascade } = place([
      makeEvent(at(9), at(10), { id: 'a' }),
      makeEvent(at(9), at(10), { id: 'b' }),
      makeEvent(at(13), at(15), { id: 'c' }),
      makeEvent(at(14), at(15), { id: 'd' }),
    ]);
    expect(cascade.map(c => c.split)).toEqual([true, true, false, false]);
  });

  it('keeps the input order in its answer', () => {
    const { entries } = place([
      makeEvent(at(9), at(10), { id: 'early' }),
      makeEvent(at(14), at(15), { id: 'late' }),
    ]);
    const cascade = cascadeEntries([entries[1], entries[0]]);
    expect(cascade.map(c => c.order)).toEqual([2, 1]);
  });
});

describe('railInsetFor', () => {
  const rail = (slot: number, start: number, end: number) => ({ rail: slot, labelMinutes: start, endMinutes: end });

  it('is 0 with no rails, and ignores plain entries', () => {
    expect(railInsetFor([], 540, 600)).toBe(0);
    expect(railInsetFor([{ rail: null, labelMinutes: 0, endMinutes: 1440 }], 540, 600)).toBe(0);
  });

  it('is one past the rightmost rail whose line runs beside the span', () => {
    const entries = [rail(0, 0, 1440), rail(1, 480, 720)];
    expect(railInsetFor(entries, 540, 600)).toBe(2);
    expect(railInsetFor(entries, 780, 840)).toBe(1);
  });

  it('does not count a rail that has ended or whose line has not begun', () => {
    expect(railInsetFor([rail(0, 0, 540)], 540, 600)).toBe(0);
    expect(railInsetFor([rail(0, 600, 900)], 540, 600)).toBe(0);
  });
});

describe('buildDayTimeline merging duplicate events', () => {
  const copies = () => [
    makeEvent(at(21), at(22), { id: 'w', title: 'Dinner at Dirt Candy', calendarId: 'work' }),
    makeEvent(at(21), at(23), { id: 'h', title: 'Dirt Candy', calendarId: 'home' }),
  ];

  it('draws one full-width entry for copies on several calendars when merging is on', () => {
    const { entries } = buildDayTimeline({ mergeDuplicates: true, dayStart: MIDNIGHT, tasks: [], events: copies() });
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ eventId: 'h', calendarCount: 2, laneLeft: 0, laneWidth: 1 });
  });

  it('keeps each copy in its own lane when merging is off', () => {
    const { entries } = buildDayTimeline({ mergeDuplicates: false, dayStart: MIDNIGHT, tasks: [], events: copies() });
    expect(entries).toHaveLength(2);
    expect(entries.every(e => e.calendarCount === 1 && e.laneWidth === 0.5)).toBe(true);
  });
});
