import { create } from 'zustand';
import { dbGetSetting, dbSetSetting } from '../db/database';
import {
  beginWandermentSignIn, fetchWandermentTrip, fetchWandermentTrips, finishWandermentSignIn, forgetWandermentSignIn,
  hasWandermentSignIn, saveWandermentTrip, unpairWandermentTrip, WandermentError, type WandermentTripCard,
} from '../services/wanderment';
import { dayKeyOf, dayKeyToDate, getLogicalDayKey } from '../utils/dateUtils';
import { isDemoModeActive } from '../utils/demoState';
import {
  emptyBase, knownKeys, needsSend, planWandermentSync, todoTaskId, tripProjectId, tripTaskId, wandermentLink,
  type LocalChange, type LocalTask, type TripBase, type WandermentTrip,
} from '../utils/wandermentSync';
import { useProjectStore } from './useProjectStore';
import { useTaskStore } from './useTaskStore';

/**
 * The Wanderment connection: which project goes with which trip, and the pass that keeps them in step. Kept in a
 * device-local setting (not synced): every id the pass makes is derived, so a second device makes the same rows.
 */

const SETTING = 'wandermentState';

/** `project`: a project id, null until the person picks one, or 'off'. */
export interface WandermentPair {
  project: string | null;
  /** The project Wanderment was last told about. */
  sent: string | null;
  base: TripBase;
}

interface Saved {
  server: string;
  /** Whether the trips there at connecting have been listed. Ones that appear after get a project by themselves. */
  listed: boolean;
  trips: WandermentTripCard[];
  pairs: Record<string, WandermentPair>;
}

const nothing = (server = ''): Saved => ({ server, listed: false, trips: [], pairs: {} });

interface WandermentStore extends Saved {
  connected: boolean;
  syncing: boolean;
  problem: 'signedOut' | 'unavailable' | null;
  initialize: () => Promise<void>;
  setServer: (server: string) => void;
  /** Returns the page to open in the browser. Throws WandermentError. */
  connect: () => Promise<string>;
  finishConnect: (url: string) => Promise<void>;
  disconnect: () => Promise<void>;
  /** A project id, 'new' for one made now, or 'off'. */
  setProject: (tripId: string, choice: string) => Promise<void>;
  sync: () => Promise<void>;
}

function persist(s: Saved): void {
  dbSetSetting(SETTING, JSON.stringify({ server: s.server, listed: s.listed, trips: s.trips, pairs: s.pairs }));
}

function load(): Saved {
  try {
    return { ...nothing(), ...(JSON.parse(dbGetSetting(SETTING) || '{}') as Partial<Saved>) };
  } catch {
    return nothing();
  }
}

const noonOf = (key: string) => { const d = dayKeyToDate(key); d.setHours(12); return d.toISOString(); };
const isOver = (trip: WandermentTripCard) => !!trip.endsOn && trip.endsOn < getLogicalDayKey(new Date());

/** Makes the trip's own project, or finds the one already made for it. */
function ownProject(trip: WandermentTripCard): string {
  const id = tripProjectId(trip.id);
  const projects = useProjectStore.getState();
  const away = { awayStart: trip.startsOn ? noonOf(trip.startsOn) : null, awayEnd: trip.endsOn ? noonOf(trip.endsOn) : null };
  const have = projects.getProjectById(id);
  if (!have) projects.createProject(trip.title, { id, ...away });
  // Dates picked after the project was made.
  else if (!have.awayStart && away.awayStart) projects.updateProject(id, away);
  return id;
}

/** The project's tasks, and any this pass made or was told about, wherever they are now. */
function localTasks(trip: WandermentTrip, projectId: string, base: TripBase): Map<string, LocalTask> {
  const wanted = new Set<string>([
    ...Object.values(base.tasks).map(t => t.id),
    ...Object.keys(base.todos),
    ...trip.tasks.map(t => tripTaskId(trip.id, t.key)),
    ...trip.todos.map(t => t.ref ?? todoTaskId(t.id!)),
  ]);
  const out = new Map<string, LocalTask>();
  for (const t of useTaskStore.getState().tasks) {
    const inProject = t.projectId === projectId && !t.parentId;
    if (!inProject && !wanted.has(t.id)) continue;
    out.set(t.id, {
      id: t.id, title: t.title, done: t.completed, archived: t.archived, inProject,
      due: t.dueDate ? dayKeyOf(new Date(t.dueDate)) : null,
    });
  }
  return out;
}

function apply(changes: LocalChange[], tripId: string, projectId: string, server: string): void {
  for (const c of changes) {
    const tasks = useTaskStore.getState();
    if (c.type === 'create') {
      tasks.addTask({
        title: c.title, projectId, notes: c.note, dueDate: c.due ? noonOf(c.due) : null,
        ...(c.path ? { linkUrl: wandermentLink(server, tripId, c.path) } : {}),
      }, c.id, { skipTitleRules: true });
      if (c.done) useTaskStore.getState().completeTask(c.id, { autoCompleted: true });
    } else if (c.type === 'edit') {
      tasks.updateTask(c.id, {
        ...(c.title !== undefined ? { title: c.title } : {}),
        ...(c.due !== undefined ? { dueDate: c.due ? noonOf(c.due) : null } : {}),
      }, { skipPostponeCount: true });
    } else if (c.type === 'move') {
      tasks.updateTask(c.id, { projectId });
    } else if (c.type === 'archive') {
      // Not archiveTask: nothing the person did, so it mustn't arm undo.
      tasks.updateTask(c.id, { archived: true, archivedAt: new Date().toISOString(), pinned: false });
    } else if (c.type === 'complete') {
      tasks.completeTask(c.id, { autoCompleted: true });
    } else {
      tasks.uncompleteTask(c.id);
    }
  }
}

async function syncTrip(card: WandermentTripCard): Promise<void> {
  const before = useWandermentStore.getState().pairs[card.id];
  if (!before?.project || before.project === 'off') return;
  const trip = await fetchWandermentTrip(card.id, getLogicalDayKey(new Date()), knownKeys(before.base));
  // The person may have changed the pairing, or started the demo, while that was away.
  const s = useWandermentStore.getState();
  const pair = s.pairs[card.id];
  if (isDemoModeActive() || !s.connected || !pair || pair.project !== before.project) return;
  const projectId = pair.project!;
  if (!useProjectStore.getState().getProjectById(projectId)) {
    s.pairs[card.id] = { ...pair, project: 'off' };
    useWandermentStore.setState({ pairs: { ...s.pairs } });
    persist(useWandermentStore.getState());
    await unpairWandermentTrip(card.id);
    return;
  }
  const plan = planWandermentSync(trip, pair.base, localTasks(trip, projectId, pair.base));
  apply(plan.changes, card.id, projectId, s.server);
  if (needsSend(trip, plan, pair.sent, projectId)) {
    await saveWandermentTrip(card.id, { rev: trip.rev, project: projectId, ...plan.send });
  }
  const after = useWandermentStore.getState();
  if (after.pairs[card.id]?.project !== projectId) return;
  useWandermentStore.setState({ pairs: { ...after.pairs, [card.id]: { project: projectId, sent: projectId, base: plan.base } } });
  persist(useWandermentStore.getState());
}

let running: Promise<void> | null = null;

export const useWandermentStore = create<WandermentStore>((set, get) => ({
  ...nothing(),
  connected: false,
  syncing: false,
  problem: null,

  async initialize() {
    if (isDemoModeActive()) return;
    set({ ...load(), connected: await hasWandermentSignIn() });
  },

  setServer(server) {
    set({ server });
    persist(get());
  },

  connect() {
    return beginWandermentSignIn(get().server);
  },

  async finishConnect(url) {
    try {
      if (await finishWandermentSignIn(url) !== 'connected') return;
    } catch (e) {
      set({ problem: e instanceof WandermentError && e.problem === 'signedOut' ? 'signedOut' : 'unavailable' });
      return;
    }
    set({ connected: true, problem: null });
    await get().sync();
  },

  async disconnect() {
    for (const [tripId, pair] of Object.entries(get().pairs)) {
      // Best effort: with no signal it still disconnects here.
      if (pair.sent) await unpairWandermentTrip(tripId).catch(() => {});
    }
    await forgetWandermentSignIn();
    set({ ...nothing(get().server), connected: false, problem: null });
    persist(get());
  },

  async setProject(tripId, choice) {
    const card = get().trips.find(t => t.id === tripId);
    if (!card) return;
    const project = choice === 'new' ? ownProject(card) : choice;
    const pair = get().pairs[tripId] ?? { project: null, sent: null, base: emptyBase() };
    // Another project means other tasks of your own: what was agreed about the old ones no longer applies.
    const base = project === pair.project ? pair.base : { tasks: pair.base.tasks, todos: {} };
    set({ pairs: { ...get().pairs, [tripId]: { ...pair, project, base } } });
    persist(get());
    if (project === 'off' && pair.sent) await unpairWandermentTrip(tripId).catch(() => {});
    else await get().sync();
  },

  sync() {
    if (!get().connected || isDemoModeActive()) return Promise.resolve();
    if (running) return running;
    running = (async () => {
      set({ syncing: true });
      try {
        const trips = await fetchWandermentTrips();
        if (isDemoModeActive() || !get().connected) return;
        const { listed, pairs } = get();
        const next = { ...pairs };
        for (const trip of trips) {
          if (!next[trip.id]) {
            next[trip.id] = { project: listed && !isOver(trip) ? ownProject(trip) : null, sent: null, base: emptyBase() };
          } else if (next[trip.id].project === tripProjectId(trip.id) && useProjectStore.getState().getProjectById(tripProjectId(trip.id))) {
            ownProject(trip);
          }
        }
        set({ trips, pairs: next, listed: true });
        persist(get());
        for (const trip of trips) {
          try {
            await syncTrip(trip);
          } catch (e) {
            // Changed over there mid-send: the next pass reads it again.
            if (!(e instanceof WandermentError && e.problem === 'conflict')) throw e;
          }
        }
        set({ problem: null });
      } catch (e) {
        const problem = e instanceof WandermentError && e.problem === 'signedOut' ? 'signedOut' : 'unavailable';
        set({ problem });
      } finally {
        set({ syncing: false });
        running = null;
      }
    })();
    return running;
  },
}));
