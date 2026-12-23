import type { ContextRow } from '../types';
import type { TodayListItem } from './taskGrouping';
import { ALL_DAY_CAPTION } from './dayContextRows';

/**
 * What a collapsed section on Today says about the readouts it is holding.
 *
 * A readout is a row with nothing to do on it: a calendar event. A meal row (it
 * has a checkbox) and a moved-off-today event (it carries the "move tasks"
 * offer) are not, so a section with one of those in it isn't summed up: a line
 * standing in for it would hide something that needed answering.
 */

/** The id prefix `movedEventContextRows` gives its rows. */
const MOVED_PREFIX = 'moved-';

export function isReadoutRow(row: ContextRow): boolean {
  return row.kind === 'event' && !row.id.startsWith(MOVED_PREFIX);
}

/**
 * One line for a collapsed section, keyed by its header label. Only a section
 * holding nothing but readouts of one kind gets one: a category that also has
 * tasks in it would be summarised by a line that left them out.
 *
 * Events read as the one that matters now: the running event, else the next
 * timed one.
 */
export function contextSectionSummaries(items: readonly TodayListItem[]): Map<string, string> {
  const out = new Map<string, string>();
  let label: string | null = null;
  let rows: ContextRow[] = [];
  let pure = true;

  const flush = () => {
    if (label === null || !pure || rows.length === 0) return;
    const kind = rows[0].kind;
    if (!rows.every(r => r.kind === kind)) return;
    const text = kind === 'event' ? eventSummary(rows) : '';
    if (text) out.set(label, text);
  };

  for (const item of items) {
    if (item.type === 'header') {
      flush();
      label = item.label;
      rows = [];
      pure = true;
    } else if (item.type === 'context' && isReadoutRow(item.row)) {
      rows.push(item.row);
    } else {
      pure = false;
    }
  }
  flush();
  return out;
}

function eventSummary(rows: readonly ContextRow[]): string {
  // The header already shows the count, so this says only what's next. The time
  // leads so a long title is the part that truncates.
  // A placeholder has nothing to say yet, so a section of them says nothing.
  const real = rows.filter(r => !r.placeholder);
  const running = real.find(r => r.now);
  if (running) return `Now: ${running.title}`;
  const next = real.find(r => r.caption !== ALL_DAY_CAPTION);
  return next ? `${next.caption} ${next.title}` : '';
}
