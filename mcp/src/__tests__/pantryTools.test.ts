/**
 * The pantry tools against a real replica, since the point of them is that the
 * rules are the app's own: `pantryWrite.ts` decides every row, and a stub
 * replica would test the stub.
 */
import { openShimDatabase, type ShimDatabase } from '../expoSqliteShim';
import { openReplica } from '../replica';
import {
  addToPantry,
  answerPantryReview,
  deleteLeftover,
  getPantryItem,
  listPantry,
  logLeftover,
  pantryReview,
  splitLeftover,
  updateLeftover,
  updatePantryBox,
  updatePantryItem,
  useUpRecipes,
} from '../pantryTools';

let mockRaw: ShimDatabase;

jest.mock('expo-sqlite', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { openShimDatabase } = require('../expoSqliteShim');
  mockRaw = openShimDatabase(':memory:');
  return { openDatabaseSync: () => mockRaw };
});

const DAY = 24 * 60 * 60 * 1000;

describe('the pantry tools', () => {
  let replica: ReturnType<typeof openReplica>;

  beforeAll(() => {
    replica = openReplica(':memory:');
  });

  beforeEach(() => {
    mockRaw.runSync('DELETE FROM grocery_items');
    mockRaw.runSync('DELETE FROM grocery_list_items');
    mockRaw.runSync('DELETE FROM grocery_item_products');
    mockRaw.runSync('DELETE FROM leftovers');
    mockRaw.runSync('DELETE FROM unattended_log');
    replica.refresh();
  });

  describe('add_to_pantry', () => {
    it('makes a new row that is not on the shopping list', () => {
      const { added } = addToPantry(replica, ['2 lb flour']);
      expect(added).toEqual([expect.objectContaining({ name: 'flour', isNew: true })]);
      const item = getPantryItem(replica, { name: 'flour' });
      expect(item.status).toBe('on_hand');
      expect(item.onList).toBe(false);
      expect(replica.groceryListEntries()).toEqual([]);
    });

    it('marks an item the catalog already knows, singular or plural, instead of minting a second', () => {
      replica.addGroceryItem('Serrano peppers');
      const { added } = addToPantry(replica, ['serrano pepper']);
      expect(added[0].isNew).toBe(false);
      expect(replica.groceryItems()).toHaveLength(1);
      expect(getPantryItem(replica, { name: 'serrano pepper' }).status).toBe('on_hand');
    });

    it('finds the row a name earlier in the same call made', () => {
      addToPantry(replica, ['flour', 'Flour']);
      expect(replica.groceryItems()).toHaveLength(1);
    });
  });

  describe('list_pantry', () => {
    it('lists what the app has a reason to think is on hand, with its reason and the app summary', () => {
      addToPantry(replica, ['flour', 'rice']);
      replica.addGroceryItem('milk'); // listed, but nothing says it is on hand
      const result = listPantry(replica);
      expect(result.entries.map(e => e.title).sort()).toEqual(['flour', 'rice']);
      expect(result.summary).toMatch(/2 things in the pantry/);
      expect(listPantry(replica, { query: 'ric' }).entries.map(e => e.title)).toEqual(['rice']);
    });

    it('filters to the freezer and to what needs using up', () => {
      addToPantry(replica, ['flour', 'spinach']);
      const spinach = replica.groceryItems().find(i => i.name === 'spinach')!;
      updatePantryItem(replica, { id: spinach.id, frozen: true });
      expect(listPantry(replica, { filter: 'frozen' }).entries.map(e => e.title)).toEqual(['spinach']);
      const flour = replica.groceryItems().find(i => i.name === 'flour')!;
      const yesterday = new Date(Date.now() - DAY);
      const key = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;
      updatePantryItem(replica, { id: flour.id, expiresAt: key });
      const dying = listPantry(replica, { filter: 'use_up' }).entries;
      expect(dying.map(e => e.title)).toEqual(['flour']);
      expect(dying[0].freshness).toBe('over');
    });
  });

  describe('update_pantry_item', () => {
    it('marks an item out, clears the last box\'s story and records how it went', () => {
      addToPantry(replica, ['spinach']);
      const id = replica.groceryItems()[0].id;
      updatePantryItem(replica, { id, opened: true, expiresAt: '2030-01-01' });
      const out = updatePantryItem(replica, { id, status: 'out', outcome: 'spoiled' });
      expect(out.changed).toEqual(['marked out of it']);
      expect(out.pantry.status).toBe('out');
      expect(out.pantry.expiresAt).toBeUndefined();
      expect(out.pantry.openedAt).toBeUndefined();
      expect(out.pantry.disposal).toMatch(/thrown out|spoiled|wasted|1/i);
      expect(replica.groceryItems()[0].spoiledCount).toBe(1);
      // Out of the pantry is not "forget it": the guess must not bring it back.
      expect(listPantry(replica).entries).toEqual([]);
    });

    it('says nothing changed when it already was that way', () => {
      addToPantry(replica, ['rice']);
      const id = replica.groceryItems()[0].id;
      updatePantryItem(replica, { id, staple: true });
      const again = updatePantryItem(replica, { id, staple: true });
      expect(again.changed).toEqual([]);
      expect(again.note).toMatch(/already/);
    });

    it('a staple marked out of it reads as out, and saying it is a staple again takes that back', () => {
      addToPantry(replica, ['salt']);
      const id = replica.groceryItems()[0].id;
      const out = updatePantryItem(replica, { id, staple: true, status: 'out' });
      expect(out.pantry).toMatchObject({ status: 'out', staple: true });
      expect(out.pantry.haveReason).toBeUndefined();
      updatePantryItem(replica, { id, staple: false });
      expect(updatePantryItem(replica, { id, staple: true }).pantry.status).toBe('staple');
    });

    it('freezing pauses the countdown and thawing restarts a shelf life from today', () => {
      addToPantry(replica, ['chicken']);
      const id = replica.groceryItems()[0].id;
      updatePantryItem(replica, { id, expiresAt: '2020-01-01' });
      const frozen = updatePantryItem(replica, { id, frozen: true });
      expect(frozen.pantry.status).toBe('frozen');
      expect(frozen.pantry.daysLeft).toBeUndefined();
      expect(frozen.pantry.expiresAt).toBe('2020-01-01');
      const thawed = updatePantryItem(replica, { id, frozen: false });
      expect(thawed.pantry.frozenAt).toBeUndefined();
      expect(thawed.pantry.expiresAt).not.toBe('2020-01-01');
    });

    it('running low puts the item on the home list once, and clearing it never takes it off', () => {
      addToPantry(replica, ['butter']);
      const id = replica.groceryItems()[0].id;
      const low = updatePantryItem(replica, { id, runningLow: true });
      expect(low.changed).toEqual(['marked as running low', 'put on the grocery list']);
      expect(low.pantry.status).toBe('running_low');
      expect(low.pantry.onList).toBe(true);
      const cleared = updatePantryItem(replica, { id, runningLow: false });
      expect(cleared.pantry.onList).toBe(true);
      expect(cleared.pantry.status).not.toBe('running_low');
    });

    it('running low with addToList false marks it without putting it on the list', () => {
      addToPantry(replica, ['butter']);
      const id = replica.groceryItems()[0].id;
      const low = updatePantryItem(replica, { id, runningLow: true, addToList: false });
      expect(low.changed).toEqual(['marked as running low']);
      expect(low.pantry.status).toBe('running_low');
      expect(low.pantry.onList).toBe(false);
    });

    it('a low pantry review answer with addToList false skips the list', () => {
      addToPantry(replica, ['butter']);
      const id = replica.groceryItems()[0].id;
      const { answered } = answerPantryReview(replica, [{ id, answer: 'low', addToList: false }]);
      expect(answered[0].status).toBe('running_low');
      expect(answered[0].onList).toBe(false);
    });

    it('refuses a use-by day that is not a day, and an unknown name with the way to create it', () => {
      addToPantry(replica, ['rice']);
      const id = replica.groceryItems()[0].id;
      expect(() => updatePantryItem(replica, { id, expiresAt: 'next week' })).toThrow(/YYYY-MM-DD/);
      expect(() => updatePantryItem(replica, { name: 'saffron', status: 'have' })).toThrow(/add_to_pantry/);
    });

    it('freezeSome makes one portion, and marking the item out leaves a frozen one alone', () => {
      addToPantry(replica, ['bread']);
      const id = replica.groceryItems()[0].id;
      updatePantryItem(replica, { id, freezeSome: true });
      expect(getPantryItem(replica, { id }).boxes).toEqual([expect.objectContaining({ portion: true, frozenAt: expect.any(String) })]);
      // A second freeze does not restart the date it went in.
      expect(updatePantryItem(replica, { id, freezeSome: true }).changed).toEqual([]);
      updatePantryItem(replica, { id, status: 'out' });
      expect(replica.itemProducts()).toHaveLength(1);
    });
  });

  describe('update_pantry_box', () => {
    it('thawing a portion gives it its own got-it, and marking it out deletes it', () => {
      addToPantry(replica, ['bread']);
      const id = replica.groceryItems()[0].id;
      updatePantryItem(replica, { id, freezeSome: true });
      const box = replica.itemProducts()[0];
      const thawed = updatePantryBox(replica, box.id, { frozen: false });
      expect(thawed.box?.frozenAt).toBeUndefined();
      expect(thawed.box?.onHandUntil).toEqual(expect.any(String));
      const out = updatePantryBox(replica, box.id, { status: 'out' });
      expect(out.box).toBeNull();
      expect(replica.itemProducts()).toEqual([]);
    });
  });

  describe('the pantry review', () => {
    it('deals a lapsed guess, and an answer both stamps the card and acts on it', () => {
      // Bought three times and last about three weeks ago: the app's guess has lapsed.
      mockRaw.runSync(
        "INSERT INTO grocery_items (id, name, name_key, aisle, last_purchased_at, purchase_count, created_at) VALUES ('g1','Lentils','lentils','Pantry',?,3,?)",
        [new Date(Date.now() - 20 * DAY).toISOString(), new Date(Date.now() - 24 * DAY).toISOString()],
      );
      replica.refresh();
      const deck = pantryReview(replica);
      expect(deck.cards.map(c => c.id)).toEqual(['g1']);
      const { answered } = answerPantryReview(replica, [{ id: 'g1', answer: 'have' }]);
      expect(answered[0].status).toBe('on_hand');
      expect(pantryReview(replica).cards).toEqual([]);
    });

    it('refuses the whole call for an unknown id before writing any answer', () => {
      addToPantry(replica, ['rice']);
      const id = replica.groceryItems()[0].id;
      expect(() => answerPantryReview(replica, [{ id, answer: 'out' }, { id: 'nope', answer: 'have' }])).toThrow(/nope/);
      expect(getPantryItem(replica, { id }).status).toBe('on_hand');
    });
  });

  describe('use_up_recipes', () => {
    it('lists what is past its use-by day and the recipes that use it', () => {
      addToPantry(replica, ['spinach']);
      const id = replica.groceryItems()[0].id;
      updatePantryItem(replica, { id, expiresAt: '2020-01-01' });
      mockRaw.runSync(
        "INSERT INTO recipes (id, name, name_key, ingredients, steps, created_at) VALUES ('r1','Saag','saag',?, '[]', ?)",
        [JSON.stringify([{ id: 'i1', name: 'Spinach', quantity: '1 bag', section: null, choiceGroup: null, prep: null }]), new Date().toISOString()],
      );
      replica.refresh();
      const result = useUpRecipes(replica);
      expect(result.entries.map(e => e.title)).toEqual(['spinach']);
      expect(result.recipes.map(r => r.name)).toEqual(['Saag']);
    });
  });

  describe('update_leftover', () => {
    const insertLeftover = (): string => {
      const now = new Date().toISOString();
      mockRaw.runSync(
        "INSERT INTO leftovers (id, title, stored_at, keep_until, created_at) VALUES ('l1','Chili',?,?,?)",
        [now, '2030-01-04', now],
      );
      replica.refresh();
      return 'l1';
    };

    it('takes back the coins a completed use-up task paid when the container is thrown out', () => {
      const id = insertLeftover();
      mockRaw.runSync("INSERT OR REPLACE INTO settings (key, value) VALUES ('rewardsEnabled', 'true')");
      mockRaw.runSync('DELETE FROM coin_entries');
      replica.refresh();
      const task = replica.createTask({ title: 'Use up Chili', estimatedMinutes: 30 });
      mockRaw.runSync("UPDATE tasks SET generated_kind = 'leftoverUseUp', generated_source_id = ? WHERE id = ?", [id, task.id]);
      replica.refresh();
      replica.completeTask(task.id, {});
      const coins = () => mockRaw.getAllSync<{ task_id: string }>("SELECT task_id FROM coin_entries WHERE kind = 'earn'");
      expect(coins()).toHaveLength(1);

      updateLeftover(replica, id, { finished: 'eaten' });
      expect(coins()).toHaveLength(1);
      updateLeftover(replica, id, { finished: null });
      updateLeftover(replica, id, { finished: 'tossed' });
      expect(coins()).toEqual([]);
    });

    it('freezes, thaws with a fresh fridge clock, finishes and reopens', () => {
      const id = insertLeftover();
      expect(listPantry(replica).entries.find(e => e.leftoverId === id)?.section).toBe('In the fridge');
      expect(updateLeftover(replica, id, { frozen: true }).frozen).toBe(true);
      expect(listPantry(replica, { filter: 'frozen' }).entries.map(e => e.title)).toEqual(['Chili']);
      expect(updateLeftover(replica, id, { frozen: false }).frozen).toBeUndefined();
      expect(updateLeftover(replica, id, { finished: 'eaten' }).finished).toBe('eaten');
      expect(listPantry(replica).entries).toEqual([]);
      expect(updateLeftover(replica, id, { finished: null }).finished).toBeUndefined();
      expect(listPantry(replica).entries.map(e => e.title)).toEqual(['Chili']);
    });

    it('renames, weighs and re-dates a container, keeping its window', () => {
      // Put away at noon on Jan 1, kept three days.
      mockRaw.runSync(
        "INSERT INTO leftovers (id, title, stored_at, keep_until, created_at) VALUES ('l2','Chili',?,?,?)",
        [new Date(2030, 0, 1, 12).toISOString(), '2030-01-04', new Date().toISOString()],
      );
      replica.refresh();
      const out = updateLeftover(replica, 'l2', { title: 'Turkey chili', weightG: 600 });
      expect(out).toMatchObject({ title: 'Turkey chili', weightG: 600 });
      const moved = updateLeftover(replica, 'l2', { storedAt: new Date(2029, 11, 30, 18) });
      expect(moved).toMatchObject({ storedAt: new Date(2029, 11, 30, 18).toISOString(), keepUntil: '2030-01-02' });
      expect(() => updateLeftover(replica, 'l2', { title: '  ' })).toThrow(/needs a name/);
    });

    it('takes a container\'s use-up task off Today when it is finished or deleted, as the phone does', () => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const database = require('../../../src/db/database') as typeof import('../../../src/db/database');
      const useUp = (leftoverId: string) => {
        const task = replica.createTask({ title: 'Use up Chili', category: 'Home' });
        database.dbUpdateTask({ ...task, generatedKind: 'leftoverUseUp', generatedSourceId: leftoverId });
        replica.refresh();
        return task.id;
      };
      const id = insertLeftover();
      const taskId = useUp(id);
      updateLeftover(replica, id, { finished: 'eaten' });
      expect(replica.tasks().some(t => t.id === taskId)).toBe(false);

      const { split } = splitLeftover(replica, (updateLeftover(replica, id, { finished: null }), id));
      const splitTask = useUp(split.id);
      deleteLeftover(replica, split.id);
      expect(replica.tasks().some(t => t.id === splitTask)).toBe(false);
    });

    it('splits a container across the freezer line, and deletes one', () => {
      const id = insertLeftover();
      const { original, split } = splitLeftover(replica, id);
      expect(original.frozen).toBeUndefined();
      expect(split).toMatchObject({ title: 'Chili', frozen: true, storedAt: original.storedAt });
      deleteLeftover(replica, split.id);
      expect(replica.leftovers().map(l => l.id)).toEqual([id]);
      updateLeftover(replica, id, { finished: 'tossed' });
      expect(() => splitLeftover(replica, id)).toThrow(/finished/);
    });
  });

  it('records every pantry write in Activity under one subject, with the snapshot an undo reads', () => {
    addToPantry(replica, ['rice']);
    const id = replica.groceryItems()[0].id;
    updatePantryItem(replica, { id, status: 'out' });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const entries = (require('../../../src/db/database') as typeof import('../../../src/db/database')).dbGetUnattendedLog();
    const pantry = entries.filter(e => e.subject === 'pantry');
    expect(pantry.map(e => e.actor)).toEqual(['agent', 'agent']);
    expect(pantry.every(e => e.revert && 'item' in e.revert.before && 'item' in e.revert.after)).toBe(true);
  });
});

describe('pantry undo and log_leftover', () => {
  // A separate block over the same replica, since the interesting question is
  // what the Activity screen's undo would do with the entries a write left.
  let replica: ReturnType<typeof openReplica>;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { agentRecordPlan } = require('../../../src/utils/agentRecordRevert') as typeof import('../../../src/utils/agentRecordRevert');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { dbGetUnattendedLog } = require('../../../src/db/database') as typeof import('../../../src/db/database');

  const stateOf = (r: ReturnType<typeof openReplica>) => ({
    project: () => null,
    stack: () => null,
    person: () => null,
    groceryHome: (id: string) => {
      const e = r.groceryListEntries().find(x => x.itemId === id && x.listId === null);
      return e ? { checked: e.checked } : null;
    },
    groceryItem: (id: string) => r.groceryItems().find(i => i.id === id) ?? null,
    itemBoxes: (id: string) => r.itemProducts().filter(p => p.itemId === id),
    leftover: (id: string) => r.leftovers().find(l => l.id === id) ?? null,
    aisleOverride: () => null,
    itemKeyTaken: () => false,
    exists: () => false,
    ruleList: () => [],
    hasNote: () => false,
    calendarRequest: () => null,
  });

  // The newest pantry entry by insertion order. Sorting on `at` alone is a coin
  // flip when two writes land in the same millisecond, which a fast run does:
  // the add and the change after it tie, and the comparator then picks either.
  const latest = () => {
    const newestId = (mockRaw as unknown as { getFirstSync: (sql: string) => { id: string } | null })
      .getFirstSync("SELECT id FROM unattended_log WHERE subject = 'pantry' ORDER BY rowid DESC")?.id;
    return dbGetUnattendedLog().find(e => e.id === newestId)!;
  };

  beforeAll(() => {
    replica = openReplica(':memory:');
  });

  beforeEach(() => {
    mockRaw.runSync('DELETE FROM grocery_items');
    mockRaw.runSync('DELETE FROM grocery_list_items');
    mockRaw.runSync('DELETE FROM grocery_item_products');
    mockRaw.runSync('DELETE FROM leftovers');
    mockRaw.runSync('DELETE FROM unattended_log');
    replica.refresh();
  });

  it('offers an undo of an item change only while the item is still as it was left', () => {
    addToPantry(replica, ['spinach']);
    const id = replica.groceryItems()[0].id;
    updatePantryItem(replica, { id, status: 'out', outcome: 'spoiled' });
    const entry = latest();
    expect(entry.revert).toBeTruthy();
    const plan = agentRecordPlan(entry, stateOf(replica));
    expect(plan).toMatchObject({ kind: 'restorePantryItem', itemId: id, patch: expect.objectContaining({ spoiledCount: 0 }) });

    // Someone marks it on hand in the app afterwards: the agent's result is gone, so no undo.
    updatePantryItem(replica, { id, status: 'have' });
    expect(agentRecordPlan(entry, stateOf(replica))).toEqual({ kind: 'none', reason: 'Changed since' });
  });

  it('reads as undone once the before state is back', () => {
    addToPantry(replica, ['rice']);
    const id = replica.groceryItems()[0].id;
    updatePantryItem(replica, { id, staple: true });
    const entry = latest();
    updatePantryItem(replica, { id, staple: false });
    expect(agentRecordPlan(entry, stateOf(replica))).toEqual({ kind: 'none', reason: 'Undone' });
  });

  it('undoes running low by taking the item back off the list, and a frozen portion by removing it', () => {
    addToPantry(replica, ['butter']);
    const id = replica.groceryItems()[0].id;
    updatePantryItem(replica, { id, runningLow: true, freezeSome: true });
    const plan = agentRecordPlan(latest(), stateOf(replica));
    expect(plan).toMatchObject({ kind: 'restorePantryItem', removeFromList: true, removeBoxIds: [replica.itemProducts()[0].id], boxes: [] });
  });

  it('restores a deleted portion from the before snapshot', () => {
    addToPantry(replica, ['bread']);
    const id = replica.groceryItems()[0].id;
    updatePantryItem(replica, { id, freezeSome: true });
    const portion = replica.itemProducts()[0];
    updatePantryBox(replica, portion.id, { status: 'out' });
    const plan = agentRecordPlan(latest(), stateOf(replica));
    expect(plan).toMatchObject({ kind: 'restorePantryItem', boxes: [expect.objectContaining({ id: portion.id, isPortion: true })] });
  });

  it('undoes marking a name on hand that the catalog did not have by clearing the claim', () => {
    addToPantry(replica, ['flour']);
    const plan = agentRecordPlan(latest(), stateOf(replica));
    expect(plan).toMatchObject({ kind: 'restorePantryItem', patch: expect.objectContaining({ onHandUntil: null }) });
  });

  it('logs a leftover, offers to remove it while it is open, and refuses once it is finished', () => {
    const made = logLeftover(replica, { title: 'Chili', keepDays: 4 });
    expect(listPantry(replica).entries.map(e => e.leftoverId)).toEqual([made.id]);
    expect(agentRecordPlan(latest(), stateOf(replica))).toEqual({ kind: 'removeLeftover', id: made.id });
    updateLeftover(replica, made.id, { finished: 'eaten' });
    expect(agentRecordPlan(dbGetUnattendedLog().filter(e => e.subject === 'pantry' && e.action === 'created')[0], stateOf(replica)))
      .toEqual({ kind: 'none', reason: 'Finished since' });
    expect(() => logLeftover(replica, { title: '   ' })).toThrow(/name/);
  });

  it('logs straight into the freezer', () => {
    logLeftover(replica, { title: 'Stock', frozen: true });
    expect(listPantry(replica, { filter: 'frozen' }).entries.map(e => e.title)).toEqual(['Stock']);
  });

  it('undoes a leftover freeze by its own snapshot', () => {
    const made = logLeftover(replica, { title: 'Soup' });
    updateLeftover(replica, made.id, { frozen: true });
    // Both entries can share a millisecond, so pick the edit by its action.
    const edit = dbGetUnattendedLog().find(e => e.subject === 'pantry' && e.action === 'edited')!;
    const plan = agentRecordPlan(edit, stateOf(replica));
    expect(plan).toMatchObject({ kind: 'restoreLeftover', id: made.id, patch: expect.objectContaining({ frozenAt: null }) });
  });
});
