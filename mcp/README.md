# todo-mcp

An MCP server over a replica of the app's database. It syncs, it writes behind its own token, and
it is deployed behind OAuth (`DEPLOY.md`). The design and the
reasoning are in [`docs/arch/mcp-server.md`](../docs/arch/mcp-server.md); read that first, this
file is only how to run it.

## Running it

To run it in the cloud instead of on a laptop, see [`DEPLOY.md`](DEPLOY.md) (Fly.io).

```bash
cd mcp
npm install
TODO_DB_PATH=./todo.db \
  MCP_AUTH_TOKEN=$(openssl rand -hex 32) \
  SYNC_STORE_PATH=./payloads.db \
  SYNC_AUTH_TOKEN=$(openssl rand -hex 32) \
  SYNC_URL=http://localhost:8787 \
  SYNC_TOKEN=<the same SYNC_AUTH_TOKEN> \
  npm start
```

It listens on `:8787` (`PORT` to change it) and serves two things: Streamable HTTP at `POST /mcp`
for Claude, and the payload store at `/sync/push` and `/sync/pull` for your devices. One process,
two tokens, because they answer to different callers and must not share a secret.

| Variable | What it is |
|---|---|
| `TODO_DB_PATH` | The replica. Created empty if absent, then filled by the first sync. |
| `MCP_AUTH_TOKEN` | Claude's bearer token, read-only. Unset means every MCP request is refused. |
| `MCP_WRITE_TOKEN` | A second token that also permits writing. Unset means the server is read-only, and a read-scoped caller never even sees the write tools. |
| `MCP_LOG_TIMING` | Set to `1` to log, per tool call, how long it waited on the sync and how long the handler ran (stderr). |
| `SYNC_STORE_PATH` | Where payloads are kept. Unset means the store is not mounted at all. |
| `SYNC_AUTH_TOKEN` | Your devices' bearer token, for `/sync/*`. |
| `SYNC_URL`, `SYNC_TOKEN` | Where the *replica itself* syncs to. Usually this same server. |

Then in the app: Settings → Data & reset → Sync, put the server's address in **Sync server** and
the `SYNC_AUTH_TOKEN` in **Sync server token**. Both are needed; either alone does nothing. iCloud
sync is unaffected and keeps running alongside.

That also removes the old chore of copying a `todo.db` off a device by hand. Point the server at a
path that does not exist yet and the first sync fills it.

It runs straight off the TypeScript through `tsx` and is not bundled: the shim has to be in Node's
module cache before the db layer loads. The Dockerfile does run esbuild once over `src/server.ts`
with the output thrown away, so a file that will not parse fails the image build instead of
crash-looping the machine.

**`MCP_AUTH_TOKEN` is not optional.** With it unset the server starts and refuses every request,
which is deliberate: the alternative default is a server that serves an entire task history to
anyone who asks. The shared secrets are for Claude Code and curl; the Claude chat signs in with
OAuth instead, which is on when `MCP_OAUTH_PASSWORD` (16+ characters) and `PUBLIC_URL` are set
(`OAUTH_STORE_PATH` keeps its connections across restarts; `CONFIRM_STORE_PATH` keeps write previews across them, and `TIMINGS_STORE_PATH` the timings `recent_timings` reads). See `src/oauth.ts` and DEPLOY.md.

## Tools

Read-only except those marked **Write**, which need `MCP_WRITE_TOKEN`.

The server sends the model a short primer on connect (MCP `instructions`, in `src/instructions.ts`, under
the 4,096 characters Claude Code keeps), has a guide for each area (`src/areaGuides.ts`), and annotates every tool as read-only or not (`src/toolAnnotations.ts`), so the Claude apps can run
reads without asking. A new tool needs a line in that table; `toolAnnotations.test.ts` fails
without one.

Seven prompts (`src/prompts.ts`) appear as slash commands in the Claude apps: `weekly_review`,
`inbox_zero`, `plan_my_day`, `plan_my_week`, `clean_up_project`, `unstick_tasks` and `how_do_i`.

Every write previews first. `preview_change` (read-only, so it needs no approval) takes a write
tool's name and arguments, changes nothing and returns `willDo` and a `confirmToken`. The write
happens only when `confirm_change` is called with that token and `willDo` repeated exactly, so the
approval prompt shows what will happen (`src/confirmWrites.ts`). The arguments aren't sent again:
the server kept them with the token. Calling a write tool directly previews too, but asks for
approval like a write, and no tool takes an `apply` argument.

Every write shows in the app's Activity screen under "Claude", and a task write can be undone
there while the task is still how Claude left it (`src/agentLedger.ts`).

It answers in the phone's time zone, which the app syncs as a setting. `TZ` in the environment is
only the fallback until the first sync.

| Tool | What it answers |
|---|---|
| `get_overview` | Where an agent starts: the person's time zone and logical today, counts per list, categories, tags, projects, what is switched off, and whether health logs arrive. |
| `get_agenda` | The coming days: each day's tasks, repeats expected that day, estimated minutes, what is carried over, and deadlines that will not fit. |
| `completion_history` | What got done over a range, with a summary by day, weekday, hour, category, project and tag. Missed occurrences are counted separately. |
| `review_tasks` | Overdue tasks, stale Inbox and Unscheduled items, likely duplicates, quiet projects, tasks pushed to a later day three or more times and the most-missed repeats. Lists, does not judge. |
| `app_help` | The matching Settings rows (with the path to each) and release notes, for explaining a feature in the app's own words. |
| `get_dundundun_skill` | The guides: what an area's fields mean and what never to do there (tasks and schedules, projects and trips, kitchen and recipes, workouts, coins and rewards, app help and setup), and the longer routines step by step (meal plan to grocery list, recipe import, receipt to pantry, food and mood logging). Also served as `skill://dundundun/<name>/SKILL.md` resources. |
| `unused_features` | Features the person's own data suggests they would benefit from and are not using (many tasks and no estimates, saved recipes and no planned meals, people and no birthdays), with what was seen, what the feature does and the Settings path. Declined ones are silenced by an agent note naming the id. Pass `since` (a date) for "what is new that I have not tried": only checks with a recorded ship date, newest first. |
| `habit_patterns` | Each habit's streak, pace, how often done or missed, and when it actually gets done; how timed work compares with estimates. |
| `mood_insights` | The Mood screen's findings, held to its minimum-days rules, with those rules stated. Includes mood on the days a workout was finished against the other days since the first one (absent when Workouts is off or workout history does not reach the server), and mood on days phone use reached 4 and 2 hours (`byScreenTime`, absent until the phone sends its screen time). |
| `focus_history` | Finished focus sessions over a range, as the Stats screen reads them: minutes worked and rested, how stretches ran against their plan (once there are enough), breaks taken, and each session's steps. History only: a session in progress stays on the phone. |
| `list_errors` | Unexpected failures the phone recorded (AI requests, imports, file and photo picks), newest first, one row per failure with how often it repeated: where each was caught, the error name, a trimmed message and the top of its stack. For working out why a feature failed. Read-only. |
| `recent_timings` | How long recent tool calls took, split into the wait on the sync before a read, the wait on the push after a write, and the handler itself, with the average and slowest per tool. For working out why calls feel slow. The last 200 calls, kept across restarts. Read-only. |
| `storage_report` | How much task data is stored: open and completed task counts (with the oldest completion), the completed-task retention window, and the largest areas of this server's copy by size. The phone's own file size doesn't sync, so it points to Settings › Data & reset › Storage for the exact figure. Read-only. |
| `list_copy_flags` | Lines of on-screen copy the person flagged in the app as needing a manual pass (temporary dev tooling), with the text, screen, their note and a `find` command (`npm run copy -- --grep …`) to run in the source checkout, which lists the matching strings with file and line. |
| `list_cookware` | The pots, pans, lids and tubs the person has weighed empty, each with its empty weight in grams and the type it is listed under. |
| `list_milestones` | The days something changed that the person marked on the mood log, each with its date. Empty unless health logs reach the server. |
| `list_experiments` | Changes the person is trying for a set stretch of days, each with its days, its progress, and mood and symptoms during it against the same number of days before, under the app's minimum-days rules. Empty unless health logs reach the server. Planned ones come back apart, as `planned`. A symptom rated 0 to 10 on the check-in slider adds `daysRated` and `averageRating`; `firstCheckInOnly` reads each day from its earliest check-in with a mood. |
| `list_journal_entries` | Journal entries, dreams and notes over a range of days, optionally one kind, a tag or a person, each with its word count, tags and people. Empty unless journal sync reaches the server. |
| `search_journal_entries` | Journal entries and dreams containing every word of a query, across everything written unless a range is given. At most 50, newest first. |
| `log_journal_entry` / `update_journal_entry` / `delete_journal_entry` | **Write.** A journal entry, a dream or a note, in the person's words, with tags and people only when they named them. An entry's day is fixed once written. |
| `resolve_copy_flag` | **Write.** Closes a copy flag once the copy has been changed in the source, with what it became. |
| `add_milestone` / `update_milestone` / `delete_milestone` | **Write.** A milestone by label and day; the day is anchored at noon as the app's sheet does. |
| `add_experiment` / `update_experiment` / `delete_experiment` | **Write.** An experiment by name, first and last day (or a length), the symptoms it watches, what is expected, and `startedAt`, the time on its first day it really began (entries logged earlier that day count as neither before nor during). `planned: true` leaves it with no dates, compared with nothing, until `start_experiment`. Deleting one leaves the mood log untouched. |
| `start_experiment` / `stop_experiment` | **Write.** Start a planned experiment today or on an earlier day (its baseline counts back from the real start), with its planned length, another length, or no end. Also checks off the open tasks whose row starts it. `stop_experiment` ends a started one, which an open-ended one needs. |
| `plan_experiment` | **Write.** A planned experiment and the task that starts it (`experimentId`, "Start <label>" on its row), in one step. |
| `add_cookware` / `update_cookware` / `delete_cookware` | **Write.** A pot, pan, lid or tub and what it weighs empty. A recipe's `cookedWeightG` stays the food alone, so these never rewrite a recipe. |
| `list_fasts` | The fast running now and the recent ones that ended, each with its goal and how long it ran. Part of the health record. |
| `list_exercises` | The exercise library the app ships merged with the person's own exercises and their notes on built-in ones, each with its kind, equipment, muscles, a one-line cue any other names the person gave it and, for a dumbbell exercise, how many dumbbells it is held in (a weight is always one dumbbell's). Filters by a query (which also matches those other names), a muscle or equipment. |
| `list_workouts` | Workouts logged over a day range with their sets (weights in kg), plus the routines and programs. Workout history is a health log, so it arrives only with Include health logs on; routines and programs arrive either way. |
| `routine_history` | A routine's versions, newest first: each one's plan, when it was in use, how many workouts were done on it, and what it changed from the one before. Read-only; `restore_routine_version`, `copy_routine_version` and `merge_routines` act on it. Workout counts need Include health logs. |
| `program_history` | A program's versions, newest first: each block's rotation (with the routine versions it started and ended on), length, scheme, workouts done in it and what it changed. Workout counts need Include health logs. |
| `restore_routine_version` / `restore_program_version` | **Write.** Make an older version current again, saved as the newest version so History is never rewritten. A program's restore leaves out a routine deleted since and keeps the training maxes. |
| `copy_routine_version` | **Write.** A routine of its own from one version of another, named "{routine} (version N)". |
| `merge_routines` | **Write.** Fold a copy made by hand into the routine it copied, as its earlier history: versions, workouts (each keeping its version), program slots and open tasks move over, and the copy is deleted. Refused while a workout from it is in progress. |
| `exercise_history` | One exercise's personal records (estimated 1RM, heaviest weight, best set at each rep count, most volume in a session), the trend of its estimated 1RM (a calculation from sets of 10 reps or fewer, labelled estimated, kg), and the last session's sets. Computed by the app's own record rules, so it agrees with the phone. Empty without Include health logs. |
| `create_exercise` / `update_exercise` (`parts`) | **Write.** `kind: 'complex'` takes ordered `parts` (exercise id plus planned figures); `log_workout` logs a complex's round with `parts` per set. |
| `save_routine` / `delete_routine` | **Write.** A workout routine: its exercises in order, each with planned sets, rest, a superset with the one before, a warm-up ramp, an alternate exercise (offered first when the gym can't do it) and a progression choice (which workout mode turns into a suggested load the person accepts), the group it is listed under, and whether it is archived. |
| `save_routine_group` / `delete_routine_group` | **Write.** A heading on the Routines tab: make an empty one, rename one (on its routines too, joining a group that has the new name), or delete one (its routines stay, in no group). `list_workouts` lists `routineGroups`. |
| `save_gym` / `delete_gym` | **Write.** A gym: its name, the equipment it has and, per exercise there, a note, a bar weight and a load step, and whether it is the default gym a workout starts at. Where it is can only be set on the phone. `list_workouts` lists the gyms and each workout names its gym. |
| `create_exercise` | **Write.** A custom exercise for one the library doesn't have (name, kind, equipment, muscles, other names), so a workout or routine that uses it can be logged or saved. Through the store's own rule, so a name another exercise goes by is refused. |
| `update_exercise` | **Write.** Corrects an exercise: a custom one in full, a built-in only in its name, other names, notes and archived flag. Archived rather than deleted, so history keeps it; a kind can't change once sets are logged. |
| `save_program` / `delete_program` | **Write.** A workout program: routines in turn, the scheme they move on by, the weeks in a cycle and training maxes in kg, and `startNextCycle` to count its weeks again from the new cycle's first workout once a cycle ends and the person agrees to the raised maxes. `isCurrent` makes it the current program, the default for `next_workout` and "my workout" when several are in use. Its week and next routine are derived from finished workouts, never written. |
| `next_workout` | A program's next routine (or a routine named directly) with each exercise's proposed sets in kg and the reason, as workout mode shows them, and a percentage program's raised training maxes at the end of a cycle. Proposals only. |
| `log_workout` / `update_workout` / `delete_workout` | **Write.** A workout the person describes, after the fact, with its sets in kg and its supersets. Never completes a task, and refuses the session in progress on the phone and a second workout starting in the same minute. In `update_workout`, a set's field left out keeps its value and null clears it; a bare day moves a workout keeping its time. A row waiting for the phone's Health write says `pendingAppleHealth`. |
| `scale_workout_weights` | **Write.** Multiplies the weights of chosen exercises across a range of finished workouts in one call (0.5 halves a pair total stored as one dumbbell). The preview gives the workouts, sets and days in one line with an example. Keeps every other field of a set, and skips the session in progress. |
| `set_vacation_mode` | **Write.** Turn vacation mode on or off as the Settings switch does, optionally with the day it turns itself off. On hides every task marked for vacation pause and every hide-on-vacation category; off brings them back, forgives their streaks and scales weekly targets to the days that weren't vacation. |
| `plan_day` | A proposed timeline for today around busy blocks you pass in, and what does not fit. Writes nothing. |
| `rebalance_week` | Proposed moves that bring heavy days under the busy line. Writes nothing. |
| `create_recipe` | **Write.** A recipe from a page, a photo or a conversation, ingredients as printed lines. |
| `list_cookbooks` | The cookbooks, with how many recipes each holds. |
| `update_cookbook` / `merge_cookbooks` / `delete_cookbook` | **Write.** Renames a cookbook on every recipe in it, joins two copies of one book, or deletes one (its recipes stay). |
| `log_cook_time` | **Write.** Records how long cooking a recipe took. |
| `log_food` | **Write.** Something eaten, with estimated nutrition, and optionally a `breakdown` of the parts it named (kept on the entry, and refused if it does not add up to the total; `update_food_entry` takes one too when it restates amounts). Marked estimated; written to Apple Health by the phone on its next foreground, not by the server (`hold: true`, for food not eaten yet, keeps it out of Health until the person confirms it on the phone, or a few hours pass). Refuses water, which is `log_water`'s. |
| `log_water` | **Write.** A glass of water, in ml or fl oz, added onto the day's single water entry the way the app's stepper does. Reports the day's total in the person's own unit. Written to Apple Health by the phone on its next foreground, not by the server. |
| `mark_food_day` | **Write.** Marks a day as not fully logged, so averages leave it out, or counts it again. |
| `log_mood` / `log_medication` | **Write.** A mood check-in, or a dose taken, in the spellings already in the log. A symptom takes a `severity` (1-3) or a `rating` (1-10, which sets the severity too). |
| `set_symptom_details` | **Write.** A symptom's start date, see-a-doctor-by day, went-away day and note, shown on its page; fields left out are kept, `null` clears one. The symptom has to be in a check-in already. Refused while Include health logs is off on the phone. Only dates the person gave. |
| `archive_medication` / `rename_medication` / `rename_mood_tag` | **Write.** Archive or restore a medicine in the medicines list; rename a medicine on every dose and in its limit, supply and tasks (naming an existing medicine combines the two); rename a mood context tag on every check-in that has it. The two medicine ones are refused while Include health logs is off on the phone. |
| `add_medication` / `delete_medication` / `set_medication_profile` | **Write.** Add a medicine to the list by name before any dose (an archived one is brought back); remove one that has no doses; set whether it is taken as needed, on a schedule, or read off the doses, and the amounts usually taken (a list, the first being the default), what one capsule or tablet contains (`strength`, stamped on doses recorded after it), and the days it is taken (`schedule`: every N days or certain weekdays; no task or reminder is made). `list_medication_logs` reports all of them (with where the schedule stands today), and medicines with no dose yet. Refused while Include health logs is off on the phone. |
| `set_medication_limit` / `set_medication_supply` | **Write.** The limit the person gave for a medicine (hours apart, doses in 24 hours, a total amount in 24 hours; clear or change one cap at a time) and how many they have (counted from now; it then goes down with each dose). Only from figures the person gave; the notify switch stays on the phone. Refused while Include health logs is off on the phone. |
| `set_supplement_nutrients` | **Write.** What one serving of a supplement contains, from its label (or cleared). Each later dose adds those vitamins and minerals to the day's food log. Herbs, amino acids and omega-3s the label lists go in `otherIngredients`: shown with each dose, never logged. Refused while Include health logs is off on the phone. |
| `list_automations` | Every automation, whether it is on, what it needs on the phone, what its tasks start with and which fields it writes itself, and every rule written for them. |
| `get_settings` / `update_settings` | Read and **Write.** The person's preferences that sync (the day, task defaults, feature areas, focus sessions, rewards, kitchen, automation parameters), each with what it does, plus the links saved in the Link picker (`savedLinks`, read-only). Device-local settings are changed on the device. `nutritionLimits` and `limitWarnPercent` are refused while Include health logs is off on the phone. |
| `set_automation` / `save_rule` / `delete_rule` | **Write.** Turn an automation on or off, choose the category its tasks file under, and set what each new task of its kind starts with (priority, estimate, tags, time of day, a question on completion); add, change or delete a weather, calendar event, Health, Screen Time, block-for-coins or title rule. A rule can also log a dose or a food log entry when the task it adds is completed. |
| `delete_category` | **Write.** Delete a task category. Its tasks and stacks move to `moveTo` (or `uncategorize: true`), and every automation that filed under it is re-pointed. Not undoable from here. |
| `remember` / `forget` | **Write.** Add or remove a note the person wants every conversation to start with. They are in the app under Settings › Data & reset › Sync. |
| `batch_update_tasks` | **Write.** Edit, complete or reschedule up to 100 tasks. One refused change refuses the batch. |
| `quick_add` | **Write.** Lines of text through the app's quick-add grammar. The preview shows how each line reads. |
| `list_tasks` | Tasks in one of the app's lenses: `today`, `later`, `unscheduled`, `inbox`, `all`, or `archived`. Filters by category, tag, project, or `target` (`day`, `week`, `any`: only tasks with a counted target, each showing its count and whether it is `alwaysVisible`). Archived tasks are left out of every other view, as in the app. |
| `list_categories` | The task categories in the person's own order, each with its open-task count and a few examples, to pick one from before creating a task. |
| `search_tasks` | The app's own fuzzy ranking over titles, notes and project names. `exact` keeps only tasks holding every word of the query, so a phrase that matches nothing says so. |
| `get_task` | One task, with its subtasks, chain steps, repeat rule, target, window, blockers, follow-up, project, and why it is not on Today (`hiddenUntil`, or `hiddenReason` for a task held while vacation mode is on). Also, where the task has them: who it waits on, contact details, streak, what completing it also logs (medication, Health, a meal), timer and Health target, postponement history, supply (with the catalog row it reorders) and rotation, the rule behind a recomputed deadline or reminder, whether a water target follows the food log's goal, and the people it is about. For an id the replica doesn't hold, says whether it was deleted (`deleted`: when, when it arrived, and whether a device or this server deleted it), since a copy a device last changed before then is refused on the way in. Every other tool that takes a task id says the same in its not-found error (`mcp/src/missingTask.ts`). |
| `list_projects` | Active projects and how far through each one is, counting a recurring member once rather than once per completion, with each trip's away dates and destination. |
| `get_project` | One project: its open tasks in order (each with its checklist, blockers, link and contact details), the most recently finished, its decisions, and its away dates, destination and whether it pauses tasks while away. |
| `next_in_project` | The next unchecked checklist item in one project step (the first open step not waiting on anything, unless one is named), with how many items are checked. |
| `list_recipes` / `get_recipe` | Recipes by name, tag or ingredient (paged, 50 a page; filters for a missing field or no meal type); one recipe's ingredients, steps and source. |
| `lint_recipes` | Formatting problems across all recipes at once: notes or prep in an amount, truncated amounts, tracking links in a source, empty recipes. |
| `list_audits` / `next_audit_batch` | Content audits: checklists Claude works through by reading recipes, templates or grocery items, for what needs judgment. Each audit's coverage (checked, and due because never checked, edited since or a check changed), open findings, last run and findings per item each month; the next items due with their checks. |
| `audit_findings` | What the audits found that nobody has acted on yet, with the item, the problem and the suggested fix. |
| `record_audit` / `close_audit_findings` | **Write**, with no preview: they change only the audit records in the server's own `AUDIT_STORE_PATH` file, never the app. Saves which items a batch checked, with the findings on each; closes findings as fixed or dismissed. |
| `list_meal_plan` | Planned meals over a range of days, the coming week by default. |
| `list_people` / `get_person` | People in the user's own order; one person's details, gift ideas, other notes and shared history, each with its id. |
| `upcoming_birthdays` | Birthdays and people's other dates (an anniversary) in the next N days, soonest first, each naming its occasion. |
| `list_grocery_items` | The home grocery list, or the whole catalog with `onListOnly: false`. `query` finds items by name across the whole catalog (`onListOnly: true` limits it to the list). A separate list (a trip's, say) is not included. |
| `grocery_setup` | The aisles (and which are non-food), the stores (with receipt style, their own aisles and order), the lists (home and separate) with item counts, and the trip in progress. |
| `get_grocery_item` | One item's whole catalog record: aisle, quantity, note, last price, brands, stores, substitutes, lists, receipt names, and its nutrition panel (with its source) when it has one, so a `set_nutrition_panel` write can be checked against what it would replace. |
| `match_receipt` | The app's receipt matching over lines Claude read. Writes nothing. |
| `list_pantry` | What the app has a reason to think is in the kitchen: pantry, fridge and freezer, each with the app's reason, use-by day and freshness. `filter: use_up`, `frozen` or `fridge` narrows it. Has no quantities, on purpose. |
| `get_pantry_item` | One item's whole pantry state (on hand and why, use-by, opened, frozen, running low, staple, shelf life, waste history, boxes). `unknown` means the app has no opinion, not that it is out. |
| `pantry_review` | The app's review deck: items whose "probably have it" has lapsed or gone stale. |
| `use_up_recipes` | What is at or past its use-by day, and the recipes that would use it. |
| `list_food_log` | Logged food over a day range (`query` narrows it to entries whose name holds every word, and the totals then cover only those), with summed nutrients and the person's daily targets. Each entry shows its own `amounts`, and `inAppleHealth` when it was written to Apple Health (only the phone can change or delete those), or `heldFromAppleHealth` with `heldUntil` while it is held back from Health until the person confirms it on the phone. An estimated meal shows its `breakdown` (the same estimate split across what it named). |
| `list_saved_meals` | Foods the person logs together under one name, each with the figures it logs now and the meal's total. |
| `move_food_entry` / `duplicate_food_entry` | **Write.** Moves an entry to another day (not once it is in Apple Health), or logs it again; the copy can take `grams` or `quantity` and is re-measured from the food's record. |
| `log_recipe` | **Write.** Logs a helping of a saved recipe by `grams` on the plate (against the dish's cooked weight) or by `servings`, with the recipe's own figures rather than an estimate; keeps the link to the recipe, so `refresh_dish_entry` can recalculate it. Refused, with the reason, for a recipe with no cooked weight (grams), an unanswered either/or pair, or too few ingredients with known nutrition. |
| `save_meal_from_entries` / `log_saved_meal` / `delete_saved_meal` | **Write.** Saves entries as a meal, logs a saved meal in one go (with `picks` for a meal that has either/or foods), or deletes one. |
| `save_meal` | **Write.** Saves foods as a meal without logging them first (a catalog item at an amount, a recipe, or a described food), or replaces a saved meal's foods. Catalog items and recipes follow their panels; `extra` adds what a food is made up with (the water a broth base goes into); `choice` makes foods options of one either/or. |
| `set_nutrition_targets` | **Write.** The daily figures the food log reads totals against, only as the person gives them. Refused while Include health logs is off on the phone. |
| `list_mood_logs` | Mood check-ins: rating, symptoms, context tags, notes. |
| `list_medication_logs` | Doses recorded, scheduled and as-needed, plus the limit and supply set for each medication (`limitsAndSupply`). |
| `list_templates` | Stored templates: name, item count, groups, and the questions a run asks. |
| `get_template` | One template in full, in the shape `create_template` and `update_template` take, with a `version` for `update_template`'s `expectedVersion`. |
| `template_library_check` | Every template checked at once: broken pointers, unused questions, items copied across templates, near-copies. Suggests edits; changes nothing. |
| `create_template` | **Write.** Builds a whole template in one call, and returns warnings for things it will do that were probably not meant. Needs `MCP_WRITE_TOKEN`. |
| `update_template` | **Write.** Edits a template: scalar fields by name, and `groups`, `questions` and `items` as whole lists (an item or group is kept by its id). Lists the changes, and refuses an edit made against an old `version`. Needs `MCP_WRITE_TOKEN`. |
| `apply_template` | **Write.** Runs a template: creates its tasks (and stack, project or parent task) from dates and answers, the way the apply sheet does. Reports what it left out and why, and any blanks left empty. |
| `delete_template` | **Write.** Deletes a template. Templates have no archive, so it cannot be undone from here. |
| `create_task` | **Write.** Adds one task, with the app's own defaults and title rules applied. Takes every repeat rule the app has, chains, daily or weekly targets (optionally ramping up), time windows, blockers, follow-ups and "don't do this" habits, the people it is about, a link, phone, email and location, vacation pause, a medication dose or a meal (a saved meal, or the phone asks) its completion logs, and a deadline or reminder placed by rule. |
| `add_project_steps` | **Write.** Several steps added to an existing project in one go, each a task with its checklist, what it waits on, and which existing tasks it holds back (`holdsBack`), checked first and written together. |
| `update_task` | **Write.** Edits a task by the app's own rules (`src/utils/taskUpdate.ts`), including the "this and later dates" fan-out on a dated series. On a follow-up task (`addedByFollowUp` on `get_task`), `futureFollowUps: true` is the app's "This and future tasks": the changed fields also go into the repeating task's follow-up rule, and Activity can undo that separately. A fixed deadline replaces a deadline rule and the result says so; a target on a task that follows the water goal is refused. `logsMeal` sets or (with `null`) clears the meal a completion logs, which is how a saved meal comes off a task. |
| `create_project` | **Write.** A project and its whole plan in one transaction: steps, their checklists, and which steps wait on which. |
| `update_project` | **Write.** Rename, re-date, re-file, complete (optionally archiving what is left) or archive a project, pause it until a day, set its people, links, step order and nudge settings, set or clear its away dates and destination (what scheduled vacation mode and the away grocery list run on), or set the priority, difficulty, estimate, streak chip, vacation pause and skip-in-suggestions its new tasks start with (`taskDefaults`). |
| `list_stacks` | Stacks and the open tasks in each, in order. A task's `stackId` says which one it is in. |
| `create_stack` | **Write.** A new stack, optionally with its first tasks. Its category is settled before anything is written, because it is imposed on every member. |
| `assign_to_stack` | **Write.** Files open tasks in a stack, or takes them out with a null `stackId`. Reports each category it changed. |
| `plan_meal` | **Write.** Puts a recipe, a leftover, or just a title, on the meal plan. |
| `set_meal_cooked` | **Write.** Marks a planned meal cooked (counting it, opening what it used and completing its task), or not. |
| `set_meal_skipped` | **Write.** Marks one meal of one day skipped, or not, as the meal strip on Today does. `list_meal_plan` lists the skips under `skipped`. |
| `add_to_week_pool` / `place_pool_meal` / `delete_pool_meal` | **Write.** The "Not on a day yet" card: chooses a meal for a week with no day or meal, gives one a day and meal later, or drops it. `list_meal_plan` shows each week's `pool`. |
| `save_meal_as_recipe` / `copy_meals` | **Write.** Saves a typed meal as a recipe; copies a week, a slot of a week, or one meal onto other days. |
| `add_person_history` | **Write.** Records something done with someone, as the app's "Add to history" does: a completed task naming them. The only write to the people section. |
| `complete_task` | **Write.** Ticks one off, spawning whatever that spawns: the next occurrence, the next chain step, the next set of a dated series. |
| `update_answer` | **Write.** Corrects the answer a completed task recorded, or its reasoning. Only the fields given change, null clears one, and nothing is completed or reopened. |
| `update_food_entry` | **Write.** Corrects a food log entry (estimated ones can restate figures; measured ones take `grams` or `quantity` and are re-measured from the food's record). |
| `refresh_dish_entry` | **Write.** Works a dish logged from a recipe out again from the recipe as it is now, at the amount it was logged with (use it after correcting a recipe or an ingredient's nutrition). Refused once written to Apple Health. |
| `delete_food_entry` | **Write.** Deletes a food log entry not yet written to Apple Health. |
| `update_mood_log` | **Write.** Corrects a mood check-in. |
| `delete_mood_log` | **Write.** Deletes a mood check-in. |
| `request_calendar_event` / `cancel_calendar_request` | **Write.** Asks the phone set to add them to put an event on the calendar the next time it syncs, or takes back one still waiting. With Ask before adding on, the event is a card in the Inbox until the person taps it. The server never touches the calendar itself. |
| `propose_task_device_action` | **Write.** Suggests, as an Inbox card, putting a task's deadline on the calendar or ringing an alarm for it. Nothing changes until the person taps; neither is writable through `update_task`. |
| `propose_alarm` | **Write.** Suggests, as an Inbox card, a new alarm that offers a saved focus session when it is turned off (the session is reused by name, or made from a category, project or tag). Alarms and saved sessions live only on the phone, so nothing exists until the person taps, and it cannot change an alarm they already have. |
| `change_calendar_event` | **Write.** Asks the phone to move, edit or delete an event an earlier `request_calendar_event` wrote. Events the person made are out of reach. |
| `list_calendar_requests` | Those requests and suggestions and what became of each: proposed, pending, written, failed (with why) or cancelled. |
| `update_medication_log` | **Write.** Corrects a recorded dose. |
| `delete_medication_log` | **Write.** Deletes a recorded dose. |
| `delete_task` | **Write.** Deletes tasks with their checklists, or single checklist items (up to 100 a call). Refuses a task the app generated. Each can be restored from Activity. |
| `archive_task` | **Write.** Archives a task (off every list and out of its project, history kept) or restores one with `archived: false`. The gentler way off a list than `delete_task`. |
| `skip_occurrence` | **Write.** Moves a repeating task to its next date with nothing completed or missed, as the app's Skip does. A chain skips the steps left and starts over, unless each step has its own date. |
| `unlog_target_unit` | **Write.** Takes back the latest unit logged on a daily or weekly target, as the meter's undo does. `get_task`'s `target.loggedAt` says when each unit was logged. |
| `reorder` | **Write.** Puts a list in order, the ones named first and the rest after in their old order. `kind` picks the list: `tasks` (a project's open steps, a task's checklist, a stack, or the Pinned block), `templates`, `projects` (and their categories), `categories` (Today's sections), `people`, `aisles`, `stores_and_lists` and `up_next`. |
| `set_task_dates` | **Write.** Puts one task on several dates (one row per date), changes the set, or takes it back to one; optionally monthly. |
| `duplicate_task` | **Write.** Copies a task and its checklist, with its progress started over. |
| `rename_tag` | **Write.** Renames a tag on every task, finished ones included, and wherever else the app names it; onto an existing tag it merges the two. |
| `delete_tag` | **Write.** Takes a tag off every task and out of the tag list. |
| `set_completion_date` | **Write.** Corrects when a completed task was done, as the Logbook's date edit does. |
| `reopen_task` | **Write.** Reopens a completed or missed task and takes back what its completion did. Needs `MCP_WRITE_TOKEN`. |
| `update_meal` | **Write.** Moves a planned meal, swaps or renames it, sets a recipe's scale, answers its either/or choices, says which of two interchangeable items it used (`picks`, for a pair set as either one), uses something else for this one cooking (`replacements`: a line or used recipe swapped for another ingredient, or left out; the recipe is not edited), or sets its shopping, thaw and log answers. |
| `delete_meal` | **Write.** Takes a meal off the plan. |
| `create_person` | **Write.** Adds a person: name, nickname (several, comma-separated), notes, birthday, contact details (phone, fax, email, link), location (free text), group, archived, birthday task opt-outs. Never a cadence or nudge. |
| `delete_person` | **Write.** Deletes a person and the notes about them; tasks naming them stay. Restorable from Activity. |
| `save_person_group` | **Write.** The People screen's groups (add, rename, delete, catch up one at a time). |
| `add_person_note` / `update_person_note` / `delete_person_note` | **Write.** Gift ideas and other notes about someone, optionally about a day. |
| `update_person` | **Write.** Changes those same fields on a person. |
| `update_stack` | **Write.** A stack's title, notes, tags, checklist, the project page it is a section of, or its category (which re-files its open tasks). |
| `delete_stack` | **Write.** Deletes a stack, taking its tasks out of it, or with `deleteTasks` deleting its open tasks too. Restorable from Activity. |
| `create_category` | **Write.** Adds an empty task category, with its emoji or icon and settings if given. `set_automation` and `save_rule` need the category to exist first. |
| `update_category` | **Write.** Renames a task category everywhere it is named, or sets its emoji or icon, color, schedule, vacation and suggestion settings and default time of day. |
| `delete_project` | **Write.** Deletes a project, leaving its tasks in no project, or with `deleteTasks` deleting them. Restorable from Activity. |
| `save_project_category` | **Write.** The Projects screen's sections: add, rename or delete one. |
| `start_fresh_project` | **Write.** A new copy of a project with every task open and every date cleared. |
| `save_project_as_template` | **Write.** A template that recreates a project, dated from its own date. |
| `get_rewards` | The coin balance, the reward being saved for and the savings set aside for it, every reward with what it still needs, live bounties, unlocks (opened by the day's work, never their code) and the latest coin history. |
| `create_reward` | **Write.** Adds a reward at a cost in coins, or at a dollar `price` converted at the person's own rate (refused until they set a weekly reward budget); `taxable` adds the sales tax rate they set in Rewards. `guardsHabitId` links an avoid habit it guards, `glyph` is the emoji on its tile, `foodWords` are the foods that ask about it when logged. Refused while rewards are off. |
| `update_reward` | **Write.** Changes a reward's title, cost, note, link, one-time flag, tile glyph, food words or the avoid habit it guards. A wish-list reward is refused. |
| `delete_reward` | **Write.** Deletes a reward. Coins already spent on it stay spent. |
| `claim_reward` | **Write.** Spends a reward's cost. Returns a `claimId`. Refused when the balance is short, a one-time reward was already claimed, or it would take some of the goal's savings without `useSavings`. A wish-list reward also checks its item off, with no extra coins. |
| `unclaim_reward` | **Write.** Takes a claim back by its `claimId`, and reopens the wish-list item the claim checked off. |
| `set_reward_goal` | **Write.** Chooses the reward being saved for, or clears it. `sharePct` or `byDate` sets a share of every coin aside for it. |
| `create_unlock` | **Write.** Adds an unlock: opened by a share of the day's work, no coins. Its code can only be set on the phone. |
| `update_unlock` | **Write.** Changes an unlock's fields. Its code and today's timer are left alone. |
| `delete_unlock` | **Write.** Deletes an unlock, with its timer and code. |
| `set_unlock_play` | **Write.** Starts, stops or adds minutes to today's play timer. Start is refused while it's locked. |
| `set_bounty` | **Write.** Posts extra coins on a task, or withdraws the live bounty. Same limits as the app. |
| `mark_done_by_other` | **Write.** Closes a task as done by somebody else: completes it and creates a repeat's next occurrence, with no coins and no streak change. The last step of a planned meal still marks the meal cooked. Works on a one-off. `reopen_task` undoes it (`set_meal_cooked` for a meal). |
| `mark_missed` | **Write.** Marks a task missed. A repeat's occurrence breaks the streak and gets its next occurrence; a one-off just closes. Costs coins. Refused before its day for a repeat or a planned meal. `reopen_task` undoes it. |
| `keep_undone_task` | **Write.** Takes coins for a task not done and leaves it open, at most once a day. |
| `undo_keep_undone_task` | **Write.** Returns the coins taken today. |
| `log_slip` / `undo_slip` | **Write.** Logs or takes back today's slip on a "don't do this" habit. On a habit a reward guards, a slip the balance covers claims the reward instead, and one it doesn't costs the balance up to the reward's price. A habit with a penalty is refused. |
| `update_recipe` | **Write.** Changes a recipe or moves it to another cookbook; ingredients, steps, components and prep tasks each replace the whole list. Also sets `cookedWeightG`, what the whole finished dish weighs, each used recipe's `amountUsed` (how much of its batch goes in), and an ingredient line's `excludeFromNutrition`. |
| `patch_recipe` | **Write.** Small edits to one recipe without resending its lists: set a step's note or which either/or option it applies to, insert, reword or remove a step or an ingredient, or leave an ingredient out of the recipe's nutrition total, or say whether a cooking oil was cooked in a pan so only part of it counts (`setIngredientNutrition`). Numbered from 1; `expect` refuses a stale reading; all or nothing; untouched lines keep their ids. |
| `delete_recipe` | **Write.** Deletes a recipe. Not undoable from here. |
| `defer_task` | **Write.** Moves a task to a date, or clears its date. |
| `add_grocery_item` | **Write.** Puts something on the home list, re-using the shelf item the user already has where there is one. `inCart: true` is for something already bought and never listed (an incidental): it goes on checked off, so the trip counts it. `catalogOnly: true` creates the catalog item on no list and not in the pantry (a kind of salt), and leaves an existing item alone. With it, `kindOf` files the item as a kind of another in the same call. |
| `check_off_grocery_item` | **Write.** Checks something off on the home list, or un-checks it. |
| `pin_grocery_item` | **Write.** Pins something on the home list for the trip being planned, or unpins it. The phone's Pinned filter shows only pinned rows; finishing a shop clears the pins. |
| `remove_from_grocery_list` | **Write.** Takes something off the home list. Does not delete it. |
| `update_grocery_items` | **Write.** Up to 50 `update_grocery_item` edits under one preview and one confirmation, applied in order. A refusal names the entry. |
| `update_grocery_item` | **Write.** Rename, aisle, quantity, note, last price, kind-of, other names, preferred brand, stores and substitutes (including a pair marked either one), and `variants` to add, edit or delete the item's brand and variant pairs in the same call (applied after a rename). Field edits are undoable from Activity. |
| `save_grocery_box` | **Write.** Add, edit or delete a brand or variant of an item, set the barcode a scan of it lands on, and rate a variant (loved, fine or avoid) with the reason in its note. |
| `save_store` | **Write.** Add or rename a store, or set its receipt style. |
| `update_store` | **Write.** A store's own aisles and walk order, whether it is suggested, or delete it. |
| `save_aisle` | **Write.** Add, rename, delete or mark non-food an aisle. |
| `add_ingredients_to_list` | **Write.** A recipe's ingredients, or the planned meals' over a range, onto a list as the app's add-to-list sheets do. |
| `add_choice_to_list` / `settle_choice` | **Write.** An either/or on a list, and deciding it. |
| `swap_for_substitute` | **Write.** Swaps a row on a list for one of its substitutes. |
| `clear_grocery_list` | **Write.** Empties a list as the app's Clear list does, and ends a trip. |
| `set_shopping_trip` | **Write.** Starts a trip at a store with an optional budget, changes the budget, or ends it. |
| `mark_unavailable` | **Write.** A store doesn't carry an item, or its preferred brand; or does again. |
| `set_nutrition_panel` | **Write.** Nutrition panels for one item or many in one call (one preview, one approval, all or none). Each entry is an item or one of its brands (`boxId`), with optional `portions` (what a tablespoon, cup or clove weighs) merged into its table by label, and optional `packageGrams` (what the whole package weighs); `panel: null` removes one, and `create: true` adds a catalog item that is not there yet (on no list, not in the pantry). A recipe counts a volume or count line only when the item has a portion weighing it. |
| `merge_grocery_items` | **Write.** Merges one item into another, with everything recorded on it, or up to 50 pairs (`merges`) under one confirmation, applied in order. Not undoable from Activity. |
| `delete_grocery_item` | **Write.** Deletes an item with everything attached. Restorable from Activity. |
| `catalog_audit` | Read-only. Catalog names that look wrong: a brand in the name, a package title, capitals, a size, two rows with the same words (and, on request, possible kind-of pairs). Names the fixing tool; changes nothing. |
| `list_brands` / `rename_brand` | `list_brands` is read-only: every brand once with its variant count, items and the spellings in use. **`rename_brand` writes:** one spelling onto every variant of a brand, or a `renames` list of up to 50 under one confirmation. |
| `create_grocery_list` / `update_grocery_list` / `delete_grocery_list` | **Write.** Separate lists (a trip away). The grocery tools take a `list`. |
| `finish_grocery_trip` | **Write.** Records the checked-off items as bought and removes them from the list. |
| `import_receipt` | **Write.** The in-app receipt flow, from lines Claude read. |
| `update_pantry_item` | **Write.** One item's pantry state: on hand, out (with how it went), staple, frozen, opened, running low, use-by day, shelf life, use-up task. Several fields per call. |
| `update_pantry_box` | **Write.** The same for one package or frozen portion of an item. |
| `add_to_pantry` | **Write.** "I have flour": marks a known item on hand, or adds a new one that is not on the shopping list. |
| `answer_pantry_review` | **Write.** Records the person's answers (have, low, out) to `pantry_review` cards. |
| `log_leftover` | **Write.** Logs a container of cooked food in the fridge or freezer. |
| `update_leftover` | **Write.** Renames, re-dates, weighs, records the whole container's nutrition, freezes, thaws, finishes or reopens a container of cooked food, or sets how long it keeps. |
| `split_leftover` / `delete_leftover` | **Write.** Splits a container across the freezer line, or deletes one logged by mistake. |

`complete_task` refuses two things rather than doing them quietly, and both are
deliberate. A task that **cannot** be completed says so: a negative habit has no
completion (record a slip instead) and a recurring task shown early cannot be
completed ahead of its own day. And a task that **asks a question** on
completion is sent back for an answer rather than completing without one,
because a model in a conversation is the one caller that could have asked and
did not. Passing `deliverableValue: null` completes it without an answer, which
is what the app's own "Complete Without Answering" does. See
[`src/deliverableAsk.ts`](src/deliverableAsk.ts).

What `complete_task` does **not** do is the device half: no reminder is
cancelled or scheduled, no calendar event written, nothing sent to Apple Health.
A dose *is* recorded where the task names a medication, because that is the
app's own record rather than somebody else's. The rest belongs to whichever
device the completion syncs to.

The grocery writes lean on one property of this schema that is easy to get wrong from outside:
**there is one catalog and it is also the list.** A `GroceryItem` is the shelf item and lives for
ever; whether it is in a trolley right now is a separate membership row. So `add_grocery_item` on a
name the user has bought before writes no new shelf item at all, it re-lists the one already there,
with its aisle, purchase history, prices and pantry state intact. Singular and plural resolve to
the same item, so "serrano pepper" finds an existing "Serrano peppers" instead of minting a
near-duplicate that splits one shelf item in two.

For the same reason `remove_from_grocery_list` parks rather than deletes. `delete_grocery_item` exists
for the person who asks for it: it previews what goes with the item (brands, store links, substitutes,
receipt names), and the Activity entry carries a snapshot that puts all of it back while nothing has
re-created the item. The app itself keeps no such snapshot, which is the only reason it has no undo.

A receipt is read by Claude, not by this server (the phone reads one with on-device OCR or the user's own
API key). `match_receipt` takes the lines Claude extracted and runs the app's own matching, store's
remembered names first. `import_receipt` then does what the in-app scan flow does: on a shopping trip it
puts each line on the list, checks it off, remembers the printed text as that store's name for the item and
finishes the trip with the prices; for the pantry it marks the lines on hand without recording a purchase.
Finishing a separate list records almost nothing (no purchase counts, prices or use-by days), which is the
app's rule for a trip away.

The pantry tools are the same rows through the same rules: `src/utils/pantryWrite.ts` decides what each
change does to a row, and `useGroceryStore` and `useLeftoverStore` call it too. The one thing they
do not write is the "Use up X" task, which goes through the task store; the phone reconciles it from
the rows the next time it opens. Linking a leftover to the recipe it came from, logging cooked weight, a scanned or receipt
batch and Siri's mark-as-used-up stay in the app.

The three log tools are **empty until the phone sends the logs**: they reach the server only with
Settings → Sync → **Include health logs** turned on, which is off by default. See "The health logs
have their own switch" in the arch doc.

The three log tools take the same range: `days` counts back from today (7 by default), or pass
`from`/`to` as `YYYY-MM-DD`. There is deliberately **no weight tool** — weight lives in Apple
Health and the app stores no copy, so a replica over SQLite has nothing to read. See the arch doc.

`create_task` and `update_task` take their richer fields as small objects (`repeat`, `chain`,
`target`, `window`, `followUp`, `waitsOn`, `habit`) rather than the `Task` columns behind them,
and [`src/taskFields.ts`](src/taskFields.ts) translates them the way the app's editor does on save:
it refuses a combination the editor never offers (a month day on a weekly repeat, a one-step
chain, a follow-up on a task that doesn't repeat) and clears what the editor clears when a rule
changes type. `newTaskFromDraft` and `updateTask` trust whatever they are handed, so without this
a model could write a row the app can't render honestly.

A chain step takes its own `notes`, `link` and `medication` there, in `create_task`, `update_task` and
template items. Leaving one out on an edit keeps the step's stored value and `null` clears it, so
retiming a step doesn't wipe what was set in the app.

Results about one thing carry `openInApp`, an `https://<server>/open/...` link that opens it in the
app (the server's MCP instructions ask the model to offer it after a change). On an iPhone the
domain is associated with the app, so iOS opens the app directly; anywhere else `/open/` serves a
page that hands off to the `dundundun://` scheme. See [`src/appLinks.ts`](src/appLinks.ts).

The people tools keep `docs/arch/people.md`'s rules: people come back in the user's own order,
never ranked, and the last time together is a date, never a count of days.

## Working on it

Tests run in the **repo's own jest**, from the repo root, with everything else:

```bash
cd .. && npm test          # includes mcp/src/__tests__
npx jest mcp/              # just this package
npx tsc --noEmit           # typechecks all of mcp/ except src/server.ts
```

That is not a convenience, it is the structure. Everything with a decision in it — the lenses, the
projection, the token check, the db layer standing up in Node — is kept clear of the MCP SDK so it
stays in that run. `src/server.ts` is the one file that cannot be, and it is correspondingly the
one file that should hold no logic. `npm run typecheck` in this directory covers it, against the
SDK in `mcp/node_modules`; run it after touching that file, because the root typecheck will not.

Two rules that are easy to break silently, both explained where they live:

- **Nothing under `mcp/src` may import an app module for its value** (types are free, and
  `src/types` is a carve-out). The shim has to reach Node's module cache before `database.ts` is
  evaluated, and a static import is hoisted above that. See `src/replica.ts`.
- **Never hand-write SQL against the replica.** `rowToTask` and its siblings are the reason to open
  the database this way at all. See `docs/arch/mcp-server.md`.
