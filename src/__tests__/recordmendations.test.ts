const settings: Record<string, unknown> = { recordmendationsTasks: true, recordmendationsServer: 'api.recordmendations.com' };
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => settings },
}));
jest.mock('../utils/demoState', () => ({ isDemoModeActive: jest.fn(() => false) }));

import { fetchRecordmendations, recordmendationsSnapshotFrom } from '../services/recordmendations';
import { isDemoModeActive } from '../utils/demoState';

function jsonResponse(body: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => body } as unknown as Response;
}

const body = {
  dayKey: '2026-12-08',
  groups: [
    { id: 'g1', name: 'Friends', today: { kind: 'album', title: 'In Rainbows', artist: 'Radiohead', from: 'Ana', done: true, url: 'https://open.spotify.com/album/1' }, pick: null },
    { id: 'g2', name: 'Us', today: null, pick: { forName: 'Brittany', club: false, dayKey: '2026-12-09' } },
    { id: 'g1', name: 'Duplicate', today: null, pick: null },
    { name: 'No id', today: null, pick: null },
  ],
};

describe('recordmendationsSnapshotFrom', () => {
  it('reads each group once and drops one with no id', () => {
    const snap = recordmendationsSnapshotFrom(body, '2026-12-08T09:00:00.000Z')!;
    expect(snap.dayKey).toBe('2026-12-08');
    expect(snap.groups.map(g => g.id)).toEqual(['g1', 'g2']);
    expect(snap.groups[0].today).toEqual({ kind: 'album', title: 'In Rainbows', artist: 'Radiohead', from: 'Ana', done: true, url: 'https://open.spotify.com/album/1' });
    expect(snap.groups[1].pick).toEqual({ forName: 'Brittany', club: false });
  });

  it('is null when the body is not a status', () => {
    expect(recordmendationsSnapshotFrom(null, 'x')).toBeNull();
    expect(recordmendationsSnapshotFrom({ groups: [] }, 'x')).toBeNull();
    expect(recordmendationsSnapshotFrom({ dayKey: 'tomorrow', groups: [] }, 'x')).toBeNull();
  });
});

describe('fetchRecordmendations', () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    (global as unknown as { fetch: unknown }).fetch = fetchMock;
    settings.recordmendationsTasks = true;
    settings.recordmendationsServer = 'api.recordmendations.com';
    (isDemoModeActive as jest.Mock).mockReturnValue(false);
  });

  it('sends the key as a bearer token to the status route', async () => {
    fetchMock.mockResolvedValue(jsonResponse(body));
    const result = await fetchRecordmendations('rmk_abc');
    expect(result?.ok).toBe(true);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.recordmendations.com/status');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer rmk_abc');
  });

  it('does not try while switched off, in demo mode, or without an address or key', async () => {
    settings.recordmendationsTasks = false;
    expect(await fetchRecordmendations('k')).toBeNull();
    settings.recordmendationsTasks = true;
    (isDemoModeActive as jest.Mock).mockReturnValue(true);
    expect(await fetchRecordmendations('k')).toBeNull();
    (isDemoModeActive as jest.Mock).mockReturnValue(false);
    settings.recordmendationsServer = '';
    expect(await fetchRecordmendations('k')).toBeNull();
    settings.recordmendationsServer = 'api.recordmendations.com';
    expect(await fetchRecordmendations('')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names why a read failed', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'no' }, 401));
    expect(await fetchRecordmendations('k')).toEqual({ ok: false, problem: 'unauthorized', detail: null });
    fetchMock.mockResolvedValue(jsonResponse({}, 404));
    expect(await fetchRecordmendations('k')).toMatchObject({ problem: 'notFound' });
    fetchMock.mockResolvedValue(jsonResponse({ error: 'Down for now.' }, 500));
    expect(await fetchRecordmendations('k')).toEqual({ ok: false, problem: 'unavailable', detail: 'Down for now.' });
    fetchMock.mockRejectedValue(new Error('offline'));
    expect(await fetchRecordmendations('k')).toEqual({ ok: false, problem: 'unavailable', detail: null });
    fetchMock.mockResolvedValue(jsonResponse({ nonsense: true }));
    expect(await fetchRecordmendations('k')).toMatchObject({ ok: false, problem: 'unavailable' });
  });
});
