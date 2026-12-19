import { alertRelativeOffset, describeEventRepeat, describeEventRepeatShort, eventRepeatPresetKey, EVENT_REPEAT_PRESETS, eventMarkerText, parseClockRange, parseLengthClause, parseAlertClause, parseArriveClause, parseAvailabilityClause, parseCalendarClause, parseNotesClause, parseOriginClause, mentionSpansKeptInTitle, parseQuickEvent, parseTravelClause } from '../utils/quickEvent';
import { findAmbiguousMention } from '../utils/parseTaskInput';

jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: {
    getState: () => ({ dayResetTime: '00:00', weekStartsOn: 0 }),
  },
}));

// Friday Sep 25 2026, 2:25pm.
const now = new Date(2026, 8, 25, 14, 25);
const today = new Date(2026, 8, 25, 0);
const people = [
  { id: 'p1', name: 'Gideon Reyes', nickname: '' },
  { id: 'p2', name: 'Tessa', nickname: '' },
];
const names: Record<string, string> = { p1: 'Gideon', p2: 'Tessa' };
const opts = { people, nameOf: (id: string) => names[id] ?? null, now, today, wallClock: now };

describe('parseQuickEvent', () => {
  // An event opened for editing keeps its title as written: "Dinner at 7 for
  // Sam's birthday" is a name, not an instruction to move it to 7pm.
  it('reads a plain line as nothing but a title', () => {
    const draft = parseQuickEvent('Dinner at Luigi tomorrow 7pm for 2h', { ...opts, plain: true });
    expect(draft.title).toBe('Dinner at Luigi tomorrow 7pm for 2h');
    expect(draft.scheduled).toBe(false);
    expect(draft.location).toBeNull();
  });

  it('reads a day, a clock time and a person', () => {
    const draft = parseQuickEvent('lunch w/ @gideon sat 12pm', opts);
    expect(draft.title).toBe('lunch w/ Gideon');
    expect(draft.start).toEqual(new Date(2026, 8, 26, 12, 0));
    expect(draft.end).toEqual(new Date(2026, 8, 26, 13, 0));
    expect(draft.personIds).toEqual(['p1']);
    expect(draft.scheduled).toBe(true);
  });

  // Friday Sep 25 2026, 2:25pm: 9am has gone by, so it is Saturday's.
  it('puts a bare clock time that already passed on tomorrow', () => {
    expect(parseQuickEvent('Frankie italki 9am', opts).start).toEqual(new Date(2026, 8, 26, 9, 0));
    expect(parseQuickEvent('Frankie italki at 9am', opts).start).toEqual(new Date(2026, 8, 26, 9, 0));
    expect(parseQuickEvent('Frankie italki 9am for 2h', opts).end).toEqual(new Date(2026, 8, 26, 11, 0));
  });

  it('keeps a bare clock time that is still ahead on today', () => {
    expect(parseQuickEvent('Frankie italki 5pm', opts).start).toEqual(new Date(2026, 8, 25, 17, 0));
  });

  it('keeps a past time when the line names the day', () => {
    expect(parseQuickEvent('Frankie italki today 9am', opts).start).toEqual(new Date(2026, 8, 25, 9, 0));
  });

  it('puts a bare clock range that already passed on tomorrow', () => {
    expect(parseQuickEvent('Frankie italki 9-10am', opts).start).toEqual(new Date(2026, 8, 26, 9, 0));
  });

  // The sheet already has Sunday Sep 27: a bare time belongs to it, passed or not.
  it('puts a bare clock time on the day already chosen', () => {
    const chosenDay = new Date(2026, 8, 27, 18, 0);
    expect(parseQuickEvent('Frankie italki 9:30am', { ...opts, chosenDay }).start).toEqual(new Date(2026, 8, 27, 9, 30));
    expect(parseQuickEvent('Frankie italki 9-10am', { ...opts, chosenDay }).start).toEqual(new Date(2026, 8, 27, 9, 0));
    expect(parseQuickEvent('Frankie italki 9am', { ...opts, chosenDay: now }).start).toEqual(new Date(2026, 8, 25, 9, 0));
  });

  it('lets a day named in the line win over the chosen day', () => {
    const chosenDay = new Date(2026, 8, 27, 18, 0);
    expect(parseQuickEvent('Frankie italki sat 9am', { ...opts, chosenDay }).start).toEqual(new Date(2026, 8, 26, 9, 0));
  });

  it('names everybody mentioned', () => {
    const draft = parseQuickEvent('beach with @gideon and @tessa tomorrow', opts);
    expect(draft.title).toBe('beach with Gideon and Tessa');
    expect(draft.personIds).toEqual(['p1', 'p2']);
  });

  describe('"with" and "w/"', () => {
    it.each(['Big walk with Tessa', 'Big walk w/ Tessa', 'Big walk w/Tessa', 'Big WITH Tessa'])('links the person named in "%s"', line => {
      const draft = parseQuickEvent(line, opts);
      expect(draft.personIds).toEqual(['p2']);
      expect(draft.title).toBe(line);
    });

    it('matches a first name against a full name and reads past the schedule phrase', () => {
      const draft = parseQuickEvent('lunch with Gideon tomorrow 12pm', opts);
      expect(draft.personIds).toEqual(['p1']);
      expect(draft.scheduled).toBe(true);
    });

    it('links everybody named, once, alongside an @mention', () => {
      expect(parseQuickEvent('beach with Gideon and Tessa', opts).personIds).toEqual(['p1', 'p2']);
      expect(parseQuickEvent('beach with @tessa and Tessa', opts).personIds).toEqual(['p2']);
    });

    it('still finds the name when a place follows', () => {
      expect(parseQuickEvent("dinner at Joe's with Tessa", opts).personIds).toEqual(['p2']);
    });

    it('links nobody without the word, before it, or for an unknown name', () => {
      expect(parseQuickEvent('Tessa birthday dinner', opts).personIds).toEqual([]);
      expect(parseQuickEvent('Tessa party with the team', opts).personIds).toEqual([]);
      expect(parseQuickEvent('walk with Bylila', opts).personIds).toEqual([]);
      expect(parseQuickEvent('go without Tessa', opts).personIds).toEqual([]);
    });

    it('refuses an ambiguous name', () => {
      const twoSams = [...people, { id: 'p3', name: 'Sam Ortiz', nickname: '' }, { id: 'p4', name: 'Sam Lee', nickname: '' }];
      expect(parseQuickEvent('lunch with Sam', { ...opts, people: twoSams }).personIds).toEqual([]);
      expect(parseQuickEvent('lunch with Sam Lee', { ...opts, people: twoSams }).personIds).toEqual(['p4']);
    });

    it('leaves an opened event\'s own title unlinked', () => {
      expect(parseQuickEvent('Big walk with Tessa', { ...opts, plain: true }).personIds).toEqual([]);
    });
  });

  it('uses a representative hour for a day-part word', () => {
    const draft = parseQuickEvent('dinner tomorrow evening', opts);
    expect(draft.start.getHours()).toBe(19);
    expect(draft.start.getDate()).toBe(26);
  });

  it('falls back to 9:00 on a day with no time', () => {
    const draft = parseQuickEvent('dentist monday', opts);
    expect(draft.start).toEqual(new Date(2026, 8, 28, 9, 0));
  });

  it('falls back to the next whole hour today when nothing is read', () => {
    const draft = parseQuickEvent('coffee', opts);
    expect(draft.title).toBe('coffee');
    expect(draft.start).toEqual(new Date(2026, 8, 25, 15, 0));
    expect(draft.scheduled).toBe(false);
  });

  describe('an @name in the title', () => {
    it('is dropped from the title when it only says who is there, and still links them', () => {
      const draft = parseQuickEvent('Watch TV @gideon', opts);
      expect(draft.title).toBe('Watch TV');
      expect(draft.personIds).toEqual(['p1']);
      expect(parseQuickEvent('Watch TV @gideon sat 12pm', opts).title).toBe('Watch TV');
    });

    it.each([
      ['dinner for @gideon', 'dinner for Gideon'],
      ['drive to @gideon', 'drive to Gideon'],
      ['lunch with @gideon', 'lunch with Gideon'],
      ['lunch w/@gideon', 'lunch w/Gideon'],
      ["@gideon's birthday", "Gideon's birthday"],
      ['beach with @gideon, @tessa', 'beach with Gideon, Tessa'],
    ])('stays in "%s"', (line, title) => {
      expect(parseQuickEvent(line, opts).title).toBe(title);
    });

    it("links the person named in \"@gideon's\"", () => {
      expect(parseQuickEvent("@gideon's birthday", opts).personIds).toEqual(['p1']);
    });

    it("keeps a name followed by 's", () => {
      const body = "@eye q's birthday";
      expect(mentionSpansKeptInTitle(body, [[0, 6]]).size).toBe(1);
      expect(mentionSpansKeptInTitle('Watch TV @eye q', [[9, 15]]).size).toBe(0);
    });

    it('drops a name that is not joined to a lead-in', () => {
      expect(parseQuickEvent('Watch TV @gideon and @tessa', opts).title).toBe('Watch TV and');
      expect(parseQuickEvent('Watch TV @gideon and @tessa', opts).personIds).toEqual(['p1', 'p2']);
    });

    it('keeps the name when dropping it would leave no title', () => {
      expect(parseQuickEvent('@gideon', opts).title).toBe('Gideon');
    });
  });

  it('leaves an unknown @token as typed and links nobody', () => {
    const draft = parseQuickEvent('call @zed', opts);
    expect(draft.title).toBe('call @zed');
    expect(draft.personIds).toEqual([]);
  });
});

describe('parseQuickEvent, for the quick-add sheet', () => {
  it('reports the schedule phrase and the line without it', () => {
    const draft = parseQuickEvent('lunch w/ @gideon sat 12pm', opts);
    expect(draft.phrase).toEqual({ start: 17, text: 'sat 12pm', lineWithout: 'lunch w/ @gideon' });
    expect(draft.mentionSpans).toEqual([[9, 16]]);
  });

  it('keeps an ignored phrase as part of the title', () => {
    const draft = parseQuickEvent('lunch sat 12pm', { ...opts, ignoreSchedule: true });
    expect(draft.title).toBe('lunch sat 12pm');
    expect(draft.phrase).toBeNull();
    expect(draft.scheduled).toBe(false);
    expect(draft.start).toEqual(new Date(2026, 8, 25, 15, 0));
  });

  it('links a pick made for an ambiguous @name', () => {
    const twoSams = [
      { id: 's1', name: 'Sam Ortiz', nickname: '' },
      { id: 's2', name: 'Sam Park', nickname: '' },
    ];
    const line = 'coffee with @sam';
    const ambiguous = findAmbiguousMention(line, twoSams);
    expect(ambiguous).not.toBeNull();
    const plain = parseQuickEvent(line, { ...opts, people: twoSams, nameOf: () => 'Sam' });
    expect(plain.personIds).toEqual([]);
    const picked = parseQuickEvent(line, {
      ...opts, people: twoSams, nameOf: () => 'Sam',
      mentionOverrides: { [ambiguous!.token]: 's2' },
    });
    expect(picked.personIds).toEqual(['s2']);
    expect(picked.title).toBe('coffee with Sam');
  });
});

describe('parseQuickEvent, location and alert clauses', () => {
  it('keeps the place out of the title when it follows a mention', () => {
    const draft = parseQuickEvent('Movie with @gideon at home', opts);
    expect(draft.title).toBe('Movie with Gideon');
    expect(draft.location).toBe('home');
  });

  it('reads a place and an alert after the schedule phrase', () => {
    const line = "lunch w/ @gideon fri 12p at Joe's alert 30m";
    const draft = parseQuickEvent(line, opts);
    expect(draft.title).toBe('lunch w/ Gideon');
    expect(draft.location).toBe("Joe's");
    expect(draft.alertMinutes).toBe(30);
    expect(draft.start).toEqual(new Date(2026, 9, 2, 12, 0));
    expect(draft.personIds).toEqual(['p1']);
    expect(draft.clauseSpans.map(([a, b]) => line.slice(a, b))).toEqual(["at Joe's", 'alert 30m']);
  });

  it('keeps the clauses when the schedule phrase is taken out of the line', () => {
    const draft = parseQuickEvent("lunch fri 12p at Joe's alert 30m", opts);
    expect(draft.phrase?.lineWithout).toBe("lunch at Joe's alert 30m");
  });

  it('reads a place with no schedule phrase', () => {
    const draft = parseQuickEvent('coffee at Blue Bottle', opts);
    expect(draft.title).toBe('coffee');
    expect(draft.location).toBe('Blue Bottle');
    expect(draft.scheduled).toBe(false);
  });

  it('does not take a time for a place', () => {
    const draft = parseQuickEvent('dentist at 3pm', opts);
    expect(draft.location).toBeNull();
    expect(draft.start).toEqual(new Date(2026, 8, 25, 15, 0));
    expect(draft.title).toBe('dentist');
  });

  it('does not read "at some point" as a place', () => {
    const draft = parseQuickEvent('Hang out with Cian at some point', opts);
    expect(draft.location).toBeNull();
    expect(draft.locationSpan).toBeNull();
  });

  it('leaves a place followed by a time in the title', () => {
    const draft = parseQuickEvent("lunch at Joe's fri 12p", opts);
    expect(draft.location).toBeNull();
    expect(draft.title).toBe("lunch at Joe's");
    expect(draft.start).toEqual(new Date(2026, 9, 2, 12, 0));
  });

  it('reports no alert when none is typed, and null for "alert none"', () => {
    expect(parseQuickEvent('coffee', opts).alertMinutes).toBeUndefined();
    expect(parseQuickEvent('coffee alert none', opts).alertMinutes).toBeNull();
  });

  it('keeps the word alert in a title when it is not a clause', () => {
    const draft = parseQuickEvent('alert the neighbors', opts);
    expect(draft.title).toBe('alert the neighbors');
    expect(draft.alertMinutes).toBeUndefined();
  });
});

describe('parseAlertClause', () => {
  it.each([
    ['x alert 30m', 30],
    ['x alert 30 min', 30],
    ['x alert 1h', 60],
    ['x alert 2 hours', 120],
    ['x alert 1d', 1440],
    ['x alert 2 days', 2880],
    ['x alert 15', 15],
    ['x alert 0', 0],
    ['x alert none', null],
    ['x alert off', null],
  ])('reads %s', (line, minutes) => {
    expect(parseAlertClause(line)?.minutes).toBe(minutes);
  });

  it('only reads a suffix', () => {
    expect(parseAlertClause('alert 30m dinner')).toBeNull();
  });
});

describe('parseQuickEvent, repeats', () => {
  it('reads "every monday" as a weekly rule starting next Monday', () => {
    const draft = parseQuickEvent('standup every monday 9am', opts);
    expect(draft.repeat).toEqual({ frequency: 'weekly', interval: 1, daysOfTheWeek: [{ dayOfTheWeek: 2 }] });
    expect(draft.start).toEqual(new Date(2026, 8, 28, 9, 0));
  });

  it('reads an interval and several weekdays', () => {
    const draft = parseQuickEvent('gym every 2 weeks', opts);
    expect(draft.repeat).toEqual({ frequency: 'weekly', interval: 2 });
  });

  it('reads "daily"', () => {
    expect(parseQuickEvent('walk daily 7am', opts).repeat).toEqual({ frequency: 'daily', interval: 1 });
  });

  it('has no repeat for a one-off day', () => {
    expect(parseQuickEvent('dentist monday', opts).repeat).toBeNull();
  });

  it('has none for a task-only repeat: every few hours, or counted from completion', () => {
    expect(parseQuickEvent('stretch every 3 hours', opts).repeat).toBeNull();
    expect(parseQuickEvent('water plants 3 days after completion', opts).repeat).toBeNull();
  });

  it('keeps the repeat when the phrase is followed by a place and an alert', () => {
    const draft = parseQuickEvent("standup every monday 9am at Zoom alert 10m", opts);
    expect(draft.repeat?.frequency).toBe('weekly');
    expect(draft.location).toBe('Zoom');
    expect(draft.alertMinutes).toBe(10);
  });
});

describe('describeEventRepeat', () => {
  it.each([
    [{ frequency: 'daily', interval: 1 }, 'Repeats every day'],
    [{ frequency: 'weekly', interval: 2 }, 'Repeats every 2 weeks'],
    [{ frequency: 'weekly', interval: 1, daysOfTheWeek: [{ dayOfTheWeek: 2 }, { dayOfTheWeek: 4 }] }, 'Repeats every week on Mon, Wed'],
    [{ frequency: 'monthly', interval: 1 }, 'Repeats every month'],
    [{ frequency: 'yearly', interval: 1 }, 'Repeats every year'],
  ] as const)('%j', (rule, text) => {
    expect(describeEventRepeat(rule as never)).toBe(text);
  });
});

describe('alertRelativeOffset', () => {
  it('counts back from the start of a timed event', () => {
    expect(alertRelativeOffset(30, false)).toBe(-30);
    expect(alertRelativeOffset(0, false)).toBe(0);
  });

  it('counts back from 9:00 on an all-day event', () => {
    expect(alertRelativeOffset(0, true)).toBe(540);
    expect(alertRelativeOffset(60, true)).toBe(480);
  });
});

describe('eventMarkerText', () => {
  it('returns the rest of a line that starts with "event:"', () => {
    expect(eventMarkerText('event: lunch w/ @gideon sat 12pm')).toBe('lunch w/ @gideon sat 12pm');
    expect(eventMarkerText('  Event:dinner')).toBe('dinner');
  });

  it('leaves ordinary titles alone', () => {
    expect(eventMarkerText('event planning')).toBeNull();
    expect(eventMarkerText('book the event: venue')).toBeNull();
  });
});

describe('parseQuickEvent, length', () => {
  it('reads "for 90m" as the length, after the time', () => {
    const draft = parseQuickEvent('lunch sat 12pm for 90m', opts);
    expect(draft.title).toBe('lunch');
    expect(draft.start).toEqual(new Date(2026, 8, 26, 12, 0));
    expect(draft.durationMinutes).toBe(90);
    expect(draft.end).toEqual(new Date(2026, 8, 26, 13, 30));
    // The length moves to the chip with the date, so its words leave the line.
    expect(draft.phrase?.lineWithout).toBe('lunch');
  });

  it('reads a clock range as the start and the end', () => {
    const draft = parseQuickEvent('lunch sat 12-1:30pm', opts);
    expect(draft.title).toBe('lunch');
    expect(draft.start).toEqual(new Date(2026, 8, 26, 12, 0));
    expect(draft.end).toEqual(new Date(2026, 8, 26, 13, 30));
    expect(draft.phrase?.text).toBe('sat 12-1:30pm');
    expect(draft.phrase?.lineWithout).toBe('lunch');
  });

  it('reads a range with no day as today', () => {
    const draft = parseQuickEvent('call from 4 to 5pm', opts);
    expect(draft.title).toBe('call');
    expect(draft.start).toEqual(new Date(2026, 8, 25, 16, 0));
    expect(draft.durationMinutes).toBe(60);
    expect(draft.timed).toBe(true);
  });

  it('reads "between 12 and 1:30pm" as a span, not a deadline', () => {
    // At 2:25pm, so this one lands on the 25th; a day in front ("sat between")
    // is task grammar's to read, and a clock range ("sat 12-1:30pm") is the
    // form that takes one.
    const draft = parseQuickEvent('lunch between 4 and 5:30pm', opts);
    expect(draft.title).toBe('lunch');
    expect(draft.start).toEqual(new Date(2026, 8, 25, 16, 0));
    expect(draft.durationMinutes).toBe(90);
  });

  it('runs a late range past midnight', () => {
    const draft = parseQuickEvent('party sat 11pm-1am', opts);
    expect(draft.start).toEqual(new Date(2026, 8, 26, 23, 0));
    expect(draft.end).toEqual(new Date(2026, 8, 27, 1, 0));
  });

  it('keeps the one-hour default with no length typed', () => {
    const draft = parseQuickEvent('dentist monday 3pm', opts);
    expect(draft.durationMinutes).toBeNull();
    expect(draft.end).toEqual(new Date(2026, 8, 28, 16, 0));
  });

  it('leaves a bare number range in the title', () => {
    const draft = parseQuickEvent('read chapters 3-5', opts);
    expect(draft.title).toBe('read chapters 3-5');
    expect(draft.timed).toBe(false);
  });

  it('reads the trailing clauses in any order', () => {
    const line = "lunch sat 12pm alert 10m for 90m at Joe's";
    const draft = parseQuickEvent(line, opts);
    expect(draft.title).toBe('lunch');
    expect(draft.location).toBe("Joe's");
    expect(draft.alertMinutes).toBe(10);
    expect(draft.durationMinutes).toBe(90);
    expect(line.slice(...draft.locationSpan!)).toBe("at Joe's");
    expect(line.slice(...draft.alertSpan!)).toBe('alert 10m');
    expect(line.slice(...draft.durationSpan!)).toBe('for 90m');
    expect(draft.phrase?.lineWithout).toBe("lunch alert 10m at Joe's");
  });

  it('says whether a time of day was read', () => {
    expect(parseQuickEvent('lunch fri', opts).timed).toBe(false);
    expect(parseQuickEvent('lunch fri 1pm', opts).timed).toBe(true);
    expect(parseQuickEvent('dinner tomorrow evening', opts).timed).toBe(true);
  });
});

describe('parseClockRange', () => {
  it.each([
    ['x 12-1:30pm', { h: 12, m: 0 }, { h: 13, m: 30 }],
    ['x 6-8pm', { h: 18, m: 0 }, { h: 20, m: 0 }],
    ['x 11-1pm', { h: 11, m: 0 }, { h: 13, m: 0 }],
    ['x 9am-5pm', { h: 9, m: 0 }, { h: 17, m: 0 }],
    ['x 9:30-11', { h: 9, m: 30 }, { h: 11, m: 0 }],
    ['x 2:00-3:00', { h: 14, m: 0 }, { h: 15, m: 0 }],
    ['x 14:00–15:30', { h: 14, m: 0 }, { h: 15, m: 30 }],
  ])('reads %s', (line, from, to) => {
    expect(parseClockRange(line)).toMatchObject({ from, to });
  });

  it('refuses a range with no colon or am/pm, and an impossible time', () => {
    expect(parseClockRange('pages 3-5')).toBeNull();
    expect(parseClockRange('x 25:00-26:00')).toBeNull();
  });
});

describe('parseLengthClause', () => {
  it('reads minutes and hours as a suffix only', () => {
    expect(parseLengthClause('x for 45 min')?.minutes).toBe(45);
    expect(parseLengthClause('x for 1.5 hours')?.minutes).toBe(90);
    expect(parseLengthClause('for 2h of rest')).toBeNull();
    expect(parseLengthClause('x for 30 hours')).toBeNull();
    expect(parseLengthClause('lunch with Sam for an hour')?.minutes).toBe(60);
    expect(parseLengthClause('lunch with Sam for two hours')).toEqual({ start: 14, minutes: 120 });
    expect(parseLengthClause('call for half an hour')?.minutes).toBe(30);
  });
});

describe('repeat chip helpers', () => {
  it('names a plain rule by its frequency', () => {
    expect(describeEventRepeatShort({ frequency: 'weekly', interval: 1 })).toBe('Weekly');
    expect(eventRepeatPresetKey({ frequency: 'monthly', interval: 1 })).toBe('monthly');
  });

  it('spells out a rule that is more than a preset', () => {
    const rule = { frequency: 'weekly', interval: 2, daysOfTheWeek: [{ dayOfTheWeek: 2 }, { dayOfTheWeek: 4 }] } as const;
    expect(describeEventRepeatShort(rule as never)).toBe('Every 2 weeks on Mon, Wed');
    expect(eventRepeatPresetKey(rule as never)).toBeNull();
  });

  it('does not call a rule with an end a preset', () => {
    expect(eventRepeatPresetKey({ frequency: 'daily', interval: 1, occurrence: 5 })).toBeNull();
    expect(eventRepeatPresetKey(null)).toBeNull();
  });

  it('keeps every preset keyed by its own frequency', () => {
    for (const p of EVENT_REPEAT_PRESETS) expect(eventRepeatPresetKey(p.rule)).toBe(p.key);
  });
});

describe('parseQuickEvent, trip, calendar and availability clauses', () => {
  const trip = {
    ...opts,
    travel: true,
    availability: true,
    originPlaces: [{ id: 'home1', name: 'Home' }, { id: 'gym1', name: "Mom's House" }],
    calendars: [{ id: 'c-work', title: 'Work' }, { id: 'c-side', title: 'Side Work' }],
  };

  it('sets a whole event from one line', () => {
    const line = "Open mic fri 7pm at 225 Greenwood Ave walking 10 min early from home in Work calendar show as free alert 30m for 2h";
    const draft = parseQuickEvent(line, trip);
    expect(draft.title).toBe('Open mic');
    expect(draft.location).toBe('225 Greenwood Ave');
    expect(draft.travelMode).toBe('walking');
    expect(draft.arriveEarlyMinutes).toBe(10);
    expect(draft.travelOriginId).toBe('home1');
    expect(draft.calendarId).toBe('c-work');
    expect(draft.availability).toBe('free');
    expect(draft.alertMinutes).toBe(30);
    expect(draft.durationMinutes).toBe(120);
    expect(draft.start).toEqual(new Date(2026, 9, 2, 19, 0));
  });

  it('reads the clauses in any order, and a place typed after them', () => {
    const draft = parseQuickEvent("Open mic fri 7pm walking at Joe's", trip);
    expect(draft.location).toBe("Joe's");
    expect(draft.travelMode).toBe('walking');
    expect(draft.title).toBe('Open mic');
  });

  it('highlights each clause and keeps them when the schedule phrase is taken out', () => {
    const line = 'Open mic fri 7pm by transit 5m late';
    const draft = parseQuickEvent(line, trip);
    expect(draft.clauseSpans.map(([a, b]) => line.slice(a, b))).toEqual(['by transit', '5m late']);
    expect(draft.phrase?.lineWithout).toBe('Open mic by transit 5m late');
  });

  it('reads none of the trip clauses unless asked, and leaves the words in the title', () => {
    const draft = parseQuickEvent('Open mic walking', { ...trip, travel: false });
    expect(draft.travelMode).toBeUndefined();
    expect(draft.title).toBe('Open mic walking');
  });

  it('reads none of it for an opened event\'s own title', () => {
    const draft = parseQuickEvent('Open mic walking', { ...trip, plain: true });
    expect(draft.travelMode).toBeUndefined();
    expect(draft.title).toBe('Open mic walking');
  });

  it('reports nothing typed as undefined', () => {
    const draft = parseQuickEvent('Open mic fri 7pm', trip);
    expect(draft.travelMode).toBeUndefined();
    expect(draft.arriveEarlyMinutes).toBeUndefined();
    expect(draft.travelOriginId).toBeUndefined();
    expect(draft.calendarId).toBeUndefined();
    expect(draft.availability).toBeUndefined();
  });

  describe('parseTravelClause', () => {
    it.each([
      ['walking', 'walking'], ['on foot', 'walking'], ['by walking', 'walking'], ['by foot', 'walking'],
      ['transit', 'transit'], ['by bus', 'transit'], ['via subway', 'transit'],
      ['driving', 'driving'], ['by car', 'driving'], ['by drive', 'driving'],
    ])('reads "%s"', (words, mode) => {
      expect(parseTravelClause(`Open mic ${words}`)?.mode).toBe(mode);
    });

    it('leaves a bare bus or car in the title', () => {
      expect(parseTravelClause('Catch the bus')).toBeNull();
      expect(parseTravelClause('Wash the car')).toBeNull();
    });

    it('needs something before it', () => {
      expect(parseTravelClause('walking')).toBeNull();
    });
  });

  describe('parseArriveClause', () => {
    it.each([
      ['10 min early', 10], ['arrive 10m early', 10], ['arrive 15 early', 15], ['5 minutes late', -5],
      ['arrive on time', 0],
    ])('reads "%s"', (words, minutes) => {
      expect(parseArriveClause(`Open mic ${words}`)?.minutes).toBe(minutes);
    });

    it('leaves an off-step amount or a bare number in the title', () => {
      expect(parseArriveClause('Open mic 12 min early')).toBeNull();
      expect(parseArriveClause('Open mic 97 min early')).toBeNull();
      expect(parseArriveClause('Open mic 10 early')).toBeNull();
    });
  });

  describe('parseOriginClause and parseCalendarClause', () => {
    const places = trip.originPlaces;
    it('matches a saved place by name, loosely, and "here" as the phone', () => {
      expect(parseOriginClause('Open mic from home', places)?.id).toBe('home1');
      expect(parseOriginClause("Open mic from MOM'S  house", places)?.id).toBe('gym1');
      expect(parseOriginClause('Open mic from here', places)?.id).toBe('phone');
    });

    it('leaves a place that is not saved in the title', () => {
      expect(parseOriginClause('Open mic from work', places)).toBeNull();
      expect(parseOriginClause('Open mic from', places)).toBeNull();
    });

    it('prefers the longest calendar name', () => {
      expect(parseCalendarClause('Open mic in Side Work calendar', trip.calendars)?.id).toBe('c-side');
      expect(parseCalendarClause('Open mic on my work calendar', trip.calendars)?.id).toBe('c-work');
    });

    it('needs the word calendar and a calendar that exists', () => {
      expect(parseCalendarClause('Open mic in Work', trip.calendars)).toBeNull();
      expect(parseCalendarClause('Open mic in Gym calendar', trip.calendars)).toBeNull();
    });
  });

  describe('parseAvailabilityClause', () => {
    it('reads "show as free" and "as busy"', () => {
      expect(parseAvailabilityClause('Open mic show as free')?.availability).toBe('free');
      expect(parseAvailabilityClause('Open mic as busy')?.availability).toBe('busy');
    });

    it('leaves a title that merely ends in free', () => {
      expect(parseAvailabilityClause('Gluten free')).toBeNull();
    });
  });

  describe('notes', () => {
    it('takes the rest of the line, before any other clause can read inside it', () => {
      const draft = parseQuickEvent('Open mic fri 7pm walking note: take the bus, alert 30m', { ...trip, notes: true });
      expect(draft.title).toBe('Open mic');
      expect(draft.notes).toBe('take the bus, alert 30m');
      expect(draft.travelMode).toBe('walking');
      expect(draft.alertMinutes).toBeUndefined();
    });

    it('needs the colon and the option', () => {
      expect(parseNotesClause('Open mic note bring a guitar')).toBeNull();
      expect(parseQuickEvent('Open mic note: bring a guitar', trip).notes).toBeUndefined();
      expect(parseQuickEvent('Open mic note: bring a guitar', { ...trip, notes: true }).notes).toBe('bring a guitar');
    });

    it('is left in the title for an opened event', () => {
      const draft = parseQuickEvent('Open mic note: bring a guitar', { ...trip, notes: true, plain: true });
      expect(draft.notes).toBeUndefined();
      expect(draft.title).toBe('Open mic note: bring a guitar');
    });
  });
});

describe('alertAfterArrival', () => {
  const { alertAfterArrival } = require('../utils/quickEventSave');
  it('flags an alert shorter than the arrive buffer', () => {
    expect(alertAfterArrival(10, 30, false)).toBe(true);
  });
  it('allows an alert at or before the arrival time', () => {
    expect(alertAfterArrival(30, 30, false)).toBe(false);
    expect(alertAfterArrival(60, 30, false)).toBe(false);
  });
  it('ignores no alert, late arrival and all-day events', () => {
    expect(alertAfterArrival(null, 30, false)).toBe(false);
    expect(alertAfterArrival(0, -10, false)).toBe(false);
    expect(alertAfterArrival(0, 30, true)).toBe(false);
  });
});
