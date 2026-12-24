/**
 * The passes that exist because time passed, in the order they have to run in.
 *
 * These were the middle of `App.tsx`'s launch sequence and nothing else. They
 * moved here when the background refresh task arrived (`backgroundRefresh.ts`),
 * because the one rule that keeps a background run correct is that it must call
 * **these exact store actions in this exact order** rather than a second
 * implementation of the same idea. Every `dayResetTime` guarantee, every
 * idempotency key, every "don't hand it back" mark and every demo refusal lives
 * inside the actions themselves; a background entry point that re-derived any
 * of it is precisely where the grace-window bug would appear, since a run at
 * 1:30am is the most likely moment in the app's life to be asked what day it is.
 *
 * So the list is the shared thing, and both callers spread it. A generator added
 * to it runs at launch and in the background without either caller being edited.
 *
 * ## Why they're in three groups
 *
 * `runBackgroundRefresh` spreads `catchUpPasses()` and deliberately not the
 * other two. The split is about what a pass is *for* when nobody is watching:
 *
 * - **`catchUpPasses`** write or reconcile rows, and their whole value is being
 *   already done when the app is next opened. A birthday task that appeared
 *   overnight is the feature working.
 * - **`expiryPasses`** and **`retentionPasses`** only ever *delete*. Nobody
 *   benefits from a row being deleted earlier — the deletion happens on the next
 *   launch either way, and it is the one class of work here that can't be undone
 *   (`purgeOldCompletedTasks` deliberately bypasses the undo stack, since a
 *   purge the user didn't just perform must not sit under their first shake of
 *   the session). Running them unattended buys nothing and risks the one thing
 *   worth not risking, so they stay a launch-time job with a person present.
 *
 * ## What is deliberately not here
 *
 * The foreground pass (`useForegroundCatchUp`, run from `App.tsx`) keeps its
 * separate, slightly different list, and that is not an oversight to unify: it
 * runs on every return to the front rather than at launch, and it carries two passes this list doesn't
 * (`sweepFinishedQuotaRuns`, `checkSupplyReorderTasks`) whose triggers arrive
 * while the user is looking at the row. Its per-line comments say why each one
 * sits there. Both lists reach the same store actions, so they can't disagree
 * about behavior; what they differ on is when to ask.
 */

import { useTaskStore } from '../store/useTaskStore';
import { useTemplateStore } from '../store/useTemplateStore';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useAlarmStore } from '../store/useAlarmStore';
import { useEventReminderStore } from '../store/useEventReminderStore';
import { useUnattendedStore } from '../store/useUnattendedStore';
import { useWorkoutStore } from '../store/useWorkoutStore';
import { sweepJournalPhotos } from './journalPhotos';
import { sweepTaskFiles } from './taskFiles';
import { sweepExperimentPhotos } from './experimentPhotos';
import { useJournalStore } from '../store/useJournalStore';
import { useExperimentStore } from '../store/useExperimentStore';
import { dbPruneQuotaChanges, dbPruneRuleMarks, dbPruneTallyChanges, dbReclaimFreePages } from '../db/database';
import { addDays } from 'date-fns/addDays';
import { dayKeyOf, getCurrentDayStart } from './dateUtils';
import { rescheduleAllReminders } from './notifications';
import { recordDeviceTimeZone } from './deviceTimeZone';
import { syncWakeUpAlarm } from './wakeUpAlarm';

/** A named step, the shape `runStartupSequence` isolates one at a time. */
export type MaintenanceStep = [string, () => void];

/**
 * Delete tasks whose window closed on a day that has already been and gone.
 *
 * First in the launch sequence, and launch-only: it needs settings
 * (vacationMode, dayResetTime, autoRemoveExpiredTasks) loaded for real, and it
 * has to run before vacation expiry can turn vacationMode back off — see #689.
 */
export function expiryPasses(): MaintenanceStep[] {
  return [['sweep expired tasks', () => useTaskStore.getState().sweepExpiredTasks()]];
}

/** Everything whose trigger is a clock rather than an edit. */
export function catchUpPasses(): MaintenanceStep[] {
  const tasks = () => useTaskStore.getState();
  return [
    // The zone a sync server answers "today" in (see deviceTimeZone.ts). Here
    // rather than once at launch so a background run after a flight lands
    // records the new zone before the next sync carries it.
    ['record time zone', () => { recordDeviceTimeZone(); }],
    // A "9am" reminder set at home moves to 9am in the new zone (#1205). Here
    // for the same reason as the step above: a phone left closed after a
    // flight lands gets a background run before it gets a launch or a
    // foreground, and the rebuild that run ends with would otherwise lay the
    // queue down at the old zone's instants. Idempotent, so the launch
    // sequence running it again after initialize() costs nothing.
    ['reanchor wall-clock reminders', () => tasks().reanchorWallClockReminders()],
    // Turn vacation mode back off if its end date already passed while the
    // app was closed
    ['check vacation expiry', () => tasks().checkVacationExpiry()],
    // A project's pause that ran out while the app was closed, forgiven the
    // same way: before anything reads a streak the pause held as broken.
    ['forgive paused project streaks', () => tasks().forgivePausedProjectStreaks()],
    // And switch it *on* for a trip whose departure has arrived, or move the
    // end date a trip that got longer should now turn itself off on (see
    // Project.awayPauses). Immediately after the expiry above, deliberately:
    // one trip ending and another starting on the same day has to resolve in
    // that order, or the arm is undone by the pass that follows it.
    ['check away vacation', () => tasks().checkAwayVacation()],
    // And the start day set in Settings, after the trip's so a trip's own
    // switch-on is never overwritten.
    ['check scheduled vacation', () => tasks().checkScheduledVacation()],
    // And put the screen on that trip's shopping list, or take it off again now
    // it is over. Straight after the pass above because they read the same span
    // and are the same shape; separate opt-ins because a trip that pauses your
    // tasks is not necessarily one you shop for. See Project.awayListId.
    ['check away grocery list', () => useGroceryStore.getState().checkAwayGroceryList()],
    // Close out quota tasks whose day ended unfinished while the app was
    // closed, so a day you fell short on is logged as a partial instead of
    // sitting overdue — also needs real settings (dayResetTime) loaded first.
    ['roll over quotas', () => tasks().rolloverQuotas()],
    // Opt-in counterpart to the pass above: an allowOvershoot task rides
    // out its whole day instead of auto-completing at target, so it needs
    // its own end-of-day close — see sweepOvershootQuotas in useTaskStore.ts.
    ['sweep overshoot quotas', () => tasks().sweepOvershootQuotas()],
    // A water task following the food log's target starts the new day on the
    // count it finished yesterday with. After the rollover above, which is what
    // creates today's occurrence; see Task.followWaterTarget.
    ['sync water quotas', () => tasks().syncWaterQuotaTasks(null)],
    // Beside it, reading the same food log: 3 PM arriving is time passing, and
    // the food log's own writes cover everything else. See snackNudgeTasks.ts.
    ['sync snack nudge', () => tasks().syncSnackNudgeTasks(false)],
    // And the Stay under warnings, off the same log. See limitWarningTasks.ts.
    ['sync limit warnings', () => tasks().syncLimitWarningTasks(false)],
    // And the Aim for goals, which also need the day turning over to retire
    // yesterday's. See goalTargetTasks.ts.
    ['sync goal targets', () => tasks().syncGoalTargetTasks(false)],
    // A saved event's booking interval running out is a day passing, so it is
    // caught up here. Reads only its own setting; see savedEventTasks.ts.
    ['check book-event tasks', () => tasks().checkBookEventTasks()],
    // Let projects the user opted into auto-scheduling date their own next
    // task if they've run dry. After rolloverQuotas, which can complete and
    // spawn members and so change what a project counts as scheduled; and
    // after useSettingsStore.initialize, since "quiet" is measured in logical days.
    ['drip stalled projects', () => tasks().dripStalledProjects()],
    // Opt-in weekly nudge to plan the coming week's meals (#1121) — off by
    // default. After useSettingsStore.initialize, since it reads mealPlanNudge* and
    // weekStartsOn, and after useTaskStore.initialize, whose fan-out creates the meal
    // plan tables it queries directly.
    ['check meal plan nudge', () => tasks().checkMealPlanNudge()],
    // Give quiet projects their "Review X" task, and clear the ones whose
    // project has since been scheduled. Straight after dripStalledProjects,
    // which can date a member and so settle whether a project is quiet at
    // all — running the cheaper pass first means this one never writes a
    // task the drip is about to make wrong.
    ['check project review tasks', () => tasks().checkProjectReviewTasks()],
    // Today's meal tasks — one per meal the user says they eat, whose steps
    // are what's left to decide about it. After useSettingsStore.initialize, since the day
    // it writes for is the *logical* one; after useTaskStore.initialize, whose fan-out
    // creates the meal plan tables it reads to see what's already planned.
    ['check meal slot tasks', () => tasks().checkMealSlotTasks()],
    // Ask about anything the pantry has quietly stopped vouching for (off by
    // default). Grouped with the two passes above because it shares their
    // trigger — time passing rather than a source mutation — and it reads the
    // grocery catalog useTaskStore.initialize's fan-out has already loaded.
    // Before the drip, deliberately: the review offer is what suppresses the
    // per-item questions (see checkPantryCheckTasks), so running it second
    // would let both fire in the same sweep the first time a cupboard goes
    // doubtful enough for the bulk offer.
    ['check pantry reviews', () => tasks().checkPantryReviewTasks()],
    // A Backfill pool's backlog grows as rows are added and shrinks as cards are
    // answered, so it is re-judged with the other day-keyed offers.
    ['check backfill tasks', () => tasks().checkBackfillTasks()],
    ['check pantry checks', () => tasks().checkPantryCheckTasks()],
    // And the weekly restock of vegetables and fruit, off the same catalog.
    ['check produce floor', () => tasks().checkProduceFloorTasks()],
    // And anything planned for the next couple of days that the kitchen
    // can't currently make (off by default). Straight after the pass above
    // for the same reason that one sits after checkMealSlotTasks: it reads
    // both the meal plan and the grocery catalog useTaskStore.initialize's fan-out has
    // already loaded, and it fires on a meal coming into range, which is time
    // passing rather than a source mutation.
    ['check meal shortfall tasks', () => tasks().checkMealShortfallTasks()],
    // Its sibling on the same meals (off by default): anything planned for
    // today or tomorrow that's only in the freezer. Same trigger, a meal
    // coming into range, and after the shortfall pass for no reason but that
    // they read as a pair.
    ['check meal thaw tasks', () => tasks().checkMealThawTasks()],
    // And anything planned a few days *behind* rather than ahead, that never
    // got logged (off by default) — the reverse-window sibling of the pass
    // above, reading the same meal plan and firing on the same trigger.
    ['check meal log nudge tasks', () => tasks().checkMealLogNudgeTasks()],
    // Once a day, a task to review tomorrow's calendar — grouped with the two
    // passes above for the same reason: time passing rather than a source
    // mutation. In practice this rarely finds anything to do at cold-launch
    // time, since the calendar window itself is only ever populated by
    // useCalendarSync's own effect — but a launch that's already warm (the
    // window still holds yesterday's read) can act on it immediately rather
    // than waiting for the first foreground. Same in a background run, where
    // the window is always unread: it refuses on `!calendar.loaded` rather
    // than reading an empty window as "tomorrow is free".
    ['check calendar review tasks', () => tasks().checkCalendarReviewTasks()],
    // Beside it, on the same window and for the same reasons.
    ['check event details tasks', () => tasks().checkEventDetailsTasks()],
    // Beside it, same trigger again — this rarely does anything at
    // cold-launch time either, since the snapshot it reads is only ever
    // populated by useWeatherSync's own effect. A background run never has
    // one: reading the forecast needs a location read, and the app's
    // when-in-use permission string promises it never happens in the
    // background. It refuses on the snapshot's own day key instead.
    ['check weather tasks', () => tasks().checkWeatherTasks()],
    // Beside it, reading the same snapshot's two-week forecast. Releasing a
    // task whose matching day has arrived needs no forecast, so that half also
    // works in a background run; moving a hold to a new day waits for a
    // snapshot, and useWeatherWaitSync re-runs it when one lands.
    ['apply weather waits', () => tasks().applyWeatherWaits()],
    // Beside it, and unlike the weather passes above it this one *can* do real work at
    // cold launch: the window it reads is whatever useCalendarSync last left
    // behind, exactly as checkCalendarReviewTasks' is, and it refuses on
    // `!calendar.loaded` rather than reading an unread window as an empty one.
    ['check event tasks', () => tasks().checkEventTasks()],
    // Beside it, reading the same window under the same `!calendar.loaded`
    // refusal. In the background this is what lets a reminder be queued (or
    // its title brought up to date) without the app being opened, on whatever
    // window and transit snapshot the last foreground left behind; it never
    // fetches either, for the reason the weather pass above doesn't.
    ['check travel tasks', () => tasks().checkTravelTasks()],
    // Beside it for its calendar read; the second half sets this device's alarm
    // for the task it just wrote (wakeUpAlarm.ts), which only this device can ring.
    ['check wake-up tasks', () => { tasks().checkWakeUpTasks(); syncWakeUpAlarm(); }],
    // An alarm that picks between several sounds can only change the one it
    // rings with while the app runs (AlarmKit plays the sound it was scheduled
    // with), so each one that rang since is given a new pick here.
    ['reroll alarm sounds', () => useAlarmStore.getState().rerollSounds()],
    // Beside it, same trigger and the same near-no-op at cold launch: the
    // crossings it reads are only ever drained by useScreenTimeSync's own
    // effect, which has not run yet on the very first pass.
    ['check screen time tasks', () => tasks().checkScreenTimeTasks()],
    // Beside it, same trigger: an offer's block ends by time passing, often
    // with the app closed, so the pass that marks it ready runs on the next
    // launch or foreground. It reads the release log, which no foreground
    // effect has to fill in first.
    ['check block offer tasks', () => tasks().checkBlockOfferTasks()],
    // Beside it, same trigger and the same near-no-op at cold launch: the
    // reading it judges against is only ever taken by useHealthSync's own
    // effect, which has not run yet on the very first pass.
    ['check health tasks', () => tasks().checkHealthTasks()],
    // Beside them, same trigger — a day rolls over and a run of low days
    // lengthens purely by time passing. Unlike the three above it this one
    // reads a store the fan-out has already loaded rather than a snapshot some
    // foreground effect fills in, so it does real work at cold launch *and* in
    // a background run: the daily check-in is on the list before the phone is
    // unlocked, which is the whole point of a daily check-in.
    ['check mood tasks', () => tasks().checkMoodTasks()],
    // The journal and dream reminders, the check-in's shape over the journal
    // store, so the same trigger and the same real work at launch.
    ['check journal tasks', () => tasks().checkJournalTasks()],
    // The WaniKani tasks. Fed by a read only useWaniKaniSync makes, so all a
    // launch or background run can do is let a held task's hour pass: a task
    // left undone overnight keeps its window, which gates every day.
    ['check WaniKani tasks', () => tasks().checkWaniKaniTasks()],
    // The Franki tasks, the same way: fed by useFrankiSync's read, so a launch
    // or background run only lets a held task's moment pass.
    ['check Franki tasks', () => tasks().checkFrankiTasks()],
    ['check Recordmendations tasks', () => tasks().checkRecordmendationsTasks()],
    // Beside it, same trigger: which weekend is next rolls over purely by time
    // passing. After useSettingsStore.initialize for the reason the meal pass is — which day
    // is Friday is a question about the logical day. It reads the calendar
    // store for the busy half, which no cold-launch step fills in, so like
    // checkCalendarReviewTasks it does its real work on the foreground sweep
    // and is close to a no-op here; the task half is answered either way, and
    // an unreadable calendar is deliberately not a reason to stay silent.
    ['check weekend nudge tasks', () => tasks().checkWeekendNudgeTasks()],
    // Beside the health pass in spirit, listed here because it shares the mood
    // check-in's shape rather than the rule generators'. The only pass that
    // takes a Health read of its own instead of judging a snapshot some
    // foreground effect filled in, so it is the only async one — nothing is
    // ordered after it, and the void return is deliberate: the sweep fires it
    // and moves on rather than waiting on the health daemon.
    ['check weigh-in tasks', () => { void tasks().checkWeighInTasks(); }],
    ['check blood pressure tasks', () => { void tasks().checkBloodPressureTasks(); }],
    // Birthdays, which share the same trigger — a date arriving rather than a
    // source changing — and read the people useTaskStore.initialize's fan-out has loaded.
    // After useSettingsStore.initialize for the same reason the meal pass is: the day a task
    // lands on is the logical one, and the lead time is a setting.
    ['check birthday tasks', () => tasks().checkBirthdayTasks()],
    ['check person date tasks', () => tasks().checkPersonDateTasks()],
    // Beside the birthday pass, sharing its trigger and reading the same
    // people — off by default, so in practice this rarely does anything
    // until somebody has switched it on.
    ['check birthday gift tasks', () => tasks().checkBirthdayGiftTasks()],
    // Reads only the symptom details on this phone and the day, so it does nothing
    // until the switch is on and a symptom has a date of the person's own.
    ['check symptom tasks', () => tasks().checkSymptomTasks()],
    // Beside the birthday pass and for the same reason: the trigger is time
    // passing rather than a source changing. Does no work at all until
    // somebody has been opted in.
    ['check reach-out tasks', () => tasks().checkReachOutTasks()],
    // Beside it, sharing its trigger (time passing, off by default) and its
    // people-facing shape — a task waiting on somebody can go from "just
    // asked" to "worth a nudge" purely by the clock moving.
    ['check waiting follow-up tasks', () => tasks().checkWaitingFollowUpTasks()],
    // A leftover can age from "fresh" into "soon" purely by time passing too
    // — same trigger as the two passes above, and it reads the leftovers
    // useTaskStore.initialize's fan-out has already loaded. This used to run only on
    // foreground (now `useForegroundCatchUp`), which never fires for a
    // true cold launch — so a leftover that crossed the threshold while the
    // app was closed sat with no use-up task until the app was backgrounded
    // and reopened at least once.
    //
    // Grocery use-up tasks ride the same sweep, in one queue with the
    // leftovers, soonest use-by day first (#2924). A grocery item declined a
    // slot under the use-up cap used to wait for its own row to be edited,
    // since every other grocery reconcile runs off a mutation, and this is
    // what gives it the slot once one frees up.
    ['reconcile use-up tasks', () => useGroceryStore.getState().reconcileAllUseUpTasks()],
    // Apply any template whose schedule came due while the app was closed
    // (#1781). After useSettingsStore.initialize, since "due" is measured in logical days
    // and gated on vacationMode; after dripStalledProjects for the same
    // reason that one sits after rolloverQuotas — a run can create tasks a
    // project counts, so the cheaper pass goes first and sees a settled list.
    ['check scheduled templates', () => useTemplateStore.getState().checkScheduledTemplates()],
    // Clear a completion-timer Live Activity whose countdown reached zero
    // with nobody around to tap the Done button or the notification —
    // otherwise it sits at 0:00 on the Lock Screen forever, since nothing
    // else ever revisits it. Same trigger as the rest of this list (time
    // passing), grouped near the end because it reads completionTimerStartedAt
    // rather than writing anything the passes above depend on.
    ['dismiss expired completion timers', () => tasks().sweepExpiredCompletionTimers()],
    // Charge the apps-blocked penalty on anything that went past its cutoff
    // undone. Last in the list on purpose: every pass above can change whether
    // a task is still outstanding — a template can create one, a rollover can
    // roll one forward, a trip starting can excuse the lot — and a charge is
    // the one thing here that cannot be taken back by the pass that follows it.
    // Idempotent like everything else in this list, via the stamp on the row.
    ['sweep task penalties', () => tasks().sweepTaskPenalties()],
  ];
}

/**
 * The first catch-up pass that only ever *adds* a task. Everything before it
 * changes what an existing row looks like (vacation turning off, a quota day
 * closing, a stalled project dripping its next task), which Today shows on its
 * first frame, so those run before the splash hides. Everything from here on is
 * a generator or a housekeeping pass whose result is a row appearing, and a row
 * that appears a moment after the first frame costs less than holding the
 * splash for all of them.
 */
const LAUNCH_DEFER_FROM = 'check meal plan nudge';

/**
 * `catchUpPasses` cut in two for the launch sequence, in the same order:
 * `first` runs ahead of the first frame, `deferred` right after it. The cut is
 * the only difference from the list above, and the background refresh keeps
 * spreading that whole list. If the boundary pass is ever renamed the cut
 * disappears and everything runs up front, which is the old behaviour.
 */
export function launchCatchUpPasses(): { first: MaintenanceStep[]; deferred: MaintenanceStep[] } {
  const all = catchUpPasses();
  const at = all.findIndex(([name]) => name === LAUNCH_DEFER_FROM);
  if (at < 0) return { first: all, deferred: [] };
  return { first: all.slice(0, at), deferred: all.slice(at) };
}

/** The passes that delete, and the one that hands their space back. Launch-time, with a person present. */
export function retentionPasses(): MaintenanceStep[] {
  return [
    // Enforce the completed-task retention window, if the user set one. Last
    // of the maintenance passes on purpose: it only ever deletes rows old
    // enough to be out of every other pass's reach, and running it after
    // rolloverQuotas means a completion that pass just wrote is judged on the
    // same footing as any other.
    ['purge old completed tasks', () => useTaskStore.getState().purgeOldCompletedTasks()],
    // The meal plan's own horizon, alongside it rather than inside it: these
    // are per-event rows on a fixed 180-day window, deliberately not wired to
    // completedRetentionDays — that setting is a promise about the Logbook,
    // and "keep completions forever" must not also mean four years of dinners.
    ['purge old meal plan entries', () => useMealPlanStore.getState().purgeOldEntries()],
    // And the fridge's, which only ever takes rows the user already closed
    // out — a container nobody said they finished survives this however old
    // it is, because that is exactly the one the nudge exists to surface.
    ['purge old leftovers', () => useLeftoverStore.getState().purgeOldLeftovers()],
    // And the ledger the passes above write into. Last of all, so a launch's
    // own entries are already in the table when its bound is applied — and
    // separate from purgeOldCompletedTasks rather than folded into it because
    // that one returns early when retention is off, and this bound may not:
    // the ledger is the one table in the app with no "keep forever" answer
    // available to it (see ledgerCutoff).
    ['purge unattended ledger', () => useUnattendedStore.getState().purgeOldEntries()],
    // The rule day marks (`rule_day_marks`): only today's and tomorrow's are
    // read, so a week back is margin for a phone a day or a zone behind. A
    // pruned row syncs as a tombstone, which takes nothing a pass still reads.
    ['prune old rule day marks', () => dbPruneRuleMarks(dayKeyOf(addDays(getCurrentDayStart(), -7)))],
    // A daily target's change records (`quota_changes`) once its task is gone
    // or a week finished: a reopen writes a fresh starting row, so nothing
    // reads the old ones. A week, so a phone that synced late still gets them.
    ['prune finished quota changes', () => dbPruneQuotaChanges(addDays(new Date(), -7).toISOString())],
    // The other running counts' change records (`tally_changes`): those of
    // rows gone, of a day a count has moved past, and before a count's latest
    // set, once a week old, for the same late-syncing phone.
    ['prune old tally changes', () => dbPruneTallyChanges(addDays(new Date(), -7).toISOString())],
    // A workout left live with nothing done in it for half an hour, which only
    // ever has planned sets to lose. The watch's own idle workout ends itself
    // on the wrist (`endIdleOwnWorkout`); this is the phone's counterpart.
    ['discard idle workout', () => { useWorkoutStore.getState().discardIdleSession(); }],
    // Journal photo files no entry names any more: an entry deleted on another
    // device, whose files never travelled and so were never deleted here.
    // Launch-only because a sheet open later could hold a photo it just took
    // and hasn't saved yet. Skips itself in demo mode (sweepJournalPhotos).
    ['sweep unused journal photos', () => { sweepJournalPhotos(useJournalStore.getState().entries); }],
    // Task files likewise: a task's file is never deleted with the row, for the
    // undo's sake (taskFiles.ts), so this is where one finally goes. Every row
    // counts, completed and archived included, since each still shows its files.
    ['sweep unused task files', () => { sweepTaskFiles(useTaskStore.getState().tasks); }],
    // Experiment photos the same way: never deleted with a photo or an
    // experiment, for the undo's sake (experimentPhotos.ts). Waits for the store
    // to have loaded: an empty list that only means "not read yet" would
    // otherwise name no photo and the sweep would take every file.
    ['sweep unused experiment photos', () => {
      const { initialized, experiments } = useExperimentStore.getState();
      if (initialized) sweepExperimentPhotos(experiments);
    }],
    // Then give the pages all of the above freed back to the device. Last on
    // purpose: it can only release what the deletes before it have already
    // freed. It deletes no rows and does nothing until the person has run
    // Compact once (see `dbReclaimFreePages`).
    ['reclaim freed storage', () => { dbReclaimFreePages(); }],
  ];
}

/**
 * Rebuild the whole notification queue from the tasks as they now stand.
 *
 * The same three lines `useTaskStore.initialize()` ends with, exported because
 * a warm background run has an initialized store and so never reaches them —
 * and topping the queue back up is half of what the background run is for (a
 * pace run is promised only `MAX_QUOTA_NUDGES_AHEAD` pending nudges, and gets
 * the rest of its day only when the queue has room for it, so on a crowded
 * queue a phone left alone stops being nudged after the sixth; see #2203).
 */
export function rebuildNotificationQueue(): void {
  const { tasks } = useTaskStore.getState();
  const { tripShopId, tripStartedAt, shops } = useGroceryStore.getState();
  const eventReminders = Object.values(useEventReminderStore.getState().remindersByKey);
  rescheduleAllReminders(tasks, { shopId: tripShopId, startedAt: tripStartedAt, shops }, eventReminders);
}
