import {
  MOOD_LEVELS,
  MOOD_CHANGES,
  asksChange,
  LOW_MOOD_AT_OR_BELOW,
  changeAnchorFor,
  changeTally,
  describeChangeAnchor,
  moodChangeLabel,
  contextTagKey,
  contextTagVocabulary,
  dayContextTags,
  dayMoodAverage,
  daySymptoms,
  firstMoodEntries,
  hasLogOnDay,
  hasLoggedSince,
  logsOnDay,
  moodLabel,
  moodLogSummary,
  ratingOf,
  RATING_MAX,
  renamedContextTags,
  seededContextTags,
  severityForRating,
  severityLabel,
  symptomWithSeverity,
  withRating,
  cycleSymptom,
  symptomKey,
  symptomVocabulary,
  withContextTag,
  withSymptom,
  withoutContextTag,
  withoutSymptom,
} from '../utils/moodLog';
import type { MoodLevel, MoodLog } from '../types';

function log(over: Partial<MoodLog> = {}): MoodLog {
  return {
    id: over.id ?? 'l1',
    loggedAt: over.loggedAt ?? '2026-08-17T09:00:00.000Z',
    dayKey: over.dayKey ?? '2026-08-17',
    mood: over.mood === undefined ? 3 : over.mood,
    symptoms: over.symptoms ?? [],
    contextTags: over.contextTags ?? [],
    note: over.note ?? null,
    change: over.change ?? null,
  };
}

describe('the scale', () => {
  it('is five levels, low to high, numbered 1..5', () => {
    expect(MOOD_LEVELS.map(m => m.value)).toEqual([1, 2, 3, 4, 5]);
  });

  it('draws the low line below OK, so a fine day is never treated as a bad one', () => {
    // The one rule this feature cannot break is telling somebody how they feel.
    const ok = MOOD_LEVELS.find(m => m.label === 'OK')!;
    expect(ok.value).toBeGreaterThan(LOW_MOOD_AT_OR_BELOW);
  });

  it('labels every level, and falls back rather than throwing', () => {
    expect(moodLabel(1)).toBe('Very low');
    expect(moodLabel(5)).toBe('Very good');
    expect(moodLabel(9 as MoodLevel)).toBe('OK');
    expect(severityLabel(3)).toBe('Severe');
  });
});

describe('symptom names', () => {
  it('matches on case and surrounding space only', () => {
    expect(symptomKey('  Headache ')).toBe('headache');
    expect(symptomKey('HEADACHE')).toBe(symptomKey('headache'));
  });

  it('deliberately does not fold near-spellings together', () => {
    // Not stemming or de-pluralising: folding "headache" and "head aches" into
    // one series would merge two complaints in a chart somebody may show a
    // doctor, and the app has no business deciding they are the same thing.
    expect(symptomKey('head aches')).not.toBe(symptomKey('headache'));
    expect(symptomKey('headaches')).not.toBe(symptomKey('headache'));
  });
});

describe('building a symptom set', () => {
  it('adds one', () => {
    expect(withSymptom([], 'Headache', 2)).toEqual([{ name: 'Headache', severity: 2 }]);
  });

  it('replaces the severity rather than logging the same symptom twice', () => {
    const once = withSymptom([], 'Headache', 1);
    expect(withSymptom(once, 'headache', 3)).toEqual([{ name: 'Headache', severity: 3 }]);
  });

  it('keeps the first spelling when the same symptom is re-picked', () => {
    const once = withSymptom([], 'Brain fog', 1);
    expect(withSymptom(once, 'BRAIN FOG', 2)[0].name).toBe('Brain fog');
  });

  it('refuses a blank', () => {
    expect(withSymptom([], '   ', 1)).toEqual([]);
  });

  it('removes one, matching case-insensitively', () => {
    const set = withSymptom([], 'Headache', 1);
    expect(withoutSymptom(set, 'HEADACHE')).toEqual([]);
  });
});

describe('tapping a symptom', () => {
  it('starts at Mild, then steps up, then clears after Severe', () => {
    let set = cycleSymptom([], 'Brain fog');
    expect(set).toEqual([{ name: 'Brain fog', severity: 1 }]);
    set = cycleSymptom(set, 'Brain fog');
    expect(set).toEqual([{ name: 'Brain fog', severity: 2 }]);
    set = cycleSymptom(set, 'Brain fog');
    expect(set).toEqual([{ name: 'Brain fog', severity: 3 }]);
    expect(cycleSymptom(set, 'Brain fog')).toEqual([]);
  });

  it('matches the name the way the rest of the set does, and leaves other symptoms alone', () => {
    const set = [{ name: 'Brain fog', severity: 1 as const }, { name: 'Fatigue', severity: 3 as const }];
    expect(cycleSymptom(set, 'BRAIN FOG')).toEqual([
      { name: 'Brain fog', severity: 2 },
      { name: 'Fatigue', severity: 3 },
    ]);
  });

  it('ignores a blank name', () => {
    expect(cycleSymptom([], '  ')).toEqual([]);
  });
});

describe('the vocabulary', () => {
  it('is derived from the entries, most-used first', () => {
    const logs = [
      log({ id: 'a', symptoms: [{ name: 'Headache', severity: 1 }] }),
      log({ id: 'b', symptoms: [{ name: 'headache', severity: 2 }, { name: 'Nausea', severity: 1 }] }),
    ];
    expect(symptomVocabulary(logs)).toEqual(['Headache', 'Nausea']);
  });

  it('drops a symptom by itself once it stops being logged', () => {
    // The whole reason this is derived rather than a stored registry: there is
    // nothing to prune, and a symptom logged once years ago stops being
    // offered without anybody tidying up.
    expect(symptomVocabulary([log({ symptoms: [] })])).toEqual([]);
  });
});

describe('building a context tag set', () => {
  it('shares its matching rule with symptoms', () => {
    expect(contextTagKey('  Vacation ')).toBe('vacation');
    expect(contextTagKey('VACATION')).toBe(contextTagKey('vacation'));
  });

  it('adds one', () => {
    expect(withContextTag([], 'Vacation')).toEqual(['Vacation']);
  });

  it('does not duplicate a tag that is already there, matching case-insensitively', () => {
    const once = withContextTag([], 'Vacation');
    expect(withContextTag(once, 'vacation')).toEqual(['Vacation']);
  });

  it('refuses a blank', () => {
    expect(withContextTag([], '   ')).toEqual([]);
  });

  it('removes one, matching case-insensitively', () => {
    const set = withContextTag([], 'Vacation');
    expect(withoutContextTag(set, 'VACATION')).toEqual([]);
  });
});

describe('renaming a context tag', () => {
  it('replaces the matching tag, matching case-insensitively', () => {
    expect(renamedContextTags(['Trvael', 'Sick'], 'TRVAEL', 'Travel')).toEqual(['Sick', 'Travel']);
  });

  it('leaves a set alone that never carried the old name', () => {
    expect(renamedContextTags(['Sick'], 'Vacation', 'Travel')).toEqual(['Sick']);
  });

  it('merges into an existing tag rather than duplicating it', () => {
    expect(renamedContextTags(['Trvael', 'Travel'], 'Trvael', 'Travel')).toEqual(['Travel']);
  });
});

describe('the context tag vocabulary', () => {
  it('is derived from the entries, most-used first', () => {
    const logs = [
      log({ id: 'a', contextTags: ['Vacation'] }),
      log({ id: 'b', contextTags: ['vacation', 'Travel'] }),
    ];
    expect(contextTagVocabulary(logs)).toEqual(['Vacation', 'Travel']);
  });

  it('drops a tag by itself once it stops being logged', () => {
    expect(contextTagVocabulary([log({ contextTags: [] })])).toEqual([]);
  });
});

describe('reading a day', () => {
  const logs = [
    log({ id: 'b', loggedAt: '2026-08-17T20:00:00.000Z', mood: 2 }),
    log({ id: 'a', loggedAt: '2026-08-17T08:00:00.000Z', mood: 4 }),
    log({ id: 'c', dayKey: '2026-08-18', mood: 5 }),
  ];

  it('returns a day\'s entries oldest first', () => {
    expect(logsOnDay(logs, '2026-08-17').map(l => l.id)).toEqual(['a', 'b']);
  });

  it('averages several entries into the day\'s mood', () => {
    expect(dayMoodAverage(logs, '2026-08-17')).toBe(3);
  });

  it('does not round, so a day average keeps its precision', () => {
    const three = [log({ id: '1', mood: 1 }), log({ id: '2', mood: 2 }), log({ id: '3', mood: 2 })];
    expect(dayMoodAverage(three, '2026-08-17')).toBeCloseTo(5 / 3);
  });

  it('separates "logged without a mood" from "did not log"', () => {
    const symptomOnly = [log({ mood: null, symptoms: [{ name: 'Headache', severity: 1 }] })];
    expect(dayMoodAverage(symptomOnly, '2026-08-17')).toBeNull();
    expect(hasLogOnDay(symptomOnly, '2026-08-17')).toBe(true);
    expect(hasLogOnDay(symptomOnly, '2026-08-19')).toBe(false);
  });

  it('reports a symptom at the worst it got that day', () => {
    const day = [
      log({ id: 'a', symptoms: [{ name: 'Headache', severity: 1 }] }),
      log({ id: 'b', symptoms: [{ name: 'headache', severity: 3 }] }),
    ];
    expect(daySymptoms(day, '2026-08-17')).toEqual([{ name: 'headache', severity: 3 }]);
  });

  it('de-duplicates a day\'s context tags, keeping the first spelling seen', () => {
    const day = [
      log({ id: 'a', contextTags: ['Vacation'] }),
      log({ id: 'b', contextTags: ['vacation', 'Travel'] }),
    ];
    expect(dayContextTags(day, '2026-08-17')).toEqual(['Travel', 'Vacation']);
  });
});

describe('seededContextTags', () => {
  const logs = [
    log({ id: 'a', dayKey: '2026-08-17', contextTags: ['Sick'] }),
    log({ id: 'b', dayKey: '2026-08-15', contextTags: ['Travel'] }),
  ];

  it('offers Vacation and that day\'s earlier tags for an entry today', () => {
    expect(seededContextTags(logs, '2026-08-17', { isToday: true, vacationMode: true })).toEqual(['Vacation', 'Sick']);
  });

  // Vacation mode is a fact about now: a backdated entry must not inherit it,
  // or today's other context, which is what the sheet used to hand it.
  it('gives a past day only what was logged on that day', () => {
    expect(seededContextTags(logs, '2026-08-15', { isToday: false, vacationMode: true })).toEqual(['Travel']);
    expect(seededContextTags(logs, '2026-08-16', { isToday: false, vacationMode: true })).toEqual([]);
  });

  it('offers Travel on a day a trip covers, today or in the past, without losing logged tags', () => {
    expect(seededContextTags(logs, '2026-08-17', { isToday: true, vacationMode: false, away: true })).toEqual(['Travel', 'Sick']);
    expect(seededContextTags(logs, '2026-08-16', { isToday: false, vacationMode: false, away: true })).toEqual(['Travel']);
    expect(seededContextTags(logs, '2026-08-15', { isToday: false, vacationMode: false, away: true })).toEqual(['Travel']);
  });

  it('adds what the day facts offer, without duplicating a tag already logged', () => {
    expect(seededContextTags(logs, '2026-08-17', {
      isToday: true, vacationMode: false, offered: ['Holiday', 'Sick'],
    })).toEqual(['Holiday', 'Sick']);
  });

  it('offers the place only for an entry today', () => {
    expect(seededContextTags([], '2026-08-17', { isToday: true, vacationMode: false, placeTag: 'At Home' })).toEqual(['At Home']);
    expect(seededContextTags([], '2026-08-16', { isToday: false, vacationMode: false, placeTag: 'At Home' })).toEqual([]);
  });

  it('offers nothing for vacation while vacation mode is off', () => {
    expect(seededContextTags([], '2026-08-17', { isToday: true, vacationMode: false })).toEqual([]);
  });
});

describe('logging since an instant', () => {
  it('answers the narrower "was this slot logged" question a day full of entries needs', () => {
    const entries = [log({ id: 'a', loggedAt: '2026-08-17T08:00:00.000Z' })];
    // A morning entry doesn't answer for an evening slot that starts later.
    expect(hasLoggedSince(entries, '2026-08-17T18:00:00.000Z')).toBe(false);
    expect(hasLoggedSince(entries, '2026-08-17T06:00:00.000Z')).toBe(true);
  });

  it('counts an entry made exactly at the threshold', () => {
    const entries = [log({ id: 'a', loggedAt: '2026-08-17T18:00:00.000Z' })];
    expect(hasLoggedSince(entries, '2026-08-17T18:00:00.000Z')).toBe(true);
  });
});

describe('an entry summary', () => {
  it('leads with the mood, then names the symptoms', () => {
    expect(moodLogSummary(log({ mood: 4, symptoms: [{ name: 'Headache', severity: 1 }] })))
      .toBe('Good · Headache');
  });

  it('names the context tags after the symptoms', () => {
    expect(moodLogSummary(log({
      mood: 4,
      symptoms: [{ name: 'Headache', severity: 1 }],
      contextTags: ['Vacation'],
    }))).toBe('Good · Headache · Vacation');
  });

  it('falls back to the note for an entry that is only a note', () => {
    expect(moodLogSummary(log({ mood: null, note: 'Slept badly' }))).toBe('Slept badly');
  });
});

describe('since your last entry', () => {
  const at = new Date('2026-08-17T15:00:00.000Z');
  const hoursBefore = (h: number) => new Date(at.getTime() - h * 3600 * 1000).toISOString();
  // The logical day began 12 hours before `at`; passed in, as the sheet passes `getDayStart(at)`.
  const dayStart = new Date(at.getTime() - 12 * 3600 * 1000);

  it('offers worse, same and better, in that order', () => {
    expect(MOOD_CHANGES.map(c => c.value)).toEqual(['worse', 'same', 'better']);
    expect(moodChangeLabel('better')).toBe('Better');
  });

  it('measures against the most recent entry with a mood inside the window', () => {
    const logs = [
      log({ id: 'old', loggedAt: hoursBefore(10), mood: 2 }),
      log({ id: 'recent', loggedAt: hoursBefore(3), mood: 4 }),
    ];
    expect(changeAnchorFor(logs, at, dayStart)?.id).toBe('recent');
  });

  it('asks nothing when the last entry is from before the current logical day', () => {
    const logs = [log({ loggedAt: new Date(dayStart.getTime() - 1000).toISOString() })];
    expect(changeAnchorFor(logs, at, dayStart)).toBeNull();
  });

  it('anchors on an entry made at the very start of the logical day', () => {
    const logs = [log({ id: 'first', loggedAt: dayStart.toISOString() })];
    expect(changeAnchorFor(logs, at, dayStart)?.id).toBe('first');
  });

  it('follows the day start it is given, not midnight', () => {
    // 2 hours before `at` is yesterday's entry when the day started 1 hour ago.
    const logs = [log({ loggedAt: hoursBefore(2) })];
    expect(changeAnchorFor(logs, at, new Date(at.getTime() - 3600 * 1000))).toBeNull();
    expect(changeAnchorFor(logs, at, new Date(at.getTime() - 3 * 3600 * 1000))).not.toBeNull();
  });

  it('skips an entry with no mood, since there is no level to be better or worse than', () => {
    const logs = [
      log({ id: 'note', loggedAt: hoursBefore(1), mood: null }),
      log({ id: 'rated', loggedAt: hoursBefore(5), mood: 3 }),
    ];
    expect(changeAnchorFor(logs, at, dayStart)?.id).toBe('rated');
  });

  it('never anchors an entry against itself or a later one', () => {
    const logs = [
      log({ id: 'self', loggedAt: hoursBefore(0), mood: 3 }),
      log({ id: 'later', loggedAt: new Date(at.getTime() + 3600 * 1000).toISOString(), mood: 3 }),
    ];
    expect(changeAnchorFor(logs, at, dayStart, 'self')).toBeNull();
  });

  it('asks only when the new mood is the same level as the anchor', () => {
    const anchor = log({ mood: 3 });
    expect(asksChange(anchor, 3)).toBe(true);
    expect(asksChange(anchor, 4)).toBe(false);
    expect(asksChange(anchor, null)).toBe(false);
    expect(asksChange(null, 3)).toBe(false);
  });

  it('says what it is measured against, in plain words', () => {
    expect(describeChangeAnchor(log({ loggedAt: hoursBefore(3), mood: 2 }), at)).toBe('Low, 3 hours ago');
    expect(describeChangeAnchor(log({ loggedAt: hoursBefore(1), mood: 4 }), at)).toBe('Good, 1 hour ago');
    expect(describeChangeAnchor(log({ loggedAt: new Date(at.getTime() - 20 * 60000).toISOString(), mood: 3 }), at))
      .toBe('OK, less than an hour ago');
  });

  it('is never part of the mood: the day average ignores it', () => {
    const logs = [log({ mood: 2, change: 'better' }), log({ id: 'l2', mood: 4, change: 'worse' })];
    expect(dayMoodAverage(logs, '2026-08-17')).toBe(3);
  });

  it('tallies what was said since a day, and an unanswered entry is not a "same"', () => {
    const logs = [
      log({ id: 'a', dayKey: '2026-08-16', change: 'better' }),
      log({ id: 'b', dayKey: '2026-08-17', change: 'better' }),
      log({ id: 'c', dayKey: '2026-08-17', change: 'worse' }),
      log({ id: 'd', dayKey: '2026-08-17', change: null }),
      log({ id: 'e', dayKey: '2026-08-01', change: 'same' }),
    ];
    expect(changeTally(logs, '2026-08-10')).toEqual({ worse: 1, same: 0, better: 2 });
  });
});

describe('severityForRating', () => {
  it('puts 1-3 in Mild, 4-6 in Moderate and 7-10 in Severe', () => {
    expect([1, 3, 4, 6, 7, 10].map(severityForRating)).toEqual([1, 1, 2, 2, 3, 3]);
  });
});

describe('ratingOf', () => {
  it('reads a whole number 1..10 and nothing else', () => {
    expect(ratingOf({ rating: 5 })).toBe(5);
    expect(ratingOf({ rating: 4.6 })).toBe(5);
    expect(ratingOf({})).toBeNull();
    expect(ratingOf({ rating: 0 })).toBeNull();
    expect(ratingOf({ rating: 11 })).toBeNull();
    expect(ratingOf({ rating: NaN })).toBeNull();
    expect(ratingOf({ rating: '7' as unknown as number })).toBeNull();
  });
});

describe('withRating', () => {
  it('adds the symptom with a rating and the severity that rating falls in', () => {
    expect(withRating([], ' Brain fog ', 5)).toEqual([{ name: 'Brain fog', severity: 2, rating: 5 }]);
  });

  it('replaces an existing rating and keeps the name as first written', () => {
    const start = [{ name: 'Brain fog', severity: 1 as const, rating: 2 }];
    expect(withRating(start, 'brain fog', 9)).toEqual([{ name: 'Brain fog', severity: 3, rating: 9 }]);
  });

  it('rates a symptom that only had a level', () => {
    expect(withRating([{ name: 'Fatigue', severity: 1 }], 'Fatigue', 6)).toEqual([{ name: 'Fatigue', severity: 2, rating: 6 }]);
  });

  it('takes the symptom off the entry at 0, since 0 is none right now', () => {
    const start = [{ name: 'Brain fog', severity: 2 as const, rating: 5 }, { name: 'Fatigue', severity: 1 as const }];
    expect(withRating(start, 'Brain fog', 0)).toEqual([{ name: 'Fatigue', severity: 1 }]);
  });

  it('caps at the top of the scale and ignores a blank name', () => {
    expect(withRating([], 'Fatigue', 99)[0].rating).toBe(RATING_MAX);
    expect(withRating([], '  ', 5)).toEqual([]);
  });
});

describe('a tap on the three levels after a rating', () => {
  it('drops the rating, so the two never disagree', () => {
    const rated = [{ name: 'Fatigue', severity: 2 as const, rating: 5 }];
    expect(withSymptom(rated, 'Fatigue', 3)).toEqual([{ name: 'Fatigue', severity: 3 }]);
    expect(cycleSymptom(rated, 'Fatigue')).toEqual([{ name: 'Fatigue', severity: 3 }]);
  });
});

describe('daySymptoms and ratings', () => {
  it('carries the day’s highest rating on the worst-severity row', () => {
    const logs = [
      log({ id: 'a', symptoms: [{ name: 'Brain fog', severity: 1, rating: 2 }] }),
      log({ id: 'b', symptoms: [{ name: 'Brain fog', severity: 2, rating: 5 }] }),
      log({ id: 'c', symptoms: [{ name: 'brain fog', severity: 1, rating: 3 }] }),
    ];
    expect(daySymptoms(logs, '2026-08-17')).toEqual([{ name: 'Brain fog', severity: 2, rating: 5 }]);
  });

  it('keeps a rating from a milder entry when the worst one was a plain tap', () => {
    const logs = [
      log({ id: 'a', symptoms: [{ name: 'Fatigue', severity: 1, rating: 3 }] }),
      log({ id: 'b', symptoms: [{ name: 'Fatigue', severity: 3 }] }),
    ];
    expect(daySymptoms(logs, '2026-08-17')).toEqual([{ name: 'Fatigue', severity: 3, rating: 3 }]);
  });
});

describe('symptomWithSeverity', () => {
  it('writes the level, and the rating when there is one', () => {
    expect(symptomWithSeverity({ name: 'Headache', severity: 3 })).toBe('Headache (severe)');
    expect(symptomWithSeverity({ name: 'Brain fog', severity: 2, rating: 5 })).toBe('Brain fog (moderate, 5 of 10)');
  });
});

describe('firstMoodEntries', () => {
  it('keeps each day’s earliest entry that has a mood', () => {
    const logs = [
      log({ id: 'late', dayKey: '2026-08-17', loggedAt: '2026-08-17T20:00:00', mood: 4 }),
      log({ id: 'early', dayKey: '2026-08-17', loggedAt: '2026-08-17T08:00:00', mood: 2 }),
      log({ id: 'other', dayKey: '2026-08-18', loggedAt: '2026-08-18T09:00:00', mood: 3 }),
    ];
    expect(firstMoodEntries(logs).map(l => l.id).sort()).toEqual(['early', 'other']);
  });

  it('skips a symptom-only entry rather than letting it be the day’s first', () => {
    const logs = [
      log({ id: 'quick', loggedAt: '2026-08-17T07:00:00', mood: null, symptoms: [{ name: 'Lightheaded on standing', severity: 1 }] }),
      log({ id: 'checkin', loggedAt: '2026-08-17T09:00:00', mood: 3 }),
    ];
    expect(firstMoodEntries(logs).map(l => l.id)).toEqual(['checkin']);
  });

  it('leaves out a day with no entry that has a mood', () => {
    expect(firstMoodEntries([log({ mood: null, symptoms: [{ name: 'Nausea', severity: 1 }] })])).toEqual([]);
  });
});
