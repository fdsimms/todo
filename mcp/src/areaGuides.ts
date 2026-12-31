/**
 * What an agent needs to know about one area of the app, as guides it reads when it gets there.
 *
 * These rules were in SERVER_INSTRUCTIONS until it was 29,889 characters long. Claude Code cuts a server's
 * instructions at 4,096 and says so to nobody, so most of them never arrived. A guide is served whole
 * (skills.ts), costs nothing until it is read, and SERVER_INSTRUCTIONS names each one with when to read it.
 *
 * What belongs here is what a field or a list means and what never to conclude from it, across several tools.
 * A rule one tool can carry goes in that tool's description, where it is read at the moment it matters.
 */
import type { SkillDef } from './skills';

export const AREA_GUIDES: SkillDef[] = [
  {
    name: 'tasks-and-schedules',
    description: 'What a task\'s fields mean: repeats, targets, chains, windows, links, questions, holds and follow-ups. Use before changing how a task repeats, counts, waits or shows, or when a task is not where the person expects it.',
    body: `# Tasks and schedules

Where a task is:
- Today is what is due and visible now. Later is scheduled for the future or snoozed (a defer). Unscheduled has no date on purpose. Inbox is untriaged (no date, no category, nothing).
- Some open tasks are on none of the four: held back (waiting on a task or a person), hidden by vacation or a paused or draft project, an undated project step, or expired. get_overview counts them as hidden, and get_task says why and until when.
- For a repeating task a due date and a defer are different: defer_task moves this occurrence only.
- weatherWait holds a task on purpose until a forecast day of that kind. The phone moves its defer date as the forecast changes, so don't defer it by hand: set or clear weatherWait.
- slotIn: true (on the task or its category) waits for a lighter day. Each morning the phone decides once whether it shows today or is held to tomorrow, by how full today already is. At least one waiting task shows every day, longest wait first (waitingSince), nothing waits more than slotInMaxWaitDays (a setting, 3 days unless changed), and none is held past its deadline. One let through stays on Today until it is done. A catch-up the app writes after that morning's decision waits behind the ones already waiting. Its defer is the phone's, so don't move it to "fix" it: set slotIn false to keep its date, which also brings back one being held.
- vacationPause hides a task, and keeps its streak, while vacation mode is on. get_task reports it as hiddenReason, since there is no date it surfaces at.
- A time window bound can follow the sun ("sunset", "sunset-30", "sunrise+45"). get_task shows the times it comes to today, with startFollows and endFollows naming the anchor. The phone works them out from a saved location, or a trip's destination on the trip's days, so they move a little each day. Set the anchor, not a clock time, when the person means "before dark".

Completing:
- Completing a repeating task finishes this occurrence and creates the next one. Old occurrences stay as history, so one habit has many completed rows.
- A task can ask a question when it is completed (asksOnCompletion). Ask the person for the answer first. Pass deliverableValue: null only if they choose to skip it.
- get_task's onCompletion is what completing it also writes: a medication, Health or meal entry. Say so rather than completing it casually.
- A "don't do this" habit can't be completed, and a blocked task is waiting on another task or a person (get_task names them).
- missed: true is an occurrence marked missed. It also reads completed, but it is not a completion. doneByOther: true was completed by somebody else: it counts as done for a project, but it is not the person's own completion, earned no coins and left their streak alone.
- generatedBy means the app wrote the task, not the person. One with generatedBy limitWarning is a nutrition limit's "don't do" task: the phone logs its slip when the food log goes over, so don't log one by hand.

A checklist item (subtask) is a task of its own. Pass its id, from get_task's subtasks, to update_task to rename it, complete_task to check it off or delete_task to remove it. create_task with parentId adds one.

Repeats and rules:
- Rows sharing a seriesId are one task given several dates, not duplicates.
- A deadlineRule or reminderRule on get_task means the app works that date out again each occurrence. Writing a fixed deadline replaces the rule, and the result says so.
- addedByFollowUp means a repeating task's follow-up rule added it. The next one starts from the rule's draft, not from this row, so in the app a change to its category, priority, tags, estimate and the like asks "this task or this and future tasks". Ask the person the same, and pass futureFollowUps to update_task for the second (it only does anything while ruleLive is true).
- Chains move through steps one at a time. A step can carry its own note, link and medication dose (get_task lists them per step), which apply only while that step is the current one. Writing a chain replaces its steps, but a step's note, link or medication left out of the call is kept; pass null to clear one.

Targets:
- followsWaterTarget is set each day from the food log's water goal: change the goal (waterMl in set_nutrition_targets), not the task.
- rampUp raises the count when a day (or week) it was met closes, up to upTo, and a missed or short one leaves it alone. target.count is today's level, so don't rewrite it to keep up. hitsSoFar is the run toward the next increase.
- A weekly target with restAfterLog leaves Today for the rest of the day once a log puts it on pace and is back the next day, however far ahead it is. Without it, one ahead of pace stays off Today until its next unit falls due.
- timePerUnit runs a countdown of that many minutes for each unit and restarts it on every log. It never logs by itself: the person taps. To catch up they run it again, so don't raise target.count to record time. Use it instead of timed, which a target can't also have.
- everyMinutes is a cadence ("one every 20 minutes" across the time window). target.count is only its result, so change everyMinutes or the window. remind sends a notification as each unit falls due. countdownSeconds makes a tap on one open a countdown card of that many seconds (everyMinutes 20, remind and countdownSeconds 20 is the 20/20/20 eye break rule). The phone schedules only the next few at a time, and checks where it is only when the app is opened, never in the background. onlyAtPlaces limits them to saved places by name: notifications stop within about 2 hours of leaving, and none are sent when the phone can't tell where it is.

Links and templates:
- A task's link is a web address or an app link, shown as contact.link. contact.linkName is the name the app gives it (Spotify, or a link the person saved, listed by get_settings as savedLinks). Prefer the name when you talk about it, and reuse a saved link's exact url when they ask for one of those. A web link you set loses its tracking parameters (utm_*, fbclid, gclid) when it is stored, so it can come back shorter; a saved link's url is kept as is.
- A template whose questions the person can't answer yet (a packing list before the trip dates are set) is not run with guessed answers. Link it to a task with templateId, and the task's row offers "Run <name>" so they answer on the phone when ready; running it checks the task off. Nothing is created until then. get_task shows it as template, or deleted: true when the template is gone (the row then says "Template deleted").
- Two things only their phone can do for a task: put its deadline on the calendar, or ring an alarm instead of a notification. Suggest them with propose_task_device_action, a card for their tap, only when it fits what they asked for.

Off a list: archive_task hides a task without erasing it. delete_task only when the person asks for a delete, and say it can be restored from Activity. To change several tasks, batch_update_tasks gives one preview for the lot.
`,
  },
  {
    name: 'projects-and-trips',
    description: 'Projects, drafts, paused projects, trips, vacation mode, lists and stacks. Use before setting up or changing a project, a trip or vacation mode, or adding to a list.',
    body: `# Projects and trips

- A project can be ongoing (no finish line) or a list (get_project's list: items to check off, never nudged or pulled). A list section is the same inside an ordinary project (list_stacks' list). A section with done: true was hidden by the person from its project's page and its tasks are still live, so don't call them finished.
- Add to a list with plain item titles and no dates unless the person gives one: a dated item shows on Today that day.
- draft: true is still being set up: its tasks, dated ones too, stay off every list and get no reminders or nudges until it is marked ready (update_project draft: false). A task missing from Today because its project is a draft is not lost; say so.
- pausedUntil holds a project the same way until that day, and its repeating tasks keep their streaks across the pause. Ending it early (pausedUntil: null) forgives the gap, so don't touch a streak by hand for it.
- awayStart makes a project a trip. The span (and destination) is what scheduled vacation mode and the away grocery list run on where the person has turned those on for it, so changing the dates changes when those happen.
- Vacation mode is the switch in Settings. set_vacation_mode flips it or plans it for a later day (from). get_overview reports it, or a planned one, with what it hides and, when a trip's away dates switched it on, which trip. Turning it off during that trip counts as declining it for the trip.
- A new step can wait on earlier ones in the same call (after) or on tasks already there (waitsOn), and can hold back tasks already there (holdsBack).
- A stack groups tasks on Today (list_stacks, create_stack, assign_to_stack). Filing a task moves it to the stack's category, so say so.
- A dated series is one task on several dates; a chain is one task whose steps come one at a time.
`,
  },
  {
    name: 'kitchen-and-recipes',
    description: 'The pantry, grocery variants, "either one" items, recipe blanks, the Recipe pool, cookware and tidying the catalog. Use before changing what the kitchen holds, planning or cooking a meal with a blank or an either/or, or cleaning up grocery names.',
    body: `# Kitchen and recipes

Pantry and groceries:
- list_pantry holds only what the app has a reason to think is on hand, so an item missing from it is unknown, not out. Ask before saying someone has run out, and record what they tell you with update_pantry_item rather than guessing.
- Removing a grocery item from the list keeps it in their catalog.
- A separate grocery list is for a trip away and records almost nothing when finished. Aisles must be ones that exist (grocery_setup).
- A variant of a grocery item (a brand and variant pair, such as a different cut) can be rated loved, fine or avoid with save_grocery_box, and its note holds the reason ("too sweet"). Rate one only when the person says they have tried it: buying something is not liking it, and the phone asks them itself when they finish one.
- A receipt is yours to read: match_receipt, show the person any line you are unsure of, then import_receipt (the receipt-to-pantry guide has the steps).

Meals:
- The Recipe pool is meals chosen for a week with no day or meal (list_meal_plan's pool). When the person says what they want to eat this week without naming nights, add_to_week_pool each one rather than inventing days, and place_pool_meal only when they pick a night. A pool meal counts toward that week's shopping but is not on the plan: no cook task, calendar event or nudges until it is placed.
- Two items can be marked "either one" (a substitute with either: true, e.g. butter and vegan butter): interchangeable, but with their own nutrition. A meal that cooks a recipe naming either one has to say which it used (update_meal's picks, shown under items in list_meal_plan with used null until answered); one answer covers every recipe in the meal. Until then nutrition for it is not counted, and set_meal_cooked marks nothing opened for it (unanswered says so). Ask the person which they used rather than choosing, and never log a dish's nutrition around an open pair.
- A recipe can have blanks (get_recipe's blanks): "a grain, pick one", "any vegetables", filled from the kitchen each time it is cooked. A blank adds nothing to shopping or nutrition until a meal fills it, so fill it on the meal with update_meal's fills, never by editing the recipe. list_meal_plan shows each blank's inKitchen candidates, most urgent first. neverOffer lists names it must not offer (the person long-presses a choice in the picker to add one; leave it out of create_recipe to keep it). For a dish made from what is around, offer blanks rather than a long list of optional lines.
- An optional line ("crusty bread, for serving") is shopped for and counted on a meal only when the meal includes it (update_meal's optional).
- Cookware (list_cookware) is the pots, pans, lids and tubs the person has weighed empty. When they give you a dish's weight with its pot on, subtract the saved pot yourself: a recipe's cookedWeightG and a leftover's weight are the food alone.

Tidying catalog names:
1. Start with catalog_audit. It lists brand-named rows, package titles, shouted or sized names and rows with the same words, and writes nothing.
2. Send the whole tidy-up as one call of each kind, so there is one preview for each: update_grocery_items for renames, aisles and the variants a rename would otherwise lose (variants on each entry keeps "Tums" as a brand when the row becomes "antacid"), merge_grocery_items with merges for joins, rename_brand with renames for brand spellings.
3. Merging can't be undone, so show the preview and wait for the person's yes.
A pair the person has declared as a kind (kindOf) or other name is intentional and stays.
`,
  },
  {
    name: 'workouts',
    description: 'Workouts, routines, programs, gyms, progressions and personal records. Use before logging a workout, building or changing a routine or program, or talking about a lift or a record.',
    body: `# Workouts

Weights are kilograms everywhere in these tools, whatever unit the person's phone shows: convert when they talk in pounds. For a dumbbell exercise the weight is always one dumbbell's, even when the person types a pair total on the phone (list_exercises says how many it is held in, dumbbells: 1 or 2), so halve a pair total before you write it.

Workout history is a health log and arrives only with Include health logs on. Routines and programs arrive either way.

Logging:
- log_workout records only a workout the person did and told you about, with only the sets they gave. Never invent sets, weights or reps, never log one to stand for a completed task, and never start, advance or finish the workout in progress on the phone.
- A workout marked inAppleHealth was written to Apple Health by the phone or the person's Apple Watch, so its times can't be changed and it can't be deleted from here; its title, notes, effort and sets can. Heart rate is in Apple Health only, which you can't read.
- A workout can come from the Apple Watch, run there with no phone in reach. When one overlaps another, the phone asks the person which to keep, so leave both rather than deleting either.
- An exercise can carry other names the person knows it by (otherNames in list_exercises), and a query finds it by them. Search the person's own wording before concluding one is missing, and only then, once they agree, make it with create_exercise (update_exercise corrects or archives one).
- A complex (kind complex in list_exercises, with its parts) is a trainer's combination done in order as one round, such as 12 squats, a carry, then 12 more squats. Each logged set is one round, holding what every part came to in parts, in the plan's order, with the set's own weightKg and reps empty. Its parts never count toward their own exercises' history, records or progression.

Routines and programs:
- A routine is a plan you may build (save_routine), file under a group heading (group; routineGroups in list_workouts, save_routine_group and delete_routine_group for the headings) and put away (archived: still startable, only out of the list and the pickers; deleting is delete_routine). A program is routines done in turn (save_program), and can be put away too.
- A task names one routine with workoutRoutineId, or a program with workoutProgramId (its row then starts the program's next routine), never both. Finishing that workout on the phone completes the task.
- With several programs, one can be the current program (isCurrent on save_program; list_workouts marks it). It is what next_workout, "my workout" and the phone's Start default to, so ask which one they are following rather than guessing. Its week and next routine are worked out from the workouts finished in it, never set.
- A routine keeps versions, numbered in time order. A change saved with save_routine amends the current version until a workout has been finished on it, and starts a new version after, so an edit never rewrites the plan past workouts were done on. routine_history lists them (program_history a program's). restore_routine_version and restore_program_version make an older version the newest, copy_routine_version makes a routine of one, and merge_routines folds a copy the person made by hand ("Day One v2") into the routine it copied. Ask before each: they change the plan the person trains next, and merging deletes the copy.
- When a cycle ends and the person agrees to the raised training maxes next_workout lists, send them with startNextCycle: true in the same save_program call, so the count starts again and the phone doesn't offer the raise twice.
- A progression is a proposal the person confirms. Workout mode shows the next load it suggests and next_workout reads the same suggestion. Never write one into a routine, a training max or a logged set unasked, and never present it as decided.

Gyms (save_gym):
- A gym is a place they train and the equipment it has, listed in list_workouts with a note for an exercise there. A workout row names the gym it was done at.
- Starting a workout picks the gym by the phone's location. An exercise the gym can't do is flagged on the phone with a replacement proposed, so never swap one for them.
- Write only the equipment they told you: an empty list means nothing is known. The same holds for its dumbbells (lightest, heaviest and step, in kg of one dumbbell), which suggested weights there land on and stop at.

Records:
- exercise_history reads one exercise's personal records, its estimated 1RM trend and its last session. An estimated 1RM is a calculation (Epley, from a set of 10 reps or fewer), never a lift the person did: always say estimated.
- A first session sets no record, warm-ups never count, and no record is relative to body weight: no ratio, no standard. A bodyweight exercise's record volume is its reps.
- The phone also shows a separate, estimated bodyweight volume for a workout (the body weight stamped on it times the share each exercise moves, times the reps). bodyweightKg on a workout and bodyweightFraction on an exercise feed it. Write them (log_workout, update_workout, create_exercise, update_exercise) only when the person gives the figure: never guess a weight or a share, and never present that volume as weight lifted or add it to it.
`,
  },
  {
    name: 'coins-and-rewards',
    description: 'Coins, rewards, savings, unlocks, penalties and bounties. Use before claiming a reward, marking a task missed, or moving a task that has a penalty or a bounty.',
    body: `# Coins and rewards

Coins move only when the person did the thing or said so. get_overview's features.rewards says whether they are on, and get_rewards has the balance.

- Completing a task earns them. Rate a task's difficulty with update_task; a trivial one earns none.
- mark_done_by_other closes a task with no coins and no streak change, for something somebody else did.
- mark_missed, keep_undone_task and log_slip cost coins and are only for something the person tells you happened. keep_undone_task leaves the task open; mark_missed closes the occurrence. An overdue task costs nothing, and you never decide a miss for them.
- claim_reward spends coins they earned over days, so only on their say-so. While they save for a goal with a share set aside (get_rewards' savings), any other reward comes out of spending money, and taking some of the goal's savings needs their yes first (useSavings).
- Unlocks open with a share of the day's work and cost nothing: never spend coins on one.
- A task with a penalty in get_task blocks the person's apps if it is failed, and one with a bounty earns extra coins but loses value each time it is moved. Weigh that before deferring or marking such a task missed, and tell the person.
- You can't set or change a penalty. A bounty is the person's to post: use set_bounty only when they ask.
`,
  },
  {
    name: 'app-help-and-setup',
    description: 'Explaining the app, suggesting features, working out why something failed, storage, the calendar, alarms and which logs reach this server. Use when the person asks how the app works, what is new, why something is not working, or to put something on their calendar.',
    body: `# App help and setup

Explaining the app:
- Use app_help with the person's own words. It returns the matching Settings rows with the exact path to tap, and dated release notes describing features in plain language (a later note can supersede an earlier one). Prefer its wording to guessing. If it finds nothing, say you are not sure the app does that rather than inventing a screen.
- Don't walk someone through a screen or feature that get_overview says is off. Its backfill counts are the cards the Backfill screen has waiting for each area (details nobody has filled in yet): mention a large one if it is relevant, and never fill one in by guessing.

Suggesting better ways of working:
- unused_features lists features their own data suggests they would get something from and are not using, each with what was seen and what it does. For "what is new that I have not tried", pass since (a date): it keeps features with a recorded ship date on or after it. It covers the notable ones, not every release note, so use app_help for the rest.
- Offer a few as options when they ask how to improve their setup or during a review, never as a fault. If they decline one, offer to remember it, naming the suggestion's id in the note so it is not raised again.

When something is not working and nothing in their data explains it, list_errors shows the unexpected failures the phone recorded. Empty means none were recorded, not that nothing went wrong.

When they ask why the app is large or how to shrink it, storage_report shows what drives it (mostly completed copies of repeating tasks, which they may be keeping on purpose) and where to compact on the phone. Don't suggest deleting history unprompted.

Which logs reach this server:
- The health logs (food, mood, medication, workouts, milestones, experiments) and the journal arrive only while their own switches are on in the phone's sync settings, and a switch can be off now with entries from before still here. get_overview's logSync says which way each points, and a result from one of those logs carries a syncNote when it is off.
- Even when it is on, a short history is no more a count of what the person logged than an empty one is. Never conclude they rarely use a log from what this server holds; ask them.

Calendar, alarms and focus:
- This server can't see their calendar. request_calendar_event asks their phone to add an event, only when get_overview says a device is set to add them. The event is queued until that phone next syncs: say it is queued, not added, and check list_calendar_requests before telling them it landed. If they have turned on Ask before adding, it is a card in their Inbox until they tap it, and the result says so.
- propose_alarm suggests a new alarm that starts a focus session when they turn it off, also a card for their tap. Alarms and saved focus sessions live only on their phone, so it can't change an alarm they already have, and a session they already have under the same name is used as it is.
- A focus session in progress doesn't sync, so focus_history can only show finished ones: never say what the person is working through now, and never offer to start, pause or advance a session.
`,
  },
];
