/**
 * Arguments a tool was sent and doesn't take.
 *
 * Zod drops a key its schema doesn't name, so a misspelled option ("dueDay" for
 * "dueDate") was ignored and the tool answered as if it had been honored.
 */
const isPlain = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** The paths in `sent` that parsing dropped, at any depth. A value parsing turned into another shape is left alone. */
export function droppedKeys(sent: unknown, parsed: unknown, path = ''): string[] {
  if (Array.isArray(sent) && Array.isArray(parsed)) {
    return sent.flatMap((v, i) => droppedKeys(v, parsed[i], `${path}[${i}]`));
  }
  if (!isPlain(sent) || !isPlain(parsed)) return [];
  return Object.entries(sent).flatMap(([key, value]) => {
    const at = path ? `${path}.${key}` : key;
    return key in parsed ? droppedKeys(value, parsed[key], at) : [at];
  });
}

/** What the write guard strips and ignores (server.ts), so an old client still sending them is not refused. */
const GUARD_ARGS = new Set(['apply', 'confirmToken', 'willDo']);

/** The refusal for a call carrying arguments the tool doesn't take, or null when there are none. */
export function unknownArgsProblem(tool: string, sent: unknown, parsed: unknown, takes: readonly string[]): string | null {
  const unknown = droppedKeys(sent ?? {}, parsed ?? {}).filter(k => !GUARD_ARGS.has(k));
  if (unknown.length === 0) return null;
  return `${tool} doesn't take ${unknown.join(', ')}, so nothing was done. Check the spelling against the tool's schema. It takes: ${takes.join(', ') || 'no arguments'}.`;
}
