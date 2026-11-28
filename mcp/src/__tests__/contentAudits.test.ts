/**
 * Content audits against a real database: what's due and why, what record_audit keeps and refuses,
 * and findings from record to close. The records are the server's own (an in-memory store here),
 * never the replica.
 */
import { openShimDatabase, type ShimDatabase } from '../expoSqliteShim';
import { openReplica } from '../replica';
import { saveRecipe, updateRecipe } from '../logTools';
import { addGroceryItem } from '../tools';
import { updateGroceryItem } from '../groceryTools';
import {
  AUDITS, auditFindings, closeAuditFindings, createAuditStore, digest, listAudits, nextAuditBatch, recordAudit, stateOf,
  type AuditDefinition, type AuditStore,
} from '../contentAudits';

let mockRaw: ShimDatabase;

jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { openShimDatabase } = require('../expoSqliteShim');
  mockRaw = openShimDatabase(':memory:');
  return { openDatabaseSync: () => mockRaw };
});

let replica: ReturnType<typeof openReplica>;
let store: AuditStore;

beforeAll(() => {
  replica = openReplica(':memory:');
});

beforeEach(() => {
  mockRaw.runSync('DELETE FROM recipes');
  mockRaw.runSync('DELETE FROM grocery_items');
  mockRaw.runSync('DELETE FROM templates');
  replica.refresh();
  store = createAuditStore();
});

const recipe = (name: string) => saveRecipe(replica, {
  name,
  ingredients: [{ text: '1 cup rice' }, { text: '2 cups water' }],
  steps: [{ text: 'Boil the water.' }, { text: 'Add the rice and simmer.' }],
});

const listed = (id: string) => listAudits(replica, store).audits.find(a => a.audit === id)!;

describe('content audits', () => {
  it('define unique checks, each at version 1 or more', () => {
    for (const audit of AUDITS) {
      const ids = audit.checks.map(c => c.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(audit.checks.every(c => c.version >= 1)).toBe(true);
    }
    expect(new Set(AUDITS.map(a => a.id)).size).toBe(AUDITS.length);
  });

  it('record a batch, refuse a stale or unknown one item at a time, and count what was found', () => {
    const rice = recipe('Rice');
    const beans = recipe('Beans');
    expect(listed('recipes')).toMatchObject({ items: 2, checked: 0, due: { unchecked: 2 }, lastRun: null });

    const batch = nextAuditBatch(replica, store, { audit: 'recipes' });
    expect(batch.due).toBe(2);
    expect(batch.checks.map(c => c.id)).toContain('ingredients-used');
    const hash = Object.fromEntries(batch.items.map(i => [i.itemId, i.contentHash]));
    expect((batch.items[0].content as { steps: unknown[] }).steps).toHaveLength(2);

    const refused = recordAudit(replica, store, { audit: 'recipes', checkedBy: 'claude', checked: [
      { itemId: rice.id, contentHash: '0'.repeat(16) },
      { itemId: beans.id, contentHash: hash[beans.id], findings: [{ check: 'nonsense', problem: 'x' }] },
      { itemId: 'gone', contentHash: 'x' },
    ] });
    expect(refused.recorded).toBe(0);
    expect(refused.results.map(r => ('reason' in r ? r.reason : '')).join(' ')).toMatch(/changed since[\s\S]*no check nonsense[\s\S]*no such item/);
    expect(() => recordAudit(replica, store, { audit: 'recipes', checkedBy: ' ', checked: [] })).toThrow(/checkedBy/);
    expect(() => nextAuditBatch(replica, store, { audit: 'nope' })).toThrow(/no audit called/);

    const out = recordAudit(replica, store, { audit: 'recipes', checkedBy: 'claude', checked: [
      { itemId: rice.id, contentHash: hash[rice.id] },
      { itemId: beans.id, contentHash: hash[beans.id], findings: [{ check: 'amounts', problem: 'Too little water for the beans.', suggestion: '6 cups water' }] },
    ] });
    expect(out.recorded).toBe(2);
    expect(listed('recipes')).toMatchObject({ checked: 2, openFindings: 1, lastRun: { checkedBy: 'claude', items: 2, findings: 1 } });
    expect(listed('recipes').byMonth[0]).toMatchObject({ items: 2, findings: 1, findingsPerItem: 0.5 });
    expect(nextAuditBatch(replica, store, { audit: 'recipes' }).due).toBe(0);

    const [finding] = auditFindings(store, {}).findings;
    expect(finding).toMatchObject({ audit: 'recipes', check: 'amounts', itemId: beans.id, title: 'Beans', suggestion: '6 cups water' });

    // An edit makes a checked recipe due again; checking it again replaces what was found before.
    updateRecipe(replica, beans.id, { notes: 'Soak overnight.' });
    const again = nextAuditBatch(replica, store, { audit: 'recipes' });
    expect(again.items.map(i => [i.itemId, i.state])).toEqual([[beans.id, 'changed']]);
    recordAudit(replica, store, { audit: 'recipes', checkedBy: 'claude', checked: [{ itemId: beans.id, contentHash: again.items[0].contentHash }] });
    expect(auditFindings(store, {}).findings).toEqual([]);
  });

  it('close findings once, and say which ids are unknown', () => {
    const rice = recipe('Rice');
    const [item] = nextAuditBatch(replica, store, { audit: 'recipes' }).items;
    recordAudit(replica, store, { audit: 'recipes', checkedBy: 'user', checked: [
      { itemId: rice.id, contentHash: item.contentHash, findings: [{ check: 'steps', problem: 'No salt step.' }] },
    ] });
    const [finding] = auditFindings(store, { audit: 'recipes' }).findings;
    expect(() => closeAuditFindings(store, { findingIds: [finding.findingId, 999], how: 'fixed' })).toThrow(/No finding 999/);
    expect(closeAuditFindings(store, { findingIds: [finding.findingId], how: 'dismissed' })).toEqual({ closed: 1, alreadyClosed: [] });
    expect(closeAuditFindings(store, { findingIds: [finding.findingId], how: 'fixed' })).toEqual({ closed: 0, alreadyClosed: [finding.findingId] });
    expect(auditFindings(store, {}).findings).toEqual([]);
  });

  it('read a grocery item by its name, aisle, quantity and note, and make it due again when one changes', () => {
    addGroceryItem(replica, 'milk');
    const [milk] = nextAuditBatch(replica, store, { audit: 'grocery-catalog' }).items;
    expect(milk.content).toMatchObject({ name: 'milk' });
    recordAudit(replica, store, { audit: 'grocery-catalog', checkedBy: 'claude', checked: [{ itemId: milk.itemId, contentHash: milk.contentHash }] });
    expect(listed('grocery-catalog')).toMatchObject({ items: 1, checked: 1 });
    updateGroceryItem(replica, { id: milk.itemId, aisle: 'Beverages' });
    expect(nextAuditBatch(replica, store, { audit: 'grocery-catalog' }).items.map(i => i.state)).toEqual(['changed']);
  });

  it('read a template as get_template shows it, without its version', () => {
    const packing = replica.createTemplate({ name: 'Packing list', items: [{ title: 'Socks' }] });
    const [item] = nextAuditBatch(replica, store, { audit: 'templates' }).items;
    expect(item.itemId).toBe(packing.id);
    expect(item.content).toMatchObject({ name: 'Packing list' });
    expect(item.content).not.toHaveProperty('version');
  });

  it('make only a check whose version went up due', () => {
    const audit: AuditDefinition = { id: 't', title: 'T', about: '', source: 'recipes', checks: [{ id: 'a', version: 2, ask: '' }, { id: 'b', version: 1, ask: '' }] };
    expect(stateOf(audit, undefined, 'h')).toEqual({ state: 'unchecked', checksDue: ['a', 'b'] });
    expect(stateOf(audit, { a: { version: 1, hash: 'h' }, b: { version: 1, hash: 'h' } }, 'h')).toEqual({ state: 'check_changed', checksDue: ['a'] });
    expect(stateOf(audit, { a: { version: 2, hash: 'old' }, b: { version: 1, hash: 'old' } }, 'h')).toEqual({ state: 'changed', checksDue: ['a', 'b'] });
    expect(stateOf(audit, { a: { version: 2, hash: 'h' }, b: { version: 1, hash: 'h' } }, 'h')).toEqual({ state: null, checksDue: [] });
    expect(digest({ b: 1, a: [2] })).toBe(digest({ a: [2], b: 1 }));
  });
});
