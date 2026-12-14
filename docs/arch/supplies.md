# Supplies: counting down a stock of something, and asking for more in time

"I have six filters, and every time I do this task one of them is gone."

Read this before touching `src/utils/supply.ts`, the supply half of
`completeTask`, or the `supplyReorder` generator. Moved out of `CLAUDE.md` so it
is read when it applies rather than on every task. The rules here are strong defaults with the reasoning
attached: read the reason before deviating from one. Where this note and the
code disagree, the code is what ships, so fix the note.

---

## Why this isn't the kitchen's job

Two existing models look like they already cover this and neither does.

**Recurrence** knows *when* a task happens and nothing about what it spends.
`recurrenceCount` counts occurrences, but it counts them for the schedule, and
its ending is the schedule stopping.

**The kitchen** knows what you probably have, but derives it from how long ago
you bought the thing — `probablyHaveReason`, `onHandUntil`, the shelf-life
lexicon. That is a decay *guess*, and a food-shaped one: it has nothing to say
about a CPAP filter, a contact lens, a printer cartridge or the dog's flea
treatment, none of which rot on a shelf and none of which come from an aisle.

**Here the app is the meter.** A completion *is* a unit spent, and the app is
what records completions, so the count is exact rather than inferred. Nothing
else in the app gets to know an inventory rather than guess at one, and that
asymmetry is the whole reason this is its own feature rather than a wing of the
pantry. See `docs/arch/groceries.md` for the half that genuinely is a guess.

## The two triggers, and why there are two

Running out is not the moment to find out. The real question is always "will
what I have left outlast the time it takes to get more", and there are two ways
to answer it.

| Trigger | Field | When it's the only one available |
|---|---|---|
| A count | `supplyReorderAt` | Any task `canProject` refuses: `recurrenceFromCompletion`, a live chain, no due date |
| A lead time | `supplyLeadDays` | Never alone; it needs a projectable schedule |

A count is crude: two left is two months of runway on a monthly filter change
and two days on a daily pill, and only one of those leaves time for a delivery.
But it is the only trigger a task with no projectable grid can have, so it can't
be the optional one. A lead time is the answer the count is a proxy for: with a
schedule to walk, `supplyRunOutDate` finds the day the last unit gets spent and
`supplyOrderByDate` works backwards from it.

**Both are live at once and whichever fires first wins.** That direction is
deliberate: filling in the lead time can only ever make the app speak up
*earlier* than the count alone would have. A user who gives the app better
information and finds it went quieter has been punished for it.

## The run-out date rides the one projection walk

`supplyRunOutDate` is `nthOccurrence(task, supplyCount - 1)` — the current
occupant of `dueDate` spends one, so a count of 1 runs out today and a count of
N on the (N-1)th occurrence after.

`nthOccurrence` lives in `calendarMonth.ts` beside `projectOccurrences` and
**shares its walk** (`stepOccurrence`), rather than being a second copy. That is
the rule CLAUDE.md states and the reason it exists: `snoozeEngine` used to keep a
private projection with none of `canProject`'s refusals and folded one day into a
set thirty times. Two things a re-implementation always gets wrong are already
right here — the `recurrenceCount` decrement on the cursor (without it a
three-time task projects for ever), and inheriting `canProject` wholesale so a
from-completion task returns null instead of a grid the app made up.

**Null from the walk means "no date-based answer", never "not urgent".**
`supplyReorderReason` settles the count threshold first precisely so that
distinction can't be got wrong: a supply at zero on an unprojectable schedule
still fires, on the count.

## What it does when it fires — two answers, one trigger

Decided by whether the supply names a grocery catalog row
(`Task.supplyGroceryItemId`):

- **Unlinked** (the ordinary case): a generated `'supplyReorder'` task, carrying
  the source task's own `linkUrl`, because a consumable bought online is a task
  whose entire content is that link. Its `deadline` is the run-out day, so every
  deadline surface in the app reads it for free.
- **Linked**: the item goes on the **shopping list** (`runningLowAt`) and **no
  task is written at all**. A row on Today saying "buy X" beside a line on the
  shopping list saying "buy X" is one errand and two things nagging about it.
  Buying belongs on the list, so the list gets it.

`wantedSupplyReorders` excludes linked supplies itself rather than leaving it to
the caller, and `suppliesWantingList` is its peer. Keep them a pair: a supply
answered twice is the failure this split exists to prevent.

**A reorder task follows its supply from one occurrence to the next.** Its
`generatedSourceId` is a task id, and a recurring task gets a new id at every
completion, so a reorder row names a finished dose by the next one. Judged by
the id alone, the supply looked new after every dose and the pass wrote another
"Order more" beside the open one. `supplyReorderRepoints` runs first in
`checkSupplyReorderTasks`: it walks `previousOccurrenceId` from the row's source
to the live occurrence, re-points the row, and drops later duplicates of the
same supply (the earliest is kept, since it may be the one already deferred).
The restock block in `completeTask` reads the same id, so a stale one also
topped up a finished row.

## Restocking is the hard half

Counting down is easy. Every consumable tracker dies on the way back up — the
user buys more, never says so, the count is wrong for ever, and the feature
becomes noise. Three things keep that from happening, and none of them is a
screen anybody has to visit.

- **The reorder task asks on completion, and the answer is an order, not a
  delivery.** `deliverableKind: 'number'`, seeded from `supplyRefillCount`
  (`supplyReorderPackSeed`) and labelled "How many did you order?". The answer
  is written to `Task.supplyOnOrder`, and the count does not move: ticking
  "Order more" is not having the doses. `receiveSupplyOrder` (the tap on the
  row's "N on order" chip) moves the units onto the count and clears the order,
  and that is the only thing that raises a count from an order. While
  `supplyOnOrder` is above zero `supplyReorderReason` returns null, so the
  supply asks for nothing more; an order never marked as arrived keeps it quiet
  by design, which is why the chip stays on the row. This is the **second
  reader of a deliverable's answer** — see the terms it was added on in
  `src/utils/deliverables.ts`, which are what stop that field becoming a
  scripting mechanism.
- **A linked supply tops itself up when the item is bought.**
  `restockLinkedSupplies` in `finishShopping`, which is the *only* event that can
  put units back on a linked supply — it has no reorder task to answer.
- **Completing the order without an answer is not a no-op.** It stamps the
  decline. Left alone the supply would still be under threshold, the next sweep
  would write an identical row, and the tick would have achieved nothing: the
  unrefusable-offer trap `projectsReviewedToday` closes one surface over. A tick
  means "I've dealt with this" and nothing more, exactly the reading
  `pantryCheckTasks` gives one.

**`supplyRefillCount ?? max(1, reorderAt + 1 - supplyCount)` is the linked
path's one subtlety.** When the user has said what a pack holds, the credit is
exact. When they haven't, the app tops the count up to one past the threshold,
the least it can credit that still clears it — enough that the
buy-it/still-low/buy-it loop can't happen, and never a number it invented about
a pack it has never seen.

## Saying it out loud on the grocery side

A linked supply acts on a screen the user may not be looking at, so both halves
have to explain themselves.

- **The item sheet** carries a third line in the provenance strip under the
  name, beside `sourceRecipeTitle`'s: "Stocked for “Change the water filter”".
  It *names* the task rather than linking to it, because no route in the app
  opens a task by id and adding one to serve a caption would be a navigation
  surface built for a sentence. It doubles as the warning before the Remove
  action in that same sheet: deleting the row leaves the task pointing at
  nothing, and this is where that becomes visible.
- **The shopping-list row** takes the same slot and the same two suppressions as
  the recipe caption (a user's own note and a store marker both outrank
  provenance at a shelf), and sits behind the recipe stamp when a row somehow
  carries both — that stamp is about *this* add, where a supply is a standing
  arrangement.
- Both strings come from `describeSupplyStock` / `describeSupplyStockCaption`
  so the two surfaces can't drift; past two tasks they count rather than list,
  because "for A, B and C" on a grocery row is a caption nobody finishes.

**The Pantry row is deliberately not a third surface.** Its caption is built
from `probablyHaveReason`'s vocabulary, which answers "why do I think you have
this" — a different question, and threading tasks into `kitchenInventory` to
answer a second one there would put a fourth rung on a ladder that isn't about
provenance at all. Tapping the row opens the sheet, which says it.

**The sweep passes `registerUndo: false`.** `setRunningLow` arms shake-to-undo
with `Added "X" to the list`, which is right for the pill in the sheet and wrong
for a pass that runs on launch, on foreground and on a completion: the user's
next shake would undo an add they never made, pointing at an item they may never
have opened. Same rule the completed-task purge follows by not going through
`bulkDeleteTasks`.

## Setting one up from quick add

`parseSupplyInput` reads `<N> [unit] left` — "replace cpap filter 6 filters
left". Three things decided that grammar:

- **English, not a sigil.** This file's parsers read English and the only sigil
  is `#` (`@` is reserved); see the note in `titleRules.ts` on why the
  distinction matters.
- **"left" is load-bearing**, exactly as the duration parser's leading "for"
  is: a bare "6 filters" in a title is a shopping quantity. It's also the word
  `formatSupplyLeft` already renders, so what you type is what the row shows
  back.
- **`x6` was rejected.** The parser has no collision, but `N×` is how the app
  *renders a daily target*, so `x6` in a title reads as "six times a day" to
  anyone who has seen one.

Two rules hold it together. It is **not suffix-anchored**, unlike the schedule
parse, so the two compose in either order: whichever tooltip is offered first
shortens the title and the other fires on the remainder. And it is **only
offered once the sheet has a repeat**, which is both the honest gate (a supply
on a one-off never counts down) and the cheapest false-positive filter there is
— "finish the report 3 spare left" is never asked about on a task with no
repeat. Time units are refused outright rather than dropped, so "3 days left"
can't set a count of 3 and leave a title reading "finish the report days".

Only the count and the unit are sayable. Pack size, threshold and lead time all
have workable defaults and stay in the editor, which is what "More details"
hands the typed supply straight over to.

## The decline stamp, and the one thing it must not do

`supplyDeclinedAtCount` records the count an offer was turned down at, and
silences the offer at that count or fewer. It is spent against the *supply*, not
against the day, for the reason `pantryCheckDeclinedAt` is spent against the
purchase: an order you have already placed should not be asked about again
tomorrow.

**It is cleared whenever the count rises, in `updateTask` and nowhere else.**
Without that, a stamp written at 1 would silence the offer at 1 again after the
next restock, and every restock after that: the suppression would outlive the
thing it was about. Three writes can raise a count (the reorder task's answer,
the editor, a linked purchase), which is exactly why the clear lives at the one
place all three pass through rather than being remembered at each.

It keys on the value **rising**, not on `'supplyCount' in updates`: the editor
writes the whole supply card on every save, so testing for the key would clear
the stamp on a save that only changed the lead time.

## Rules that are not obvious from the code

- **A supply requires a recurrence and a top-level task** (`canHoldSupply`), and
  `newTaskFromDraft` (`taskDraft.ts`, which `addTask` and the MCP write path both
  call) enforces it rather than trusting the draft. The count rides onto the successor
  `completeTask` spawns, exactly as `recurrenceCount` and the streak do, so a
  task that spawns none has nowhere to put the decrement — it would sit at its
  starting number for ever while the filters were actually being used, a chip
  that lies with no way to tell from looking at it. The editor and quick add
  both clear it on save, but `newTaskFromDraft` is the door every draft passes through,
  including one assembled by a template, an import or a restored backup.
  `NO_RECURRENCE` clears it again when a task becomes a dated series, with the
  rule and for the reason `showStreak` is cleared there.
- **A miss spends nothing.** This is the one place the supply and
  `recurrenceCount` deliberately disagree: a missed occurrence burns a cycle of
  the schedule (that is what breaks a streak) but does not burn a filter, because
  nobody changed one. The unattended sweep is the single path that could empty a
  supply with nobody touching the app, and it is the single path that must not.
- **A mid-chain step spends nothing either**, same `advancesBySchedule` gate
  `recurrenceCount` uses. A five-step morning routine would otherwise empty the
  box before breakfast.
- **Undo is free and structural.** The completed row keeps the count it was
  worked at and the *successor* holds the decrement, so `uncompleteTask` deleting
  the successor gives the unit back with it. Nothing adds it back by hand, so
  nothing can get that arithmetic wrong.
- **The count is read off the row on a task row; the date is only in the
  editor.** A second date on a line that already carries the scheduled one is two
  dates competing to be the row's answer to "when".
- **Simplified mode hides the card** (`supplies` in `SIMPLE_FEATURES`, `supply`
  in `SIMPLE_EDITOR_ROW_FEATURES`), on the same terms as the daily target and
  the deliverable. Rule 2 of that switch keeps it visible on a task that already
  has a supply, so turning simplified mode on can't strand a stock nobody can
  then correct. The *Settings* rows for the generator are deliberately not
  flagged, matching every other generator's rows.
- **A dangling `supplyGroceryItemId` is resolve-or-shrug**, like every other
  cross-row pointer in this app (`blockedById`, `previousOccurrenceId`), and
  shrugging means reading it as *no link*, not as silence. `supplyLinkActs` is
  the one test: a link counts only while it names a live catalog row and the
  kitchen is on. `suppliesWantingList` skips a row that isn't live, and
  `wantedSupplyReorders`/`staleSupplyReorderTasks` treat the same supply as
  unlinked, so it asks through a reorder task instead. Before that the reorder
  half skipped every linked task whether or not the link resolved, and a supply
  whose item had been deleted (or whose kitchen was off) asked nowhere at all.
  Until the grocery store has loaded every link is trusted, since an empty
  catalog mid-launch is not every item having been deleted. Deleting a catalog
  row still rewrites no tasks; the editor's "Stocked from" row says "Item was
  deleted" for a link that no longer resolves.
- **The flag a linked supply writes is spent by a restock, not by the row
  leaving the list.** `suppliesWantingList` skips an item already flagged low,
  which is what lets a user take the row off the list (they ordered online)
  without the next sweep putting it straight back. But nothing used to take the
  flag back except a home trip buying the item, so a count topped up in the
  editor left it standing for good: the next time the supply ran low it read as
  already handled and asked nowhere (#2935). `updateTask` now clears it when the
  count rises far enough for the supply to stop wanting more
  (`supplyRestockReleasesItem`), the same place and the same "rising" key the
  decline stamp uses. A top-up that still leaves the supply low keeps the flag,
  or the sweep would re-add the row the user just removed. Clearing it in
  `removeFromList` instead was rejected: removal is per list, and taking the
  row off an away list would have cleared a flag that belongs to the home one.
- **The list half writes to the home list**, whichever list is being shown
  (`setRunningLow`'s `listId: null`). A supply is restocked from a home trip:
  flagged low onto an away list, it is never restocked there (an away trip
  records nothing), and once flagged it is never offered to the home list
  afterwards.

## The recurrence's own ending

`recurrenceCount` has always been a countdown, and until this its ending was the
one event in the app with no telling at all: `getNextDueDate` returns null, no
successor is written, and a task set to happen ten times simply wasn't there on
the eleventh. Whether that was the schedule finishing or something going wrong
was unanswerable from outside.

Completing the last occurrence now says so in the undo bar
(`finishedRecurrence` in `completeTask`). The undo bar rather than an alert
because it is already on screen for that exact completion, it is where the app's
other "here is what that tap did" lines go, and it costs nothing to ignore.
