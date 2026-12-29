/**
 * Keeping dundundun and Wanderment in step, as pure logic: what the server said, what the app has and what was agreed last
 * time go in; the changes to make here and what to send back come out. `useWandermentStore` does both.
 *
 * Two kinds of thing cross over, in a project paired with a trip:
 *  - **Trip tasks** come from the trip (a booking, an answer). Checking one off here sends only a booking back.
 *  - **The person's own tasks** in the project are copied there as their private to-dos (title, day and whether it's done,
 *    never notes or subtasks), and a to-do added there becomes a task here.
 *
 * Every task this makes has a derived id, so two devices running it make one task.
 *
 * The record of last time (`TripBase`) is what tells "changed there" from "changed here". Without it a task the person
 * deleted would be made again, and a check-off undone on either side would be put back.
 */

import { derivedId } from './syncIds';

export interface WandermentTripTask {
  key: string;
  title: string;
  /** `YYYY-MM-DD`, or null. */
  due: string | null;
  note: string;
  /** Where in Wanderment to do it, after `#/t/<trip>/`. */
  path: string;
  canCheck: boolean;
}

export interface WandermentTodo {
  id: string | null;
  ref: string | null;
  title: string;
  due: string | null;
  done: boolean;
}

export interface WandermentTrip {
  id: string;
  title: string;
  startsOn: string | null;
  endsOn: string | null;
  rev: number;
  todos: WandermentTodo[];
  tasks: WandermentTripTask[];
  settled: Record<string, 'done' | 'gone'>;
}

/** A task as this pass needs it. `due` is its day key. */
export interface LocalTask {
  id: string;
  title: string;
  due: string | null;
  done: boolean;
  archived: boolean;
  /** A top-level task of the paired project. */
  inProject: boolean;
}

export interface Agreed { title: string; due: string | null; done: boolean }
export interface TripBase {
  /** By trip-task key. `closed`: Wanderment no longer counted it as something to do. */
  tasks: Record<string, Agreed & { id: string; closed: boolean }>;
  /** By task id. */
  todos: Record<string, Agreed>;
}
export const emptyBase = (): TripBase => ({ tasks: {}, todos: {} });

export type LocalChange =
  | { type: 'create'; id: string; title: string; due: string | null; done: boolean; path: string | null; note: string }
  | { type: 'edit'; id: string; title?: string; due?: string | null }
  | { type: 'complete' | 'uncomplete' | 'archive' | 'move'; id: string };

export interface SyncPlan {
  changes: LocalChange[];
  send: {
    todos: WandermentTodo[];
    links: { key: string; ref: string }[];
    booked: { key: string; done: boolean }[];
  };
  base: TripBase;
}

const MAX_TODOS = 300;

export const tripTaskId = (tripId: string, key: string) => derivedId(`wanderment:task:${tripId}:${key}`);
export const todoTaskId = (todoId: string) => derivedId(`wanderment:todo:${todoId}`);
export const tripProjectId = (tripId: string) => derivedId(`wanderment:project:${tripId}`);

/** The keys to ask Wanderment about: everything a task was made for. */
export const knownKeys = (base: TripBase): string[] => Object.keys(base.tasks);

/** A value changed on one side wins; changed on both, the one made here does. */
function merge<T>(was: T, here: T, there: T): T {
  return here === was ? there : here;
}

export function planWandermentSync(
  trip: WandermentTrip,
  base: TripBase,
  /** Every task that could matter, by id: the project's, and any this pass made before, wherever it went. */
  local: ReadonlyMap<string, LocalTask>,
): SyncPlan {
  const changes: LocalChange[] = [];
  const next = emptyBase();
  const links: SyncPlan['send']['links'] = [];
  const booked: SyncPlan['send']['booked'] = [];
  const tripTaskIds = new Set<string>();

  const open = new Map(trip.tasks.map((t) => [t.key, t]));
  const keys = new Set([...open.keys(), ...Object.keys(base.tasks)]);
  for (const key of keys) {
    const there = open.get(key);
    const was = base.tasks[key];
    const id = was?.id ?? tripTaskId(trip.id, key);
    tripTaskIds.add(id);
    const here = local.get(id);
    const books = key.startsWith('book:');

    if (!here) {
      // Gone from here after being made: the person deleted it, so it stays deleted.
      if (was) next.tasks[key] = was;
      else if (there) {
        changes.push({ type: 'create', id, title: there.title, due: there.due, done: false, path: there.path, note: there.note });
        next.tasks[key] = { id, title: there.title, due: there.due, done: false, closed: false };
        links.push({ key, ref: id });
      }
      continue;
    }
    links.push({ key, ref: id });
    if (!here.inProject && !here.archived) changes.push({ type: 'move', id });
    const agreed = was ?? { id, title: here.title, due: here.due, done: here.done, closed: false };

    if (there) {
      const title = merge(agreed.title, here.title, there.title);
      const due = merge(agreed.due, here.due, there.due);
      if (title !== here.title || due !== here.due) {
        changes.push({ type: 'edit', id, ...(title !== here.title ? { title } : {}), ...(due !== here.due ? { due } : {}) });
      }
      let done = here.done;
      let closed = false;
      if (agreed.closed && here.done && !here.archived) {
        // It's to do again over there.
        changes.push({ type: 'uncomplete', id });
        done = false;
      } else if (there.canCheck && here.done) {
        booked.push({ key, done: true });
        closed = true;
      }
      next.tasks[key] = { id, title: there.title, due: there.due, done, closed };
      continue;
    }

    const became = trip.settled[key];
    let done = here.done;
    if (books && agreed.closed && agreed.done && !here.done) {
      booked.push({ key, done: false });
    } else if (became === 'done' && !agreed.closed && !here.done && !here.archived) {
      changes.push({ type: 'complete', id });
      done = true;
    } else if (became === 'gone' && !agreed.closed && !here.done && !here.archived) {
      changes.push({ type: 'archive', id });
    }
    next.tasks[key] = { id, title: here.title, due: here.due, done, closed: true };
  }

  const todos: WandermentTodo[] = [];
  const handled = new Set<string>();
  const keep = (id: string, todoId: string | null, value: Agreed) => {
    todos.push({ id: todoId, ref: id, ...value });
    next.todos[id] = value;
    handled.add(id);
  };
  // A to-do with no task yet may already be one here: the connection was remade, which drops the pointers.
  const untracked = [...local.values()].filter((t) => t.inProject && !t.archived && !tripTaskIds.has(t.id) && !base.todos[t.id]);
  const referenced = new Set(trip.todos.map((t) => t.ref).filter(Boolean));

  for (const there of trip.todos) {
    let id = there.ref;
    if (!id) {
      const made = todoTaskId(there.id!);
      const same = local.has(made) ? made : untracked.find((t) => t.title === there.title && !referenced.has(t.id) && !handled.has(t.id))?.id;
      id = same ?? made;
      if (!local.has(id)) {
        changes.push({ type: 'create', id, title: there.title, due: there.due, done: there.done, path: null, note: '' });
        keep(id, there.id, { title: there.title, due: there.due, done: there.done });
        continue;
      }
    }
    const here = local.get(id);
    // Deleted, archived or moved out of the project here: it comes off over there.
    if (!here || here.archived || !here.inProject || tripTaskIds.has(id)) continue;
    const was = base.todos[id] ?? { title: here.title, due: here.due, done: here.done };
    const value = {
      title: merge(was.title, here.title, there.title),
      due: merge(was.due, here.due, there.due),
      done: merge(was.done, here.done, there.done),
    };
    if (value.title !== here.title || value.due !== here.due) {
      changes.push({ type: 'edit', id, ...(value.title !== here.title ? { title: value.title } : {}), ...(value.due !== here.due ? { due: value.due } : {}) });
    }
    if (value.done !== here.done) changes.push({ type: value.done ? 'complete' : 'uncomplete', id });
    keep(id, there.id, value);
  }

  for (const here of local.values()) {
    if (!here.inProject || here.archived || handled.has(here.id) || tripTaskIds.has(here.id)) continue;
    // Sent before and gone from there now: it was removed there, so it's archived here rather than sent again.
    if (base.todos[here.id]) {
      changes.push({ type: 'archive', id: here.id });
      continue;
    }
    // Only what's still open is copied over for the first time.
    if (!here.done) keep(here.id, null, { title: here.title, due: here.due, done: false });
  }

  // Wanderment takes this many, so what's finished is let go of first.
  const sent = [...todos].sort((a, b) => Number(a.done) - Number(b.done)).slice(0, MAX_TODOS);
  return { changes, send: { todos: sent, links, booked }, base: next };
}

/** Whether there's anything to send: nothing here to say means no write over there. */
export function needsSend(trip: WandermentTrip, plan: SyncPlan, sentProject: string | null, project: string): boolean {
  if (sentProject !== project || plan.send.booked.length) return true;
  const shape = (list: WandermentTodo[]) => JSON.stringify(list.map((t) => [t.ref, t.title, t.due, t.done]).sort());
  return shape(plan.send.todos) !== shape(trip.todos);
}

/** The server's address as typed, without a trailing slash, or '' when it isn't an https address. */
export function wandermentServer(address: string): string {
  const trimmed = address.trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  return /^https:\/\/[^/\s?#]+$/i.test(url) ? url : '';
}

export const wandermentLink = (server: string, tripId: string, path: string) => `${server}/#/t/${tripId}/${path}`;
/** Whether a task's link opens something in Wanderment. */
export const isWandermentLink = (url: string | null | undefined): boolean => !!url && /^https:\/\/[^/]+\/#\/t\/[^/]+\/(item|house|look|dates|questions|wants)\b/.test(url);

export const REDIRECT_URI = 'dundundun://wanderment';
export const isWandermentCallback = (url: string): boolean => /^dundundun:\/\/\/?wanderment\/?(\?|$)/i.test(url.trim());
