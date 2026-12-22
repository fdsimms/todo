import { foldRows, foldWinner, NATURAL_KEYS, REFERENCES, SETTING_REFERENCES } from '../utils/naturalKeyFold';

describe('foldRows', () => {
  const phone = {
    id: 'a1', name: 'Milk', name_key: 'milk', aisle: 'Dairy', note: '',
    purchase_count: 5, last_purchased_at: '2026-03-01T00:00:00.000Z', created_at: '2026-01-05T00:00:00.000Z',
    is_staple: 0, price_history: JSON.stringify([{ at: '2026-03-01', priceMinor: 199 }]),
    last_price_minor: 199, last_priced_at: '2026-03-01', last_price_quantity: '1 gal',
    backfill_dismissed_fields: '["brand"]', updated_at: '2026-03-01T00:00:00.000Z',
  };
  const ipad = {
    id: 'b2', name: 'milk', name_key: 'milk', aisle: 'Other', note: 'oat',
    purchase_count: 3, last_purchased_at: '2026-04-01T00:00:00.000Z', created_at: '2026-02-01T00:00:00.000Z',
    is_staple: 1, price_history: JSON.stringify([{ at: '2026-04-01', priceMinor: 249 }]),
    last_price_minor: 249, last_priced_at: '2026-04-01', last_price_quantity: '1 gal',
    backfill_dismissed_fields: '["aisle"]', updated_at: '2026-04-01T00:00:00.000Z',
  };

  it('combines each column by its rule', () => {
    const out = foldRows('grocery_items', phone, ipad);
    expect(out).toMatchObject({
      id: 'a1',
      name: 'Milk',                 // survivor's plain value
      aisle: 'Dairy',
      note: 'oat',                  // blank on the survivor, filled
      purchase_count: 5,            // the larger, not the sum
      last_purchased_at: '2026-04-01T00:00:00.000Z',
      created_at: '2026-01-05T00:00:00.000Z',
      is_staple: 1,
      last_price_minor: 249,        // the price block from the later side
      last_priced_at: '2026-04-01',
    });
    expect(JSON.parse(String(out.price_history)).map((o: { priceMinor: number }) => o.priceMinor)).toEqual([249, 199]);
    expect(JSON.parse(String(out.backfill_dismissed_fields))).toEqual(['brand', 'aisle']);
    expect(out).not.toHaveProperty('updated_at');
  });

  // The property the whole design rests on: two devices folding the same pair,
  // or a merged row meeting its loser again, must not count anything twice.
  it('is idempotent: folding the loser in again changes nothing', () => {
    const once = foldRows('grocery_items', phone, ipad);
    const twice = foldRows('grocery_items', once, ipad);
    expect(twice).toEqual(once);
  });

  // Two phones that each added "Trader Joe's" and arranged it: a walk is one
  // person's arrangement, so the survivor keeps its own whole rather than a
  // merge of the two, and takes the other's only when it has none (#2938).
  it('keeps one copy\'s aisle walk whole when two stores fold', () => {
    const tj = (id: string, aisleOrder: string | null) =>
      ({ id, name: "Trader Joe's", name_key: 'trader joe s', aisle_order: aisleOrder, created_at: '2026-01-01' });
    const frozenFirst = JSON.stringify(['Frozen', 'Produce']);
    const produceFirst = JSON.stringify(['Produce', 'Frozen']);

    expect(foldRows('grocery_shops', tj('a', frozenFirst), tj('b', produceFirst)).aisle_order).toBe(frozenFirst);
    expect(foldRows('grocery_shops', tj('a', null), tj('b', produceFirst)).aisle_order).toBe(produceFirst);
    expect(foldRows('grocery_shops', tj('a', null), tj('b', null)).aisle_order).toBeNull();
  });

  it('keeps the newer price\'s own block whole, blank quantity included', () => {
    // The newer price was seen with no quantity; the older one's "1 pint"
    // must not be pinned to it.
    const out = foldRows(
      'grocery_items',
      { id: 'a1', last_price_minor: 429, last_priced_at: '2026-05-01', last_price_quantity: null },
      { id: 'b2', last_price_minor: 129, last_priced_at: '2026-04-01', last_price_quantity: '1 pint' },
    );
    expect(out).toMatchObject({ last_price_minor: 429, last_priced_at: '2026-05-01', last_price_quantity: null });
  });

  it('keeps a list entry unchecked unless both copies were checked', () => {
    expect(foldRows('grocery_list_items', { checked: 1 }, { checked: 0 }).checked).toBe(0);
    expect(foldRows('grocery_list_items', { checked: 1 }, { checked: 1 }).checked).toBe(1);
  });
});

describe('foldWinner', () => {
  it('picks the same id whichever side asks', () => {
    expect(foldWinner('a1', 'b2')).toBe('a1');
    expect(foldWinner('b2', 'a1')).toBe('a1');
  });
});

describe('REFERENCES', () => {
  const ref = (table: string, column: string) =>
    REFERENCES.find(r => r.table === table && r.column === column && r.target === 'grocery_items')!;

  it('moves a plain id and leaves other rows alone', () => {
    expect(ref('food_logs', 'item_id').rewrite({ id: 'f', item_id: 'b2' }, 'b2', 'a1')).toEqual({ id: 'f', item_id: 'a1' });
    expect(ref('food_logs', 'item_id').rewrite({ id: 'f', item_id: 'c3' }, 'b2', 'a1')).toBeNull();
  });

  it('only moves a generated task\'s source for the kinds whose source is an item', () => {
    const r = ref('tasks', 'generated_source_id');
    expect(r.rewrite({ generated_kind: 'groceryUseUp', generated_source_id: 'b2' }, 'b2', 'a1')?.generated_source_id).toBe('a1');
    expect(r.rewrite({ generated_kind: 'birthday', generated_source_id: 'b2' }, 'b2', 'a1')).toBeNull();
  });

  it('moves an id inside a link without touching a longer id that starts the same', () => {
    const r = ref('tasks', 'link_url');
    expect(r.rewrite({ link_url: 'dundundun://kitchen?item=grocery-b2' }, 'b2', 'a1')?.link_url)
      .toBe('dundundun://kitchen?item=grocery-a1');
    expect(r.rewrite({ link_url: 'dundundun://kitchen?item=grocery-b22' }, 'b2', 'a1')).toBeNull();
  });

  it('moves an id inside a JSON list', () => {
    const r = ref('saved_meals', 'items');
    const out = r.rewrite({ items: JSON.stringify([{ itemId: 'b2', label: 'milk' }, { itemId: 'x' }]) }, 'b2', 'a1');
    expect(JSON.parse(String(out?.items))).toEqual([{ itemId: 'a1', label: 'milk' }, { itemId: 'x' }]);
  });
});

describe('custom exercises', () => {
  // Two phones that each created "Cable fly" offline: one exercise, and every
  // set, routine and training max either phone wrote follows the survivor.
  it('meet on a custom name only, so an override of a built-in takes no part', () => {
    expect(NATURAL_KEYS.exercises).toEqual([{ columns: ['name_key'], ignoreNull: true }]);
  });

  it('keep the earlier creation date, and stay listed unless both copies were archived', () => {
    const a = { id: 'a1', name: 'Cable fly', name_key: 'cable fly', archived: 1, created_at: '2026-05-02', notes: '' };
    const b = { id: 'b2', name: 'cable fly', name_key: 'cable fly', archived: 0, created_at: '2026-05-01', notes: 'Low pulley' };
    expect(foldRows('exercises', a, b)).toMatchObject({ id: 'a1', created_at: '2026-05-01', archived: 0, notes: 'Low pulley' });
  });

  it('keep the other names of both copies', () => {
    const a = { id: 'a1', name: 'Cable fly', name_key: 'cable fly', created_at: '2026-05-02', other_names: '["Pec fly"]' };
    const b = { id: 'b2', name: 'cable fly', name_key: 'cable fly', created_at: '2026-05-01', other_names: '["Pec fly","Cable crossover"]' };
    expect(JSON.parse(String(foldRows('exercises', a, b).other_names))).toEqual(['Pec fly', 'Cable crossover']);
  });

  it('move the sets, routine items and training maxes that named the loser', () => {
    const refs = REFERENCES.filter(r => r.target === 'exercises');
    expect(refs.find(r => r.table === 'gym_exercises')!.rewrite({ id: 'g1|b2', gym_id: 'g1', exercise_id: 'b2', notes: 'Rack 3' }, 'b2', 'a1'))
      .toEqual({ id: 'g1|a1', gym_id: 'g1', exercise_id: 'a1', notes: 'Rack 3' });
    const byTable = (table: string) => refs.find(r => r.table === table)!;
    expect(byTable('workout_sets').rewrite({ id: 's', exercise_id: 'b2' }, 'b2', 'a1')).toEqual({ id: 's', exercise_id: 'a1' });
    const routine = byTable('workout_routines').rewrite(
      { items: JSON.stringify([{ exerciseId: 'b2', targets: [] }, { exerciseId: 'lib:barbell-squat', targets: [] }]) }, 'b2', 'a1');
    expect(JSON.parse(String(routine?.items)).map((i: { exerciseId: string }) => i.exerciseId)).toEqual(['a1', 'lib:barbell-squat']);
    const version = byTable('workout_routine_versions').rewrite({ items: JSON.stringify([{ exerciseId: 'b2', targets: [] }]) }, 'b2', 'a1');
    expect(JSON.parse(String(version?.items)).map((i: { exerciseId: string }) => i.exerciseId)).toEqual(['a1']);
    const program = byTable('workout_programs').rewrite({ training_maxes: JSON.stringify([{ exerciseId: 'b2', kg: 100 }]) }, 'b2', 'a1');
    expect(JSON.parse(String(program?.training_maxes))).toEqual([{ exerciseId: 'a1', kg: 100 }]);
  });
});

describe('SETTING_REFERENCES', () => {
  it('moves the trip\'s store and a collapsed recipe group', () => {
    const trip = SETTING_REFERENCES.find(s => s.key === 'grocery_trip_shop_id')!;
    expect(trip.rewrite('s2', 's2', 's1')).toBe('s1');
    expect(trip.rewrite('s9', 's2', 's1')).toBeNull();
    const collapsed = SETTING_REFERENCES.find(s => s.key === 'collapsedGroceryGroups')!;
    expect(JSON.parse(collapsed.rewrite('["recipe:r2","aisle:Dairy"]', 'r2', 'r1')!)).toEqual(['recipe:r1', 'aisle:Dairy']);
  });
});
