// Prints each line this branch removes that says the owner chose something ("the owner's choice", "the owner
// picked"), at the end of `npm run verify`. A session that rewrites the code around such a comment can undo the
// choice without noticing. It only prints: removing one is right when the owner asked for the change (CLAUDE.md,
// "The owner's choice"). A mark that was only moved isn't printed.
//
// Run: node scripts/removed-decisions.cjs [default branch, main if left out]
const { spawnSync } = require('node:child_process');

const MARK = /the owner['’]s (choice|pick)\b|\bthe owner (chose|picked|asked|decided|went back)\b|\bthe owner, from a mock\b/i;

/** A line without its comment signs and spacing, so one that only moved or was indented reads the same. */
const plain = (line) => line.replace(/^[\s/*#>{}<!-]+|[\s/*}>-]+$/g, '').replace(/\s+/g, ' ');

/** The marked lines a diff takes out and doesn't put back anywhere, as { file, text }. */
function removedMarks(diff) {
  const removed = [];
  const added = new Set();
  let file = '';
  let inHunk = false;
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) inHunk = false;
    else if (line.startsWith('@@')) inHunk = true;
    else if (!inHunk) {
      if (line.startsWith('--- ')) file = line.slice(4).replace(/^a\//, '');
    } else if (line.startsWith('+')) added.add(plain(line.slice(1)));
    else if (line.startsWith('-') && MARK.test(line)) removed.push({ file, text: plain(line.slice(1)) });
  }
  return removed.filter(({ text }) => !added.has(text));
}

module.exports = { removedMarks };

if (require.main === module) {
  const git = (...args) => spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  const base = git('merge-base', 'HEAD', `origin/${process.argv[2] ?? 'main'}`);
  // No such branch here (a shallow clone, a fork): nothing to compare with, and not a reason to fail.
  if (base.status === 0) {
    const marks = removedMarks(git('diff', '--unified=0', base.stdout.trim()).stdout ?? '');
    if (marks.length > 0) {
      console.log("\nThis branch removes a line that says the owner chose something. Ask the owner first, unless this change is what they asked for:");
      for (const { file, text } of marks) console.log(`  ${file}: ${text}`);
    }
  }
}
