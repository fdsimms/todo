import type { BusyEvent } from '../utils/calendarBusy';
import { eventIsAtHome, onCallConflicts, onCallSpans, type OnCallConfig } from '../utils/onCall';
import {
  matchedOnCallSwaps,
  onCallSwapContext,
  onCallSwapSourceId,
  onCallSwapTitle,
} from '../utils/onCallSwapTasks';

const at = (h: number, m = 0, day = 21) => new Date(2026, 10, day, h, m);
const CONFIG: OnCallConfig = { calendarIds: [], words: ['on call'] };
const NOW = at(8, 0, 19);

function timed(title: string, from: Date, to: Date, overrides: Partial<BusyEvent> = {}): BusyEvent {
  return {
    id: `${title}-${from.getTime()}`, title, start: from.toISOString(), end: to.toISOString(), allDay: false,
    calendarId: 'c', location: null, status: 'confirmed', availability: 'busy', ...overrides,
  };
}
function allDay(title: string, firstDay: number, lastDay = firstDay, overrides: Partial<BusyEvent> = {}): BusyEvent {
  return {
    id: `${title}-${firstDay}`, title,
    start: new Date(Date.UTC(2026, 10, firstDay)).toISOString(),
    end: new Date(Date.UTC(2026, 10, lastDay + 1)).toISOString(),
    allDay: true, calendarId: 'c', location: null, status: 'confirmed', availability: 'busy', ...overrides,
  };
}

const shift = timed('on call', at(9), at(17));
const spans = onCallSpans([shift], CONFIG);

describe('onCallConflicts', () => {
  it('finds a timed event that runs into a shift, and not one that clears it', () => {
    const clash = timed('Dinner', at(16), at(18));
    const clear = timed('Late dinner', at(17), at(19));
    expect(onCallConflicts([clash, clear], CONFIG, spans, [], null)).toEqual([clash]);
  });
  it('is not fooled by the shift itself, a canceled event or one marked Free', () => {
    const events = [
      shift,
      timed('Cancelled', at(10), at(11), { status: 'canceled' }),
      timed('Focus', at(10), at(11), { availability: 'free' }),
    ];
    expect(onCallConflicts(events, CONFIG, spans, [], null)).toEqual([]);
  });
  it('counts an all-day event on a shift day and against an all-day shift', () => {
    const birthday = allDay('Mom birthday', 21);
    expect(onCallConflicts([birthday], CONFIG, spans, [], null)).toEqual([birthday]);
    const weekend = onCallSpans([allDay('on call', 21, 22)], CONFIG);
    const wedding = timed('Wedding', at(14, 0, 22), at(22, 0, 22));
    expect(onCallConflicts([wedding, allDay('Holiday', 23)], CONFIG, weekend, [], null)).toEqual([wedding]);
  });
  it('skips events on a calendar that is set aside, and keeps the rest', () => {
    const meeting = timed('Standup', at(10), at(11), { calendarId: 'work' });
    const dinner = timed('Dinner', at(16), at(18), { calendarId: 'home' });
    expect(onCallConflicts([meeting, dinner], CONFIG, spans, ['work'], null)).toEqual([dinner]);
  });
  it('has nothing to find with no shifts', () => {
    expect(onCallConflicts([timed('Dinner', at(16), at(18))], CONFIG, [], [], null)).toEqual([]);
  });
  it('skips events at the home place and video calls, and keeps events elsewhere', () => {
    const atHome = timed('Game night', at(16), at(18), { location: '123 Main St, Brooklyn, NY 11201, United States' });
    const lesson = timed('italki', at(10), at(11), { videoCall: true });
    const zoom = timed('Sync', at(12), at(13), { location: 'https://zoom.us/j/123' });
    const away = timed('Dinner', at(16), at(18), { location: '9 Elm Ave, Queens' });
    const noPlace = timed('Coffee', at(14), at(15));
    expect(onCallConflicts([atHome, lesson, zoom, away, noPlace], CONFIG, spans, [], HOME)).toEqual([away, noPlace]);
  });
  it('treats nothing as at home until a home place is chosen', () => {
    const lesson = timed('italki', at(10), at(11), { videoCall: true });
    expect(onCallConflicts([lesson], CONFIG, spans, [], null)).toEqual([lesson]);
  });
});

const HOME = { name: 'Home', text: '123 Main St' };

describe('eventIsAtHome', () => {
  it('matches the address loosely, from either side, and by the place name', () => {
    expect(eventIsAtHome({ location: '123 MAIN ST.' }, HOME)).toBe(true);
    expect(eventIsAtHome({ location: '123 Main St, Brooklyn, NY' }, HOME)).toBe(true);
    expect(eventIsAtHome({ location: 'Home' }, HOME)).toBe(true);
    expect(eventIsAtHome({ location: '123 Main St, Brooklyn' }, { name: 'Home', text: '123 Main St, Brooklyn, NY 11201' })).toBe(true);
  });
  it('does not match another address, a short fragment or no location', () => {
    expect(eventIsAtHome({ location: '12 Main St' }, HOME)).toBe(false);
    expect(eventIsAtHome({ location: 'Main' }, HOME)).toBe(false);
    expect(eventIsAtHome({ location: null }, HOME)).toBe(false);
    expect(eventIsAtHome({ location: '' }, HOME)).toBe(false);
  });
  it('is never at home with no home place', () => {
    expect(eventIsAtHome({ location: '123 Main St', videoCall: true }, null)).toBe(false);
  });
});

describe('matchedOnCallSwaps', () => {
  const dinner = timed('Dinner', at(16), at(18));
  it('writes one per conflict, due on the event', () => {
    const [match] = matchedOnCallSwaps([dinner], NOW, {}, 7);
    expect(match.sourceId).toBe(onCallSwapSourceId(dinner));
    expect(match.endsAt).toBe(dinner.end);
  });
  it('leaves an event already handled, so a deleted or ticked task stays gone', () => {
    const handled = { [onCallSwapSourceId(dinner)]: dinner.end };
    expect(matchedOnCallSwaps([dinner], NOW, handled, 7)).toEqual([]);
  });
  it('also honors a key written before the server named the event', () => {
    const named = { ...dinner, externalId: 'server-1' };
    const handled = { [`${dinner.id}|${dinner.start}#onCallSwap`]: dinner.end };
    expect(matchedOnCallSwaps([named], NOW, handled, 7)).toEqual([]);
  });
  it('waits until the event is within the look-ahead, then writes it', () => {
    // NOW is Nov 19; dinner is Nov 21 at 4 PM.
    expect(matchedOnCallSwaps([dinner], NOW, {}, 1)).toEqual([]);
    expect(matchedOnCallSwaps([dinner], NOW, {}, 3)).toHaveLength(1);
    const far = timed('Standup', at(10, 0, 30), at(11, 0, 30));
    expect(matchedOnCallSwaps([far], NOW, {}, 7)).toEqual([]);
  });
  it('still writes one for an event already under way', () => {
    expect(matchedOnCallSwaps([dinner], at(17), {}, 7)).toHaveLength(1);
  });
  it('skips an event that is over', () => {
    expect(matchedOnCallSwaps([dinner], at(19), {}, 7)).toEqual([]);
  });

  describe('a moved event', () => {
    const window = { start: at(0, 0, 19), end: at(0, 0, 19 + 90) };
    const stub = (e: BusyEvent) => ({ id: e.id, externalId: e.externalId, start: e.start, status: e.status });
    const base = timed('Dinner', at(16), at(18), { id: 'dinner' });
    const moved = timed('Dinner', at(15), at(17), { id: 'dinner' });
    const handled = { [onCallSwapSourceId(base)]: base.end };

    it('is carried over, so dragging it writes no second task', () => {
      const [match] = matchedOnCallSwaps([moved], NOW, handled, 7, { occurrences: [stub(moved)], window });
      expect(match.carriedOver).toBe(true);
      expect(match.sourceId).toBe(onCallSwapSourceId(moved));
    });
    it('is carried over again on the next move, however many keys are handled', () => {
      const again = timed('Dinner', at(14), at(16), { id: 'dinner' });
      const both = { ...handled, [onCallSwapSourceId(moved)]: moved.end };
      const [match] = matchedOnCallSwaps([again], NOW, both, 7, { occurrences: [stub(again)], window });
      expect(match.carriedOver).toBe(true);
    });
    it('is carried over even when it now sits past the look-ahead', () => {
      const far = timed('Dinner', at(15, 0, 30), at(17, 0, 30), { id: 'dinner' });
      const [match] = matchedOnCallSwaps([far], NOW, handled, 7, { occurrences: [stub(far)], window });
      expect(match.carriedOver).toBe(true);
    });
    it('is a new conflict when the old occurrence is still there, as in a series', () => {
      const [match] = matchedOnCallSwaps([moved], NOW, handled, 7, {
        occurrences: [stub(base), stub(moved)],
        window,
      });
      expect(match.carriedOver).toBeUndefined();
    });
    it('is a new conflict when other occurrences of its id are in the window', () => {
      const other = timed('Dinner', at(16, 0, 25), at(18, 0, 25), { id: 'dinner' });
      const [match] = matchedOnCallSwaps([moved], NOW, handled, 7, {
        occurrences: [stub(moved), stub(other)],
        window,
      });
      expect(match.carriedOver).toBeUndefined();
    });
    it('is matched as before when the read context is not given', () => {
      const [match] = matchedOnCallSwaps([moved], NOW, handled, 7);
      expect(match.carriedOver).toBeUndefined();
    });
  });
});

describe('onCallSwapTitle', () => {
  it('names the event, and an untitled or very long one sensibly', () => {
    expect(onCallSwapTitle({ title: 'Dinner with Lena' })).toBe('Find someone to swap on call for Dinner with Lena');
    expect(onCallSwapTitle({ title: '  ' })).toBe('Find someone to swap on call for an event');
    expect(onCallSwapTitle({ title: 'x'.repeat(100) }).endsWith('…')).toBe(true);
  });
});

describe('onCallSwapContext', () => {
  const dinner = timed('Dinner', at(16), at(18));
  const task = { generatedKind: 'onCallSwap' as const, generatedSourceId: onCallSwapSourceId(dinner) };
  const when = (e: { start: string }) => `at ${e.start}`;
  it('says when the event is while it still clashes', () => {
    expect(onCallSwapContext(task, [dinner], true, NOW, when, [])).toEqual({ label: `at ${dinner.start}`, stale: false });
  });
  it('says it no longer conflicts once the event is gone or moved clear, before it starts', () => {
    expect(onCallSwapContext(task, [], true, NOW, when, [])).toEqual({ label: 'No longer conflicts', stale: true });
  });
  it('says nothing for an event that has started, or before the read has landed', () => {
    expect(onCallSwapContext(task, [], true, at(17), when, [])).toBeNull();
    expect(onCallSwapContext(task, [], false, NOW, when, [])).toBeNull();
  });
  it('follows a moved event to its new time, and says nothing is wrong', () => {
    const moved = { ...dinner, start: at(15).toISOString(), end: at(17).toISOString() };
    const stub = (e: BusyEvent) => ({ id: e.id, externalId: e.externalId, start: e.start, status: e.status });
    expect(onCallSwapContext(task, [moved], true, NOW, when, [stub(moved)])).toEqual({ label: `at ${moved.start}`, stale: false });
  });
  it('does not guess which occurrence of a series a clash is, or follow a move that cleared', () => {
    const moved = { ...dinner, start: at(15).toISOString(), end: at(17).toISOString() };
    const other = { ...dinner, start: at(16, 0, 28).toISOString(), end: at(18, 0, 28).toISOString() };
    const stub = (e: BusyEvent) => ({ id: e.id, externalId: e.externalId, start: e.start, status: e.status });
    expect(onCallSwapContext(task, [moved], true, NOW, when, [stub(moved), stub(other)])).toEqual({ label: 'No longer conflicts', stale: true });
    expect(onCallSwapContext(task, [], true, NOW, when, [stub(moved)])).toEqual({ label: 'No longer conflicts', stale: true });
  });
  it('is null for any other task', () => {
    expect(onCallSwapContext({ generatedKind: null, generatedSourceId: null }, [dinner], true, NOW, when, [])).toBeNull();
    expect(onCallSwapContext({ generatedKind: 'eventTask', generatedSourceId: task.generatedSourceId }, [dinner], true, NOW, when, [])).toBeNull();
  });
});
