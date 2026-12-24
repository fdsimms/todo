import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { annotationsFor, READ_TOOLS, WRITE_TOOLS } from '../toolAnnotations';

/**
 * server.ts cannot run under jest (it imports the SDK), so the tool names are
 * read out of its source instead. Crude, and enough: a new tool that is not in
 * the table would otherwise ship claiming nothing, which for a read means a
 * permission prompt on every call.
 */
const source = readFileSync(join(__dirname, '..', 'server.ts'), 'utf8');

function registeredToolNames(within = source): string[] {
  return [...within.matchAll(/server\.tool\(\s*'([a-z_]+)'/g)].map(m => m[1]);
}

describe('tool annotations', () => {
  it('classify every tool the server registers, each exactly once', () => {
    const names = registeredToolNames();
    expect(names.length).toBeGreaterThan(20);
    for (const name of names) {
      const inRead = name in READ_TOOLS;
      const inWrite = name in WRITE_TOOLS;
      expect({ name, classified: inRead !== inWrite }).toEqual({ name, classified: true });
    }
  });

  // registerWriteTools is what gives a tool the write token and the preview, so
  // where a tool is registered matters as much as how it is marked.
  it('match where each tool is registered: a write only for the write token', () => {
    const start = source.indexOf('\nfunction registerWriteTools(');
    const end = source.indexOf('\n}\n', start);
    const writeSource = source.slice(start, end);
    const outside = source.slice(0, start) + source.slice(end);
    const guarded = registeredToolNames(writeSource);
    expect(guarded.length).toBeGreaterThan(100);
    expect(guarded.filter(name => !(name in WRITE_TOOLS))).toEqual([]);
    // Registered beside the guard, inside the same write-token check (server.ts says why at each).
    expect(registeredToolNames(outside).filter(name => name in WRITE_TOOLS))
      .toEqual(['record_audit', 'close_audit_findings', 'confirm_change']);
    // `withWrite` is the one way a tool writes.
    expect(outside.match(/withWrite\(/g)).toBeNull();
  });

  it('mark reads read-only and writes not, and claim nothing for a name they do not know', () => {
    expect(annotationsFor('list_tasks')).toEqual({ title: 'List tasks', readOnlyHint: true, openWorldHint: false });
    expect(annotationsFor('update_task')).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    expect(annotationsFor('something_new')).toEqual({});
  });
});
