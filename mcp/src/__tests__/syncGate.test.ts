import { createSyncGate } from '../syncGate';

/** A sync that stays running until the test lets it finish. */
function controllableSync() {
  const finishers: (() => void)[] = [];
  let running = 0;
  let maxRunning = 0;
  const sync = jest.fn(() => {
    running++;
    maxRunning = Math.max(maxRunning, running);
    return new Promise<void>(resolve => {
      finishers.push(() => {
        running--;
        resolve();
      });
    });
  });
  const finishNext = async () => {
    finishers.shift()?.();
    // Let the gate's own `.then` bookkeeping run.
    await new Promise(r => setImmediate(r));
  };
  return { sync, finishNext, maxRunning: () => maxRunning };
}

const tick = () => new Promise(r => setImmediate(r));

describe('fresh', () => {
  it('syncs on the first read', async () => {
    const sync = jest.fn(async () => {});
    await createSyncGate(sync, 10_000).fresh();
    expect(sync).toHaveBeenCalledTimes(1);
  });

  it('does not sync again within the throttle', async () => {
    let t = 0;
    const sync = jest.fn(async () => {});
    const gate = createSyncGate(sync, 10_000, () => t);
    await gate.fresh();
    t = 9_000;
    await gate.fresh();
    expect(sync).toHaveBeenCalledTimes(1);
    t = 10_001;
    await gate.fresh();
    expect(sync).toHaveBeenCalledTimes(2);
  });

  // The bug: a first sync longer than the throttle let the next read start a
  // second run beside it.
  it('waits out a run in flight rather than starting a second beside it', async () => {
    let t = 0;
    const s = controllableSync();
    const gate = createSyncGate(s.sync, 10_000, () => t);

    const first = gate.fresh();
    await tick();
    t = 60_000;
    let secondDone = false;
    const second = gate.fresh().then(() => { secondDone = true; });
    await tick();

    expect(s.sync).toHaveBeenCalledTimes(1);
    expect(secondDone).toBe(false);

    await s.finishNext();
    await Promise.all([first, second]);
    expect(secondDone).toBe(true);
    expect(s.sync).toHaveBeenCalledTimes(1);
    expect(s.maxRunning()).toBe(1);
  });

  it('answers anyway when the sync fails, and reports the failure', async () => {
    const onError = jest.fn();
    const gate = createSyncGate(async () => { throw new Error('store down'); }, 10_000, Date.now, onError);
    await expect(gate.fresh()).resolves.toBeUndefined();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'store down' }));
  });
});

describe('a sync that never finishes', () => {
  afterEach(() => jest.useRealTimers());

  it('holds a read only as long as readWaitMs, then lets it answer', async () => {
    jest.useFakeTimers();
    const onSlow = jest.fn();
    const gate = createSyncGate(() => new Promise(() => {}), 10_000, Date.now, () => {}, 20_000, onSlow);

    let answered = false;
    const read = gate.fresh().then(() => { answered = true; });
    await jest.advanceTimersByTimeAsync(19_999);
    expect(answered).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await read;
    expect(answered).toBe(true);
    expect(onSlow).toHaveBeenCalledTimes(1);
  });

  it('does not start a second run beside the stuck one when the next read comes', async () => {
    jest.useFakeTimers();
    const sync = jest.fn(() => new Promise<void>(() => {}));
    const gate = createSyncGate(sync, 10_000, Date.now, () => {}, 20_000);

    const first = gate.fresh();
    await jest.advanceTimersByTimeAsync(20_000);
    await first;
    const second = gate.fresh();
    await jest.advanceTimersByTimeAsync(20_000);
    await second;
    expect(sync).toHaveBeenCalledTimes(1);
  });
});

describe('afterWrite', () => {
  it('ignores the throttle', async () => {
    const sync = jest.fn(async () => {});
    const gate = createSyncGate(sync, 10_000, () => 0);
    await gate.fresh();
    await gate.afterWrite();
    expect(sync).toHaveBeenCalledTimes(2);
  });

  it('queues its own run behind one in flight, never overlapping it', async () => {
    const s = controllableSync();
    const gate = createSyncGate(s.sync, 10_000);

    const read = gate.fresh();
    await tick();
    const write = gate.afterWrite();
    await tick();
    // The run in flight read the database before the write, so the write
    // needs a run of its own, and that run waits for the first to finish.
    expect(s.sync).toHaveBeenCalledTimes(1);

    await s.finishNext();
    await read;
    expect(s.sync).toHaveBeenCalledTimes(2);

    await s.finishNext();
    await write;
    expect(s.maxRunning()).toBe(1);
  });

  it('leaves nothing in flight once the queue drains, so the throttle applies again', async () => {
    let t = 0;
    const sync = jest.fn(async () => {});
    const gate = createSyncGate(sync, 10_000, () => t);
    await gate.afterWrite();
    await tick();
    t = 1_000;
    await gate.fresh();
    expect(sync).toHaveBeenCalledTimes(1);
  });
});

describe('afterWrite bound', () => {
  it('resolves true when the push finishes in time', async () => {
    const sync = jest.fn(async () => {});
    expect(await createSyncGate(sync, 10_000, () => 0, undefined, 20_000, undefined, 50).afterWrite()).toBe('sent');
  });

  // The bug: a push that never finished held the write's reply open until the
  // client dropped the connection, which read as a failed write.
  it('resolves false while the push is still running, and the run carries on', async () => {
    const s = controllableSync();
    const slow = jest.fn();
    const gate = createSyncGate(s.sync, 10_000, () => 0, undefined, 20_000, undefined, 20, slow);
    expect(await gate.afterWrite()).toBe('pending');
    expect(slow).toHaveBeenCalledTimes(1);
    expect(s.sync).toHaveBeenCalledTimes(1);
    await s.finishNext();
  });
});

describe('afterWrite failure', () => {
  const outcome = (sync: () => Promise<unknown>) => createSyncGate(sync, 10_000).afterWrite();

  it('reports a run that resolved without sending', async () => {
    expect(await outcome(async () => ({ problem: 'server: Couldn’t send changes.', pushed: false }))).toBe('failed');
  });

  it('reports a run that threw', async () => {
    expect(await outcome(async () => { throw new Error('store down'); })).toBe('failed');
  });

  it('counts a push followed by a failed pull as sent', async () => {
    expect(await outcome(async () => ({ problem: 'server: Couldn’t fetch changes.', pushed: true }))).toBe('sent');
  });

  it('counts a replica with no store configured as sent', async () => {
    expect(await outcome(async () => null)).toBe('sent');
  });
});

describe('exclusive', () => {
  it('waits for the run in flight, and holds back the next one until it ends', async () => {
    const s = controllableSync();
    const gate = createSyncGate(s.sync, 0);
    void gate.fresh();
    await tick();

    let finish!: () => void;
    const work = jest.fn(() => new Promise<string>(resolve => { finish = () => resolve('done'); }));
    const result = gate.exclusive(work);
    await tick();
    expect(work).not.toHaveBeenCalled();

    await s.finishNext();
    expect(work).toHaveBeenCalledTimes(1);
    void gate.afterWrite();
    await tick();
    expect(s.sync).toHaveBeenCalledTimes(1);

    finish();
    expect(await result).toBe('done');
    await tick();
    expect(s.sync).toHaveBeenCalledTimes(2);
    await s.finishNext();
  });

  it('hands its failure to the caller and lets syncs carry on', async () => {
    const sync = jest.fn(async () => {});
    const gate = createSyncGate(sync, 0);
    await expect(gate.exclusive(async () => { throw new Error('no'); })).rejects.toThrow('no');
    await gate.fresh();
    expect(sync).toHaveBeenCalledTimes(1);
  });
});
