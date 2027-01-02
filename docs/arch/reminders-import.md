# Apple Reminders import

Voice capture by way of the Reminders app, and the only feature in this app
that destroys data the user owns somewhere else. The safety rules here are
load-bearing, not ceremony.

Moved out of `CLAUDE.md` so it is read when it applies rather than on every
task. The rules here are strong defaults with the reasoning
attached: read the reason before deviating from one. Where this note and the
code disagree, the code is what ships, so fix the note.

---

## Apple Reminders import — voice capture, and the only thing that deletes data elsewhere

"Hey Siri, remind me to buy milk" lands in the Reminders app; `src/utils/remindersImportSync.ts`
pulls it into the Inbox and deletes the reminder. This stays the route for plain "remind me"
capture because it needs no phrase at all: Siri has to be told the app's name unless dundundun is on
the screen or has a Live Activity running, and it doesn't reliably hear "dundundun". The app's own
intents (`docs/arch/siri.md`) sit beside this rather than replacing it.

Three things about `expo-calendar` that nothing in this repo will tell you, each of which cost a
read of the published tarball. They apply to `expo-calendar/legacy`, which is what the app
imports; the package's newer root export throws on some of these calls instead:

- **`getRemindersAsync` must be called with a null status.** Passing `ReminderStatus.INCOMPLETE`
  makes the JS wrapper throw unless you also give it a date window, and natively that window is
  matched against the **due date** — which a dictated reminder hasn't got. A status query drops
  exactly the reminders this feature exists for. So the fetch is unfiltered, completed reminders
  come back with everything else, and every "may we touch this" rule lives in
  `importableReminders()` instead. That's why the pure module is mostly filters.
- **`getDefaultCalendarAsync()` is not the default *reminders* list.** It asks for **calendar**
  permission (a separate grant from Reminders) and returns `defaultCalendarForNewEvents`. There is no
  API for the reminders default, which is why picking a list is the first step of enabling
  rather than a correction to a guess.
- **Never pass an unvalidated list id.** A stale one reaches `predicateForReminders(in: [])` —
  undocumented, and if an empty array ever behaved like `nil` it would mean every reminder on the
  device. The drain re-checks the id against a live `getCalendarsAsync(EntityTypes.REMINDER)`
  every time.

And two about config plugins generally:

- **Leaving a package out of `app.json`'s `plugins` does not stop its config plugin running.**
  Expo autolinks the plugin of any dependency shipping an `app.plugin.js`. The way to *narrow* a
  plugin is to list it with options, and on Android to use `android.blockedPermissions`.
- **`calendarPermission` must stay a real string.** `createPermissionsPlugin` treats `false` as a
  removal, and `expo-calendar`'s module touches EventKit at registration whether or not the app
  calls a calendar API, so a missing usage description throws during module registration and
  takes out every module registered after it: a black screen at launch. (The app uses the
  calendar for its own features now anyway.) **`index.js` prints the registered-module list on
  that failure, and that list is the diagnostic**: a short one means registration aborted, and the
  first missing package alphabetically is the culprit, not the module named in the error.

The safety rules are load-bearing, not ceremony — this is the one feature that destroys data the
user owns in another app. **Create the task, then delete the reminder**, never the reverse: a
failed delete leaves a visible duplicate, a failed create after a delete loses the capture
silently. The handled record (`remindersImportHandled`) names a reminder the moment its task
exists, before the delete is attempted, because both a *failed* delete and a *slow* one hand the
same reminder back to the next fetch. A list is only offered if `allowsModifications` — a read-only shared list imports
fine and fails every delete, re-importing itself for ever. And nothing runs until the user has
confirmed an alert naming the list and the exact count, keyed on the list id so switching lists
asks again.

**"Already handled" is keyed on the reminder's id and persisted, never inferred from the task.**
With "Delete after importing" off — and after any failed delete — the reminder stays in the list
and is re-read on every foreground, so something has to say "we've seen this one". That used to
be a title match against the store, which is evidence *the user can destroy*: renaming or
deleting the task freed the reminder to import again, and again, with nothing they could do
about it. The record is now a settings row keyed by list (`remindersImportHandled`), holding
every id imported **or deliberately skipped** — a skip has to count, because on the first launch
after this shipped the name index is the only thing that recognises the pre-existing imports, and
recording what it recognises is the entire backfill. It stays bounded by pruning to what the list
still holds on every drain (`reconcileHandledReminders`), so with deletion on it empties itself.
The name index survives as the *first* answer about a reminder the record has never seen, not as
the record.

## Two-way sync for the grocery list

`groceryImportTwoWay` turns the grocery leg from a drain into a mirror: rows added here are
written back as reminders, checking off either side completes the other, an item's note and the
reminder's notes field follow each other, and removing an item deletes its reminder. `src/utils/groceryReminderMirror.ts` holds every rule, `mirrorOnce` in
`remindersImportSync.ts` executes them. The task leg is untouched and has no such mode.

**It replaces the one-way drain for that list rather than running beside it** (`drainTargets`
skips the grocery target while it's on), and it is mutually exclusive with
`groceryImportDelete`, which the setter enforces rather than the UI. Both would read the same
list; deleting a reminder the moment it's read leaves nothing to mirror, and every row would be
written straight back out on the next pass.

**A link, not a name, is what stops a duplicate.** The import's name index is deliberately wide
(above) because there a false match costs one skip and a false miss costs an unbounded
re-import. That trade doesn't survive here: a name can't tell "the user deleted this reminder"
from "we never pushed it", and getting it wrong either resurrects a row they just deleted or
deletes one they just added. So each mirrored pair is a `GroceryReminderLink` — the two ids plus
a **shadow** of the title, completion and note the pair last agreed on. Every pass is then a three-way
diff: a side that differs from the shadow is the side that changed and wins, both changed is the
only real conflict, and the app wins that because the rest of the row (its aisle, its price, its
stores) lives here. Names still matter in exactly one place, and it's load-bearing: an unlinked
reminder whose name key matches a row already on the list is **adopted** rather than added. That
is what makes a second device, a re-picked list, and a name typed into both apps converge instead
of duplicating.

**It's a reconcile, not a set of hooks, and that isn't a shortcut.** `onList` is written by a
dozen store actions, and anything done in the Reminders app while this one is closed is invisible
until the next foreground — so a per-mutation push is permanently behind. A diff converges from
whatever state it finds. It runs on the drain's own triggers plus a grocery-store subscription
keyed on `groceryMirrorSignature` (the store notifies on every write, and a price or an aisle says
nothing a reminder can hold). The mirror's own writes re-enter through that subscription and land
on `rerunRequested`, which is safe only because a second pass over a settled pair is silent —
`groceryReminderMirror.test.ts` pins that with the convergence cases, and a plan that kept finding
work would be a loop writing to both apps for ever.

Seven things that are the way they are for a reason:

- **The link record is device-local**, in the settings table under `groceryImportLinks`, not a
  column on `grocery_items`. That table syncs (`SYNC_TRACKED_TABLES`) and an EventKit id names a
  record on one device; a link that travelled would point at nothing on the other phone, or at
  something else. Two devices on one iCloud list keep their own links and meet by adoption.
- **`GroceryReminderLink.seen` is false for exactly one gap** — the pass that created the
  reminder, which knows its id only because `createReminderAsync` returned it. A missing reminder
  is how a deletion is recognised, and that read is only safe once a fetch has been seen to hold
  it. Unconfirmed and missing means the link is dropped and the row gets a fresh reminder, never
  that the row comes off the list. Same asymmetry the name index is built on: a duplicate reminder
  is visible and recoverable, groceries quietly vanishing before a shop is neither.
- **A failed delete keeps its link.** Dropping it would leave a reminder the next pass reads as
  new and adds the row straight back for, which is the one thing this design exists to prevent.
- **Every `updateReminderAsync` carries the whole title, note and location**, even when only the
  tick changed, because expo-calendar's native save assigns each of them unconditionally (the
  general rule is in CLAUDE.md's Key conventions, beside `rewriteEvent`). The mirror doesn't own
  `location`, so it sends back what the pass's own fetch read.
- **The note is diffed on the title's rule, with one difference in the shadow it starts from.**
  A link from before notes were mirrored, and an adopted pair, both start from an empty note
  rather than from either side's, because empty is the one starting point that reads a note on
  only one side as that side having written it; any other would read the empty side as having
  cleared it and push the clearing. Both sides holding different notes is a conflict like any
  other, and the app wins it. An imported reminder's notes become the row's note unless the row
  is a catalog item re-listed with a note of its own.
- **A row it takes off the list is kept for the pantry to ask about** (`src/utils/reminderRemovals.ts`,
  `useReminderRemovalStore`, `ReminderRemovalsCard` on Groceries). Reminders hides a completed
  reminder and the usual tidy-up is deleting them, so a household shopping from Reminders cleared
  its list and never finished a trip in the app, and nothing it bought reached the purchase record
  the pantry is read from. The mirror records each removal (and whether the row was in the cart) in
  `groceryImportRemovals`, device-local beside the links; the card asks which were bought, with the
  in-cart rows pre-selected, and records those through `finishShopping`'s `itemIds`. **It never
  assumes a purchase on its own**: a deleted reminder is either a cleared shop or a thing that
  stopped being wanted, and only the person knows which. The one exception is a setting
  (`groceryImportAutoBought`, "Count cleared items as bought", on by default and device-local,
  which the person can turn off): a row that was checked in Reminders before it was deleted is then recorded
  straight away through the same `answer`, one undo entry per day checked, and a row deleted
  unchecked is still asked about. A removal stops being asked about once the row is back
  on the list, bought since, or two weeks old. **The purchase is dated from the check, not the
  deletion**, since a list is cleared days after the shop and the cadence is measured from the
  date: each link keeps `checkedAt` (Reminders' own completion date, or the pass that saw an
  in-app check), and the card records one purchase per day the rows were checked, under one undo.
- **A mirrored pass marks the whole list handled** (`rememberHandled(listId, present, present)`),
  so switching two-way back off hands the one-way drain a clean slate rather than a list it reads
  as one big backlog — including the reminders the mirror itself wrote.

Ordering is the drain's own rule, applied on both sides: everything that creates runs before
anything that destroys. The app-side writes go first (none of them destroy anything —
`removeFromList` parks a row in the catalog with its aisle, stores and price intact), then the
reminders that need writing or updating, then the deletes. And `isDemoModeActive()` gates both
this and the drain, which it didn't before: demo mode swaps the whole database, so an ungated pass
pushes a seeded list into the user's real Reminders list, or drains real reminders into rows that
are about to be thrown away.

## Capture lists — any number of further destinations

`reminderCaptures` (one JSON settings row, rules in `src/utils/reminderCaptures.ts`, UI in
`ReminderCapturesSheet`) is an open set of further lists the drain reads, each filed somewhere of
its own: a meal, a project, a category, a tag. "Hey Siri, add grilled cheese with mozzarella to my
Food list."

**A project, category or tag capture files a task.** What it adds is a `filing` on the `DrainTarget`,
which becomes `Partial<TaskDraft>` (`captureDraftFields`) spread onto the draft the drain already builds.

**The other lists go elsewhere** (`reminderCaptureSinks.ts`; the owner's choice, 2 January 2027). Before
that every capture filed a task, and a food list's task offered to log the meal when checked off.

- **Food joins the meals waiting on the Food log** (`usePendingEstimateStore`, the path Siri's own food
  logging takes), to be estimated and confirmed with a tap. Turned down: writing the estimate straight
  into the log, since no food figure is saved unconfirmed (`estimateQueue.ts`). The queue is device-local.
- **An event goes on the calendar at the next drain**, read by `parseQuickEvent` as of when the reminder
  was made, so "tomorrow" means the day after it was said. Turned down: holding it in the Inbox to review.
  A day with no time is all day.
- **Medications** record a dose for a name already recorded, matched exactly, or any name with an amount
  said (quick add's rule for "took …").
- **Check off** ticks the one open task the name means, matched by Siri's `matchNames`. A task Siri
  wouldn't tick from outside the app isn't ticked here either.
- **Mood** takes one of the five levels or 1 to 5. **Symptoms** need a severity said for each one (the
  owner's choice, 2 January 2027, over reusing the last one or defaulting to mild).
- **Doses, moods and symptoms carry a derived id** (`spawnSeed.reminderLog`), so two devices draining one
  list write one row.
- **Whatever a list can't take files an Inbox task instead**, with why in its notes where that helps, so
  the reminder is never deleted with nothing to show for it.
- **An event already on the calendar with that title and start isn't written again.** An event has no
  derived id, unlike an imported task.
- **Calendar access is asked for when the list is confirmed**, not by a drain at launch.

**The obvious design was a list of app *areas*, and most areas can't take one.** A destination has to be one
a dictated sentence is a complete record for. A `FoodLogEntry` refuses to exist without at least one
nutrition figure (`addEntry` in `useFoodLogStore.ts`), which is why food is queued for one. The
entry-shaped version fails quietly in two directions: `foodDayInputs` states a nutrient for a day only when
*every* entry that day states it (`nutritionStats.ts`), so one figure-less row drops the whole day out of
every nutrient average, while `symptomFoodContrasts` still counts the food as eaten.

Five rules hold the rest of it in place:

- **`confirmedListId` is not a duplicate of `listId`**, per capture, for the reason the two fixed
  legs have it: importing deletes the user's reminders, so a drain runs only against a list they
  confirmed by name and exact count. **Changing where a capture files, or whether it deletes, clears
  that confirmation**, because the alert named both — an answer given about the food log is not an
  answer about a project, and re-pointing a confirmed list would otherwise start filing and deleting
  on the strength of a sentence about something else.
- **`drainableReminderCaptures` is one predicate asked twice**, by the early-out that decides
  whether the import is on at all and by the target builder. Those disagreeing is a bug this file
  has already had once: a leg the early-out counts and the builder drops reports `'no-list'` ("the
  list you chose has gone") for a list sitting right there. A meal capture stands down with
  `kitchenEnabled` and would have re-introduced it as a second copy of the gate.
- **The meal slot comes from the reminder's `creationDate`**, not from when the drain ran, so a
  dinner dictated at 19:40 on Tuesday and drained on Wednesday morning is still dinner
  (`reminderCreatedAt` → `slotForHour`). That field is genuinely optional in EventKit, and the
  drain's own clock stands in when it is absent — named rather than hidden, because it is the best
  available answer rather than a good one. A capture can also be pinned to one meal.
- **A capture whose category, project or tag was deleted files into the Inbox** (`liveFiling`, asked at
  each drain). The capture itself isn't rewritten, so undoing the delete restores it, and Settings says
  what went. A store that hasn't loaded yet counts as "still there".
- **A filing never carries a date.** Filing is not scheduling: a capture into a running
  project is exactly the undated collection it is for, and dating it would put a sentence nobody
  has read onto Today. The schedule a reminder *does* imply still rides `pendingImport` as before,
  and the filing is applied *after* it, so a list pointed at a project keeps that whatever words are
  in one reminder.
- **Lists stay disjoint N ways, not pairwise.** `handledReminderIds` flattens every list into one
  set, so a list feeding two destinations sends each reminder to whichever drain reached it first.
  `reminderListOptions` therefore takes a set of exclusions (`captureListIds` plus the two fixed
  legs' own ids) rather than the single `excludeId` that was enough for two.

`resetToDefaults` clears every capture's list and confirmation by hand, keeping the title and
filing — an array can't round-trip through `DEFAULT_SETTINGS`, and the hazard is the one the two
fixed legs are cleared for.
