# The MCP server

An MCP server that lets Claude read this app's data (#100). The code is `mcp/`; the parts of it
that are ordinary TypeScript are tested by the repo's own jest run, alongside everything else.

**Status: built and hosted.** The replica is a sync peer, it writes behind its own token and the
confirm guard, and it runs behind OAuth on Fly (`mcp/DEPLOY.md`). How it got there, phase by phase,
is in `docs/arch/history/mcp-server.md`.

## Rules first

The invariants a change in this area most often breaks, one line each, with the code that owns it and
the section below that argues it (§). Read that section before deviating from one. The rest of the
file is reference to read narrowly: `grep -n '^## ' docs/arch/mcp-server.md` is its table of contents.

- **Nothing in `mcp/src` imports the db layer at module scope.** `openReplica()` requires it lazily, after `mcp/src/expoSqliteShim.ts` is primed; a hoisted import runs `database.ts` against the real `expo-sqlite` and throws. (§ The replica)
- **Never hand-write SQL against the replica.** Reads go through `rowToTask` and its siblings and writes through the `db*` functions, so rows have the shape every reader expects and the sync triggers stamp them. (§ The replica)
- **The server loads only stores with no native import chain, and hydrates `useSettingsStore` and `useCategoryStore` before anything calls `isTaskVisible`.** `useTaskStore`, `useTemplateStore` and `useGroceryStore` can never load here. `openReplica` in `mcp/src/replica.ts`. (§ The replica)
- **Inside a loop or a batch, read task rows by id and keep the cache with `keepTasksAfterWrite`; never a full read per row** (`dbGetAllTasks`, or `tasks()` after a bare `refresh()`). One costs about 3s at 5,500 tasks, and the client gives up on a call after 60s. The comment on `tasks()` in `mcp/src/replica.ts`.
- **A write never reimplements an app rule.** It calls the core the store calls (`newTaskFromDraft`, `buildCompletion`, `planGroceryAdd`, `src/utils/pantryWrite.ts`), and a rule still fused to a store is lifted into `src/utils` unchanged, not copied. (§ Completing a task, and the core that had to move with it)
- **The server does no device work**: no reminders, calendar events or Health writes. A food row it logs is flagged `healthWritePending` for the phone to write. (§ Creating a task, and the builder that had to move)
- **No write tool that touches the person's data is registered outside the confirm guard.** Calling a write tool runs the write in a rolled-back transaction and returns `willDo`; only `confirm_change`, carrying the single-use token kept with those arguments, writes. `mcp/src/confirmWrites.ts`. The one exception is the server's own bookkeeping, kept apart from the replica: `record_audit` and `close_audit_findings` (still write-scoped). (§ Every write is previewed, and confirmed by the person, before it happens; § Content audits)
- **Every write goes through the ledger and lands in Activity as `actor: 'agent'`**, and an undo is offered only while the record still matches the agent's "after". `withAgentLedger` (`mcp/src/agentLedger.ts`), `agentRevertPlan` (`src/utils/agentRevert.ts`). (§ Every agent write is in Activity, and a task write can be undone there)
- **Every tool is classified in `mcp/src/toolAnnotations.ts`**; `toolAnnotations.test.ts` fails on one that isn't, because an unclassified tool reads as "may write". (§ Working as an agent's surface, not only a data API)
- **No request body is read before its token is checked.** `parseBody` goes on a route after its guard, never on the app: parsed first, one 30 MB request from a stranger took more memory than the machine has. `scripts/check-mcp-boot.js` fails when a route answers broken JSON before it answers 401. (§ Phase 1: the payload store)
- **The read credential never buys writing.** With `MCP_WRITE_TOKEN` unset the server is read-only, and a read-scoped request doesn't see write tools in `tools/list`. `scopeFor` (`mcp/src/auth.ts`). A tool that writes is registered in `registerWriteTools` and nowhere else, which is what gives it the write scope and the preview: `toolAnnotations.test.ts` fails on one registered outside it, and `scripts/check-mcp-boot.js` when the read token is offered a tool not marked read-only. (§ Writes have their own token)
- **Sync transports run one after another, each with its own cursors**, and relaying between them goes by arrival, never by stamp. `runSyncAll` (`src/utils/syncEngine.ts`). (§ Phase 1: the payload store)
- **The payload store never parses a payload, its cursor never skips, and it prunes no sooner than 90 days.** Its token lives in the keychain and `syncServerUrl` stays off `SYNCED_SETTING_KEYS`. `mcp/src/syncStore.ts`. (§ Phase 1: the payload store)
- **Health and journal tables are withheld on push** (from iCloud always, from the sync server unless that device's switch is on), while incoming rows are still applied. The server still gets their deletions, iCloud never does. `withholdChanges` (`src/utils/syncEngine.ts`). (§ The health logs have their own switch, and iCloud never gets them)
- **A setting reaches the phone only if its key is on `SYNCED_SETTING_KEYS`, and the server writes only its allowlist, through the store's own setters.** `SETTINGS_SPEC` (`mcp/src/settingsSpec.ts`). (§ Settings: an allowlist, through the store's own setters)
- **Every logical-day computation runs in the phone's time zone.** `adoptTimeZone` copies `deviceTimeZone` into `process.env.TZ`, and every bare `YYYY-MM-DD` a tool writes goes through `localDateInput` (`mcp/src/timeZone.ts`). (§ The server answers in the phone's time zone)

## The problem this has to solve first

Every other feature in this app starts from a database that is already open. This one does not.
Claude runs somewhere else, and the data is a SQLite file on a phone — CLAUDE.md's "there is no
backend, and every piece of user data lives in a local SQLite file on device" is exactly the
property that makes an MCP server hard rather than routine.

Three shapes were considered. The choice between them is not a matter of taste; two of them cannot
reach the case that motivated the feature.

### The app hosts the server itself

The app opens an HTTP/SSE listener on the LAN. Always current, always writable, no sync at all.
**Rejected, and it cannot be revived.** It fails twice, independently:

- iOS suspends a backgrounded app within seconds. To talk to Claude on the phone, Claude is the
  foreground app, so the todo app is suspended and its socket is gone with it. No background mode
  covers "keep a listener open"; the ones that would (audio, location, VoIP) are battery sinks and
  review liabilities, and this app has already promised in
  `NSLocationWhenInUseUsageDescription` that it does not read location in the background.
- **Nothing on the phone dials an MCP server.** This is the one that ends the option. A custom
  connector is a *remote* server at a public HTTPS URL, and Anthropic's backend opens the
  connection, not the handset. A `localhost` or LAN address is unreachable from there. An app that
  somehow stayed awake for ever would still be invisible.

### A read-only reader over an exported backup

`src/utils/backup.ts` already produces a JSON export, and a server that reads one needs no
transport, no auth and no deployment. **Rejected as a destination**, though it is a fair
description of what phase 0 can be pointed at today: it is a snapshot that is stale the moment it
is written, Claude can never create or complete anything, and there is no path from it to anything
better. Everything built on top of a file that is handed over by hand gets thrown away when the
replica arrives.

### A replica that syncs — chosen

The server owns a `todo.db` of its own and reconciles with the phone through `syncEngine`, as one
more device. Reads are as current as the last sync; writes go into the replica through the same
`db*` functions every other write uses, so they carry `updated_at`, get picked up by
`dbSyncChangesSince`, and reach the phone the way another phone's edits would.

Two things already in the tree are why this is the cheap option rather than the expensive one, and
neither was built for this:

- **`src/db/database.ts` already runs in Node.** Its only React Native dependency is
  `expo-sqlite`, and the surface it uses is five methods (`execSync`, `runSync`, `getAllSync`,
  `getFirstSync`, `withTransactionSync`). `src/__tests__/database.test.ts` has been standing that
  layer up on `better-sqlite3` for as long as it has existed — migrations, `rowToTask`, sync
  tracking and all. The replica is that mock, pointed at a file instead of `:memory:`.
- **`src/utils/syncEngine.ts` was written not to care.** Its own header says it "deliberately knows
  nothing about CloudKit, or about SQLite": a transport is two functions and `SyncLocal` is six,
  and all six exist and all six run under `better-sqlite3`. The merge rules, the echo filter and
  the two-cursor discipline are already tested and already correct.

So the server is not a new data layer. It is a second host for the one that is here.

## Why the code lives in this repo

Because ~all of its value is `src/db` and `src/utils`. A separate repo would have to either copy
the db layer, which drifts the first time a column is added, or publish this app's internals as a
package, which is a lot of ceremony to give one consumer a `rowToTask`. The routing table, the
generated module map and the test runner are all here too.

`mcp/` is nonetheless its **own npm package with its own dependency tree**, and that is the
compromise that makes it tolerable. The app does not gain `@modelcontextprotocol/sdk` or an HTTP
framework; `npx expo export` neither sees nor bundles any of it. `mcp/` reaches back into `../src`
by relative import and by nothing else.

Two consequences worth knowing before editing either side:

- **Root `tsc --noEmit` typechecks everything in `mcp/` except `mcp/src/server.ts`**, which is
  excluded in `tsconfig.json` because it is the one file importing packages that only exist in
  `mcp/node_modules`. Everything else is held to the same typecheck as the app, which is the point.
- **`mcp/Dockerfile` runs esbuild over `mcp/src/server.ts` with the output discarded.** `server.ts` is
  the file root `tsc` skips, and `tsx` only parses it when the machine starts, so a syntax error
  there used to crash-loop the new machine after the old one was gone. The check makes it fail the
  image build instead. It is deliberately not a bundle that gets run: the shim has to be in the
  module cache before the db layer loads, and a bundle would resolve `expo-sqlite` at build time.
- **Root `npm test` runs `mcp/src/__tests__/`** — the repo's jest has no `roots` narrowing, so it
  collects them for free. Nothing under that directory may import the MCP SDK, for the same reason.
- **Any `fetch` in `src/` that `mcp/` reaches has to typecheck under Node's types as well as React
  Native's**, and CI checks only the second. Pass the abort signal as
  `controller.signal as unknown as RequestInit['signal']`, and give a `json()` result an explicit
  type, since Node's is `unknown` where React Native's is `any`. `httpSyncTransport.ts`,
  `weatherLookup.ts`, `aiSuggestions.ts`, `productLookup.ts` and `transitLookup.ts` all do this. Run `npm run typecheck` in `mcp/` after
  adding one.

## The replica

`mcp/src/replica.ts` opens a `todo.db` by path and hands back the app's own accessors. The
`expo-sqlite` shim it installs is `mcp/src/expoSqliteShim.ts`.

**How the shim gets in front of `database.ts`.** `database.ts` does
`import * as SQLite from 'expo-sqlite'` and `SQLite.openDatabaseSync('todo.db')` at module scope,
by name rather than by path, because on device expo resolves that name into the app's SQLite
directory. There is nothing to inject. So the replica primes Node's module cache with the shim
under `expo-sqlite`'s own resolved path *before* it first requires `database.ts`, which is
`jest.mock('expo-sqlite')` done by hand. `openDatabaseSync` then ignores the name it is given and
returns a handle on the file the replica was told to open.

That ordering is the whole trick and the only fragile thing about it, so `openReplica()` is the
only place allowed to require the db layer, and it does so lazily. A top-level
`import { dbGetAllTasks } from '../../src/db/database'` anywhere in `mcp/src` defeats it — the
import is hoisted, `database.ts` evaluates against the real `expo-sqlite`, and it throws at module
scope on a `TurboModuleRegistry` lookup that has no native side to find.

**Never hand-write SQL against the replica.** The point of opening it this way rather than with a
bare `better-sqlite3` handle is that `rowToTask` and its ~150 siblings come along, with every JSON
column, every `0`/`1` boolean and every legacy fallback (`parseTimeSegments`' plain-string path,
the `cycle_*` columns behind `chain*`) already handled. A tool that queries `SELECT * FROM tasks`
directly is reimplementing all of that, badly, in a file nobody will remember to update. The same goes
the other way for a write: go through `dbUpdateTask` and friends rather than hand-rolling the SQL,
so the row is shaped the way every reader expects. Sync tracking itself needs no help — the
`*_sync_stamp_insert`/`_update` triggers stamp `updated_at` on any write that does not carry one,
which is why a write does not have to go through a *store* to be seen (see phase 2 below).

**Some stores are fine to use; they are plain zustand and they read the db.** `useSettingsStore`
and `useCategoryStore` in particular have to be initialized before anything calls `isTaskVisible`,
which reads `dayResetTime` from the first and schedules from the second. `openReplica()` does that
and registers the blocker/person sources, because a half-hydrated visibility check is worse than a
refused one: it answers, and it answers wrong. `useProjectStore` is another, loaded on every refresh because
`create_project` writes through it: with it left empty, `newTaskFromDraft` never saw a project's
default task category.

## What it exposes today

The read tools are deliberately shaped like the app's own lenses rather than like the schema:
`list_tasks` over Today/Later/Unscheduled/Inbox, `search_tasks` through the same `fuzzySearch` the
quick-search sheet uses (with `exact` narrowing it to tasks holding every word, because fuzzy
ranking never returns nothing), `get_task`, `list_projects`, `list_grocery_items`, `list_templates`. (The
write tools are below; `server.ts` is the authoritative list, and registers the writes only for a
write-scoped request.) The tool handlers are
in `mcp/src/tools.ts` and take a replica as an argument, which is what makes them testable without
an SDK or a socket.

Three more read the day-keyed logs: `list_food_log` (with the day's summed nutrients),
`list_mood_logs` and `list_medication_logs`. A food entry's rows carry an estimate's `breakdown` when it has one,
read off `FoodNutrition.breakdown` and never added to the totals, which already count the whole.
`log_food` and `update_food_entry` (with `amounts`) take one too, read by the app's own `readBreakdown`
and reported back with a count of the lines it dropped. A breakdown has to add up to the total for every
nutrient its lines state (`breakdownMismatch`): the tools refuse one that does not, with the nutrient named,
and the in-app estimator drops a split that does not add up rather than showing it. They share one range convention rather than three,
because all three tables grow without bound and none has a useful "everything" answer: `days`
counts back from the logical today and an explicit `from`/`to` overrides it. "Today" goes through
`getLogicalToday`, so a read at 1am under a 2am `dayResetTime` answers about the day the user would
name rather than the one the calendar would.

Two projection rules carry over from the features themselves and are the reason these aren't just
`SELECT *`. A nutrient nobody logged is **absent rather than zero**, because a thinly logged day is
a hole and not a small number, which is exactly the distinction `nutritionStats` refuses to blur;
and a mood check-in that recorded only symptoms has **no `mood`**, because reporting an unrated day
as a 0 invents a rating.

### There is no weight tool, and that is the health model working

`docs/arch/health-data.md`'s rule is that Apple Health is the record and the app keeps no copy.
There is no weight table, by design: `weightLog.ts` is arithmetic over numbers HealthKit already
holds, and its own header says a local copy "would be a backup file with somebody's body weight in
it". A replica over SQLite therefore has nothing to read, and no amount of phase 1 changes that,
because a Node process cannot reach HealthKit at all.

So the absence is structural rather than a gap to fill later. Anyone who adds a weight tool will
have to break the health rule first, and that is a much larger decision than adding a tool.

Tasks are serialized by `mcp/src/serialize.ts` rather than handed over as raw `Task` objects. A
`Task` has over a hundred fields and most of them are machinery; a tool result that spends its
budget on `supplyDeclinedAtCount` is a tool result with no room left for the task list. What the
model gets is what a row shows, plus the state a question could be about.

`mcp/src/__tests__/taskFieldCoverage.test.ts` is what keeps that projection honest: every `Task`
field is either read or written somewhere in the surface, or named in its `NOT_EXPOSED` list with
the reason. The list is short now. The settings that used to sit in it as "no MCP use yet" turned
out to have one each, and the shape of each answer follows from what the field does:

- **A hide with no moment** (`vacationPause`). `hiddenUntil` can only name a date, and a task held
  while vacation mode is on has none, so the row carries the flag and `get_task` says
  `hiddenReason: "hidden while vacation mode is on"` through `isHiddenForVacation`, the app's own
  reader, which also covers a category set to hide on vacation.
- **A count the app writes** (`followWaterTarget`). `syncWaterQuotaTasks` rewrites `targetCount`
  every day from the food log's water goal, so a count written by `update_task` would be
  overwritten with nothing said. `get_task` shows `followsWaterTarget` on the target and
  `taskFields.ts` refuses a `target` on such a task; `target: null` is still allowed and takes the
  flag with it, since a task with no target has nothing to follow.
- **A count the app steps** (`quotaRampStep`). A target with `rampUp` has its `targetCount` raised
  by `completeTask` (`src/utils/quotaRamp.ts`) when an occurrence that met it closes. Unlike the water
  goal, the count is still the person's to set, so a write to `target.count` is accepted and becomes
  the level the ramp climbs from; `rampUp` is refused beside `allowOvershoot`, the only combination
  `canRampQuota` rules out that `target` can express. `get_task` shows `rampUp.hitsSoFar`.
- **Paying per tap** (`coinsPerTap`). `target.coinsPerTap` sets it and `get_task` shows it on the target.
  Only the timing of coins changes, not the total (see "Paying per tap" in `docs/arch/rewards.md`).
- **A date recomputed by rule** (`deadlineOffsetDays` / `deadlineMonthDay`, and
  `reminderOffsetDays` / `reminderTracksVisibility`). Shown as `deadlineRule` and `reminderRule`,
  read-only. A `deadline` written by `update_task` to a task with a rule clears the rule, which is
  what the editor's "Fixed date" pill does; `mergeTaskUpdate` leaves the two fields alone, so the
  clear is `taskFields.ts`'s job, and the result says `deadlineRuleCleared` rather than leaving the
  phone to show a recomputed date over the one that was written.
- **Pointers worth naming** (`personIds`, `seriesId`, `supplyGroceryItemId`). People come back as
  `people: [{ id, name }]` on every row, resolved once per list; a `seriesId` is on the row so two
  dates of one task read as one commitment rather than a duplicate; a supply's linked catalog row
  is named inside `supply.groceryItem`. A pointer to a row that is gone is dropped, as everywhere a
  cross-row pointer dangles in the app.
- **Two flags with no write** (`excludeFromSuggestions`, `streakRequiresWindow`): on `get_task`,
  read-only, because the question they answer ("why did the app not suggest this", "why did the
  streak not move") comes up and the answer is not visible anywhere else.

What stays in `NOT_EXPOSED` is a series' own repeat (`seriesMonthDays`, `seriesRepeatMonths`), which
the app's editor does not offer either, and `deliverableSetsAway`, a template nomination that
`complete_task`'s date answer already lands without the model needing to know the flag.

## Working as an agent's surface, not only a data API

The tools above answer "show me X". Once the server was reachable from the Claude apps it became a
way people *use* the app, which asks more of it: an agent needs to know what the app is before it
can explain it, needs the questions that cut across records answered without re-deriving the app's
rules, and needs the client to know which calls are safe to make without asking.

**The instructions are the rules every conversation needs, and stay under 4,096 characters**
(`mcp/src/instructions.ts`). MCP's `instructions` reach the model before any tool does, so that is where
the cross-cutting rules go: how a change is confirmed, the four lenses are disjoint, the day starts at
`dayResetTime`, a reschedule is a defer, a completion that asks a question needs the person's answer, a
missed occurrence is not a completion, and nothing is graded. Claude Code cuts a server's instructions at
4,096 characters and tells nobody. These had grown to 29,889, so the writing rule near the end never
arrived. `instructions.test.ts` fails past the limit, or when the writing rule leaves the first half. So a
new rule goes to the first of these that fits:
1. The one tool it is about: its description, read at the moment it matters.
2. An area's guide (`mcp/src/areaGuides.ts`): what a field means, or what never to conclude, across the
   tools of one area.
3. The instructions, only when a model would get it wrong whatever it was asked, without being able to tell.

**Every tool is annotated from one table** (`mcp/src/toolAnnotations.ts`). The Claude apps decide
from `readOnlyHint` whether a call needs approval, so an unannotated read asked permission to look
at a task list. `server.ts` applies the table as tools register, and `toolAnnotations.test.ts`
reads the tool names out of `server.ts` and fails on one that is not classified. A name missing
from the table claims nothing, which the protocol reads as "may write": the safe direction.

**Results are compact JSON.** Indentation was a fifth or more of every result, and the reader is a
model.

**The cross-cutting reads are projections of readers the app already has** (`insightTools.ts`):

- `get_overview` is where an agent starts: the zone, the logical today, counts per lens, categories
  with their hours, tags, projects, which areas are switched off, whether health logs arrive, and the
  Backfill card count per area (`replica.backfillCounts`, the phone's `backfillAreaCounts`; a method on
  the replica because it reaches `database.ts`, which `insightTools` may not import for its value).
- `get_agenda` is `buildLookAhead`, the same window the app's look-ahead reads, so a recurring
  task's future occurrences are projected by `projectOccurrences` and its refusals rather than by a
  second walk. The calendar is unknown here and the result says so in words, since a day with no
  tasks reads as free otherwise.
- `completion_history` counts real completions only (`isRealCompletion`), on the logical day they
  landed on, and reports missed occurrences separately.
- `review_tasks` lists what has sat a long time and what looks duplicated. It is deliberately a
  list and not a verdict, and leaves lists, paused projects and dated series out of the places they
  would otherwise be false positives. Its `repeatedlyPostponed` section is the "stuck" read: open
  tasks pushed `minPushes` (default 3) or more times, off `postponeCount`, with a muted task left
  out because the person asked not to be nudged about it. The `unstick_tasks` prompt walks it.

**`app_help` reads what the app already says about itself** (`helpTools.ts`): the Settings index
through the app's own Settings search, with the person's kitchen and simplified-mode gates applied,
and every patch note in `src/patchNotes/entries/`. The server has the checkout, so it reads all of
them rather than the few hundred the app ships. These are the two records kept true by other means
(a test for the index, a fragment per user-facing PR for the notes), so neither drifts the way a
hand-written help corpus would.

**`unused_features` is a hand-written table of checks, not an inference** (`adoptionTools.ts`).
Each check is a feature plus a test on the replica for "this person's data shows the need and the
feature isn't set up" (forty open tasks and no estimates), and it reports what it saw. A check never
fires on "the setting is off" alone, which is true of every feature for everyone. Simplified mode
drops the `advanced` checks, and a note naming a check's id silences it, so a declined suggestion
isn't repeated. Adding a feature worth recommending is one entry in `ADOPTION_CHECKS`.
A check may carry `since`, the day the feature shipped, and the tool's `since` input keeps only
checks on or after it, newest first: that is the "what's new that I haven't tried" answer. It is
curated rather than derived from the patch notes on purpose, since there are thousands and most
are small tweaks. A feature gets a check when it is worth a pitch and its adoption shows in the
person's data or settings; a check with no `since` is never returned by a `since` query.

**Patterns are the Stats and Mood screens' own reads** (`patternTools.ts`). `habit_patterns` is
`rhythms.ts` and `estimateCalibration.ts` over each habit's occurrences, plus the streak and pace
the rows carry; `mood_insights` composes `moodInsights.ts` the way `MoodScreen` does, with the same
retention clipping and kitchen gate. So the floors (`MIN_PAIRED_DAYS`, `MIN_SAMPLES`), the
no-coefficient rule and the missing medication-against-symptom contrast hold here by construction,
and the result carries the rules in words so the model stays inside them when it explains a
finding. Its training-day row (`byTrainingDay`, `trainingDayMoodContrast`) reads the replica's workout
sessions, which are health-record data, so it is absent exactly when Workouts is off or the sessions
are withheld from the server, the same as any missing data. The screen-time row (`byScreenTime`,
`screenTimeMoodContrasts`) reads `screen_time_days`, which syncs with the health record, and is absent
until the phone sends it; its readings are 30 minute steps, so the result's rules tell the model to say
"over 4 hours" and never a figure. The replica hands these modules out through `lib()`, one lazily required handle rather
than a pass-through method per function, for the static-import reason at the top of `replica.ts`.

**Changing several things has one path, and it previews** (`agentTools.ts`). `batch_update_tasks`
and `quick_add` preview like every write, and a batch with any change that would be refused is
refused whole, before a write, naming the row. Each write still goes through the
single-task function, so a batch can do nothing one call could not, and `completionProblem` runs
`completeTask`'s own refusals without writing so the preview refuses what the write would.
`quick_add` runs the quick-add sheet's parsers (sigils first, then the date phrase, the order the
sheet peels them off) and says in the row what it read but did not use. `plan_day` and
`rebalance_week` only propose: today's rebalance is the app's own `buildDeloadPlan`, later days a
plainer rule over the same blockers and loads, and applying either is a batch.

**Prompts are scripts over the tools** (`prompts.ts`): weekly review, Inbox triage, plan my day
and week, clean up a project, and how do I. They exist because the useful things to do with the
app are sequences, and each puts "show me first" where it cannot be skipped. `prompts.test.ts`
fails on a script naming a tool the server does not register.

**Skills are what is too long for the instructions** (`skills.ts`): the routines (meal plan to grocery list,
recipe import, receipt to pantry, food and mood logging) and the area guides (`areaGuides.ts`: tasks and
schedules, projects and trips, kitchen and recipes, workouts, coins and rewards, app help and setup). Each is a `skill://dundundun/<name>/SKILL.md`
resource and the answer of `get_dundundun_skill`, for a client that doesn't list a server's skills. A
routine holds the order of its calls and its "never" rules, a guide what its area's fields mean; the writing rule (preview, the
person's yes, confirm) stays in `SERVER_INSTRUCTIONS`. `skills.test.ts` fails on a skill naming a tool the
server does not register.

**Tool names say what a call does.** `create_*` adds and refuses a duplicate, `update_*` changes what
exists (a rename is an `update_*` with the title, not its own tool), and `save_*` is an upsert (a store,
an aisle, a rule). `delete_*` removes the row for good; `remove_*` is the gentle kind that leaves the
thing itself alone (`remove_from_grocery_list` takes an item off the list but keeps it in the catalog).

### Every write is previewed, and confirmed by the person, before it happens

`mcp/src/confirmWrites.ts`, wired in `server.ts` the way the annotations are, so a write tool cannot
be registered without it. Calling a write tool runs the real write inside a
transaction that is then rolled back (`replica.dryRun`: a nested `dbTransaction` becomes a savepoint,
and the stores re-hydrate after), collects the Activity entries it would have made, and returns them
as `willDo` lines with a `confirmToken`. The write happens only when `confirm_change` is called with that token,
which is single-use, expires, and stands for the tool and the exact arguments, so what runs is what
was shown.

A dry run rather than a description each tool writes for itself, because a write's effect is not
predictable from its request: a reschedule may move the defer and not the date, a completion spawns
the next occurrence, a title rule refiles a new task. Reading back what the write did is the one
description that cannot disagree with it. The preview's own result is returned too, minus ids and
links, since everything it created was rolled back.

**The confirmed write is one transaction too** (`replica.withBatch`), so a tool that writes row by row
and throws partway leaves nothing stored, its Activity entries included, and the in-memory stores
reload as a dry run's do. Without that the error read as "nothing happened" over a half-written
change. Both the preview and the confirmed write **pull from the sync server first** (`withWrite`
calls `gate.fresh()`): a confirm can arrive many minutes after its preview, and a whole-row write
built from replica state older than the phone's gets a newer stamp than the phone's edit to another
field of that row, so it won the next merge and undid it.

What the server can guarantee is that a change was described before it was made; it cannot see
whether the model showed the description to the person. The Claude apps' per-tool approval
(driven by the annotations) is the guarantee on that side. Elicitation, where the server asks the
person itself, is used when the client advertises it (`confirmByElicitation`) and is otherwise
skipped; it is not documented for the Claude mobile app, so assume the token flow below is the one
that runs.

**A write tool never writes; `confirm_change` does.** Calling a write tool previews (it is still a
write tool to the client, `readOnlyHint: false`, so a preview through it asks for approval), and
`preview_change` (in `READ_TOOLS`) does the same read-only, validating against the tool's own schema.
The confirming call is `confirm_change { confirmToken, willDo }`: the server kept the request with
the token, so the arguments are not sent again (a long batch resent word for word was both slow and
a way to be refused for a stray difference). A client's approval prompt shows a call's arguments and
nothing else, so the confirm has to repeat the preview's `willDo` lines (`take`'s `echoed`): a call
that does not is refused without spending the token, with the lines to copy. Write tools carry no
`apply`, `confirmToken` or `willDo` parameters.

**`/mcp` takes one message per request.** Whether a call is previewing is state on the server built
for that request, and the SDK's transport starts every call of a JSON-RPC batch at once, so two calls
in one would share it. The current protocol has no batches, so an array is refused with a 400 after
the token is checked.

**Tokens live in SQLite (`CONFIRM_STORE_PATH`), not memory.** A restart or crash between preview and
confirm used to lose every token, and the agent was told "expired". Every token is kept for a day
past its expiry (`EXPIRED_KEPT_MS`), so the refusal can say "already used" or "no preview has that
token" and tell the agent to preview again rather than invent one. **A preview's `details` is
capped** (`cappedDetails`): a write that answers with a whole list made every preview slow.

**An expired token is previewed again, not refused** (`previewAgain`). A person often answers after
the 15 minutes, and what they agreed to is still the kept request; only the state it ran against may
be stale. So confirm_change reruns the dry run and returns the new preview, writing nothing, with
`sameAsBefore` saying whether its `willDo` matches the lines the person agreed to: when it does
their yes stands and the agent confirms the new token, and when it doesn't they are asked again. The
app's Ask Claude sheet sends the new token once on its own when `sameAsBefore` holds
(`confirmPreview`), since the tap was the yes for exactly those lines.

**A "when it happened" field is pinned to the preview's moment** (`happenedAt`, `pinNow`). A write
runs twice, as the preview and again at the confirm, and a field defaulting to now took the
confirm's moment: a dinner previewed at 7:20 PM and agreed to after the day rolled over landed on
the next day, under a preview naming the day before. A field declared with `happenedAt` that the
caller left out is filled with the preview's instant before the dry run, and kept with the token.
`happenedAt.test.ts` fails on a "Default now" field written without it.

### Keep `tools/list` small

A write-scoped connection sends every tool's description and input schema in front of the first message, so their size is a cost on every conversation: the server was about 490 KB (around 120k tokens) at 213 tools. `scripts/check-mcp-boot.js` fails when the list passes `TOOL_LIST_MAX`, or one description passes the 4,096 characters Claude Code cuts it at. Trim before raising the limit: a long rule about an area goes in its guide (`mcp/src/areaGuides.ts`). Two more rules keep it from growing back.

- **Say the confirm flow once.** The full explanation is in the server instructions and `preview_change`. A write tool's description ends with the one-line `CONFIRM_NOTE`. It sits on 186 tools, so a sentence added to it is paid 186 times.
- **A task nested inside another tool takes `coreTaskFieldsShape`, not `taskFieldsShape`.** A project step and a batch `update` hold a task, and the whole-object fields (repeat, target, chain, rotation, follow-up, supply, health target, timed, reminder and deadline rules, medication, onlyIfAnswer) are about 30 KB of schema that each tool would repeat. Those are set with `update_task`. The nested objects are `.strict()`, so naming one is an error that says so rather than a field quietly dropped. **`create_task` takes the core shape too**, so the 20 KB is sent once rather than with both tools: an advanced task is created and then given its repeat, target or chain with `update_task`. Its schema still lists the advanced names, as bare `unknown`s, because a tool's top level drops an unlisted field without a word; naming one is refused with that instruction (`ADVANCED_TASK_FIELD_NAMES`). `update_task` scales a new weekly target's first week (`firstWeek`), since that is now where a new task's target is set. Only `update_task` takes the full shape.

To measure a change, run the server with `MCP_AUTH_TOKEN`, `MCP_WRITE_TOKEN` and `TODO_DB_PATH` set and POST `tools/list` to `/mcp` with the write token.

### Every agent write is in Activity, and a task write can be undone there

An agent's writes land on the phone by sync with nobody looking at the app, which is the
situation the Activity ledger (`unattended_log`) exists for, and the ledger already syncs. So the
replica is wrapped once (`mcp/src/agentLedger.ts`, `withAgentLedger`): every write method records
its effect after it returns, under `actor: 'agent'`, and a new write cannot skip it because the
wrapper is the replica every tool is handed. A write that throws records nothing.

An edit or a move records the fields it changed, before and after (`UnattendedRevert`), and
nothing else of the task. That is what the phone's undo needs: `agentRevertPlan`
(`src/utils/agentRevert.ts`) offers a revert **only while the task's touched fields still match the
agent's "after"**, because restoring "before" over an edit the person made since would throw away
their change to put back one they never saw. It is derived on every read rather than stored, which
keeps the ledger write-once and makes a second tap (or a revert made on the other phone) read as
"Undone". A created task can be removed while it is still open, a completed one reopened through
the store's own `uncompleteTask`. Everything else an agent writes is recorded with the row it is about (`recordId`), and some of it
can be undone too, by the same rule (`src/utils/agentRecordRevert.ts`): offered only while the record
is still how the agent left it.

- **Undoable:** a catalog item's own fields, and a deleted catalog item (see the catalog section), a pantry change (by snapshot, see the pantry section), a project's plain edit (its fields before and after), a grocery item added to the list
  or checked and unchecked, a meal, food entry, mood check-in or dose the agent wrote, a rule list
  (the whole list before and after), and a note remembered or forgotten.
- **Record only, on purpose:** a recipe, template, stack, reward or project the agent created (each has
  contents added afterward and no edit stamp to tell whether they were, and a project or stack owns
  other rows), a grocery item taken off the list (putting it back would rebuild its quantity and aisle
  from nothing), a project completion, and an automation switch (one setter per setting).
- **A log entry or meal has nothing to compare**, so its undo is offered while it exists and the
  confirmation says that anything changed on it since goes with it.
- The store side is `src/utils/agentUndoRun.ts`: it reads each record through the store that owns it
  and applies a plan through that store's own action, so removing a food entry retracts it from Health
  the way a tap would. `agentUndo.ts` is the one question the screen asks, task or not.

**One confirmed call is one batch.** `withWrite` in `server.ts` runs a confirmed write inside
`replica.withBatch`, so every entry it records carries the same `batchId`. The Activity screen puts
"Undo all N" on the newest undoable row of a batch that touched two or more tasks, and `revertBatch`
(`agentRevert.ts`) runs each entry's own `agentRevertPlan` newest first, re-reading the task between
steps (two edits to one task only pass the guard in that order). It is the per-row rule applied
repeatedly, so a task changed since is skipped and reported, never overwritten. A preview records
nothing and has no batch. Entries written before the column existed have none.

### Recording: a recipe, food, mood and a dose

`create_recipe`, `log_food`, `log_mood` and `log_medication` (`mcp/src/logTools.ts`) each build
their row with the app's own code. A recipe goes through `useRecipeStore` (`addRecipe` and the
setters the create sheet calls, ingredient lines through `makeIngredient`), loaded only when one is
saved. Mood and doses go through their stores, with a symptom, tag or medicine matched to the
spelling already in the log by its own key function, so "headache" lands on "Headache" and never on
a different medicine or strength. Food goes through `readNutritionEstimate` and `estimateToPanel`
and then `buildFoodLogEntry` (`src/utils/foodLogEntry.ts`), which is `addEntry`'s row lifted out of
the store, because the store reaches Apple Health and cannot load here.

**A dish logged from a recipe keeps the figures from the day it was logged, and `refresh_dish_entry` is the
one way to bring it up to date over MCP.** `remeasureEntry` refuses a dish because it cannot see the recipe;
`remeasureDishEntry` (`foodLog.ts`) is the same arithmetic as the entry sheet (`mealHelping`/`weighedHelping`
over `recipeNutrition`), taking the amount back out of the sentence the entry recorded, so "1 serving" stays
one serving of the corrected recipe. Time, slot, label and plan link are untouched. It refuses an entry in
Apple Health, one with extra lines folded in, and one whose recipe is gone or cannot give figures.

**A dose of a supplement with a nutrient panel writes a food log entry too.** The medication store
reaches the food log only through `DoseEffects` (`useMedicationStore.ts`), which the replica fills
in with the same entry written through `buildFood`, flagged `healthWritePending` for the phone.
Editing or deleting such a dose follows `delete_food_entry`'s rule: an entry the phone has already
written to Apple Health is left alone, because only the phone can take its samples back out. The
panel is set with `set_supplement_nutrients` (the app's `SupplementPanelSheet` checks the same
figures), and `list_medication_logs` reports it beside the limit and supply. `supplementDose.ts`
holds the rules both sides share. The replica reads the panel from the settings row rather than the
store, which this process never loads, and `setSupplementPanel` initializes the store first because
it writes the whole settings map back. `log_food` never takes vitamins or minerals
(`ESTIMATE_KEY_LIST`): an agent's meal figures are estimates, and these are read off a label.

Two rules from the food log shape `log_food`. **The model proposes and a person confirms**
(`nutritionEstimate.ts`), so its preview shows the figures, and the entry is
`source: 'estimated'` for good. And **only the phone writes a meal to Apple
Health**, because a Node process has no HealthKit. The server sets `FoodLogEntry.healthWritePending`
on what it logs (`log_food`, and a `log_water` row it creates or steps) and the phone writes the
entry on its next foreground, through `logFoodEntryToHealth` and every guard a typed meal gets
(`writePendingHealthEntries`, run by `runPendingHealthFoodWrites`). The tool says "not in Health
yet" rather than "not in Health", since the write follows a sync and needs the phone's Health
writing switch on. It is never written while the app is in the background (a locked phone refuses
the write, which would raise a false refusal notice), a flag older than
`PENDING_WRITE_MAX_AGE_DAYS` is dropped unwritten so a backlog never lands in Health as history, and
a nutrient the person's `healthWriteNutrients` excludes is still left out. Two phones that both see
a flagged entry before either's write has synced back can each write it; the same window exists
for any two-device edit.

`log_food` takes `hold: true` for food not eaten yet: the row is logged with `healthHeldUntil`
(`HELD_RELEASE_HOURS` ahead) and is not flagged `healthWritePending`, so the phone writes it only
when the person confirms it there or the hold runs out (`docs/arch/health-data.md`, "Holding an
entry"). `list_food_log` shows `heldFromAppleHealth` and `heldUntil` on it. A held row has no
samples, so `update_food_entry`, `delete_food_entry` and the rest still work on it.

Health rows written here reach the phone whatever its "Include health logs" switch says: the switch
governs what the phone sends (`HEALTH_SYNC_TABLES` withholds pushes only), not what it accepts.
The Activity entry for a mood check-in, a symptom, a dose, a medicine or a food names the kind of record and
not its content, since the Activity list is about the app and should not show somebody's health, and
the list syncs through iCloud, which those records are withheld from (`privateLedgerTitles.test.ts`).

**Journal entries and dreams have their own tools** (`mcp/src/journalTools.ts`:
`list_journal_entries`, `log_journal_entry`, `update_journal_entry`, `delete_journal_entry`), through
`useJournalStore` like the mood log goes through its store. They are health rows for the same
switch, and the Activity entry names the kind and the day, never the words (nor the tags or people).
`log_mood` no longer takes a dream (`docs/arch/journal.md`). `search_journal_entries` is the
app's own `searchJournal` rule (every word, plain substring) over all days written unless
`from`/`to` narrow it, capped at 50 with a `total`, so a word can be found without reading a
year of entries; it filters through `openEntries` like every reader. Entries carry `tags` and
`personIds` when they have any, `list_journal_entries` filters by either, and `log_`/`update_journal_entry`
write them (an update replaces the whole list and leaves out what it isn't given).

**Water is its own tool, `log_water`, because the food log keeps one water entry a day.**
`waterLog.ts`'s rule is that eight glasses are one row stepped up eight times, not eight rows in
the meal sections, and an entry stating only `waterMl` *is* that row (`isWaterEntry` is derived,
not stored). So `log_food` given water alone would have minted a second water row beside the
day's, and it refuses and points at `log_water` instead. The replica's `logWater` steps the day's
row through `waterHelping` and `dbUpdateFoodLogEntry`, or starts it with `buildFoodLogEntry`, the
two writes the screen's own stepper makes. The one case it will not do is rewrite a row the phone
has written to Apple Health: that sample names the volume the row held, and only `reviseEntry` on
that phone can retract and rewrite it, so the glass goes on a second row and the result says so.
Two rows is what a sync between two phones already leaves, and every reader sums the day
(`waterTotalMl`), so the figure against the target is right either way. The result reports the
day's total in the person's `waterUnit`, which is display only (`waterMl` is stored in
millilitres whichever is picked), and takes the amount in either unit for the same reason.

### Automations, now that they sync

`list_automations`, `set_automation`, `save_rule` and `delete_rule` (`mcp/src/automationTools.ts`)
change the generators' switches and the rules people write for them, plus title rules. None of
these synced before, so a change on the server would never have reached the phone; the switches
are on `SYNCED_SETTING_KEYS` now and each rule is a row of the synced `rules` table (see
`docs/arch/generated-tasks.md`). The server only writes them: the
generators still run on the phone, the one place with a forecast, a calendar, Health and Screen
Time to read, and the list says what each needs there.

`save_rule` also takes a `blockOffer` rule (`minutes`, `coins`, a title, a category): a daily offer
to block the rule's app group for a set time, paid a fixed number of coins once the block ran. Both
numbers are clamped as the rules sheet clamps them. The server never starts a block or pays
anything: the phone starts it when the task is checked, and the app group is chosen there, so
`groupId` is kept on an edit and not settable here, as for Screen Time.

`set_automation` also takes a `category`: a generator's "File them under" setting, the same stored
answer the Settings row writes (`setGeneratedCategory` in `useCategoryStore`), so startup's
`ensureGeneratedTaskCategory` leaves it alone. The name must already be a category; `null` files
under none and the result says that puts the tasks in the loose block above every section of Today.

It also takes `taskSettings`, the rest of a generator's Task settings sheet: priority, estimate,
difficulty and skip-in-suggestions (`generatedTaskDefaults`) and tags, time of day and a question on
completion (`generatedTaskExtras`). A patch, field by field, with `null` clearing one. It refuses
what the sheet locks for that kind (`TaskSettingsSpec.locks`): a time of day for a generator that
sets its own, a question on one whose tasks are never completed. `list_automations` returns each
kind's `taskSettings` and `setByApp`, the sheet's locked rows as text, so an agent can say what the
automation writes before suggesting a change to the rest. `remindAt` ("HH:MM") is the "Remind me at"
row, only for the kinds marked `remindable`; any other kind refuses it.

`delete_category` (`mcp/src/categoryTools.ts`) is the app's delete without its shake-to-undo, and it
asks where the tasks go: `moveTo`, or `uncategorize: true`, and a category holding open work with
neither is refused. It re-points **every** generator's category setting (`clearGeneratedCategorySettings`,
the same per-kind walk as the rename), where the app's own delete clears only four of them. A
setting left naming a deleted category files the next generated task under a name nothing has, and
`allCategories()` resurrects that as a phantom section. Repointing first is also why deleting a
generator's default category (Groceries, People, Calendar…) is safe: the setting then holds an
answer, and `ensureCategoryFor` does not refill an answered one. It is a record in Activity with no
undo, like `delete_template`.

The rule parsers are tolerant, because their job is reading a stored blob from an older build:
they drop an unreadable rule and clamp or trim the rest. So a save runs the parser and then
compares. A rule that did not survive is refused with the reason, and one the parser changed comes
back as stored with an `adjusted` line, so the agent cannot report a rule as saved the way it was
asked when the app kept something else. An edit that changes what a weather or health rule asks
clears its day mark through the sheets' own helpers.

### Notes for Claude

`src/utils/agentNotes.ts`: a short synced list (`agentNotes`, the `savedPlaces` shape) of what the
person wants an agent to keep in mind. `get_overview` returns them as `notesForClaude`, `remember`
and `forget` change them, and Settings › Data & reset › Sync shows, edits and removes them. They
live in the app rather than in an assistant's own memory so the person can see exactly what is
kept about them, in one place, whichever assistant reads it.

### Dates an agent writes are the person's days

A bare `YYYY-MM-DD` was stored as written, and `new Date('2026-10-06')` is UTC midnight, which in
New York is 8pm on the 5th, so a task dated by an agent landed a day early on the phone.
`localDateInput` (`timeZone.ts`) turns a bare date into that day's local midnight, in the zone
adopted below, and every date a tool writes goes through it.

### The server answers in the phone's time zone

Every logical-day computation runs on the process's local clock, and a host like Fly starts the
process in UTC. So for somebody in New York, from 8pm on, the server's "today" was tomorrow: the
Today lens, a log range's end and every agenda day were a day ahead. The phone writes its IANA zone
to the synced `deviceTimeZone` setting (`src/utils/deviceTimeZone.ts`, from the catch-up passes, so
a background run after a flight updates it), and the replica adopts it into `process.env.TZ` on
opening and after every sync (`mcp/src/timeZone.ts`), before the stores re-hydrate. Node resets its
zone cache on that assignment, which is what makes this one line rather than a clock threaded
through every app module. An operator's own `TZ` is the fallback until the first sync carries a
zone. With two phones in different zones, the one opened last wins.

## The part that is blocked on infrastructure

Everything above runs on a laptop against a file. Reaching Claude on a phone needs three things
this repo cannot produce on its own.

1. **A public HTTPS endpoint.** Streamable HTTP, a stable URL, TLS, and a host that stays up. The
   server is an ordinary Node process, so this is a deployment question rather than a design one,
   but it is the question.
2. **OAuth (done).** The Claude chat's custom connectors sign in only through OAuth; there is no
   field for a static header. The server is its own authorization server: the SDK's
   `mcpAuthRouter` supplies discovery, dynamic client registration, PKCE and the token endpoint,
   and `mcp/src/oauth.ts` supplies the rest. One password (`MCP_OAUTH_PASSWORD`, a Fly secret, 16+
   characters) is the whole identity check, because there is one user and Fly already knows who
   can set secrets. Only hashes of codes and tokens are stored, refresh tokens rotate, and the
   write scope is a checkbox on the approval page, offered only when `MCP_WRITE_TOKEN` is set.
   The shared secrets in `mcp/src/auth.ts` (`MCP_AUTH_TOKEN`, `MCP_WRITE_TOKEN`) still work beside
   it for Claude Code and curl; `/mcp` tries them first, then an OAuth token. `oauth.ts`'s header
   has the reasoning, including why the approval form's hidden fields are checked again.
   Sign-in attempts are limited per caller, on the approval page and on the SDK's own routes
   (`/authorize`, `/token`, `/register`, `/revoke`). The caller is `Fly-Client-IP`
   (`mcp/src/clientAddress.ts`), cut to a subnet for IPv6, because `req.ip` on Fly is one address
   for everybody, so one caller's attempts would use up everyone's. Wrong passwords are also
   counted across all callers (`WRONG_PASSWORD_LIMIT`): past the limit the page answers 429 and the
   log says so once, but the right password is always let through, so nobody else's guesses can
   lock the person out. What makes guessing hopeless is the 16-character minimum, not that count.
   Registering takes no password, so a registration has a size limit and only the newest
   `MAX_UNAPPROVED_CLIENTS` nobody has approved are kept. `check-mcp-boot.js` sends each route two
   callers and checks that they are counted apart, which Jest can't see.
   A sign-in may only return to one of the Claude chat's two callbacks, compared whole, or to plain
   http on this computer at any port (`redirectAllowed`, the same list Franki's server keeps). It is
   checked when a client registers and again before the approval page is shown or approved, and the
   page names the host it goes back to. A refresh doesn't check it, so a client approved before the
   list existed stays connected; connecting it again is what would be refused.
   The store keeps a salted hash of the password it was last opened with, and a different one at
   boot deletes every code and token (`signOutOnNewPassword`), so changing the password is how to
   sign every chat out. The clients stay, so the connector doesn't have to be added again.

## Links back into the app

Results about one thing carry `openInApp`, which is `https://<server>/open/<path>?<query>` standing
for the app's own `dundundun://<path>?<query>` (`mcp/src/appLinks.ts` builds them;
`appUrlFromUniversalLink` in `src/utils/deepLinks.ts` reads them). Two decisions:

- **https, not the custom scheme.** A chat app makes an https URL tappable and may not do the same
  for an unknown scheme. The domain is a universal link (`ios.associatedDomains` in `app.json`,
  the association file served from `APPLE_TEAM_ID`), so on the phone iOS opens the app without the
  server seeing the tap; elsewhere `/open/` serves a page that hands off to the scheme.
- **The app accepts named hosts only** (`UNIVERSAL_LINK_HOSTS`, held to `app.json` by a test), not
  any https URL under `/open/`, since rows route their own links through `openInAppUrl` too. The
  server allows only paths the app opens a screen for, so the page can't bounce anyone elsewhere.

A task link usually arrives before the sync that brings its task, since tapping it is what brings
the app forward, so Today waits a few seconds for the task rather than giving up.

## Phase 1: the payload store

The replica syncs through a second `SyncTransport` (`src/utils/httpSyncTransport.ts`) pointed at a
store the user runs (`mcp/src/syncStore.ts`, mounted at `/sync/*`).

**Why not CloudKit.** The app syncs to `container.privateCloudDatabase`. CloudKit Web Services can
reach a private database only with a `ckWebAuthToken`, which comes from a browser sign-in and
expires; server-to-server keys reach the *public* database only. That is workable for a laptop
somebody is sitting at and useless for the always-on box phase 3 is aimed at.

**It adds to CloudKit rather than replacing it.** `syncEngine` keys its cursors by transport name
(`${transport.name}:push`), so two transports hold independent positions and a user with no server
keeps exactly the sync they had. `runSyncAll` runs them **sequentially**, which is the one
non-obvious thing here: they share a local database and `changesSince`/`apply` are synchronous
SQLite either side of an `await`, so running them at once lets B's `apply` land rows in the window
between A's push and A's cursor advance, and A pushes straight back what it was just handed. The
separate cursors do nothing about that.

**What one transport receives, the other is sent, by arrival rather than by stamp.** An applied
row keeps the peer's `updated_at`, because that is what last-writer-wins compares, so a stamp older
than the other transport's push cursor used to hide it from that push for good: a phone that pulled
an iPad's offline edit from iCloud never passed it to the store. `sync_received` records when and
over which transport each applied row arrived, and a push also sends what arrived since its cursor
over any *other* transport. Tombstones make the same split (`received_at`/`source` beside a
`deleted_at` that keeps the peer's time), which also stopped a relayed deletion being stamped as
newer than it was and deleting an edit made after it.

**The store is deliberately dumb.** Append an opaque string, read back the ones after a cursor. It
never parses a payload (the one edit it makes, `rewrite`, is handed the function that does), so the merge rules stay on the devices where `syncMerge.ts` tests them
without a network, a schema change is not a deployment, and the machine holding the data cannot
read it without deserialising it itself. The cursor is the autoincrement rowid as a string, because
`syncEngine` stores a cursor verbatim and lets each transport pick its own.

Two rules in it are worth not re-deriving. A pull's cursor is **the last row of that page, not the
table's maximum** — advancing past rows that were not returned is the only way to lose a change
here. And an unreadable cursor reads as **the beginning rather than as a skip**, because applying a
payload twice is a no-op under `syncMerge`'s tie rule while skipping one loses an edit for good.

A page is capped by size as well as by count (`DEFAULT_PULL_MAX_CHARS`, 16 MB), since a payload can
carry recipe photos (#2704) and 200 of those is a response no phone finishes downloading. A page
always holds at least one payload, so one larger than the cap still gets through on its own.

Payloads are pruned at 90 days, matched to `TOMBSTONE_RETENTION_DAYS` rather than chosen
separately: a device away longer than the tombstone window already needs a full reconcile, and
pruning on a *shorter* horizon than the app's would drop changes whose deletions the devices have
forgotten, which resurrects rows.

**Configuration is the opt-in.** A URL in Settings and a token in the keychain; both or neither.
That mirrors the API key rather than the `syncEnabled` switch, and a separate toggle that also had
to be on would be one more way for it to look broken. The token is in the keychain rather than the
settings table for the usual reason plus one specific to it: settings rows are what sync, and a
credential that synced would be handed to every device through the very store it authenticates.
`syncServerUrl` is not on `SYNCED_SETTING_KEYS` either, same reasoning as `syncEnabled`.

The replica syncs before answering, throttled to ten seconds per replica (`lastSyncAtByReplica`,
at module scope because `buildMcpServer` runs once per request). Long enough to cover the run of tool
calls a model makes to answer one question, short enough that somebody who just ticked something
off on their phone and turned to Claude sees it. A failure is swallowed: a store that is down
should mean slightly stale answers, not no answers.

## Phase 2: the first write

`create_template` builds a whole template from one plan: its items, item groups,
the questions a run asks, an optional firing schedule, and references to other templates.
`mcp/src/templatePlan.ts` is the input shape and its validation; `replica.createTemplate` applies
it. Read `docs/arch/template-questions.md` before changing any of it, since the rules a plan is
validated against are that file's.

**A plan names things rather than pointing at them.** An item sits in an item group and a condition
rides on a question, both by generated id, and a caller cannot know an id that does not exist yet.
So groups carry an author-chosen `key`, questions are referenced by `name`, and applying resolves
both. The alternative is four round trips with a half-built template in the user's list between
each.

**Validation exists because the normalizers are tolerant.** `normalizeTemplateItem` and
`normalizeTemplateQuestion` coerce: an unknown `kind` becomes `'text'`, an unknown `anchor` becomes
`'start'`. That is right for their real job, reading a blob written by an older build, and wrong
for authoring, where `kind: 'choise'` would silently ship a template that looks right in the list
and behaves differently on every run. Every check in `validateTemplatePlan` is one the normalizer
would have swallowed or a cross-reference it cannot see, and **every problem is reported at once**,
since fixing one per round trip is what a single call was meant to avoid.

**Cycles are deliberately not checked.** `wouldCreateCycle` matters when an *existing* template
gains a reference, because the target may already reach back. A template being created cannot be
the target of anything, since nothing that exists can name an id that has not been minted. Whatever
adds `update_template` has to add the guard with it.

### Editing one: `get_template` and `update_template`

`get_template` returns a template as the plan that would recreate it (`templateToPlan`), and
`update_template` takes any part of a plan, with what it leaves out unchanged. Four rules hold it:

- **A list is replaced, not patched.** `groups`, `questions` and `items` point at one another, so
  each replaces its whole list when given. What keeps this from being a rewrite is that **ids
  survive by being named**: an item passes its `id`, a group uses its id as its `key`, a question
  keeps its `name` (one with no name, a people question or a choice that only decides what is
  ticked, keeps the `key` `get_template` gave it, which is its id). `{ id }` alone leaves an item
  exactly as stored.
- **What `get_template` returns goes back in unchanged.** Handing the plan straight back stores the
  same template (the replica test pins this down). So `templateToPlan` leaves out the pointers every
  reader already ignores (a condition on a deleted question or with no values, a gate on an item
  that is gone), validation lets a nested reference through when it was already broken on the
  stored template, and the applier keeps what a plan has no words for: a chain's starting step, and
  a step's link and medication (steps are matched by title, then by position).
- **An item with an `id` starts from the stored item.** The zod item schema names only some of
  `TemplateItem`'s fields, so a plan that rebuilt each item from what the caller sent would drop
  the rest (link, chain, rotation, medication...) on every edit. Writing the given fields over the
  stored item is what makes the edit lossless. An item with no id is new; one left out is removed.
- **A scalar-only edit never rebuilds the lists.** A rename or a schedule change leaves items
  untouched.
- **An edit can say which read it was made against.** `get_template` returns a `version`
  (`templateVersion`, a hash of the stored content leaving out `scheduleLastFiredKey`), and
  `update_template`'s `expectedVersion` refuses the edit if the template changed since. Rebuilding
  whole lists means an edit composed against an old read would otherwise undo whatever the phone
  changed in between, and the confirm token binds the request, not the state.

Create and edit also return **`warnings`** (`templateWarnings`): legal templates that probably
don't do what was meant, like a `{blank}` no question fills (an unattended run drops it), a
reminder with no due date, a weather wait on a repeating item, or a category that a run would
create. They are warnings rather than refusals because the app's own editor makes every one of
them. An edit's result lists its **`changes`** in plain words (`describeTemplateChanges`), and since
the preview is the result with ids removed, that list is what the person confirms.

**`apply_template` runs the app's own run logic.** The container choice, the run's category, the
away span a trip's anchors become, item-group sections (a checklist flag included), the gates
between items and the flattening of subtask stubs under a run task are one function,
`applyTemplateRun` (`src/utils/templateApply.ts`), lifted out of `useTemplateStore.applyTemplate`
and now called by both. It writes through a `TemplateRunSink`: the store supplies one made of its own
actions (undo, reminders, calendar events), the replica supplies one over the database. A second
copy of those rules was never an option, for the reason `taskCompletion.ts` exists. Which items are
on is the apply sheet's opening state (`initialLeafSelection`, which is also what a scheduled run
uses), adjusted by `include` / `leaveOut` item ids (a nested template's own item id stands for
everything inside it); answers come in by the question's name, matched the way a blank is
(ignoring case), and are checked against its kind. People questions are not answered over MCP, so
no task is stamped with people. Run in one transaction; reminders and calendar events catch up on
the phone. `applyTemplateRun` adds the nested templates above each selected leaf itself, since the
selection every caller builds names leaves only and both the scheduler and the replica once
dropped every nested item by not doing it.

The result, and so the preview, says what a person would check before saying yes: each task's
dates and subtasks, the items **left out** and why (with their `itemId`s for `include`), the blanks
left empty, and nested templates that no longer exist.

**`template_library_check` reads the whole library at once** (`mcp/src/templateLibrary.ts`, pure).
Per template it reports problems a run mishandles now (a nested template since deleted, a
condition on a deleted question, a wait or gate on an item that is gone, a group that is gone) and
warnings (`templateWarnings`, plus a question no title fills and no condition reads). Across
templates it reports runs of three or more items copied into several templates, which is what a
nested template is for, and pairs whose item lists overlap by 70% or more, which could be one
template with a choice question. Items are compared with their blanks, case and spacing removed.
It never edits: each finding says what an `update_template` would change, and that edit is
previewed and confirmed like any other.

`delete_template` has no archive to fall back on (a template has no archived state in the app), so
it is the one delete the server offers. It leans on the preview every write already has: the dry
run reports "Delete the template ... It cannot be restored from here" before anything is removed,
and the result names any template that nested it, since the app leaves those references broken
rather than rewriting them. `reorder` with kind `templates` puts the listed ids first and keeps the rest in
their order, because the app's own reorder needs the whole list and a model rarely has it.
A template's category is also registered in `template_categories`, which the editor lists from.

**`templateItemCoverage.test.ts` is the `taskFieldCoverage` of template items**: every
`TemplateItem` field is in the zod item schema or in a named not-exposed group with the reason.
The item schema was about twenty fields behind when it was added. The groups are the same
decisions as on a task: gates, penalties and a medication are withheld. Chain and rotation are
written as nested `chain` / `rotation` plan fields and turned into the item's step and member lists
by the applier; on an edit, step ids are kept by title then by position, and member ids by title,
because a recorded answer and a week's ledger are found through them.
"Waits on" between items is `waitsOn`, a list of item keys like `onlyIfAnswer`'s, stored as
`TemplateItem.blockedByItemIds` and turned into the tasks' blockers at run time (an item not ticked
is dropped from the list). Validation refuses a loop, since every task in one would wait for good.
`src/__tests__/templateItemParity.test.ts` is the app-side check behind this one: every `Task`
field is seeded by a template item or named there with the reason it isn't.

The schedule's fired mark is cleared only when the schedule changes, as `setSchedule` does; the
comparison is by value because the db reader and the writer build the object in different key
orders.

### Written through the db layer, not the store

This is the opposite of the rule demo seeding follows, and for once that is correct.

`useTemplateStore` is unreachable from Node: it imports `useTaskStore` → `useFocusStore` →
`notifications.ts` → `expo-notifications`, a native module with nothing to bind to. The settings
and category stores `openReplica` hydrates have no such chain, which is why those work.

And it costs nothing, because what the store would have bought is not the store's to give.
`updated_at` is stamped by the SQLite trigger `templates_sync_stamp_insert` on any insert that does
not carry one, so a template written through `dbInsertTemplate` syncs exactly like one the app
wrote. A whole template is a single row, so one insert is *more* atomic than the store's
group-then-question-then-item sequence, not less.

### Creating a task, and the builder that had to move

`create_task` goes through `newTaskFromDraft`, which used to be a private function inside
`useTaskStore.ts` and is now `src/utils/taskDraft.ts`. It moved unchanged, with
`applyTitleRulesToDraft` and `resolveTimeSegments` beside it, because `useTaskStore` is unreachable
from Node for the same reason `useTemplateStore` is. Its dependencies were already clean:
`useSettingsStore`, `useCategoryStore` and pure utils.

The point of moving it rather than writing a second one is that those defaults are the **only**
copy. A task built anywhere else would drift from `newTaskDefaults`, the category seed, the
recurrence anchor and the supply and target clamps the first time any of them changed, and nothing
would fail to say so.

**Title rules apply, and `projectId` is still held back.** An MCP creation is a headless creation,
like a dictated Apple reminder, a deep link or a template run, and those all get the rules. The one
field held back for them is held back here too, for the reason `applyTitleRulesToDraft` gives: a
rule filing an undated task into a project takes it off every list the person was looking at.

**The device work stays on the device.** `addTask` schedules a reminder, the quota nudges and a
deadline calendar event around the insert; none of that happens here. A task arriving on a phone by
sync has its reminder scheduled by `rebuildNotificationQueue`, which reschedules from every task
rather than from the one that changed — which is exactly why that pass exists.

### Completing a task, and the core that had to move with it

`complete_task` is the same story as `create_task` one level up, and the level matters. Creating a
task is a builder with defaults on it; completing one is six interacting rules, and getting any of
them wrong is silent.

`buildCompletion` (`src/utils/taskCompletion.ts`) is `completeTask`'s pure core, lifted out
unchanged: the `recurs` / `chainAdvances` / `atChainEnd` / `advancesBySchedule` / `stepsBySchedule`
/ `datesBySchedule` set, the completed row, the successor, the cloned subtasks, the follow-up task
and the dated-series rollover. The store still owns everything that is not a row.

Writing a second completion for the replica was never a real option, and it is worth saying why,
because a headless caller only *looks* like it needs `completed = 1`. A completion decides a streak
against the recurrence's own cadence; spends one unit of a supply, but only when a person actually
did the thing, which is why a missed sweep burns a schedule cycle and not a filter; advances a
chain by exactly one step; burns a repeat count that a mid-chain step must not touch; rolls a whole
dated series over once its last date lands; and can place the following chain step on a date the
answer just supplied. None of those are derivable from the others, and a second copy would have
drifted from the first the next time any one of them changed.

What stayed in the store is device and UI work: the reminder cancel and reschedule, the deadline
and completion calendar events, the HealthKit write, the pending-prompt ids behind the meal-log and
use-up sheets, the completion hold timers, and the undo. The replica does none of it.

**A completion's records are not device work, and the replica writes every one of them.** A record
is a fact about the person that another row keeps: the medication dose, the food of the saved meal
the task logs, the timer's minutes, the coins, the supply an "Order more" answer put on the way, the
catch-up's note on its person, the trip dates an answer gave its project, and the project the last
step finished. For a while only the dose was, and each of the others was a completion that looked
right on Today and was missing from the screen it belongs to. Each is worked out by a function both
sides call (`completionCoinsFor`, `stoppedTimerPatch`, `supplyOrderPatch`, `catchUpLogIds`,
`awayDatesFromAnswer`, `finishesProject`), and reopening takes the same records back. **A record
added to the store's `completeTask` is added to the replica's in the same change**, through a shared
function, with a case in `completionRecords.test.ts`. `storeParity.test.ts` runs both sides on the demo
data and fails on any row they write differently; what differs on purpose is listed there with its reason.

The extraction changed one thing and only one: every row is now computed before any is written,
where the store used to interleave `dbUpdateTask(completed)` with the successor's computation.
Nothing read the database in between, so the rows are identical, and the store's own suite passing
unchanged is what says so.

#### The question a completion asks, and who has to have asked it

`completeTask` reads an *omitted* `deliverableValue` as "nobody asked" and completes the row
keeping whatever was there. That is right for the paths with nobody present — the missed sweep, the
quota rollover, a widget tap — and wrong here, which is the design question #2367 said to settle
before building writes rather than discover afterwards. A model in a conversation is the one caller
that could have asked and simply did not.

So an omitted answer on a task that asks one is **refused**, naming the kind of answer wanted, and
naming the chain step the answer is about to schedule when it will do that (a caller happy to skip
a note it saw no point in is otherwise deciding a date for a task it has not been shown).

This does not make an answer mandatory, and that distinction is the whole design. The feature's own
rule is that nothing may ever *require* an answer: the app offers "Complete Without Answering"
everywhere it asks. An explicit `null` is exactly that choice and is accepted unchanged. Three
states, all reachable: omitted is refused so the model asks, `null` completes with the answer
cleared, a value completes recording it. The app's rule is intact; what changed is who it applies
to.

### Rescheduling, and why it is not a date write

`defer_task` goes through `scheduleMoveUpdates` (`src/utils/taskMoves.ts`) rather than writing
`dueDate`, because for a date-anchored task those are different operations. Pushing one out writes
`deferUntil`, a floor over the stored date, so the grid the rest of its future is measured from
does not move. Pulling one forward writes `dueDate` together with `recurrenceAnchorDate`, since a
defer cannot pull a task in front of its own date and there is no un-hide to pair with the hide.
Collapsing the two is what made #1953 a bug, and a tool that wrote `dueDate` on a "move this to
Thursday" would have reintroduced it: move one Tuesday occurrence and it is a Thursday task for
ever.

That is also why the tool returns the whole task rather than an acknowledgement. Which field
changed is not predictable from the request, so a caller that assumed `dueDate` would misreport
what it had just done.

### The grocery list, and the read that is not an equality test

`add_grocery_item`, `check_off_grocery_item` and `remove_from_grocery_list`. The third extraction on
the same pattern, and the one where the pattern paid off least evenly: checking off and removing are
genuinely thin, and adding is not.

**Checking off and removing go straight through the db layer**, because there is nothing to decide.
Checked lives on the membership row, and `dbSetGroceryListEntry` is also the only writer of the
mirror columns on the item (`dbSyncGroceryHomeColumns`), so the row and its entry cannot end up
disagreeing. Removing parks the row and clears a recipe's claim on the quantity, which is two lines.

**`add_grocery_item` takes `inCart` for an incidental** (something bought that was never listed, see
"Incidental purchases" in `groceries.md`). It is the add followed by the same tick, the two writes the
app's `addToCartMany` makes, so the trip counts it as bought. It also ticks a row already on the list,
the one case a plain add leaves alone. It is a parameter rather than a tool because the person's
sentence is "I added X", and a second tool for the same add would be one more way to pick wrong.

**Every grocery tool is about the list at home, the read included.** The writes all act on the home
list's entry (`listId` null), so `list_grocery_items` reports that list and each item's tick on it,
read off `groceryListEntries()`. It used to filter on `GroceryItem.onList`, which is the broader "in
any trolley" flag (see `docs/arch/groceries.md`): a trip's list came back merged into the one at
home with no name on it, and check-off then refused those same items as not on the list. The
serialized `onList` means the home list everywhere, including a write's result and the catalog
view, and the remove guard and the add's "already on the list" answer ask the same question.

**Adding could not.** `planGroceryAdd` (`src/utils/groceryAdd.ts`) is `addByName`'s core, lifted out
with `newItemRow`, `ensureProductFor` and `nextSortOrder`. Two things made a second implementation
untenable rather than merely inadvisable:

- `newItemRow` decides forty columns. A second copy would not fail loudly when the two drifted; it
  would quietly write rows missing whatever column was added last.
- **The find is not an equality test.** `catalogItemForKey` resolves singular against plural, so a
  caller reading `items.find(i => i.nameKey === key)` mints "serrano pepper" beside an existing
  "Serrano peppers" and splits one shelf item's aisle, purchase count and pantry state in two, with
  nothing to say it happened. `docs/arch/groceries.md` names that exact read as the mistake.

What stayed in the store is the `set()`, the cart-hold timer behind the tick animation, the undo,
and the debounced AI aisle classification a row landing in Other triggers. The last is the only one
with teeth and the right call regardless: it is a network request to Anthropic on the user's key,
and a server making them because a model added milk is not a thing to do unasked.

### Planning a project over several conversations

A project scoped with Claude is rarely written once. Four tools exist for coming back to one:

- **`add_project_steps`** is `create_project`'s step writer pointed at a project that already
  exists: one call, validated in full first, written in one transaction. `after` counts over the
  batch; `waitsOn` names tasks already there, and `holdsBack` those that must wait on the new step. Each
  task held back is an edit of its own in the preview and Activity, and a loop takes the whole batch back.
- **`reopen_task`** is the undo for a completion made by mistake. The row half is
  `reopenedTask` (`src/utils/taskReopen.ts`), lifted out of `useTaskStore.uncompleteTask` for the
  reason `taskCompletion.ts` was lifted out of `completeTask`, so the store and the replica share
  one. The replica takes back what it wrote when it completed (coins, the dose) and removes the
  occurrence the completion spawned unless that was completed since. It **refuses** what leaves
  something on the phone it cannot undo: a calendar event the completion logged, a screen-time
  credit, a meal marked cooked. The answer there is the app's Logbook, and saying so beats
  reopening a row and leaving the event behind.
- **`archive_task`** is the gentle undo. It is the app's own `archiveTask` / `unarchiveTask` (unpin;
  restoring breaks the streak), and `list_tasks` with `view: archived` lists what it put away.
  `delete_task` exists too (below), for the person who asks for a delete.
- **`get_project` lists `decisions`**: `projectDecisions`, the same read as the Decisions block
  on the project's page, so an answer given months ago can be read back without paging the
  Logbook. Each carries `why` and `revisitIf` where they were recorded with the answer
  (`Task.deliverableWhy` / `deliverableRevisitIf`): `complete_task` takes them, and
  `update_answer` corrects an answer or its reasoning afterwards.
- **`onlyIfAnswer`** (and `onlyIfAnswerTo` inside a plan) writes `Task.answerGate`, and
  **`dueDaysFromEvent`** (or `dueEndOfMonthAfterEvent`, for "by the end of the month after")
  dates a task from `Project.eventDate`. `create_template` items take a `key` and an
  `onlyIfAnswer` naming another item's key, which becomes `TemplateItem.answerGate`. The second is resolved into an
  ordinary date at write time, never stored as an offset (docs/arch/away-dates.md has the reason).
  Moving the event is `update_project` with `moveTasks`, the app's own shift offer
  (`buildAwayShiftPlan`) with every row it would offer unticked left in place and listed, since
  nobody is there to tick it. Without `moveTasks` it moves nothing and says so.
- **The away span** (`docs/arch/away-dates.md`) is on every project read as `awayStart`, `awayEnd`
  and `destination`, through the replica's `awaySpan` (the app's `awaySpanOf`, so an end with no
  start or on or before it is left out the way the phone leaves it out), and `update_project` sets
  or clears it by the editor's rules: an end needs a start and falls after it, moving the start
  moves an existing end by the same number of days, and clearing the start clears the end, the
  destination and both nominations hanging off the span (`awayPauses`, `awayListId`). The
  nominations themselves are not writable here. Whether vacation mode turns itself on for a trip
  or the shopping list switches is the person's choice in the editor, and `get_project` shows the
  first as `pausesTasksWhileAway` so the model can say what moving the dates will do.

### Stacks: a label, with one side effect the tools have to say out loud

`list_stacks`, `create_stack` and `assign_to_stack` (`mcp/src/stackTools.ts`) exist because a stack
is the only grouping that keeps each member a real task: its own schedule, streak and what it
logs to Health or the medication log, none of which a subtask can carry. Filing a task is the
app's `addExistingToGroup` / `removeFromGroup`, one live row at a time (`replica.setTaskStack`),
so the finished occurrences behind a repeating task stay where they were.

- **A stack owns its members' category**, and the app does the same. The category carries a
  schedule and a vacation setting, so filing a task can change *when it shows*. `create_stack`
  therefore settles the category before it writes anything (the tasks' shared one, or the
  caller's `category`, or a refusal naming the clash), and both write tools return each task's
  `category: {from, to}` plus a note whenever one moved. A stack with no category leaves its
  members' own alone rather than erasing the field.
- **Validated in full first.** A subtask, a completed task, an archived one or an unknown id
  refuses the whole call, so a batch of twelve cannot land eleven.
- **Taking a task out does not undo the category.** The old category isn't stored anywhere; the
  Activity screen's revert restores it, since the ledger entry is an ordinary task edit
  (`groupId`, `sortOrder`, `category`).
- **The stack itself is logged as `subject: 'stack'`**, a record only like a project's, except a delete.
- **`update_stack` changes the rest, as the editor's save does.** A new category re-files every open
  member (the roster widened to a dated set's live rows, as `applyGroupCategory` does), and each move is
  its own task edit in Activity with its way back. Finished occurrences keep theirs: they are history.
  `projectId` makes a stack a section on that project's page and moves none of its members.
- **`delete_stack` asks the cascade question out loud.** These used to stay a tap in the app because
  the cascade is the person's decision; the tool now takes it as `deleteTasks`, defaulting to taking the
  tasks out, and the description tells the model to ask. Finished occurrences are only taken out, as in
  `deleteGroup`, and a task the app generated is never deleted. The entry carries the stack and the rows
  it took (`deletedStackRevert`), so Activity can restore both.
- **Reordering a stack** is `reorder` with kind `tasks` and `stackId`, in the stack's own 1..K space, finished
  rows keeping their slots (`reorderSubset`).

### Categories and projects: the editor's other half

`create_category` adds an empty one (a name that exists, in any capitalization, is refused). It exists
because `set_automation` and `save_rule` only point at a category that already exists, and the one other
way to make one was a throwaway task created with `newCategory`.

`update_category` renames a task category and sets its own fields (an emoji or one of the app's icons, color, schedule, vacation,
suggestions, the default time of day); `reorder` with kind `categories` orders Today's sections. A rename goes
through `useCategoryStore.renameCategory` (which renames the column on tasks, stacks and project
defaults in SQL) and then reaches everything else the app's `renameCategory` reaches: series defaults
and follow-up drafts, template items, the generators' "File them under", the calendar
and Health sections, new-task defaults, every kind of rule and reminder capture. A name another
category already has is refused with a pointer to `delete_category`'s `moveTo`, since that is a merge.

`rename_tag` is the tag counterpart, and the app's `renameTag` shape: every task carrying the tag
(finished and archived ones too), its series defaults and follow-up drafts, the tag list, stacks,
template items, title rules, reminder captures and generator extras, through the shared
helpers in `src/utils/tagRename.ts`. Unlike a category, renaming onto a tag that already exists is
allowed and merges the two, so the tool's description asks Claude to check first and the result says
`merged`. Each task it touched gets its own Activity entry with a revert.

`update_project` now takes the rest of the project editor: a pause (`pausedUntil`, a day key after
today) or Draft (`draft`, the same pause with no day, which `create_project` and `apply_template` take too and the
serializer reports by name rather than as its sentinel day), `inOrder`, `ongoing`, people, links, and the nudge settings. Every one is in
`PROJECT_REVERT_FIELDS`, so an edit is undoable from Activity like the older fields. `completed: true`
with `archiveRemaining` archives what is left, each through `archive_task`'s own write. `delete_project`
takes the same cascade question as `delete_stack` (`deleteTasks`), unfiles the stacks homed on the page
and drops the quiet-project review task that names it, and its entry carries everything it took
(`deletedProjectRevert`). `start_fresh_project` and `save_project_as_template` are the editor's two
"reuse" actions, through `projectBlueprint`, `freshCopyDraft` and `templateFromProject` in
`projectTemplate.ts`, which the store also calls. Project categories (the Projects screen's sections)
are `save_project_category` and `reorder` with kind `projects`.

One `reorder` tool, not eight. Every list that can be put in order takes the same "these first, the rest
after in their old order" rule, so a `kind` (`tasks`, `templates`, `projects`, `categories`, `people`,
`aisles`, `stores_and_lists`, `up_next`) picks the list and `reorderTools.ts` calls the function each
tool used to. The input is one flat object because the kinds disagree on shape (ids, names, a task
scope, two lists for stores and lists), and a call that leaves out what its kind needs is told which
fields it wants. It is annotated as a destructive, idempotent write, which was already true of seven of
the eight.

### Rewards: Claude acts only on the person's word

`get_rewards`, `create_reward`, `update_reward`, `delete_reward`, `claim_reward`, `unclaim_reward`,
`set_reward_goal`, `set_bounty`, `mark_missed`, `log_slip` and `undo_slip` (`mcp/src/rewardTools.ts`,
over the `Replica` methods of the same names). `docs/arch/rewards.md` says only a person moves coins.
The tools keep that by being things the person asks Claude to do, never things Claude does to be
helpful: each description says "only when they say so", every write previews first, and the
app's own passes (the sweeps, the rollover) still never charge anything. A reward's claim limit
(`claimEveryDays`) is enforced in the store's `claimReward`, so `claim_reward` is refused inside it and
`get_rewards` reports `availableInDays`.
A reward's `foodWords` (the foods that ask about it when logged, `docs/arch/rewards.md`, "Offering rewards") are set by `create_reward`/`update_reward`, which refuse a word another reward has, a word with a comma, or words on a one-time reward, with the same `foodWordsListProblem` the form shows under its field.
A dollar-priced reward can be `taxable`: `create_reward`/`update_reward` add the person's `rewardSalesTaxPercent` to the price before the exchange rate, and refuse (rather than skip the tax) while no rate is set.

- **The rules are the app's.** Claims go through `useRewardStore.claimReward`, bounties through the
  same `canPostBounty` / `bountyLimit` checks as `postBounty`, a miss through `buildCompletion` with
  `missed: true` and `recordMiss`, a slip through `slipPatch` and `recordSlip`. The replica
  hydrates `useRewardStore` on open and on every refresh; before that it was never loaded here, so
  a claim would have judged the balance by what this process had earned since it started.
- **A slip on a habit a reward guards claims or charges exactly as in the app.** `replica.logSlip`
  runs `slipGuardFor` and returns the claim it made, if any, so `log_slip` says `claimed` with the
  `claimId` `unclaim_reward` takes back; the ledger records it as a claim. `create_reward` and
  `update_reward` take `guardsHabitId`, refused for a one-time reward, a task that isn't a live avoid
  habit, or a habit another reward already guards.
- **A wish-list claim checks its item off neutrally**, as `RewardsScreen`'s `claim` does (no coins on
  top of the spend), inside one transaction with the spend. `unclaim_reward` reopens the item only if
  it was checked off at or after the claim, so an item the person finished earlier is left alone.
- **Refused rather than half-done.** A habit with a penalty (a slip also charges an app block, which only the phone can set), a
  not-yet-due repeat for `mark_missed` (the app silently skips it) or a planned meal's task before its
  day (the app does nothing), and anything while rewards are switched off. `mark_missed` takes a
  one-off, a mission or a record task, as the app does.
- **`mark_done_by_other` is the same walk with `byOther: true`**, in `tools.ts` rather than
  `rewardTools.ts` since it moves no coins: it completes the occurrence (and a one-off), writes no
  coin entry, logs no dose and leaves the streak alone, stamping `Task.doneByOtherAt`. The last step
  of a planned meal still marks the meal cooked: somebody cooked it, whoever it was. It asks no
  question, because nobody here did the thing the question is about.
- **Undo is the paired tool.** `unclaim_reward` takes a claim back by the id `claim_reward` returned,
  `reopen_task` takes back a miss and its coins, `undo_slip` a slip. `withdraw` of a bounty is not
  reversible for that occurrence, as in the app.
- **Difficulty is `update_task`'s `difficulty`**, not a reward tool: it is an ordinary task field.
- **Savings for the goal follow the app's split** (`src/utils/rewardSavings.ts`). The store writes
  each entry's `saved` share, so a completion here splits exactly as one on the phone; the replica
  registers its task table with `registerGoalSourceLookup` so a wish-list goal is judged open the
  same way. `set_reward_goal` takes `sharePct` or `byDate` (and `putBalanceIn`) to set the plan the
  app's goal sheet sets. `claim_reward` refuses a claim that would take some of the goal's savings
  until `useSavings: true`, which the description says needs the person's yes, the app's own
  "Use savings?" prompt. A guarded slip may use savings without it, as in the app, because the
  slip's prompt is the asking.
- **Unlocks are read through `statusOfUnlock` and written with the app's own cleaning**
  (`get_rewards`' `unlocks`; `create_unlock`, `update_unlock`, `delete_unlock`, and
  `set_unlock_play` for the day's timer). `cleanUnlockDraft` is shared with the store, and the
  replica makes the checks the app's pickers make by only offering what qualifies (a required task
  is an open, non-avoid task; a linked habit is a live avoid habit with no other link). Start is
  refused while it's locked, the same as the card offering no Start. A timer started here gets its
  notice and Live Activity on the phone when it syncs in (`useUnlockStore.initialize` settles the
  notice from the rows). `leaveOut` (categories by name, stacks and projects by id) replaces the
  unlock's leave-out list; a name or id that doesn't exist is refused when it is added, and adding
  to the list while locked is saved as a held change that counts from tomorrow (`startsCounting` in
  the result; `planUnlockEdit`, see `rewards.md`, "Unlocks"). Reads go through `settledUnlocks`. A
  category rename rewrites the lists that name it, held ones included, in the replica too. **The code is the phone's in both directions**: nothing the server returns
  carries it and no tool writes it, so asking Claude is not a way round a lock the person set.
- **Logged as `subject: 'reward'`**, a record only like a stack's. A reward, claim or goal has no
  task to revert; a bounty edit carries the task revert; a miss has its own `missed` action ("Marked
  missed") that is reverted like a completion, since "Reopen" is its real inverse.

### Every task it creates has a category

A task the model files with no category lands in no section on Today, and a free-text name that
matches nothing makes a section nobody created. So `taskPatch` refuses both for a new top-level
task: the category has to be one of the person's (matched ignoring case and saved as they spell
it), the project's own default, or one a title rule supplies. A new category is allowed only when
asked for in so many words (`newCategory: true`), and is created inside the write that uses it.
`quick_add` does not go through `taskPatch`, so it asks the same question of the task a line would
create (`categoryForDraft`, which also counts the new-task default) and sends a line with no answer
back as a problem row. The settings that file things under a name (`groceryUseUpTaskCategory`,
`leftoverUseUpTaskCategory`, `newTaskDefaults.category`) are checked the same way, and `rewardListProjectId` against the real
projects, before anything is stored.
`list_categories` is what the model chooses from, with a few open tasks per category so it can
judge what belongs where. A checklist item is exempt: it has no section of its own.

**The one other exception is a task sent to the Inbox on purpose** (`create_task`'s `inbox`), for
something the person wants to file and date themselves, such as a step a PR left for them. It is
all or nothing: `inbox` refuses every field that files a task (`INBOX_FILING_FIELDS` in
`tools.ts`), and the replica builds the row with none of a new task's own filing (no title rules,
no new-task default category, priority or time of day), then refuses it unless `isInboxTask`
agrees. A task that is half filed would land on some list other than the one asked for.

### The task kinds it can set, and the two it can only read about

`update_task` takes `timed`, `rotation`, `healthTarget` and `supply` beside the older `chain` and
`target` (`create_task` takes none of them; see the core shape above), translated in `mcp/src/taskFields.ts` by the rules the editor applies at kind
switch (`bakedFields`). Four things are not obvious from the code:

- **A task is one kind.** A call that would leave it two (a timer on a chain) is refused, naming the
  one to clear with `null`. Only checked when the call sets one of the new kinds, so the older
  chain-and-target pair is unchanged.
- **No subtask stretches, no readings.** A countdown on a subtask is a share of its parent's, and the
  parent's total has exactly two writers (`docs/arch/timed-tasks.md`), so this refuses rather than be a
  third. A health target is configuration only: a Node process cannot reach HealthKit, so the result
  never says whether it was reached.
- **Gates and penalties are read-only.** `get_task` reports `gatesApps` and `penalty`; nothing here sets
  them, because both block apps on the phone and an agent should not do that on a task nobody looked at.
  `create_template` does not take `gatesApps` either, for the same reason. A task's `medication` is
  writable: it only makes a completion record a dose, which is the app's own log and which `reopen_task`
  takes back with the completion.
- **The rest of the editor's fields are writable too**: the people a task is about (`personIds`, checked
  against the person's own people), a link, phone, email and location, `vacationPause`, and a deadline or
  reminder placed by rule (`deadlineRule`, `reminderRule`, in the shape `get_task` reads them). The date a
  rule lands on is worked out in `settleDateRules` the way the editor works it out on save, whenever the rule
  is written or the date it counts from moves. A `reminderTime` written here also records the zone offset it
  was set under (`reminderUtcOffsetMinutes`), as the editor does, so the phone can keep it on the wall clock
  after a flight.
- **`taskFields.ts` copies the supply limits instead of importing them.** `supply.ts` reaches the
  settings store, and this module has to load before the SQLite shim is installed.
  `supply.test.ts` pins the copies to the app's.

### Deleting, skipping, reordering, and a task's dates

These are the task writes that are not a field edit (`mcp/src/taskTools.ts`). Each goes through a core
the store also calls, lifted out for the purpose, so the tap and the tool cannot drift: `skipPatch`
(`taskSkip.ts`) for `skip_occurrence`, `datesAnchorStep` and `datesReconcile` (`taskDates.ts`) for
`set_task_dates`, `duplicateRows` (`taskDuplicate.ts`) for `duplicate_task`, and `slotUpdates` for a
project's order in `reorder` (kind `tasks`).

- **A delete keeps what it took.** `delete_task` used to be left out because a deleted row cannot be
  restored and the model is the one deciding what goes. It is in now, for the person who asks, and the
  ledger entry carries the row and its checklist (`deletedTaskRevert`), so Activity can put them back
  (`restoreDeletedTask` in `agentRevert.ts`, the same shape as a deleted grocery item). The primer still
  steers the model to `archive_task` unless the person asked for a delete.
- **A task the app wrote is refused.** Deleting a generated task in the app also writes its source's
  "never" (`writeGeneratedOptOut`), on rows in other stores this server cannot load. Without that the
  phone's next reconcile would put the task straight back, so the tool says to delete it in the app or
  archive it.
- **A set of dates records each row it adds or drops.** The anchor is an edit, an added date is a created
  row and a dropped one is a delete with its snapshot, so undoing the call in Activity undoes all of it.
- **A reorder names one list** (a project's open steps, a task's checklist, or the Pinned block). The
  rows named go first and the rest keep their order. A project's steps swap the slots they hold, since
  `sortOrder` is one space shared with every loose task on Today.

### Writes have their own token

`MCP_WRITE_TOKEN`, separate from `MCP_AUTH_TOKEN`. The write token buys both scopes so one
credential suffices; the read token never buys writing, which is the whole point of there being
two. Unset means the server is read-only, by the same default-to-refusal rule as the rest of
`auth.ts`.

The scoping is per request rather than per handler, which the architecture made easy: the transport
is stateless, so `buildMcpServer` already runs once per request with that request's scope known. A
read-scoped caller does not see the write tools in `tools/list` at all, so there is nothing for a
model to attempt and be refused.

### The privacy consequence, stated plainly

CLAUDE.md says there is no backend and every piece of user data lives on device. **A hosted MCP
server ends that**, and it is the largest thing this feature changes. A replica on a machine with
a public URL is a second complete copy of everything: every task, every note, every person, every
grocery item, on hardware that answers to the internet. The app's existing network story ("no key,
no traffic", plus `productLookupEnabled` for the one call that needs no key) does not extend to
cover it, and nothing about being the user's own box makes the copy not exist.

This is a decision the user has made knowingly and it does not need relitigating. What it does need
is to stay visible: it belongs in the Settings copy that turns sync-to-a-replica on, in whatever
ships to the App Store as a privacy label, and in this file. Do not let it become a footnote in a
PR body.

**The log tools sharpen it rather than sitting alongside it.** A copy of somebody's tasks is one
thing; a copy that also holds every symptom they have recorded, every dose they have taken and
every meal they have eaten is health data in the sense a privacy label means it, and a hosted
replica puts all of it on a machine with a public address. The read surface is one bearer token
for everything, which is adequate for a laptop and is not adequate for that.

### The pantry: the same row rules, and what stays on the phone

`list_pantry`, `get_pantry_item`, `pantry_review`, `use_up_recipes`, `update_pantry_item`,
`update_pantry_box`, `add_to_pantry`, `answer_pantry_review`, `log_leftover`, `update_leftover`,
`split_leftover` and `delete_leftover` (`mcp/src/pantryTools.ts`, over the `Replica` methods of the
same names). `docs/arch/groceries.md`
has the rules; two decisions are specific to the server.

- **Every pantry write is `src/utils/pantryWrite.ts`, shared with the stores.** `useGroceryStore`
  cannot load in Node, and each of its pantry actions was a row transform fused to a `set()`, an
  undo and a use-up reconcile. The transform is lifted out the way `planGroceryAdd` was, and
  `setOnHandUntil`, `markOutOfMany`, `setFrozen`, `setOpened`, `answerPantryReview`, the box actions,
  `freezePortion`, `addToPantry` and the leftover store's freeze, finish, reopen, re-dating
  (`leftoverStoredAtRow`) and split (`leftoverSplitDraft`) all call it. A pantry rule fixed in one
  place is fixed for the phone and the server.
- **A use-up task is not written here, but one is taken away.** Writing one goes through the task
  store, which is unreachable from Node, so a change that would spawn or re-date one leaves it to the
  phone's catch-up pass (`reconcileAllUseUpTasks`), which converges from the rows. That pass only
  visits a container that is still live, though, so it never removes the task of one that was
  finished, frozen or deleted: the phone drops that in the same step (`dropLeftoverTask`), and the
  server does too (`dropGeneratedRow`, no opt-out written). `update_pantry_item`'s `useUpTask` sets
  the item's own flag, which the pass then honors.
- **Reads are the app's readers.** `list_pantry` is `kitchenInventory` (so a row appears only when
  `probablyHaveReason` vouches for it), `pantry_review` is `buildPantryReviewDeck`, `use_up_recipes`
  is `useUpRecipes` over `useUpEntries`. `get_pantry_item` reports `unknown` where the app has no
  opinion, never `out`: a null reason is ignorance. There are no quantities, for the reason
  `KitchenScreen` gives for not keeping any.
- **A review answer is the person's.** The tool descriptions say not to answer a card on their
  behalf, since the review exists to replace a guess with a claim.
- **Left in the app on purpose:** a leftover's link to the recipe and plan entry it came from, the meal-log offer that eating one raises, a scanned or receipt batch
  (`addManyToPantry`), the disposal follow-up question, and Siri's mark-as-used-up.
- **Logged as `subject: 'pantry'`, and undoable by snapshot.** The ledger's usual revert is one flat
  record of changed fields, and a pantry write touches an item, its boxes (a frozen portion made or
  deleted) and the home list (running low joins it). So the entry stores the item's pantry fields,
  its boxes and whether it was on the list, before and after (`agentPantryRevert.ts`), and Activity
  offers an undo only while the item still matches the "after" snapshot, the rule every other undo
  follows. The store side is `useGroceryStore.restorePantry` and `useLeftoverStore.restoreLeftover`.
  A leftover the agent logged or split off is removable while it is open, like a log entry, and a
  rename, weight or nutrition panel is in the leftover snapshot (`LEFTOVER_REVERT_FIELDS`); a new catalog row
  from `add_to_pantry` stays in the catalog and loses only its "Got it", as removing an item from the
  list does.

### The catalog: edits, delete with a snapshot, separate lists and receipts

`grocery_setup`, `get_grocery_item`, `match_receipt`, `catalog_audit`, `list_brands` and the writes `update_grocery_item`, `update_grocery_items`,
`save_grocery_box`, `rename_brand`, `save_store`, `delete_grocery_item`, `create_grocery_list`, `update_grocery_list`,
`delete_grocery_list`, `finish_grocery_trip` and `import_receipt` (`mcp/src/groceryTools.ts`), with a `list`
argument on the list tools. The row rules are `src/utils/groceryItemWrite.ts` (price, boxes, rename, store and
substitute links, list names, aliases, finishing a trip), shared with `useGroceryStore` the way `pantryWrite.ts`
is. Decisions specific to the server:

- **A delete is undoable because the ledger carries what the app does not.** `dbDeleteGroceryItem` cascades to
  the item's list entries, store links, substitutes (both directions), boxes and receipt names, and the app
  keeps no snapshot, which is the whole reason it has no undo. The entry stores a `DeletedItemSnapshot`
  (`deletedItemSnapshot`) plus the remembered aisle for the name, and `useGroceryStore.restoreDeletedItem` puts
  all of it back, offered only while neither the id nor the name is back in the catalog
  (`agentCatalogRevert.ts`). It does not touch what the app itself leaves dangling (a supply task, a food-log
  row naming the item); a "Use up" task for it is dropped by the phone's catch-up pass.
- **An edit is undoable only when it touched the item's own fields** (`CATALOG_REVERT_FIELDS`) and the
  remembered aisle for its name, written back by `restoreCatalogItem`. A rename moves keys in other tables, and
  store links, substitutes and boxes are other rows, so those are recorded in Activity and not undoable.
- **An aisle must be one that exists.** Aisles are the person's walk order, so filing an item under a name
  nobody made is refused with the list (`grocery_setup`). Making one is its own deliberate call,
  `save_aisle`, whose description asks for the person's word.
- **A receipt is read by Claude.** The server cannot see an image and the phone's reader (on-device OCR, or the
  person's own API key) is not available here, so `match_receipt` takes the lines Claude extracted and runs
  `matchReceiptLines` (remembered store names, then exact, likely, weak), and `import_receipt` does what the scan
  flow writes: for shopping each line is joined to the list if needed, checked off and the trip finished
  (`planFinishShopping` then `dbFinishGroceryShopping`); for the pantry it is `acquiredRow` + "Got it" and a
  price, with no purchase recorded. The printed text is remembered as that store's name only for a line that
  named an existing item, as the app does for a row the person confirmed. Finishing records everything checked
  off on the list, including items checked off before the receipt, exactly as the finish sheet does.
- **A separate list records almost nothing when finished.** No purchase count, price, store link or use-by day
  (`docs/arch/groceries.md`, "An away trip records nothing"); `planFinishShopping` zeroes them and the result says so.
- **Not written here:** the use-up task and the supply restock a finished trip also triggers in the app (both go
  through the task store; the phone catches up).
- **The catalog's structure is the aisle editor's and the store sheet's own rules.** `save_aisle` adds,
  renames (every item, the remembered filings, the non-food set and each store's aisles follow), deletes
  (its items move to Other) and marks non-food; `reorder` with kind `aisles` sets the walk order through the same
  `normalizeAisleOrder` and hidden-default tombstones. `update_store` deletes a store (its links, prices and
  receipt names go with it, and a trip there ends) or sets its aisles, its own walk order and whether it is
  suggested. These are records in Activity, not undoable from there: each rewrites rows across the catalog.
- **A merge is `planMergeItems` (`src/utils/groceryMerge.ts`)**, lifted out of the store's `mergeItems` so the
  two write the same rows: history summed, boxes folded by key, store links and price histories combined,
  substitutes retargeted, receipt names, list entries, recipe lines (`remapIngredientKeyIn`), supply tasks and
  food-log references moved, and the remembered aisle renamed. Its use-up task is device work the phone
  reconciles. It cannot be undone from Activity, which the tool says before it is confirmed.
- **The list's own verbs** are the app's: `add_ingredients_to_list` is `addFromPlan` over the rows the two
  add-to-list sheets build (`plannedIngredientsForRecipe` or `collectPlannedIngredients`, then
  `classifyPlanned` against the list), adding the rows those sheets tick by default and listing the rest for
  the person to ask for by name. `add_choice_to_list` and `settle_choice` are the either/or's add, resolve and
  clear; `swap_for_substitute` is the swap; `clear_grocery_list` is Clear list (items with nothing recorded
  are deleted, as there); `set_shopping_trip` writes the trip's three settings (the reminder is device work).
  A nutrition panel is `source: 'manual'` when read off a label and `'estimated'` when it is the model's own,
  and keeps the `portions` the row already had. A write may also send `portions`, merged by label (the same
  label replaces, others stay, including ones the person weighed); a recipe counts a line in tablespoons or
  cloves only when such a portion exists, which is why a panel without one leaves those lines uncounted.
  `get_grocery_item` returns the panel and its portions, so a write can be checked against what it replaces.
  **`set_nutrition_panel` takes a list of entries, so a recipe's worth is one preview and one
  approval** rather than a prompt per ingredient (every write tool is guarded by the preview/confirm flow, so
  a batch has to be one tool to be one approval). All or none: every panel is built and every item found
  before the first write, so a bad figure in the thirtieth entry writes nothing. An item missing from the
  catalog is refused unless its entry says `create`, which adds a bare row through `createCatalogItem`:
  `planAddToPantry`'s row with the "got it" stamp taken back off, so it is on no list and asserts nothing
  about the kitchen. That is deliberately not `add_to_pantry`, which does assert it.
- **Logged as `subject: 'catalog'`.** Writes to a separate list are recorded there too, never as a `grocery`
  entry, because that subject's undo acts on the list at home.

### Correcting and deleting a log entry

`update_` and `delete_` for food, mood and medication entries exist because a log written from a
conversation is otherwise uncorrectable: a wrong figure or a doubled dose stayed until somebody
opened the app. Three rules:

- **An entry is never re-dated in place.** `dayKey` is stamped with the instant, as in the app.
  `move_food_entry` is the app's `moveEntry`: the row is deleted and the same food written again at
  the new instant, with a new id. Mood and medication reuse the stores' own `updateLog`, which
  already refuses re-dating.
- **Food figures are restated only on an estimated entry.** A measured one (a scan, a database
  food) is re-measured against its own panel in the app, and a restated quantity there would
  disagree with the figures beside it. A rename or a slot change is always fine.
- **An entry already written to Apple Health is refused for figure edits, a move and delete.** The
  server cannot reach HealthKit, so removing the row would strand the sample in somebody's medical
  record, the case `docs/arch/health-data.md` is arranged around. The refusal says to do it in the
  app. Water is refused for a move or a copy too, since it is one entry a day that `log_water` steps.

A mood check-in cannot be edited down to nothing (delete it), and a dose recorded by completing a
task does not reopen the task: `reopen_task` takes both back.

`log_recipe` is the app's own dish logging: `dishFiguresFor` (shared with `refresh_dish_entry`, so
the two cannot read a recipe differently) builds the `DishFigures`, `weighedHelping` scales them
to the grams on the plate against the recipe's cooked weight, `mealHelping` to servings, and the
entry keeps its `recipeId` and is `source: 'estimated'`. It exists because `duplicate_food_entry`
refuses a dish (`remeasureEntry`: a dish is rebuilt from its recipe), so "another helping of the
beans at a new weight" had no tool. It refuses rather than guesses: no cooked weight, more than the
dish weighs, an either/or pair with no answer, too few known ingredients. `list_food_log`'s `query`
filters by name only so an entry can be found without reading a range; the totals then cover just
the matches, and `filteredBy` says so.

`duplicate_food_entry` is the app's `duplicateEntry` (a new meal, not tied to the planned one the
original was), and saved meals (`list_saved_meals`, `save_meal_from_entries`, `log_saved_meal`,
`delete_saved_meal`) write the rows `useSavedMealsStore` writes, a logged one being each food built
through `buildFoodLogEntry`. A saved meal logs each food that points at a catalog item, product or
recipe as it measures now (`currentSavedMeal`, `savedMealFigures.ts`), the same function the app's
`logMeal` and its sheets call, and `list_saved_meals` shows those figures, marking a food that keeps
the ones it was saved with (`figures: "as saved"`). `save_meal` builds a meal from foods rather than
entries (or replaces a meal's foods): it measures each catalog item or recipe through that same
function, so a food it saves is one the meal can log, and refuses an amount that can't be measured.
`choice` on a food makes it one option of an either/or (`SavedMealItem.choice`), and `log_saved_meal`
takes `picks` (a choice's name to the option's label) and refuses without one, never defaulting
(`picksFromLabels`, `docs/arch/health-data.md`). `extra` on a catalog food is added on top every time it is measured (`SavedMealItem.extra`), for what
it is made up with, since a water-only line would log as a second water entry for the day. Every new food row is flagged `healthWritePending`, as `log_food`'s is.
`set_nutrition_targets` goes through the settings store's own setters and checks each figure against
the Settings stepper's range (`NUTRITION_TARGET_RANGES`); `list_food_log` returns the targets. The
tool says to set only figures the person gives, since the app ships with none and never suggests
one. Its Activity entry is titled "Food log targets", not by the figures.

**A measured entry's amount is changed by re-measuring, never by restating figures.**
`update_food_entry`'s `grams` (or `quantity` on a measured entry) and `duplicate_food_entry`'s
`grams`/`quantity` run `remeasureEntry` (`src/utils/foodLog.ts`), which is the arithmetic the food
log sheet's Edit runs: `foodLogEntryEdit` decides whether the app would reopen the entry, the panel
is the linked item's or product's (the replica reads the catalog) or else the one the entry kept
(`keptDatabasePanel`), and `scalePanelToAmount` measures the new amount against that panel, not
against the stored helping, so a round trip loses nothing to rounding. All of it is pure, so it runs
here unchanged. What the server cannot do is the half that needs HealthKit: the app's `reviseEntry`
retracts and rewrites the Health samples, so an update is still refused once an entry is in Health,
while a copy is a new row and is not. A dish, an estimate and an entry whose record is gone are
refused with the reason, as the app offers no re-measure for them. The preview's line names the
amount and the calories before and after, which is the check on the new figure.

### Changing the meal plan

`update_meal` moves a planned meal (another day or slot), swaps what it is (another recipe, or a
typed title), renames a typed one, sets a recipe's scale, answers its either/or questions by group
and option name (`recipeChoiceGroups` and `applyChoice`, one answer at a time since an answer can
open or close a question), uses something else for this one cooking (`replacements`, below), and sets
the per-meal answers for its shopping task, thaw task and log offer. A swap is the row the app's Replace writes (`replacedMealEntry`, lifted out of
`bulkReplaceItem`), so the head count carries the way it does there. A leftover night is not swapped
here, since the replace also reconciles its container's use-up task. Whether a meal gets a cook task
stays on the phone: the app writes or removes that task as the answer changes, which is task-store
work. `plan_meal` takes a `leftoverId` for a leftover night, titled by its container as the fridge
drag titles one, and takes a planned recipe off Up next as the app's `planMeal` does. `delete_meal` takes a meal off. These write only the entry row: the slot's task and
the calendar event are device work that catches up on the phone. A meal already marked cooked is not
removable here, since it is history behind the cooking stats.

`replacements` on `update_meal` is `MealPlanEntry.recipeOverrides`, by name: each names a line or a
used recipe of the meal's recipe (at any depth; `in` names the recipe when two share a name) and what
this meal uses instead, as an ingredient is printed, or null to leave it out. The list replaces the
meal's earlier one and `[]` goes back to the recipe as written, so a swap is one call and its undo is
another. The recipe is never edited, and nothing is copied when a meal or week is copied. Shopping,
cost, nutrition and cooking all follow it because they read the meal through `entryResolution`; a
hand-built resolution would drop it, which `noBareEntryResolution.test.ts` forbids in `src/` and
`mcp/src/`. Like a pick, it is not undoable from Activity, and `list_meal_plan` states it as plain
sentences in `replacements`. The app has its own editor for the same list (`MealOverrideSheet`), so
an agent's write and a person's land in one field.

`picks` on `update_meal` is `MealPlanEntry.itemPicks`: `{ use: "Vegan butter" }` names the item this cooking used, from a pair set as "either one" (`update_grocery_item`'s `addSubstitutes[].either`, `docs/arch/groceries.md`), and naming the other item of the pair changes the answer. One answer covers every recipe in the meal. `list_meal_plan` shows each pair under `items` with `used` null until it is answered, and nutrition, shopping and the pantry wait for it rather than guess. `set_meal_cooked` marks nothing opened for an unanswered pair and says so in `unanswered`, and `refresh_dish_entry` refuses an entry that never recorded an answer for a pair its recipe names.

`set_meal_cooked` is the plan's checkbox, with the parts a Node process can do. Marking a meal cooked
stamps it, counts the cooking on the recipe (`useRecipeStore.markCooked`), opens the packets it used
(`cookedConsumption` and `cookOpenedIds`, lifted out of the meal plan store, with the same "only what
the app already thinks you have" restraint) dated by `openedAtForCook`, and completes every remaining
step of the meal's task through the server's own completion core. What the phone raises after a
cooking (the recap asking what got used up, the leftovers question, the log offer) are sheets, and
the tool says they were not asked. The other direction clears the stamp and reopens the step that
finished the meal; the recipe's count and the opened packets stay, the app's rules. The phone does
not re-tick a meal's task when a cooked meal arrives by sync, which is why the server completes it
here rather than leaving it to catch up. The same pairing runs the other way: completing the last
step of a meal's task here, or marking it done by somebody else, marks the meal cooked, as
`completeTask` does on the phone, and `reopen_task` on that step points at `set_meal_cooked`. A
missed step cooked nothing, and neither does a "Log dinner" task, so `reopen_task` puts those back itself.

`set_meal_skipped` is the meal strip's Skip and Not skipped (`MealSkip`, a row per day and meal
under `spawnSeed.mealSkip`'s derived id, so a skip made here and on the phone is one row). It writes
the db directly rather than through `useMealSkipStore`, which holds only the last week while an agent
can name any day. `list_meal_plan` returns the range's skips as `skipped`. Its ledger line is
`edited` with no `recordId`, since a `created` meal with one reads as a planned meal the Activity
screen can remove.

`save_meal_as_recipe` is the meal sheet's "Save as recipe" (the recipe already called that, else a
new empty one). `add_to_week_pool`, `place_pool_meal` and `delete_pool_meal` are the weekly pool (`WeekPoolEntry`, a meal chosen for a week with no day), which `list_meal_plan` returns as `pool`; placing one writes the planned meal through `planMeal` and deletes the pool row, as the app does in one undo step. `copy_meals` is the plan's three copies (`weekCopyDrafts`, `slotCopyDrafts`,
`mealCopyDraft`): a whole week only into a week with nothing planned, one slot only into a week
without it (`slotsToCopy`), one meal onto other days skipping a day that already has it. Weeks are
named by any day in them and start on the person's `weekStartsOn`. Each copied meal is its own
Activity entry, so each can be taken back.

### People: who someone is, never how the friendship stands

`create_person` and `update_person` write identity and contact details (name, nickname, kind, notes,
what to ask about, birthday, phone, fax, email, link, location as free text), and the person's own
filing: the group they are listed under, whether they are archived, and whether the app writes a
birthday or a birthday-gift task for them (both opt-outs only ever quiet the app). `docs/arch/people.md`
is why the list stops there: **no cadence and no nudge opt-in.** Declaring a rhythm for someone is the
user's own small act, and an agent doing it for them is the "make you declare a cadence" failure the
doc opens with; a new person starts with none, as in the app (`blankPerson`). A birthday is checked
as a real month and day (29 Feb is allowed) with an optional year, and the year is never turned into
an age. Groups, archive and order used to be left out with cadence; they are organizing a list, not a
judgement about anyone, so they are in (`save_person_group`, `reorder` with kind `people`), and the tool text still
says the order is the person's to choose.

What is written about someone (`PersonNote`: a gift idea or any other note, optionally
about a day) is `add_person_note`, `update_person_note` and `delete_person_note`, through
`usePersonNoteStore`. `get_person` returns each with its id, and each history entry with its task id, so
a wrong one can be put right with the task tools. The Activity entry for a note is titled by the person,
never by the note's text, for the reason a mood entry is titled by kind. `delete_person` is the app's
delete (their notes go with them; tasks naming them stay), and its entry carries the person and their
notes (`deletedPersonRevert`) so Activity can restore both. History is still `add_person_history`.

### Changing and deleting a recipe

`update_recipe` changes scalar fields and replaces `ingredients`, `steps`, `components` and
`prepTasks` as whole lists, using the same line parsing as `create_recipe` (so a line the app cannot
read is counted, not silently kept). A step whose text is unchanged keeps its id, so its timer, its
note and the cook questions filed under it (`CookQuestion.stepId`) survive an edit to the steps
around it. The wider fields (vote, Up next, author, page, yield, prep time, leftover keep days, a
serving range) go through the recipe store's own setters, and `create_recipe` takes all of them too.
Each is checked first against the range the editor allows (a step timer within `stepTimers.ts`'
bounds, a prep task within `PREP_OFFSET_MIN`..`MAX`), and a component that would make a cycle is
refused through `wouldCreateRecipeCycle`. An author on a recipe in a cookbook is refused: the book's
author is mirrored onto it, and the store's `setAuthor` unlinks the book on a change, so
`update_cookbook` is the way to say it.

**`patch_recipe` is the tool for a small edit, and `update_recipe` is the wrong one for it.** Replacing
a whole list means resending every line (a typo in a line nobody meant to touch is a silent
rewrite). `patch_recipe` takes an ordered list
of ops against 1-based positions (the order `get_recipe` lists), applies each to the recipe as the
earlier ones left it, and lands all of them or none (the transaction rolls back and the store is
re-read). Three rules keep an agent from editing the wrong line: `expect` is a snippet the target must
contain, so a number read from an older copy is refused; a position out of range is refused rather
than clamped; and an inserted ingredient that would be a duplicate is refused rather than dropped.
Edits are made in place, so an untouched line keeps its id. `update_recipe` keeps a line's row when
the rewrite still wants it (matched on `ingredientDedupeKey`: name, heading, prep and purpose, so a
changed amount is still the same line), because that id is what a planned meal's pick
(`MealPlanEntry.recipeChoices`), a step's `onlyWhen` and a one-off replacement point at; a rewrite
that gave every line a new one silently dropped them all. A step's option is addressed by name (`onlyWith`), never by id, since ids are not exposed.

`cookbook` on an edit moves the recipe (`linkCookbook`, which clears a page that belonged to the old
book). A book is found by title ignoring case and author, since the store's `ensureCookbook` keys on
both and would make a second copy of a book that has an author. The recipe store's `renameRecipe`
and `deleteRecipe` both end in the meal plan store, which a Node process cannot load, so the replica
makes their writes itself: the renamed row, and the captured title on each meal planned from it.
Everything that can refuse (a name clash in the destination book, a bad value) is checked before the
first write, and the writes are one transaction. `delete_recipe` leaves planned meals as the app does
(title kept, link gone) and reports how many; their Today tasks and events catch up on the phone.

Cookbooks are `list_cookbooks`, `update_cookbook`, `merge_cookbooks` (the store's own, which
re-mirror every recipe in the book) and `delete_cookbook` (which unlinks its recipes, keeping the
source mirrored onto them). `reorder` with kind `up_next` orders the shelf and `log_cook_time`
records a cook timed on the person's own clock, the timer's `applyMeasuredCookTime`.

### Calendar events: a request the phone answers

The server cannot reach EventKit, so `request_calendar_event` does not write an event. It writes a
synced `calendar_requests` row (`CalendarRequest`), and the phone answers it: on launch and after
every sync that applied rows, `drainCalendarRequests` (`src/utils/calendarRequestDrain.ts`) writes
each pending request with `saveEventDirect` and stamps `written` or `failed` back onto the row, which
is how `list_calendar_requests` reads the outcome. The rules are in `src/utils/calendarRequests.ts`.

- **Exactly one device writes them, and that is a synced setting.** An iCloud calendar shows an event
  on every device signed in to it, so two devices answering one request would put it there twice.
  `calendarRequestDeviceId` names the writer (a `dbGetDeviceId` id). Picking a calendar in Settings ›
  Calendar › Add Claude's events to makes this device the writer, which switches the previous one off
  by overwriting the key rather than by anybody remembering to. The calendar itself,
  `calendarRequestCalendarId`, is device-local like every other EventKit id. A device-local on/off
  switch was the first sketch and was dropped for this reason.
- **No writer, no request.** The tool refuses rather than queueing something nothing will ever
  write, and `get_overview` reports `features.calendarRequests` so an agent knows before asking.
- **It never asks for calendar access.** Nobody tapped anything, so without access a request stays
  pending until access is given. Demo mode leaves requests untouched for the real database.
- **A request already over when it arrives fails rather than writing into the past**, with a reason
  on the row, so a phone that didn't sync for a week doesn't fill last week with events.
- **It edits and deletes only the events it wrote.** `change_calendar_event` is a second kind of
  request (`action: 'update' | 'delete'`, with `targetRequestId` naming the `written` create it is
  about), and the phone finds the event through `requestEventMatch`: the id `saveEventDirect` gave
  back, else the calendar server's id. An event the person made is never in reach, because nothing
  else carries a request id; the "never deletes a time block" rule in `calendarSync.ts` still holds
  for every event the app did not write for Claude. An event that has gone (deleted by hand, or its
  calendar removed) fails the change with `CALENDAR_CHANGE_NO_EVENT_REASON` rather than recreating it,
  and the update goes through `updateEventDirect`, so the fields the change leaves out survive
  (`rewriteEvent`). A change row also carries the event's epoch start and end, so a phone on a build
  that predates the column reads it as a create already over and fails it instead of writing a
  second copy. A moved start keeps the event's length unless an end is named.
- **`cancel_calendar_request` works only while a request is pending**; once written, the event is
  changed or deleted with `change_calendar_event`.
- **The Activity entry is the agent's request** (subject `event`), written here and synced like the
  rest of the ledger. Its "Don't add" button cancels the request while it is still pending
  (`agentRecordPlan`), and says why not once it isn't. The phone's write adds no second entry: the row's status is the record of what
  became of it. Answered requests are purged after 30 days by the writing device.
- **The race it accepts:** a cancel and the phone's write can cross in sync, and last writer wins on
  the row. The phone re-reads each row just before writing, which makes the window one sync wide.

#### Suggestions: the same rows, waiting for a tap

The Inbox's "Suggested by Claude" cards (`AgentSuggestionCards`, rules in `src/utils/agentSuggestions.ts`)
are `calendar_requests` rows in a fifth status, `proposed`. They share the table because a second one
would have meant a second sync registration, backup entry, replica, ledger path and undo for the same
shape of thing: an agent's request that the phone answers. Two things use the status:

- **Ask before adding** (`calendarRequestAsksFirst`, synced so the replica reads it). On, a new event
  request or change starts `proposed` instead of `pending`. Nothing in the drain acts on `proposed`,
  so approving is only moving the row to `pending` and the writer drains it as it always did; Skip is
  `cancelled`. It is turned on the first time a device is chosen to write, and left off for a writer
  that existed before the switch, so nothing changes under anyone.
- **Task suggestions** (`propose_task_device_action`, `kind: 'task_deadline' | 'task_alarm'` (and `new_alarm` below), with
  `taskId` and a `payload`). These are the two device effects on a task an agent can't write over MCP
  (`deadlineOnCalendar`, an alarm `reminderKind`, both in `taskFieldCoverage`'s not-exposed list). They
  are **always** a card, never queued, because the effect is the phone's. The tap applies them on
  whichever device it happens on, through `updateTask` with the patch the task editor writes for the
  same fields (`planTaskSuggestion`), so it needs no writer device and the task change syncs like any
  edit. A deadline with no deadline calendar picked on that device opens the editor's calendar sheet
  first. An alarm falls back to a plain notification where AlarmKit is missing, and the card already
  says "Reminder" instead of "Alarm" there. A time block is deliberately not offered: it can only be
  made through the system event sheet, which has to be the person's.

- **New alarms** (`propose_alarm`, kind `new_alarm`, no `taskId`; the payload carries the alarm and
  optionally a saved focus session). Alarms and saved focus sessions are device-only
  (`docs/arch/focus-sessions.md`, "Starting one from an alarm"), so the server can't read or link
  them: it can only propose a new alarm whole. The tap makes both on the phone that was tapped
  (`applyNewAlarmSuggestion`), through the stores the alarm editor writes, and reuses a saved
  session the person already has under that name rather than making a second. It fails with its
  reason where AlarmKit is missing, since an alarm that can't ring is not what was asked for. It
  never expires by its time (a time of day, not a moment), only by the month's wait.

A task kind's start and end sit at the epoch, like a change row's, so a build that predates the kinds
expires one instead of writing an event. A proposal for a moment that has gone (an event already over,
an alarm time passed, or a month unanswered) is not shown and is failed by the next drain on a writer
device. `cancel_calendar_request` takes a proposal back, and the Activity entry's undo does too.

### Settings: an allowlist, through the store's own setters

`get_settings` also lists `savedLinks`, the links saved as chips in the Link picker (`src/utils/savedLinks.ts`),
read-only, and `get_task` names a task's link by it (`contact.linkName`).

`get_settings` and `update_settings` (`mcp/src/settingsTools.ts`) read and change the preferences
in `mcp/src/settingsSpec.ts`, and nothing else. `SETTINGS_SPEC` is an allowlist for the reason
`SYNCED_SETTING_KEYS` is one: a change only reaches the phone if the key syncs, and only a choice
the person makes in Settings belongs on it. Device-local settings (calendars, the app lock, the API
key, the theme, notification schedules) and state (per-day marks, handled-event records) are not
in it, and the read says so. Each entry names its Settings group, says what it does in the app's
words, and checks the value before anything is written. A batch is checked whole first, against a
copy of the store whose setters do nothing, so one bad value refuses the call rather than leaving
half of it applied; then every write goes through the store's own setter, which clamps the way the
Settings stepper does, and a value the app stored differently from what was asked is named in the
result. The entry in Activity is a record (subject `automation`) listing what changed, from and to.

`healthTodayShown` ("Show Health readings on Today"), `limitsTodayShown` and `goalsTodayShown` are on the list too:
plain switches for what the Biostats card at the top of Today draws. They replaced
`healthCategory` and `limitsTodayCategory`, which named a category the rows filed under, so a
write no longer needs to create or check one. The Biostats card is opened from a chip on Today.

Adding these found that most generators' "File them under" categories and their own parameters
(lead days, time segments, thresholds) were missing from `SYNCED_SETTING_KEYS`, so they never
left the device they were set on, and `set_automation`'s `category` never reached the phone at
all. They are on the list now. `nutritionTargets` syncs with the health record
(`HEALTH_SYNC_SETTING_KEYS`), since a calorie target says something about a body.

`set_medication_limit` and `set_medication_supply` are the page's Limit and Left fields (`useMedicationStore.setLimit`/`setSupply`). A limit is the person's own (`docs/arch/mood-log.md`), so the tool descriptions say it is set only from figures they gave, and the notify switch is left alone because turning it on needs the phone's notification permission. `add_medication`, `delete_medication` (only with no doses, as in the app) and `set_medication_profile` are the app's Add medication and the page's How you take it and Usual amounts (`useMedicationStore.addMedication`/`setAsNeeded`/`setUsualDose`), plus `setStrength` for what one capsule holds and `setSchedule` for the days it is taken on (`medicationSchedule.ts`; `list_medication_logs` reports `schedule` and `scheduleStatus`); a task completed through the replica records the usual amount when it names none, the same `useUsualDose` rule as the phone; a medicine added by name lives in `medication_registered`, so the replica's name lookups union it with the logged names. A task taking several medicines together is `medication.also` on `update_task` (`Task.medicationExtras`; `get_task` reports it as `onCompletion.alsoLogsMedication`). `archive_medication` is the medicines list's own archive (`medication_archived`, which already
synced with the health record), and `rename_mood_tag` renames a context tag across every mood
entry that carries it, through the mood store's own `renameContextTag`, as the Mood screen does. `rename_medication` is the medication page's Rename (`useMedicationStore.renameMedication`, rules in `docs/arch/mood-log.md`), with the tasks and templates that record the medicine rewritten through `db` as the rest of the replica writes; naming an existing medicine combines the two. Gates and penalties stay read-only: they decide what the phone blocks, and that is the
person's to set on the phone.

`set_symptom_details` sets a symptom's start date, see-a-doctor-by day and note (`useSettingsStore.setSymptomDetail`, rules in `docs/arch/mood-log.md`). The symptom has to be in a check-in already, and the log's spelling is used; each field left out is kept and `null` clears one. `resolvedOn` is the day it went away and stops the reminders. `list_mood_logs` returns the stored `symptomDetails` next to the entries. The details travel with the health logs and are one setting holding every symptom, so with "Include health logs" off on the phone the tool refuses: the copy here may be an old one, and saving would replace the phone's.

**Every tool that saves one of `HEALTH_SYNC_SETTING_KEYS` refuses the same way** (`refuseHeldBackSetting` in `mcp/src/logSync.ts`): the medicine tools that write the list, its limits, supplies, schedules or supplement figures, `set_nutrition_targets`, and `update_settings` for any key on that list. Each is one setting saved whole, so changing one medicine's limit over an old copy would replace all of them on the phone. A new tool that writes one calls it first. Recording a dose saves a row, not a setting, so it works either way; what it also does in the app, bringing an archived medicine back or keeping a medicine listed after its last dose is deleted, is left out while the settings are held back (`setDosesChangeLists`).

### Copy flags: temporary dev tooling

A way to mark on-screen copy as needing a manual pass and have Claude fix it. In the app, Settings › About › Flag copy turns on a session-only mode in which a long-press on any text opens a card (`FlagCopyHost`) that files a `CopyFlag`: the rendered string, the route it was on and a note. The long-press is attached by the global `Text` patch in `src/theme/AppFont.tsx`, only while the mode is on, so taps behave as usual otherwise. Flagged text is underlined while the mode is on.

The flag is an ordinary synced row (`copy_flags`), so `list_copy_flags` reads it and `resolve_copy_flag` closes it from here. This server cannot give a file and line: the image holds a snapshot of `src/components` and `src/screens` that deploys do not refresh (`deploy-mcp.yml` leaves them out of its paths, since the server never loads them), so a line number from here would be wrong after most copy edits, and `@babel/core`, which the inventory parses with, is a devDependency the image omits. Each flag instead carries a `find` command, `npm run copy -- --grep` over the longest stretch of its text with no digit (a number on screen is a `${…}` in the source), to run in the checkout where the edit is made. Resolving goes through the db layer, like `resolveCalendarRequest`, and is not recorded in Activity, since a flag is dev state and not the person's data.

**Remove before real users.** Delete `copy_flags` (`database.ts`, `syncTracking.ts`, `BACKUP_TABLES`), `CopyFlag`, `useCopyFlagStore` (and its line in `useTaskStore`'s fan-out), `copyFlagMode.ts`, `FlagCopyHost` (and its mount in `App.tsx`), the `withCopyFlagging` hook in `AppFont.tsx`, the About row and its `settingsIndex` entry, `copyFlagTools.ts` and the two tools with their annotations and replica methods, and this section.

### Content audits

Checklists Claude works through by reading recipes, templates and grocery items, for what needs judgment and no lint can decide ("is every ingredient used in a step?"). `lint_recipes`, `template_library_check` and `catalog_audit` keep the mechanical checks; an audit's checks are the rest. The definitions are `AUDITS` in `mcp/src/contentAudits.ts`, each check with a version.

**What's remembered is per item and per check, not per run**: which version of a check passed which content (a hash of what the checks read), when and by whom. An item added or edited since, or a check whose version went up, is due again, and a run can stop after any batch. A recipe is hashed without what changes with use (times cooked, last cooked, vote, Up next), and a grocery item by its name, aisle, quantity and note only, so cooking or buying doesn't make it due. `record_audit` refuses an item whose hash no longer matches the batch, so a finding never lands on content Claude didn't read.

**The records are the server's own, not the person's data**: their own SQLite file (`AUDIT_STORE_PATH`, beside `confirm.db`), never the replica, so nothing syncs to the phone or appears in Activity. That is why `record_audit` and `close_audit_findings` sit outside the confirm guard: a preview would show nothing, and a second approval for bookkeeping on every batch would teach the person to approve without reading. Both are still write-scoped. Fixing what an audit found goes through the item's own write tool (`patch_recipe`, `update_template`, `update_grocery_item`), previewed like any other. Findings are listed by `audit_findings` and have no flag in the app; a recipe has no field one could set.

The same design runs in Franki's MCP (fdsimms/flashcards, `server/mcp/franki_mcp/audits.py`), where a note's finding is flagged on the card.

### Focus sessions, milestones and the vacation switch

Three areas had no MCP read or write, and the shape of each answer follows from what syncs:

- **Focus sessions are history only, and that is the sync model working.** `focus_history` reads
  `focus_session_log`, the finished sessions Stats reads (`focusStats.ts`: the summary, how
  stretches ran against their plan, which is null below `MIN_ACCURACY_SAMPLES` and said rather than
  hidden, and how many offered breaks were taken), with each step's task named through the replica.
  The session in flight is `focus_sessions`, which `docs/arch/focus-sessions.md` keeps out of sync on
  purpose (a cursor two devices could fight over), so no replica ever holds it: nothing here can say
  what the person is working through now, or start, pause or advance a session, and the result's
  `liveSession` says so in words the model can repeat.
- **The error log exists because a replica cannot read a console.** `list_errors` reads `error_log`,
  rows the phone writes through `logError` (`src/utils/errorLog.ts`) when it catches a failure it
  doesn't recognize (`describeAIError`'s fallthrough, which names its caller through a `source`) and
  syncs like any other table. A failure that repeats is one row there with `times` and `firstAt`: `errorKey`
  (`src/utils/errorKey.ts`) blanks the addresses and ids that differ between copies, and the phone keeps
  only the newest 10 of one failure by the same key, so a failure at every launch can't push the rest out.
  What goes in is the error's name, a message trimmed to 300
  characters and the top six stack lines, never a request body, and an API key in a message is
  blanked. It is capped at 100 rows and 30 days, is excluded from backups, and demo mode writes
  nothing. A new catch site that wants to be readable here passes its `source` to
  `describeImportError`/`describeAIError`, or calls `logError` directly.
- **Timings are measured in the server and read back through a tool, because a model cannot read
  stderr.** `recent_timings` (`timings.ts`) returns the last 200 calls: total, the sync wait
  before a read, the push wait after a write, and the rest (the handler). Every handler is wrapped
  where `server.tool` registers it, and `withFresh`/`withWrite` report their waits through
  `noteWait`, so a new tool is timed with no change of its own. Kept in `TIMINGS_STORE_PATH`, since every deploy
  restarts the server and an in-memory log was empty most times anyone asked. Tool names and times only.
  `MCP_LOG_TIMING=1` also prints each call's phases to stderr.
- **Storage is counts here and the file size only on the phone.** `storage_report`
  (`storageTools.ts`) reads the replica's own `dbStorageStats` and the task counts. The phone's
  database size (free pages included) and its recipe photos never sync, so an agent gets this
  replica's per-area sizes, labelled as such, and is pointed at Settings › Data & reset ›
  Storage for the real figure. It is read-only: compacting and the retention window are the
  person's calls on the phone, and `dbReclaimFreePages` runs at launch once they've compacted.
- **Milestones go through `useMilestoneStore`'s own actions** (`milestoneTools.ts`), which is
  loadable here because it imports only the db layer. A blank label is refused as the sheet refuses
  it, and a date is anchored at noon as `MilestoneSheet` anchors a picked day, because the row's
  date is the split point every before/after read is built on. The Activity entry is titled by kind
  ("Milestone"), never by its label, for the reason a mood entry is: "Started sertraline" is health
  content, and the Activity list is about the app. Each milestone is its own split and the tools
  never pair a start with a later stop; the contrast itself is `mood_insights`' to report.
- **Experiments go through `useExperimentStore`'s own actions** (`experimentTools.ts`), with the
  refusal checked first through `experimentRefusal`, the function the store and the sheet use, so
  a blank name or an end before the start comes back as a message rather than a null. The read is
  the app's own `experimentResult`, so `list_experiments` says what the phone's experiment page
  says, under the same gates, with the unpicked symptoms apart and every milestone or experiment
  in the same days named. Titled by kind ("Experiment") in Activity, for the milestone's reason.
  A planned one (`add_experiment` with `planned: true`, or `plan_experiment`, which also makes the
  task that starts it) is listed apart under `planned` and read as nothing. `start_experiment`
  goes through `useExperimentStore.startExperiment` and, unless told not to, checks off the open
  tasks whose `experimentId` names it, as tapping Start on their row does; a start day in the
  future is refused, since a day that has not happened has nothing to anchor a baseline to.
  `experimentId` is a core task field (create_task, update_task, project steps), checked against
  the experiments the replica holds. Experiments reach the server only with health logs on, so
  an `experimentId` can name one the server cannot see: the task then reads `deleted: true`.
  `photoAngles` (what the person photographs for it) is read and set through the same actions; the
  photos are device-only files the server never receives (`docs/arch/mood-log.md`, "Experiment photos").
- **Cookware goes through `useCookwareStore`'s own actions** (`cookwareTools.ts`), so a blank name
  or a weight at or below zero is refused as the sheet refuses it. It is a convenience for typing a
  dish's weight and nothing points at it: `cookedWeightG` and a leftover's weight are the food
  alone, so an agent told a weight with the pot on subtracts the saved pot itself and never writes
  the gross figure. A piece's type (`type`, with `typeChosen` saying whether a person picked it) is
  the chosen one or, when none is, what `cookwareTypeOf` reads from the name; `type: null` on an
  update goes back to the name. Names are not unique (two devices can each add "Dutch oven" offline), and the
  Activity entry is a record only, titled by the item's name.
- **Workouts go through `useWorkoutStore`'s own actions** (`workoutTools.ts`), loadable here
  because the store reaches the task store only when a live session is finished, which an agent
  never does, and leaves the rest timer to `WorkoutModeHost` on the phone. `save_routine` and
  `delete_routine` write plans: an exercise id the catalog doesn't know is refused by name, a
  superset is given as `supersetWithPrevious` and keyed by `joinPrevious`, the editor's own rule,
  and a progression is the person's choice of how loads move on, which only ever becomes a proposal.
  `save_gym` and `delete_gym` write a gym through `useGymStore` (`addGym`/`updateGym`, which refuse a
  blank or taken name): its equipment, address text and, per exercise, a note (an empty string
  clearing it), a bar and a load step in kg (null clearing either). `isDefault` sets or clears the default gym (the `defaultGymId` setting, which a workout starts at before the phone's position says otherwise), and `list_workouts` marks it. A gym's pin is deliberately not writable here, since it comes from the phone's
  position; `list_workouts` reports only `hasLocation`. The Activity entry is a record only.
  `save_program` and `delete_program` write the plan above routines: a rotation of routine ids
  (refused by name when one is unknown), a scheme, a cycle length and training maxes in kg, through
  `addProgram`/`updateProgram`, which file the rotation's routines under the program the way the
  editor does. Where a program is (its week and next routine) is never written: `list_workouts` and
  `next_workout` derive it with the app's own `programProgress`. Which program counts when none is
  named is the phone's `currentProgram` (the `currentProgramId` setting, or the only one in use):
  `list_workouts` marks it `isCurrent`, `save_program`'s `isCurrent` sets or clears it, and
  `next_workout` with several programs and none current asks for a `programId` rather than guessing.
  `next_workout` is one read for the
  whole next workout rather than an `exercise_history` per exercise, since "what do I lift on
  Thursday" is about every exercise at once: it runs `proposeNext` against the person's plates and
  unit (`workoutLoads`), returns the proposed sets in kg beside the phone's own words for them, and
  says that a proposal is the person's to accept. `log_workout` writes a workout the person describes, after the fact, finished
  and with every set done, through `addFinishedSession`; it refuses one with no sets, one that
  starts in the future, one that ends before it starts, and one starting in the same minute as a
  workout already logged (naming that one, so a retried call can't log it twice), and it never
  completes a task, since a record of a workout is not the person ticking the task off.
  `create_exercise` makes a custom exercise through `addExercise` for one the library lacks, so
  such a workout isn't a dead end; the tool asks the agent to search and ask first.
  `update_exercise` corrects one through `updateExercise`: a custom exercise in full, a built-in
  only in the person's words for it and its archived flag (the movement is the library's, refused
  by name rather than silently dropped), and archiving rather than deleting, as on the phone. `update_workout` and
  `delete_workout` refuse the session in progress on the phone, which only the person ends.
  `scale_workout_weights` is the one-call form of the same correction across many workouts (a pair
  total stored as one dumbbell, or the wrong unit): it multiplies the named exercises' weights over a
  range, skips the session in progress, and rewrites sets carrying every field over. It is one
  Activity entry and one preview line for the whole range (`replaceWorkoutSets`), with the factor, the
  days and an example, since the confirm repeats the lines and a year of workouts would be a hundred. `update_workout`'s `exercises` rebuilds sets from only the fields it
  exposes, so an exercise already in the workout keeps its superset and a set already there keeps its
  time (`setsKeepingWhatTheInputCannotSay`), and a field the call leaves out keeps the set's value
  (null clears it), the chain-step rule: resending sets to fix one weight used to erase each set's
  note and RPE and turn a warm-up into a working set. A bare day for `startedAt` keeps the workout's
  time of day. Each
  write is recorded in Activity, a routine under its name and a workout titled by kind
  ("Workout"), never by what was lifted, the mood entry's reason. Weights are kilograms on the wire.
  Like every write they preview first, and the line names what differs from what is there: a routine's
  or program's plan in History's own words, a gym's equipment by name, a workout's old and new
  figures, and the default gym or current program a save takes over. A save that would change nothing
  makes no entry, so its preview says so.
  A task can name a template to run later with `templateId` (`create_task`, `update_task`; `get_task`
  reads it back as `template`, or `deleted: true` when it is gone). Use it when a template's questions
  can't be answered yet (a packing list before the trip is decided): the person answers them on the
  phone from the row's "Run <name>" button, and running it checks the task off. The replica refuses
  an id that isn't a template. A task names its routine with `workoutRoutineId`, or a program with `workoutProgramId` (never
  both: naming one clears the other, naming both is refused), which `create_task` and `update_task`
  write and `get_task` reads back as `workout` (a program's with the routine it would start now),
  and the replica refuses a routine or program that isn't there. With Include health logs off the
  replica has no sessions, so a program reads as on its first routine and history-based proposals
  are missing; `next_workout` says so.
  A routine keeps versions (`routineVersions.ts`, docs/arch/workouts.md "Routine and program
  history"). `save_routine` passes `version: 'auto'` and `source: 'agent'`: an agent can't be asked
  the editor's "new version or update this one" question, so it amends the current version until a
  workout has been finished on it and starts a new one after, and History says the agent wrote it.
  `routine_history` and `program_history` read the versions with the app's own `routineHistory`,
  `programHistory` and the two diff summaries. `restore_routine_version`, `copy_routine_version`,
  `merge_routines` and `restore_program_version` are the store's own actions (`restoreRoutineVersion`,
  `copyRoutineVersion`, `mergeRoutines`, `restoreProgramVersion`), taking a version by the number
  the history tools give. A restore is always a new version, so nothing an agent does rewrites
  History, and each is recorded in Activity. A merge deletes the copy and is recorded only: it can't
  be undone from Activity, like a delete.
  `exercise_history` is the one read that computes: it hands one exercise's sets to the app's own
  `analyzeExercise` (`src/utils/workoutRecords.ts`) and reports the records, the trend of the
  estimated 1RM and the last session, so Claude and the phone's exercise page cannot disagree about
  what a record is. The replica's only addition for it is `workoutExerciseSets`. The estimated 1RM
  is labelled estimated in the field names and a note, in kilograms, because it is a calculation and
  never a lift; nothing it returns is relative to a body weight. Like `list_workouts` it reads sets,
  so it is empty without Include health logs and says that an empty history is not evidence.
  The phone's separate, estimated bodyweight volume (`docs/arch/workouts.md`, "Bodyweight volume, as
  built") is fed by two fields the server may write only when the person gives the figure:
  `bodyweightKg` on `log_workout`/`update_workout` (the phone stamps its own on a workout it
  starts) and `bodyweightFraction` on `create_exercise`/`update_exercise` (allowed on a built-in).
  `list_workouts` and `list_exercises` read them back, and the workouts guide says never to guess
  either or to present that volume as weight lifted.
- **The vacation switch is the settings store's own setter**, so what `set_vacation_mode` does is
  what the Settings toggle does. The rule every off-path shares, that the protected streaks are
  forgiven first or a paused daily habit reads as broken the moment the pause lifts, was lifted out
  of `useTaskStore.forgivVacationStreaks` into `vacationStreaks.ts`, because the store imports
  `useFocusStore` and so `expo-notifications`, which the server cannot load; the store and the
  server now call one function. Weekly targets are scaled to the days that weren't vacation on
  the same path (`planVacationEndQuotas` in `src/utils/quotaRollover.ts`, lifted out of the store's
  `rolloverQuotas` for the same reason); the server writes the rows it returns and the phone
  schedules their reminders once they sync. What the mode hides is counted by `isHiddenForVacation`, never
  re-derived. `vacationDrivenBy` is left alone on the way off: `checkAwayVacation` reads "mode off
  while a trip still names it" as the person declining that trip, and clearing it from here would
  make the trip arm the mode again tomorrow. `get_overview`'s `vacation` carries the same state
  (since, until, the driving trip, what it hides). `from` plans one instead, writing
  `vacationScheduledStart` as Settings' Start date row does (that day's start), so the phone's
  `checkScheduledVacation` switches the mode on when it next opens on or after that day; while one
  is planned `vacation.planned` reports it and `on: false` cancels it.

### The health logs have their own switch, and iCloud never gets them

Decided, and built. `HEALTH_SYNC_TABLES` (`src/db/syncTracking.ts`) names the mood, medication and
food logs, the workout sessions and their sets (`docs/arch/workouts.md`), plus the milestones and
experiments read against the mood log ("started sertraline" is a common one), and
`HEALTH_SYNC_SETTING_KEYS` adds the settings that say as much: `medication_archived`, a list of
medicine names, `symptomDetails` and `pinnedSymptoms`, which name symptoms, and a body's own figures. A
transport can withhold tables (`SyncTransport.withhold`, applied by `withholdChanges` in
`syncEngine.ts`), and two transports do:

- **The sync server withholds them unless "Include health logs" is on.** Off by default and per
  device, like the server address. So the replica, and so Claude, has no health logs until somebody
  has said yes to that specifically, separately from saying yes to a hosted copy of their tasks. The
  log tools say so in their descriptions, so an empty result is not read as "nothing logged".
  `list_workouts` is the same, with one split: routines and programs are plans, not records, so
  they arrive either way and the tool reports them beside an empty history.
- **Journal entries and dreams have a switch of their own, "Include journal and
  dreams"** (`JOURNAL_SYNC_TABLES`, `syncServerJournal`), off by default and
  per device, with its own resend mark. The server is what an agent reads, and
  being happy for Claude to see a food log is not being happy for it to read a
  diary, so the journal is not part of the health switch.
- **The server is told which way both switches point.** The switches stay on the device (synced,
  one phone could start sending another's journal), but each device writes a report of them,
  `syncServerSharing:<deviceId>` (`SERVER_SHARING_KEY_PREFIX`, `reportServerSharing`), on every
  change and once at launch. iCloud withholds the prefix, so only the server gets it. Without it the
  replica could see only what had arrived, and with a switch off and older entries still here, a
  short history read as the whole of one: an agent concluded the person barely journals when the
  switch had simply been turned off. `logSync.ts` folds the reports into `on`, `off`, `mixed` (one
  device sends, another doesn't) or `unknown` (a phone too old to report), `get_overview` returns
  it as `logSync`, and every log tool adds a `syncNote` while its switch is off. The cost is that
  the server learns a journal exists, which the person agreed to when this was added.
- **iCloud always withholds them.** App Review guideline 5.1.3(ii) says an app "may not store
  personal health information in iCloud". It sits among the HealthKit rules and may not reach a mood
  log somebody typed, but the strict reading costs only cross-device sync of these three logs for
  somebody with no server, and the loose one risks the app. Records already pushed to CloudKit by an
  earlier build stay there: the CloudKit store holds mixed payloads, and pushing deletions to clear
  them would delete the logs on every other device.

**Deletions still go to the sync server** (`SyncWithholding.sendsDeletions`, set by
`serverTransport` only). Entries sent while a switch was on stay on the server after it is turned
off, and with their deletions held back too, deleting one on the phone left the server's copy for
good, where an agent could still read it. A deletion is the table, the row's id (a day for
`screen_time_days`) and the time, never anything the row held, so with a switch off the server can
still learn that some entry was deleted, and when. A withheld setting's deletion stays held. What was
deleted while the switch was off before this was built goes with the next full resend
(`settleServerSnapshot`), for as long as its tombstone is kept. The payload an entry came in stays
in the store until it is pruned, or until the person removes the whole group (below).

**What was already sent can be taken back off the server** (`ServerLogsRemoveRow`, under each
switch while it is off and the server says it holds something). `mcp/src/privateLogs.ts` deletes the
group's rows from the replica, takes them out of every stored payload, drops the write previews that
may quote one, and overwrites the text in the files. The rules it can't break:

- **It leaves no tombstone.** A deletion that travelled would delete the entries on every phone, so
  the trigger's records go in the same transaction. `privateLogs.test.ts` syncs a real phone database
  with it to hold that.
- **It refuses while another device sends the group**, going by the sharing reports, since that
  device would put it straight back. A device that hasn't synced for `SHARING_DEVICE_DAYS` (14) no
  longer counts: its report outlives it, and a phone that was replaced never turns its own off.
- **It deletes only what the person was told about.** The phone syncs, asks for the rows
  (`/sync/logs/check`), and counts the ones only the server has, which the confirmation states. The
  removal carries a token for exactly those rows and is refused when they have changed.
- **It runs alone** (`SyncGate.exclusive`), and a payload keeps its position, so no cursor moves.
- **Turning the switch back on sends the whole group** (`markNothingSent`), on every device that asks
  the server what it holds, not only the one that removed it.

Fly's own daily volume snapshots still hold the old file until they expire (5 days by default), which
the confirmation says.

Withholding is a refusal, not a deferral: the push cursor moves past a withheld row like any other.
That is what makes turning the switch on a deliberate act rather than a free one. Turning it off
records where the server's cursor stood (`markHealthLogsWithheld`), and the first sync after it is
turned back on rewinds to there, or to the very start if the logs were never sent
(`settleHealthLogResend`). The rewind runs inside the sync lock rather than from the switch, because
a run already pushing writes its own `until` over the cursor when it lands and would undo a rewind
made while it was in flight. Resending rows the server already has is a no-op under the tie rule.

Recipe photos don't go to the server at all (`sendsImages: false`; `docs/arch/recipes.md` has the
reasoning), and the store's pull reads no further than its size budget (`takeWithinBudget`): a
page of photos read whole first was over a gigabyte, and hung the first deployment.

Pushes only. A health row arriving *from* a transport is still applied, so a peer on an older build
does no harm, and the replica's own medication dose (written by `complete_task`) still reaches the
phone that asked for it.

What is deliberately not withheld: a task's `medication_name` (a task titled "Take sertraline" says
the same thing whatever column is withheld), and `saved_meals` (logging shortcuts, not a record of
what was eaten).

### What the privacy label has to say

A draft, from Apple's guidance as read on 2026-10-02. The quotes below came through a page
summarizer: check them against the live pages before entering anything in App Store Connect, and
re-read the guidance if this is acted on much later. The app ships no privacy manifest today
(`app.json` carries none).

**Apple's test for "collect" is whether the developer can get at the data.** From
https://developer.apple.com/app-store/app-privacy-details/: "'Collect' refers to transmitting data
off the device in a way that allows you and/or your third-party partners to access it for a period
longer than what is necessary to service the transmitted request in real time", where third-party
partners are "analytics tools, advertising networks, third-party SDKs, or other external vendors
whose code you've added to your app". Apple says nothing anywhere about a server the user runs.

Taking each destination in turn:

| Destination | Collected? | Why |
|---|---|---|
| Sync server | **No** | The box, the address and the token are the user's. The developer receives nothing and runs nothing, and nothing reports back. That fails both halves of the test above. |
| iCloud | **No** | A private CloudKit database the developer cannot read. The same page: "You are not responsible for disclosing data collected by Apple." |
| Barcode lookups | **No** | Public product databases asked what a barcode is. No user data travels, only the barcode. |
| Recipe page fetch | **No** | A request for a page the user pasted, served in real time. |
| Anthropic, on the user's own key | **Unclear** | Anthropic keeps requests past real time and is arguably an external vendor, but no code of theirs is bundled and the developer has no account there and no access. |

**Decided: declare the Anthropic row, and nothing else.** Where a row is ambiguous, the honest
declaration beats the narrow one. So the label is one entry,
**Other User Content** (task titles and notes, tag and category names, and the other text an AI
feature sends), purpose **App Functionality**, **linked to the user** (it travels on their own
Anthropic account) and **not used for tracking**. A privacy manifest should carry the matching
`NSPrivacyCollectedDataTypes` entry so the two agree.

If the sync server ever became one the developer ran for people, every answer above flips. It would
then be **Health** ("any other user provided health or medical data", the three logs, only when
included), **Contacts** (the people records, which are other people's details, not the user's own
**Contact Info**), **Other User Content** and **Purchase History**, all linked to the user and none
used for tracking, with matching `NSPrivacyCollectedDataTypes` entries in a privacy manifest.

Two obligations apply whatever the label says:

- **5.1.2(i):** "You must clearly disclose where personal data will be shared with third parties,
  including with third-party AI, and obtain explicit permission before doing so." The AI section in
  Settings states what each call sends, and nothing is sent until the user pastes their own key and
  leaves a feature on. That is the app's case for explicit permission.
- **5.1.1(i):** the privacy policy must "Identify what data, if any, the app/service collects… and
  all uses of that data". It should describe all five destinations in the table, including the ones
  the label leaves out.

## Locked projects are not hidden from Claude

A project locked with Face ID (`docs/arch/app-lock.md`) is a screen guard on one
device, kept in a device-local setting that never syncs. The replica never
sees it, so Claude's tools read and write a locked project's tasks as usual.
The journal lock is the same.

## Editing a follow-up task over MCP

A follow-up task is added by a repeating task's rule, and the next one starts from that rule's draft, not from the row. In the app an edit asks "this task or this and future tasks". `get_task` shows `addedByFollowUp` (with `ruleLive`), `update_task` takes `futureFollowUps` for the second answer, and the replica writes the changed fields into the rule through the same `followUpDraftAfterEdit` the store uses. The rule is a row of its own, so it gets its own Activity entry and revert. The replica never wrote a generator's estimate back (that write is in the store), so there is no `futureFollowUps` for rule-written tasks.

## Ask Claude: the app as the connector's client

The app has a chat of its own (`src/utils/askClaudeChat.ts`, `AskClaudeSheet`), so the person can
ask for a change without going to the Claude app. It reuses this server whole rather than running
any tool on the phone: each message goes to the Messages API with the MCP connector pointed at
`<sync server>/mcp` and the write token, and Anthropic's backend calls the tools. Three things make
that fit the rules above rather than bend them:

- **The person confirms, never the model.** The request switches `confirm_change` off in the
  toolset, so Claude can only preview. The sheet shows `willDo` with Confirm and Cancel, and a
  Confirm is the phone calling `confirm_change` here directly (plain JSON-RPC `tools/call`; the
  transport is stateless, so no `initialize` first). A token is not tied to the session that issued
  it, which is what lets the phone spend one the connector was handed.
- **`confirm_change` returns the Activity batch it made** (`batchId`, added by `withBatchId` in
  `confirmWrites.ts`). The sheet's Undo runs `revertBatch` on that batch, the path Activity's "Undo
  all" takes, after a sync has brought the batch to the phone.
- **Cost is the tool list.** About 250 tools are around 130K tokens of definitions, so the request
  defers them all behind tool search and loads only a few reads up front
  (`ASK_CLAUDE_LOADED_TOOLS`). A tool whose description grows makes every deferred search result
  that loads it dearer, not every request.

