import { setDemoModeActive } from '../utils/demoState';
import {
  checkServerLogs,
  fetchHeldLogs,
  httpSyncTransport,
  isHttpSyncConfigured,
  readPullBody,
  removeServerLogs,
  HTTP_SYNC_SOURCE,
  SYNC_BODY_TIMEOUT_MS,
  SYNC_RETRY_DELAY_MS,
  SYNC_REQUEST_TIMEOUT_MS,
} from '../utils/httpSyncTransport';

const config = { url: 'https://sync.example.com', token: 'secret' };

/** The last request fetch was handed, so a test can assert on the wire form. */
let lastRequest: { url: string; init: RequestInit } | null = null;

function mockFetch(response: Partial<Response> & { jsonBody?: unknown }) {
  lastRequest = null;
  global.fetch = jest.fn(async (url: string, init: RequestInit) => {
    lastRequest = { url, init };
    return {
      ok: response.ok ?? true,
      status: response.status ?? 200,
      json: async () => response.jsonBody ?? {},
    } as Response;
  }) as unknown as typeof fetch;
}

beforeEach(() => {
  setDemoModeActive(false);
  mockFetch({});
});

afterEach(() => {
  setDemoModeActive(false);
  jest.restoreAllMocks();
});

describe('isHttpSyncConfigured', () => {
  it('needs both halves', () => {
    // A URL with no token cannot authenticate and a token with no URL has
    // nowhere to go, so neither half alone is a state worth acting on.
    expect(isHttpSyncConfigured(config)).toBe(true);
    expect(isHttpSyncConfigured({ url: config.url })).toBe(false);
    expect(isHttpSyncConfigured({ token: config.token })).toBe(false);
    expect(isHttpSyncConfigured({ url: '  ', token: 'secret' })).toBe(false);
    expect(isHttpSyncConfigured(null)).toBe(false);
  });
});

describe('the transport', () => {
  it('names itself, so its cursors do not collide with iCloud\'s', () => {
    expect(httpSyncTransport(config).name).toBe(HTTP_SYNC_SOURCE);
    expect(HTTP_SYNC_SOURCE).not.toBe('cloudkit');
  });

  it('sends the token and the payload, and tolerates a trailing slash', async () => {
    await httpSyncTransport({ ...config, url: 'https://sync.example.com/' }).push('{"format":1}');

    expect(lastRequest!.url).toBe('https://sync.example.com/sync/push');
    expect((lastRequest!.init.headers as Record<string, string>).authorization).toBe('Bearer secret');
    expect(JSON.parse(lastRequest!.init.body as string)).toEqual({ payload: '{"format":1}' });
  });

  it('passes the cursor through, and omits it when there is none', async () => {
    mockFetch({ jsonBody: { payloads: [], cursor: null } });
    await httpSyncTransport(config).pull(null);
    expect(lastRequest!.url).toBe('https://sync.example.com/sync/pull');

    await httpSyncTransport(config).pull('42');
    expect(lastRequest!.url).toBe('https://sync.example.com/sync/pull?since=42');
  });

  it('says a rejected token is a token, not a server', async () => {
    mockFetch({ ok: false, status: 401 });
    // The two common failures need different things from the person reading
    // the settings row, so they must not share a message.
    await expect(httpSyncTransport(config).push('x')).rejects.toThrow('rejected this token');

    mockFetch({ ok: false, status: 500 });
    await expect(httpSyncTransport(config).push('x')).rejects.toThrow('returned 500');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('a server that is restarting', () => {
  afterEach(() => jest.useRealTimers());

  // The server redeploys on most merges, and Fly answers 502 until it is back.
  it('is tried again once, so a deploy does not show as a sync problem', async () => {
    jest.useFakeTimers();
    let calls = 0;
    global.fetch = jest.fn(async () => {
      calls += 1;
      return { ok: calls > 1, status: calls > 1 ? 200 : 502, json: async () => ({ payloads: ['a'], cursor: '1' }) } as Response;
    }) as unknown as typeof fetch;

    const pulled = httpSyncTransport(config).pull(null);
    await jest.advanceTimersByTimeAsync(SYNC_RETRY_DELAY_MS);
    expect(await pulled).toEqual({ payloads: ['a'], cursor: '1' });
    expect(calls).toBe(2);
  });

  it('still reports an outage that outlasts the retry', async () => {
    jest.useFakeTimers();
    mockFetch({ ok: false, status: 502 });

    const pushed = httpSyncTransport(config).push('x');
    const settled = expect(pushed).rejects.toThrow('returned 502');
    await jest.advanceTimersByTimeAsync(SYNC_RETRY_DELAY_MS);
    await settled;
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('does not retry a 504, which may have reached the server', async () => {
    mockFetch({ ok: false, status: 504 });
    await expect(httpSyncTransport(config).push('x')).rejects.toThrow('returned 504');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('timeouts', () => {
  afterEach(() => jest.useRealTimers());

  // The wait used to end when headers arrived, so a body that never finished
  // left the sync, and every tool call queued behind it on the MCP server,
  // waiting for ever.
  it('fails a pull whose body never finishes, instead of waiting for ever', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(async (_url: string, init: RequestInit) => ({
      ok: true,
      status: 200,
      json: () =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener('abort', () => {
            const e = new Error('aborted');
            e.name = 'AbortError';
            reject(e);
          });
        }),
    })) as unknown as typeof fetch;

    const pulled = httpSyncTransport(config).pull(null);
    const settled = expect(pulled).rejects.toThrow('did not respond');
    await jest.advanceTimersByTimeAsync(SYNC_BODY_TIMEOUT_MS);
    await settled;
  });

  // Expo's native fetch wraps an abort as a plain Error whose message is
  // "fetch failed: FetchRequestCanceledException: ...", with no AbortError name.
  it("reports Expo's canceled-fetch error as the server not responding", async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal!.addEventListener('abort', () =>
            reject(new Error('fetch failed: FetchRequestCanceledException: Fetch request has been canceled'))
          );
        })
    ) as unknown as typeof fetch;

    const pulled = httpSyncTransport(config).pull(null);
    const settled = expect(pulled).rejects.toThrow('The sync server did not respond.');
    await jest.advanceTimersByTimeAsync(SYNC_REQUEST_TIMEOUT_MS);
    await settled;
  });

  it('gives a body longer than it gives the server to start answering', () => {
    // A 16 MB page on a slow phone connection; too short and the same page
    // times out on every retry.
    expect(SYNC_BODY_TIMEOUT_MS).toBeGreaterThan(SYNC_REQUEST_TIMEOUT_MS);
  });
});

describe('the demo gate', () => {
  it('sends nothing and receives nothing while demo mode is on', async () => {
    setDemoModeActive(true);
    const transport = httpSyncTransport(config);

    await transport.push('{"seeded":"fiction"}');
    expect(await transport.pull(null)).toEqual({ payloads: [], cursor: null });

    // Not one request. isSyncableDatabase already refuses a demo database
    // before a transport is reached; this is the second gate, because the cost
    // of being wrong is seeded fiction landing on somebody's real devices.
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('refuses by no-op rather than by throwing', async () => {
    setDemoModeActive(true);
    // A refusal is not an error to report: throwing would put "Sync failed" in
    // Settings for a device doing exactly the right thing.
    await expect(httpSyncTransport(config).push('x')).resolves.toBeUndefined();
  });
});

describe('readPullBody', () => {
  it('reads a well-formed page', () => {
    expect(readPullBody({ payloads: ['a', 'b'], cursor: '7' })).toEqual({
      payloads: ['a', 'b'],
      cursor: '7',
    });
  });

  it('reads anything malformed as nothing new, rather than as a cursor', () => {
    // The failure this avoids is a cursor of the wrong type being stored
    // verbatim and handed back for ever. Nothing-new retries the same window;
    // a bad cursor skips it.
    for (const body of [null, undefined, 'nope', [], { cursor: 7 }, { cursor: '' }]) {
      expect(readPullBody(body)).toEqual({ payloads: [], cursor: null });
    }
  });

  it('drops non-string payloads rather than passing them to the parser', () => {
    expect(readPullBody({ payloads: ['a', 3, null, 'b'], cursor: '2' }).payloads).toEqual(['a', 'b']);
  });
});

describe('the logs a server already holds', () => {
  it('asks what is there', async () => {
    mockFetch({ jsonBody: { healthLogs: true, journal: false } });
    expect(await fetchHeldLogs(config)).toEqual({ healthLogs: true, journal: false });
    expect(lastRequest?.url).toBe('https://sync.example.com/sync/logs');
  });

  it('checks and removes one group, as this device', async () => {
    mockFetch({ jsonBody: { status: 'held', rows: [['mood_logs', 'm1', null]], token: 'abc' } });
    expect(await checkServerLogs(config, 'healthLogs', 'phone')).toEqual({ status: 'held', rows: [['mood_logs', 'm1', null]], token: 'abc' });
    expect(lastRequest?.url).toBe('https://sync.example.com/sync/logs/check');
    expect(JSON.parse(String(lastRequest?.init.body))).toEqual({ kind: 'healthLogs', deviceId: 'phone' });

    mockFetch({ jsonBody: { status: 'removed' } });
    expect(await removeServerLogs(config, 'healthLogs', 'phone', 'abc')).toEqual({ status: 'removed' });
    expect(lastRequest?.url).toBe('https://sync.example.com/sync/logs/remove');
    expect(JSON.parse(String(lastRequest?.init.body))).toEqual({ kind: 'healthLogs', deviceId: 'phone', token: 'abc' });
  });

  it('reaches nothing in demo mode, and says so where somebody is waiting for an answer', async () => {
    setDemoModeActive(true);
    expect(await fetchHeldLogs(config)).toBeNull();
    await expect(checkServerLogs(config, 'journal', 'phone')).rejects.toThrow('Demo mode');
    await expect(removeServerLogs(config, 'journal', 'phone', 'abc')).rejects.toThrow('Demo mode');
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
