import {
  JOIN_DECIDED_KEY,
  joinChoiceNeeded,
  registerSyncReload,
  whenSyncIdle,
  useSyncStore,
  isSyncSupported,
  markHealthLogsWithheld,
  markNothingSent,
  syncAndWait,
  settleHealthLogResend,
  settleServerSnapshot,
  SERVER_SNAPSHOT_SENT_KEY,
  SERVER_SNAPSHOT_EVERY_MS,
  NOTHING_OWED,
  SERVER_HEALTH_RESEND_KEY,
  SERVER_JOURNAL_RESEND_KEY,
  SYNC_EPOCH,
  SYNC_CLAIM_STALE_MS,
  selectSyncBannerProblem,
  describeImageProblem,
} from '../store/useSyncStore';
import { dbEraseForSyncJoin, dbGetSetting, dbGetSyncCursor, dbHasOwnSyncData, dbSetSetting, dbSetSyncCursor } from '../db/database';
import { HEALTH_SYNC_TABLES, JOURNAL_SYNC_TABLES } from '../db/syncTracking';
import { cloudKitTransport, cloudKitUnavailableReason, isCloudKitSyncAvailable } from '../utils/cloudKitTransport';
import { databaseSyncLocal } from '../utils/syncLocal';
import { deleteUnreferencedImages, recipeImagePaths } from '../utils/recipeImageSync';
import { joinAfterErasing, runSyncAll } from '../utils/syncEngine';
import { loadSecureKey, makeSecureKeyReadableWhileLocked, saveSecureKey } from '../utils/secureApiKey';
import { logError } from '../utils/errorLog';
import { emptyApplyReport } from '../utils/syncMerge';

jest.mock('../db/database', () => ({
  dbGetDeviceId: jest.fn().mockReturnValue('phone1'),
  dbGetSetting: jest.fn().mockReturnValue(null),
  dbSetSetting: jest.fn(),
  dbGetSyncCursor: jest.fn().mockReturnValue(null),
  dbSetSyncCursor: jest.fn(),
  dbEraseForSyncJoin: jest.fn(),
  dbHasOwnSyncData: jest.fn().mockReturnValue(true),
}));

jest.mock('../utils/errorLog', () => ({ logError: jest.fn() }));
jest.mock('../utils/cloudKitTransport', () => ({
  CLOUDKIT_SOURCE: 'cloudkit',
  cloudKitTransport: jest.fn().mockReturnValue({}),
  cloudKitUnavailableReason: jest.fn().mockResolvedValue(null),
  isCloudKitSyncAvailable: jest.fn().mockReturnValue(true),
}));

jest.mock('../utils/recipeImageSync', () => ({
  recipeImagePaths: jest.fn().mockReturnValue([]),
  deleteUnreferencedImages: jest.fn(),
}));

jest.mock('../utils/syncLocal', () => ({
  databaseSyncLocal: jest.fn().mockReturnValue({}),
}));

// Only the loop is faked. `summarizeRuns` is the store's own collapse of
// several runs into one status line and is exactly what these cases are about,
// so it stays real.
jest.mock('../utils/syncEngine', () => ({
  ...jest.requireActual('../utils/syncEngine'),
  runSyncAll: jest.fn().mockResolvedValue([]),
  joinAfterErasing: jest.fn(),
}));

jest.mock('../utils/secureApiKey', () => ({
  SYNC_TOKEN_SECURE_KEY: 'syncServerToken',
  SYNC_TOKEN_READABLE_LOCKED_SETTING: 'syncTokenReadableWhileLocked',
  loadSecureKey: jest.fn().mockResolvedValue(''),
  saveSecureKey: jest.fn().mockResolvedValue(true),
  makeSecureKeyReadableWhileLocked: jest.fn().mockResolvedValue(true),
}));

// Real describeApply — it's the store's own report-to-string call and has no
// reason to be faked; the report values below drive what it says.
jest.mock('../utils/syncMerge', () => jest.requireActual('../utils/syncMerge'));

const okResult = (overrides: Partial<ReturnType<typeof emptyApplyReport>> = {}) => ({
  status: 'ok' as const,
  pushed: true,
  applied: { ...emptyApplyReport(), ...overrides },
  unreadable: 0,
  imagesSent: 0,
  imagesReceived: 0,
});

/** One transport's run, as runSyncAll hands them back. */
const runs = (...results: ReturnType<typeof okResult>[] | Record<string, unknown>[]) =>
  results.map(result => ({ transport: 'cloudkit', result }));

/** The state of a device with a payload store configured and no iCloud. */
const withServer = () => {
  (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
  useSyncStore.setState({ enabled: false, serverUrl: 'https://sync.example.com' });
};

beforeEach(() => {
  jest.clearAllMocks();
  (dbGetSetting as jest.Mock).mockReturnValue(null);
  (loadSecureKey as jest.Mock).mockResolvedValue('');
  (makeSecureKeyReadableWhileLocked as jest.Mock).mockResolvedValue(true);
  (cloudKitUnavailableReason as jest.Mock).mockResolvedValue(null);
  (isCloudKitSyncAvailable as jest.Mock).mockReturnValue(true);
  useSyncStore.setState({
    initialized: false,
    enabled: false,
    supported: false,
    phase: 'idle',
    lastSyncedAt: null,
    problem: null,
    lastSummary: null,
    recipeImagesVersion: 0,
    serverUrl: '',
    hasServerToken: false,
    serverHealthLogs: false,
    serverJournal: false,
    serverHeld: false,
  });
  // A device with nothing of its own, so a server set up below syncs at once;
  // the cases about the question turn this on.
  (dbHasOwnSyncData as jest.Mock).mockReturnValue(false);
  (dbGetSyncCursor as jest.Mock).mockReturnValue(null);
  (loadSecureKey as jest.Mock).mockResolvedValue('');
  (saveSecureKey as jest.Mock).mockResolvedValue(true);
});

describe('initialize', () => {
  it('reads the stored flag and last-synced stamp', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'syncEnabled' ? '1' : key === 'syncLastSyncedAt' ? '2026-08-20T00:00:00.000Z' : null
    );
    useSyncStore.getState().initialize();
    const state = useSyncStore.getState();
    expect(state.initialized).toBe(true);
    expect(state.enabled).toBe(true);
    expect(state.supported).toBe(true);
    expect(state.lastSyncedAt).toBe('2026-08-20T00:00:00.000Z');
  });

  it('re-saves a stored token once, readable while locked, and marks it only when that worked', async () => {
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    (makeSecureKeyReadableWhileLocked as jest.Mock).mockResolvedValue(false);
    useSyncStore.getState().initialize();
    await new Promise(resolve => setImmediate(resolve));
    expect(makeSecureKeyReadableWhileLocked).toHaveBeenCalledWith('syncServerToken');
    expect(dbSetSetting).not.toHaveBeenCalledWith('syncTokenReadableWhileLocked', '1');

    (makeSecureKeyReadableWhileLocked as jest.Mock).mockResolvedValue(true);
    useSyncStore.getState().initialize();
    await new Promise(resolve => setImmediate(resolve));
    expect(dbSetSetting).toHaveBeenCalledWith('syncTokenReadableWhileLocked', '1');
  });

  it('leaves a token already moved, and does nothing without one', async () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) =>
      key === 'syncTokenReadableWhileLocked' ? '1' : null);
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.getState().initialize();
    await new Promise(resolve => setImmediate(resolve));
    (dbGetSetting as jest.Mock).mockReturnValue(null);
    (loadSecureKey as jest.Mock).mockResolvedValue('');
    useSyncStore.getState().initialize();
    await new Promise(resolve => setImmediate(resolve));
    expect(makeSecureKeyReadableWhileLocked).not.toHaveBeenCalled();
  });

  it('reads disabled and unsupported the same way', () => {
    (isCloudKitSyncAvailable as jest.Mock).mockReturnValue(false);
    useSyncStore.getState().initialize();
    const state = useSyncStore.getState();
    expect(state.enabled).toBe(false);
    expect(state.supported).toBe(false);
  });
});

describe('setEnabled', () => {
  it('writes the flag, then checks the account and runs a sync', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    await useSyncStore.getState().setEnabled(true);
    expect(dbSetSetting).toHaveBeenCalledWith('syncEnabled', '1');
    expect(cloudKitUnavailableReason).toHaveBeenCalled();
    expect(runSyncAll).toHaveBeenCalled();
    expect(useSyncStore.getState().enabled).toBe(true);
    expect(useSyncStore.getState().phase).toBe('idle');
  });

  it('stops at the account check and records why, without starting a sync', async () => {
    (cloudKitUnavailableReason as jest.Mock).mockResolvedValue('Sign in to iCloud to turn this on.');
    await useSyncStore.getState().setEnabled(true);
    expect(useSyncStore.getState().problem).toBe('Sign in to iCloud to turn this on.');
    expect(runSyncAll).not.toHaveBeenCalled();
  });

  it('writes the flag and clears the problem without syncing when turned off', async () => {
    useSyncStore.setState({ problem: 'Sync failed.' });
    await useSyncStore.getState().setEnabled(false);
    expect(dbSetSetting).toHaveBeenCalledWith('syncEnabled', '0');
    expect(useSyncStore.getState().enabled).toBe(false);
    expect(useSyncStore.getState().problem).toBeNull();
    expect(cloudKitUnavailableReason).not.toHaveBeenCalled();
    expect(runSyncAll).not.toHaveBeenCalled();
  });
});

describe('joinChoiceNeeded', () => {
  beforeEach(() => (dbHasOwnSyncData as jest.Mock).mockReturnValue(true));

  it('asks a device with data of its own that has never synced there', () => {
    expect(joinChoiceNeeded('icloud')).toBe(true);
    expect(joinChoiceNeeded('server')).toBe(true);
  });

  it('asks only about the destination this device has never synced with', () => {
    (dbGetSyncCursor as jest.Mock).mockImplementation((key: string) => (key === 'cloudkit:pull' ? '7' : null));
    expect(joinChoiceNeeded('icloud')).toBe(false);
    expect(joinChoiceNeeded('server')).toBe(true);
  });

  it('does not ask once the device has chosen, or when it has nothing to send', () => {
    (dbGetSetting as jest.Mock).mockImplementation((key: string) => (key === JOIN_DECIDED_KEY ? '1' : null));
    expect(joinChoiceNeeded('server')).toBe(false);

    (dbGetSetting as jest.Mock).mockReturnValue(null);
    (dbHasOwnSyncData as jest.Mock).mockReturnValue(false);
    expect(joinChoiceNeeded('icloud')).toBe(false);
  });
});

describe('a sync server on a device with data of its own', () => {
  beforeEach(() => (dbHasOwnSyncData as jest.Mock).mockReturnValue(true));

  it('is held, and sent nothing, until the device chooses', async () => {
    withServer();
    useSyncStore.getState().setServerUrl('https://sync.example.com');
    useSyncStore.setState({ hasServerToken: true });
    useSyncStore.getState().setServerUrl('https://sync.example.com');
    expect(useSyncStore.getState().serverHeld).toBe(true);

    await useSyncStore.getState().syncNow();
    expect(runSyncAll).not.toHaveBeenCalled();
  });

  it('keeping the data records the choice and syncs the server', async () => {
    withServer();
    useSyncStore.setState({ hasServerToken: true, serverHeld: true });
    (dbSetSetting as jest.Mock).mockImplementation((key: string, value: string) => {
      if (key === JOIN_DECIDED_KEY) (dbGetSetting as jest.Mock).mockImplementation((k: string) => (k === JOIN_DECIDED_KEY ? value : null));
    });
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));

    await useSyncStore.getState().keepAndJoin('server');

    expect(dbSetSetting).toHaveBeenCalledWith(JOIN_DECIDED_KEY, '1');
    expect(useSyncStore.getState().serverHeld).toBe(false);
    expect((runSyncAll as jest.Mock).mock.calls[0][0]).toHaveLength(1);
    (dbSetSetting as jest.Mock).mockReset();
  });
});

describe('eraseAndJoin', () => {
  /** Runs the erase callback the way the engine does, then reports a run. */
  const joinWith = (run: Record<string, unknown>) =>
    (joinAfterErasing as jest.Mock).mockImplementation(async (_t, _l, erase: () => void) => {
      erase();
      return { status: 'joined', run };
    });

  it('stops at the account check without erasing anything', async () => {
    (cloudKitUnavailableReason as jest.Mock).mockResolvedValue('Sign in to iCloud on this device to sync.');
    const outcome = await useSyncStore.getState().eraseAndJoin('icloud', jest.fn());
    expect(outcome).toEqual({ status: 'failed', reason: 'Sign in to iCloud on this device to sync.' });
    expect(joinAfterErasing).not.toHaveBeenCalled();
    expect(useSyncStore.getState().enabled).toBe(false);
  });

  it('refuses a server with no token without erasing anything', async () => {
    useSyncStore.setState({ serverUrl: 'https://sync.example.com' });
    const outcome = await useSyncStore.getState().eraseAndJoin('server', jest.fn());
    expect(outcome.status).toBe('failed');
    expect(joinAfterErasing).not.toHaveBeenCalled();
  });

  it('leaves sync off when the destination holds nothing', async () => {
    (joinAfterErasing as jest.Mock).mockResolvedValue({ status: 'nothing-to-join' });
    const outcome = await useSyncStore.getState().eraseAndJoin('icloud', jest.fn());
    expect(outcome.status).toBe('nothing-to-join');
    expect(dbSetSetting).not.toHaveBeenCalledWith('syncEnabled', '1');
    expect(dbSetSetting).not.toHaveBeenCalledWith(JOIN_DECIDED_KEY, '1');
    expect(useSyncStore.getState().phase).toBe('idle');
  });

  it('erases, hands over the erased events, turns sync on and runs an ordinary sync after', async () => {
    joinWith(okResult());
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    const events = { removedMealEvents: [], removedTaskEvents: [{ eventId: 'e1', externalId: null }] };
    const order: string[] = [];
    (dbEraseForSyncJoin as jest.Mock).mockImplementation(() => { order.push('erase'); return events; });
    const afterErase = jest.fn(() => order.push('reload'));

    const outcome = await useSyncStore.getState().eraseAndJoin('icloud', afterErase);

    expect(outcome).toEqual({ status: 'joined' });
    expect(order).toEqual(['erase', 'reload']);
    expect(afterErase).toHaveBeenCalledWith(events);
    // The sharing report the erase took, written again under the new id.
    expect(dbSetSetting).toHaveBeenCalledWith('syncServerSharing:phone1', expect.any(String));
    expect(dbSetSetting).toHaveBeenCalledWith('syncEnabled', '1');
    expect(dbSetSetting).toHaveBeenCalledWith(JOIN_DECIDED_KEY, '1');
    expect(useSyncStore.getState().enabled).toBe(true);
    expect(runSyncAll).toHaveBeenCalled();
  });

  it('deletes the photo files the erased recipes used once the join is done', async () => {
    (recipeImagePaths as jest.Mock).mockReturnValue(['/photos/a.jpg']);
    joinWith(okResult());
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    await useSyncStore.getState().eraseAndJoin('icloud', jest.fn());
    expect(deleteUnreferencedImages).toHaveBeenCalledWith(['/photos/a.jpg']);
  });

  it('keeps sync on and says why when the run after the erase failed', async () => {
    joinWith({ ...okResult(), status: 'failed', reason: 'Couldn’t reach iCloud.' });
    (runSyncAll as jest.Mock).mockResolvedValue(runs({ ...okResult(), status: 'failed', reason: 'Couldn’t reach iCloud.' }));
    const outcome = await useSyncStore.getState().eraseAndJoin('icloud', jest.fn());
    expect(outcome.status).toBe('joined');
    expect(useSyncStore.getState().enabled).toBe(true);
    expect(useSyncStore.getState().problem).toContain('Couldn’t reach iCloud.');
  });

  it('reports a throw before the erase as a failure that erased nothing', async () => {
    (joinAfterErasing as jest.Mock).mockImplementation(async (_t, _l, erase: () => void) => {
      // Once: clearAllMocks keeps an implementation, so a lasting one fails every erase test after this.
      (dbEraseForSyncJoin as jest.Mock).mockImplementationOnce(() => { throw new Error('disk full'); });
      erase();
      return { status: 'joined', run: okResult() };
    });
    const outcome = await useSyncStore.getState().eraseAndJoin('icloud', jest.fn());
    expect(outcome).toEqual({ status: 'failed', reason: 'disk full' });
    expect(useSyncStore.getState().enabled).toBe(false);
    expect(deleteUnreferencedImages).not.toHaveBeenCalled();
  });

  it('refuses while a sync is running', async () => {
    useSyncStore.setState({ phase: 'syncing' });
    const outcome = await useSyncStore.getState().eraseAndJoin('icloud', jest.fn());
    expect(outcome.status).toBe('failed');
    expect(joinAfterErasing).not.toHaveBeenCalled();
  });
});

describe('syncNow', () => {
  it('refuses to run when nothing is configured', async () => {
    // No longer "the feature is off": the iCloud flag is one destination of
    // two, and what decides is whether any transport is set up at all.
    useSyncStore.setState({ enabled: false, serverUrl: '' });
    const result = await useSyncStore.getState().syncNow();
    expect(result).toBeNull();
    expect(runSyncAll).not.toHaveBeenCalled();
  });

  it('refuses a second run while one is already in flight', async () => {
    useSyncStore.setState({ enabled: true, phase: 'syncing' });
    const result = await useSyncStore.getState().syncNow();
    expect(result).toBeNull();
    expect(runSyncAll).not.toHaveBeenCalled();
  });

  it('never runs two at once when a second call lands while the transports are still being read', async () => {
    // The foreground hook syncs on mount and again on 'active'; both used to
    // pass the phase check during the keychain read and run the loop twice,
    // interleaved.
    let running = 0;
    let overlapped = false;
    (runSyncAll as jest.Mock).mockImplementation(async () => {
      running++;
      if (running > 1) overlapped = true;
      await Promise.resolve();
      running--;
      return runs(okResult());
    });
    withServer();

    const [first, second] = await Promise.all([
      useSyncStore.getState().syncNow(),
      useSyncStore.getState().syncNow(),
    ]);

    expect(overlapped).toBe(false);
    // The second call is the running one going round once more, since it may
    // have read its push window before whatever prompted the call.
    expect(runSyncAll).toHaveBeenCalledTimes(2);
    expect([first, second].filter(r => r === null)).toHaveLength(1);

    // And the claim is released, so the next sync runs.
    await useSyncStore.getState().syncNow();
    expect(runSyncAll).toHaveBeenCalledTimes(3);
    (runSyncAll as jest.Mock).mockReset().mockResolvedValue([]);
  });

  // A silent push has to know its sync is over before telling iOS so, and a
  // syncNow that lands mid-run returns at once with its work still to come.
  it('waits for the running sync, follow-up round included, when asked whether it is idle', async () => {
    const order: string[] = [];
    (runSyncAll as jest.Mock).mockImplementation(async () => {
      await Promise.resolve();
      order.push('ran');
      return runs(okResult());
    });
    withServer();

    const first = useSyncStore.getState().syncNow();
    const second = await useSyncStore.getState().syncNow();
    await whenSyncIdle();
    order.push('idle');
    await first;

    expect(second).toBeNull();
    expect(order).toEqual(['ran', 'ran', 'idle']);
    (runSyncAll as jest.Mock).mockReset().mockResolvedValue([]);
  });

  it('is idle at once when nothing is running', async () => {
    await expect(whenSyncIdle()).resolves.toBeUndefined();
  });

  it('goes round at most a few times however often it is asked mid-run', async () => {
    (runSyncAll as jest.Mock).mockImplementation(async () => {
      void useSyncStore.getState().syncNow();
      return runs(okResult());
    });
    withServer();

    await useSyncStore.getState().syncNow();

    expect(runSyncAll).toHaveBeenCalledTimes(3);
    (runSyncAll as jest.Mock).mockReset().mockResolvedValue([]);
  });

  // A CloudKit call has no timeout, and iOS can suspend the app mid-call, so a
  // sync can hold the claim forever. Only a cold start used to clear it.
  describe('a sync that never settles', () => {
    afterEach(async () => {
      jest.restoreAllMocks();
      (runSyncAll as jest.Mock).mockReset().mockResolvedValue([]);
      // The claim is module state: a case that left a hung run behind would
      // hand the next one a sync that is already "running".
      const later = jest.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * SYNC_CLAIM_STALE_MS);
      await useSyncStore.getState().syncNow();
      later.mockRestore();
    });

    it('is left alone until it has held the claim for the stale window', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      (runSyncAll as jest.Mock).mockImplementation(() => new Promise(() => {}));
      withServer();

      void useSyncStore.getState().syncNow();
      await Promise.resolve();
      now.mockReturnValue(1_000_000 + SYNC_CLAIM_STALE_MS - 1);
      const early = await useSyncStore.getState().syncNow();

      expect(early).toBeNull();
      expect(runSyncAll).toHaveBeenCalledTimes(1);
    });

    it('is abandoned by the next syncNow, which then runs', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      (runSyncAll as jest.Mock).mockImplementationOnce(() => new Promise(() => {}));
      (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
      withServer();

      void useSyncStore.getState().syncNow();
      await Promise.resolve();
      now.mockReturnValue(1_000_000 + SYNC_CLAIM_STALE_MS + 1);
      await useSyncStore.getState().syncNow();

      expect(runSyncAll).toHaveBeenCalledTimes(2);
      expect(useSyncStore.getState().phase).toBe('idle');
    });

    it('does not release the claim of the run that replaced it when it finally finishes', async () => {
      const now = jest.spyOn(Date, 'now').mockReturnValue(1_000_000);
      let finishLate: (v: unknown) => void = () => {};
      let finishSecond: (v: unknown) => void = () => {};
      (runSyncAll as jest.Mock)
        .mockImplementationOnce(() => new Promise(r => { finishLate = r; }))
        .mockImplementationOnce(() => new Promise(r => { finishSecond = r; }));
      withServer();

      const late = useSyncStore.getState().syncNow();
      await Promise.resolve();
      now.mockReturnValue(1_000_000 + SYNC_CLAIM_STALE_MS + 1);
      const second = useSyncStore.getState().syncNow();
      await new Promise(r => setImmediate(r));

      finishLate(runs(okResult()));
      await late;
      await new Promise(r => setImmediate(r));
      // The replacement is still running, so a third call must not start one.
      expect(await useSyncStore.getState().syncNow()).toBeNull();
      expect(useSyncStore.getState().phase).toBe('syncing');
      expect(runSyncAll).toHaveBeenCalledTimes(2);

      finishSecond(runs(okResult()));
      await second;
      expect(useSyncStore.getState().phase).toBe('idle');
    });
  });

  // The reload runs as each transport's rows land (runSync's onApplied), so
  // the store hands it to the loop rather than calling it once at the end.
  it('hands the registered reload to the sync loop', async () => {
    const reload = jest.fn();
    registerSyncReload(reload);
    useSyncStore.setState({ enabled: true });

    (runSyncAll as jest.Mock).mockImplementation(async (_t, _l, onApplied: (a: unknown) => void) => {
      onApplied(okResult({ updated: 1, mealEntryIds: ['m1'] }).applied);
      return runs(okResult({ updated: 1, mealEntryIds: ['m1'] }));
    });
    await useSyncStore.getState().syncNow();

    expect(reload).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledWith(expect.objectContaining({ mealEntryIds: ['m1'] }));
    (runSyncAll as jest.Mock).mockReset().mockResolvedValue([]);
  });

  it('does not reload again after the loop for what it already reloaded', async () => {
    const reload = jest.fn();
    registerSyncReload(reload);
    useSyncStore.setState({ enabled: true });

    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult({ updated: 1 })));
    await useSyncStore.getState().syncNow();

    expect(reload).not.toHaveBeenCalled();
  });

  it('records the summary and clears any problem on a clean result', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult({ inserted: 3, updated: 1 })));
    useSyncStore.setState({ enabled: true, problem: 'Sync failed.' });
    const result = await useSyncStore.getState().syncNow();
    expect(result?.ok).toBe(true);
    expect(dbSetSetting).toHaveBeenCalledWith('syncLastSyncedAt', expect.any(String));
    const state = useSyncStore.getState();
    expect(state.problem).toBeNull();
    expect(state.lastSummary).toBe('3 added, 1 updated');
    expect(state.phase).toBe('idle');
  });

  it('names an unreadable batch as the problem even on an otherwise clean sync', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs({ ...okResult(), unreadable: 2 }));
    useSyncStore.setState({ enabled: true });
    await useSyncStore.getState().syncNow();
    expect(useSyncStore.getState().problem).toBe('Some changes need a newer version of the app.');
  });

  // #2704: a photo can arrive in a sync that changes no row, so the recipe
  // screens are told separately, and without a reload of every store.
  it('tells the recipe screens when photos arrived, without reloading the stores for them', async () => {
    const reload = jest.fn();
    registerSyncReload(reload);
    (runSyncAll as jest.Mock).mockResolvedValue(runs({ ...okResult(), imagesReceived: 2 }));
    useSyncStore.setState({ enabled: true });

    await useSyncStore.getState().syncNow();
    expect(useSyncStore.getState().recipeImagesVersion).toBe(1);
    expect(reload).not.toHaveBeenCalled();

    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    await useSyncStore.getState().syncNow();
    expect(useSyncStore.getState().recipeImagesVersion).toBe(1);
  });

  it('says a missing CloudKit schema will not retry, and shows a problem on Today until dismissed', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(
      runs({ ...okResult(), imageProblem: 'cloudkit: Error saving record <CKRecordID: 0x1; recordName=a.jpg> to server: Cannot create new type RecipeImage in production schema' })
    );
    useSyncStore.setState({ enabled: true, dismissedProblem: null });
    await useSyncStore.getState().syncNow();
    const { problem } = useSyncStore.getState();
    expect(problem).toContain('retrying won’t help');
    expect(problem).not.toContain('CKRecordID');
    expect(problem).not.toContain('retry on the next sync');
    expect(selectSyncBannerProblem(useSyncStore.getState())).toBe(problem);

    useSyncStore.getState().dismissProblem();
    expect(selectSyncBannerProblem(useSyncStore.getState())).toBeNull();

    // The same photo problem with different CloudKit detail (record ids change
    // every sync) stays dismissed.
    useSyncStore.setState({ problem: describeImageProblem('Cannot create new type RecipeImage in production schema <CKRecord: 0xABC>') });
    expect(selectSyncBannerProblem(useSyncStore.getState())).toBeNull();

    // So does a photo that didn't send, whatever CloudKit said about it this time.
    useSyncStore.setState({ problem: describeImageProblem('Payload too large <CKRecordID: 0x1>'), dismissedProblem: null });
    useSyncStore.getState().dismissProblem();
    useSyncStore.setState({ problem: describeImageProblem('Payload too large <CKRecordID: 0x2>') });
    expect(selectSyncBannerProblem(useSyncStore.getState())).toBeNull();

    // A different problem shows again after an earlier one was dismissed.
    useSyncStore.setState({ problem: 'Couldn’t check your iCloud account.' });
    expect(selectSyncBannerProblem(useSyncStore.getState())).toBe('Couldn’t check your iCloud account.');
  });

  it('logs a photo problem once, not on every sync, and again after photos have sent', async () => {
    useSyncStore.setState({ enabled: true });
    const logged = () => (logError as jest.Mock).mock.calls.length;
    const sync = async (imageProblem?: string) => {
      (runSyncAll as jest.Mock).mockResolvedValue(runs({ ...okResult(), ...(imageProblem ? { imageProblem } : {}) }));
      await useSyncStore.getState().syncNow();
    };
    await sync();
    const before = logged();
    await sync('Payload too large <CKRecordID: 0x1>');
    await sync('Payload too large <CKRecordID: 0x2>');
    expect(logged()).toBe(before + 1);
    await sync();
    await sync('Payload too large <CKRecordID: 0x3>');
    expect(logged()).toBe(before + 2);
  });

  it('names photos that did not send, without calling a sync whose rows went a failure', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs({ ...okResult(), imageProblem: 'Payload too large' }));
    useSyncStore.setState({ enabled: true });
    const result = await useSyncStore.getState().syncNow();
    expect(result?.ok).toBe(true);
    expect(dbSetSetting).toHaveBeenCalledWith('syncLastSyncedAt', expect.any(String));
    // CloudKit's own error goes to the error log, not the sentence: it would
    // change every sync and bring a dismissed banner back.
    expect(useSyncStore.getState().problem).toBe('Some recipe photos didn’t send. They’ll retry on the next sync.');
  });

  it('records a failure reason and leaves lastSyncedAt untouched', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs({
      status: 'failed', pushed: false, applied: emptyApplyReport(), unreadable: 0, reason: 'Network unavailable.',
    }));
    useSyncStore.setState({ enabled: true, lastSyncedAt: '2026-08-01T00:00:00.000Z' });
    await useSyncStore.getState().syncNow();
    const state = useSyncStore.getState();
    // Named by transport, because with two destinations "Sync failed" does not
    // say which one to go and look at.
    expect(state.problem).toBe('cloudkit: Network unavailable.');
    expect(state.lastSyncedAt).toBe('2026-08-01T00:00:00.000Z');
    expect(dbSetSetting).not.toHaveBeenCalled();
  });

  it('always returns the phase to idle, even when the loop throws', async () => {
    (runSyncAll as jest.Mock).mockRejectedValueOnce(new Error('boom'));
    useSyncStore.setState({ enabled: true });
    await expect(useSyncStore.getState().syncNow()).rejects.toThrow('boom');
    expect(useSyncStore.getState().phase).toBe('idle');
  });
});

describe('the payload store as a second destination', () => {
  it('syncs with a server configured even though iCloud is off', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    withServer();

    expect(await useSyncStore.getState().syncNow()).not.toBeNull();
    // One transport, not two: iCloud is off, so only the server is reached.
    expect((runSyncAll as jest.Mock).mock.calls[0][0]).toHaveLength(1);
  });

  it('needs both the address and the token before it counts as configured', async () => {
    (loadSecureKey as jest.Mock).mockResolvedValue('');
    useSyncStore.setState({ enabled: false, serverUrl: 'https://sync.example.com' });

    expect(await useSyncStore.getState().syncNow()).toBeNull();
    expect(runSyncAll).not.toHaveBeenCalled();
  });

  it('runs both destinations when both are set up', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.setState({ enabled: true, serverUrl: 'https://sync.example.com' });

    await useSyncStore.getState().syncNow();
    expect((runSyncAll as jest.Mock).mock.calls[0][0]).toHaveLength(2);
  });

  it('stores the address but never the token', async () => {
    useSyncStore.getState().setServerUrl('  https://sync.example.com  ');
    expect(dbSetSetting).toHaveBeenCalledWith('syncServerUrl', 'https://sync.example.com');

    await useSyncStore.getState().setServerToken('a-token');
    // The token goes to the keychain. A settings row would sync, which would
    // hand the credential to every device through the store it authenticates.
    expect(saveSecureKey).toHaveBeenCalledWith('syncServerToken', 'a-token', { readableWhileLocked: true });
    expect(dbSetSetting).not.toHaveBeenCalledWith('syncServerToken', expect.anything());
    expect(useSyncStore.getState().hasServerToken).toBe(true);
  });
});

/**
 * Settings and cursors in a Map, so a test can read back what a step wrote.
 * The server's push cursor is stored under `server:push`.
 */
const storedSettings = () => {
  const settings = new Map<string, string>();
  const cursors = new Map<string, string>();
  (dbGetSetting as jest.Mock).mockImplementation((k: string) => settings.get(k) ?? null);
  (dbSetSetting as jest.Mock).mockImplementation((k: string, v: string) => settings.set(k, v));
  (dbGetSyncCursor as jest.Mock).mockImplementation((k: string) => cursors.get(k) ?? null);
  (dbSetSyncCursor as jest.Mock).mockImplementation((k: string, v: string) => cursors.set(k, v));
  return { settings, cursors };
};

const transportsPassed = (): { withhold?: { tables: readonly string[]; sendsDeletions?: boolean } }[] =>
  (runSyncAll as jest.Mock).mock.calls[0][0];

describe('health logs', () => {
  it('are never sent to iCloud', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    useSyncStore.setState({ enabled: true });

    await useSyncStore.getState().syncNow();
    expect(transportsPassed()[0].withhold?.tables).toEqual([...HEALTH_SYNC_TABLES, ...JOURNAL_SYNC_TABLES]);
  });

  it('are withheld from the server by default, and so is the journal', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    withServer();

    await useSyncStore.getState().syncNow();
    expect(transportsPassed()[0].withhold?.tables).toEqual([...HEALTH_SYNC_TABLES, ...JOURNAL_SYNC_TABLES]);
  });

  it('go to the server once the switch is on, while iCloud still withholds them and the journal stays back', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.setState({ enabled: true, serverUrl: 'https://sync.example.com', serverHealthLogs: true });

    await useSyncStore.getState().syncNow();
    const [icloud, server] = transportsPassed();
    expect(icloud.withhold).toBeDefined();
    expect(server.withhold?.tables).toEqual(JOURNAL_SYNC_TABLES);
  });

  it('and the journal send their deletions to the server while held back from it, and never to iCloud', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.setState({ enabled: true, serverUrl: 'https://sync.example.com' });

    await useSyncStore.getState().syncNow();
    const [icloud, server] = transportsPassed();
    expect(server.withhold).toMatchObject({ tables: [...HEALTH_SYNC_TABLES, ...JOURNAL_SYNC_TABLES], sendsDeletions: true });
    expect(icloud.withhold?.sendsDeletions).toBeUndefined();
  });

  it('switch is stored per device and read back on launch', () => {
    const { settings } = storedSettings();
    useSyncStore.getState().setServerHealthLogs(true);
    expect(settings.get('syncServerHealthLogs')).toBe('1');

    useSyncStore.setState({ serverHealthLogs: false });
    useSyncStore.getState().initialize();
    expect(useSyncStore.getState().serverHealthLogs).toBe(true);
  });

  it('turned on rewinds nothing until the next sync, which is when it is safe to', async () => {
    const { cursors } = storedSettings();
    cursors.set('server:push', '2026-09-01T00:00:00.000Z');

    useSyncStore.getState().setServerHealthLogs(true);
    // A run already in the air would write its own cursor over a rewind made now.
    expect(cursors.get('server:push')).toBe('2026-09-01T00:00:00.000Z');

    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.setState({ serverUrl: 'https://sync.example.com' });
    await useSyncStore.getState().syncNow();
    expect(cursors.get('server:push')).toBe(SYNC_EPOCH);
  });
});

describe('the journal', () => {
  it('goes to the server on its own switch, separately from health logs', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.setState({ enabled: true, serverUrl: 'https://sync.example.com', serverJournal: true });

    await useSyncStore.getState().syncNow();
    const [icloud, server] = transportsPassed();
    expect(icloud.withhold?.tables).toEqual(expect.arrayContaining(JOURNAL_SYNC_TABLES));
    expect(server.withhold?.tables).toEqual(HEALTH_SYNC_TABLES);
  });

  it('sends nothing held back once both switches are on', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.setState({ serverUrl: 'https://sync.example.com', serverHealthLogs: true, serverJournal: true });

    await useSyncStore.getState().syncNow();
    expect(transportsPassed()[0].withhold).toBeUndefined();
  });

  it('stores its switch per device and keeps its own resend mark', async () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-09-01T00:00:00.000Z');
    useSyncStore.setState({ serverJournal: true });
    settings.set('syncServerJournalResendFrom', NOTHING_OWED);

    useSyncStore.getState().setServerJournal(false);
    expect(settings.get('syncServerJournal')).toBe('0');
    expect(settings.get('syncServerJournalResendFrom')).toBe('2026-09-01T00:00:00.000Z');
    // The health logs' mark is untouched by the journal's switch.
    expect(settings.get(SERVER_HEALTH_RESEND_KEY)).toBeUndefined();

    // Back on: the next sync rewinds to where the journal was last held back.
    useSyncStore.getState().setServerJournal(true);
    cursors.set('server:push', '2026-09-20T00:00:00.000Z');
    // A device that has synced lately; with no record, the monthly full resend
    // (settleServerSnapshot) would rewind to the start first.
    settings.set(SERVER_SNAPSHOT_SENT_KEY, new Date().toISOString());
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.setState({ serverUrl: 'https://sync.example.com' });
    await useSyncStore.getState().syncNow();
    expect(cursors.get('server:push')).toBe('2026-09-01T00:00:00.000Z');
    expect(settings.get('syncServerJournalResendFrom')).toBe(NOTHING_OWED);
  });
});

describe('the sharing report', () => {
  it('records each switch under this device\'s own key as it changes', () => {
    const { settings } = storedSettings();
    useSyncStore.setState({ serverHealthLogs: false, serverJournal: false });

    useSyncStore.getState().setServerJournal(true);
    expect(JSON.parse(settings.get('syncServerSharing:phone1')!)).toEqual({ healthLogs: false, journal: true });

    useSyncStore.getState().setServerHealthLogs(true);
    expect(JSON.parse(settings.get('syncServerSharing:phone1')!)).toEqual({ healthLogs: true, journal: true });
  });

  it('is written at launch for an install that never had one, and not rewritten when unchanged', () => {
    const { settings } = storedSettings();
    settings.set('syncServerJournal', '1');

    useSyncStore.getState().initialize();
    expect(JSON.parse(settings.get('syncServerSharing:phone1')!)).toEqual({ healthLogs: false, journal: true });

    (dbSetSetting as jest.Mock).mockClear();
    useSyncStore.getState().initialize();
    expect(dbSetSetting).not.toHaveBeenCalledWith('syncServerSharing:phone1', expect.anything());
  });

  it('goes to the server and never to iCloud, every device\'s report included', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.setState({ enabled: true, serverUrl: 'https://sync.example.com', serverHealthLogs: true, serverJournal: true });

    await useSyncStore.getState().syncNow();
    const [icloud, server] = (runSyncAll as jest.Mock).mock.calls[0][0];
    expect(icloud.withhold.settingKeyPrefixes).toEqual(['syncServerSharing:']);
    expect(server.withhold).toBeUndefined();
  });
});

describe('recipe photos', () => {
  it('go to iCloud but not to the sync server', async () => {
    (runSyncAll as jest.Mock).mockResolvedValue(runs(okResult()));
    (loadSecureKey as jest.Mock).mockResolvedValue('a-token');
    useSyncStore.setState({ enabled: true, serverUrl: 'https://sync.example.com', serverHealthLogs: true });

    await useSyncStore.getState().syncNow();
    const [icloud, server] = (runSyncAll as jest.Mock).mock.calls[0][0];
    expect(icloud.sendsImages).toBeUndefined();
    expect(server.sendsImages).toBe(false);
  });
});

describe('settleHealthLogResend', () => {
  it('rewinds to the very start when nothing was ever sent', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-09-01T00:00:00.000Z');

    settleHealthLogResend();
    expect(cursors.get('server:push')).toBe(SYNC_EPOCH);
    expect(settings.get(SERVER_HEALTH_RESEND_KEY)).toBe(NOTHING_OWED);
  });

  it('rewinds to where withholding began', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-09-01T00:00:00.000Z');
    settings.set(SERVER_HEALTH_RESEND_KEY, '2026-08-01T00:00:00.000Z');

    settleHealthLogResend();
    expect(cursors.get('server:push')).toBe('2026-08-01T00:00:00.000Z');
  });

  it('does nothing once caught up', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-09-01T00:00:00.000Z');
    settings.set(SERVER_HEALTH_RESEND_KEY, NOTHING_OWED);

    settleHealthLogResend();
    expect(cursors.get('server:push')).toBe('2026-09-01T00:00:00.000Z');
  });

  it('never moves a cursor forward, and leaves a server never synced to read everything', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-07-01T00:00:00.000Z');
    settings.set(SERVER_HEALTH_RESEND_KEY, '2026-08-01T00:00:00.000Z');
    settleHealthLogResend();
    expect(cursors.get('server:push')).toBe('2026-07-01T00:00:00.000Z');

    cursors.clear();
    settings.delete(SERVER_HEALTH_RESEND_KEY);
    settleHealthLogResend();
    expect(cursors.has('server:push')).toBe(false);
  });
});

describe('settleServerSnapshot', () => {
  const NOW = new Date('2026-11-04T12:00:00.000Z');
  const ago = (days: number) => new Date(NOW.getTime() - days * 24 * 3_600_000).toISOString();

  it('sends everything again once a month has passed since the last time', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-11-01T00:00:00.000Z');
    settings.set(SERVER_SNAPSHOT_SENT_KEY, ago(31));

    settleServerSnapshot(NOW);
    expect(cursors.get('server:push')).toBe(SYNC_EPOCH);
    expect(settings.get(SERVER_SNAPSHOT_SENT_KEY)).toBe(NOW.toISOString());
  });

  it('leaves the cursor alone inside the month', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-11-01T00:00:00.000Z');
    settings.set(SERVER_SNAPSHOT_SENT_KEY, ago(29));

    settleServerSnapshot(NOW);
    expect(cursors.get('server:push')).toBe('2026-11-01T00:00:00.000Z');
    expect(settings.get(SERVER_SNAPSHOT_SENT_KEY)).toBe(ago(29));
  });

  it('treats a device that pushed before this was recorded as due, since the window may have forgotten rows', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-11-01T00:00:00.000Z');

    settleServerSnapshot(NOW);
    expect(cursors.get('server:push')).toBe(SYNC_EPOCH);
    expect(settings.get(SERVER_SNAPSHOT_SENT_KEY)).toBe(NOW.toISOString());
  });

  it('only starts the clock for a server never pushed to, whose first push is everything anyway', () => {
    const { settings, cursors } = storedSettings();

    settleServerSnapshot(NOW);
    expect(cursors.has('server:push')).toBe(false);
    expect(settings.get(SERVER_SNAPSHOT_SENT_KEY)).toBe(NOW.toISOString());

    // And does not restart it on the next run.
    settleServerSnapshot(new Date(NOW.getTime() + 1000));
    expect(settings.get(SERVER_SNAPSHOT_SENT_KEY)).toBe(NOW.toISOString());
  });

  it('is a month, so it stays well inside the 90 days the server keeps', () => {
    expect(SERVER_SNAPSHOT_EVERY_MS).toBe(30 * 24 * 3_600_000);
  });
});

describe('markNothingSent', () => {
  it.each([['healthLogs', SERVER_HEALTH_RESEND_KEY], ['journal', SERVER_JOURNAL_RESEND_KEY]] as const)(
    'has turning %s back on send all of it again', (kind, key) => {
      (dbGetSetting as jest.Mock).mockReturnValue('2026-08-01T00:00:00.000Z');
      markNothingSent(kind);
      expect(dbSetSetting).toHaveBeenCalledWith(key, SYNC_EPOCH);
    });

  // Null is never sent, NOTHING_OWED is a switch that is on, SYNC_EPOCH is this already done.
  it.each([null, NOTHING_OWED, SYNC_EPOCH])('leaves a mark of %s alone', mark => {
    (dbGetSetting as jest.Mock).mockReturnValue(mark);
    markNothingSent('healthLogs');
    expect(dbSetSetting).not.toHaveBeenCalled();
  });
});

describe('syncAndWait', () => {
  it('says whether the sync ended in time, a failed one included', async () => {
    withServer();
    (runSyncAll as jest.Mock).mockRejectedValueOnce(new Error('offline'));
    expect(await syncAndWait(1_000)).toBe(true);

    let finish!: (r: unknown[]) => void;
    (runSyncAll as jest.Mock).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    expect(await syncAndWait(5)).toBe(false);
    finish([]);
    await whenSyncIdle();
  });
});

describe('markHealthLogsWithheld', () => {
  it('records where the server cursor stood when they were flowing', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-09-01T00:00:00.000Z');
    settings.set(SERVER_HEALTH_RESEND_KEY, NOTHING_OWED);

    markHealthLogsWithheld();
    expect(settings.get(SERVER_HEALTH_RESEND_KEY)).toBe('2026-09-01T00:00:00.000Z');
  });

  it('keeps an earlier mark, which covers more', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-09-01T00:00:00.000Z');
    settings.set(SERVER_HEALTH_RESEND_KEY, '2026-08-01T00:00:00.000Z');

    markHealthLogsWithheld();
    expect(settings.get(SERVER_HEALTH_RESEND_KEY)).toBe('2026-08-01T00:00:00.000Z');
  });

  it('owes everything when the server was never synced', () => {
    const { settings } = storedSettings();
    settings.set(SERVER_HEALTH_RESEND_KEY, NOTHING_OWED);

    markHealthLogsWithheld();
    expect(settings.get(SERVER_HEALTH_RESEND_KEY)).toBe(SYNC_EPOCH);
  });

  it('is what turning the switch off does', () => {
    const { settings, cursors } = storedSettings();
    cursors.set('server:push', '2026-09-01T00:00:00.000Z');
    settings.set(SERVER_HEALTH_RESEND_KEY, NOTHING_OWED);
    useSyncStore.setState({ serverHealthLogs: true });

    useSyncStore.getState().setServerHealthLogs(false);
    expect(settings.get(SERVER_HEALTH_RESEND_KEY)).toBe('2026-09-01T00:00:00.000Z');
    expect(settings.get('syncServerHealthLogs')).toBe('0');
  });
});

describe('isSyncSupported', () => {
  it('mirrors the transport availability check, independent of store state', () => {
    (isCloudKitSyncAvailable as jest.Mock).mockReturnValue(false);
    expect(isSyncSupported()).toBe(false);
    (isCloudKitSyncAvailable as jest.Mock).mockReturnValue(true);
    expect(isSyncSupported()).toBe(true);
  });
});
