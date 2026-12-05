import type { BusyEvent } from './calendarBusy';

/**
 * Drawing one event once when two or more calendars carry it (a dinner the
 * work calendar, the family calendar and the restaurant's confirmation each
 * added). Without this the timeline gives each copy a lane of its own, so a
 * single dinner turns into three or four slivers too narrow to read.
 *
 * Looser than "same title": a confirmation is often "Reservation at X" beside
 * "Dinner at X" and "X", and those three are one group even if two share a calendar. Two events are the same one when they are on
 * different calendars, start within `START_TOLERANCE_MINUTES` of each other,
 * overlap, and one title (compared without case, accents or punctuation, whole
 * words only) contains the other. Two events on the *same* calendar are never
 * merged directly, because that is a person who put two things there; they
 * only end up together when a third event on another calendar matches both.
 *
 * Pure and read-only: it picks which event stands for the group and says how
 * many calendars it covers. Nothing is deleted or changed on the calendar,
 * which is why the setting that turns it off is a display preference.
 */

export const START_TOLERANCE_MINUTES = 10;

/** The shortest normalized title that can be found inside another one. */
const MIN_CONTAINED_TITLE_LENGTH = 3;

export interface MergedEvent {
  /** The copy the block stands for: its title, its hours, and what a tap opens. */
  event: BusyEvent;
  /** Every id in the group, `event.id` first. One element when nothing merged. */
  ids: string[];
  /** How many distinct calendars the group covers (not how many events). 1 means nothing merged. */
  calendarCount: number;
}

export function normalizeEventTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Whether one normalized title is the other, or sits inside it as whole words. */
function titlesOverlap(a: string, b: string): boolean {
  if (a === '' || b === '') return false;
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (short.length < MIN_CONTAINED_TITLE_LENGTH) return false;
  return ` ${long} `.includes(` ${short} `);
}

function sameEvent(a: BusyEvent, b: BusyEvent, titleA: string, titleB: string): boolean {
  if (a.calendarId === b.calendarId) return false;
  const aStart = Date.parse(a.start);
  const bStart = Date.parse(b.start);
  const aEnd = Date.parse(a.end);
  const bEnd = Date.parse(b.end);
  if (![aStart, bStart, aEnd, bEnd].every(Number.isFinite)) return false;
  if (Math.abs(aStart - bStart) > START_TOLERANCE_MINUTES * 60000) return false;
  // Two zero-length events at the same minute still overlap.
  if (Math.max(aStart, bStart) > Math.min(aEnd, bEnd)) return false;
  return titlesOverlap(titleA, titleB);
}

/** The longest copy stands for the group, then the most descriptive title, then id. */
function rankPrimary(a: BusyEvent, b: BusyEvent): number {
  const length = (e: BusyEvent) => Date.parse(e.end) - Date.parse(e.start);
  return length(b) - length(a) || b.title.length - a.title.length || a.id.localeCompare(b.id);
}

/**
 * Groups `events` and returns one entry per group, in the order the first copy
 * of each appeared. All-day events are never merged: they are drawn as bars
 * above the axis, where a duplicate costs no width.
 */
export function mergeDuplicateEvents(events: readonly BusyEvent[]): MergedEvent[] {
  const titles = events.map(e => normalizeEventTitle(e.title));
  // Linked pairwise and then closed over, so the answer doesn't depend on the
  // order the events arrive in: "Reservation at X" and "Dinner at X" don't
  // match each other, but both match "X", and that puts all three together.
  const parent = events.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < events.length; i++) {
    if (events[i].allDay) continue;
    for (let j = i + 1; j < events.length; j++) {
      if (events[j].allDay || !sameEvent(events[i], events[j], titles[i], titles[j])) continue;
      parent[find(j)] = find(i);
    }
  }

  // Everything linked is one group, even when two of its events share a
  // calendar: "Reservation at X" and "Dinner at X" on one calendar both match
  // an "X" on another, and a person looking at the day sees one dinner. A
  // same-calendar pair that nothing else links stays two blocks (`sameEvent`).
  const groups = new Map<number, BusyEvent[]>();
  const order: BusyEvent[][] = [];
  events.forEach((event, i) => {
    const root = find(i);
    let group = groups.get(root);
    if (!group) {
      group = [];
      groups.set(root, group);
      order.push(group);
    }
    group.push(event);
  });

  return order.map(members => {
    const ranked = [...members].sort(rankPrimary);
    return {
      event: ranked[0],
      ids: ranked.map(e => e.id),
      calendarCount: new Set(members.map(e => e.calendarId)).size,
    };
  });
}

/**
 * Today's list reads: one event per group, and how many calendars each covers. `on` is the
 * `mergeDuplicateEvents` setting; off, every event stands alone with a count of 1 so a caller
 * has one path either way. Pass events the user hasn't hidden, so a hidden copy can't stand
 * for a group that still has a visible one.
 */
export function mergedForList(
  events: readonly BusyEvent[],
  on: boolean,
): { events: BusyEvent[]; calendarCountOf: (event: Pick<BusyEvent, 'id'>) => number } {
  if (!on) return { events: [...events], calendarCountOf: () => 1 };
  const groups = mergeDuplicateEvents(events);
  const counts = new Map(groups.map(g => [g.event.id, g.calendarCount]));
  return { events: groups.map(g => g.event), calendarCountOf: e => counts.get(e.id) ?? 1 };
}

/** A block shorter than this (points) has no room for the full pill, so it shows the short form. */
export const MERGED_BADGE_FULL_MIN_HEIGHT = 72;
/** A block narrower than this (points) can't hold "3 calendars" in a row of its own. */
export const MERGED_BADGE_FULL_MIN_WIDTH = 96;
/** The shortest a narrow block can be and still spare a row for "×3" under its title. */
export const MERGED_BADGE_NARROW_MIN_HEIGHT = 40;

/** What the pill takes at the foot of a block: its own row, so it never sits over the text above it. */
export const MERGED_BADGE_ROW_HEIGHT = 18;

/**
 * What a merged block says about itself and where. `row`: its own line at the foot (the caller takes
 * `MERGED_BADGE_ROW_HEIGHT` off the room for text). `corner`: a short "×3" at the top right of a wide,
 * short block, with `MERGED_BADGE_COMPACT_GUTTER` kept clear in the title. `none`: a block with no
 * room for either (the count is still in its accessibility label). A narrow lane never takes the
 * corner or the gutter: a title squeezed into the other 36pt of a 3 Day lane broke mid-word.
 * Pass `Infinity` for a width that isn't known yet.
 */
export function mergedBadgeLabel(
  calendarCount: number,
  blockHeight: number,
  blockWidth: number,
): { text: string; layout: 'row' | 'corner' | 'none' } {
  const short = `×${calendarCount}`;
  if (blockHeight >= MERGED_BADGE_FULL_MIN_HEIGHT && blockWidth >= MERGED_BADGE_FULL_MIN_WIDTH) {
    return { text: calendarCountText(calendarCount), layout: 'row' };
  }
  if (blockWidth < MERGED_BADGE_FULL_MIN_WIDTH) {
    return { text: short, layout: blockHeight >= MERGED_BADGE_NARROW_MIN_HEIGHT ? 'row' : 'none' };
  }
  return { text: short, layout: 'corner' };
}

/** "3 calendars": the wording on a block and on an agenda line, so they can't drift. */
export function calendarCountText(calendarCount: number): string {
  return `${calendarCount} calendars`;
}

/**
 * The other copies of `eventId` among `events`: what the event sheet lists
 * under "Also on". Empty when the event is on one calendar. Asks the same
 * `mergeDuplicateEvents` the timeline drew from, so the sheet can't name a
 * copy the block didn't merge.
 */
export function otherCopiesOf(events: readonly BusyEvent[], eventId: string): BusyEvent[] {
  const group = mergeDuplicateEvents(events).find(m => m.ids.includes(eventId));
  if (!group) return [];
  const byId = new Map(events.map(e => [e.id, e]));
  return group.ids.filter(id => id !== eventId).map(id => byId.get(id)!).filter(Boolean);
}

/** Room a short block keeps at its right edge so a title doesn't run under the "×3". */
export const MERGED_BADGE_COMPACT_GUTTER = 28;
