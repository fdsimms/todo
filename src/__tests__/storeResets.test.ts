/**
 * A store test that resets its store by hand names every field the store has.
 *
 * One left out carries over from the test before it, which CI's shuffled order
 * turns into a failure that comes and goes. A field is added to a store long
 * after its test was written, so the reset is what falls behind. `resetStore`
 * (`src/testSupport/`) has nothing to keep up to date.
 *
 * Read from the reset in the file's own top-level `beforeEach`, or in a
 * function that calls: the one every test in the file leans on.
 */
import { readFileSync } from 'fs';
import { basename, join } from 'path';
import { parse } from '@babel/parser';
import * as t from '@babel/types';
import { create } from 'zustand';
import { resetStore } from '../testSupport/resetStore';
import { SRC, sourceFiles } from '../testSupport/sourceFiles';

const statementsOf = (source: string): t.Statement[] => parse(source, { sourceType: 'module', plugins: ['typescript'] }).program.body;

/** Every node under `node`, itself included. */
function nodesIn(node: t.Node): t.Node[] {
  const found: t.Node[] = [];
  t.traverseFast(node, n => { found.push(n); });
  return found;
}

/** The fields an interface declares that hold state: everything that isn't a function, what it extends included. */
function stateFields(name: string, sources: string[]): string[] {
  const declared = sources.flatMap(statementsOf)
    .map(s => (t.isExportNamedDeclaration(s) ? s.declaration : s))
    .find((s): s is t.TSInterfaceDeclaration => t.isTSInterfaceDeclaration(s) && s.id.name === name);
  if (!declared) throw new Error(`No interface ${name} to read a store's fields from.`);
  const own = declared.body.body.flatMap(member =>
    t.isTSPropertySignature(member) && t.isIdentifier(member.key) && !t.isTSFunctionType(member.typeAnnotation?.typeAnnotation) ? [member.key.name] : []);
  return [...own, ...(declared.extends ?? []).flatMap(e => stateFields((e.expression as t.Identifier).name, sources))];
}

/** The interface a store is made with: `create<TaskState>()`. */
function stateName(source: string): string {
  const made = statementsOf(source).flatMap(nodesIn).find((n): n is t.CallExpression => t.isCallExpression(n) && t.isIdentifier(n.callee, { name: 'create' }));
  const type = made?.typeParameters?.params[0];
  if (!t.isTSTypeReference(type) || !t.isIdentifier(type.typeName)) throw new Error('No create<State>() to read a store from.');
  return type.typeName.name;
}

/** The fields a test file's `beforeEach` sets on `store` by hand, or null when it doesn't. */
function handReset(source: string, store: string): string[] | null {
  const program = statementsOf(source);
  const helpers = new Map(program.flatMap((s): [string, t.Node][] =>
    t.isFunctionDeclaration(s) ? [[s.id!.name, s.body]]
      : t.isVariableDeclaration(s) ? s.declarations.flatMap((d): [string, t.Node][] => (t.isIdentifier(d.id) && t.isFunction(d.init) ? [[d.id.name, d.init.body]] : []))
        : []));
  const nodes = program
    .filter(s => t.isExpressionStatement(s) && t.isCallExpression(s.expression) && t.isIdentifier(s.expression.callee, { name: 'beforeEach' }))
    .flatMap(nodesIn);
  const called = nodes.flatMap(n => (t.isCallExpression(n) && t.isIdentifier(n.callee) && helpers.has(n.callee.name) ? nodesIn(helpers.get(n.callee.name)!) : []));
  const calls = [...nodes, ...called].filter((n): n is t.CallExpression => t.isCallExpression(n));
  if (calls.some(c => t.isIdentifier(c.callee, { name: 'resetStore' }) && t.isIdentifier(c.arguments[0], { name: store }))) return null;
  const set = calls
    .filter(c => t.isMemberExpression(c.callee) && t.isIdentifier(c.callee.object, { name: store }) && t.isIdentifier(c.callee.property, { name: 'setState' }))
    .flatMap(c => (t.isObjectExpression(c.arguments[0]) ? [c.arguments[0]] : []));
  if (set.length === 0 || set.some(o => o.properties.some(p => t.isSpreadElement(p)))) return null;
  return set.flatMap(o => o.properties.flatMap(p => (t.isObjectProperty(p) && t.isIdentifier(p.key) ? [p.key.name] : [])));
}

/** The fields `store`'s test leaves out of the reset it writes by hand. */
function forgotten(test: string, store: string, sources: string[]): string[] {
  const reset = handReset(test, store);
  return reset ? stateFields(stateName(sources[0]), sources).filter(field => !reset.includes(field)) : [];
}

it('resetStore puts back every field, and keeps the actions', () => {
  const store = create<{ plans: string[]; open?: boolean; add: (plan: string) => void }>()(set => ({
    plans: [], add: plan => set(s => ({ plans: [...s.plans, plan], open: true })),
  }));
  store.getState().add('a');
  resetStore(store);
  expect(store.getState()).toEqual({ plans: [], add: expect.any(Function) });
});

describe('a store test that resets its store by hand', () => {
  const store = `
    export interface HistoryState { undoStack: string[]; undo(): void }
    interface PlanState extends HistoryState { plans: string[]; open: boolean; add: (plan: string) => void }
    export const usePlanStore = create<PlanState>()(set => ({ plans: [], open: false, undoStack: [], undo() {}, add: () => {} }));`;
  const leftOut = (test: string): string[] => forgotten(test, 'usePlanStore', [store]);

  it('is caught leaving a field out, here or in a function it calls', () => {
    expect(leftOut('beforeEach(() => { usePlanStore.setState({ plans: [] }); });')).toEqual(['open', 'undoStack']);
    expect(leftOut('const seed = () => usePlanStore.setState({ plans: [], undoStack: [] });\nbeforeEach(() => { seed(); });')).toEqual(['open']);
  });

  it('is left alone when it names them all, calls resetStore, or is only one group of tests', () => {
    expect(leftOut('beforeEach(() => { usePlanStore.setState({ plans: [], open: false, undoStack: [] }); });')).toEqual([]);
    expect(leftOut('beforeEach(() => { resetStore(usePlanStore); usePlanStore.setState({ plans: [] }); });')).toEqual([]);
    expect(leftOut("describe('open', () => { beforeEach(() => { usePlanStore.setState({ open: true }); }); });")).toEqual([]);
  });

  it('names every field its store has', () => {
    // The undo half of a store's state is declared beside the history itself.
    const undoHistory = readFileSync(join(SRC, 'utils', 'undoHistory.ts'), 'utf8');
    const behind = sourceFiles(join(SRC, '__tests__'), { match: /^use\w+Store\.test\.ts$/, skipDirs: [] }).flatMap(file => {
      const name = basename(file, '.test.ts');
      const missing = forgotten(readFileSync(file, 'utf8'), name, [readFileSync(join(SRC, 'store', `${name}.ts`), 'utf8'), undoHistory]);
      return missing.length > 0 ? [`${basename(file)} leaves out ${missing.join(', ')}. Call resetStore(${name}) instead.`] : [];
    });
    expect(behind).toEqual([]);
  });
});
