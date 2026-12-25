#!/usr/bin/env node
/**
 * Start the MCP server the way the Fly image does and fail unless it answers
 * HTTP. Run by CI on every PR, since the deploy is the only other place a boot
 * crash shows, and it shows there only after the merge.
 *
 * Jest can't stand in for this: every test mocks expo-sqlite, so a module the
 * server loads too early, a top-level throw, or an import that only fails
 * under tsx all pass the suite and crash the real process. Any HTTP answer
 * counts as up (there is no health route, so it is a 404); the server's own
 * log is printed when it isn't.
 *
 * It also checks that no route reads a request body before the token, that a
 * tool refuses an argument it doesn't take (that hook is inside the SDK), that
 * the read token is offered read-only tools alone, that a request holds one
 * message, that the tool list and each description stay under their size
 * limits, that a sign-in only returns to an allowed address, and that each
 * sign-in route counts attempts per caller. Jest can't check the last five
 * either: it can't load server.ts, where a tool is registered and a route is
 * set up.
 *
 * Needs `npm ci` and `npm ci --prefix mcp` first. Writes only to a temp dir.
 */
const { spawn } = require('child_process');
const { mkdtempSync, rmSync } = require('fs');
const { tmpdir } = require('os');
const { join } = require('path');

const PORT = Number(process.env.MCP_BOOT_PORT ?? 18787);
const TIMEOUT_MS = 60_000;
const TOKEN = 'boot-check';
const WRITE_TOKEN = 'boot-check-write';
const PASSWORD = 'boot-check-password';
const mcpDir = join(__dirname, '..', 'mcp');
const dataDir = mkdtempSync(join(tmpdir(), 'mcp-boot-'));

let log = '';
const server = spawn(join(mcpDir, 'node_modules', '.bin', 'tsx'), ['src/server.ts'], {
  cwd: mcpDir,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    MCP_AUTH_TOKEN: TOKEN,
    MCP_WRITE_TOKEN: WRITE_TOKEN,
    PORT: String(PORT),
    TODO_DB_PATH: join(dataDir, 'todo.db'),
    SYNC_STORE_PATH: join(dataDir, 'payloads.db'),
    OAUTH_STORE_PATH: join(dataDir, 'oauth.db'),
    MCP_OAUTH_PASSWORD: PASSWORD,
    PUBLIC_URL: `http://localhost:${PORT}`,
    // Set on every Fly machine, and what makes the server believe Fly-Client-IP.
    FLY_APP_NAME: 'boot-check',
  },
});
server.stdout.on('data', d => { log += d; });
server.stderr.on('data', d => { log += d; });

let exited = null;
server.on('exit', (code, signal) => { exited = signal ?? code; });

function finish(ok, message) {
  if (exited === null) server.kill('SIGTERM');
  rmSync(dataDir, { recursive: true, force: true });
  if (ok) {
    console.log(`check-mcp-boot: ${message}`);
    process.exit(0);
  }
  console.error(`check-mcp-boot: ${message}\n--- server output ---\n${log.trim() || '(none)'}`);
  process.exit(1);
}

/**
 * The routes that parse a body from a caller with no token. Broken JSON tells
 * the two apart: a route that checks the token first answers 401 without reading
 * it, and one that parses first answers 400. Parsing first let anybody run the
 * server out of memory with one large request.
 */
async function bodiesReadBeforeAuth() {
  const early = [];
  for (const path of ['/mcp', '/sync/push', '/sync/logs/check', '/sync/logs/remove', '/no-such-route']) {
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });
    if (res.status !== (path === '/no-such-route' ? 404 : 401)) early.push(`${path} (HTTP ${res.status})`);
  }
  return early;
}

/** One JSON-RPC request to /mcp. The answer is an event stream, so its text is returned as it came. */
async function rpc(token, method, params) {
  const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  return res.text();
}

/** A tool called with an argument it doesn't take must say so (unknownArgs.ts), not drop it and answer. */
const callOverview = args => rpc(TOKEN, 'tools/call', { name: 'get_overview', arguments: args });

/** Every tool a token is offered, following the list's pages if it has any. */
async function toolsFor(token) {
  const tools = [];
  let cursor;
  do {
    const text = await rpc(token, 'tools/list', cursor ? { cursor } : {});
    const data = text.split('\n').find(line => line.startsWith('data: '));
    const answer = JSON.parse(data ? data.slice('data: '.length) : text);
    if (!answer.result) throw new Error(`tools/list failed: ${text.slice(0, 300)}`);
    tools.push(...answer.result.tools);
    cursor = answer.result.nextCursor;
  } while (cursor);
  return tools;
}

/**
 * The most the write token's tools/list may weigh, in characters of JSON. A client that loads every tool puts
 * all of it in front of the first message, and it grew from 370,000 to 482,000 in two months with nothing to
 * notice. Trim before raising it: docs/arch/mcp-server.md, "Keep `tools/list` small".
 */
const TOOL_LIST_MAX = 485_000;
/** Where Claude Code cuts a tool's description, saying so to nobody (code.claude.com/docs/en/mcp). */
const DESCRIPTION_MAX = 4_096;

/**
 * What's wrong with the tools each token is offered, or null. The read token
 * gets only tools marked read-only, since a write tool it can see skips both
 * the write token and the preview. The write token gets those and the write
 * tools, so a list that came back empty can't pass.
 */
async function toolListProblem() {
  const read = await toolsFor(TOKEN);
  const write = await toolsFor(WRITE_TOKEN);
  const isRead = t => t.annotations?.readOnlyHint === true;
  const stray = read.filter(t => !isRead(t)).map(t => t.name);
  if (stray.length > 0) {
    return `the read token is offered tools not marked read-only: ${stray.join(', ')}. A tool that writes is registered in registerWriteTools (mcp/src/server.ts); one that only reads goes in READ_TOOLS (mcp/src/toolAnnotations.ts)`;
  }
  if (read.length === 0) return 'the read token is offered no tools';
  const offered = new Set(write.map(t => t.name));
  const missing = read.filter(t => !offered.has(t.name)).map(t => t.name);
  if (missing.length > 0) return `the write token is not offered ${missing.join(', ')}`;
  if (!write.some(t => !isRead(t))) return 'the write token is offered no write tools';
  const long = write.filter(t => (t.description ?? '').length > DESCRIPTION_MAX).map(t => t.name);
  if (long.length > 0) return `these descriptions are over ${DESCRIPTION_MAX} characters, where Claude Code cuts them: ${long.join(', ')}`;
  const size = JSON.stringify(write).length;
  if (size > TOOL_LIST_MAX) {
    const biggest = write.map(t => [JSON.stringify(t).length, t.name]).sort((a, b) => b[0] - a[0]).slice(0, 5);
    return `tools/list is ${size} characters, over the ${TOOL_LIST_MAX} limit. Shorten what this change added, or something else on the list (the biggest are ${biggest.map(([n, name]) => `${name} ${n}`).join(', ')})`;
  }
  return null;
}

/** Whether several messages in one request are refused, and only after the token is checked. */
async function batchProblem() {
  const message = id => ({ jsonrpc: '2.0', id, method: 'tools/list', params: {} });
  for (const [token, wanted] of [['wrong', 401], [WRITE_TOKEN, 400]]) {
    const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}` },
      body: JSON.stringify([message(1), message(2)]),
    });
    await res.text();
    if (res.status !== wanted) return `two messages in one request to /mcp answered HTTP ${res.status}, not ${wanted}`;
  }
  return null;
}

/** A form post as it reaches the app on Fly: the caller in Fly-Client-IP, the app's own address last. */
function postFrom(ip, path, body, type = 'application/x-www-form-urlencoded') {
  return fetch(`http://127.0.0.1:${PORT}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'content-type': type, 'fly-client-ip': ip, 'x-forwarded-for': `${ip}, 198.51.100.1` },
    body: type === 'application/json' ? JSON.stringify(body) : new URLSearchParams(body),
  });
}

const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

const register = (ip, redirect) =>
  postFrom(ip, '/register', { redirect_uris: [redirect], token_endpoint_auth_method: 'none' }, 'application/json');

/** What's wrong with where a sign-in may return to (redirectAllowed in mcp/src/oauth.ts), or null. */
async function redirectProblem() {
  const refused = await register('203.0.113.6', 'https://example.com/callback');
  const { error } = await refused.json();
  if (refused.status !== 400 || error !== 'invalid_redirect_uri') return `registering another site's address answered HTTP ${refused.status} ${error}`;

  const pageFor = (client_id, redirect_uri) =>
    fetch(`http://127.0.0.1:${PORT}/authorize?${new URLSearchParams({
      client_id, redirect_uri, response_type: 'code', code_challenge: 'challenge', code_challenge_method: 'S256',
    })}`, { redirect: 'manual' });
  const { client_id } = await (await register('203.0.113.6', CLAUDE_CALLBACK)).json();
  const page = await pageFor(client_id, CLAUDE_CALLBACK);
  if (page.status !== 200 || !(await page.text()).includes('<strong>claude.ai</strong>')) return `the approval page for Claude answered HTTP ${page.status}, or doesn't say where it goes back to`;

  // A client from before the list, put in the store by hand: registering refuses one now.
  const db = new (require(join(mcpDir, 'node_modules', 'better-sqlite3')))(join(dataDir, 'oauth.db'));
  const old = 'https://example.com/callback';
  db.prepare('INSERT INTO oauth_clients (client_id, info, created_at) VALUES (?, ?, ?)')
    .run('old', JSON.stringify({ client_id: 'old', redirect_uris: [old] }), Math.floor(Date.now() / 1000));
  db.close();
  const oldPage = await pageFor('old', old);
  if (oldPage.status !== 400) return `the approval page for an address that isn't allowed answered HTTP ${oldPage.status}, not 400`;
  return null;
}

/**
 * What's wrong with how the sign-in routes count attempts, or null. One caller
 * running out must not cost another its turn, and every address in one IPv6
 * block is one caller.
 */
async function signInLimitProblem() {
  for (const path of ['/authorize', '/token', '/register', '/revoke']) {
    const left = [];
    for (const ip of ['203.0.113.1', '203.0.113.2']) left.push((await postFrom(ip, path, {})).headers.get('ratelimit-remaining'));
    if (left[0] === null) return `${path} has no rate limit`;
    if (left[0] !== left[1]) return `${path} counts two callers as one (${left.join(', then ')} tries left)`;
  }

  const { client_id } = await (await register('203.0.113.3', CLAUDE_CALLBACK)).json();
  const signIn = (ip, password) =>
    postFrom(ip, '/oauth/approve', { client_id, redirect_uri: CLAUDE_CALLBACK, code_challenge: 'challenge', password });
  for (const caller of [() => '203.0.113.5', i => `2001:db8:0:${i}::1`]) {
    for (let i = 0; i < 10; i++) {
      const { status } = await signIn(caller(i), 'wrong');
      if (status !== 401) return `a wrong password answered HTTP ${status} on try ${i + 1}`;
    }
    const { status } = await signIn(caller(10), 'wrong');
    if (status !== 429) return `the eleventh wrong password from ${caller(10)} answered HTTP ${status}, not 429`;
  }
  const right = await signIn('203.0.113.4', PASSWORD);
  if (right.status !== 302) return `the right password from another caller answered HTTP ${right.status}, not a redirect`;
  return null;
}

(async () => {
  const started = Date.now();
  while (Date.now() - started < TIMEOUT_MS) {
    if (exited !== null) return finish(false, `the server exited (${exited}) before answering`);
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/`);
      const up = `the server answered HTTP ${res.status} after ${Date.now() - started}ms`;
      const early = await bodiesReadBeforeAuth();
      if (early.length > 0) return finish(false, `${early.join(', ')} read the body before checking the token`);
      const refused = await callOverview({ notAnArgument: 1 });
      if (!refused.includes("doesn't take notAnArgument")) return finish(false, `an unknown argument was not refused: ${refused.slice(0, 300)}`);
      const allowed = await callOverview({});
      if (allowed.includes("doesn't take") || !allowed.includes('"result"')) return finish(false, `get_overview failed: ${allowed.slice(0, 300)}`);
      const tools = await toolListProblem().catch(e => e.message);
      if (tools !== null) return finish(false, tools);
      const batch = await batchProblem().catch(e => e.message);
      if (batch !== null) return finish(false, batch);
      const redirect = await redirectProblem().catch(e => e.message);
      if (redirect !== null) return finish(false, redirect);
      const limits = await signInLimitProblem().catch(e => e.message);
      if (limits !== null) return finish(false, limits);
      return finish(true, up);
    } catch {
      await new Promise(r => setTimeout(r, 250));
    }
  }
  finish(false, `the server did not answer within ${TIMEOUT_MS / 1000}s`);
})();
