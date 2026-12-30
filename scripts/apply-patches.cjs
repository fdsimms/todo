// Applies patches/ to node_modules with patch-package. `npm install` runs it (package.json, "postinstall").
//
// patch-package alone gets it wrong when a patch changes and its package's version doesn't. npm leaves a package alone
// while its version is the same, so the new patch goes on top of the old one. Either it doesn't fit, which patch-package
// prints before ending with 0, or it passes for applied while something taken out of the patch is still in there. Both
// times the next build from that checkout has the wrong native code. So what was applied is noted in
// node_modules/.applied-patches, and a package whose patch has changed since gets a clean copy before the new one.
//
// Changes made by hand in node_modules, for a patch that isn't saved yet, are left alone while that patch is the same.
//
// Run: node scripts/apply-patches.cjs [project folder, this one if left out]
const { spawnSync } = require('node:child_process');
const { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { getPackageDetailsFromPatchFilename } = require('patch-package/dist/PackageDetails');

const root = resolve(process.argv[2] ?? join(__dirname, '..'));
const recordDir = join(root, 'node_modules', '.applied-patches');
const asideDir = join(root, 'node_modules', '.replaced-packages');

/** Each patch in a folder, by file name. */
function patchesIn(dir) {
  const names = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.patch')) : [];
  return new Map(names.map((name) => [name, readFileSync(join(dir, name), 'utf8')]));
}

/** Where a patch's package is, when it's installed at the version the patch is for. Null when it isn't: npm has put
 *  another version there since, and that copy is clean already. */
function packageOf(patchName) {
  const details = getPackageDetailsFromPatchFilename(patchName);
  const manifest = details && join(root, details.path, 'package.json');
  if (!manifest || !existsSync(manifest)) return null;
  return JSON.parse(readFileSync(manifest, 'utf8')).version === details.version ? details.path : null;
}

function applyPatches() {
  const cli = join(dirname(require.resolve('patch-package/package.json')), 'index.js');
  return spawnSync(process.execPath, [cli, '--error-on-fail'], { cwd: root, stdio: 'inherit' }).status === 0;
}

/** Swaps packages for clean copies. The old ones are kept until npm has put the new ones in, and go back if it can't. */
function putBackClean(paths) {
  console.log(`Putting back a clean copy to patch: ${paths.join(', ')}`);
  rmSync(asideDir, { recursive: true, force: true });
  mkdirSync(asideDir, { recursive: true });
  paths.forEach((path, i) => renameSync(join(root, path), join(asideDir, String(i))));
  // --ignore-scripts, or this script would start itself again.
  const install = ['install', '--ignore-scripts', '--no-audit', '--no-fund'];
  const installed = spawnSync('npm', install, { cwd: root, stdio: 'inherit' }).status === 0
    && paths.every((path) => existsSync(join(root, path, 'package.json')));
  if (!installed) {
    paths.forEach((path, i) => {
      rmSync(join(root, path), { recursive: true, force: true });
      renameSync(join(asideDir, String(i)), join(root, path));
    });
  }
  rmSync(asideDir, { recursive: true, force: true });
  if (!installed) {
    console.error(`npm couldn't download a clean copy, so the old patch is still in ${paths.join(', ')}. `
      + 'Run npm install again when you\'re online.');
    process.exit(1);
  }
  rmSync(recordDir, { recursive: true, force: true });
}

const wanted = patchesIn(join(root, 'patches'));
const applied = patchesIn(recordDir);
const packagesOf = (names) => [...new Set(names.map(packageOf).filter(Boolean))];

const changed = packagesOf([...applied.keys()].filter((name) => applied.get(name) !== wanted.get(name)));
if (changed.length > 0) putBackClean(changed);

let ok = applyPatches();
if (!ok && changed.length === 0) {
  // With no note of what was applied (an install from before this script), an older patch may still be in there.
  const unknown = packagesOf([...wanted.keys()].filter((name) => !applied.has(name)));
  if (unknown.length > 0) {
    putBackClean(unknown);
    ok = applyPatches();
  }
}

if (!ok) {
  console.error('A patch wasn\'t applied (its package is named above), so don\'t build from this checkout yet.\n'
    + 'If you changed that package in node_modules, save your changes with npx patch-package <package>, or delete its\n'
    + 'folder to drop them and run npm install again. If you didn\'t, the patch no longer fits and has to be made again.');
  process.exit(1);
}

rmSync(recordDir, { recursive: true, force: true });
mkdirSync(recordDir, { recursive: true });
for (const [name, text] of wanted) writeFileSync(join(recordDir, name), text);
