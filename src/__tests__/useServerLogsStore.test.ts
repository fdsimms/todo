import { useServerLogsStore } from '../store/useServerLogsStore';
import { markNothingSent, syncAndWait, useSyncStore } from '../store/useSyncStore';
import { dbCountRowsNotHeld } from '../db/database';
import { checkServerLogs, fetchHeldLogs, removeServerLogs } from '../utils/httpSyncTransport';
import { setDemoModeActive } from '../utils/demoState';
import { REMOVAL_CHANGED, STILL_SYNCING } from '../utils/serverLogs';

jest.mock('../db/database', () => ({
  dbCountRowsNotHeld: jest.fn().mockReturnValue(0),
  dbGetDeviceId: jest.fn().mockReturnValue('phone'),
}));
jest.mock('../utils/secureApiKey', () => ({
  SYNC_TOKEN_SECURE_KEY: 'syncServerToken',
  loadSecureKey: jest.fn().mockResolvedValue('a-token'),
}));
jest.mock('../utils/httpSyncTransport', () => ({
  isHttpSyncConfigured: (c: { url: string; token: string }) => !!c.url && !!c.token,
  checkServerLogs: jest.fn(),
  fetchHeldLogs: jest.fn(),
  removeServerLogs: jest.fn(),
}));
jest.mock('../store/useSyncStore', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { create } = require('zustand');
  return {
    useSyncStore: create(() => ({ serverUrl: 'https://sync.example.com' })),
    syncAndWait: jest.fn(),
    markNothingSent: jest.fn(),
  };
});

const store = () => useServerLogsStore.getState();
const config = { url: 'https://sync.example.com', token: 'a-token' };

beforeEach(() => {
  jest.clearAllMocks();
  setDemoModeActive(false);
  (syncAndWait as jest.Mock).mockResolvedValue(true);
  useSyncStore.setState({ serverUrl: config.url });
  useServerLogsStore.setState({ held: { healthLogs: true, journal: true }, busy: null });
});

afterEach(() => setDemoModeActive(false));

describe('refresh', () => {
  it('takes the server\'s word, and counts nothing as sent for a group it does not hold', async () => {
    (fetchHeldLogs as jest.Mock).mockResolvedValue({ healthLogs: true, journal: false });
    await store().refresh();
    expect(store().held).toEqual({ healthLogs: true, journal: false });
    expect((markNothingSent as jest.Mock).mock.calls).toEqual([['journal']]);
  });

  it('offers nothing when the server can\'t be asked', async () => {
    (fetchHeldLogs as jest.Mock).mockRejectedValue(new Error('The sync server returned 404.'));
    await store().refresh();
    expect(store().held).toBeNull();
    expect(markNothingSent).not.toHaveBeenCalled();
  });

  it('drops an answer from a server that has been changed for another', async () => {
    useServerLogsStore.setState({ held: null });
    (fetchHeldLogs as jest.Mock).mockImplementation(async () => {
      useSyncStore.setState({ serverUrl: 'https://other.example.com' });
      return { healthLogs: true, journal: false };
    });
    await store().refresh();
    expect(store().held).toBeNull();
    expect(markNothingSent).not.toHaveBeenCalled();
  });
});

describe('ask', () => {
  it('syncs before it asks, and counts what only the server has', async () => {
    const order: string[] = [];
    (syncAndWait as jest.Mock).mockImplementation(async () => { order.push('sync'); return true; });
    (checkServerLogs as jest.Mock).mockImplementation(async () => { order.push('check'); return { status: 'held', rows: [['mood_logs', 'm', null]], token: 'abc' }; });
    (dbCountRowsNotHeld as jest.Mock).mockReturnValueOnce(1);
    expect(await store().ask('healthLogs')).toEqual({ status: 'confirm', onlyThere: 1, token: 'abc' });
    expect(order).toEqual(['sync', 'check']);
    expect(checkServerLogs).toHaveBeenCalledWith(config, 'healthLogs', 'phone');
    expect(removeServerLogs).not.toHaveBeenCalled();
    expect(store().busy).toBeNull();
  });

  // A run from when the switch was on would send them again after they had gone.
  it('goes no further while a sync is still running', async () => {
    (syncAndWait as jest.Mock).mockResolvedValue(false);
    expect(await store().ask('healthLogs')).toEqual({ status: 'refused', reason: STILL_SYNCING });
    expect(checkServerLogs).not.toHaveBeenCalled();
  });

  it('stops for another device that still sends them', async () => {
    (checkServerLogs as jest.Mock).mockResolvedValue({ status: 'shared', lastSyncedAt: '2026-12-20T12:00:00.000Z' });
    expect(await store().ask('journal')).toEqual({ status: 'refused', reason: expect.stringContaining('Turn off Include journal, dreams and notes') });
  });

  it('puts the row away when there turns out to be nothing', async () => {
    (checkServerLogs as jest.Mock).mockResolvedValue({ status: 'none' });
    expect(await store().ask('journal')).toEqual({ status: 'none' });
    expect(store().held).toEqual({ healthLogs: true, journal: false });
  });

  it('says why when the server fails, and can be tried again', async () => {
    (checkServerLogs as jest.Mock).mockRejectedValue(new Error('The sync server did not respond.'));
    expect(await store().ask('journal')).toEqual({ status: 'refused', reason: 'The sync server did not respond.' });
    expect(store().busy).toBeNull();
  });

  it('runs once for two taps', async () => {
    (checkServerLogs as jest.Mock).mockResolvedValue({ status: 'none' });
    const first = store().ask('journal');
    expect(await store().ask('journal')).toMatchObject({ status: 'refused' });
    await first;
    expect(checkServerLogs).toHaveBeenCalledTimes(1);
  });

  it('reaches no server in demo mode', async () => {
    setDemoModeActive(true);
    expect(await store().ask('healthLogs')).toMatchObject({ status: 'refused' });
    expect(checkServerLogs).not.toHaveBeenCalled();
    expect(syncAndWait).not.toHaveBeenCalled();
  });
});

describe('remove', () => {
  it('removes what was asked about, and starts over with what counts as sent', async () => {
    (removeServerLogs as jest.Mock).mockResolvedValue({ status: 'removed' });
    expect(await store().remove('healthLogs', 'abc')).toEqual({ status: 'removed' });
    expect(removeServerLogs).toHaveBeenCalledWith(config, 'healthLogs', 'phone', 'abc');
    expect(markNothingSent).toHaveBeenCalledWith('healthLogs');
    expect(store().held).toEqual({ healthLogs: false, journal: true });
  });

  it('leaves everything as it was when the entries have changed since', async () => {
    (removeServerLogs as jest.Mock).mockResolvedValue({ status: 'changed' });
    expect(await store().remove('healthLogs', 'abc')).toEqual({ status: 'refused', reason: REMOVAL_CHANGED });
    expect(markNothingSent).not.toHaveBeenCalled();
    expect(store().held).toEqual({ healthLogs: true, journal: true });
  });
});
