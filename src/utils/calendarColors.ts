import type { CalendarInfo } from './calendarSync';

/**
 * The colors a calendar can be given in the app: `tagColor`'s palette with red
 * and pink added. Tags leave those two out because they read as errors, but a
 * calendar's color is picked on purpose, so they are fair here.
 */
export const CALENDAR_COLOR_CHOICES: readonly string[] = [
  '#0A84FF', '#30D158', '#FF9F0A', '#00C7BE', '#BF5AF2', '#5E5CE6',
  '#FF453A', '#FF6482', '#FFD60A', '#8E8E93', '#AC8E68',
];

const HEX = /^#[0-9A-Fa-f]{6}$/;

/**
 * The stored overrides, keyed by EventKit calendar id. Anything that isn't a
 * `#RRGGBB` string is dropped, so a hand-edited or half-written value can't
 * reach a style as an invalid color.
 */
export function parseCalendarColors(raw: string | null): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [id, color] of Object.entries(parsed)) {
      if (id.length > 0 && typeof color === 'string' && HEX.test(color)) out[id] = color;
    }
    return out;
  } catch {
    return {};
  }
}

/** One calendar's overrides with `color` set, or removed when `color` is null. */
export function withCalendarColor(
  overrides: Readonly<Record<string, string>>,
  calendarId: string,
  color: string | null,
): Record<string, string> {
  const { [calendarId]: _dropped, ...rest } = overrides;
  return color === null ? rest : { ...rest, [calendarId]: color };
}

/**
 * The calendars as the app shows them: each one's own color from the device,
 * unless the person picked another. Every screen, the widget and the month
 * dots read `calendarsById` from the calendar store, so applying this where
 * the store takes a read is what makes the choice show up everywhere.
 * Returns the same object when nothing changes, so a store that compares by
 * identity doesn't re-render.
 */
export function applyCalendarColors(
  calendars: Record<string, CalendarInfo>,
  overrides: Readonly<Record<string, string>>,
): Record<string, CalendarInfo> {
  let changed = false;
  const out: Record<string, CalendarInfo> = {};
  for (const [id, info] of Object.entries(calendars)) {
    const color = overrides[id];
    if (color !== undefined && color !== info.color) {
      out[id] = { ...info, color };
      changed = true;
    } else {
      out[id] = info;
    }
  }
  return changed ? out : calendars;
}
