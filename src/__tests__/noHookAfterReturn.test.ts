/**
 * A component or hook calls every hook before its first early return.
 *
 * `if (!template) return null;` above a `useMemo` renders fewer hooks while the
 * prop is null, and React throws "Rendered more hooks than during the previous
 * render" the moment it isn't, which replaces the whole app with the error
 * screen. It shipped on the apply-template sheet, and only for the hosts that
 * mount it before a template is picked. It typechecks, and nothing here renders
 * a screen or runs ESLint's rules-of-hooks, so this reads the source.
 */
import { readFileSync } from 'fs';
import { parse } from '@babel/parser';
import { ROOT, SRC, sourceFiles } from '../testSupport/sourceFiles';

type Node = { type: string; loc?: { start: { line: number } }; [key: string]: unknown };

/** Ordinary functions whose names only read like hooks ("use up the spinach", "the Franki read was used"). */
const NOT_HOOKS = /^(useUp[A-Z]\w*|useFranki)$/;

const isNode = (v: unknown): v is Node => !!v && typeof (v as Node).type === 'string';
const isFunction = (n: Node) => /Function|ObjectMethod|ClassMethod/.test(n.type);

function children(node: Node): Node[] {
  return Object.values(node).flatMap(v => (Array.isArray(v) ? v.filter(isNode) : isNode(v) ? [v] : []));
}

/** Every node under `node`, itself included, that belongs to the same function. */
function ownNodes(node: Node): Node[] {
  return [node, ...children(node).filter(c => !isFunction(c)).flatMap(ownNodes)];
}

function hookName(node: Node): string | null {
  if (node.type !== 'CallExpression') return null;
  const callee = node.callee as Node;
  const id = callee.type === 'MemberExpression' ? (callee.property as Node) : callee;
  const name = id.type === 'Identifier' ? (id.name as string) : '';
  return /^use[A-Z]/.test(name) && !NOT_HOOKS.test(name) ? name : null;
}

export function hooksAfterReturn(source: string): string[] {
  const hits: string[] = [];
  const visit = (node: Node) => {
    if (isFunction(node) && isNode(node.body) && node.body.type === 'BlockStatement') {
      let returned = false;
      for (const statement of node.body.body as Node[]) {
        const nodes = isFunction(statement) ? [] : ownNodes(statement);
        if (returned) {
          for (const n of nodes) {
            const name = hookName(n);
            if (name) hits.push(`${n.loc?.start.line} ${name}`);
          }
        }
        if (nodes.some(n => n.type === 'ReturnStatement')) returned = true;
      }
    }
    children(node).forEach(visit);
  };
  visit(parse(source, { sourceType: 'module', plugins: ['typescript', 'jsx'] }).program as unknown as Node);
  return hits;
}

describe('no hook after an early return', () => {
  it('finds the shape it guards against', () => {
    expect(hooksAfterReturn('function A({ t }) {\n  if (!t) return null;\n  const x = useMemo(() => t, [t]);\n  return x;\n}'))
      .toEqual(['3 useMemo']);
    expect(hooksAfterReturn('const A = () => {\n  if (a) { return; }\n  React.useEffect(() => {});\n};')).toEqual(['3 useEffect']);
  });

  it('leaves a hook above the return, and a return inside a callback, alone', () => {
    expect(hooksAfterReturn('function A({ t }) { const x = useMemo(() => t, [t]); if (!t) return null; return x; }')).toEqual([]);
    expect(hooksAfterReturn('function A() { const f = () => { return 1; }; useEffect(() => { return f; }); return null; }')).toEqual([]);
    expect(hooksAfterReturn('function A() { function g() { return 1; } useRef(g); return null; }')).toEqual([]);
  });

  it('holds across src/ and App.tsx', () => {
    const offenders = [...sourceFiles(SRC), `${ROOT}/App.tsx`].flatMap(file => {
      const source = readFileSync(file, 'utf8');
      if (!/\buse[A-Z]/.test(source)) return [];
      return hooksAfterReturn(source).map(hit => `${file.slice(ROOT.length + 1)}:${hit}`);
    });
    expect(offenders).toEqual([]);
  });
});
