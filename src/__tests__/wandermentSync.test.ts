import {
  emptyBase, isWandermentCallback, isWandermentLink, needsSend, planWandermentSync, todoTaskId, tripTaskId, wandermentServer,
  type LocalTask, type SyncPlan, type TripBase, type WandermentTrip, type WandermentTripTask,
} from '../utils/wandermentSync';

const book: WandermentTripTask = { key: 'book:i1', title: 'Book: Boat trip', due: '2027-01-10', note: '', path: 'item/i1', canCheck: true };
const trip = (over: Partial<WandermentTrip> = {}): WandermentTrip => ({ id: 't1', title: 'Coast', startsOn: null, endsOn: null, rev: 1, todos: [], tasks: [], settled: {}, ...over });
const task = (id: string, over: Partial<LocalTask> = {}): LocalTask => ({ id, title: 'Renew passport', due: null, done: false, archived: false, inProject: true, ...over });
const local = (...tasks: LocalTask[]) => new Map(tasks.map((t) => [t.id, t]));
const types = (p: SyncPlan) => p.changes.map((c) => c.type);
const bookId = tripTaskId('t1', 'book:i1');
const booking = (over: Partial<LocalTask> = {}) => task(bookId, { title: book.title, due: book.due, ...over });
const linked = (over: Partial<TripBase['tasks'][string]> = {}): TripBase => ({
  tasks: { 'book:i1': { id: bookId, title: book.title, due: book.due, done: false, closed: false, ...over } }, todos: {},
});

describe('trip tasks', () => {
  it('makes a task once, with an id every device agrees on', () => {
    const first = planWandermentSync(trip({ tasks: [book] }), emptyBase(), local());
    expect(first.changes).toEqual([expect.objectContaining({ type: 'create', id: bookId, path: 'item/i1' })]);
    const second = planWandermentSync(trip({ tasks: [book] }), first.base, local(booking()));
    expect(second.changes).toEqual([]);
    expect(second.send.todos).toEqual([]);
  });

  it('leaves a deleted one deleted', () => {
    expect(planWandermentSync(trip({ tasks: [book] }), linked(), local()).changes).toEqual([]);
  });

  it('books it when checked off here, and only a booking', () => {
    expect(planWandermentSync(trip({ tasks: [book] }), linked(), local(booking({ done: true }))).send.booked).toEqual([{ key: 'book:i1', done: true }]);
    const look = { ...book, key: 'look:s1', canCheck: false };
    const id = tripTaskId('t1', 'look:s1');
    const made = planWandermentSync(trip({ tasks: [look] }), emptyBase(), local()).base;
    const checked = planWandermentSync(trip({ tasks: [look] }), made, local(task(id, { title: look.title, due: look.due, done: true })));
    expect(checked.send.booked).toEqual([]);
    expect(checked.changes).toEqual([]);
  });

  it('opens it again over there when unchecked here', () => {
    const plan = planWandermentSync(trip({ settled: { 'book:i1': 'done' } }), linked({ done: true, closed: true }), local(booking()));
    expect(plan.send.booked).toEqual([{ key: 'book:i1', done: false }]);
    expect(types(plan)).toEqual([]);
  });

  it('follows what was done, dropped or reopened over there', () => {
    expect(types(planWandermentSync(trip({ settled: { 'book:i1': 'done' } }), linked(), local(booking())))).toEqual(['complete']);
    expect(types(planWandermentSync(trip({ settled: { 'book:i1': 'gone' } }), linked(), local(booking())))).toEqual(['archive']);
    expect(types(planWandermentSync(trip({ tasks: [book] }), linked({ done: true, closed: true }), local(booking({ done: true }))))).toEqual(['uncomplete']);
  });

  it('takes a new date from there unless it was changed here', () => {
    const moved = trip({ tasks: [{ ...book, due: '2027-01-12' }] });
    expect(planWandermentSync(moved, linked(), local(booking())).changes).toEqual([{ type: 'edit', id: bookId, due: '2027-01-12' }]);
    expect(planWandermentSync(moved, linked(), local(booking({ due: '2027-01-08' }))).changes).toEqual([]);
  });

  it('moves it when the trip is paired with another project', () => {
    expect(types(planWandermentSync(trip({ tasks: [book] }), linked(), local(booking({ inProject: false }))))).toEqual(['move']);
  });
});

describe('your own tasks', () => {
  it('copies open ones over, and no finished ones the first time', () => {
    const plan = planWandermentSync(trip(), emptyBase(), local(task('a'), task('b', { done: true })));
    expect(plan.send.todos).toEqual([{ id: null, ref: 'a', title: 'Renew passport', due: null, done: false }]);
  });

  const sent = (): TripBase => ({ tasks: {}, todos: { a: { title: 'Renew passport', due: null, done: false } } });
  const there = (over = {}) => ({ id: 'w1', ref: 'a', title: 'Renew passport', due: null, done: false, ...over });

  it('passes a check-off either way', () => {
    expect(types(planWandermentSync(trip({ todos: [there({ done: true })] }), sent(), local(task('a'))))).toEqual(['complete']);
    expect(planWandermentSync(trip({ todos: [there()] }), sent(), local(task('a', { done: true }))).send.todos[0].done).toBe(true);
  });

  it('takes it off there when deleted here, and archives it here when removed there', () => {
    expect(planWandermentSync(trip({ todos: [there()] }), sent(), local()).send.todos).toEqual([]);
    const plan = planWandermentSync(trip(), sent(), local(task('a')));
    expect(types(plan)).toEqual(['archive']);
    expect(plan.send.todos).toEqual([]);
  });

  it('makes a task for a to-do added there', () => {
    const plan = planWandermentSync(trip({ todos: [there({ ref: null, title: 'Buy sunscreen' })] }), emptyBase(), local());
    expect(plan.changes).toEqual([expect.objectContaining({ type: 'create', id: todoTaskId('w1'), title: 'Buy sunscreen' })]);
    expect(plan.send.todos).toEqual([expect.objectContaining({ id: 'w1', ref: todoTaskId('w1') })]);
  });

  it('matches by title after connecting again instead of making a second one', () => {
    const plan = planWandermentSync(trip({ todos: [there({ ref: null })] }), emptyBase(), local(task('a')));
    expect(plan.changes).toEqual([]);
    expect(plan.send.todos).toEqual([expect.objectContaining({ id: 'w1', ref: 'a' })]);
  });

  it('writes nothing when nothing changed', () => {
    const t = trip({ todos: [there()] });
    const plan = planWandermentSync(t, sent(), local(task('a')));
    expect(needsSend(t, plan, 'p', 'p')).toBe(false);
    expect(needsSend(t, plan, null, 'p')).toBe(true);
  });
});

describe('addresses', () => {
  it('takes only an https address', () => {
    expect(wandermentServer(' trips.example.com/ ')).toBe('https://trips.example.com');
    expect(wandermentServer('http://trips.example.com')).toBe('');
    expect(wandermentServer('trips.example.com/path')).toBe('');
  });
  it('knows its own links', () => {
    expect(isWandermentLink('https://trips.example.com/#/t/abc/item/i1')).toBe(true);
    expect(isWandermentLink('https://example.com/#/t/abc')).toBe(false);
    expect(isWandermentCallback('dundundun://wanderment?code=x')).toBe(true);
    expect(isWandermentCallback('dundundun://wandermentx')).toBe(false);
  });
});
