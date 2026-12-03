import {
  EVENT_LEAD_DAYS_MAX,
  EVENT_MATCH_MIN_LENGTH,
  EVENT_RULE_MAX_MATCHES,
  FOLLOW_UP_LOOKBACK_DAYS,
  defaultEventRules,
  describeEventRule,
  describeRuleMatches,
  eventIsRuleEligible,
  eventOccurrenceKey,
  eventTaskContextLabel,
  eventTaskRuleIdOf,
  eventTaskSourceId,
  followUpHandledUntil,
  leadTimeReached,
  matchedEventTasks,
  matchedFollowUpTasks,
  needsFollowUpWindow,
  parseEventRules,
  parseEventTaskSourceId,
  parseHandledEventTasks,
  pruneHandledEventTasks,
  matchedHere,
  eventsWithSharedKeys,
  ruleMatchesTitle,
  summarizeRuleAgainstEvents,
  eventTaskEventOf,
} from '../utils/eventTasks';
import { readFileSync } from 'fs';
import { join } from 'path';
import type { BusyEvent } from '../utils/calendarBusy';
import type { EventTaskRule } from '../types';

/** A local wall-clock time as the ISO instant the app stores, so the suite reads the same in any zone. */
const localIso = (local: string) => new Date(local).toISOString();

function event(over: Partial<BusyEvent> = {}): BusyEvent {
  return {
    id: 'evt1',
    title: 'Flight to SFO',
    start: localIso('2026-09-20T14:00'),
    end: localIso('2026-09-20T18:00'),
    allDay: false,
    calendarId: 'cal1',
    location: null,
    status: 'confirmed',
    availability: 'busy',
    ...over,
  };
}

function rule(over: Partial<EventTaskRule> = {}): EventTaskRule {
  return { id: 'r1', matches: ['flight'], title: 'Pack a bag', leadDays: 0, enabled: true, ...over };
}

describe('the lead-time ceiling', () => {
  // The doc comment on EVENT_LEAD_DAYS_MAX says this is mechanical rather than
  // a product call: a rule with a longer lead than the window the app reads
  // could never fire, because the event would still be invisible on the day
  // the task was meant to appear. Pinned so widening one without the other is
  // a test failure rather than a feature that silently does nothing.
  //
  // Read out of the source rather than imported, the way noRawModal.test.ts
  // reads its own: `useCalendarStore` pulls in react-native, and this module
  // is deliberately store-free so it runs in the node environment at all.
  it('is the calendar window the app actually reads', () => {
    const source = readFileSync(join(__dirname, '..', 'store', 'useCalendarStore.ts'), 'utf8');
    const match = /CALENDAR_WINDOW_DAYS\s*=\s*(\d+)/.exec(source);
    expect(match).not.toBeNull();
    expect(EVENT_LEAD_DAYS_MAX).toBe(Number(match![1]));
  });
});

describe('ruleMatchesTitle', () => {
  it('matches a whole word, case-insensitively', () => {
    expect(ruleMatchesTitle(rule({ matches: ['flight'] }), 'Flight to SFO')).toBe(true);
    expect(ruleMatchesTitle(rule({ matches: ['FLIGHT'] }), 'evening flight home')).toBe(true);
  });

  // The whole reason this doesn't use `includes`. A rule nobody can predict is
  // a rule nobody leaves switched on.
  it('does not match inside a longer word', () => {
    expect(ruleMatchesTitle(rule({ matches: ['gym'] }), 'Gymnastics recital')).toBe(false);
    expect(ruleMatchesTitle(rule({ matches: ['gym'] }), 'Gym class')).toBe(true);
  });

  it('matches a multi-word cue, and flattens whitespace first', () => {
    expect(ruleMatchesTitle(rule({ matches: ['parent evening'] }), 'Parent  evening (Y7)')).toBe(true);
    expect(ruleMatchesTitle(rule({ matches: ['parent evening'] }), 'Parent\nevening')).toBe(true);
  });

  it('refuses a cue shorter than the floor', () => {
    expect(EVENT_MATCH_MIN_LENGTH).toBe(3);
    expect(ruleMatchesTitle(rule({ matches: ['pt'] }), 'PT appointment')).toBe(false);
  });

  it('refuses an empty title', () => {
    expect(ruleMatchesTitle(rule(), '')).toBe(false);
  });

  // A cue is user-typed, so it reaches the regex verbatim.
  it('treats a cue with regex characters as literal text', () => {
    expect(ruleMatchesTitle(rule({ matches: ['c++'] }), 'c++ study group')).toBe(true);
    expect(ruleMatchesTitle(rule({ matches: ['a.c'] }), 'abc')).toBe(false);
  });

  // The point of the feature: any one of several keywords fires the rule.
  it('matches if any of several keywords appears', () => {
    const r = rule({ matches: ['dentist', 'optometrist', 'checkup'] });
    expect(ruleMatchesTitle(r, 'Optometrist appointment')).toBe(true);
    expect(ruleMatchesTitle(r, 'Annual checkup')).toBe(true);
    expect(ruleMatchesTitle(r, 'Dinner with friends')).toBe(false);
  });

  it('ignores a too-short keyword in a list while others still apply', () => {
    const r = rule({ matches: ['pt', 'dentist'] });
    expect(ruleMatchesTitle(r, 'PT session')).toBe(false);
    expect(ruleMatchesTitle(r, 'Dentist visit')).toBe(true);
  });
});

describe('eventIsRuleEligible', () => {
  const now = new Date(localIso('2026-09-18T09:00'));

  it('keeps a future event', () => {
    expect(eventIsRuleEligible(event(), now)).toBe(true);
  });

  // A lead time is time before something; a meeting under way has no
  // preparation left to ask for. This is what stops a rule switched on this
  // afternoon writing tasks for this morning.
  it('refuses an event that has already started', () => {
    expect(eventIsRuleEligible(event({ start: localIso('2026-09-18T08:00') }), now)).toBe(false);
  });

  it('refuses a cancelled event', () => {
    expect(eventIsRuleEligible(event({ status: 'canceled' }), now)).toBe(false);
  });

  // The one place calendarBusy's own exclusion deliberately doesn't carry
  // over: an all-day event isn't *minutes*, but "Conference" is exactly what a
  // lead-time rule is for.
  it('keeps an all-day event', () => {
    expect(eventIsRuleEligible(event({ allDay: true }), now)).toBe(true);
  });

  it('refuses an unparseable start', () => {
    expect(eventIsRuleEligible(event({ start: 'not a date' }), now)).toBe(false);
  });
});

describe('leadTimeReached', () => {
  // Compared on whole local days, so the hour the sweep happens to run at
  // never decides which day a task lands on.
  it('is true on the day the lead reaches back to, whatever the hour', () => {
    const e = event({ start: localIso('2026-09-20T23:00') });
    const r = rule({ leadDays: 2 });
    expect(leadTimeReached(e, r, new Date(localIso('2026-09-18T00:30')))).toBe(true);
    expect(leadTimeReached(e, r, new Date(localIso('2026-09-18T23:30')))).toBe(true);
  });

  it('is false before the lead reaches back', () => {
    expect(leadTimeReached(event(), rule({ leadDays: 2 }), new Date(localIso('2026-09-17T12:00'))))
      .toBe(false);
  });

  it('with no lead, waits for the event’s own day', () => {
    expect(leadTimeReached(event(), rule({ leadDays: 0 }), new Date(localIso('2026-09-19T12:00'))))
      .toBe(false);
    expect(leadTimeReached(event(), rule({ leadDays: 0 }), new Date(localIso('2026-09-20T01:00'))))
      .toBe(true);
  });
});

describe('matchedEventTasks', () => {
  const now = new Date(localIso('2026-09-20T09:00'));

  it('pairs a matching rule with the event that matched it', () => {
    const matches = matchedEventTasks([rule()], [event()], now, {});
    expect(matches).toHaveLength(1);
    expect(matches[0].rule.id).toBe('r1');
    expect(matches[0].event.id).toBe('evt1');
    expect(matches[0].sourceId).toBe(`evt1|${localIso('2026-09-20T14:00')}#r1`);
    // The handled entry expires on the occurrence's own end.
    expect(matches[0].endsAt).toBe(localIso('2026-09-20T18:00'));
  });

  it('skips a disabled rule', () => {
    expect(matchedEventTasks([rule({ enabled: false })], [event()], now, {})).toEqual([]);
  });

  it('skips a pair already handled', () => {
    const handled = { [`evt1|${localIso('2026-09-20T14:00')}#r1`]: localIso('2026-09-20T18:00') };
    expect(matchedEventTasks([rule()], [event()], now, handled)).toEqual([]);
  });

  // The occurrence key is what makes this safe: EventKit hands back every
  // instance of a recurring series under one id, so handling Monday's standup
  // must not silently handle Tuesday's.
  it('treats two occurrences of one recurring event separately', () => {
    const monday = event({ start: localIso('2026-09-20T14:00'), end: localIso('2026-09-20T15:00') });
    const tuesday = event({ start: localIso('2026-09-21T14:00'), end: localIso('2026-09-21T15:00') });
    const handled = { [eventTaskSourceId(eventOccurrenceKey(monday), 'r1')]: monday.end };
    const matches = matchedEventTasks([rule({ leadDays: 1 })], [monday, tuesday], now, handled);
    expect(matches).toHaveLength(1);
    expect(matches[0].event.start).toBe(localIso('2026-09-21T14:00'));
  });

  describe('an event moved in the calendar', () => {
    const window = { start: new Date(localIso('2026-09-20T00:00')), end: new Date(localIso('2026-10-04T00:00')) };
    const old = event({ start: localIso('2026-09-22T14:00'), end: localIso('2026-09-22T18:00') });
    const moved = event({ start: localIso('2026-09-24T14:00'), end: localIso('2026-09-24T18:00') });
    const handled = { [eventTaskSourceId(eventOccurrenceKey(old), 'r1')]: old.end };

    it('is carried over rather than matched again', () => {
      const out = matchedEventTasks([rule()], [moved], now, handled, window);
      expect(out).toHaveLength(1);
      expect(out[0].carriedOver).toBe(true);
      expect(out[0].sourceId).toBe(eventTaskSourceId(eventOccurrenceKey(moved), 'r1'));
      expect(out[0].endsAt).toBe(moved.end);
    });

    it('is carried over even before its lead day, so the new key is recorded at once', () => {
      const out = matchedEventTasks([rule({ leadDays: 1 })], [moved], now, handled, window);
      expect(out.map(m => m.carriedOver)).toEqual([true]);
    });

    it('still matches without a window, as before', () => {
      const out = matchedEventTasks([rule()], [moved], now, handled);
      expect(out.map(m => m.carriedOver)).toEqual([undefined]);
    });

    it('is not a move while the old occurrence is still in the window', () => {
      const out = matchedEventTasks([rule({ leadDays: 4 })], [old, moved], now, handled, window);
      expect(out.map(m => m.event.start)).toEqual([moved.start]);
      expect(out.every(m => !m.carriedOver)).toBe(true);
    });

    it('refuses a series, where which occurrence moved is a guess', () => {
      const later = event({ start: localIso('2026-09-29T14:00'), end: localIso('2026-09-29T18:00') });
      const out = matchedEventTasks([rule({ leadDays: 9 })], [moved, later], now, handled, window);
      expect(out.every(m => !m.carriedOver)).toBe(true);
    });

    it('does not read an old start outside the window as a move', () => {
      const far = event({ start: localIso('2026-10-10T14:00'), end: localIso('2026-10-10T18:00') });
      const farHandled = { [eventTaskSourceId(eventOccurrenceKey(far), 'r1')]: far.end };
      const out = matchedEventTasks([rule({ leadDays: 4 })], [moved], now, farHandled, window);
      expect(out).toHaveLength(1);
      expect(out.every(m => !m.carriedOver)).toBe(true);
    });

    it('does not read an old start that has already passed as a move', () => {
      const past = event({ start: localIso('2026-09-20T08:00'), end: localIso('2026-09-20T08:30') });
      const pastHandled = { [eventTaskSourceId(eventOccurrenceKey(past), 'r1')]: localIso('2026-09-20T12:00') };
      const out = matchedEventTasks([rule({ leadDays: 4 })], [moved], now, pastHandled, window);
      expect(out.every(m => !m.carriedOver)).toBe(true);
    });

    it('only carries over for the rule that handled it', () => {
      const rules = [rule({ leadDays: 4 }), rule({ id: 'r2', leadDays: 4, title: 'Print boarding pass' })];
      const out = matchedEventTasks(rules, [moved], now, handled, window);
      expect(out.map(m => [m.rule.id, m.carriedOver])).toEqual([['r1', true], ['r2', undefined]]);
    });
  });

  it('holds a match back until its lead day arrives', () => {
    const far = event({ start: localIso('2026-09-28T14:00'), end: localIso('2026-09-28T18:00') });
    expect(matchedEventTasks([rule({ leadDays: 2 })], [far], now, {})).toEqual([]);
    const near = new Date(localIso('2026-09-26T09:00'));
    expect(matchedEventTasks([rule({ leadDays: 2 })], [far], near, {})).toHaveLength(1);
  });

  it('can pair one event with several rules', () => {
    const rules = [rule(), rule({ id: 'r2', matches: ['SFO'], title: 'Print boarding pass' })];
    expect(matchedEventTasks(rules, [event()], now, {})).toHaveLength(2);
  });

  // Deterministic ordering, so two devices sweeping the same window agree.
  it('orders by event start', () => {
    const late = event({ id: 'b', start: localIso('2026-09-20T18:00'), end: localIso('2026-09-20T19:00') });
    const early = event({ id: 'a', start: localIso('2026-09-20T10:30'), end: localIso('2026-09-20T11:00') });
    const matches = matchedEventTasks([rule()], [late, early], new Date(localIso('2026-09-20T09:00')), {});
    expect(matches.map(m => m.event.id)).toEqual(['a', 'b']);
  });
});

describe('the handled record', () => {
  it('drops entries whose occurrence has finished', () => {
    const handled = {
      over: localIso('2026-09-19T18:00'),
      live: localIso('2026-09-21T18:00'),
    };
    expect(pruneHandledEventTasks(handled, new Date(localIso('2026-09-20T09:00'))))
      .toEqual({ live: localIso('2026-09-21T18:00') });
  });

  // An entry with no readable expiry would otherwise be immortal, which is the
  // unbounded record generatedTasks.ts rules out.
  it('drops an entry with an unreadable expiry', () => {
    expect(pruneHandledEventTasks({ bad: 'whenever' }, new Date())).toEqual({});
  });

  it('reads a stored record back, dropping anything malformed', () => {
    expect(parseHandledEventTasks(`{"a":"${localIso('2026-09-21T18:00')}","b":7,"c":"nope"}`))
      .toEqual({ a: localIso('2026-09-21T18:00') });
    expect(parseHandledEventTasks('not json')).toEqual({});
    expect(parseHandledEventTasks('[]')).toEqual({});
    expect(parseHandledEventTasks(null)).toEqual({});
  });
});

describe('source ids', () => {
  it('round-trips', () => {
    const sourceId = eventTaskSourceId(`evt1|${localIso('2026-09-20T14:00')}`, 'r1');
    expect(parseEventTaskSourceId(sourceId))
      .toEqual({ occurrenceKey: `evt1|${localIso('2026-09-20T14:00')}`, ruleId: 'r1' });
  });

  // Split on the last '#', because an EventKit identifier is not this app's to
  // choose the shape of and a rule id always is.
  it('survives a "#" inside the event identifier', () => {
    const sourceId = eventTaskSourceId(`ev#7|${localIso('2026-09-20T14:00')}`, 'r1');
    expect(parseEventTaskSourceId(sourceId))
      .toEqual({ occurrenceKey: `ev#7|${localIso('2026-09-20T14:00')}`, ruleId: 'r1' });
  });

  it('refuses anything that isn’t one', () => {
    expect(parseEventTaskSourceId(null)).toBeNull();
    expect(parseEventTaskSourceId('no-hash')).toBeNull();
    expect(parseEventTaskSourceId('#r1')).toBeNull();
    expect(parseEventTaskSourceId('key#')).toBeNull();
  });

  it('reads a rule id off a task of this kind only', () => {
    const sourceId = eventTaskSourceId(`evt1|${localIso('2026-09-20T14:00')}`, 'r1');
    expect(eventTaskRuleIdOf({ generatedKind: 'eventTask', generatedSourceId: sourceId })).toBe('r1');
    // One column across many kinds, so the kind check is what stops another
    // generator's source id being read as this one's.
    expect(eventTaskRuleIdOf({ generatedKind: 'weather', generatedSourceId: sourceId })).toBeNull();
    expect(eventTaskRuleIdOf({ generatedKind: null, generatedSourceId: null })).toBeNull();
  });
});

describe('eventTaskContextLabel', () => {
  // Local parts, never a slice of the UTC ISO string: days here are local ones.
  const day = (iso: string) => `D${new Date(iso).getDate()}`;
  const time = (iso: string) => `T${new Date(iso).getHours()}`;
  const taskFor = (e: BusyEvent) => ({
    generatedKind: 'eventTask' as const,
    generatedSourceId: eventTaskSourceId(eventOccurrenceKey(e), 'r1'),
  });

  it('names the event and when it is', () => {
    const e = event({ title: 'Interview with Acme' });
    expect(eventTaskContextLabel(taskFor(e), [e], day, time)).toBe('Interview with Acme · D20 T14');
  });

  it('leaves the time off an all-day event', () => {
    const e = event({ title: 'Conference', allDay: true });
    expect(eventTaskContextLabel(taskFor(e), [e], day, time)).toBe('Conference · D20');
  });

  // Recurring instances share one id, so the start is what picks the right one.
  it('picks the occurrence, not just the event id', () => {
    const first = event({ title: 'Standup', start: localIso('2026-09-20T09:00') });
    const second = event({ title: 'Standup', start: localIso('2026-09-27T09:00') });
    expect(eventTaskContextLabel(taskFor(second), [first, second], day, time)).toBe('Standup · D27 T9');
  });

  // The event has left the window, so the day is all the key can vouch for.
  it('falls back to the day once the event is gone', () => {
    const e = event();
    expect(eventTaskContextLabel(taskFor(e), [], day, time)).toBe('Event on D20');
  });

  it('is null for a task of any other kind', () => {
    const e = event();
    const other = { generatedKind: 'weather' as const, generatedSourceId: taskFor(e).generatedSourceId };
    expect(eventTaskContextLabel(other, [e], day, time)).toBeNull();
    expect(eventTaskContextLabel({ generatedKind: null, generatedSourceId: null }, [e], day, time)).toBeNull();
  });
});

describe('parseEventRules', () => {
  // A random fallback changed on every parse and every device, and a rule's
  // generated tasks are keyed by its id, so they were cleared and rewritten.
  it('gives a rule stored without an id the same id every time', () => {
    const raw = JSON.stringify([{ matches: ['flight'], title: 'Pack', leadDays: 2 }]);
    const first = parseEventRules(raw)[0].id;
    expect(first).toBeTruthy();
    expect(parseEventRules(raw)[0].id).toBe(first);
    expect(parseEventRules(JSON.stringify([{ matches: ['dentist'], title: 'Pack' }]))[0].id).not.toBe(first);
  });

  it('reads a stored list back', () => {
    const rules = parseEventRules(JSON.stringify([
      { id: 'r1', matches: ['flight'], title: 'Pack', leadDays: 2, enabled: true },
    ]));
    expect(rules).toEqual([{ id: 'r1', matches: ['flight'], title: 'Pack', leadDays: 2, enabled: true }]);
  });

  // Both halves are required: no cue matches everything, no title has nothing
  // to write.
  it('drops an entry missing either half', () => {
    expect(parseEventRules(JSON.stringify([{ id: 'r1', matches: ['flight'], title: '' }]))).toEqual([]);
    expect(parseEventRules(JSON.stringify([{ id: 'r1', matches: [], title: 'Pack' }]))).toEqual([]);
    expect(parseEventRules(JSON.stringify([{ id: 'r1', matches: [''], title: 'Pack' }]))).toEqual([]);
  });

  // An install that saved rules before multi-keyword support shipped has a
  // plain `match` string on disk, not `matches`.
  it('reads a legacy single `match` string as a one-entry list', () => {
    const [r] = parseEventRules(JSON.stringify([{ id: 'r1', match: 'flight', title: 'Pack' }]));
    expect(r.matches).toEqual(['flight']);
  });

  it('reads several keywords, trims them, drops duplicates and empties', () => {
    const [r] = parseEventRules(JSON.stringify([
      { id: 'r1', matches: [' flight ', 'layover', 'Flight', ''], title: 'Pack' },
    ]));
    expect(r.matches).toEqual(['flight', 'layover']);
  });

  it('caps the keyword count at EVENT_RULE_MAX_MATCHES', () => {
    const many = Array.from({ length: EVENT_RULE_MAX_MATCHES + 3 }, (_, i) => `word${i}`);
    const [r] = parseEventRules(JSON.stringify([{ id: 'r1', matches: many, title: 'Pack' }]));
    expect(r.matches).toHaveLength(EVENT_RULE_MAX_MATCHES);
    expect(r.matches).toEqual(many.slice(0, EVENT_RULE_MAX_MATCHES));
  });

  it('clamps a lead time into range and rounds it', () => {
    const [a] = parseEventRules(JSON.stringify([{ matches: ['x1y'], title: 'T', leadDays: 99 }]));
    expect(a.leadDays).toBe(EVENT_LEAD_DAYS_MAX);
    const [b] = parseEventRules(JSON.stringify([{ matches: ['x1y'], title: 'T', leadDays: -4 }]));
    expect(b.leadDays).toBe(0);
    const [c] = parseEventRules(JSON.stringify([{ matches: ['x1y'], title: 'T', leadDays: 2.6 }]));
    expect(c.leadDays).toBe(3);
    const [d] = parseEventRules(JSON.stringify([{ matches: ['x1y'], title: 'T' }]));
    expect(d.leadDays).toBe(0);
  });

  it('survives an unreadable value rather than throwing', () => {
    expect(parseEventRules('not json')).toEqual([]);
    expect(parseEventRules('{}')).toEqual([]);
    expect(parseEventRules(null)).toEqual([]);
    expect(parseEventRules(undefined)).toEqual([]);
  });

  it('keeps a rule that only omits `enabled`, reading it as on', () => {
    const [r] = parseEventRules(JSON.stringify([{ id: 'r1', matches: ['flight'], title: 'Pack' }]));
    expect(r.enabled).toBe(true);
  });
});

describe('defaultEventRules', () => {
  // Shipped filled in rather than blank, the call defaultWeatherRules makes —
  // and every one of them has to survive its own parser.
  it('are all valid rules', () => {
    const rules = defaultEventRules();
    expect(rules.length).toBeGreaterThan(0);
    expect(parseEventRules(JSON.stringify(rules))).toEqual(rules);
    for (const r of rules) {
      for (const cue of r.matches) {
        expect(cue.length).toBeGreaterThanOrEqual(EVENT_MATCH_MIN_LENGTH);
      }
      expect(r.leadDays).toBeLessThanOrEqual(EVENT_LEAD_DAYS_MAX);
      expect(ruleMatchesTitle(r, `Morning ${r.matches[0]} thing`)).toBe(true);
    }
  });
});

describe('describeEventRule', () => {
  it('reads the rule back as a sentence', () => {
    expect(describeEventRule(rule({ leadDays: 0 }))).toBe('“flight” · same day');
    expect(describeEventRule(rule({ leadDays: 1 }))).toBe('“flight” · 1 day before');
    expect(describeEventRule(rule({ leadDays: 3 }))).toBe('“flight” · 3 days before');
  });

  it('says so when a rule has no cue yet', () => {
    expect(describeEventRule(rule({ matches: [] }))).toBe('“anything” · same day');
  });

  it('joins several keywords with "or"', () => {
    expect(describeEventRule(rule({ matches: ['flight'], leadDays: 0 }))).toBe('“flight” · same day');
    expect(describeEventRule(rule({ matches: ['flight', 'layover'] })))
      .toBe('“flight” or “layover” · same day');
    expect(describeEventRule(rule({ matches: ['flight', 'layover', 'airport'] })))
      .toBe('“flight”, “layover” or “airport” · same day');
  });
});

// ─── plural tolerance ────────────────────────────────────────────────────────

// The one widening of `ruleMatchesTitle`, and the case that motivated the
// whole feature: "dentists" typed into a rule against "Dentist" on the
// calendar used to be silence, with nothing anywhere saying why.
describe('ruleMatchesTitle and plurals', () => {
  it('fires a singular cue on a plural title', () => {
    expect(ruleMatchesTitle(rule({ matches: ['dentist'] }), 'Dentists at 4')).toBe(true);
  });

  it('fires a plural cue on a singular title', () => {
    expect(ruleMatchesTitle(rule({ matches: ['dentists'] }), 'Dentist checkup')).toBe(true);
  });

  it('handles the endings that are not a bare -s', () => {
    expect(ruleMatchesTitle(rule({ matches: ['class'] }), 'Pottery classes')).toBe(true);
    expect(ruleMatchesTitle(rule({ matches: ['berries'] }), 'Pick berry at the farm')).toBe(true);
    expect(ruleMatchesTitle(rule({ matches: ['box'] }), 'Boxes arrive')).toBe(true);
  });

  // pluralKeyVariants varies the last word only, which is what a multi-word
  // cue needs: "parent evening" pluralizes to "parent evenings", never
  // "parents evening".
  it('pluralizes the last word of a multi-word cue', () => {
    expect(ruleMatchesTitle(rule({ matches: ['parent evening'] }), 'Parent evenings')).toBe(true);
    expect(ruleMatchesTitle(rule({ matches: ['parent evening'] }), 'Parents evening')).toBe(false);
  });

  // The floor still holds: a stem shorter than the minimum cue is not a cue,
  // so "bus" must not become "bu" and match half the calendar.
  it('does not stem below the cue floor', () => {
    expect(ruleMatchesTitle(rule({ matches: ['bus'] }), 'Bu ride')).toBe(false);
    expect(ruleMatchesTitle(rule({ matches: ['bus'] }), 'Bus to the airport')).toBe(true);
  });

  // Plural tolerance is not fuzziness. A word that merely starts the same is
  // still not a match, which is what keeps the rule predictable.
  it('still refuses a word that only starts the same', () => {
    expect(ruleMatchesTitle(rule({ matches: ['gym'] }), 'Gymnastics recital')).toBe(false);
    expect(ruleMatchesTitle(rule({ matches: ['dentist'] }), 'Dentistry school talk')).toBe(false);
  });

  // The haystack was already flattened; the cue was not, so a cue typed with a
  // double space could never match anything.
  it('flattens whitespace in the cue as well as the title', () => {
    expect(ruleMatchesTitle(rule({ matches: ['parent  evening'] }), 'Parent evening')).toBe(true);
  });
});

// ─── summarizeRuleAgainstEvents ──────────────────────────────────────────────

describe('summarizeRuleAgainstEvents', () => {
  const now = new Date(localIso('2026-09-18T09:00'));

  it('counts every eligible event a cue matches, earliest first', () => {
    const events = [
      event({ id: 'b', title: 'Flight home', start: localIso('2026-09-25T10:00') }),
      event({ id: 'a', title: 'Flight to SFO', start: localIso('2026-09-20T14:00') }),
    ];
    const summary = summarizeRuleAgainstEvents(rule({ matches: ['flight'] }), events, now);
    expect(summary.matched.map(e => e.id)).toEqual(['a', 'b']);
    expect(summary.nearMisses).toEqual([]);
  });

  // The same gate matchedEventTasks applies, so the count reports on exactly
  // the events the rule could ever fire on.
  it('ignores events the rule could never fire on', () => {
    const events = [
      event({ title: 'Flight home', start: localIso('2026-09-18T08:00') }), // already started
      event({ title: 'Flight to SFO', status: 'canceled' }),
    ];
    expect(summarizeRuleAgainstEvents(rule({ matches: ['flight'] }), events, now).matched).toEqual([]);
  });

  // Deliberately not filtered by leadDays or the handled record: this answers
  // "does this cue find anything", not "is a task due today". Subtracting
  // already-written tasks would make a working rule read as a broken one the
  // day after it fired.
  it('ignores the lead time', () => {
    const summary = summarizeRuleAgainstEvents(
      rule({ matches: ['flight'], leadDays: 14 }), [event()], now,
    );
    expect(summary.matched).toHaveLength(1);
  });

  it('reports a one-edit near miss', () => {
    const events = [event({ title: 'Dentsit checkup' })];
    const summary = summarizeRuleAgainstEvents(rule({ matches: ['dentist'] }), events, now);
    expect(summary.matched).toEqual([]);
    expect(summary.nearMisses.map(n => n.word)).toEqual(['dentsit']);
  });

  // The case the whole-word rule refuses on purpose. It stays refused; this is
  // how somebody finds out about it rather than wondering.
  it('reports a prefix near miss, which is what whole-word matching refuses', () => {
    const events = [event({ title: 'Gymnastics recital' })];
    const summary = summarizeRuleAgainstEvents(rule({ matches: ['gym'] }), events, now);
    expect(summary.nearMisses.map(n => n.word)).toEqual(['gymnastics']);
  });

  // A plural is a match, not a near miss, so it must not be reported twice.
  it('does not report a match as a near miss', () => {
    const events = [event({ title: 'Dentists at 4' })];
    const summary = summarizeRuleAgainstEvents(rule({ matches: ['dentist'] }), events, now);
    expect(summary.matched).toHaveLength(1);
    expect(summary.nearMisses).toEqual([]);
  });

  // One edit is too much of a three-letter word: "ham"/"jam" are both real.
  it('will not call a short word a near miss on one edit alone', () => {
    const events = [event({ title: 'Jam session' })];
    expect(summarizeRuleAgainstEvents(rule({ matches: ['ham'] }), events, now).nearMisses).toEqual([]);
  });

  it('compares a multi-word cue against runs of the same length', () => {
    const events = [event({ title: 'Annual parent evenings meeting' })];
    const summary = summarizeRuleAgainstEvents(rule({ matches: ['parent evening'] }), events, now);
    expect(summary.matched).toHaveLength(1);
  });

  // A half-typed rule, and the blank one "New rule" creates, are not mistakes.
  it('reports nothing at all for a cue below the floor', () => {
    const summary = summarizeRuleAgainstEvents(rule({ matches: ['de'] }), [event()], now);
    expect(summary.cues).toEqual([]);
    expect(describeRuleMatches(summary)).toBeNull();
  });

  it('summarizes a disabled rule the same as an enabled one', () => {
    const events = [event({ title: 'Flight to SFO' })];
    const off = summarizeRuleAgainstEvents(rule({ matches: ['flight'], enabled: false }), events, now);
    expect(off.matched).toHaveLength(1);
  });
});

describe('describeRuleMatches', () => {
  const now = new Date(localIso('2026-09-18T09:00'));
  const summarize = (match: string, titles: string[]) => summarizeRuleAgainstEvents(
    rule({ matches: [match] }),
    titles.map((title, i) => event({ id: `e${i}`, title })),
    now,
  );

  it('counts in the singular and the plural', () => {
    expect(describeRuleMatches(summarize('flight', ['Flight to SFO'])))
      .toBe('1 upcoming event matches');
    expect(describeRuleMatches(summarize('flight', ['Flight to SFO', 'Flight home'])))
      .toBe('2 upcoming events match');
  });

  it('names the closest event when nothing matched', () => {
    expect(describeRuleMatches(summarize('dentist', ['Dentsit checkup'])))
      .toBe('No upcoming events match. Closest: “Dentsit checkup”');
  });

  it('says so plainly when there is nothing close either', () => {
    expect(describeRuleMatches(summarize('dentist', ['Standup'])))
      .toBe('No upcoming events match');
  });
});

// Plural tolerance is per keyword, so it composes with the OR rather than
// interacting with it. Worth pinning: the two features landed independently.
describe('plurals and multiple keywords together', () => {
  const now = new Date(localIso('2026-09-18T09:00'));

  it('pluralizes each keyword independently', () => {
    const r = rule({ matches: ['flight', 'dentist'] });
    expect(ruleMatchesTitle(r, 'Flights to SFO')).toBe(true);
    expect(ruleMatchesTitle(r, 'Dentists at 4')).toBe(true);
    expect(ruleMatchesTitle(r, 'Standup')).toBe(false);
  });

  it('ignores a keyword below the floor without discarding the others', () => {
    const r = rule({ matches: ['at', 'dentist'] });
    expect(ruleMatchesTitle(r, 'Dentists at 4')).toBe(true);
    expect(ruleMatchesTitle(r, 'At the park')).toBe(false);
  });

  it('counts an event once even when two keywords both hit it', () => {
    const events = [event({ title: 'Flight and dentist somehow' })];
    const summary = summarizeRuleAgainstEvents(
      rule({ matches: ['flight', 'dentist'] }), events, now,
    );
    expect(summary.matched).toHaveLength(1);
  });

  it('reports a near miss against whichever keyword came closest', () => {
    const events = [event({ title: 'Gymnastics recital' })];
    const summary = summarizeRuleAgainstEvents(
      rule({ matches: ['flight', 'gym'] }), events, now,
    );
    expect(summary.matched).toEqual([]);
    expect(summary.nearMisses.map(n => n.word)).toEqual(['gymnastics']);
  });

  it('says nothing at all when no keyword is long enough to be a cue', () => {
    const summary = summarizeRuleAgainstEvents(rule({ matches: ['de', ''] }), [event()], now);
    expect(summary.cues).toEqual([]);
    expect(describeRuleMatches(summary)).toBeNull();
  });
});

describe('rules tied to leaving (beforeLeaving)', () => {
  const tied = (over: Record<string, unknown> = {}) => parseEventRules(JSON.stringify([
    { id: 'a', matches: ['Optometrist'], title: 'Bring glasses', leadDays: 5, enabled: true, beforeLeaving: true, ...over },
  ]))[0];

  it('round-trips beforeLeaving and drops the lead', () => {
    const r = tied();
    expect(r.beforeLeaving).toBe(true);
    expect(r.leadDays).toBe(0);
    expect(describeEventRule(r)).toBe('“Optometrist” · before leaving');
  });

  it('writes nothing for a rule that is not tied, and drops it on a follow-up', () => {
    expect('beforeLeaving' in tied({ beforeLeaving: false })).toBe(false);
    expect(tied({ afterEvent: true }).beforeLeaving).toBeUndefined();
    expect(tied({ beforeLeaving: false }).leadDays).toBe(5);
  });
});

describe('follow-up rules (afterEvent)', () => {
  const visit = (over: Partial<BusyEvent> = {}) => event({
    id: 'visit1',
    title: 'Spring Health Appointment',
    start: localIso('2026-10-05T11:00'),
    end: localIso('2026-10-05T11:55'),
    ...over,
  });
  const followUp = (over: Partial<EventTaskRule> = {}) => rule({
    id: 'fu', matches: ['Spring Health Appointment'], title: 'Schedule next appointment',
    afterEvent: true, ...over,
  });
  const after = new Date('2026-10-05T13:00');

  it('writes nothing before the event ends, and nothing while it is under way', () => {
    expect(matchedFollowUpTasks([followUp()], [visit()], new Date('2026-10-05T09:00'), {})).toEqual([]);
    expect(matchedFollowUpTasks([followUp()], [visit()], new Date('2026-10-05T11:30'), {})).toEqual([]);
  });

  it('writes the task once the event is over', () => {
    const out = matchedFollowUpTasks([followUp()], [visit()], after, {});
    expect(out).toHaveLength(1);
    expect(out[0].sourceId).toBe(eventTaskSourceId(eventOccurrenceKey(visit()), 'fu'));
  });

  it('is never produced by the ahead-of-event matcher', () => {
    expect(matchedEventTasks([followUp()], [visit()], new Date('2026-10-05T09:00'), {})).toEqual([]);
    expect(matchedEventTasks([followUp()], [visit()], after, {})).toEqual([]);
  });

  it('stops reaching back once the lookback has passed', () => {
    const late = new Date(Date.parse(visit().end) + (FOLLOW_UP_LOOKBACK_DAYS + 1) * 24 * 60 * 60 * 1000);
    expect(matchedFollowUpTasks([followUp()], [visit()], late, {})).toEqual([]);
  });

  it('skips an occurrence already handled', () => {
    const sourceId = eventTaskSourceId(eventOccurrenceKey(visit()), 'fu');
    expect(matchedFollowUpTasks([followUp()], [visit()], after, { [sourceId]: followUpHandledUntil(visit()) })).toEqual([]);
  });

  it('keeps its handled entry alive past the end of the event, so a deleted task is not written again', () => {
    const out = matchedFollowUpTasks([followUp()], [visit()], after, {});
    const handled = { [out[0].sourceId]: out[0].endsAt };
    expect(pruneHandledEventTasks(handled, after)).toEqual(handled);
    expect(matchedFollowUpTasks([followUp()], [visit()], after, pruneHandledEventTasks(handled, after))).toEqual([]);
  });

  describe('skipIfUpcoming', () => {
    const next = visit({ id: 'visit2', start: localIso('2026-10-20T11:00'), end: localIso('2026-10-20T11:55') });

    it('writes nothing while another matching event is ahead', () => {
      expect(matchedFollowUpTasks([followUp({ skipIfUpcoming: true })], [visit(), next], after, {})).toEqual([]);
    });

    it('still writes when the rule does not ask to skip', () => {
      expect(matchedFollowUpTasks([followUp()], [visit(), next], after, {})).toHaveLength(1);
    });

    it('writes once the booked event is gone', () => {
      expect(matchedFollowUpTasks([followUp({ skipIfUpcoming: true })], [visit()], after, {})).toHaveLength(1);
    });

    it('is not held back by a cancelled event or by an event that does not match', () => {
      const cancelled = { ...next, status: 'canceled' };
      const other = event({ id: 'dentist', title: 'Dentist', start: localIso('2026-10-20T09:00'), end: localIso('2026-10-20T10:00') });
      expect(matchedFollowUpTasks([followUp({ skipIfUpcoming: true })], [visit(), cancelled, other], after, {})).toHaveLength(1);
    });

    it('does not record a skip as handled, so a later cancellation still gets its task', () => {
      // Pure function: nothing it returns marks the skipped visit, so the next
      // sweep with the booked event gone writes it.
      expect(matchedFollowUpTasks([followUp({ skipIfUpcoming: true })], [visit(), next], after, {})).toEqual([]);
      expect(matchedFollowUpTasks([followUp({ skipIfUpcoming: true })], [visit()], after, {})).toHaveLength(1);
    });

    it('asks about only the latest finished visit, so one stretch of visits makes one task', () => {
      const earlier = visit({ id: 'visit0', start: localIso('2026-10-03T11:00'), end: localIso('2026-10-03T11:55') });
      const out = matchedFollowUpTasks([followUp({ skipIfUpcoming: true })], [earlier, visit()], after, {});
      expect(out).toHaveLength(1);
      expect(out[0].event.id).toBe('visit1');
    });
  });

  it('is ignored for a disabled rule', () => {
    expect(matchedFollowUpTasks([followUp({ enabled: false })], [visit()], after, {})).toEqual([]);
  });
});

describe('follow-up rule storage and wording', () => {
  it('round-trips afterEvent and skipIfUpcoming, and drops the lead', () => {
    const [r] = parseEventRules(JSON.stringify([
      { id: 'a', matches: ['x y z'], title: 'T', leadDays: 5, enabled: true, afterEvent: true, skipIfUpcoming: true },
    ]));
    expect(r.afterEvent).toBe(true);
    expect(r.skipIfUpcoming).toBe(true);
    expect(r.leadDays).toBe(0);
  });

  it('leaves a rule saved before these existed untouched', () => {
    const [r] = parseEventRules(JSON.stringify([{ id: 'a', matches: ['flight'], title: 'T', leadDays: 2, enabled: true }]));
    expect(r).not.toHaveProperty('afterEvent');
    expect(r).not.toHaveProperty('skipIfUpcoming');
    expect(r.leadDays).toBe(2);
  });

  it('ignores skipIfUpcoming on a rule that fires ahead of its event', () => {
    const [r] = parseEventRules(JSON.stringify([{ id: 'a', matches: ['flight'], title: 'T', leadDays: 1, skipIfUpcoming: true }]));
    expect(r).not.toHaveProperty('skipIfUpcoming');
  });

  it('describes the timing', () => {
    expect(describeEventRule(rule({ afterEvent: true }))).toBe('“flight” · after it ends');
    expect(describeEventRule(rule({ afterEvent: true, skipIfUpcoming: true })))
      .toBe('“flight” · after it ends, unless another is booked');
  });

  it('reads the wide window only while an enabled follow-up rule needs it', () => {
    expect(needsFollowUpWindow(true, [rule({ afterEvent: true })])).toBe(true);
    expect(needsFollowUpWindow(false, [rule({ afterEvent: true })])).toBe(false);
    expect(needsFollowUpWindow(true, [rule({ afterEvent: true, enabled: false })])).toBe(false);
    expect(needsFollowUpWindow(true, [rule()])).toBe(false);
  });
});

// Their tasks' ids are derived from the rule's, so a default minted fresh on
// each device (or each launch) wrote one copy of the same task per device.
describe('defaultEventRules ids', () => {
  it('names each default rule the same way every time', () => {
    const ids = defaultEventRules().map(r => r.id);
    expect(defaultEventRules().map(r => r.id)).toEqual(ids);
    expect(new Set(ids).size).toBe(ids.length);
  });
});


// The local id is this device's alone, so an occurrence keyed by it was a
// different task on each phone. The server id is shared; the old key still
// counts, so a task written before the change isn't written again.
describe('occurrence keys across devices', () => {
  const now = new Date(localIso('2026-09-20T09:00'));

  it('keys an event by the calendar server id where there is one', () => {
    const phone = event({ id: 'local-phone', externalId: 'server-1' });
    const mac = event({ id: 'local-mac', externalId: 'server-1' });
    expect(eventOccurrenceKey(phone)).toBe(eventOccurrenceKey(mac));
    expect(matchedEventTasks([rule()], [phone], now, {})[0].sourceId)
      .toBe(matchedEventTasks([rule()], [mac], now, {})[0].sourceId);
  });

  it('falls back to the local id when the server has not named the event', () => {
    expect(eventOccurrenceKey(event({ id: 'evt1' }))).toBe(`evt1|${localIso('2026-09-20T14:00')}`);
  });

  it('treats an occurrence handled under its old local-id key as handled', () => {
    const e = event({ id: 'evt1', externalId: 'server-1' });
    const oldKey = `evt1|${e.start}`;
    const handled = { [eventTaskSourceId(oldKey, 'r1')]: e.end };
    expect(matchedEventTasks([rule()], [e], now, handled)).toEqual([]);
  });

  it('still finds the event for a task written under the old key', () => {
    const e = event({ id: 'evt1', externalId: 'server-1' });
    const task = { generatedKind: 'eventTask' as const, generatedSourceId: eventTaskSourceId(`evt1|${e.start}`, 'r1') };
    expect(eventTaskEventOf(task, [e])).toBe(e);
  });
});

// A task keyed by one phone's EventKit id was written again by the other phone
// under its own id.
describe('eventsWithSharedKeys', () => {
  const named = { id: 'local-1', externalId: 'srv-1' };
  const unnamed = { id: 'local-2', externalId: null };

  it('holds back an event the server has not named while others are named', () => {
    expect(eventsWithSharedKeys([named, unnamed])).toEqual([named]);
  });

  it('keeps every event when none is named, since waiting would never end', () => {
    const none = [unnamed, { id: 'local-3', externalId: undefined }];
    expect(eventsWithSharedKeys(none)).toEqual(none);
  });
});

describe('matchedHere', () => {
  it('is true only for an occurrence this device recorded matching', () => {
    const handled = { 'e-1|2026-10-05T14:00:00.000Z': '2026-10-05T15:00:00.000Z' };
    expect(matchedHere('e-1|2026-10-05T14:00:00.000Z', handled)).toBe(true);
    expect(matchedHere('e-2|2026-10-05T14:00:00.000Z', handled)).toBe(false);
    // Not fooled by a key that names an Object.prototype member.
    expect(matchedHere('toString', {})).toBe(false);
  });
});
