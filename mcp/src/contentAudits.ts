/**
 * Content audits: checklists Claude works through by reading what's saved (a recipe, a template, a
 * grocery item), for what needs judgment and no lint can decide ("is every ingredient used in a
 * step?"), a batch at a time, remembered per item.
 *
 * What's remembered is per item and per check, not per run: which version of a check passed which
 * content (a hash of what the checks read), when and by whom. So an item added or edited since its
 * check, or a check whose version went up, is due again, and a run can stop after any batch without
 * losing what it covered. Each run is kept too, for when it last ran and how often it found something.
 *
 * The records are the server's own bookkeeping, in their own SQLite file (`AUDIT_STORE_PATH`, beside
 * `confirm.db`), never the replica: nothing here reaches the phone or Activity. That is why
 * record_audit and close_audit_findings sit outside the confirm guard (docs/arch/mcp-server.md,
 * "Content audits"); fixing what an audit found is an ordinary write tool, previewed like any other.
 *
 * The same design runs in Franki's MCP (fdsimms/flashcards, server/mcp/franki_mcp/audits.py).
 */
import { createHash } from 'node:crypto';
import BetterSqlite3 from 'better-sqlite3';
import { getRecipe } from './kitchenTools';
import type { Replica } from './replica';
import { getTemplate } from './tools';

export type AuditSource = 'recipes' | 'templates' | 'grocery_items';

export interface AuditCheck {
  id: string;
  /** Raise it when what the check asks changes enough that an item it passed should be checked again. */
  version: number;
  ask: string;
}

export interface AuditDefinition {
  id: string;
  title: string;
  about: string;
  source: AuditSource;
  checks: AuditCheck[];
}

/** The most items one batch can hold. */
export const AUDIT_BATCH_MAX = 25;

export const AUDITS: AuditDefinition[] = [
  {
    id: 'recipes',
    title: 'Recipes',
    source: 'recipes',
    about: 'Whether a recipe would cook as written: the parts lint_recipes can\'t decide. A finding quotes the ingredient or step and says what\'s right instead; the fix is a patch_recipe the person approves.',
    checks: [
      { id: 'amounts', version: 1, ask: 'Each ingredient\'s amount is plausible for the servings and the dish: no teaspoon where a cup is meant, no salt for forty in a dish for four.' },
      { id: 'ingredients-used', version: 1, ask: 'Every ingredient is used in a step, and every ingredient a step uses is in the list (or plainly a pantry staple like water).' },
      { id: 'steps', version: 1, ask: 'The steps are complete and in a workable order: nothing used before it is prepared, no missing step between two that need one (preheating, resting, draining), and each step\'s timer, when set, fits what it says.' },
      { id: 'times', version: 1, ask: 'The total and prep minutes, oven temperature and leftover days, when filled, are plausible for the dish.' },
    ],
  },
  {
    id: 'templates',
    title: 'Templates',
    source: 'templates',
    about: 'Whether a template does what its name says when it runs: the parts template_library_check can\'t decide. A finding names the item or question and suggests the change; the fix is an update_template the person approves.',
    checks: [
      { id: 'complete', version: 1, ask: 'The items cover what the template is for, with nothing obviously missing (packing for a trip with no toiletries, a cleaning routine that skips a room it names).' },
      { id: 'order', version: 1, ask: 'The items are in a sensible order, and each wait or offset fits it: nothing scheduled before what it depends on.' },
      { id: 'wording', version: 1, ask: 'Each item says what to do in plain words a person would act on, and questions ask one thing each.' },
    ],
  },
  {
    id: 'grocery-catalog',
    title: 'Grocery catalog',
    source: 'grocery_items',
    about: 'Whether each item in the grocery catalog is filed and named well: the parts catalog_audit can\'t decide. The most bought come first. A finding suggests the change; the fix is an update_grocery_item (or update_grocery_items for several) the person approves.',
    checks: [
      { id: 'aisle', version: 1, ask: 'The aisle is where a typical grocery store keeps the item (not "Other" or a guess when there\'s a clear answer), consistent with similar items in the catalog.' },
      { id: 'name', version: 1, ask: 'The name is what a person would write on a list: no brand or package size in it when a variant can hold them, and not a product database\'s phrasing.' },
      { id: 'quantity', version: 1, ask: 'The quantity and note, when filled, make sense for the item.' },
    ],
  },
];

// ==== Items ====

export interface AuditItem {
  itemId: string;
  title: string;
  contentHash: string;
  /** What the checks read, and what the hash is of. */
  content: unknown;
}

/** `value` as JSON with its keys sorted, so the same content always hashes the same. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v);
}

export function digest(value: unknown): string {
  return createHash('sha256').update(stableJson(value)).digest('hex').slice(0, 16);
}

/** What changes with use rather than with an edit, so cooking a recipe doesn't make it due again. */
const RECIPE_USAGE = ['vote', 'timesCooked', 'lastCooked', 'upNext', 'lastCookMinutes'] as const;

function item(itemId: string, title: string, content: unknown): AuditItem {
  return { itemId, title, content, contentHash: digest(content) };
}

/** The items an audit covers, in the order a batch takes them. */
export function auditItems(replica: Replica, audit: AuditDefinition): AuditItem[] {
  if (audit.source === 'recipes') {
    // Newest first: a recipe just imported or written is the likeliest to need a second look.
    return [...replica.recipes()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .flatMap(r => {
        const detail = getRecipe(replica, r.id);
        if (!detail) return [];
        const content: Record<string, unknown> = { ...detail };
        for (const key of RECIPE_USAGE) delete content[key];
        return [item(r.id, r.name, content)];
      });
  }
  if (audit.source === 'templates') {
    return [...replica.templates()]
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .flatMap(t => {
        const plan = getTemplate(replica, t.id);
        if (!plan) return [];
        const { version: _version, ...content } = plan;
        return [item(t.id, t.name, content)];
      });
  }
  // The most bought first: those are the rows the person sees every trip.
  return [...replica.groceryItems()]
    .sort((a, b) => b.purchaseCount - a.purchaseCount || a.name.localeCompare(b.name))
    .map(g => item(g.id, g.name, { name: g.name, aisle: g.aisle, quantity: g.quantity, note: g.note, otherNames: g.otherNames ?? [], kindOf: g.varietyOfKey }));
}

export type DueState = 'unchecked' | 'changed' | 'check_changed';
type Records = Record<string, { version: number; hash: string }>;

/** Why an item is due for `audit` (null when it isn't), and the checks due on it. */
export function stateOf(audit: AuditDefinition, records: Records | undefined, hash: string): { state: DueState | null; checksDue: string[] } {
  const all = audit.checks.map(c => c.id);
  if (!records || Object.keys(records).length === 0) return { state: 'unchecked', checksDue: all };
  if (Object.values(records).some(r => r.hash !== hash)) return { state: 'changed', checksDue: all };
  const due = audit.checks.filter(c => !records[c.id] || records[c.id].version < c.version).map(c => c.id);
  return due.length > 0 ? { state: 'check_changed', checksDue: due } : { state: null, checksDue: [] };
}

// ==== The store ====

export interface AuditFinding {
  findingId: number;
  audit: string;
  check: string;
  itemId: string;
  title: string;
  problem: string;
  suggestion: string | null;
  foundAt: string;
  foundBy: string;
}

export interface AuditStore {
  records(audit: string): Record<string, Records>;
  record(audit: AuditDefinition, itemId: string, hash: string, by: string, at: string): void;
  addFinding(audit: string, check: string, itemId: string, title: string, problem: string, suggestion: string | null, by: string, at: string): void;
  /** Closes an item's open findings for one audit: it was checked again. */
  supersede(audit: string, itemId: string, at: string): void;
  addRun(audit: string, by: string, items: number, findings: number, at: string): void;
  lastRun(audit: string): { at: string; checkedBy: string; items: number; findings: number } | null;
  byMonth(audit: string, months?: number): { month: string; items: number; findings: number; findingsPerItem: number }[];
  openFindings(audit?: string, limit?: number): AuditFinding[];
  /** Each id's state: open, or how it was closed; missing when there's no such finding. */
  findingStates(ids: number[]): Map<number, string | null>;
  close(ids: number[], how: string, at: string): void;
}

/** Kept in SQLite (`path`, `:memory:` for tests), apart from the replica: none of it is the person's data. */
export function createAuditStore(path = ':memory:'): AuditStore {
  const db = new BetterSqlite3(path);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS checked (
      audit TEXT NOT NULL, check_id TEXT NOT NULL, item TEXT NOT NULL, version INTEGER NOT NULL,
      content_hash TEXT NOT NULL, checked_at TEXT NOT NULL, checked_by TEXT NOT NULL,
      PRIMARY KEY (audit, check_id, item));
    CREATE TABLE IF NOT EXISTS findings (
      id INTEGER PRIMARY KEY, audit TEXT NOT NULL, check_id TEXT NOT NULL, item TEXT NOT NULL, title TEXT NOT NULL,
      problem TEXT NOT NULL, suggestion TEXT, found_at TEXT NOT NULL, found_by TEXT NOT NULL, closed_at TEXT, closed_how TEXT);
    CREATE TABLE IF NOT EXISTS runs (
      audit TEXT NOT NULL, at TEXT NOT NULL, checked_by TEXT NOT NULL, items INTEGER NOT NULL, findings INTEGER NOT NULL);
  `);
  return {
    records(audit) {
      const out: Record<string, Records> = {};
      const rows = db.prepare('SELECT check_id, item, version, content_hash FROM checked WHERE audit = ?').all(audit) as
        { check_id: string; item: string; version: number; content_hash: string }[];
      for (const r of rows) (out[r.item] ??= {})[r.check_id] = { version: r.version, hash: r.content_hash };
      return out;
    },
    record(audit, itemId, hash, by, at) {
      const insert = db.prepare('INSERT OR REPLACE INTO checked VALUES (?, ?, ?, ?, ?, ?, ?)');
      db.transaction(() => { for (const c of audit.checks) insert.run(audit.id, c.id, itemId, c.version, hash, at, by); })();
    },
    addFinding(audit, check, itemId, title, problem, suggestion, by, at) {
      db.prepare('INSERT INTO findings (audit, check_id, item, title, problem, suggestion, found_at, found_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(audit, check, itemId, title, problem, suggestion, at, by);
    },
    supersede(audit, itemId, at) {
      db.prepare("UPDATE findings SET closed_at = ?, closed_how = 'checked again' WHERE audit = ? AND item = ? AND closed_at IS NULL").run(at, audit, itemId);
    },
    addRun(audit, by, items, findings, at) {
      db.prepare('INSERT INTO runs VALUES (?, ?, ?, ?, ?)').run(audit, at, by, items, findings);
    },
    lastRun(audit) {
      const row = db.prepare('SELECT at, checked_by, items, findings FROM runs WHERE audit = ? ORDER BY rowid DESC LIMIT 1').get(audit) as
        { at: string; checked_by: string; items: number; findings: number } | undefined;
      return row ? { at: row.at, checkedBy: row.checked_by, items: row.items, findings: row.findings } : null;
    },
    byMonth(audit, months = 6) {
      const rows = db.prepare('SELECT substr(at, 1, 7) AS month, SUM(items) AS items, SUM(findings) AS findings FROM runs WHERE audit = ? GROUP BY 1 ORDER BY 1 DESC LIMIT ?')
        .all(audit, months) as { month: string; items: number; findings: number }[];
      return rows.map(r => ({ ...r, findingsPerItem: r.items ? Math.round((r.findings / r.items) * 100) / 100 : 0 }));
    },
    openFindings(audit, limit = 200) {
      const rows = db.prepare(`SELECT id, audit, check_id, item, title, problem, suggestion, found_at, found_by FROM findings WHERE closed_at IS NULL${audit ? ' AND audit = ?' : ''} ORDER BY id LIMIT ?`)
        .all(...(audit ? [audit, limit] : [limit])) as { id: number; audit: string; check_id: string; item: string; title: string; problem: string; suggestion: string | null; found_at: string; found_by: string }[];
      return rows.map(r => ({ findingId: r.id, audit: r.audit, check: r.check_id, itemId: r.item, title: r.title, problem: r.problem, suggestion: r.suggestion, foundAt: r.found_at, foundBy: r.found_by }));
    },
    findingStates(ids) {
      if (ids.length === 0) return new Map();
      const rows = db.prepare(`SELECT id, closed_how FROM findings WHERE id IN (${ids.map(() => '?').join(', ')})`).all(...ids) as { id: number; closed_how: string | null }[];
      return new Map(rows.map(r => [r.id, r.closed_how]));
    },
    close(ids, how, at) {
      if (ids.length === 0) return;
      db.prepare(`UPDATE findings SET closed_at = ?, closed_how = ? WHERE closed_at IS NULL AND id IN (${ids.map(() => '?').join(', ')})`).run(at, how, ...ids);
    },
  };
}

// ==== The tools ====

function auditNamed(id: string): AuditDefinition {
  const found = AUDITS.find(a => a.id === id);
  if (!found) throw new Error(`There's no audit called "${id}". Audits: ${AUDITS.map(a => a.id).join(', ')}.`);
  return found;
}

function withStates(store: AuditStore, audit: AuditDefinition, items: AuditItem[]) {
  const records = store.records(audit.id);
  return items.map(i => ({ ...i, ...stateOf(audit, records[i.itemId], i.contentHash) }));
}

export function listAudits(replica: Replica, store: AuditStore) {
  return {
    audits: AUDITS.map(audit => {
      const items = withStates(store, audit, auditItems(replica, audit));
      const due = (s: DueState) => items.filter(i => i.state === s).length;
      return {
        audit: audit.id,
        title: audit.title,
        source: audit.source,
        about: audit.about,
        checks: audit.checks.map(c => ({ id: c.id, version: c.version })),
        items: items.length,
        checked: items.filter(i => i.state === null).length,
        due: { unchecked: due('unchecked'), changed: due('changed'), check_changed: due('check_changed') },
        openFindings: store.openFindings(audit.id).length,
        lastRun: store.lastRun(audit.id),
        byMonth: store.byMonth(audit.id),
      };
    }),
  };
}

export function nextAuditBatch(replica: Replica, store: AuditStore, input: { audit: string; limit?: number }) {
  const audit = auditNamed(input.audit);
  const due = withStates(store, audit, auditItems(replica, audit)).filter(i => i.state !== null);
  const limit = Math.max(1, Math.min(input.limit ?? 10, AUDIT_BATCH_MAX));
  return {
    audit: audit.id,
    about: audit.about,
    checks: audit.checks.map(c => ({ id: c.id, ask: c.ask })),
    due: due.length,
    items: due.slice(0, limit),
  };
}

export interface CheckedInput {
  itemId: string;
  contentHash: string;
  findings?: { check: string; problem: string; suggestion?: string }[];
}

export function recordAudit(replica: Replica, store: AuditStore, input: { audit: string; checked: CheckedInput[]; checkedBy: string }, now = new Date()) {
  const audit = auditNamed(input.audit);
  const by = input.checkedBy.trim();
  if (!by) throw new Error('Say who did the checking in checkedBy: your model\'s name, or "user".');
  const current = new Map(auditItems(replica, audit).map(i => [i.itemId, i]));
  const at = now.toISOString();
  const results = input.checked.map(c => {
    const found = current.get(c.itemId);
    if (!found) return { itemId: c.itemId, recorded: false, reason: 'There\'s no such item any more.' };
    if (found.contentHash !== c.contentHash) {
      return { itemId: c.itemId, recorded: false, reason: 'It changed since next_audit_batch read it (or the contentHash isn\'t the one it gave). Nothing was recorded for it; it\'s still due, so the next batch has it as it is now.' };
    }
    const findings = c.findings ?? [];
    const unknown = findings.map(f => f.check).filter(id => !audit.checks.some(x => x.id === id));
    if (unknown.length > 0) {
      return { itemId: c.itemId, recorded: false, reason: `${audit.id} has no check ${unknown.join(', ')}. Its checks: ${audit.checks.map(x => x.id).join(', ')}. Nothing was recorded for it.` };
    }
    // An item checked again replaces what the last check found on it.
    store.supersede(audit.id, c.itemId, at);
    store.record(audit, c.itemId, c.contentHash, by, at);
    for (const f of findings) store.addFinding(audit.id, f.check, c.itemId, found.title, f.problem.trim(), f.suggestion?.trim() || null, by, at);
    return { itemId: c.itemId, recorded: true, findings: findings.length };
  });
  const recorded = results.filter((r): r is { itemId: string; recorded: true; findings: number } => r.recorded);
  if (recorded.length > 0) store.addRun(audit.id, by, recorded.length, recorded.reduce((n, r) => n + r.findings, 0), at);
  return { recorded: recorded.length, results };
}

export function auditFindings(store: AuditStore, input: { audit?: string; limit?: number }) {
  if (input.audit) auditNamed(input.audit);
  return { findings: store.openFindings(input.audit, Math.max(1, Math.min(input.limit ?? 50, 200))) };
}

export function closeAuditFindings(store: AuditStore, input: { findingIds: number[]; how: 'fixed' | 'dismissed' }, now = new Date()) {
  const states = store.findingStates(input.findingIds);
  const missing = input.findingIds.filter(id => !states.has(id));
  if (missing.length > 0) throw new Error(`No finding ${missing.join(', ')}; audit_findings lists the open ones. Nothing was closed.`);
  const open = input.findingIds.filter(id => states.get(id) === null);
  store.close(open, input.how, now.toISOString());
  return { closed: open.length, alreadyClosed: input.findingIds.filter(id => !open.includes(id)) };
}
