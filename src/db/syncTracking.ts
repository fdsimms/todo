/**
 * Change tracking — the local half of multi-device sync (#1550).
 *
 * Two facts have to survive for a second device to be able to catch up: when
 * each row last changed, and which rows have been deleted. Neither is
 * recoverable after the fact, which is why this ships before any transport
 * exists (#1551) — a deletion that happened before tracking was installed is
 * simply gone, and no sync engine can invent it.
 *
 * **State-based, not an operation log.** The issue this came from said
 * "oplog", and that would have been the wrong shape. Row-level
 * last-writer-wins converges no matter what order changes arrive in, so the
 * current row plus its `updated_at` is already a complete description of what
 * a peer needs — an operations table would double every write, need its own
 * pruning, and buy nothing back. "Everything since cursor X" is a query here,
 * not a replay.
 *
 * **Triggers, not call sites.** Every write already funnels through
 * database.ts, but that is ~90 `runSync` calls and 20 `DELETE FROM`s, and the
 * failure mode of missing one is silent and unbounded: a row that never
 * reports itself as changed, forever. SQLite triggers cover every write to the
 * table including ones added later, so a store action written next year is
 * tracked without anybody remembering to stamp it. The ~13k lines of store
 * code needed no edits at all.
 */

/** A table whose changes are tracked, and the columns forming its primary key. */
export interface SyncTable {
  readonly name: string;
  /** Primary key columns, in order. More than one means a composite key. */
  readonly key: readonly string[];
}

/**
 * Joins the parts of a composite key into the single `row_key` string a
 * tombstone carries.
 *
 * Safe as a plain character because every id in this app comes from
 * `generateId()`, which is base36 throughout — see src/utils/id.ts. A table
 * keyed by user-entered text would need escaping instead; none is.
 */
export const KEY_SEPARATOR = '|';

/**
 * The tables change tracking is installed on.
 *
 * `settings` is here, but unlike every other table only *some of its rows*
 * travel — see SYNCED_SETTING_KEYS. Tracking the whole table and filtering on
 * read is deliberate: the alternative is a trigger with the allowlist compiled
 * into its WHEN clause, which would have to be rebuilt whenever a key is added
 * and would be invisible from the TypeScript that decides the policy.
 *
 * `database.test.ts`'s "every real table is accounted for" check reads the
 * live schema and fails if a table is in neither this list nor
 * SYNC_EXCLUDED_TABLES below — a table added to the schema and left off both
 * would otherwise just never sync, silently, with nothing to say why.
 */
export const SYNC_TRACKED_TABLES: readonly SyncTable[] = [
  { name: 'settings', key: ['key'] },
  { name: 'tasks', key: ['id'] },
  { name: 'task_groups', key: ['id'] },
  { name: 'projects', key: ['id'] },
  { name: 'people', key: ['id'] },
  { name: 'person_notes', key: ['id'] },
  // Mood entries. They have to travel or the Mood screen reports a different
  // history on each phone — the same reading nobody wants that focus_session_log
  // is tracked to avoid, and worse here: half a person's health record on each
  // device, with every correlation on the screen computed off whichever half.
  // Ids are base36 from generateId(), and an entry is written once and rarely
  // edited, so last-writer-wins is a no-op on almost every row.
  { name: 'mood_logs', key: ['id'] },
  // Milestones — dated markers read as a before/after split against the mood
  // log. Same reasoning as mood_logs: they have to travel or that split reads
  // differently on each phone, and a milestone is written once and rarely
  // edited, so last-writer-wins is a no-op on almost every row.
  { name: 'milestones', key: ['id'] },
  // Experiments — a stretch of days read against the one before it. Same
  // reasoning as milestones: the read has to come out the same on every phone.
  { name: 'experiments', key: ['id'] },
  // Copy flags (CopyFlag): temporary dev tooling. They have to travel so the
  // MCP server can read what the phone flagged and resolve it.
  { name: 'copy_flags', key: ['id'] },
  { name: 'fasts', key: ['id'] },
  // Daily phone use (utils/screenTimeUsage.ts): the highest usage rung a day
  // reached, so the MCP server can read it against mood. Keyed on the day, not
  // an id, so a day is one row everywhere. Two phones recording the same day
  // keep whichever wrote last, which is acceptable for a floor in 30 minute
  // steps; the write only touches the row when it raises the reading
  // (dbRaiseScreenTimeDay), or every foreground would restamp it. Health
  // record, so HEALTH_SYNC_TABLES below.
  { name: 'screen_time_days', key: ['day_key'] },
  // Automation rules' day marks (database.ts, rule_day_marks): insert-only
  // rows keyed by everything they hold, so two phones' marks merge as a union
  // and spending one never rewrites the rule list it belongs to.
  { name: 'rule_day_marks', key: ['list', 'rule_id', 'kind', 'day_key'] },
  // The rules the person wrote (database.ts, `rules`), one row per rule, so an
  // edit to one rule on each of two phones keeps both. Rule ids are base36,
  // derived, or a fixed `default-…` id, none holding KEY_SEPARATOR.
  { name: 'rules', key: ['list', 'id'] },
  // A daily target's count as change records (database.ts, quota_changes;
  // utils/quotaLedger.ts): one row per tap, undo or outright set, so two
  // phones' taps add up instead of one count overwriting the other.
  { name: 'quota_changes', key: ['id'] },
  // The other running counts as change records (database.ts, tally_changes;
  // utils/tallyLedger.ts), written by the triggers SYNC_TALLIES installs.
  { name: 'tally_changes', key: ['id'] },
  // Workouts (docs/arch/workouts.md). Custom exercises, routines and programs
  // are plans, and travel like any other synced data; a custom exercise's name
  // is a natural key (NATURAL_KEYS), so the same one made on two phones folds
  // into one. Sessions and sets are the health record and are tracked like the
  // food log, withheld from iCloud by HEALTH_SYNC_TABLES below. Sets are rows of
  // their own so a set appended on one device merges with one appended on
  // another by id, rather than one session blob overwriting the other.
  { name: 'exercises', key: ['id'] },
  { name: 'workout_routines', key: ['id'] },
  { name: 'workout_programs', key: ['id'] },
  // Their history: append-mostly plans, so two devices each adding a version
  // keep both rather than one overwriting the other.
  { name: 'workout_routine_versions', key: ['id'] },
  { name: 'workout_program_versions', key: ['id'] },
  // Gyms and what differs about an exercise at one: plans, so they travel like routines.
  { name: 'gyms', key: ['id'] },
  { name: 'gym_exercises', key: ['id'] },
  { name: 'workout_sessions', key: ['id'] },
  { name: 'workout_sets', key: ['id'] },
  // Journal and dream entries (JournalEntry). Same reasoning as mood_logs: a
  // diary that reads differently on each phone is half a diary on each, and an
  // entry is written once and rarely edited.
  { name: 'journal_entries', key: ['id'] },
  // Who a calendar event is with (eventPeople.ts). The event itself syncs
  // through its own calendar; this is the app's note about it, and it syncs
  // because it names the event by the calendar server's id wherever the
  // device could read one. A row keyed by a device-local id travels too and
  // simply matches nothing on the other phone. Duplicates from two phones
  // linking the same occurrence offline are collapsed by the reader.
  { name: 'event_people_links', key: ['id'] },
  // Events an agent asked for (calendarRequestDrain.ts). The whole point is
  // to travel: the sync server writes the request and one phone writes the
  // event, then the outcome comes back the same way. The event's id on the
  // row is the calendar server's, never an EventKit one, so it means the same
  // thing on every device.
  { name: 'calendar_requests', key: ['id'] },
  // The medication log. Same health-record argument as mood_logs, with one
  // extra edge: a phone that only has half the doses answers "how often did I
  // reach for it" with a number that is simply too low, and nothing about that
  // number looks wrong. A dose is written once and edited rarely, so
  // last-writer-wins is a no-op on almost every row.
  { name: 'medication_logs', key: ['id'] },
  // A supply's refills, one row each, so two devices' refills both count.
  { name: 'medication_refills', key: ['id'] },
  // A follow-up answer ("better", "same", "worse") after a dose or a food.
  // Written once and answered once, so last-writer-wins loses nothing.
  { name: 'check_ins', key: ['id'] },
  // The coin ledger and the rewards it buys (src/utils/rewards.ts). The
  // ledger is why the balance is derived rather than stored: a stored number
  // under last-writer-wins drops one device's coins, while one row per event
  // merges by union. Entries tied to a completion carry derived ids, so the
  // same occurrence completed on two phones is one row.
  { name: 'coin_entries', key: ['id'] },
  { name: 'rewards', key: ['id'] },
  // Unlocks (src/utils/rewardUnlocks.ts) move no coins, but the day's play
  // timer on the row is shared, so starting on one device shows on the other.
  { name: 'reward_unlocks', key: ['id'] },
  // The food log. It has to travel for the reason mood entries do, and the
  // reading it prevents is starker: a day's totals computed off whichever half
  // of the record happens to be on the phone in your hand. An entry is written
  // once and edited rarely, and its nutrition is a snapshot nothing recomputes,
  // so last-writer-wins is a no-op on almost every row. Every column travels,
  // `source_panel` included (the panel an unfiled database food keeps, #2914):
  // it describes the entry rather than the device, and a phone without it
  // would offer only a rename on an entry the other phone can correct.
  { name: 'food_logs', key: ['id'] },
  // Days marked as not fully logged: without them the other phone's averages
  // still count the day. Health record, so HEALTH_SYNC_TABLES below.
  { name: 'food_unlogged_days', key: ['day_key'] },
  // Saved meals. Built from food_logs entries and read the same way they are
  // — a phone missing them offers a shorter list of "log again" shortcuts
  // than the one actually built, which is silent rather than wrong, but a
  // meal saved on one phone should show up on the other. Written once and
  // rarely edited, so last-writer-wins is a no-op on almost every row.
  { name: 'saved_meals', key: ['id'] },
  { name: 'person_groups', key: ['id'] },
  { name: 'categories', key: ['id'] },
  { name: 'project_categories', key: ['id'] },
  { name: 'template_categories', key: ['id'] },
  { name: 'cookware', key: ['id'] },
  { name: 'templates', key: ['id'] },
  { name: 'grocery_items', key: ['id'] },
  { name: 'grocery_shops', key: ['id'] },
  // The away lists. They have to travel even though *which* one a device is
  // looking at doesn't — see `grocery_active_list` in the prose below.
  { name: 'grocery_lists', key: ['id'] },
  // Which lists a row is in, and its place in each. The membership itself, so
  // without it a second device sees every trolley empty. Keyed on the pair it
  // is keyed on in SQLite; both halves are base36 from generateId() (or '' for
  // the home list), so joining them with KEY_SEPARATOR is safe — the same test
  // grocery_item_shops beside it passes and grocery_store_aliases fails.
  { name: 'grocery_list_items', key: ['item_id', 'list_id'] },
  { name: 'grocery_item_shops', key: ['item_id', 'shop_id'] },
  { name: 'grocery_item_subs', key: ['item_id', 'sub_item_id'] },
  // Keyed by id rather than (item_id, product_key) even though that pair is
  // unique: the id is what `GroceryItem.preferredProductId` and
  // `ItemShopLink.productId` point at, so a merge that re-minted a product
  // under a new id would break both pointers on the receiving device.
  { name: 'grocery_item_products', key: ['id'] },
  // Keyed by id rather than (shop_id, raw_key), which is the pair it is unique
  // on: row_key joins a composite key with KEY_SEPARATOR, and that is only safe
  // because every other key here is base36 from generateId(). This one is a
  // receipt's printed text and can contain anything, '|' included.
  { name: 'grocery_store_aliases', key: ['id'] },
  { name: 'cookbooks', key: ['id'] },
  { name: 'recipes', key: ['id'] },
  { name: 'leftovers', key: ['id'] },
  { name: 'meal_plan_entries', key: ['id'] },
  { name: 'week_pool_entries', key: ['id'] },
  // A skipped meal (MealSkip). Derived ids, so the same skip made on two
  // phones is one row.
  { name: 'meal_skips', key: ['id'] },
  // Finished focus sessions, and the one place this feature parts company with
  // `focus_sessions` in the exclusion list below. That row is excluded because
  // it is a cursor two devices could fight over; these are closed accounts,
  // written once and never updated, so last-writer-wins on a row that never
  // changes is a no-op. They have to travel or Stats reports a different
  // history on each phone, which is the reading nobody wants of "how much did
  // I actually focus this week". Ids are base36 from generateId().
  { name: 'focus_session_log', key: ['id'] },
  // The unattended ledger. Same shape as focus_session_log and tracked for the
  // same reason: rows written once and never updated, so last-writer-wins on a
  // row that never changes is a no-op. They have to travel because the effects
  // they record already do. Whichever device runs a pass first is the one that
  // writes the task, and the other sees only the task arrive — so a ledger that
  // stayed put would leave the second phone unable to say where any of it came
  // from, which is the exact question this table exists to answer. Ids are
  // base36 from generateId().
  { name: 'unattended_log', key: ['id'] },
  // The error log. Written once, never updated, so last-writer-wins is a no-op.
  // It travels for one reason: the MCP server is a replica and can read only
  // what syncs, so a phone's failures are invisible to an agent unless they are
  // rows. Messages are trimmed and carry no request bodies (utils/errorLog.ts).
  { name: 'error_log', key: ['id'] },
];

/**
 * Columns of a synced table that belong to this device rather than to the
 * row: never sent, and never taken from a peer.
 *
 * The columns SYNCED_SETTING_KEYS keeps a *setting* off the wire for (an
 * EventKit id "names a record on one phone", docs/arch/people.md), held inside
 * a row that otherwise travels whole. `meal_plan_entries.calendar_event_id` is
 * the id of the event this device wrote for the meal into the calendar picked
 * on this device (`mealCalendarId`, itself device-local). Sent across, it
 * named nothing on the other phone, and that phone's reconcile then undid this
 * one's: with no calendar picked it "deleted" the foreign id, wrote null, and
 * synced the null back, so the device that owned the event lost its link and
 * wrote a duplicate on its next edit, leaving the first on the calendar for
 * good (#2950).
 *
 * Both directions, and both are needed. Stripped on the way out
 * (`dbSyncChangesSince`), so a peer never sees the id; left out of the columns
 * an apply writes (`dbApplySyncChanges`), so a peer on an older build that
 * still sends one can't overwrite the local link. An apply updates an existing
 * row column by column, which is what lets the local value survive a peer's
 * edit to the rest of the row; a row that arrives new gets the column's
 * default, null, which is the truth here (no event on this device yet).
 *
 * The three event ids on `tasks` are the same shape and failed the same way.
 * `calendar_event_id` is the deadline event written into `deadlineCalendarId`
 * (device-local like `mealCalendarId`): `syncDeadlineEvent` on a phone with no
 * deadline calendar picked "deleted" the foreign id and wrote null, so the
 * owner lost its link and duplicated the event on its next edit.
 * `time_block_event_id` did it on a tap: the other phone's editor read the id
 * as "On your calendar", `putTaskOnCalendar` couldn't resolve it, took the
 * event for deleted and cleared the pointer, and the null synced back to the
 * phone whose block it was. `completion_calendar_event_id` is written by the
 * completing phone and cleared by an uncomplete, which on another phone
 * deleted nothing and still nulled the owner's link. Kept local, the other
 * phone's editor offers "Put on my calendar" for a block it can't open, which
 * is what it can actually do, rather than breaking the block it can't see.
 *
 * A backup keeps the columns: restoring onto the phone that wrote the events is
 * the common case, and there the ids still resolve. Restored onto a new phone
 * they don't, so each event's calendar server id is kept beside its local id
 * (`calendar_event_external_id`, `time_block_external_id`,
 * `completion_calendar_event_external_id`) and the next write looks the event
 * up by it before writing a fresh one (`writeAllDayEvent` in
 * utils/calendarEventLink.ts), or, for a time block, before dropping the
 * pointer (`adoptTimeBlock` in useTaskStore). A delete does the same when the
 * local id names nothing (`deleteLinkedEvent`), which is all a completion
 * event's server id is kept for.
 * That column names the same event this device wrote, so it stays here too:
 * sent across, a peer could find the event by it and start rewriting an event
 * it doesn't own.
 *
 * Keeping the id local also means only this device can act on the event, so a
 * peer's edit reaches it through the apply's report rather than the row: an
 * apply names the meals it wrote and, for a meal it deletes, the event id read
 * off the row first (`ApplyReport.mealEntryIds`/`removedMealEvents`), and the
 * reload after the sync reconciles them. Tasks get the same
 * (`taskIds`/`removedTaskEvents`): a changed task's deadline event and time
 * block are rewritten, a deleted task's deadline event is deleted, and a
 * reopened task's completion event is deleted and unlinked, as a local
 * uncomplete does. Not a deleted task's time block, which the app never
 * deletes, nor its completion event, a record of something that happened. A
 * column added here that names something outside the database needs the same,
 * or a peer's delete strands whatever it pointed at.
 */
export const SYNC_DEVICE_LOCAL_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  meal_plan_entries: ['calendar_event_id', 'calendar_event_external_id'],
  // A journal entry's photos are files that never leave this device (the
  // journal stays off iCloud, and the sync server carries no files), so a
  // peer's copy would name pictures that aren't there. A peer's delete leaves
  // the files behind, and the launch sweep (sweepJournalPhotos) takes them.
  journal_entries: ['photos'],
  // An experiment's photos are files that never leave this device either (see
  // `src/utils/experimentPhotos.ts`); the angles they are filed under sync.
  experiments: ['photos'],
  tasks: [
    'calendar_event_id', 'calendar_event_external_id',
    'completion_calendar_event_id', 'completion_calendar_event_external_id',
    'time_block_event_id', 'time_block_external_id',
    // An app group's id names a selection of opaque tokens that exist only on
    // this phone, so a peer's copy would point at nothing here.
    'gate_group_id',
  ],
  // The same for the app group an unlock blocks: the group's definition is not
  // synced, so on another phone the id resolved to the fallback group and a
  // locked unlock could shield that phone's own apps.
  reward_unlocks: ['block_group_id'],
};

/** Whether `column` of `table` stays on this device — see SYNC_DEVICE_LOCAL_COLUMNS. */
export function isDeviceLocalColumn(table: string, column: string): boolean {
  return SYNC_DEVICE_LOCAL_COLUMNS[table]?.includes(column) ?? false;
}

/** A row as it may leave this device: its device-local columns dropped. */
export function withoutDeviceLocalColumns<R extends Record<string, unknown>>(table: string, row: R): R {
  const local = SYNC_DEVICE_LOCAL_COLUMNS[table];
  if (!local) return row;
  const out = { ...row };
  for (const column of local) delete out[column];
  return out;
}

/**
 * Real tables deliberately outside SYNC_TRACKED_TABLES, with the reason
 * attached — an exception has to be argued for here, not just missing from
 * the list above, or nothing would distinguish a deliberate omission from a
 * forgotten one.
 */
export const SYNC_EXCLUDED_TABLES = [
  // The tombstone table itself (SYNC_DELETIONS_TABLE below — named as a
  // literal here because that constant isn't declared until later in this
  // file, and const bindings can't be read before their own declaration).
  // Tracking changes to the change-tracking table is meaningless: there is no
  // peer that needs to know a tombstone row was written, only that the row it
  // describes was deleted, and the tombstone already says that.
  'sync_deletions',
  // When, and over which transport, each applied peer row arrived (see
  // SYNC_RECEIVED_TABLE). Bookkeeping about this device's own relaying, for
  // the same reason as the tombstones above: nothing a peer needs to hear.
  'sync_received',
  // Which id a folded-away row was folded into (see SYNC_ALIASES_TABLE). Every
  // device folds for itself when it meets the clash, so there is nothing to
  // tell a peer; the table only redirects rows this device receives later.
  'sync_aliases',
  // The barcode cache. It holds no user data — only what a GTIN denotes, which
  // is the same answer on every device and for everyone — so there is nothing
  // for two devices to disagree about and nothing a merge would resolve. A
  // second device re-asks as it scans, at one free request per barcode, which
  // is cheaper than a merge strategy for a table whose whole content is a
  // cache of someone else's database.
  'gtin_lookups',
  // The focus session in flight. It is a description of what is happening on
  // one device right now — a countdown mid-step, a cursor into a plan the
  // person is looking at — and there is no second device to merge that with.
  // Two phones running one session between them is not a state this feature
  // has, and syncing the row would create it: whichever device wrote last
  // would move the other one's cursor mid-stretch.
  'focus_sessions',
  // Meals described with no connection (utils/estimateQueue.ts). A request
  // belongs to the phone that lost its signal, and syncing one would have a
  // second phone with a connection estimate it, then offer to log it a second
  // time on a day the first phone may already have logged by hand. It also
  // holds a typed description that was never confirmed as a record of anything.
  'pending_estimates',
  // The recipe counterpart: a request that belongs to the phone that lost its
  // signal, and a cache believed only against a fingerprint of ingredient
  // lines (utils/recipeEstimateQueue.ts) that another device may have edited.
  'pending_recipe_estimates',
  // Alarms (see Alarm in types). An alarm belongs to the phone it rings on: a
  // nap alarm set on the phone must not also ring on the iPad, and a device
  // that turns one off says nothing about another's.
  'alarms',
  // One flag: whether this device's tally triggers are paused (a sync apply
  // writing a peer's counts, a restore). About this device's own writes in
  // progress, so nothing a peer could use.
  'tally_guard',
] as const;

/**
 * The settings rows that travel between devices — an allowlist, never a
 * denylist.
 *
 * The direction matters more than the contents. `settings` is a key/value
 * table holding four quite different kinds of row, and only the first should
 * ever leave the device:
 *
 * 1. **Preferences** — what the app looks like and how it behaves. These are
 *    the reason to sync settings at all: without them a second device has to
 *    be configured from scratch and the two drift apart for good.
 * 2. **One-time migration flags** (`effort_xxs_migration_done`, …). Sending
 *    one of these to a device that has not run that migration makes it skip
 *    the migration **permanently**. Silent, unrecoverable, and it would be
 *    nobody's first guess.
 * 3. **Device-local records** — calendar and list identifiers, the imported-
 *    reminder record, the sync cursors and this device's own id. Meaningless
 *    or actively wrong on another device.
 * 4. **Credentials** — the Anthropic API key. See REDACTED_SETTING_KEYS.
 *
 * A denylist would default a *new* key into syncing, so the day someone adds
 * the next migration flag it ships itself to the other device and that
 * migration never runs. An allowlist defaults to silence: the worst a
 * forgotten key can do is fail to sync, which is visible and fixable.
 */
export const SYNCED_SETTING_KEYS: readonly string[] = [
  // Appearance.
  'theme',
  'themeMode',
  'appFont',
  'appFontRandomize',
  'appFontPool',
  'use24HourTime',
  'hideHelpText',

  // The shape of a day. These decide what counts as due, so two devices
  // disagreeing about them show genuinely different task lists.
  'dayResetTime',
  'morningStart',
  'afternoonStart',
  'eveningStart',
  'nightStart',
  'activeHoursStart',
  'activeHoursEnd',
  'quietHoursStart',
  'quietHoursEnd',
  'weekStartsOn',
  // Read only by a sync server, which has no zone of its own worth trusting
  // and answers "today" in this one (src/utils/deviceTimeZone.ts).
  'deviceTimeZone',
  // What the person wants an agent to keep in mind, read by the sync server and
  // edited on any device (src/utils/agentNotes.ts).
  'agentNotes',
  // Which device writes the calendar events an agent asks for (a device id
  // from dbGetDeviceId, or empty for none). Synced because "only one device"
  // has to be a fact every device and the sync server agree on: choosing a
  // new one switches the old one off by overwriting this, and the server
  // refuses a request when nobody is set to write it. The calendar it goes
  // into is `calendarRequestCalendarId`, which is device-local (below).
  'calendarRequestDeviceId',
  // Which device judges Health rules (checkHealthTasks). Synced for the
  // reason the one above is: choosing a device has to switch the other off.
  'healthRulesDeviceId',
  // Whether an event an agent asks for waits in the Inbox for a tap
  // (`CalendarRequest` status `proposed`) instead of being written as soon as
  // it syncs. Synced so the MCP server, which only has a replica, reads the
  // same answer the person set on the phone.
  'calendarRequestAsksFirst',

  // Automations: every generator's own switch. They were missing from this
  // list rather than left out on purpose, so a second phone started with none
  // of them and the sync server could not change them. The rules the person
  // wrote are not settings: each is a row of the synced `rules` table, and its
  // day marks are `rule_day_marks` rows, so edits and marks made on two phones
  // at once keep both (the old `titleRules`, `weatherRules` and the rest were
  // one JSON row per list, which kept only the later write). The switches
  // that already synced are with their own generators above.
  // `generatedSync.test.ts` fails when a generator's switch is missing here.
  'generatedTaskDefaults',
  'generatedTaskExtras',
  'mealShortfallTasks',
  'mealThawTasks',
  'mealLogNudgeTasks',
  'supplyReorderTasks',
  'birthdayTasks',
  'birthdayGiftTasks',
  'reachOutTasks',
  'waitingFollowUpTasks',
  'pantryReviewTasks',
  'pantryReviewTaskCategory',
  'weatherTasks',
  'eventTasks',
  'travelTasks',
  'wakeUpTasks',
  'screenTimeTasks',
  'blockOfferTasks',
  'healthTasks',
  'moodLogTasks',
  'moodNudgeTasks',
  'journalLogTasks',
  'dreamLogTasks',
  'symptomTasks',
  'weekendNudgeTasks',
  'backfillTasks',
  'weighInTasks',
  'bloodPressureTasks',
  'waterShortfallTasks',
  'snackNudgeTasks',
  'produceNudgeTasks',
  'produceFloorTasks',
  'limitWarningTasks',
  'goalTargetTasks',
  'bookEventTasks',
  'wanikaniTasks',
  'frankiTasks',
  'recordmendationsTasks',

  // Behaviour.
  'newTaskDefaults',
  'defaultReminderLeadMinutes',
  'defaultProjectNudgeCadenceDays',
  // Legacy key name for what is now autoCompleteProjectsOnDone: the setting
  // changed from archiving a finished project to completing one, but it is
  // still persisted (and therefore synced) under the key it shipped with, so
  // devices on either side of the change agree about what it holds.
  'autoArchiveProjectsOnComplete',
  // Coins and rewards. Synced because the ledger it writes is: a phone with it
  // off would stop earning on completions the other phone is paying for.
  'rewardsEnabled',
  // The goal and the wish list feeding Rewards: ids of synced rows, so they
  // mean the same thing on every device.
  'rewardGoalId',
  // The plan for that goal (src/utils/rewardSavings.ts): one key, so the share
  // and the date it was set from always arrive together.
  'rewardGoalPlan',
  'rewardListProjectId',
  // The weekly spend that sets the coin-to-dollar rate. Synced because
  // dollar-priced rewards rewrite their synced `cost` from it.
  'rewardWeeklyBudgetMinor',
  // Added to a taxable dollar-priced reward's price, so it moves the same synced `cost`.
  'rewardSalesTaxPercent',
  // Synced with the bounties it limits, which ride on synced task rows.
  'bountyLimit',
  'autoRemoveExpiredTasks',
  'completedRetentionDays',
  'postponeCheckEnabled',
  'postponeCheckThreshold',
  'simpleTaskForm',
  'sortOption',
  'hideCategories',
  'hideGroceryRecipeNames',
  'collapsedCategories',
  // The Projects screen's and the recipe box's orders, and the recipe box's
  // and grocery list's folded groups: the same kind of preference about the
  // shape of a list as the two above. The grocery keys name aisles and recipe
  // ids, both synced, so they mean the same group on every device.
  'projectSortOption',
  'recipeSortOption',
  'recipeLovedOnly',
  'collapsedRecipeSections',
  'collapsedGroceryGroups',
  'mealsOnToday',
  'calendarEventCategory',
  'unitSystem',
  'cookTextSize',
  'householdServings',
  'currencySymbol',
  // What the kitchen does after a cook and when something runs low.
  'cookRecapEnabled',
  'restockOfferEnabled',
  'leftoverPromptOptOuts',
  'runningLowAddsToList',

  // Focus sessions. The finished sessions sync (focus_session_log); these are
  // how a session is planned, so the same queue gets the same breaks on any
  // device. The session in flight stays local (focus_sessions).
  'focusBreaksEnabled',
  'focusDefaultWorkMinutes',
  'focusWorkCapMinutes',
  'focusRestMinutes',
  'focusRestAfterMinutes',
  'focusRestAfterTasks',
  'focusLongRestEvery',
  'focusLongRestMinutes',
  'focusHideTimers',

  // The estimate a generated task is written with, for the generators with no
  // rule to carry one (ruleEstimate.ts) and for each meal-slot chain step.
  // Learned rather than chosen, but synced for the reason a rule's own
  // estimate is: the task they stamp syncs, and two devices generating it
  // should write the same figure.
  'generatorEstimates',
  'mealSlotStepEstimates',

  // Automatic tasks. Per-generator, matching the settings keys themselves
  // (see the note on GeneratedTasksSection — these were never merged).
  'mealCookTasks',
  'mealLogPrompt',
  'mealProduceCheck',
  'mealCookTaskCategory',
  'groceryUseUpTasks',
  'groceryUseUpTaskCategory',
  'groceryUseUpLeadDays',
  'leftoverUseUpTasks',
  'leftoverUseUpTaskCategory',
  // Caps the use-up tasks, which sync; two devices with different caps
  // disagree about one shared pile.
  'useUpTaskCap',
  'mealPlanNudgeEnabled',
  'mealPlanNudgeTime',
  'mealPlanNudgeWeekday',
  'mealPlanNudgeSlots',
  'mealPlanNudgeTaskCategory',
  // Missing from this allowlist until now — a genuine gap found while adding
  // mealPlanNudgeSlots beside it: this is exactly the "what the app looks
  // like and how it behaves" preference case 1 above describes, and a second
  // device was left to be reconfigured from scratch for it.
  'mealSlotsEnabled',
  'projectReviewTasks',
  'projectReviewTaskCategory',
  'pantryCheckTasks',
  'pantryCheckTaskCategory',
  // calendarReviewLastDayKey is deliberately not here — state, not a
  // preference, like mealPlanNudgeLastFiredWeekKey beside it.
  'calendarReviewTasks',
  // Its day mark and skipped record are state and stay off, like calendarReview's.
  'eventDetailsTasks',
  'onCallSwapTasks',
  // Each generator's "File them under" and its own settings. These were
  // missing from the allowlist, the same gap as mealSlotsEnabled above: every
  // one is a preference the person set in Settings, so a category picked for
  // birthday tasks on one device left the other filing them under the
  // default, and an agent's set_automation category never reached the phone
  // at all. The per-day marks and handled-event records beside them
  // (…LastDayKey, …Handled) are state and stay off; the six …DeclinedDayKey and
  // …DeclinedWeekKey marks below are the exception.
  // The declined marks of the day- and week-keyed nudges, which are a day or
  // week key and nothing else. A task swiped away here must stay away on the
  // other device too, or the delete has to be repeated on every one. (Unlike
  // the …LastDayKey cadence marks, which only say a day was considered and
  // which a synced finished row now covers.)
  'waterShortfallDeclinedDayKey',
  'snackNudgeDeclinedDayKey',
  'produceNudgeDeclinedDayKey',
  'produceFloorDeclinedWeekKey',
  'weighInDeclinedDayKey',
  'bloodPressureDeclinedDayKey',
  'birthdayTaskCategory',
  'birthdayLeadDays',
  'birthdayGiftTaskCategory',
  'birthdayGiftLeadDays',
  'bookEventTaskCategory',
  'calendarReviewTaskCategory',
  'calendarReviewTimeSegment',
  'eventDetailsTaskCategory',
  'onCallSwapTaskCategory',
  'dreamLogTaskCategory',
  'symptomTaskCategory',
  'eventTaskCategory',
  'healthTaskCategory',
  'journalLogTaskCategory',
  'journalLogTimeSegments',
  'mealLogNudgeTaskCategory',
  'mealPlanNudgeIgnoresVacation',
  'mealShortfallTaskCategory',
  'mealShortfallLeadDays',
  'mealThawTaskCategory',
  'moodLogTaskCategory',
  'moodLogTimeSegments',
  'moodNudgeTaskCategory',
  'moodNudgeAfterDays',
  'pantryReviewTaskCategory',
  'reachOutTaskCategory',
  'screenTimeTaskCategory',
  'blockOfferTaskCategory',
  'snackNudgeTaskCategory',
  'snackNudgeFromHour',
  'snackNudgeSharePercent',
  'produceNudgeTaskCategory',
  'produceFloorTaskCategory',
  'produceFloorCount',
  'produceNudgeFromHour',
  'produceNudgeGoal',
  'limitWarningTaskCategory',
  'goalTargetTaskCategory',
  'supplyReorderTaskCategory',
  'travelTaskCategory',
  'travelLeadMinutes',
  'travelArriveEarlyMinutes',
  'travelPinBeforeTime',
  'wakeUpTaskCategory',
  'wakeUpUsualMinutes',
  'wakeUpGetReadyMinutes',
  'travelMode',
  'travelWalkUnderMinutes',
  // Which saved place the trip is estimated from (an id in the synced
  // `savedPlaces`), and the subway lines whose alerts a travel task reports.
  // The feed's own switch (`transitAlerts`) stays per device: it is a request
  // nobody tapped for.
  'travelOriginPlaceId',
  // The saved place that counts as home for the on-call swap tasks.
  'onCallSwapHomePlaceId',
  'transitLines',
  'useUpTaskCap',
  'waitingFollowUpTaskCategory',
  // The WaniKani task's options. The token is the keychain's and never syncs,
  // and neither do the review state or the lessons day mark, which say what
  // this device has seen.
  'wanikaniTaskCategory',
  'wanikaniReviewThreshold',
  'wanikaniLessonsPerDay',
  'wanikaniApprenticeCap',
  'wanikaniNotify',
  'wanikaniClientLink',
  // The Franki tasks' options and the server's address. The key is the
  // keychain's and never syncs, and neither do the review state or the Read &
  // Listen and cram spent records, which say what this device has seen.
  'frankiTaskCategory',
  'frankiServer',
  'frankiReviewThreshold',
  'frankiReadTasks',
  'frankiCramTasks',
  'frankiReviewMode',
  'frankiGoalMinutes',
  'frankiCountReading',
  // The Recordmendations tasks' category and the server's address. The key is
  // the keychain's and never syncs, and neither does the spent record.
  'recordmendationsTaskCategory',
  'recordmendationsServer',
  'waterShortfallTaskCategory',
  'weatherTaskCategory',
  'weekendNudgeTaskCategory',
  'backfillTaskCategory',
  'backfillThreshold',
  'weekendNudgeLeadDays',
  'weekendNudgePlanThreshold',
  'weighInTaskCategory',
  'weighInEveryDays',
  'bloodPressureTaskCategory',
  'bloodPressureEveryDays',
  // The food log's targets and the unit water is counted in. Preferences, and
  // the figures a day's totals are read against; the targets travel with the
  // health record (HEALTH_SYNC_SETTING_KEYS), since a calorie target says
  // something about a body.
  'nutritionTargets',
  // Which of those targets are ceilings, and how close counts as close.
  // Travels with the targets, and with the health record for the same reason.
  'nutritionLimits',
  'limitWarnPercent',
  'limitsTodayShown',
  'limitsTodayHidden',
  'goalsTodayShown',
  'goalsTodayHidden',
  // The steps row's goal on Today. A typed-in preference.
  'stepGoal',
  // Whether the Biostats widget on Today draws Health's readings, and which of them.
  'healthTodayShown',
  'healthTodayHidden',
  // The journal's daily word goal. A typed-in preference, and a count of words
  // rather than anything written, so it needs no switch of its own.
  'journalWordGoal',
  // The person's own writing prompts. Questions to write to, not anything
  // written, so they travel like the word goal rather than with the entries.
  'journalCustomPrompts',
  // Which day facts the mood log may offer as tags (moodDayContext.ts). A
  // preference about how the person keeps the log, not about this phone.
  'moodContextSources',
  // Calendar keyword -> mood tag rules, the same kind of preference.
  'moodEventTags',
  // The symptoms the check-in rates on a 0-10 slider, and each symptom's dates
  // and note. Symptom names, so they travel with the health record
  // (HEALTH_SYNC_SETTING_KEYS).
  'pinnedSymptoms',
  'symptomDetails',
  // The limit tasks deleted for good, and the slips the app logged on them.
  'limitWarningDeclined',
  'limitWarningAutoSlips',
  // The goals whose Aim for task was deleted or switched off.
  'goalTargetDeclined',
  // The Tidy catalog findings the person chose to leave as they are.
  'catalogAuditDismissed',
  'waterUnit',
  // The weight screen's unit, and the food log's own layout: which nutrients
  // it pins and whether a logged food closes the sheet.
  'weightUnit',
  'foodLogPinnedNutrients',
  'keepOpenAfterFoodLog',
  // Whether "Lighten today" mentions a short night, and how short that is.
  'shortNightNoteEnabled',
  'shortNightMinutes',
  // Workouts: the unit weights are shown in (stored in kg either way), the
  // bars and plates owned, and the rest a set gets when its routine doesn't
  // say. Preferences about the person's training, not the phone.
  'workoutUnit',
  'workoutDistanceUnit',
  'plateInventory',
  'defaultGymId',
  'currentProgramId',
  'defaultRestSeconds',
  // The group names made on the Routines tab, so a group can be empty.
  'workoutRoutineGroups',
  // The maximum a workout's heart-rate zones are shares of, when the person
  // typed one. A figure about a body, so it travels with the health record
  // too (HEALTH_SYNC_SETTING_KEYS).
  'maxHeartRate',
  // The sleep goal a night is read against. A figure about a body, so it
  // travels with the health record too (HEALTH_SYNC_SETTING_KEYS).
  'sleepGoalMinutes',
  // The calorie budget's height, year of birth, sex and activity level, typed
  // in by the person. Synced so the estimates read from it (the calorie
  // figure, and the heart-rate zones' 220 minus age when no maximum is typed)
  // come out the same on every device. A figure about a body, so it travels
  // with the health record too (HEALTH_SYNC_SETTING_KEYS).
  'bodyProfile',
  // A weight goal, protein set per unit of body weight, and the extra calories
  // and water a day of exercise adds. Figures about a body, so they travel
  // with the health record too (HEALTH_SYNC_SETTING_KEYS).
  'weightGoal',
  'proteinPerWeight',
  'activeEnergyBoost',
  'waterExerciseBoost',

  // Vocabularies the user builds. These are data as much as preference — a
  // tag that exists but is unused, and the walk round the shop — and a device
  // missing them renders sections it has no order for.
  'tag_registry',
  'grocery_aisle_order',
  'grocery_aisle_hidden',
  'grocery_aisle_overrides',
  // Which aisles hold non-food. The food log pickers and the nutrition
  // prompt read it, and an aisle rename on one device moves it here too.
  'grocery_aisle_nonfood',
  // Which medications you have archived. A statement about what you take, and
  // a device without it would list a medicine you stopped on the other one.
  'medication_archived',
  // Medications added by name before any dose. Same reasoning as the archived
  // list: it says what you take, and a device without it lists one fewer.
  'medication_registered',
  // The limits and supply counts you set per medication, and when you last
  // made a summary for a visit. Same reasoning: they say what you take.
  'medication_settings',
  'medication_summary_last',
  'medication_milestone_dismissed',
  // Named places ("Home") and the address behind each. A name, text and an
  // optional map pin, so they mean the same on every device.
  'savedPlaces',
  // Links saved as chips in the Link picker: a name and the URL it opens, so
  // they mean the same on every device (`savedLinks.ts`).
  'savedLinks',
  // Events kept for re-adding ("Optometrist"). The calendar is held by name,
  // not id, so an entry means the same on every device (`savedEvents.ts`).
  'savedEvents',
  // Where sunrise and sunset are worked out for (sunTimes.ts). A sun-anchored
  // window on a task syncs, so the place it is measured from has to as well,
  // or one task would surface at two different times on two devices.
  'sunLocation',
  // Which days a recurring task treats as holidays (holidays.ts). A task that
  // skips them has to skip the same days on every device.
  'holidaySet',
  'customHolidays',

  // Vacation mode is a statement about the person, not the device.
  'vacationMode',
  'vacationStart',
  'vacationEnd',
  'vacationScheduledStart',
  'vacationEndedAt',
  // Which trip switched it on, so a peer doesn't read a mode it can see as one
  // nobody owns and turn it off. Rides with the three above for the same
  // reason: it is a statement about the person, not the device.
  'vacationDrivenBy',
];

/**
 * Deliberately absent, and why — kept as prose rather than a denylist so it
 * can't be mistaken for something the code enforces:
 *
 * - `hapticsEnabled`, `shakeToUndoEnabled`, `beatSoundEnabled`, `pushupSoundEnabled`,
 *   `restChimeEnabled`, `beatLastDayKey`, `timerLiveActivity`,
 *   `tripLiveActivity`, `leaveLiveActivity`, `leaveBanner`, `leaveWindowMinutes`, `alarmLiveActivity`, `focusLiveActivity`,
 *   `workoutLiveActivity`, `fabHand`, `mapsApp`,
 *   `mirroringMode`, `textSize` — capabilities and
 *   ergonomics of one device. A Mac has no haptics and no thumb reach, and
 *   which maps apps are installed differs from phone to phone. Whether a phone
 *   is driven through iPhone Mirroring is a fact about that phone.
 * - `confirmBeforeDeleting`, `tipsEnabled` — how much the app interrupts on
 *   this device, alongside `shakeToUndoEnabled`. Someone who wants a confirm
 *   on the phone in their pocket may not on the iPad on their desk.
 * - `workMode` — which categories and projects this device narrows its lists to, and
 *   whether it is on. "This machine is for work" is a fact about the machine: synced, the
 *   phone would hide its own personal tasks the moment the laptop switched it on.
 * - `tabRoutes`, `menuArrangement`, `todayWideLayout`, `todayGlanceModes`, `biostatsChipPin`, `sidebarCollapsed`,
 *   `sidebarWidth`, `listPaneWidth`, `boardPaneWidth` — how
 *   this device's screen is laid out. An iPad's sidebar and a phone's tab bar are
 *   different shapes of the same menu, so each keeps its own, and a Mac on a desk
 *   may want Today as a board where an iPad on a lap wants a list.
 * - `kitchenEnabled`, `workoutsEnabled`, `writingEnabled`, `simpleMode` — which feature areas this
 *   device shows. Hiding one is about what a screen is for (a phone in the
 *   kitchen wants groceries, a Mac on a desk may not), so each device keeps its
 *   own. `rewardsEnabled` is the exception and stays synced: it decides whether
 *   completions earn coins into a synced ledger. The MCP server reads the synced
 *   copy only, so it treats these areas as shown (`ReplicaSettings`).
 * - `appLockEnabled`, `appLockGraceSeconds`, `journalLockEnabled`, `lockedProjectIds` — syncing these would let a
 *   device turn the lock off on another one. Security settings are per-device
 *   by design.
 * - `dailyAgendaEnabled`, `dailyAgendaTime`, `reminderMeetingNudgeEnabled`,
 *   `transitHeadsUp`, `transitHeadsUpTime`, `transitHeadsUpMorningOnly` —
 *   notification schedules. Shared, both devices would fire the same
 *   notification and every reminder would arrive twice.
 * - `calendarColors` — a color picked per calendar, keyed by EventKit calendar id,
 *   so device-only for the same reason as `calendarIds`.
 * - `calendarIds`, `calendarReadEnabled`, `calendarPeopleHistory`, `mergeDuplicateEvents`,
 *   `deadlineCalendarId`, `completionCalendarId`, `mealCalendarId`, `calendarRequestCalendarId`,
 *   `remindersImport*`,
 *   `groceryImport*` — identifiers for calendars and lists that exist on one
 *   device. Wrong, not just useless, on the other. `calendarPeopleHistory`
 *   is a preference rather than an id, but it refines `calendarReadEnabled`
 *   and is worth nothing on a device that isn't reading a calendar.
 * - `todayEventRowsSeen` — how many event rows Today drew on this device
 *   today (`eventRowMemo.ts`), a count describing this device's calendar read.
 * - `calendarHistoryHandled` — which past events the user has already answered
 *   about on a person's screen, keyed by EventKit event id. Same objection as
 *   `groceryImportLinks`: an event id names a record on one device, so the
 *   other phone would read it as answers about events it has never seen.
 * - `calendarEventPeople` — where who-an-event-is-with lived before it moved
 *   to the synced `event_people_links` table (keyed by the calendar server's
 *   id instead). Read once by the migration and deleted; never synced.
 * - `quickEventMemory` — what the last quick-add event with each title was saved
 *   with (place, length, calendar, alert). Holds calendar ids, so device-local
 *   for `quickEventDefaults`' reason below.
 * - `quickEventDefaults` — the calendar, alert and Busy/Free the last quick-add
 *   event was saved with. It holds a calendar id, which names a record on one
 *   device, so it is wrong on another for `deadlineCalendarId`'s reason.
 * - `calendarEventTasks` — which tasks were planned around each event, keyed
 *   by the EventKit id, so wrong on another device for `calendarHistoryHandled`'s
 *   reason.
 * - `placeSuggestionsEnabled` — sends what is typed into an event's location
 *   to Apple. An opt-in to network traffic is made on the device that sends
 *   it, not inherited from another one.
 * - `aiFeatureConfig` — the API key it depends on is device-local by design,
 *   so syncing the config turns features on for a device that cannot run them.
 * - `activeListDrivenBy` — a pointer into `grocery_active_list`, so it is per
 *   device for that key's reason. Synced, it would have one phone switching
 *   another one's list back at the end of a trip.
 * - `grocery_active_list`, `grocery_group_by` — which shopping list one device
 *   is showing and how it groups the rows. The lists themselves sync
 *   (`grocery_lists`); which of them you are *looking at* is the same kind of
 *   fact as `grocery_trip_shop_id` below, and one phone in the rental kitchen
 *   should not move the other one's screen off the list at home.
 * - `grocery_trip_shop_id`, `grocery_trip_started_at`,
 *   `mealPlanNudgeLastFiredWeekKey`, `mealPlanNudgeGroupId`,
 *   `meal_plan_added_to_list`, `patchNotesQaStatus`, `filterEfforts`,
 *   `filterPriorities`, `filterTypes` — transient state about what one device is doing right
 *   now. `mealPlanNudgeGroupId` names the stack this device last laid the
 *   weekly nudge into; the other device is kept from laying down a second one
 *   by seeing the synced tasks themselves (`hasLiveMealPlanNudgeTask`), which
 *   is the gate that already had to work cross-device, since
 *   `mealPlanNudgeLastFiredWeekKey` has never synced either.
 * - `symptomTasksSettled` — the symptom details this device last wrote tasks
 *   from (`symptomTasks.ts`), which is only ever about its own details.
 * - `syncDeviceId`, `syncCursor:*` — the sync machinery itself. Two devices
 *   sharing a device id would each ignore the other's payloads as their own.
 * - `syncServerHealthLogs`, `syncServerHealthResendFrom`, `syncServerJournal`,
 *   `syncServerJournalResendFrom` — per device, like the server address they
 *   qualify. Synced, one phone could start sending another
 *   one's health logs to a server, which is the decision the switch exists to
 *   leave with the person holding the phone; and the resend mark is a position
 *   in this device's own push cursor, meaningless anywhere else.
 * - Anything ending `_done` — the migration flags above.
 */
export function isSyncedSettingKey(key: string): boolean {
  return SYNCED_SETTING_KEYS.includes(key) || key.startsWith(SERVER_SHARING_KEY_PREFIX);
}

/**
 * One row per device saying which of its two private switches
 * (`syncServerHealthLogs`, `syncServerJournal`) are on, keyed by the device's
 * own id so two phones never write over each other's.
 *
 * The switches themselves stay device-local (above): synced, one phone could
 * start sending another's journal to a server. This is only a report of them,
 * so the MCP server can say "journal sync is off" rather than leave an agent
 * to read a short history as the whole of one. It says that a journal or a
 * health log exists and nothing else, which is why it goes to the server only:
 * iCloud withholds the prefix (`configuredTransports` in useSyncStore), since
 * nothing on another phone reads it.
 */
export const SERVER_SHARING_KEY_PREFIX = 'syncServerSharing:';

export function serverSharingKey(deviceId: string): string {
  return `${SERVER_SHARING_KEY_PREFIX}${deviceId}`;
}

/** What a device's sharing row holds. */
export interface ServerSharing {
  healthLogs: boolean;
  journal: boolean;
}

/** A report with the device it is about, read back out of its key. */
export interface DeviceSharing extends ServerSharing {
  deviceId: string;
}

/**
 * The health record: tables and settings that are tracked like any other but
 * that iCloud never receives, and a sync server only once the person has said
 * so (`syncServerHealthLogs`).
 *
 * iCloud because App Review guideline 5.1.3(ii) says an app "may not store
 * personal health information in iCloud". Whether a mood or food log someone
 * typed in is that is genuinely unclear, since the guideline sits among the
 * HealthKit rules, but the strict reading costs only cross-device sync of
 * these logs for somebody with no server, and the loose one risks the app.
 * The server because a hosted copy of somebody's symptoms and doses is a
 * separate decision from a hosted copy of their task list (docs/arch/
 * mcp-server.md, "The privacy consequence, stated plainly").
 *
 * `milestones` are here because they exist to be read against the mood log,
 * and "started sertraline" is as common a one as "new job".
 * `experiments` sit beside them for the same reason: "Cut out dairy" with the
 * symptoms it is watching says as much as the symptom log itself.
 * `journal_entries` are not here but in `JOURNAL_SYNC_TABLES` below, with a
 * switch of their own.
 * `medication_archived` and `medication_registered` are here because they are lists of medicine names, which
 * says what somebody takes as plainly as the dose log does, and
 * `medication_settings` (a limit and a pill count per medicine name) ,
 * `medication_summary_last` and `medication_milestone_dismissed` (medicine
 * names again) sit beside it for the same reason, as do `pinnedSymptoms` and
 * `symptomDetails`, which name symptoms the way the mood log does. What is not here,
 * and why: a task's `medication_name` rides on a task, and a task titled "Take
 * sertraline" says the same thing whatever column is withheld; `saved_meals`
 * are shortcuts for logging, not a record of what was eaten.
 * `workout_sessions` and `workout_sets` are here because a workout log is a
 * record of what a body did, and once a session carries heart rate and energy
 * from HealthKit it is plainly health information (docs/arch/workouts.md).
 * Custom exercises, routines and programs are not: they are plans, the same
 * reason `saved_meals` isn't. `screen_time_days` is here because a day-by-day
 * record of how long somebody used their phone is read against their mood, and
 * is behavioural health data in that use.
 *
 * Pushes only. A row of these arriving from a transport is still applied, so
 * a peer on an older build that still sends them does no harm. A sync server is
 * still sent their deletions, id and time only, so deleting an entry reaches a
 * copy sent while the switch was on (`SyncWithholding.sendsDeletions`).
 */
export const HEALTH_SYNC_TABLES: readonly string[] = [
  'mood_logs', 'milestones', 'experiments', 'medication_logs', 'medication_refills', 'check_ins', 'food_logs', 'workout_sessions', 'workout_sets',
  // A fast is a record of what a body did, beside the food log it is read with.
  'fasts',
  // Which days of the food log are incomplete travels with the log.
  'food_unlogged_days',
  // How long somebody used their phone each day is behavioural health data
  // once it is read against their mood.
  'screen_time_days',
];
export const HEALTH_SYNC_SETTING_KEYS: readonly string[] = [
  'medication_archived', 'medication_registered', 'medication_settings', 'medication_summary_last',
  'medication_milestone_dismissed', 'nutritionTargets', 'nutritionLimits', 'limitWarnPercent',
  'limitWarningAutoSlips',
  // A typed-in goal that sleep is read against; it travels with the record it is read against.
  'sleepGoalMinutes',
  // A typed-in maximum heart rate, which says something about a body.
  'maxHeartRate',
  // Height, year of birth and sex, typed into the calorie budget.
  'bodyProfile',
  // A weight goal, protein per body weight, and exercise's calorie and water boosts.
  'weightGoal', 'proteinPerWeight', 'activeEnergyBoost', 'waterExerciseBoost',
  // Symptom names, with the dates and note the person gave each. What writes
  // tasks from them allows for a phone that never gets them (symptomTasks.ts).
  'pinnedSymptoms', 'symptomDetails',
];

/**
 * The journal and the dream log: withheld from iCloud with the health record,
 * and sent to a sync server only once the person has turned on their own
 * switch (`syncServerJournal`), separate from the health logs' one.
 *
 * A diary is the most personal thing the app holds, and the server is what the
 * MCP server reads, so sending it is the decision to let an agent read it.
 * Somebody happy for Claude to see their food log is not thereby happy for it
 * to read what they wrote last night, so one switch was the wrong shape.
 * Pushes only, like the health tables.
 */
export const JOURNAL_SYNC_TABLES: readonly string[] = ['journal_entries'];

/** One of the two private groups, named as a device's sharing report names it. */
export type PrivateLogKind = keyof ServerSharing;

/**
 * Everything each group covers. What a transport may not send
 * (`withholdingFor`) and what the sync server deletes when it is asked to
 * (mcp/src/privateLogs.ts) both read it here, so a table added to one of the
 * lists above is held back and removable without a second edit.
 */
export const PRIVATE_LOG_GROUPS: Record<PrivateLogKind, { tables: readonly string[]; settingKeys: readonly string[] }> = {
  healthLogs: { tables: HEALTH_SYNC_TABLES, settingKeys: HEALTH_SYNC_SETTING_KEYS },
  journal: { tables: JOURNAL_SYNC_TABLES, settingKeys: [] },
};

/** The `settings` key prefix of every sync cursor (`dbGetSyncCursor`). Device-local. */
export const CURSOR_KEY_PREFIX = 'syncCursor:';

/** The settings row holding whether sync is switched on ('1'). Device-local. */
export const SYNC_ENABLED_SETTING = 'syncEnabled';

/** Where deletions go. A row here is the only evidence a row ever existed. */
export const SYNC_DELETIONS_TABLE = 'sync_deletions';

/**
 * UTC, milliseconds, `Z`-suffixed — the same ISO shape every date in this app
 * is stored as, so a value read out of a row needs no conversion to be
 * compared against one written by JS.
 */
export const NOW_EXPR = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

/**
 * How long a tombstone is kept.
 *
 * A tombstone deleted before every device has seen it resurrects the row, so
 * this is the window a device may be offline for and still catch up by the
 * ordinary path. Ninety days is deliberately far more generous than it needs
 * to be: the table holds three short strings per deleted row, so the cost of
 * being wrong in the safe direction is nothing, while the cost of being wrong
 * in the other direction is a deleted task quietly coming back.
 *
 * A device that has been away longer than this needs a full reconcile rather
 * than an incremental catch-up — which the transport has to handle anyway for
 * the first-pair case, so this adds no work that wasn't already required.
 */
export const TOMBSTONE_RETENTION_DAYS = 90;

/**
 * Rows this device received from a peer: when, and over which transport.
 *
 * A row applied from a peer keeps the peer's `updated_at`, which is what
 * last-writer-wins needs, but it also means the row is invisible to every
 * other transport's push window if that stamp predates the window. A phone on
 * both iCloud and a payload store that pulled an iPad's older edit from iCloud
 * never passed it on to the store. This records the arrival separately, so
 * the push can relay it to the transports it didn't come from without touching
 * the stamp the merge is decided by.
 *
 * A row with no transport is this device's own, written under an old stamp on
 * purpose (`dbWriteQuotaRollover`), and goes to every transport.
 */
export const SYNC_RECEIVED_TABLE = 'sync_received';

/**
 * Rows folded into another because they named the same thing (see
 * utils/naturalKeyFold.ts): the loser's id, and the id it now lives under.
 *
 * A fold repoints every local reference to the loser, but a peer can still
 * send rows written before it heard of the fold — a list entry for the loser,
 * or the loser itself, edited offline. This is what points those at the
 * survivor on arrival instead of back at a row that no longer exists.
 */
export const SYNC_ALIASES_TABLE = 'sync_aliases';

/**
 * `NEW.id`, or `NEW.item_id || '|' || NEW.shop_id` for a composite key. With no
 * alias, the same key read in an ordinary SELECT over the table.
 */
export function rowKeyExpr(table: SyncTable, alias?: 'NEW' | 'OLD'): string {
  return table.key
    .map(col => (alias ? `${alias}.${col}` : col))
    .join(` || '${KEY_SEPARATOR}' || `);
}

/** `id = NEW.id`, and-ed across every key column for a composite. */
function keyMatchExpr(table: SyncTable, alias: 'NEW' | 'OLD'): string {
  return table.key.map(col => `${col} = ${alias}.${col}`).join(' AND ');
}

/** The DDL for the tombstone table. */
export function deletionsTableStatements(): string[] {
  return [
    `CREATE TABLE IF NOT EXISTS ${SYNC_DELETIONS_TABLE} (
      table_name TEXT NOT NULL,
      row_key TEXT NOT NULL,
      deleted_at TEXT NOT NULL,
      PRIMARY KEY (table_name, row_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_${SYNC_DELETIONS_TABLE}_deleted_at
       ON ${SYNC_DELETIONS_TABLE} (deleted_at)`,
    // A tombstone applied from a peer keeps the peer's deleted_at (what the
    // merge compares) and records its arrival here, the same split
    // SYNC_RECEIVED_TABLE makes for rows. NULL on a local deletion. Added by
    // ALTER for installs whose table predates them; the error on an install
    // that already has them is swallowed by the caller, like every ALTER here.
    `ALTER TABLE ${SYNC_DELETIONS_TABLE} ADD COLUMN received_at TEXT`,
    `ALTER TABLE ${SYNC_DELETIONS_TABLE} ADD COLUMN source TEXT`,
    `CREATE INDEX IF NOT EXISTS idx_${SYNC_DELETIONS_TABLE}_received_at
       ON ${SYNC_DELETIONS_TABLE} (received_at)`,
    `CREATE TABLE IF NOT EXISTS ${SYNC_RECEIVED_TABLE} (
      table_name TEXT NOT NULL,
      row_key TEXT NOT NULL,
      source TEXT,
      received_at TEXT NOT NULL,
      PRIMARY KEY (table_name, row_key)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_${SYNC_RECEIVED_TABLE}_received_at
       ON ${SYNC_RECEIVED_TABLE} (received_at)`,
    `CREATE TABLE IF NOT EXISTS ${SYNC_ALIASES_TABLE} (
      table_name TEXT NOT NULL,
      loser_id TEXT NOT NULL,
      winner_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      loser_key TEXT,
      PRIMARY KEY (table_name, loser_id)
    )`,
  ];
}

/** `ALTER TABLE … ADD COLUMN updated_at`, one per tracked table. */
export function updatedAtMigrations(): string[] {
  return SYNC_TRACKED_TABLES.map(
    t => `ALTER TABLE ${t.name} ADD COLUMN updated_at TEXT`
  );
}

/**
 * The four triggers and one index that track a single table.
 *
 * Dropped and recreated rather than `CREATE TRIGGER IF NOT EXISTS`, so that
 * editing a trigger body here actually reaches an install that already has the
 * old one. Fifty-odd statements at startup is nothing next to a device
 * silently running last release's tracking rules.
 */
export function changeTrackingStatements(
  table: SyncTable,
  /**
   * The SQL expression for "now". Only ever overridden by tests, which need a
   * clock that doesn't move between statements: SQLite freezes `'now'` within
   * a single step but not across them, so the same-millisecond edge cases
   * below are otherwise reproducible only by racing the real clock.
   */
  nowExpr: string = NOW_EXPR
): string[] {
  const { name } = table;
  const newKey = rowKeyExpr(table, 'NEW');
  const oldKey = rowKeyExpr(table, 'OLD');
  const match = keyMatchExpr(table, 'NEW');

  return [
    `DROP TRIGGER IF EXISTS ${name}_sync_stamp_insert`,
    `DROP TRIGGER IF EXISTS ${name}_sync_undelete`,
    `DROP TRIGGER IF EXISTS ${name}_sync_stamp_update`,
    `DROP TRIGGER IF EXISTS ${name}_sync_tombstone`,

    // A row inserted without an explicit stamp is a local change, so it gets
    // one. The guard is what lets the sync client insert a row *with* a peer's
    // timestamp and have it survive — without it, applying a remote change
    // would restamp it as locally-modified and the two devices would hand the
    // same row back and forth forever.
    `CREATE TRIGGER ${name}_sync_stamp_insert
       AFTER INSERT ON ${name}
       WHEN NEW.updated_at IS NULL
     BEGIN
       UPDATE ${name} SET updated_at = ${nowExpr} WHERE ${match};
     END`,

    // Re-inserting a row clears its tombstone. This is not a theoretical case:
    // shake-to-undo and bulkDeleteTasks both put deleted rows back under their
    // original ids, and a surviving tombstone would have the next sync delete
    // them again on every device — an undo that works locally and silently
    // loses the data a minute later.
    `CREATE TRIGGER ${name}_sync_undelete
       AFTER INSERT ON ${name}
     BEGIN
       DELETE FROM ${SYNC_DELETIONS_TABLE}
        WHERE table_name = '${name}' AND row_key = ${newKey};
     END`,

    // First clause: the same peer-write guard as the insert, for the same
    // reason.
    //
    // Second clause: don't restamp a row that already carries this
    // millisecond's stamp. Without it the trigger is not self-terminating —
    // two writes inside one millisecond produce an inner UPDATE that sets
    // updated_at to the value it already had, leaving the WHEN true and
    // recursing until SQLite gives up. That only bites while
    // `PRAGMA recursive_triggers` is ON, which is not the default and which
    // nothing here turns on, but "correct only because of a pragma we don't
    // set" is not a property worth depending on in the layer that decides
    // whether data survives.
    //
    // The cost is that a same-millisecond write leaves the stamp where it
    // was. That is safe only because the cursor in dbSyncChangesSince is
    // inclusive — see the note there; the two decisions are load-bearing for
    // each other.
    `CREATE TRIGGER ${name}_sync_stamp_update
       AFTER UPDATE ON ${name}
       WHEN NEW.updated_at IS OLD.updated_at
        AND (OLD.updated_at IS NULL OR OLD.updated_at <> ${nowExpr})
     BEGIN
       UPDATE ${name} SET updated_at = ${nowExpr} WHERE ${match};
     END`,

    // INSERT OR REPLACE, not INSERT: a row can be deleted, restored by an
    // undo, and deleted again, and it is the *last* deletion that has to win.
    `CREATE TRIGGER ${name}_sync_tombstone
       AFTER DELETE ON ${name}
     BEGIN
       INSERT OR REPLACE INTO ${SYNC_DELETIONS_TABLE} (table_name, row_key, deleted_at)
       VALUES ('${name}', ${oldKey}, ${nowExpr});
     END`,

    // The sync loop's only read pattern is "everything after this cursor".
    `CREATE INDEX IF NOT EXISTS idx_${name}_updated_at ON ${name} (updated_at)`,
  ];
}

/**
 * Stamps rows that predate tracking.
 *
 * Uniform rather than falling back to `created_at` (which only nine of the
 * thirteen tables have anyway): the value is only ever read to decide which of
 * two conflicting *copies of the same row* is newer, and rows can only collide
 * once the devices have synced at least once. Nothing that exists before the
 * first sync can conflict with anything, so a truthful "tracking started here"
 * is worth more than a reconstructed history that implies an ordering the app
 * never actually observed.
 */
export function backfillStatements(): string[] {
  return SYNC_TRACKED_TABLES.map(
    t => `UPDATE ${t.name} SET updated_at = ${NOW_EXPR} WHERE updated_at IS NULL`
  );
}

/** The settings key `installSignature()` is kept under: device-local, never in SYNCED_SETTING_KEYS. */
export const SYNC_INSTALL_SIGNATURE_KEY = 'sync_tracking_signature';

/** Triggers `installStatements()` leaves behind per tracked table (the four in `changeTrackingStatements`). */
export const SYNC_TRIGGERS_PER_TABLE = 4;

/**
 * A fingerprint of everything `installStatements()` would run (FNV-1a over the
 * statement text). Dropping and recreating ~150 triggers writes the schema on
 * every cold start, so `initDatabase` stores this after installing and skips
 * the reinstall while it still matches *and* the triggers are all there. Edit
 * a trigger body or add a tracked table and the text changes, so the new rules
 * still reach an install that has the old ones, which is why they are dropped
 * and recreated at all.
 */
export function installSignature(): string {
  let h = 0x811c9dc5;
  for (const sql of installStatements()) {
    for (let i = 0; i < sql.length; i++) {
      h ^= sql.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    // A boundary, so two statements can't hash like one longer one.
    h ^= 0x3b;
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

/** Every statement needed to install tracking, in order. */
export function installStatements(): string[] {
  return [
    ...deletionsTableStatements(),
    // Arrow rather than a bare reference: flatMap passes (element, index),
    // and the index would land in changeTrackingStatements' nowExpr parameter.
    ...SYNC_TRACKED_TABLES.flatMap(t => changeTrackingStatements(t)),
    ...tallyTriggerStatements(),
  ];
}

/** A running count on a synced row, and the column naming the period it counts, if any. */
export interface TallyField {
  column: string;
  period?: string;
}

/**
 * The running counts kept as change records (`tally_changes`,
 * utils/tallyLedger.ts), by table. A count here is changed by adding to it on
 * one device and another, so last writer wins on the row lost one device's
 * change. A daily target's count is not here: it has its own records
 * (`quota_changes`), which also carry each tap's time and coins.
 *
 * `database.test.ts` ("count-like column") fails on a column on a synced
 * table whose name says it counts, until it is here or named there as not a
 * running count.
 *
 * A bounty's push count (`tasks.bounty_pushes`) is deliberately not here: it
 * only climbs, by one, to a cap of three, so a lost push leaves it one step
 * short at worst, and posting and withdrawing set it outright.
 */
export const SYNC_TALLIES: Readonly<Record<string, readonly TallyField[]>> = {
  tasks: [{ column: 'slip_count', period: 'slip_date' }, { column: 'postpone_count' }, { column: 'supply_count' }],
  reward_unlocks: [{ column: 'play_used_ms', period: 'play_day' }, { column: 'play_extra_ms', period: 'play_day' }],
  recipes: [
    { column: 'cook_count' }, { column: 'cook_time_count' }, { column: 'total_cook_minutes' },
    { column: 'prep_time_count' }, { column: 'total_prep_minutes' },
  ],
  grocery_items: [{ column: 'purchase_count' }, { column: 'used_up_count' }, { column: 'spoiled_count' }],
  grocery_item_shops: [{ column: 'purchase_count' }],
  grocery_item_products: [{ column: 'purchase_count' }],
  grocery_store_aliases: [{ column: 'hit_count' }],
};

/** The tally triggers are paused while this is true (`tally_guard`). */
const TALLY_LIVE = '(SELECT suspended FROM tally_guard LIMIT 1) IS NOT 1';

/**
 * Two triggers per count in SYNC_TALLIES, recording each local change to it as
 * a `tally_changes` row:
 * - On update, when the count or its period moved:
 *   - into a new period: that period's zero, under an id every device derives
 *     alike and dated at the epoch, then an `add` of the new value;
 *   - to or from null: a `set` of the new value;
 *   - otherwise: an `add` of the difference, after a starting `set` of the old
 *     value (derived id, the epoch) if the count has none yet, so a count that
 *     predates its records keeps what it had.
 * - On insert, a `set` of the value unless it is zero and the count has no
 *   records, so a new row costs nothing.
 * Paused by `tally_guard` while a sync writes a peer's counts.
 */
export function tallyTriggerStatements(nowExpr: string = NOW_EXPR): string[] {
  const out: string[] = [];
  for (const [tableName, fields] of Object.entries(SYNC_TALLIES)) {
    const table = SYNC_TRACKED_TABLES.find(t => t.name === tableName);
    if (!table) continue;
    for (const { column, period } of fields) {
      const name = `${tableName}_tally_${column}`;
      const key = rowKeyExpr(table, 'NEW');
      const newPeriod = period ? `COALESCE(NEW.${period}, '')` : `''`;
      const oldPeriod = period ? `COALESCE(OLD.${period}, '')` : `''`;
      const baseId = (p: string) =>
        `'tally-base:${tableName}:' || replace(${key}, '${KEY_SEPARATOR}', '/') || ':${column}:' || ${p}`;
      const randomId = `lower(hex(randomblob(10)))`;
      const insertChange = (id: string, kind: string, amount: string, p: string, at: string, extra = '') =>
        `INSERT OR IGNORE INTO tally_changes (id, tbl, row_key, field, period, kind, amount, at)
           SELECT ${id}, '${tableName}', ${key}, '${column}', ${p}, '${kind}', ${amount}, ${at}${extra};`;
      const hasSet = (p: string) =>
        `EXISTS (SELECT 1 FROM tally_changes WHERE tbl = '${tableName}' AND row_key = ${key} AND field = '${column}' AND period = ${p} AND kind = 'set')`;
      const periodMoved = `${newPeriod} IS NOT ${oldPeriod}`;
      const toOrFromNull = `(NEW.${column} IS NULL OR OLD.${column} IS NULL)`;
      out.push(
        `DROP TRIGGER IF EXISTS ${name}_update`,
        `DROP TRIGGER IF EXISTS ${name}_insert`,
        `CREATE TRIGGER ${name}_update
           AFTER UPDATE ON ${tableName}
           WHEN ${TALLY_LIVE} AND (NEW.${column} IS NOT OLD.${column} OR ${periodMoved})
         BEGIN
           ${insertChange(baseId(newPeriod), 'set', '0', newPeriod, `'1970-01-01T00:00:00.000Z'`, ` WHERE ${periodMoved} AND NOT ${hasSet(newPeriod)}`)}
           ${insertChange(randomId, 'add', `NEW.${column}`, newPeriod, nowExpr, ` WHERE ${periodMoved} AND NOT ${toOrFromNull} AND NEW.${column} <> 0`)}
           ${insertChange(randomId, 'set', `NEW.${column}`, newPeriod, nowExpr, ` WHERE NOT ${periodMoved} AND ${toOrFromNull}`)}
           ${insertChange(baseId(newPeriod), 'set', `OLD.${column}`, newPeriod, `'1970-01-01T00:00:00.000Z'`, ` WHERE NOT ${periodMoved} AND NOT ${toOrFromNull} AND NOT ${hasSet(newPeriod)}`)}
           ${insertChange(randomId, 'add', `NEW.${column} - OLD.${column}`, newPeriod, nowExpr, ` WHERE NOT ${periodMoved} AND NOT ${toOrFromNull}`)}
         END`,
        `CREATE TRIGGER ${name}_insert
           AFTER INSERT ON ${tableName}
           WHEN ${TALLY_LIVE} AND NEW.${column} IS NOT NULL
             AND (NEW.${column} <> 0 OR EXISTS (SELECT 1 FROM tally_changes WHERE tbl = '${tableName}' AND row_key = ${key} AND field = '${column}'))
         BEGIN
           ${insertChange(randomId, 'set', `NEW.${column}`, newPeriod, nowExpr)}
         END`,
      );
    }
  }
  return out;
}
