const settings: Record<string, unknown> = { frankiTasks: true, frankiServer: 'anki.example.com' };
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => settings },
}));
jest.mock('../utils/demoState', () => ({ isDemoModeActive: jest.fn(() => false) }));

import { fetchFranki, frankiSnapshotFrom } from '../services/franki';
import { isDemoModeActive } from '../utils/demoState';

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

const FETCHED = new Date(2026, 9, 18, 10, 20).toISOString();
const later = (hour: number, minute = 0) => new Date(2026, 9, 18, hour, minute).toISOString();

const statusBody = {
  reviews: 30,
  learning: 2,
  learning_later: [
    { at: later(11, 5), count: 1 },
    { at: later(11, 5), count: 2 },
    { at: later(10, 45), count: 1 },
  ],
  decks: [{ name: 'Languages::Polski', reviews: 30, learning: 2 }],
  day_ends_at: new Date(2026, 9, 19, 4).toISOString(),
  read_and_listen: { language: 'pl', name: 'Polish', waiting: 3, last_read_at: null },
  read_and_listen_today: [
    { language: 'th', name: 'Thai', mode: 'daily', waiting: 2, done: true },
    { language: 'pl', name: 'Polish', mode: 'rotate', waiting: 3, done: false },
    { language: 'th', name: 'Thai again', mode: 'daily', waiting: 9, done: false },
    { name: 'No code', waiting: 1 },
  ],
  study_days: [
    { starts_at: new Date(2026, 9, 18, 4).toISOString(), cards: 40, answer_seconds: 600, reading_seconds: 120, reading_seconds_by_language: { th: 60, pl: 60 } },
    { starts_at: new Date(2026, 9, 17, 4).toISOString(), cards: 12, answer_seconds: 300, reading_seconds: 0 },
  ],
  franki: { due: 30, new: 8, reported_at: later(9) },
};

describe('frankiSnapshotFrom', () => {
  it('counts reviews and learning cards due now as one, and merges the forecast in order', () => {
    expect(frankiSnapshotFrom(statusBody, FETCHED)).toEqual({
      fetchedAt: FETCHED,
      reviewsNow: 32,
      upcoming: [{ at: later(10, 45), count: 1 }, { at: later(11, 5), count: 3 }],
      dayEndsAt: new Date(2026, 9, 19, 4).toISOString(),
      readListen: { language: 'pl', name: 'Polish', waiting: 3 },
      // In the server's order, one entry a language, and nothing without a language.
      readToday: [
        { language: 'th', name: 'Thai', done: true },
        { language: 'pl', name: 'Polish', done: false },
      ],
      frankiNew: 8,
      studyDays: [
        { startsAt: new Date(2026, 9, 17, 4).toISOString(), cards: 12, answerSeconds: 300, readingSeconds: 0, readingSecondsByLanguage: null },
        { startsAt: new Date(2026, 9, 18, 4).toISOString(), cards: 40, answerSeconds: 600, readingSeconds: 120, readingSecondsByLanguage: { th: 60, pl: 60 } },
      ],
      crams: null,
      waniKani: null,
    });
  });

  it('reads Franki’s crams, dropping one it can’t place, and no report as unknown rather than none', () => {
    const crams = [
      { id: 'thai-lesson-2026-10-20', name: 'Thai lesson', date: '2026-10-20', ends_at: '2026-10-21T08:00:00+00:00', practiced_at: '2026-10-18T13:00:00+00:00', finished_at: null, next_step: { kind: 'rehearse', text: 'Rehearse with Claude', on: '2026-10-19', tomorrow: null } },
      { id: 'old-franki', name: 'Old Franki', date: '2026-10-22', ends_at: '2026-10-23T08:00:00+00:00' },
      { id: 'odd-step', name: 'Odd step', date: '2026-10-22', ends_at: '2026-10-23T08:00:00+00:00', next_step: { kind: 'nap', on: '2026-10-19' } },
      { id: 'no-end', name: 'No end', date: '2026-10-20', ends_at: null },
      { id: 'bad-date', name: 'Bad date', date: '20 October', ends_at: '2026-10-21T08:00:00+00:00' },
      { id: 'thai-lesson-2026-10-20', name: 'Twice', date: '2026-10-20', ends_at: '2026-10-21T08:00:00+00:00' },
    ];
    expect(frankiSnapshotFrom({ ...statusBody, franki_crams: { crams, reported_at: later(9) } }, FETCHED)?.crams).toEqual([
      {
        id: 'thai-lesson-2026-10-20',
        name: 'Thai lesson',
        date: '2026-10-20',
        endsAt: '2026-10-21T08:00:00.000Z',
        practicedAt: '2026-10-18T13:00:00.000Z',
        finishedAt: null,
        step: { kind: 'rehearse', on: '2026-10-19' },
      },
      // An older Franki sends no step, and one it doesn't know reads as none.
      { id: 'old-franki', name: 'Old Franki', date: '2026-10-22', endsAt: '2026-10-23T08:00:00.000Z', practicedAt: null, finishedAt: null, step: null },
      { id: 'odd-step', name: 'Odd step', date: '2026-10-22', endsAt: '2026-10-23T08:00:00.000Z', practicedAt: null, finishedAt: null, step: null },
    ]);
    expect(frankiSnapshotFrom({ ...statusBody, franki_crams: { crams: [], reported_at: later(9) } }, FETCHED)?.crams).toEqual([]);
    expect(frankiSnapshotFrom({ ...statusBody, franki_crams: null }, FETCHED)?.crams).toBeNull();
  });

  it('reads an older server with no study days or Franki report as unknown, not zero', () => {
    const { franki: _f, study_days: _d, ...older } = statusBody;
    void _f; void _d;
    expect(frankiSnapshotFrom(older, FETCHED)).toMatchObject({ frankiNew: null, studyDays: [] });
    expect(frankiSnapshotFrom({ ...statusBody, franki: null }, FETCHED)?.frankiNew).toBeNull();
  });

  it('reads Franki’s WaniKani report, merging the forecast, and no report as unknown', () => {
    const report = { reviews_now: 12, upcoming: [{ at: later(12), count: 3 }, { at: later(11), count: 1 }, { at: later(11), count: 2 }, { at: 'soon', count: 9 }], lessons_now: 7, lessons_done: 4, apprentice: 30, reported_at: later(9) };
    expect(frankiSnapshotFrom({ ...statusBody, franki_wanikani: report }, FETCHED)?.waniKani).toEqual({
      reportedAt: later(9),
      reviewsNow: 12,
      upcoming: [{ at: later(11), count: 3 }, { at: later(12), count: 3 }],
      lessonsNow: 7,
      lessonsDone: 4,
      apprentice: 30,
    });
    expect(frankiSnapshotFrom({ ...statusBody, franki_wanikani: { ...report, apprentice: null } }, FETCHED)?.waniKani?.apprentice).toBeNull();
    expect(frankiSnapshotFrom({ ...statusBody, franki_wanikani: null }, FETCHED)?.waniKani).toBeNull();
    expect(frankiSnapshotFrom({ ...statusBody, franki_wanikani: { reviews_now: 1 } }, FETCHED)?.waniKani).toBeNull();
  });

  it('reads a server that does not choose the day’s languages as no list, not an empty one', () => {
    const { read_and_listen_today: _unused, ...older } = statusBody;
    void _unused;
    expect(frankiSnapshotFrom(older, FETCHED)?.readToday).toBeNull();
    expect(frankiSnapshotFrom({ ...statusBody, read_and_listen_today: [] }, FETCHED)?.readToday).toEqual([]);
  });

  it('reads a server without Read & Listen, and refuses a body that is not a status', () => {
    const { read_and_listen: _a, read_and_listen_today: _b, ...withoutReading } = statusBody;
    void _a;
    void _b;
    expect(frankiSnapshotFrom(withoutReading, FETCHED)?.readListen).toBeNull();
    expect(frankiSnapshotFrom(withoutReading, FETCHED)?.readToday).toBeNull();
    expect(frankiSnapshotFrom({ detail: 'Wrong passphrase or status key.' }, FETCHED)).toBeNull();
    expect(frankiSnapshotFrom(null, FETCHED)).toBeNull();
  });
});

describe('fetchFranki', () => {
  let fetchSpy: jest.SpyInstance;

  beforeEach(() => {
    settings.frankiTasks = true;
    settings.frankiServer = 'anki.example.com';
    (isDemoModeActive as jest.Mock).mockReturnValue(false);
    fetchSpy = jest.spyOn(global, 'fetch' as never);
  });
  afterEach(() => fetchSpy.mockRestore());

  it('does not try while switched off, in demo mode, or without an address or a key', async () => {
    settings.frankiTasks = false;
    expect(await fetchFranki('key')).toBeNull();
    settings.frankiTasks = true;
    (isDemoModeActive as jest.Mock).mockReturnValue(true);
    expect(await fetchFranki('key')).toBeNull();
    (isDemoModeActive as jest.Mock).mockReturnValue(false);
    expect(await fetchFranki('')).toBeNull();
    settings.frankiServer = '';
    expect(await fetchFranki('key')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('sends the key to the status route and reads the answer', async () => {
    fetchSpy.mockResolvedValue(jsonResponse(statusBody));
    const read = await fetchFranki('secret');
    expect(read).toMatchObject({ ok: true, snapshot: { reviewsNow: 32 } });
    const [url, init] = fetchSpy.mock.calls[0];
    expect(url).toBe('https://anki.example.com/reader/api/status');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer secret' });
  });

  it('names a refused key, a server without the route and an outage apart, keeping the server’s reason', async () => {
    fetchSpy.mockResolvedValue(jsonResponse({ detail: 'Wrong passphrase or status key.' }, 401));
    expect(await fetchFranki('bad')).toEqual({ ok: false, problem: 'unauthorized', detail: 'Wrong passphrase or status key.' });
    fetchSpy.mockResolvedValue(jsonResponse({ detail: 'Not Found' }, 404));
    expect(await fetchFranki('key')).toMatchObject({ ok: false, problem: 'notFound' });
    fetchSpy.mockResolvedValue(jsonResponse({ detail: 'Couldn’t read Anki. Reading what’s due in Anki took longer than 45 seconds' }, 503));
    expect(await fetchFranki('key')).toEqual({
      ok: false,
      problem: 'unavailable',
      detail: 'Couldn’t read Anki. Reading what’s due in Anki took longer than 45 seconds',
    });
    fetchSpy.mockRejectedValue(new Error('offline'));
    expect(await fetchFranki('key')).toEqual({ ok: false, problem: 'unavailable', detail: null });
  });
});
