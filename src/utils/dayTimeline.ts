import type { Task } from '../types';
import { runsAFullDay, type BusyEvent } from './calendarBusy';
import { effectiveWindowEndTime, hhmmMinutes } from './clockTime';
import { estimatedMinutesFor } from './effort';
import { mergeDuplicateEvents } from './mergeCalendarEvents';
import { windowBounds, type SunLocation } from './sunTimes';

/**
 * Laying one day out on a time axis (#2680) — the first clock-time-to-offset
 * rule in the app, and deliberately the only one.
 *
 * Everything here is in **minutes from the logical day's start**, not from
 * midnight. `dayResetTime` can put that start at 04:00, in which case "02:00"
 * is near the *end* of the day rather than the beginning, and any arithmetic
 * anchored to midnight wraps the wrong way. One origin, measured once, is what
 * keeps the whole layout honest about that.
 *
 * **Nothing here reads a store**, same discipline as `timeBlock.ts`: the day's
 * start, its tasks and its events all arrive as parameters. That is also why
 * the window rule comes from `clockTime` rather than `visibilityUtils`.
 *
 * Three refusals decide what this draws, and they are the feature:
 *
 * - **No time means no position.** A task with nothing saying *when* goes to
 *   `unplaced`, a list under the axis. Inventing a slot for it is the step
 *   that turns a view of the day into a scheduler for it.
 * - **No length means no height.** A task placed at a reminder with no
 *   estimate is an `instant`: a mark on the axis, not a block covering minutes
 *   nobody agreed to. `estimatedMinutesFor` answers the length, so a chain
 *   contributes its live step rather than the whole chain.
 * - **All-day events are not minutes** (see `occupiesTime`), so they never
 *   reach the axis at all. They ride in `allDay`, above it.
 *
 * Planned meals are deliberately absent. A `MealPlanEntry` is a day and a slot
 * by construction with no clock time anywhere in it, and the app has twice
 * declined to invent one (`mealCalendarSync` writes them as all-day events for
 * exactly this reason, and `MEAL_SLOT_SEGMENTS` was emptied after the same
 * argument). The day view lists them beside the all-day events instead.
 */

export const MINUTES_IN_DAY = 24 * 60;

/**
 * The clock hour the timeline opens at when nothing on the day says
 * otherwise. Only where the view first scrolls to (`openingMinute`): the axis
 * itself always spans the whole logical day, so a slot before this hour can
 * still be tapped.
 */
export const DEFAULT_OPEN_HOUR = 8;

export interface TimelineEntry {
  key: string;
  kind: 'event' | 'task';
  title: string;
  /** The event's address or place name as the calendar holds it, or null for a task or an event without one. */
  location: string | null;
  /** Minutes from the logical day's start. */
  startMinutes: number;
  /** Equal to `startMinutes` when the entry has no known length. */
  endMinutes: number;
  /** Drawn as a mark rather than a block: nothing here says how long it runs. */
  instant: boolean;
  taskId: string | null;
  /** A task that is checked off. Always false for an event. */
  done: boolean;
  eventId: string | null;
  /**
   * Where it sits across the column when entries overlap, as fractions of the
   * column's width (0 to 1). The width is one share of the most entries that
   * run at once anywhere in its own span, so a short entry is not narrowed by a
   * crowd that gathers elsewhere in the same run. See `assignLanes`.
   */
  laneLeft: number;
  laneWidth: number;
  /**
   * A long entry (`RAIL_MIN_MINUTES` or more) is drawn as a one-line header
   * and a thin line down the column's left edge rather than as a block, so it
   * doesn't take a lane from everything it runs alongside. This is that line's
   * slot (0 is leftmost), or null for an ordinary block. See `assignRails`.
   */
  rail: number | null;
  /**
   * Where the entry's block (or a rail's header) is drawn, in minutes. The
   * start, except for a rail header pushed down below another that starts at
   * the same time, so two headers stack rather than share a line.
   */
  labelMinutes: number;
  /** Rail slots to its left: how far its block sits in from the column's edge. */
  inset: number;
  /**
   * How many calendars carry this event (`mergeDuplicateEvents`). 1 for an
   * ordinary entry and for every task; 2 or more means the block stands for
   * several copies, and `eventId` is the one a tap opens.
   */
  calendarCount: number;
}

export interface DayTimeline {
  entries: TimelineEntry[];
  /** Events with no minutes of their own; drawn above the axis. */
  allDay: BusyEvent[];
  /** The day's tasks with nothing saying when. */
  unplaced: Task[];
  /** The span worth drawing, in minutes from the day's start. */
  firstMinute: number;
  lastMinute: number;
}

export interface DayTimelineInput {
  /** Start of the logical day, from `getDayStart` on that day's noon. */
  dayStart: Date;
  /** The day's real task rows. Projections are captions and never reach here. */
  tasks: readonly Task[];
  /** The day's events, already sliced by `eventsIn`. */
  events: readonly BusyEvent[];
  /** Where a window that follows the sun is worked out for (sunTimes.ts). */
  sunLocation?: SunLocation | null;
  /**
   * Draw one block for an event that two or more calendars carry (the
   * "Merge duplicate events" setting). Required so a caller decides: the agenda
   * and the Day views must agree on how many events a day has.
   */
  mergeDuplicates: boolean;
}

/**
 * An "HH:MM" clock time as minutes from the day's start, wrapping forward.
 *
 * A time earlier in the clock than the day's own start belongs to the far end
 * of that logical day, not to the start of it: with a 04:00 reset, "02:00" is
 * 22 hours in. Same wrap `onLogicalDay` applies for the visibility gates.
 */
export function clockToDayMinutes(hhmm: string, dayStart: Date): number {
  const startOfDay = dayStart.getHours() * 60 + dayStart.getMinutes();
  const minutes = hhmmMinutes(hhmm);
  return minutes >= startOfDay
    ? minutes - startOfDay
    : minutes + MINUTES_IN_DAY - startOfDay;
}

/**
 * Minutes from the day's start, signed and unclamped — negative before the
 * day, past `MINUTES_IN_DAY` after it. `instantToDayMinutes` is this with the
 * out-of-range answers thrown away, which is right for a task's own reminder
 * (it is on one day or it isn't) and wrong for an event, which can straddle
 * the boundary. See `placeEvent`.
 */
function dayOffsetMinutes(iso: string, dayStart: Date): number | null {
  const at = new Date(iso).getTime();
  if (!Number.isFinite(at)) return null;
  return Math.round((at - dayStart.getTime()) / 60000);
}

/**
 * Where an event sits on this day's axis, clipped to it at *both* ends.
 *
 * `eventsIn` selects by overlap rather than containment, so an event can begin
 * before this day as easily as it can run past the end of it — a shift from
 * 22:00 to 06:00 is on both days. Only the trailing overrun used to be
 * clamped; a leading one made `instantToDayMinutes` answer null and the event
 * was skipped outright, so the hours it covers drew as free and the Day view
 * disagreed with the day-load figure beside it, which clips overlaps properly.
 *
 * A zero-length event is an `instant`, the same answer the time-block branch
 * above already gives it. Without that it fails the `end > start` test and
 * draws as a block running to midnight.
 *
 * Null means the event doesn't touch this day at all, which `eventsIn` should
 * already have excluded — this is the guard for a caller that hasn't.
 */
function placeEvent(
  event: BusyEvent,
  dayStart: Date,
): { start: number; end: number; instant: boolean } | null {
  const rawStart = dayOffsetMinutes(event.start, dayStart);
  const rawEnd = dayOffsetMinutes(event.end, dayStart);
  if (rawStart === null || rawEnd === null) return null;
  if (rawStart >= MINUTES_IN_DAY || rawEnd <= 0) return null;
  const start = Math.max(0, rawStart);
  const end = Math.min(MINUTES_IN_DAY, rawEnd);
  return { start, end, instant: end <= start };
}

/** An instant as minutes from the day's start, or null when it isn't in it. */
export function instantToDayMinutes(iso: string, dayStart: Date): number | null {
  const at = new Date(iso).getTime();
  const from = dayStart.getTime();
  const minutes = Math.round((at - from) / 60000);
  if (minutes < 0 || minutes >= MINUTES_IN_DAY) return null;
  return minutes;
}

/** Where a task sits on the axis, or null when nothing says when. */
function placeTask(
  task: Task,
  dayStart: Date,
  sunLocation: SunLocation | null,
): { start: number; end: number; instant: boolean } | null {
  const length = estimatedMinutesFor(task);

  if (task.windowStart) {
    const window = windowBounds(task, dayStart, sunLocation);
    const windowStart = window.start ?? task.windowStart;
    const start = clockToDayMinutes(windowStart, dayStart);
    // The day's start instant carries the reset time, which is the timeline
    // "after the start" is measured on (see effectiveWindowEndTime).
    const pad = (n: number) => String(n).padStart(2, '0');
    const dayResetTime = `${pad(dayStart.getHours())}:${pad(dayStart.getMinutes())}`;
    const close = effectiveWindowEndTime(windowStart, window.end, dayResetTime);
    if (close) {
      // A window that closes is the one case with a length nobody guessed:
      // the user typed both ends of it.
      return { start, end: clockToDayMinutes(close, dayStart), instant: false };
    }
    return length === null
      ? { start, end: start, instant: true }
      : { start, end: Math.min(start + length, MINUTES_IN_DAY), instant: false };
  }

  if (task.reminderTime) {
    const start = instantToDayMinutes(task.reminderTime, dayStart);
    if (start === null) return null;
    return length === null
      ? { start, end: start, instant: true }
      : { start, end: Math.min(start + length, MINUTES_IN_DAY), instant: false };
  }

  // A dueDate is deliberately not consulted: it is stored at local noon and
  // means a day, not a time. Reading its clock would place every undated-hour
  // task at midday and call that a plan.
  return null;
}

/**
 * How many minutes an instant holds in the lane packing: about the two lines
 * its title can wrap to at the axis scale. One minute let a block starting ten
 * minutes later share the lane and sit on the second line of the title.
 */
const INSTANT_SLOT_MINUTES = 30;

/**
 * The least a block holds in the lane packing: the minutes its minimum drawn
 * height covers (22pt at 56pt an hour is about 24; the multi-day view's 18pt at
 * 48 is 22.5). A five-minute task is drawn that tall, so packing it by its real
 * length let a mark ten minutes later share its lane and paint over its text.
 */
const MIN_BLOCK_MINUTES = 24;

/**
 * How long an entry runs before it is a rail (`TimelineEntry.rail`): four
 * hours. An on-call shift or a workday drawn as a block took a lane from the
 * whole day, so everything beside it was squeezed into a third of a column.
 */
export const RAIL_MIN_MINUTES = 4 * 60;

/**
 * A rail's line and its header's left edge: 2pt, at 40% (`'66'`) of the event's
 * color over the page. At full color a week of on-call shifts was the loudest
 * thing in the grid. An event's header takes the same color as its line so they
 * still read as one stroke; a task's header keeps its outline's accent on every
 * side, so its line starts where the header ends.
 */
export const RAIL_WIDTH = 2;
export const RAIL_ALPHA = '66';

/** What a rail's header holds in the packing: its one line, the height of the shortest block. */
export const RAIL_HEADER_MINUTES = MIN_BLOCK_MINUTES;

/**
 * Where an entry starts and ends in the lane packing. A rail packs only its
 * header, since its line runs beside the lanes rather than in one.
 */
const laneStart = (e: TimelineEntry) => (e.rail !== null ? e.labelMinutes : e.startMinutes);
const laneEnd = (e: TimelineEntry) =>
  e.rail !== null
    ? e.labelMinutes + RAIL_HEADER_MINUTES
    : e.instant
      ? e.startMinutes + INSTANT_SLOT_MINUTES
      : Math.max(e.endMinutes, e.startMinutes + MIN_BLOCK_MINUTES);

/** Sorts a rail ahead of a block starting with it: its header belongs on its own line, at the left. */
const railFirst = (a: TimelineEntry, b: TimelineEntry) => (a.rail !== null ? 0 : 1) - (b.rail !== null ? 0 : 1);

/** Whether an entry is long enough to be drawn as a rail. */
export function isRailEntry(e: Pick<TimelineEntry, 'instant' | 'startMinutes' | 'endMinutes'>): boolean {
  return !e.instant && e.endMinutes - e.startMinutes >= RAIL_MIN_MINUTES;
}

/**
 * Gives each long entry its rail slot and header line, then each entry its
 * inset: one past the rightmost rail whose line (below its header) runs
 * anywhere beside the entry's block, so no block is drawn over a rail. A rail's
 * own header starts on its own line (its inset is its slot) and runs across
 * the column. Entries in start order.
 */
function assignRails(entries: TimelineEntry[]): void {
  const rails = entries.filter(isRailEntry);
  let headerEnd = -1;
  rails.forEach((rail, i) => {
    const taken = new Set(
      rails.slice(0, i).filter(r => r.endMinutes > rail.startMinutes).map(r => r.rail),
    );
    let slot = 0;
    while (taken.has(slot)) slot += 1;
    rail.rail = slot;
    rail.labelMinutes = Math.max(rail.startMinutes, headerEnd);
    headerEnd = rail.labelMinutes + RAIL_HEADER_MINUTES;
  });
  for (const entry of entries) {
    // A rail's header sits on its own line, so the header's edge and the line
    // read as one stroke.
    if (entry.rail !== null) {
      entry.inset = entry.rail;
      continue;
    }
    const from = entry.labelMinutes;
    const to = laneEnd(entry);
    entry.inset = railInsetFor(rails.filter(r => r !== entry), from, to);
  }
}

/**
 * How many minutes a rail's header may run before it would reach another entry:
 * from where the header is drawn to the next entry that starts after it (a
 * block or another rail's header), or to the foot of the rail itself. The least
 * is the header's one line. A header whose title needs more lines grows into
 * this room and no further, so it never lands on another event.
 */
export function railHeaderRoomMinutes(
  entries: readonly TimelineEntry[],
  rail: Pick<TimelineEntry, 'key' | 'labelMinutes' | 'endMinutes'>,
): number {
  let end = rail.endMinutes;
  for (const other of entries) {
    if (other.key === rail.key) continue;
    const start = laneStart(other);
    if (start > rail.labelMinutes && start < end) end = start;
  }
  return Math.max(RAIL_HEADER_MINUTES, end - rail.labelMinutes);
}

/**
 * How many rail slots lie beside a span of minutes: one past the rightmost
 * rail whose line (below its header) runs anywhere within it. Anything drawn
 * in the column that isn't an entry (a placeholder for a slot being chosen)
 * starts this many rails in, so it isn't drawn over a line.
 */
export function railInsetFor(
  entries: readonly Pick<TimelineEntry, 'rail' | 'labelMinutes' | 'endMinutes'>[],
  from: number,
  to: number,
): number {
  let inset = 0;
  for (const rail of entries) {
    if (rail.rail === null) continue;
    const lineFrom = rail.labelMinutes + RAIL_HEADER_MINUTES;
    if (lineFrom < to && rail.endMinutes > from) inset = Math.max(inset, rail.rail + 1);
  }
  return inset;
}

/**
 * How far into the next entry an earlier one may run and still not share its
 * lane with it: the overlap is only the earlier block's empty tail, so the two
 * keep the full width instead of halves. The later block paints over that tail.
 */
const SLIGHT_OVERLAP_MINUTES = 15;

/**
 * Whether two entries need separate lanes. Any overlap does, unless it is no
 * more than `SLIGHT_OVERLAP_MINUTES` and the earlier one still has at least
 * `MIN_CASCADE_VISIBLE_MINUTES` above where the later one starts, so its title
 * stays uncovered.
 */
function needsOwnLane(a: TimelineEntry, b: TimelineEntry): boolean {
  const from = Math.max(laneStart(a), laneStart(b));
  const to = Math.min(laneEnd(a), laneEnd(b));
  if (to <= from) return false;
  const [first, second] = laneStart(a) <= laneStart(b) ? [a, b] : [b, a];
  const slight = to - from <= SLIGHT_OVERLAP_MINUTES
    && laneEnd(first) <= laneEnd(second)
    && laneStart(second) - laneStart(first) >= MIN_CASCADE_VISIBLE_MINUTES;
  return !slight;
}

/** Space left between two blocks that sit side by side, so they read as two cards. */
export const LANE_GAP = 3;

/** Float slack when asking whether a slot touches the column's left or right edge. */
const EDGE_EPS = 1e-9;

/**
 * The narrowest a task's block can be and still hold its checkbox beside the
 * title. Below it (a task sharing a column with another, the week view's
 * seventh of the screen) the title keeps the room and the box is left off; the
 * block's outline still marks it as a task, and tapping it opens the task.
 */
export const TASK_BOX_MIN_BLOCK_WIDTH = 90;

/** Whether a task's block, `blockWidth` points across, has room for its checkbox. 0 means not measured yet. */
export function taskBoxFits(blockWidth: number): boolean {
  return blockWidth >= TASK_BOX_MIN_BLOCK_WIDTH;
}

/**
 * Where a block sits across its column, in points: its inset past the rails,
 * then its slot's share of what is left, with `LANE_GAP` between neighbors.
 * `step` is one rail's width.
 */
export function laneBox(
  entry: Pick<TimelineEntry, 'laneLeft' | 'laneWidth' | 'inset'>,
  columnWidth: number,
  step: number,
): { left: number; width: number } {
  const start = entry.inset * step;
  const room = Math.max(0, columnWidth - start);
  // Half the gap comes off each edge that has a neighbor, so none is cut where the block meets the column's edge.
  const left = room * entry.laneLeft + (entry.laneLeft > EDGE_EPS ? LANE_GAP / 2 : 0);
  const right = room * (entry.laneLeft + entry.laneWidth) - (entry.laneLeft + entry.laneWidth < 1 - EDGE_EPS ? LANE_GAP / 2 : 0);
  return { left: start + left, width: Math.max(0, right - left) };
}

/**
 * Side-by-side slots for overlapping entries, sized per cluster rather than
 * per run.
 *
 * An entry's width is one share of the most entries running at once anywhere
 * in its own span, so two events that only meet each other are halves even when
 * a longer event elsewhere in the same chain of overlaps has four beside it.
 * (Sizing every entry of the chain by its widest point, as this once did, left
 * a pair of short events a fifth of the column each.) Entries are placed in
 * start order in the leftmost gap that no earlier overlapping entry holds and
 * that is wide enough; when none is, they take the widest gap, so two blocks
 * never share space. An instant holds a slot for overlap purposes only, so a
 * reminder landing inside a meeting sits beside it rather than on top of it,
 * while still reporting `startMinutes === endMinutes` to the caller.
 */
function assignLanes(entries: TimelineEntry[]): void {
  const EPS = 1e-9;
  const placed: TimelineEntry[] = [];
  for (const entry of entries) {
    const start = laneStart(entry);
    const end = laneEnd(entry);
    const overlapping = entries.filter(f => f !== entry && needsOwnLane(f, entry));

    // The busiest moment of this entry's own span: it, plus whatever is running at that minute.
    let busiest = 1;
    for (const t of [start, ...overlapping.map(laneStart).filter(m => m > start && m < end)]) {
      const running = 1 + overlapping.filter(f => laneStart(f) <= t && laneEnd(f) > t).length;
      busiest = Math.max(busiest, running);
    }
    const want = 1 / busiest;

    // What the entries already placed beside it hold, left to right, and the gaps between.
    const held = placed
      .filter(f => needsOwnLane(f, entry))
      .map(f => ({ from: f.laneLeft, to: f.laneLeft + f.laneWidth }))
      .sort((a, b) => a.from - b.from);
    const gaps: { from: number; to: number }[] = [];
    let cursor = 0;
    for (const h of held) {
      if (h.from - cursor > EPS) gaps.push({ from: cursor, to: h.from });
      cursor = Math.max(cursor, h.to);
    }
    if (1 - cursor > EPS) gaps.push({ from: cursor, to: 1 });

    const fits = gaps.find(g => g.to - g.from >= want - EPS);
    if (fits) {
      entry.laneLeft = fits.from;
      entry.laneWidth = want;
    } else {
      const widest = gaps.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a), { from: 0, to: 0 });
      entry.laneLeft = widest.from;
      entry.laneWidth = widest.to - widest.from;
    }
    placed.push(entry);
  }
}

/** How many offsets deep a cascade goes before it gives up and splits the column. */
export const MAX_CASCADE_DEPTH = 3;

/**
 * The least time a later start must leave an earlier entry for its first title
 * line to stay uncovered: about one line at the three-day view's scale.
 */
export const MIN_CASCADE_VISIBLE_MINUTES = 20;

export interface CascadePlacement {
  /** 0 is flush left; each step in is one cascade offset. */
  depth: number;
  /** Paint order: a later-starting entry sits on top of an earlier one. */
  order: number;
  /** True when it starts while another entry is still running under it. */
  overlays: boolean;
  /**
   * Minutes from the entry's start to where its title begins: 0 unless something
   * later covers the entry's top, in which case the title moves down to the first
   * stretch nothing covers (under the covering entry, not behind it).
   */
  titleFrom: number;
  /** Minutes from `titleFrom` until a later entry starts on top, or null when none does. */
  visibleMinutes: number | null;
  /**
   * True when stacking this entry's overlap would hide a title (no uncovered
   * stretch of `MIN_CASCADE_VISIBLE_MINUTES` anywhere in it), so it takes the
   * entry's `laneLeft` and `laneWidth` slot like the Day view does. Every entry of
   * an overlapping run answers the same.
   */
  split: boolean;
}

/**
 * Where each entry sits when overlaps are stacked rather than split into
 * columns, for a column too narrow to halve (the three-day view).
 *
 * An entry takes the smallest offset not held by something still running when
 * it starts (a slight overlap doesn't hold one, as in `needsOwnLane`), so a short entry after a long one reuses the left edge once the
 * earlier one finishes and sits on top of it at full width. The one that starts
 * last paints last. An earlier entry's title starts at its top while nothing
 * covers a full line of it; when a later entry starts within that line, the title
 * moves down to the first stretch nothing covers (`titleFrom`, under the
 * covering entry), and `visibleMinutes` says how much room it has before the next
 * start, so the caller can cut a title to the lines that fit. Results are in the
 * input's order.
 *
 * A stack only works while each covered entry keeps a readable line somewhere, so
 * a run of overlapping entries falls back to the lane layout (`split`) when an
 * entry has no uncovered stretch of `MIN_CASCADE_VISIBLE_MINUTES`, or when it
 * would sit deeper than `MAX_CASCADE_DEPTH`, where entries would cover each
 * other completely. Narrow columns that stay readable beat a stack that doesn't.
 */
export function cascadeEntries(entries: readonly TimelineEntry[]): CascadePlacement[] {
  const sorted = entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) =>
      laneStart(a.entry) - laneStart(b.entry)
      || railFirst(a.entry, b.entry)
      || laneEnd(b.entry) - laneEnd(a.entry)
      || a.index - b.index);
  const placements: CascadePlacement[] = new Array(entries.length);
  const depths: number[] = [];
  sorted.forEach(({ entry, index }, rank) => {
    const running: number[] = [];
    // Offsets held against this entry: not by one only running into it with its empty tail.
    const held: number[] = [];
    for (let i = 0; i < rank; i += 1) {
      if (laneEnd(sorted[i].entry) <= laneStart(entry)) continue;
      running.push(depths[i]);
      if (needsOwnLane(sorted[i].entry, entry)) held.push(depths[i]);
    }
    let depth = 0;
    while (held.includes(depth)) depth += 1;
    depths[rank] = depth;

    // What starts on top of this entry while it is still running.
    const end = laneEnd(entry);
    const covers = sorted
      .slice(rank + 1)
      .map(c => ({ from: laneStart(c.entry), to: laneEnd(c.entry) }))
      .filter(c => c.from < end);
    const start = laneStart(entry);
    // The title goes at the first spot that has a full line free of every cover.
    const spots = [start, ...covers.map(c => c.to).filter(t => t > start)].sort((a, b) => a - b);
    const freeAt = (t: number) => t + MIN_CASCADE_VISIBLE_MINUTES <= end
      && covers.every(c => c.from >= t + MIN_CASCADE_VISIBLE_MINUTES || c.to <= t);
    const spot = covers.length === 0 ? start : spots.find(freeAt) ?? start;
    const nextCover = covers.map(c => c.from).filter(f => f >= spot).sort((a, b) => a - b)[0];
    placements[index] = {
      depth,
      order: rank + 1,
      overlays: running.length > 0,
      titleFrom: spot - start,
      visibleMinutes: nextCover === undefined ? null : nextCover - spot,
      split: false,
    };
  });

  // The runs are the ones `assignLanes` packs: a run ends where nothing in it is still going.
  let run: number[] = [];
  let runEnd = -1;
  const closeRun = () => {
    const cramped = run.some(index => {
      const { depth, visibleMinutes } = placements[index];
      return depth > MAX_CASCADE_DEPTH
        || (visibleMinutes !== null && visibleMinutes < MIN_CASCADE_VISIBLE_MINUTES);
    });
    for (const index of run) placements[index].split = cramped;
    run = [];
    runEnd = -1;
  };
  sorted.forEach(({ entry, index }) => {
    if (run.length > 0 && laneStart(entry) >= runEnd) closeRun();
    run.push(index);
    runEnd = Math.max(runEnd, laneEnd(entry));
  });
  if (run.length > 0) closeRun();
  return placements;
}

export function buildDayTimeline({ dayStart, tasks, events, sunLocation = null, mergeDuplicates }: DayTimelineInput): DayTimeline {
  // A timed event that runs a day or longer (an on-call week) has no hours to
  // place on a day's axis: it would draw as a full-height strip in every column.
  // It rides with the all-day events, and `layoutAllDay` draws it once across days.
  const allDay = events.filter(e => e.allDay || runsAFullDay(e));
  const timed = events.filter(e => !e.allDay && !runsAFullDay(e));

  // A task blocked out on the calendar is one thing, not two: the event owns
  // the time (see Task.timeBlockEventId) and the task is the actionable half,
  // so the task is placed at the event's hours and the event itself is not
  // emitted again beside it.
  const blockedEventIds = new Set(
    tasks.map(t => t.timeBlockEventId).filter((id): id is string => id !== null),
  );
  const eventById = new Map(timed.map(e => [e.id, e]));

  const entries: TimelineEntry[] = [];
  const unplaced: Task[] = [];

  for (const task of tasks) {
    const blockEvent = task.timeBlockEventId ? eventById.get(task.timeBlockEventId) : undefined;
    if (blockEvent) {
      const start = instantToDayMinutes(blockEvent.start, dayStart);
      const end = instantToDayMinutes(blockEvent.end, dayStart);
      if (start !== null) {
        entries.push({
          key: `task:${task.id}`,
          kind: 'task',
          title: task.title,
          location: null,
          startMinutes: start,
          endMinutes: end !== null && end > start ? end : start,
          instant: end === null || end <= start,
          taskId: task.id,
          done: task.completed,
          eventId: blockEvent.id,
          laneLeft: 0,
          laneWidth: 1,
          rail: null,
          labelMinutes: 0,
          inset: 0,
          calendarCount: 1,
        });
        continue;
      }
    }
    const placed = placeTask(task, dayStart, sunLocation);
    if (!placed) {
      unplaced.push(task);
      continue;
    }
    entries.push({
      key: `task:${task.id}`,
      kind: 'task',
      title: task.title,
      location: null,
      startMinutes: placed.start,
      endMinutes: placed.end,
      instant: placed.instant,
      taskId: task.id,
      done: task.completed,
      eventId: null,
      laneLeft: 0,
      laneWidth: 1,
      rail: null,
      labelMinutes: 0,
      inset: 0,
      calendarCount: 1,
    });
  }

  const standing = timed.filter(e => !blockedEventIds.has(e.id));
  const drawn = mergeDuplicates
    ? mergeDuplicateEvents(standing)
    : standing.map(event => ({ event, calendarCount: 1 }));
  for (const { event, calendarCount } of drawn) {
    // Clipped to the day at both ends rather than dropped when it overruns
    // either of them: it really is on this day, it just doesn't begin or
    // finish on it. See placeEvent.
    const placed = placeEvent(event, dayStart);
    if (!placed) continue;
    entries.push({
      key: `event:${event.id}`,
      kind: 'event',
      title: event.title,
      location: event.location?.trim() || null,
      startMinutes: placed.start,
      endMinutes: placed.end,
      instant: placed.instant,
      taskId: null,
      done: false,
      eventId: event.id,
      laneLeft: 0,
      laneWidth: 1,
      rail: null,
      labelMinutes: 0,
      inset: 0,
      calendarCount,
    });
  }

  for (const entry of entries) entry.labelMinutes = entry.startMinutes;
  const byStart = (a: TimelineEntry, b: TimelineEntry) =>
    a.startMinutes - b.startMinutes
    || a.endMinutes - b.endMinutes
    || a.key.localeCompare(b.key);
  entries.sort(byStart);
  assignRails(entries);
  // Packing reads the header line, which a stacked rail header moved later;
  // the result goes back to start order, which the agenda lists in.
  // Ties go to a rail, so its header takes the first lane, over its line.
  entries.sort((a, b) => laneStart(a) - laneStart(b) || railFirst(a, b) || byStart(a, b));
  assignLanes(entries);
  entries.sort(byStart);

  // The axis is the whole logical day, from its start to its end, so any
  // slot in it can be tapped for a quick add. Where the view opens is
  // `openingMinute`'s call, not a smaller axis.
  const firstMinute = 0;
  const lastMinute = MINUTES_IN_DAY;

  return { entries, allDay, unplaced, firstMinute, lastMinute };
}

/** What a tap on an empty stretch of the axis snaps to. */
export const SLOT_STEP_MINUTES = 15;

/** How long the placeholder block is, in minutes, and a new event made by a long-press that never moved. */
export const PLACEHOLDER_MINUTES = 30;

/**
 * The minute of the day a tap at `y` (points down the axis) lands on, snapped
 * down to `SLOT_STEP_MINUTES` and kept inside the drawn span. Down rather than
 * to the nearest, so a tap anywhere in the 2:30 to 2:45 band means 2:30, the
 * label the eye just read above the finger.
 */
export function slotMinutesAt(
  y: number,
  firstMinute: number,
  lastMinute: number,
  hourHeight: number,
  step: number = SLOT_STEP_MINUTES,
): number {
  const raw = firstMinute + (Math.max(0, y) / hourHeight) * 60;
  const snapped = Math.floor(raw / step) * step;
  const latest = Math.floor((lastMinute - 1) / step) * step;
  return Math.max(firstMinute, Math.min(snapped, latest));
}

/**
 * What a drag on the Day view is doing: making an event (the finger sets its
 * end, from a long-press on an empty stretch), moving one (both ends travel
 * together), or resizing one (its end travels, from the grip at its foot).
 * Making one is resizing a block that doesn't exist yet, so the two share
 * their arithmetic.
 */
export type TimelineDragKind = 'create' | 'move' | 'resize';

/**
 * How many minutes a day lasts from `dayStart` to the same wall-clock time the
 * next day: 1380 on the day the clocks go forward and 1500 on the day they go
 * back, `MINUTES_IN_DAY` on every other. The timeline counts elapsed minutes
 * from the day's start, so this is where its last minute is.
 */
export function dayLengthMinutes(dayStart: Date): number {
  const next = new Date(dayStart);
  next.setDate(next.getDate() + 1);
  return Math.round((next.getTime() - dayStart.getTime()) / 60000);
}

/**
 * Where a dragged block sits, in minutes from the day's start, given where it
 * started and how far the finger has gone. The distance is snapped to
 * `SLOT_STEP_MINUTES` the way a tap is, so a block that isn't on the grid
 * stays where it is until the finger has really moved it, and a stretched one
 * is never shorter than one step. Kept inside the day (`dayMinutes` long): a
 * moved block stops at either edge with its own length intact, however short,
 * and a stretched one stops at the day's end.
 */
export function draggedRange(
  kind: TimelineDragKind,
  origin: { start: number; end: number },
  deltaMinutes: number,
  step: number = SLOT_STEP_MINUTES,
  dayMinutes: number = MINUTES_IN_DAY,
): { start: number; end: number } {
  const moved = Math.round(deltaMinutes / step) * step;
  if (kind === 'move') {
    const length = Math.max(0, origin.end - origin.start);
    const start = Math.max(0, Math.min(origin.start + moved, dayMinutes - length));
    return { start, end: start + length };
  }
  const end = Math.min(dayMinutes, Math.max(origin.start + step, origin.end + moved));
  return { start: origin.start, end };
}

/**
 * Which of several side-by-side day columns a dragged event is over: the one
 * it was lifted from, plus however many whole columns the finger has crossed
 * (rounded, so it changes day once past halfway), kept inside the columns
 * drawn. A column with no width yet (not laid out) keeps the event where it was.
 */
export function draggedColumn(
  originIndex: number,
  deltaX: number,
  columnWidth: number,
  columnCount: number,
): number {
  if (columnWidth <= 0 || columnCount <= 0) return originIndex;
  const moved = originIndex + Math.round(deltaX / columnWidth);
  return Math.max(0, Math.min(columnCount - 1, moved));
}

/**
 * Where a timeline opens, in minutes from the logical day's start. The axis
 * runs the whole day, so this is the scroll position, not a limit: an hour
 * before now on today, otherwise a half hour before the earliest entry on
 * any of the days shown, otherwise `DEFAULT_OPEN_HOUR`.
 */
export function openingMinute(opts: {
  dayStart: Date;
  /** Minutes from `dayStart` of the real now, or null when none of the days shown is today. */
  nowMinutes: number | null;
  /** Start of every entry on the days shown, in minutes from that day's own start. */
  entryStarts: readonly number[];
}): number {
  const { dayStart, nowMinutes, entryStarts } = opts;
  if (nowMinutes !== null) return Math.max(0, nowMinutes - 60);
  if (entryStarts.length > 0) return Math.max(0, Math.min(...entryStarts) - 30);
  return clockToDayMinutes(`${String(DEFAULT_OPEN_HOUR).padStart(2, '0')}:00`, dayStart);
}
