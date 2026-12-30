// Runs scripts/apply-patches.cjs and the real patch-package over a small project, because what's under test is what is
// left in node_modules. npm is a stand-in that copies the package back when its folder is gone, as `npm install` does.
import { spawnSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const SCRIPT = path.join(__dirname, '..', '..', 'scripts', 'apply-patches.cjs');
const LINES = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);
const PATCH = 'foo+1.0.0.patch';

let dir: string;
const at = (...parts: string[]) => path.join(dir, ...parts);

function write(file: string, text: string, mode?: number) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode });
}

/** The package's text with some lines changed, by line number. */
const textWith = (changes: Record<number, string>) =>
  `${LINES.map((line, i) => changes[i + 1] ?? line).join('\n')}\n`;

/** A patch that makes those changes, one hunk each. */
function patchOf(changes: Record<number, string>): string {
  const hunks = Object.entries(changes).map(([key, text]) => {
    const n = Number(key);
    return `@@ -${n - 1},3 +${n - 1},3 @@\n ${LINES[n - 2]}\n-${LINES[n - 1]}\n+${text}\n ${LINES[n]}\n`;
  });
  const file = 'node_modules/foo/index.js';
  return `diff --git a/${file} b/${file}\nindex 1111111..2222222 100644\n--- a/${file}\n+++ b/${file}\n${hunks.join('')}`;
}

function putPackage(where: string, version = '1.0.0') {
  write(path.join(where, 'package.json'), JSON.stringify({ name: 'foo', version }));
  write(path.join(where, 'index.js'), textWith({}));
}

function run({ offline = false } = {}) {
  const result = spawnSync(process.execPath, [SCRIPT, dir], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${at('bin')}${path.delimiter}${process.env.PATH}`, NPM_OFFLINE: offline ? '1' : '' },
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

const patched = () => fs.readFileSync(at('node_modules', 'foo', 'index.js'), 'utf8');
const npmRuns = () => (fs.existsSync(at('npm.log')) ? fs.readFileSync(at('npm.log'), 'utf8').trim().split('\n').length : 0);
const savePatch = (changes: Record<number, string>) => write(at('patches', PATCH), patchOf(changes));

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-patches-'));
  write(at('package.json'), JSON.stringify({ name: 'app', version: '1.0.0', dependencies: { foo: '1.0.0' } }));
  putPackage(at('node_modules', 'foo'));
  putPackage(at('clean'));
  write(
    at('bin', 'npm'),
    '#!/bin/sh\necho "$@" >> npm.log\n[ -z "$NPM_OFFLINE" ] || exit 1\n[ -d node_modules/foo ] || cp -R clean node_modules/foo\n',
    0o755,
  );
});

afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('apply-patches', () => {
  it('applies a patch, and leaves it alone the next time', () => {
    savePatch({ 2: 'two' });
    expect(run().status).toBe(0);
    expect(run().status).toBe(0);
    expect(patched()).toBe(textWith({ 2: 'two' }));
    expect(npmRuns()).toBe(0);
  });

  it('applies a patch that has changed, though the version has not', () => {
    savePatch({ 2: 'two' });
    run();
    savePatch({ 2: 'zwei', 6: 'sechs' });
    expect(run().status).toBe(0);
    expect(patched()).toBe(textWith({ 2: 'zwei', 6: 'sechs' }));
  });

  it('takes out what was taken out of a patch', () => {
    savePatch({ 2: 'two', 6: 'six' });
    run();
    savePatch({ 2: 'two' });
    expect(run().status).toBe(0);
    expect(patched()).toBe(textWith({ 2: 'two' }));
  });

  it('takes out a patch that is gone', () => {
    savePatch({ 2: 'two' });
    run();
    fs.rmSync(at('patches', PATCH));
    expect(run().status).toBe(0);
    expect(patched()).toBe(textWith({}));
  });

  it('gets past an older patch that nothing noted', () => {
    write(at('node_modules', 'foo', 'index.js'), textWith({ 2: 'two' }));
    savePatch({ 2: 'zwei', 6: 'sechs' });
    expect(run().status).toBe(0);
    expect(patched()).toBe(textWith({ 2: 'zwei', 6: 'sechs' }));
    expect(npmRuns()).toBe(1);
  });

  it('downloads nothing when npm has just put in another version', () => {
    savePatch({ 2: 'two' });
    run();
    putPackage(at('node_modules', 'foo'), '1.1.0');
    fs.rmSync(at('patches', PATCH));
    write(at('patches', 'foo+1.1.0.patch'), patchOf({ 6: 'six' }));
    expect(run().status).toBe(0);
    expect(patched()).toBe(textWith({ 6: 'six' }));
    expect(npmRuns()).toBe(0);
  });

  it('keeps changes made by hand while the patch is the same, and says it was not applied', () => {
    savePatch({ 2: 'two' });
    run();
    write(at('node_modules', 'foo', 'index.js'), textWith({ 2: 'two, by hand' }));
    const { status, output } = run();
    expect(status).toBe(1);
    expect(output).toContain('npx patch-package <package>');
    expect(patched()).toBe(textWith({ 2: 'two, by hand' }));
    expect(npmRuns()).toBe(0);
  });

  it('keeps the old copy when a clean one cannot be downloaded, and finishes the next time', () => {
    savePatch({ 2: 'two' });
    run();
    savePatch({ 6: 'six' });
    expect(run({ offline: true }).status).toBe(1);
    expect(patched()).toBe(textWith({ 2: 'two' }));
    expect(run().status).toBe(0);
    expect(patched()).toBe(textWith({ 6: 'six' }));
  });

  it('fails on a patch that does not fit a clean copy', () => {
    write(at('patches', PATCH), patchOf({ 2: 'two' }).replace('-line 2', '-something else'));
    expect(run().status).toBe(1);
    expect(patched()).toBe(textWith({}));
  });
});
