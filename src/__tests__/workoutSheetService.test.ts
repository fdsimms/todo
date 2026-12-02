const settings: Record<string, unknown> = {};
jest.mock('../store/useSettingsStore', () => ({
  useSettingsStore: { getState: () => settings },
}));
jest.mock('../utils/demoState', () => ({ isDemoModeActive: jest.fn(() => false) }));

const mockKv = new Map<string, string>();
const mockSessions = new Map<string, unknown>();
const mockSets = new Map<string, unknown[]>();
jest.mock('../db/database', () => ({
  dbGetSetting: (k: string) => mockKv.get(k) ?? null,
  dbSetSetting: (k: string, v: string) => { mockKv.set(k, v); },
  dbGetWorkoutSession: (id: string) => mockSessions.get(id) ?? null,
  dbGetWorkoutSets: (id: string) => mockSets.get(id) ?? [],
}));
jest.mock('../store/useWorkoutStore', () => ({
  useWorkoutStore: { getState: () => ({ exercises: [] }) },
}));
jest.mock('../utils/secureApiKey', () => ({
  WORKOUT_SHEET_TOKEN_SECURE_KEY: 'workoutSheetToken',
  loadSecureKey: jest.fn(async () => 'tok'),
  saveSecureKey: jest.fn(),
}));

import { flushWorkoutSheet, postWorkoutSheet, queueWorkoutSheet, workoutSheetConfigured } from '../services/workoutSheet';
import { useWorkoutSheetStore } from '../store/useWorkoutSheetStore';
import { isDemoModeActive } from '../utils/demoState';
import { loadSecureKey } from '../utils/secureApiKey';

const URL = 'https://script.google.com/macros/s/AKfycbx/exec';
const fetchMock = jest.fn();
(global as unknown as { fetch: unknown }).fetch = fetchMock;

const reply = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body }) as unknown as Response;
const pending = () => JSON.parse(mockKv.get('workoutSheetPending') ?? '[]') as string[];

function addSession(id: string, over: Record<string, unknown> = {}) {
  mockSessions.set(id, {
    id, title: 'Legs', startedAt: new Date(2026, 11, 2, 16, 0).toISOString(), endedAt: new Date(2026, 11, 2, 17, 0).toISOString(),
    notes: '', routineId: null, programId: null, taskId: null, effort: null, healthWorkoutId: null, healthWritePending: false,
    measuredOnWatch: false, timesEdited: false, ...over,
  });
  mockSets.set(id, [{
    id: `${id}-1`, sessionId: id, exerciseId: 'lib:goblet-squat', position: 0, setIndex: 0, kind: 'working',
    weightKg: 43.091, reps: 10, durationSeconds: null, distanceM: null, rpe: null, completedAt: '2026-12-02T21:00:00.000Z',
    supersetKey: null, note: null,
  }]);
}

beforeEach(() => {
  Object.assign(settings, { workoutSheetEnabled: true, workoutSheetUrl: URL, workoutUnit: 'lb' });
  mockKv.clear(); mockSessions.clear(); mockSets.clear();
  fetchMock.mockReset();
  (isDemoModeActive as jest.Mock).mockReturnValue(false);
  (loadSecureKey as jest.Mock).mockResolvedValue('tok');
  useWorkoutSheetStore.setState({ hasToken: true, waiting: 0, problem: null, problemDetail: null, lastSentAt: null });
});

describe('workoutSheetConfigured', () => {
  it('needs the switch and an address Google issues', () => {
    expect(workoutSheetConfigured()).toBe(true);
    settings.workoutSheetEnabled = false;
    expect(workoutSheetConfigured()).toBe(false);
    settings.workoutSheetEnabled = true;
    settings.workoutSheetUrl = 'https://example.com/exec';
    expect(workoutSheetConfigured()).toBe(false);
    settings.workoutSheetUrl = '';
    expect(workoutSheetConfigured()).toBe(false);
  });

  it('is off in demo mode, so invented workouts never reach a real sheet', () => {
    (isDemoModeActive as jest.Mock).mockReturnValue(true);
    expect(workoutSheetConfigured()).toBe(false);
  });
});

describe('queueWorkoutSheet', () => {
  it('queues nothing and sends nothing while the switch is off', async () => {
    settings.workoutSheetEnabled = false;
    addSession('s1');
    expect(await queueWorkoutSheet('s1')).toBe('off');
    expect(pending()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('queues nothing and sends nothing in demo mode', async () => {
    (isDemoModeActive as jest.Mock).mockReturnValue(true);
    addSession('s1');
    expect(await queueWorkoutSheet('s1')).toBe('off');
    expect(pending()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('holds the workout and says so when the send fails', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));
    addSession('s1');
    expect(await queueWorkoutSheet('s1')).toBe('waiting');
    expect(pending()).toEqual(['s1']);
  });

  it('sends the workout and takes it off the list once the script says ok', async () => {
    fetchMock.mockResolvedValue(reply({ ok: true }));
    addSession('s1');
    expect(await queueWorkoutSheet('s1')).toBe('sent');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(URL);
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({ token: 'tok', version: 1, unit: 'lb' });
    expect(body.rows).toEqual([expect.objectContaining({ key: 's1:lib:goblet-squat', exercise: 'Goblet squat', sets: '95 × 10' })]);
    expect(pending()).toEqual([]);
    expect(useWorkoutSheetStore.getState().lastSentAt).not.toBeNull();
  });
});

describe('flushWorkoutSheet', () => {
  it('holds a workout when the send fails, and sends it on the next try', async () => {
    mockKv.set('workoutSheetPending', JSON.stringify(['s1']));
    addSession('s1');
    fetchMock.mockRejectedValueOnce(new Error('offline'));
    await flushWorkoutSheet();
    expect(pending()).toEqual(['s1']);
    expect(useWorkoutSheetStore.getState().problem).toBe('unavailable');
    fetchMock.mockResolvedValueOnce(reply({ ok: true }));
    await flushWorkoutSheet();
    expect(pending()).toEqual([]);
    expect(useWorkoutSheetStore.getState().problem).toBeNull();
  });

  it('stops at the first failure so the order is kept', async () => {
    mockKv.set('workoutSheetPending', JSON.stringify(['s1', 's2']));
    addSession('s1'); addSession('s2');
    fetchMock.mockResolvedValue(reply({ ok: false, error: 'unauthorized' }));
    await flushWorkoutSheet();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(pending()).toEqual(['s1', 's2']);
    expect(useWorkoutSheetStore.getState().problem).toBe('unauthorized');
  });

  it('drops a workout that was deleted or has nothing done in it, instead of retrying it forever', async () => {
    mockKv.set('workoutSheetPending', JSON.stringify(['gone', 's2', 's3']));
    addSession('s2', { endedAt: null });
    addSession('s3');
    fetchMock.mockResolvedValue(reply({ ok: true }));
    await flushWorkoutSheet();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(pending()).toEqual([]);
  });

  it('sends nothing without a token, and says so', async () => {
    mockKv.set('workoutSheetPending', JSON.stringify(['s1']));
    addSession('s1');
    (loadSecureKey as jest.Mock).mockResolvedValue('');
    await flushWorkoutSheet();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(pending()).toEqual(['s1']);
    expect(useWorkoutSheetStore.getState().hasToken).toBe(false);
  });

  it('does not send in demo mode even with a list waiting', async () => {
    mockKv.set('workoutSheetPending', JSON.stringify(['s1']));
    addSession('s1');
    (isDemoModeActive as jest.Mock).mockReturnValue(true);
    await flushWorkoutSheet();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('postWorkoutSheet', () => {
  const payload = { version: 1 as const, unit: 'lb' as const, rows: [] };

  it('reads the script\'s three kinds of answer', async () => {
    fetchMock.mockResolvedValueOnce(reply({ ok: false, error: 'unauthorized' }));
    expect(await postWorkoutSheet(URL, 't', payload)).toMatchObject({ ok: false, problem: 'unauthorized' });
    fetchMock.mockResolvedValueOnce(reply({ ok: false, error: 'failed', detail: 'Exceeded' }));
    expect(await postWorkoutSheet(URL, 't', payload)).toEqual({ ok: false, problem: 'rejected', detail: 'Exceeded' });
    // Google's sign-in page or an error page is not the script's answer.
    fetchMock.mockResolvedValueOnce({ ok: true, status: 200, json: async () => { throw new Error('html'); } });
    expect(await postWorkoutSheet(URL, 't', payload)).toMatchObject({ ok: false, problem: 'unavailable' });
    fetchMock.mockResolvedValueOnce(reply({}, 500));
    expect(await postWorkoutSheet(URL, 't', payload)).toMatchObject({ ok: false, problem: 'unavailable' });
  });
});
