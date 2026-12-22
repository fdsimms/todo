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
 * It also checks that no route reads a request body before the token, and that
 * a tool refuses an argument it doesn't take (that hook is inside the SDK).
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
const mcpDir = join(__dirname, '..', 'mcp');
const dataDir = mkdtempSync(join(tmpdir(), 'mcp-boot-'));

let log = '';
const server = spawn(join(mcpDir, 'node_modules', '.bin', 'tsx'), ['src/server.ts'], {
  cwd: mcpDir,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    MCP_AUTH_TOKEN: TOKEN,
    PORT: String(PORT),
    TODO_DB_PATH: join(dataDir, 'todo.db'),
    SYNC_STORE_PATH: join(dataDir, 'payloads.db'),
    OAUTH_STORE_PATH: join(dataDir, 'oauth.db'),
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
  for (const path of ['/mcp', '/sync/push', '/no-such-route']) {
    const res = await fetch(`http://127.0.0.1:${PORT}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });
    if (res.status !== (path === '/no-such-route' ? 404 : 401)) early.push(`${path} (HTTP ${res.status})`);
  }
  return early;
}

/** A tool called with an argument it doesn't take must say so (unknownArgs.ts), not drop it and answer. */
async function callOverview(args) {
  const res = await fetch(`http://127.0.0.1:${PORT}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      authorization: `Bearer ${TOKEN}`,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_overview', arguments: args } }),
  });
  return res.text();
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
      return finish(true, up);
    } catch {
      await new Promise(r => setTimeout(r, 250));
    }
  }
  finish(false, `the server did not answer within ${TIMEOUT_MS / 1000}s`);
})();
