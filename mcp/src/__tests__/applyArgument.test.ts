/**
 * No tool takes an `apply` argument: the confirm guard strips it, and
 * confirm_change is what writes (server.ts, confirmWrites.ts). Text telling an
 * agent to send it costs a second preview and never the change.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..');

/** Lines naming `apply: true`, past the guard's own calls into a tool. */
function tellsToApply(text: string): string[] {
  return text.split('\n').filter(line => /\bapply: true\b/.test(line) && !/cb\(\{ \.\.\.[\w.]+, apply: true \}, extra\)/.test(line));
}

describe('the apply argument', () => {
  it('is found where it is asked for, and not in the guard', () => {
    expect(tellsToApply('Send the same lines with apply: true to add them.')).toHaveLength(1);
    expect(tellsToApply('out = await cb({ ...request, apply: true }, extra);')).toEqual([]);
  });

  it('is asked for by no tool, prompt, result or doc', () => {
    const files = [
      ...readdirSync(SRC).filter(f => f.endsWith('.ts')).map(f => join(SRC, f)),
      join(SRC, '..', 'README.md'),
      join(SRC, '..', '..', 'docs', 'arch', 'mcp-server.md'),
    ];
    expect(files.length).toBeGreaterThan(20);
    const found = files.flatMap(f => tellsToApply(readFileSync(f, 'utf8')).map(line => `${f.slice(SRC.length)}: ${line.trim().slice(0, 120)}`));
    expect(found).toEqual([]);
  });
});
