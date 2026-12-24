/**
 * Nothing a person reads may join facts with a middle dot.
 *
 * "Christmas 2026 · 7 of 7 still available" wraps mid-phrase on a phone, so the
 * dot ends up starting a line. Give each fact its own line or badge
 * (`FactLines` and `FactRow` in `src/components/FactLines.tsx`, `factLines` in
 * `src/utils/factLines.ts`), or say it as a phrase ("3 due and 2 carried over",
 * `joinAnd`). A string prop that holds several facts joins them with `\n`.
 *
 * It parses rather than greps, because comments may use the dot, and reading
 * the parsed value also catches one written as `\u00b7`. The Swift targets have
 * no parser here, so those are read a line at a time with comments removed.
 */
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSync, traverse } from '@babel/core';
import { ROOT, SRC, sourceFiles } from '../testSupport/sourceFiles';

const DOT = /·|\\u00b7|\\u\{0*b7\}|&middot;|&#183;/i;

/**
 * Where a dot is data rather than layout, with how many each file has. The
 * count is pinned so a second one in the same file still fails.
 */
const ALLOWED: Record<string, number> = {
  // The separator a merged quantity is stored with, and read back apart by.
  'src/utils/quantity.ts': 1,
  // Between weights in a cell of a trainer's spreadsheet, as a hand-kept log writes them.
  'src/utils/workoutSheet.ts': 1,
  // The HTML entity a recipe page may contain.
  'src/utils/recipeUrl.ts': 1,
};

/** `file:line` of every string, template or JSX text in `code` holding a dot. */
function dotted(rel: string, code: string): string[] {
  if (!DOT.test(code)) return [];
  const ast = parseSync(code, {
    filename: rel,
    configFile: false,
    babelrc: false,
    sourceType: 'module',
    parserOpts: { plugins: rel.endsWith('.tsx') ? ['typescript', 'jsx'] : ['typescript'] },
  });
  const found: string[] = [];
  if (!ast) return found;
  const check = (value: string | null | undefined, line: number | undefined) => {
    if (value?.includes('·')) found.push(`${rel}:${line}`);
  };
  traverse(ast, {
    StringLiteral(p) { check(p.node.value, p.node.loc?.start.line); },
    TemplateElement(p) { check(p.node.value.cooked, p.node.loc?.start.line); },
    JSXText(p) { check(p.node.value, p.node.loc?.start.line); },
  });
  return found;
}

/** The same for Swift: any dot left once `//` and block comments are gone. */
function dottedSwift(rel: string, code: string): string[] {
  const blank = (s: string) => s.replace(/[^\n]/g, ' ');
  return code
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .split('\n')
    .flatMap((line, i) => (DOT.test(line.replace(/(^|\s)\/\/.*$/, '')) ? [`${rel}:${i + 1}`] : []));
}

const relative = (path: string) => path.slice(ROOT.length + 1).split('\\').join('/');

describe('facts joined with a dot', () => {
  it('are found in strings, templates and JSX text, however the dot is written', () => {
    expect(dotted('a.ts', "const s = [a, b].join(' · ');")).toEqual(['a.ts:1']);
    expect(dotted('a.ts', "const s = [a, b].join(' \\u00B7 ');")).toEqual(['a.ts:1']);
    expect(dotted('a.ts', 'const s = `${a} · ${b}`;')).toEqual(['a.ts:1']);
    expect(dotted('a.tsx', 'const s = <Text>\n{a} · {b}</Text>;')).toHaveLength(1);
    expect(dotted('a.tsx', 'const s = <Text>{a} &middot; {b}</Text>;')).toHaveLength(1);
    expect(dottedSwift('a.swift', 'let a = 1\nText("\\(a) · \\(b)")')).toEqual(['a.swift:2']);
    expect(dottedSwift('a.swift', 'Text("\\(a) \\u{00B7} \\(b)")')).toEqual(['a.swift:1']);
  });

  it('are left alone in comments', () => {
    expect(dotted('a.ts', '// "a · b"\n/* c · d */\nconst s = 1;')).toEqual([]);
    expect(dottedSwift('a.swift', 'let a = 1 // a · b\n/* c · d */')).toEqual([]);
  });

  it('appear nowhere in the app or the MCP server', () => {
    const files = [...sourceFiles(SRC), ...sourceFiles(join(ROOT, 'mcp', 'src'))]
      .map(path => ({ path, rel: relative(path) }))
      // Generated from the fragments, and past notes keep the words they had.
      .filter(f => f.rel !== 'src/utils/patchNotesData.ts');
    const found = files.flatMap(f => dotted(f.rel, readFileSync(f.path, 'utf8')));
    const counts: Record<string, number> = {};
    for (const at of found) {
      const file = at.slice(0, at.lastIndexOf(':'));
      counts[file] = (counts[file] ?? 0) + 1;
    }
    expect(found.filter(at => !(at.slice(0, at.lastIndexOf(':')) in ALLOWED))).toEqual([]);
    expect(counts).toEqual(ALLOWED);
  });

  it('appear nowhere in the widgets, the watch app or the native modules', () => {
    const files = ['targets', 'modules'].flatMap(d => sourceFiles(join(ROOT, d), { match: /\.swift$/ }));
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap(f => dottedSwift(relative(f), readFileSync(f, 'utf8')))).toEqual([]);
  });
});
