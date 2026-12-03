---
paths:
  - "src/utils/*Tasks.ts"
  - "src/utils/generatedTask*.ts"
  - "src/store/generatedTaskSync.ts"
  - "src/utils/maintenancePasses.ts"
  - "src/utils/healthRules.ts"
  - "src/components/*Rule*.tsx"
---

# Tasks the app writes unasked

Read the "Rules first" block of `docs/arch/generated-tasks.md` before adding or changing a generator; it is the
shared mechanism, and a new generator costs a rules module and a registry entry, not a column. The two rules
below moved out of `CLAUDE.md` so they load with the generators.

**A generated task the app removes on its own never writes the user's "never".**
`deleteTask` stamps the source's opt-out as though the person had swiped the task away, so every
app-side delete of a generated row goes through `deleteGeneratedTaskQuietly`
(`generatedTaskSync.ts`), which passes `skipGeneratedOptOut`; `reconcileGeneratedTask` and
`dropGeneratedTask` both use it. A reason that reverses by itself (an item frozen, then thawed)
must not leave a permanent "never" behind. A new path that deletes a generated task goes through
it, not a bare `deleteTask`. Only a delete the user performs records a decision.

**Editing a day-keyed rule clears its idempotency mark when the edit changes what the rule
asks.** A rule's day marks are rows in `rule_day_marks` (synced, one row per list, rule, kind
and day, so two phones spending marks never overwrite each other's). A health rule spends its
mark when it is judged on a reading, matched or not, so the mark means "this question was
answered today". Change the question (a threshold, hour, direction, condition, or the enabled
flag) after that and the old answer still stands: a sodium rule tuned from "under 2,000mg from
noon" to "under 4,000mg from 8 PM" at 10 PM was skipped until tomorrow with nothing on screen to
say why. `setHealthRules` / `setWeatherRules` clear the marks of every rule
`clearMarksOnRuleEdit` / `clearWeatherMarksOnEdit` names, so the sheets, the MCP and an undo all
get it; a retitle deliberately keeps the mark, or a task swiped away today would return on
rename. A new rule list with a per-day mark does the same in its setter.

**A pass spends a mark only on what this device actually read.** A weather rule spends its mark
when it writes a row, never for a forecast that didn't match, since the other phone may be under
a different sky; and a weather row is dropped or retitled only by the phone that wrote it
(`weatherWrittenHere.ts`). Health rules run on one device (`healthRulesDeviceId`, the first to
check unless the sheet's "Use this one" moves it), since two phones can hold different readings
for one day.
