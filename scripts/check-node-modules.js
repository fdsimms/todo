#!/usr/bin/env node
/**
 * Fail when node_modules no longer matches package-lock.json, for the app and
 * for mcp/. The first step of `npm run verify`.
 *
 * A branch that adds a dependency (a local `file:` module under modules/, say)
 * leaves every other checkout's node_modules stale until it reruns npm install,
 * and the symptom is a red tsc or a failing test that reads like a break on
 * main. This names the cause before any of that runs.
 *
 * The comparison is against npm's own record of what it installed,
 * node_modules/.package-lock.json, which npm rewrites on every install: every
 * package the lockfile lists has to be there at the same version (and, for one
 * not from the registry, the same source). An optional package missing from it
 * is fine, since npm skips the ones for another platform.
 */
const { existsSync, readFileSync } = require('fs');
const { join } = require('path');

const root = join(__dirname, '..');

/** What is wrong with dir's node_modules against its lockfile, or [] when nothing is. */
function problemsIn(dir) {
  const lockPath = join(dir, 'package-lock.json');
  if (!existsSync(lockPath)) return [];
  const installedPath = join(dir, 'node_modules', '.package-lock.json');
  if (!existsSync(installedPath)) return ['node_modules is missing or was never installed with npm'];
  const wanted = JSON.parse(readFileSync(lockPath, 'utf8')).packages ?? {};
  const installed = JSON.parse(readFileSync(installedPath, 'utf8')).packages ?? {};
  const problems = [];
  for (const [path, entry] of Object.entries(wanted)) {
    if (path === '') continue;
    const have = installed[path];
    if (!have) {
      if (!entry.optional) problems.push(`${path} is not installed`);
      continue;
    }
    if (entry.version !== have.version) {
      problems.push(`${path} is ${have.version ?? 'unversioned'}, the lockfile wants ${entry.version ?? 'unversioned'}`);
    } else if (!!entry.link !== !!have.link || (!isRegistry(entry.resolved) && entry.resolved !== have.resolved)) {
      problems.push(`${path} comes from ${have.resolved ?? 'nowhere'}, the lockfile wants ${entry.resolved ?? 'nowhere'}`);
    }
  }
  return problems;
}

// A registry tarball's address can differ with the registry configured; the
// version already pins it. Any other source (a local folder, git) is compared.
function isRegistry(resolved) {
  return typeof resolved === 'string' && /^https?:\/\//.test(resolved);
}

const checks = [
  { dir: root, name: 'node_modules', lock: 'package-lock.json', fix: 'npm install' },
  { dir: join(root, 'mcp'), name: 'mcp/node_modules', lock: 'mcp/package-lock.json', fix: 'npm ci --prefix mcp' },
];

let failed = false;
for (const { dir, name, lock, fix } of checks) {
  const problems = problemsIn(dir);
  if (problems.length === 0) continue;
  failed = true;
  console.error(`${name} is out of date with ${lock}: run ${fix}`);
  for (const p of problems.slice(0, 5)) console.error(`  ${p}`);
  if (problems.length > 5) console.error(`  and ${problems.length - 5} more`);
}
if (failed) process.exit(1);
