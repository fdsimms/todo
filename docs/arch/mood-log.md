# The mood and symptom log

What #1223 asked for, and the decisions it deliberately left open, resolved.
Read this before changing anything under `src/utils/moodLog.ts`,
`src/utils/moodInsights.ts`, `src/utils/moodHistory.ts`, `src/utils/moodExport.ts`,
`src/utils/moodTasks.ts`, `src/store/useMoodStore.ts`, `src/store/useMilestoneStore.ts`,
`src/screens/MoodScreen.tsx`, `src/screens/MoodHistoryScreen.tsx`,
`src/screens/MoodInsightsScreen.tsx`, `src/screens/SymptomsScreen.tsx`,
`src/screens/ExperimentsScreen.tsx`, `src/screens/SymptomDetailScreen.tsx`, `src/components/MoodLogSheet.tsx`,
`src/components/MilestoneSheet.tsx`, `src/utils/experiments.ts`,
`src/store/useExperimentStore.ts`, `src/screens/ExperimentDetailScreen.tsx`,
`src/components/ExperimentSheet.tsx`, `src/utils/medicationLog.ts`,
`src/store/useMedicationStore.ts`, `src/screens/MedicationScreen.tsx`,
`src/screens/MedicationDetailScreen.tsx`, `src/components/MedicationLogSheet.tsx`,
`src/utils/medicationSettings.ts`, `src/utils/medicationSummary.ts`,
`src/utils/doseRecording.ts` or `src/components/MedicationSummarySheet.tsx`.

The rules here are strong defaults with the reasoning
attached: read the reason before deviating from one. Where this note and the
code disagree, the code is what ships, so fix the note.

---

## Why it isn't a task

The issue got this right and it's worth not re-litigating. A mood entry has
nothing to complete, nothing to schedule and nothing to defer. It isn't a quota
either: `targetCount`/`progressCount` count *toward* a target within a day,
where this records an arbitrary value with no target to reach. What it is
closest to is a Logbook row, a record of something that happened, read in
aggregate rather than worked through.

So it's its own entity (`MoodLog`, `mood_logs`) and its own store, on the same
argument `usePersonNoteStore` is separate from `usePersonStore`: rows with their
own lifecycle that nothing else points at.

## The scope question, answered in two halves

The issue's one blocking question was freeform (user defines their own
trackables) against a fixed small set. Neither, exactly, and the split is the
design rather than a compromise:

- **The scale is fixed.** Mood is 1..5, the app's, not configurable. Its entire
  value is *comparability* — against your own other days, and against what you
  got done on them. A per-user scale ("1-10", "terrible..great", three faces)
  makes every number in `moodInsights.ts` incomparable along the one axis the
  feature exists to read, and the define-your-own-scale UI is most of what made
  the issue `effort:high`.
- **The vocabulary is yours.** A symptom is whatever you call it. No fixed list
  was ever going to guess "brain fog", and the freeform half costs a `trim()`
  and a case-insensitive match (`symptomKey`) rather than a tracker-builder.
  Severity is fixed 1..3 for the same reason mood is. A finer 1..10 rating is an
  optional extra beside it, not a replacement (see "A finer rating for the
  symptoms you log every day").

The corollary: **don't add fuzzy matching to `symptomKey`.** `groceryPlural.ts`
does that for a catalog the app is trying to *merge*, where being wrong costs a
duplicate row on a shopping list. Being wrong here silently folds two complaints
into one series in a chart somebody may be about to show a doctor.

## The vocabulary is derived, not a registry

`symptomVocabulary` reads the entries. This is the one place the feature
deliberately departs from `tag_registry`, which exists so a tag on no task
doesn't disappear — the user *named* it as a thing that exists. A symptom is
named by having happened, so the honest vocabulary is exactly the set of things
that have happened: nothing to migrate, nothing to prune, and a symptom logged
once three years ago drops off the suggestions by itself.

## Context tags — the non-symptom half of "why might today be like this"

`LoggedSymptom` answers "what hurt". `MoodLog.contextTags` answers a
different question: things going on that day that aren't symptoms but
plausibly explain the mood anyway — "vacation", "travel day", "big deadline
at work". Same freeform, `symptomKey`-style match as symptoms (`contextTagKey`
is a plain alias of it), same derived vocabulary (`contextTagVocabulary`),
same day collapse (`dayContextTags`), same contrast shape on the Insights screen
(`contextTagMoodContrasts`, built off the same `contrastsFor` symptoms use).
It is a second freeform field next to symptoms rather than a fold into
`symptoms` itself, because a tag carries no severity — "vacation" is not mild
or severe, it either applies to the day or it doesn't — and folding the two
together would mean every reader of symptoms has to branch on whether a
`severity` is meaningful for the row it is holding.

**One deliberate departure from the symptom vocabulary's zero-registry
rule:** `DEFAULT_CONTEXT_TAGS` is a small fixed list ('Vacation', 'Travel',
'Sick', 'Poor sleep', 'Big deadline', 'Social event') merged into the pill
grid alongside whatever has actually been logged. Symptoms start every
account with an empty grid on purpose — no fixed list could guess "brain
fog", so there was nothing worth seeding. Context is different: the useful
half of this feature is realizing a mundane thing might be worth naming at
all, and a blank grid on day one teaches nobody that. The list is not
storage, not a registry to prune, and not read anywhere but the sheet's pill
grid — it is a constant, the same kind `MOOD_LEVELS` is, and it never
overrides what the log itself has accumulated (real usage sorts ahead of it
in `MoodLogSheet`'s pill ordering).

**The auto-suggestions, and why each one is a clean fact.** A *new* entry opens
with some context tags already picked: whatever an earlier entry that same day
gave (a fourth "Sick" check-in on a day you're unwell shouldn't need a fourth
tap), "Vacation" while `vacationMode` is on, "Travel" on a day a live trip's
away span covers (`isAwayOn`, so it follows the span rather than guessing), and
"At <place>" when the phone is at a saved place that has Suggest in mood log
turned on (`moodPlaces.ts`). They show as already-picked pills the person can
untap before Save, never written silently (`seededContextTags` in
`moodLog.ts`). That is the same "offer, don't decide" posture
`lowMoodDeloadNote` takes below: the app can notice a fact it already tracks,
but the log stays the user's own record of what they think was going on, not
an automated inference dressed up as one. Every source is something the app
knows cleanly: what the person said earlier that day, a boolean it owns, a
span the person typed, or a place the person named and opted in. Most other
"obvious" candidates are not nearly as clean, such as a missed-task-heavy day
or a bad-sleep night from Health, and guessing wrong on those reads as the app
telling somebody why they feel a certain way, which is exactly what
`moodInsights.ts`'s association-not-cause rule exists to forbid. Widening the
source list is a real feature decision each time, not a default to reach for.

**More come from facts about the day, each behind its own switch that ships
off** (`MoodContextSources`, Settings › Health › Mood log suggestions;
`moodDayContext.ts` is the rule and `moodDayOffers.ts` reads the stores):
"Holiday" or "Day off" from `holidays.ts`; "Social event" from a calendar event
with someone linked (`eventPeople`), offered only once the event has started, and the
same for a keyword rule's tag; "Worked out" once today's Health exercise
reaches 30 minutes, or on any day a workout was finished in the app
(`trainingDays`), one word for both so the contrast isn't split; "Short night"
when the sleep that ended that day is under the Short night threshold the
person set; "Went outside" once today's Time in Daylight (an Apple Watch
reading, iOS 17+) reaches 30 minutes; and "Rain" once `RAIN_TAG_MM` of rain has
been seen to fall (`rainForDay`: yesterday's total is a record, today's counts
only once an hour already gone carried a rain code, since the rest is
forecast). A "Birthday" source was removed, and `parseMoodContextSources` drops
it from an older stored value.

**Calendar keywords are the person's own rules** (`MoodEventTag`,
`moodEventTags` in settings): a keyword in an event's title that day picks a tag
they named, matched by the same whole-word `ruleMatchesTitle` event rules use.
The app supplies neither the word nor the tag, which is what keeps it on the
right side of `docs/arch/people.md`'s line about titles. The sheet lists event
names from two weeks either side of today (`moodEventTagOffers.ts`, read by
`refreshRecent` only while the sheet is open) so a rule can be made with one
tap, but listing is all it does: nothing becomes a rule until tapped.

Three rules keep them honest.
Every one answers only with a positive: a calendar that wasn't read and a day
with no events look the same, and a refused Health read and a day with nothing
recorded are one answer, so there is never a "no social events" or "didn't
exercise" tag. Each is rare enough to mean something, since a tag that applied
every weekday would leave the contrast card nothing to compare, which is also
why "busy day" and "poor sleep" are not here: they need a threshold the person
sets, and a guessed one is the app explaining the mood. And they ship off
because a tag seeded unasked makes the log less the person's own record.
Exercise and daylight are read for today only (a day in progress), the others
for any day whose facts are known. There is no GPS "went outside": daylight
minutes are a better proxy and need no location.

**The place suggestion has three rules of its own.** It is opt-in per saved
place (`SavedPlace.moodTag`, only possible for a place with a pin), and the
switch is where location permission is asked, so with no place opted in
nothing reads the location at all. A fix that can't tell is no answer: a fix
with no reported accuracy or one coarser than 100 m matches nothing
(`PLACE_MAX_FIX_ERROR_M`), and being somewhere that isn't a saved place offers
nothing either, because the absence of a match is not a fact about the day (so
there is no "Away" or "Out" tag). And the read happens after the sheet is up
and joins the seed when it lands, never making the sheet wait on a fix; a
result for a sheet that has since closed is dropped.

Only a *new* entry is seeded. Editing an existing row must never retroactively
add a tag it didn't say (same reason the Day row itself only shows for a new
entry). **Moving a new entry's Day row re-seeds for that day**, as long as the
user hasn't touched the tags yet: a backdated entry gets that day's own earlier
tags and "Travel" if a trip covered it, and never "Vacation" or a place, because
the app's *current* vacation state and position say nothing about whether last
Tuesday was one.

## Correcting a tag's text is a rename across the whole log, not an edit of one entry

A derived vocabulary (above) has no row to fix a typo on — "Trvael" typed once
sits in the pill grid forever, indistinguishable from a real tag, unless
something rewrites every entry that carries it. `useMoodStore.renameContextTag`
does that: long-press a context tag pill in `MoodLogSheet` (`Alert.prompt`,
the same pattern `FoodLogScreen.handleRename` uses), and it walks every
`MoodLog` sharing the tag's key and rewrites it via `renamedContextTags`
(`moodLog.ts`), same `contextTagKey` case-insensitive match as everything
else here.

**It's a global rename, not scoped to the entry the pill was tapped in.**
The alternative — fixing only the entry open in the sheet — leaves every
other entry still carrying the typo, so the corrected and misspelled forms
would keep showing as two separate pills. The vocabulary has no per-entry
identity worth preserving here the way a symptom's severity does.

**Renaming onto a tag the entry already has merges rather than duplicates**,
the same rule `withContextTag` applies to an ordinary add — `renamedContextTags`
is built on it. Symptoms have no equivalent yet; nothing asked for it, and the
severity a merge would have to pick between is a question this feature
doesn't have.

## Several entries a day is the normal case

Mood moves through a day. An app allowing one entry per day would be asking you
to average your own morning and evening before typing anything. So the entity is
stamped with an instant and every daily read collapses the day itself
(`dayMoodAverage`, `daySymptoms`) rather than the schema pretending there is one.

`daySymptoms` reports a symptom at **the worst it got** that day. A headache
that started mild and ended severe was a severe-headache day; averaging the two
reports a day nobody had.

## `dayKey` is stamped, never derived on read

`MoodLog.dayKey` is written at insert time from `dayResetTime`, and
`updateLog` deliberately cannot change it or `loggedAt`.

Deriving it on read would mean moving your day boundary to 02:00 silently
rewrites which day last month's late-night entries belong to, shifting every
correlation under a feature whose only job is to be a truthful record. Same
reasoning `completedAt` follows.

The read side has the matching rule: `completionDayKey` puts a *completion*
on its logical day too. Without it, every night's completions file against the
wrong day's mood for anyone whose day doesn't start at midnight — and unlike a
misplaced task that never looks like a bug, just like a weak correlation.

## What the insights are allowed to claim

`moodInsights.ts` is the half that justifies this living in a to-do app: every
number in it is a join between the mood log and the task history, which is the
one thing a standalone mood tracker can never do.

**Everything there is an association and none of it is a cause**, and that's a
correctness constraint rather than a disclaimer to print under a chart. Three
rules hold it, and none should be relaxed to make the screen look fuller:

1. **Nothing below `MIN_PAIRED_DAYS` (10) paired days.** With four days every
   pair of variables correlates at something eye-catching.
2. **A direction and a strength, never a coefficient.** `r = 0.42` reads as a
   finding to somebody who last met the word at school.
3. **A day you didn't log is not a zero.** It's absent, in every read. This is
   a property of the data (`pairedDays`) rather than a thing each caller has to
   remember, because treating a gap as a zero is the easiest way to invent a
   trend out of a fortnight of not opening the app.

`correlation` returns null on zero variance rather than 0 — "no relationship"
is a claim, and there's nothing there to have one. Contrasts need
A symptom or context tag is only compared from the day it first appears (any
entry, mood or not): the days before it existed are not "days you didn't have
it", so a tag added yesterday cannot read as a habit begun yesterday.
`MIN_CONTRAST_DAYS` on *both* sides: a symptom logged twice says nothing about
its days, and a category completed every single day has no "without" to compare
against. They sort by the size of the gap in either direction, since "the days
I do chores are noticeably worse" is exactly as interesting as the reverse and
a one-sided sort would only ever show good news.

## The two generators

Both in `src/utils/moodTasks.ts`, both day-keyed with no source row (the
position `calendarReview` is in), both firing from one pass
(`checkMoodTasks`) because they read the same data. Both ship **off**.

`moodLog` is ordinary: once a day, a task to write it down, cleared when the
day is already logged. Logging makes the row read ready, and saving the entry in
the app completes it (see "The tick is gated" below). An entry that arrives some
other way leaves the row ready for the person to tick, and a ready row from an
earlier day or part of the day is kept rather than cleared (`isReadyRecordTask`).

The pass lives in `catchUpPasses()` (`src/utils/maintenancePasses.ts`), so it
runs at launch, on foreground, **and in a background refresh** — which is the
right group for it and worth stating: a daily check-in whose whole value is
being on the list when you first look at your phone should not wait for you to
open the app. It reads a store rather than a snapshot some foreground effect
fills in, so unlike the calendar, weather and screen-time passes beside it, it
does real work in a background run. `useTaskStore.initialize()`'s fan-out loads
the mood log, which is what makes that true.
It carries `dundundun://mood?log=1` so the row opens the sheet that answers it.

**The tick is gated on the entry, and the row reads ready when it exists.** The
app knows from the mood log whether the question was answered, so a tick that
completes the task regardless can only disagree with that: the question marked
answered while no answer is recorded. The journal, dream and weigh-in reminders
are the same shape, and `src/utils/recordTasks.ts` lists the four. Until the
entry exists the checkbox opens the sheet (`'open-log'` in `completionTap.ts`)
and `completeTask` refuses; `isRecordAnswered` (read by `useRecordTaskReady`)
then makes the row ready, the green ring `health` and the pantry check use, and
the tick completes it. The only thing that completes it without a tap is the
sheet's own save (`autoCompleteRecordTasks`, which the mood, journal and weight
sheets call), the tick done for you at the one moment the person just did the
thing; it plays the row's own completion with "Logged your mood" under the title
(`docs/arch/generated-tasks.md`, "A satisfied task stays"). A missed mark
claims nothing and is never gated. An entry saved some other way (Claude over
MCP, another device) makes the row ready with no pass involved. A weigh-in is
answered by a reading only Health can report, so `checkWeighInTasks` records the
answer as a day key (`weighInAnsweredOn`, memory only) for the row to read.

`moodLogTimeSegments` holds the check-in back until a part of the day, the
same shape `calendarReviewTimeSegment` has for its one segment, read once at
creation so changing it shapes the next check-in rather than moving the one
already on today's list. "How are you doing?" answered at 7am is a different
record from the same question in the evening, and the evening is the one most
people want — but it **defaults to any time (empty)**, because the generator
shipped before the setting did and a default that moved the task would change
the day for everyone already using it. Choosing the evening is one tap in
Settings.

Unlike `calendarReviewTimeSegment`, this one is a list rather than one value:
picking several segments holds back a task per segment instead of one for the
whole day, "several entries a day is the normal case" (above) applied to the
question that asks for one. Only the *current* segment's task is ever live —
`checkMoodTasks` computes it fresh each pass (`currentTimeSegment`, the latest
configured segment whose threshold has arrived) and clears any other today
before deciding whether to write the current one, the same clear-first rule
that already dropped yesterday's leftover. An earlier segment's unanswered
check-in is a question about a part of the day that's passed, not a task
still owed — the day-to-day rule, one level down.

The sourceId carries the segment (`${dayKey}:${segment}`, `moodLogSourceId`)
rather than the day alone, so `moodLogLastDayKey` — despite the name, holding
the whole sourceId, not just the day — still works as "the slot already
decided" once a day can hold more than one, and two segments' generated rows
never collide. "Already answered" is scoped to the segment for the same
reason a symptom's severity is scoped to the day it happened on: an entry
made during the morning must not silence the evening's check-in, so the test
is "logged since this segment's threshold" (`hasLoggedSince`), not "logged
today at all" (`hasLogOnDay`, which the any-time case still uses, since it
has no narrower slot to ask about).

**`moodNudge` deliberately has no counterpart.** It asks about the week rather
than the day and fires at most once a week, so holding it until an hour of the
day buys nothing.

**`moodNudge` is the one to read before changing.** It's the only generator in
the app whose trigger is a *trend in the user's own answers* rather than a date,
a row, or a threshold crossed once, which makes it the only one that can be
wrong about a person rather than about their data. Three rules:

1. **It never names a feeling back at you and never diagnoses.** The task is
   "Plan something you enjoy this week". Not "You've been down for 4 days", not
   a suggestion to see anybody, and it does not carry the word depressed,
   anxious or unwell. The app knows you tapped a 2 four times; that is all it
   knows. `moodTasks.test.ts` asserts this directly.
2. **One task, once a week at the very most** (`MOOD_NUDGE_COOLDOWN_DAYS`), and
   the day is stamped *before* the write. A generator firing on a low patch is
   the last thing in the app that should pile up, because the person it lands on
   is by construction having a bad week — and handing back a nudge they swiped
   away is the one place in the app where that would be actively unkind.
3. **The run counts logged days only** (`lowMoodRun`), and requires today itself
   to be logged and low. Closing the app for a fortnight neither builds a run
   nor breaks one, and a run that ended on Tuesday is a statement about the past.

`LOW_MOOD_AT_OR_BELOW` is 2, not 3: "OK" is not a bad day, and a threshold
catching it would have the app offering to cheer up somebody who said they were
fine.

## Asking about food while you log a bad moment

`MoodLogSheet` shows a card ("You last logged food 6 hours ago. Have you eaten
since?", with a Log food button) while a new entry for today records a mood at
or below `LOW_MOOD_AT_OR_BELOW` or any symptom. The rule is `moodFoodReminder.ts`;
the sheet reads the food log once when the question starts to apply, not live.

- **It asks and never explains.** No "low blood sugar", no link between the
  symptom and food: same reasoning as `moodNudge` rule 1. The app knows when food
  was last logged, nothing more.
- **It needs food logged today.** Only entries on the current logical day count
  (`dayResetTime` applies). On a new day with nothing logged yet the app cannot
  tell "hasn't eaten" from "doesn't log", so it stays quiet rather than asking
  about last night. A running fast silences it, and water never counts as
  food (`isWaterEntry`, the rule `lastMealLoggedAt` uses).
- **Only a new entry about today.** An edit or a backdated day is about
  something that has already happened.
- **It never blocks Save and never writes.** It is a card, not an alert, and it
  adds no row, task or notification.

## The log has to be readable back, and for a while it wasn't

The Mood screen shows the newest twenty entries and used to show *only* those.
An entry past that was unreachable — not viewable, not editable, not deletable
— and for anybody logging morning and evening that is ten days, in a feature
whose entire value is the months behind it. `MoodHistoryScreen` is the whole of
it, grouped by day, and it is a `SectionList` rather than the Mood screen's
`ScrollView` because it is the one mood surface with no ceiling on its length.

**The filter is a sheet of wrapping chips**, per CLAUDE.md's rule, and the
symptom vocabulary is the clearest case that rule has: it is whatever the user
has ever typed, so no phone-width scroll row can assume a ceiling for it. The
chips are multi-select and `ChipFilterSheet` is the shared shell they live in,
the same one the Logbook's and the recipe box's filter sheets are built on.

Two rules on the filtering itself, both in `moodHistory.ts`:

- **It filters entries, not days.** Several entries a day is the normal case, so
  a day holding a cheerful morning and a rough evening is a day you want shown
  as its rough evening when you have asked for the low ones. Collapsing to the
  day first would answer with `dayMoodAverage`, which is a number nobody logged.
- **An entry with no mood never matches a mood filter.** It is not a 3, the same
  rule `dayMoodAverage` already holds one file over.

## The symptom page, and why it has no threshold

A symptom had no page. It appeared in the log sheet's pill grid, and — only past
`MIN_PAIRED_DAYS`, and only if it made the top four by gap size — as one row of
`symptomMoodContrasts`. So the ordinary question a person tracking a symptom has
("how often is this happening, and is it getting worse?") had no answer anywhere,
while the far stronger claim about its relationship to their mood did.

`SymptomDetailScreen` answers it: days, last logged, worst it reached, a
fortnight strip at the day's worst severity, the severity breakdown, and every
entry carrying it. Two screens reach it, and it needs both — the Insights
contrast rows (top four, gated), and the Symptoms screen's plain directory built from
`symptomStats`, without which a symptom logged three times is on no screen at
all.

**Everything on that page above the contrast card is a tally, and a tally has no
minimum.** `moodInsights.ts`'s three rules govern *comparisons between two
variables*; counting one variable is not a comparison, so `MIN_PAIRED_DAYS` has
no business gating it and does not. A person who has logged a headache twice is
entitled to see both of those days. The one card that is a comparison comes
straight out of `symptomMoodContrasts` with its own gates intact, rather than
being recomputed loosely because the page is about one symptom.

## A symptom's start date, note and see-a-doctor-by day

A check-in has a note, but a symptom had nowhere to say when it began, where it
is or when to stop waiting. Those belong to the symptom, not to one entry.

**They live in a setting, `symptomDetails`, not a table.** The symptom
vocabulary is derived from the log (see "The vocabulary is derived, not a
registry"), so there is no symptom row to add columns to and no migration to
write. The setting is a list keyed by `symptomKey`, the same shape and the same
no-fuzzy-matching rule as `pinnedSymptoms`. `src/utils/symptomDetails.ts` holds
the rules (`withSymptomDetail`, `cleanSymptomDetails`, `seeDoctorByCountdown`).

- **They travel with the health record** (`HEALTH_SYNC_SETTING_KEYS`), as the log
  they describe does: iCloud never gets them, and a sync server only with "Include
  health logs" on. So each phone has the details entered on it, and the tasks
  written from them, which do sync, allow for that (`docs/arch/generated-tasks.md`,
  "`symptomWatch`").
- **A date that isn't a real day throws.** Silently clearing it would let a typo
  erase a date the person set.
- **A record with every field empty is dropped**, so clearing the last one
  leaves nothing behind.
- **`resolvedOn` is the day it went away**, a date the person sets ("Went away"
  on the sheet). A symptom with one asks for no tasks and the ones written are
  taken back; the entries and the page stay. Logging the symptom again does not
  clear it, since the app can't tell a relapse from a late entry. Only the
  person clears it.
- **The dates are the person's own.** Nothing computes a "wait this long" from
  the symptom, and the MCP tool (`set_symptom_details`) says to set one only from
  a date they gave. `SymptomDetailScreen` shows the card and `SymptomDetailsSheet`
  edits it.
- **The details are keyed by name, so a rename of the symptom in the log is not
  followed.** There is no symptom rename today; adding one has to move the record.

**The doctor export carries them.** `moodExportCsv` takes the details and puts a
second table (Symptom, Started, See a doctor by, Went away, Note) under the
entries after one blank line, since it has its own columns. Nothing is added
when no symptom has details.

The tasks these dates ask for are `symptomWatch`, in
`docs/arch/generated-tasks.md`.

## A purged task record is absent, not zero

`completedRetentionDays` deletes completed rows on a schedule. The mood log is
never purged. So an install with a retention window accumulates days that carry
a real mood and no rows to say what was done on them — and counted as zeros,
those days drag every completion read toward "you finish nothing when you feel
like that". It is rule 3 of `moodInsights.ts` breached by the app's own
housekeeping rather than by a gap in the data, and nothing else in the app would
have noticed: the numbers stay plausible, they just quietly stop being true.

`buildMoodDays` takes `completionsKnownFrom` (the retention cutoff as a day key,
null when retention is off) and nulls `completed`, `categories` and `taskKeys`
for every day before it. Three consequences worth not re-deriving:

- **`MoodDay.completed` is `number | null`**, and the null means the task record
  can't be compared for that day: purged, or a Vacation day (below).
  Zero stays a real zero: a day is in the set at all because something was
  logged or finished on it, so "none finished" is something that happened.
- **`taskPairedDays` is separate from `pairedDays`**, and only the reads about
  what got done use it. Narrowing the symptom and context contrasts to the
  retention window would throw away years of good symptom history to fix a
  problem they do not have — they only ever touch the mood side.
- **The clearing happens after the count**, so a row that outlived the window
  (an archived one, or a decision task holding an answer) cannot make a purged
  day look like a fully recorded one with a single completion on it.

The Insights screen says how many logged days this drops, under the card it affects.
A correlation drawn over half a record is a different claim from one drawn over
all of it, and the person who set the window is the only one who can decide
whether that matters.

**A day tagged Vacation is cleared the same way.** Vacation mode hides the tasks
that pause on it and stops most generated ones, so a low count on that day is
the list being away, not the mood, and left in it pulled the "what you finish"
cards toward "fewer tasks on better days". `buildMoodDays` nulls `completed`,
`categories` and `taskKeys` for a day whose `contextTagKeys` hold `vacation`,
after the count and after the retention clearing. Symptoms, tags and the mood
average keep the day, so the Vacation contrast on the tag card is unchanged.
Only a tagged day is caught: the app keeps no history of when vacation mode was
on, and the tag is seeded only onto today's entries. A trip's away span is not
used, since the Travel tag already covers logged days inside one and the spans
would have to reach every `buildMoodDays` caller.

## Mood against one repeating task — the medication question, answered for everything on a schedule

`taskMoodContrasts` is `categoryMoodContrasts` one level down: your mood on the
days you finished a particular repeating task, against the days you didn't. It
is the app's answer to the thing every symptom tracker builds a separate feature
for. **A tablet, a supplement, a stretch or a walk is already a repeating task
here**, so "how do the days I take it compare" needs no schema, no second
vocabulary and no pill-shaped UI — and a tracker that asks you to log the
tablets again, in its own list, next to the task reminding you to take them, is
asking for the same fact twice.

- **Membership is a task *series*, not a row.** Completing a recurring task
  spawns a new row, so a fortnight of "Take the tablets" is fourteen ids unless
  something walks them back to one. `taskIdentityKey` does that — series first,
  then the root of the `previousOccurrenceId` chain — the same collapse
  `projectProgress` makes, resolve-or-shrug at every step like every other chain
  walk in the app.
- **One-offs are excluded by the existing gate rather than by hand.** A task
  completed once has one "with" day and `contrastsFor` needs
  `MIN_CONTRAST_DAYS` on both sides. Filtering on `recurrenceType` instead would
  be wrong twice: a task repeated by hand every morning is exactly as real as
  one carrying a rule, and a rule added yesterday says nothing about the
  fortnight behind it.
- **It is labelled by the most recent occurrence's title**, so a task since
  renamed reads under the name in use now. The identity is the chain, not the
  wording.

## The medication log — what the section above does not reach

This section used to end by saying the app answers the medication question
without a medication feature. That is still true of every scheduled dose and
the argument above is not weakened: a tablet you take every morning is a
repeating task, `taskMoodContrasts` reads it, and asking somebody to log the
tablets again in a second list next to the task reminding them to take them is
asking for the same fact twice. **Nothing below changes that.** The scheduled
case still rides the task.

Two things that argument does not reach, and they are the whole of what
`MedicationLog` (`src/utils/medicationLog.ts`, `useMedicationStore`,
`medication_logs`) is for:

- **An as-needed dose has no task to complete.** Nobody schedules "take an
  ibuprofen if the headache gets bad", so nothing recorded it — and *how often
  you reached for it* is itself the number people want, the one a doctor asks
  for. A one-off task cannot stand in: `contrastsFor` needs
  `MIN_CONTRAST_DAYS` a side, so a task completed once is excluded by
  construction. This is the gap, and it is the reason the decision was
  reopened rather than a preference about where things live.
- **A completion carries no amount.** Ticking records that you did it, not
  that it was 20mg rather than 10.

**The "same fact twice" objection is answered by the mechanism rather than
argued away.** `Task.medicationName` makes completing the task *be* the
logging: the dose is what the task already says it is, nothing is asked at the
tick, and a daily target records one dose per unit rather than one per day.
This is `logHealthMetric`/`logHealthAmount` pointed at the app's own log
instead of Apple Health — the same switch-and-value pair, seeded from a
`TemplateItem` the same way. The one place it deliberately differs from that
precedent is undo: a Health sample is a historical record in somebody else's
database and is never taken back, where a task ticked by mistake means the
dose was not taken, so `uncompleteTask` deletes what the completion wrote.

### What it refuses to compute, and why that is not a gap to fill later

**There is no medication-against-symptom contrast, and adding one is not a
small extension of `symptomFoodContrasts`.** For an as-needed medicine the
comparison is *structurally backwards*: you take the painkiller because your
head hurts, so "the symptom was worse on the days you took it" restates why
you took it. It is not a weak finding or one needing a bigger sample; it is
reverse causation guaranteed by the design of the behaviour. `symptomFoodContrasts`
survives the same objection only because eating bread is not caused by the
headache, and reaching for the ibuprofen is.

A card drawn on that arithmetic would read as evidence against the medicine on
exactly the days it was needed most, which is the one wrong answer this
feature must never give — and it would give it in the part of the app somebody
is most likely to act on medically. The scheduled case has the same problem
from the other end (adherence and mood move together for reasons running both
ways) and already has `taskMoodContrasts`, with every gate in
`moodInsights.ts` on it.

So what the screen draws is tallies plus one comparison, and the line between
them is the one the symptom page already draws: **counting one thing has no
minimum, comparing two does.** The single comparison is `frequencyTrend`, and
it is safe where a symptom contrast is not because it is a question about the
medicine's *use* rather than a claim about its effect — "nine this fortnight
against three the fortnight before" is the shape people actually ask in. Its
two refusals are both rule 3 ("a day you didn't log is not a zero") in
different clothes: the log has to have been running for *both* windows, or an
install from last week reads as a dramatic increase every time, and
`MIN_TREND_DOSES` stops one-against-two being reported as a doubling. What it
still cannot know is whether a quiet fortnight was one of not needing it or
one of not recording it, which is why the copy says recorded rather than
taken.

### Archiving a medication you stopped

A medication has no row, so what is archived is the **name**: `medication_archived`
holds `medicationKey`s (a synced setting) and `useMedicationStore.archived` reads
them. Archiving leaves "What you take" and the suggestions and deletes nothing:
the doses stay in Recent, in `medicationStats` and in the export, which is the
whole record. **Recording another dose restores it** (`addLog`, and `updateLog`
when a rename lands on it), so no date comparison is needed and a scheduled
task that keeps completing can't leave a medicine archived while it is still
being logged. A row in What you take archives with a swipe left (`stopAction` on `SwipeableRow`, an orange "Stopped" panel, no confirm since another dose undoes it); the medication's page still has the confirmed Archive. Don't add a separate restore step to any other write path: it
goes through `addLog`.

### Renaming a medication, and folding two into one

`medicationKey` never folds names on its own, so "Ibuprofen 200" and "Ibuprofen 400"
are two medications until a person renames one onto the other (the Rename action on
the medication's page). Because a medication is only a name, the rename is a rewrite of
every place the name is written: the doses, `medication_settings`, the archived and
milestone-dismissed key lists, and the tasks, chain steps and template items that
record a dose (`renameMedicationEverywhere`). Folding keeps the **target's** limit and
supply, and a dose keeps its own `amount`/`unit`; the sheet can stamp a strength onto
doses that recorded none, so combining doesn't lose what the old name was carrying.

### A supplement's nutrients

A medication can carry what one serving contains (`MedicationPrefs.nutrition`, a
`SupplementPanel`, entered on its page). A dose recorded after that writes a
food log entry with those figures scaled to the dose, so a multivitamin adds its
vitamins and minerals to the day's totals and to Apple Health. The panel, the
scaling rule and the dose-to-entry link are `src/utils/supplementDose.ts`; the
wiring is `DoseEffects` in `useMedicationStore` and `supplementDoseSync.ts`.
`docs/arch/health-data.md` has the Health side.

**It is a nutrient feature that rides the dose, not a medication feature, and it
leaves the section above alone.** Nothing here compares a supplement with how you
felt, and the entry is not counted as a meal or a food. A dose in the panel's
unit counts that many servings and any other dose counts one, which is
`supplyRemaining`'s rule so the two answer a dose the same way. An edit only
changes an entry that already exists, and the panel applies to doses recorded
after it.

### The days a medicine is taken on

A medicine taken on a schedule can say which days (`MedicationPrefs.schedule`, rules in
`src/utils/medicationSchedule.ts`): every N days, or certain weekdays. **It is a setting on the
medicine, not a repeating task**: a task is one reminder, and a medicine can be taken with no task at
all. It adds no task, reminder or notification, and it is read only on the medicine's page and over
MCP (`schedule`, `scheduleStatus` in `list_medication_logs`).

- **Every N days counts from the last dose**, not from a start date, so a late dose moves the next
  one and nothing is ever early or late for good. No dose yet is due now.
- **A weekday that passed with no dose is not carried forward.** There is no dose to catch up on, and
  a count of missed days is the nagging this log avoids. Only an every-N-days schedule reports
  `overdue`.
- **It is kept when the medicine is switched to as needed**, and reports no status while it is, so
  switching back finds it.

### A task that records several medicines

Things taken together ("Iron + Vitamin C") are one task with several doses, not several tasks: split, the
two would be ticked separately and drift out of step. `Task.medicationExtras` is a list of further
`{ name, amount, unit }` beside `medicationName`, and `medicationsFor` (`medicationLog.ts`) is the one reader
of "every dose completing this records".

- **The main medicine is still the switch.** Extras without a `medicationName` record nothing, and two entries
  naming one medicine are one dose (`medicationKey`).
- **Extras are task-level, never a chain step's.** A step that names its own medicine records only that one.
- **A daily or weekly target ignores them.** Each unit log records one dose, and `uncompleteTask` takes back only
  the newest, which would strand the extras' doses. The editor hides the rows on a target.
- **Unchecking takes all of them back**, because every dose carries the task's id and `removeLogsForTask` removes
  by it. They ride onto the next occurrence like the main medicine, and a rename of a medicine renames it in
  the extras too (`renamedTask`).
- **Not offered on a template yet** (`templateItemParity.test.ts` names it), and not in the chain-step sheet.

### A task's dose defaults to the usual amount, and a capsule has a strength

**A task that logs a dose and names no amount records the medication's default
usual amount** (`DoseInput.useUsualDose`, set by `completeTask`, the quota and
rotation unit logs and the MCP completion). It is read when the task is
completed, not copied onto the task, so changing the usual amount changes the
task with it; the editor stores only an override (`TaskDoseAmount`, whose preview
line is `describeTaskDose`). A hand-recorded dose with no amount means exactly
that and is never filled. The lookup is by the same medication name, so it can't
attach one medicine's amount to another, which is the rule the chain-step
section below protects.

**`MedicationPrefs.strength` is what one capsule, tablet, puff or drop holds**
("125 mcg"), typed on the medication's page. It is **stamped onto each counted
dose as it is recorded** (`MedicationLog.strength`, `strength_amount` and
`strength_unit`), never looked up at read time: reading it from the medication
would re-read last month's capsules as 250 mcg the day a different product is
bought. `amount` stays what was taken ("1 capsule"), so supply counting is
unchanged, and `doseTotal` multiplies the two for display (`formatDose` appends
"(125 mcg)") and for a limit in the strength's unit. A dose in mg or mcg
directly never carries one, and a dose recorded before the strength was set is
left alone.

### A chain step records its own dose

`ChainItem.medicationName` is the third field on the pattern
`estimatedMinutes` and `deliverableKind` already follow, resolved by
`medicationFor` (active step, else the task) for the identical reason: the
task-level fields ride `...effective` onto every successor, so a "morning
pills / evening pills" chain logged the morning dose again at night.

**The triple resolves as a set, never field by field**, and that is the one
rule here worth not re-deriving. A step naming a medication supplies the whole
answer including a null amount. Per-field fallback would let a step naming only
"Ibuprofen" inherit the task's "50 mg" and record a dose of one medicine at
another's strength: a number nobody entered, under a name somebody did, in the
log that exists to be accurate. `parseChainItems` enforces the same pairing on
the way in, so an orphan amount can't survive a round trip and reappear the
moment a name is typed.

### Getting it off the device

`medicationExport.ts` is `moodExport.ts` pointed at the doses, on the same four
rules, and the argument for it is stronger: what you have taken and how often
you reached for the as-needed things is close to the first question asked in a
consultation. Two rules are its own. **`amount` and `unit` are separate
columns**, because a record whose point is a quantity should hand over a number
a spreadsheet can sum rather than "400 mg" in one cell. And **nothing derived
leaves**, which bites hardest here: `typicalDose` is a mode over a history, and
a cell holding one with none of that context reads as a prescription rather
than as a summary. `taskId` stays behind too — provenance, meaningless outside
this database, and "Taken as needed" already says in words the thing it would
imply.

`medicationKey` refuses fuzzy matching for a harder version of the reason
`symptomKey` does: folding two spellings of a symptom blurs a chart, and
folding "Ibuprofen 200" into "Ibuprofen 400" misstates a dose. The vocabulary
is derived from the doses rather than stored, exactly as the symptom one is,
so there is no registry to prune and nothing to migrate. `medication_logs` is
in `SYNC_TRACKED_TABLES` beside `mood_logs`, with one extra edge of the same
argument: a phone holding half the doses answers "how often did I reach for
it" with a number that is simply too low, and nothing about that number looks
wrong.

### A limit and a supply, both typed by the person

`medicationSettings.ts` holds two things per medication, keyed by
`medicationKey` in one synced setting (`medication_settings`, health-scoped
like `medication_archived`): a **limit** (fewest hours apart, most in any 24
hours, optionally a notification when the next dose is within it) and a
**supply** (how many are left).

- **The limit is the person's, never the app's.** Nothing here knows a dose of
  anything, and every place it is shown says "the limit you set". It is
  checked before a dose a person records now (`confirmWithinLimit`: the row's
  quick button, the log sheet, quick add), never before one remembered from
  another day, and never by Siri's path, which was already asked.
- **The 24-hour cap is rolling, not per logical day.** A label says "no more
  than 4 in 24 hours", and a per-day cap would allow four at 11pm and four more
  after `dayResetTime`. For the same reason a limit is wall-clock time:
  spacing is about a body, which keeps no day boundary.
- **A limit can cap a total as well as a count** (`MedicationLimit.maxAmount24h`,
  "at most 1,200 mg in 24 hours"), because a count treats a 200 mg dose and a
  400 mg one as the same. It follows the supply's rule above: only doses
  recorded in the cap's own unit are added up, plus a counted dose whose stamped
  strength is in that unit (`amountInUnit`: "1 capsule" of 125 mcg is 125 mcg).
  A dose with no amount, or in another unit with no strength to multiply by, is
  counted as unmeasured (`LimitStatus.unmeasuredInLast24h`) and said so, never
  converted by any other route. `limitStatus` takes the dose about to be recorded
  (`planned`), since for a total the question is whether *that much* fits.
- **A limit can cap one dose** (`MedicationLimit.maxDose`, "at most 2 tablets in
  one dose"), for a label that says "do not exceed 2 at once". It is read with
  `amountInUnit` like the total, so a dose it cannot measure is not over. It is a
  suggestion like every other cap: `confirmWithinLimit` asks and "Record anyway"
  goes ahead, because a bad headache is a reason a person may knowingly take
  more. It never holds the next dose back (`limitStatus` ignores it, since there
  is nothing to wait for) and a dose past it is reported in the visit summary as
  a `'dose'` breach. The planned dose is measured with the strength set now,
  matching the one `addLog` will stamp, so "3 tablets" reads as mg against a cap
  in mg.
- **Usual amounts are a list, and the first is the default** (`usualDoses`,
  `defaultUsualDose`): quick picks in the dose sheet, and what a new dose and the
  round button start from before there is a last dose. This, not a medication
  per strength, is how one drug in several strengths is kept: the strength lives
  on the dose, so the limit, the summary and the contrasts stay one record.
- **A limit only judges doses from when it was set** (`MedicationLimit.since`,
  restamped when a cap changes). A history judged against a rule typed
  afterwards would report "too soon" for doses nobody had a rule for, in the
  summary a clinician reads.
- **The supply count is derived, never decremented**: the count typed and when,
  less what doses since have used (`supplyRemaining`). The rewards ledger's
  argument: a synced setting is last-write-wins, so two devices each
  decrementing would lose a dose, and undo, delete and editing an amount
  re-count themselves. A refill is a row of its own (`medication_refills`,
  `MedicationRefill`) that `supplyRemaining` adds in from `since` on, for the
  same reason: re-anchoring the count in the settings row lost one of two
  refills recorded on two devices while apart. The count is walked in time order
  and stops at zero, so doses past the last one don't come out of the next refill,
  and a rename moves the refills with the supply they belong to.
- **Only doses with no `taskId` spend it.** A scheduled medicine already has a
  task supply (`supply.ts`) spent by the completion; counting the same dose here
  too would spend it twice. The detail page shows the task's count instead of
  offering a second one, and a dose recorded by hand for that medicine spends
  one from the task's count (`taskSupplyFor`, in `recordDose`). Taking that
  dose back returns it only on the same day: older, and the task's count has
  been restocked and spent since.
- **A dose uses its amount only when it is in the supply's own unit** ("2
  tablets" from a box of tablets). 400 mg uses one: the app can't know how many
  tablets make 400 mg, and guessing is the invented number this log refuses.
- **The refill offer is an Alert at the moment a dose crosses the threshold**
  (`recordDose`), adding an ordinary task on yes and a decline stamp on no.
  Deliberately not a generated task: a generator keyed off a medication name
  would need its own kind, restock branch and opt-out in `completeTask`, all to
  say something the person is looking at the screen to hear.

Every dose a person records goes through `recordDose` (`doseRecording.ts`),
which is what makes the notification move and the refill offer fire whichever
way the dose came in. Editing one goes through `editDose` and deleting one through
`deleteDose`, for the same reason. A dose that arrives by sync moves the
notification through `syncAllOkAgainNotifications`.

### Recording without the sheet

- **The row's quick button** repeats the last dose recorded (`repeatDose`),
  and is offered only on as-needed medicines: a scheduled one is recorded by
  checking off its task, and a second way in is the "same fact twice".
- **Quick add** reads "took ibuprofen 400mg" as a dose (`quickDose.ts`). Past
  tense only, and only when the line names a medication already logged or
  states an amount in a dose unit, so "took the car in" stays a task.
- **Siri** ("log ibuprofen", `LogMedicationIntent`) and **the Medications
  widget**'s buttons (`LogDoseButtonIntent`) queue the dose with the moment it
  was asked for, and `processPendingDoses` records it. The button opens the app;
  Siri doesn't, says what was logged, and needs the phone unlocked. Siri also
  answers "when did I last take ibuprofen?" from `limitStatus`, the limit the
  log sheet shows (`docs/arch/siri.md`). The entity resolves
  against `siri_medication_index.json` (`medicationIndex.ts`), the pantry
  index's shape. The widget is home screen only: a list of what somebody takes
  does not belong on the lock screen.
- **The log sheet's "When"** offers Now / 30 min / 1 hr / 2 hr ago for a dose
  recorded today, because the limit is measured from it.

### Today, and the milestone offer

The screen opens on today's doses, before anything else: open medication tasks
on Today and doses tasks recorded today, a dot for each in the header
(`scheduledDosesToday`). It reads `visibleTasks()`, so it is exactly what Today
shows rather than a second list, and its checkbox completes the task through the
store like any other. How many doses and how often are on each medication's own
page, not in the list: the list is for what to take.

A medication first recorded in the last `MILESTONE_OFFER_DAYS` with no milestone
naming it gets an offer to mark that day (`milestoneOffers`). This is the
honest form of "is it helping": `milestoneMoodContrast` compares two stretches
of time, not days taken against days not, so it is not the backwards
comparison above. The offers are one short list under the day's doses, with one
"Not now" that clears all of them; it is still remembered per medicine
(`medication_milestone_dismissed`), so a medicine started later is offered.

### The summary for a visit

`medicationSummary.ts` lays out a range of doses for a clinician to read, as a
PDF (`expo-print`, always light, since it is paper) or as text to paste into a
portal. It is the other half of the export's "nothing derived leaves" rule,
not an exception to it: **a figure may be derived here as long as it states
what it counts.**

- No usual dose. Amounts are a breakdown ("400 mg ×24, 200 mg ×7"), or for a
  scheduled dose that changed a few times a timeline ("50 mg (Jul 10 to Aug
  20), then 100 mg (Aug 21 to Oct 8)").
- No adherence percentage. A "days it was due" denominator is a guess for
  anything not taken daily, so a scheduled medicine is "recorded 84 times,
  marked missed 4 times" (`missedCountsByMedication`).
- A limit is "Limit you set", with the day it was set when that is inside the
  range, and "Sooner than that" is omitted when the limit post-dates the range
  rather than claiming "Never".
- Medicines are chosen per summary, current ones ticked: a summary for one
  specialist need not list what another prescribed. Archived ones appear only
  with doses in the range, unticked.
- The name is typed for that summary and never stored.
- "Since last" starts the day after the last one shared
  (`medication_summary_last`), so two in a row never count a dose twice.

It never puts a medicine against a symptom or a mood, for the reason above.

## Phone use: a ladder of thresholds, because the app cannot read minutes

**Mood Insights compares mood with phone use, and the use is an approximation
built from what iOS will report.** iOS gives usage numbers only to a sandboxed
report extension that has no route back to the app (see the header of
`targets/todo-activity-monitor/TodoActivityMonitor.swift`). The monitor extension
can say that a threshold was crossed. So `src/utils/screenTimeUsage.ts` arms a
ladder of thresholds, one every 30 minutes up to ten hours, over the apps chosen
under the reserved `usage` app group, and a day's reading is the highest rung
that fired. It is a floor in 30 minute steps, never a measurement, which is why
the card says "over 4 hours" and the screen says "in 30 minute steps". The
rungs ride the existing rule and crossing pipeline as rule ids `usage:<minutes>`;
`useScreenTimeStore.refresh` splits them off before `checkScreenTimeTasks` can
spend them.

Decisions worth not re-deriving:

- **A day with no row is absent, not zero.** A day gets a row (0) only when the
  monitor was armed on it, so a day nobody watched stays unknown (rule 3 above).
  `buildMoodDays` decorates days that exist and never creates one, like a health
  reading, and `screenTimeMoodContrasts` leaves a day with no reading out of both
  groups.
- **The day comes from the instant the extension woke, not the stamped day key.**
  The extension can't read `dayResetTime`, and its `dayKey` is only the day the
  app last armed the monitor, which goes stale if the app isn't opened. Crossings
  carry `atSeconds` and the app files them under `logicalDayStart`. The
  extension's duplicate check includes the calendar day of the wake for the same
  reason.
- **A re-arm must not reset what iOS has counted, and nobody has confirmed that
  it doesn't.** The rungs use `includesPastActivity: true` (iOS 17.4+), and the
  store leaves an armed ladder alone unless the day, the rungs or the chosen apps
  changed. On iOS before 17.4 a re-arm may restart the count, so a rung can be
  late. Not verified on a device.
- **The readings sync with the health record; the switch does not.**
  `screen_time_days` is in `SYNC_TRACKED_TABLES`, keyed on the day, and in
  `HEALTH_SYNC_TABLES` (withheld from iCloud, sent to the sync server with the
  other health logs) and `BACKUP_TABLES`. That is what lets the MCP server's
  `mood_insights` return `byScreenTime`. Two phones recording the same day keep
  whichever wrote last. `dbRaiseScreenTimeDay` updates only when it raises the
  reading, because every UPDATE restamps a synced row and the app marks today
  watched on every foreground. `screenTimeUsage` stays device-local (not in the
  synced settings list): the monitor and its Screen Time authorization belong to
  one phone, so the card is hidden on a phone where it is off even if readings
  arrived from another.
- **Arming can fail and the app says so.** `startMonitoring` returns false when
  iOS throws (too many events or activities); the settings row then says it
  couldn't start. The ladder adds up to twenty events and Apple publishes no
  limit.
- **Turning the switch off deletes the readings**, from the switch only
  (`clearUsage`), never from a settings change: demo mode swaps settings under the
  store and a clear fired by that would run against whichever database is open.

## Mood against what you ate

The food log is the third dataset the insights read, after the task history and
Apple Health, and it arrives on the same terms as Health: `foodDayInputs`
(`nutritionStats.ts`) hands `buildMoodDays` a row per day, and those rows
**decorate days that already exist and never create one**.

The reason differs from Health's and is worth having written down, because the
obvious objection is a good one. A step count is ambient — recorded whether or
not anybody was paying attention — which is exactly why folding ninety of them
in must not conjure ninety days into the set. A food entry is nothing of the
sort: somebody typed it. It still stays out of the union, because the union is
what `completed: 0` is charged against, and a day somebody logged lunch on and
finished nothing is not evidence about their task load. Nothing is lost by it:
every read needs a mood or a completion beside it anyway, so a food-only day has
nothing to be paired with.

**Two rules decide whether a day gets a row at all**, both enforced in
`foodDayInputs` and both about the same thing — a figure that looks like a
measurement and isn't.

- **A day logged past one meal, or no row.** This is the one that matters.
  `nutritionStats.ts` already refuses a one-meal day from its own averages
  ("a smaller number that is not a smaller day"); paired against a mood, that
  same wrong number does considerably more damage, because it is how "your mood
  is lower on the days you eat less" gets manufactured out of the days somebody
  stopped logging at 11am. It is rule 3 above with a second face: an unlogged day
  is an obvious hole, where a half-logged day arrives looking like a small
  number. One constant (`COMPLETE_DAY_SLOTS`) answers for both readers, because
  a day either stands for a day's eating or it doesn't.
- **A day marked as not fully logged is no row either** (`food_unlogged_days`, the food log's
  ••• menu). The meal count can't see a skipped dinner after a logged lunch. Every function in
  `nutritionStats.ts` that decides which days count takes those days as a required argument.
- **A nutrient only counts for a day every entry stated.** A total covering five
  of seven entries is fine on the day's own card, where tapping a row lists the
  entries behind it. Across days there is nowhere to show that and the
  coverage varies day to day, so the variation reads as variation in the food.
  Stats' per-nutrient averages (`nutrientAverages`) apply the same rule for the
  same reason, since a month's average is an across-days read too; there, the
  day's water is left out of the count and feeds only the water row.

Unlike the averages on Stats, **today is kept**: that window stops at yesterday
because a partial day drags a mean down, and this one is paired rather than
averaged with the two-meal bar already asking that question. The EATING card's
two plain figures ("calories a day", "protein a day") are the exception, because
they are averages rather than pairings: `finishedDaysAverage` leaves today out
as Stats does, and shows nothing below `MIN_PAIRED_DAYS` days, so a first
afternoon of logging no longer reads as "900 calories a day".

**The vocabulary is two nutrients and that is a cap, not a starting point.**
`NUTRIENT_INSIGHT_KEYS` is calories and sugar. Caffeine was cut because an absent
caffeine figure is not a zero and a stated one often isn't either, and protein
because nobody holds a hypothesis about protein and mood; the constant's own
comment says why each one should stay out. Ten nutrients
against two outcomes would be twenty comparisons over the same thirty-odd days,
and at that width a couple land at something eye-catching by arithmetic alone —
`MIN_PAIRED_DAYS` guards each comparison from being built on too little, and
nothing guards a screenful of them from the one that happened to hit. Widening
it is a real feature decision each time, on the same terms this note sets for
the log sheet's one auto-suggestion.

`nutrientInsight` and `healthInsight` are two typed doors onto one body
(`insightFor`), which is what stops the rules drifting apart between an activity
reading and a nutrient. Two cautions are particular to this axis, neither
fixable and both reasons the copy stays descriptive: the day is one bucket, so
an evening mood entry sits inside a total that includes the dinner eaten after
it; and what somebody logs is not what somebody ate, so a person who logs more
carefully when they feel better has a correlation here that is about their
logging.

**`foodMoodContrasts` is the medication argument pointed at the plate.** That
section above exists because a tablet or a walk is already a repeating task
here, so "how do the days I take it compare" needs no second vocabulary. A food
you ate is already a food log entry here, for the same reason and with the same
payoff: this is the elimination-diet question, and every symptom tracker that
asks it makes you keep a whole separate food diary next to the log you were
already keeping. Grouped by what each entry *is* (`foodKeyResolver` in
`nutritionStats.ts`): a linked entry by its catalog row or recipe, and only an
unlinked one by its label.

That used to be the label for everything, for a reason that still holds where
it applies: `itemId` and `recipeId` are null for anything typed in or estimated,
and keying on them alone would drop every hand-entered food. It stopped holding
where the link is there (#2947). The entry picker offers an item and each of its
boxes as separate rows ("Bread" and "Bread, Dave's Killer 21 grain"), so a
person testing bread against headaches logged whichever was on top, and the
branded days landed in plain bread's "didn't" group: bread days compared
against bread days, in the one read somebody might change their diet over. So a
box counts as its item (eating a pot of yogurt is eating yogurt, the same call
`foodLogRecents.ts` makes), a dish is its recipe across a rename, and an
unlinked label joins the row a linked entry was logged under by that same name,
so "bread" typed by hand still counts as Bread. A label that linked entries
carry for two different rows stays a label rather than guessing between them.
The screens name a key through `foodKeyNames`, by the row's or recipe's current
name, and `mostLoggedFoods` on Stats groups the same way.

Its second gate is the one that makes the answer mean anything: it runs over
`foodPairedDays`, not `pairedDays`, so "the days you didn't eat it" is days the
log would have said so. Against every mood day, this read would really be "the
days I logged my food against the days I didn't", with a food's name on it.

**It is behind `kitchenEnabled`**, which the Insights screen checks exactly as it
checks `healthReadEnabled` for the readings: the whole food half of the app is
behind that switch, and reading a log somebody has switched away from to tell
them about their eating is the same mistake as reading Health without
permission.

**The nutrient vocabulary has one deliberate hole, and caffeine is it.**
Caffeine has the best same-day mechanism of anything on the list and it is what
people actually wonder about, so it is the first thing anybody will try to add.
It cannot work: the coverage rule needs every entry on a day to state a nutrient,
and almost nothing states caffeine, so a day of coffee, toast and pasta carries
one figure out of three. `nutritionParse.ts` reaches the same conclusion from the
other end, throwing away a *stated* caffeine zero from Open Food Facts
(`OFF_UNINFORMATIVE_ZERO`) as untrustworthy. Adding the key back ships a row that
silently never appears; making it appear means summing absent caffeine as zero,
which `foodLog.ts` refuses outright. The demo seed keeps a coffee panel that
states caffeine precisely so this is visible rather than theoretical.

**Alcohol is the one key that is not a food** (`ALCOHOL_DAY_KEY`, added by `foodDayInputs`). "Alcohol" is every
lager and margarita at once, so keyed by label it would split one habit across a dozen names and leave each
below `MIN_CONTRAST_DAYS`. A day carries it when any entry states alcohol above zero, and it rides the same two
gates as a food: a day logged past one meal, and `MIN_CONTRAST_DAYS` on both sides. So the "without" group is
days that were logged and stated none, which is as honest as the log lets it be, and the card's own caution
applies in full: a drink nobody logged reads as no drink. It is how the Insights screen and a symptom's page answer
"is it the days I drink", and it is deliberately not a nutrient insight: alcohol is not in
`NUTRIENT_INSIGHT_KEYS`, for caffeine's reason (it is stated on drinking days and on nothing else), and Stats
leaves it out of its per-day averages for the same one.

## A symptom against what you ate

`symptomFoodContrasts` is the elimination-diet question, and **the most loaded
read in the app.** It is one step past `foodMoodContrasts` in what somebody might
do about it: a mood comparison invites a shrug, and "you logged a headache on
most of the days you ate bread" invites somebody to stop eating bread. Which is
the reason it exists rather than the reason to leave it out. A person tracking a
symptom is already forming that hypothesis, and every symptom tracker that
supports it makes them keep a second food diary next to the log they already
keep. Four things hold it:

- **It is scoped to one symptom somebody opened.** It lives on
  `SymptomDetailScreen` and takes the symptom as an argument, rather than
  searching every symptom against every food for whatever pair happens to land.
  Ten symptoms against twenty foods is two hundred comparisons and a guaranteed
  finding; this is one question a person asked.
- **`symptomFoodDays`, not `foodPairedDays`.** The food-log bar is the same, but
  the day must also carry a log entry (`hasMoodEntry`) or its silence reads as a
  day without the symptom. This is rule 3 in the place it does the most damage:
  a symptom is a *presence*, so absence-of-record and absence-of-symptom look
  identical unless something insists on the difference. Every other read here is
  safe by accident, because `pairedDays` needs a number. What stays unfixable is
  self-report itself: a day somebody logged a mood on and did not bother
  recording a headache reads as headache-free.
- **Days, never percentages.** `RateContrast` carries `withHits`/`withDays`
  alongside the rates so a caller cannot render "67% against 14%" without the
  sample it came from. It is its own type rather than a `GroupContrast` with a
  frequency in `moodWith`, because a mean and a rate rendered by the same code is
  how one gets shown as the other.
- **It is drawn as a pair of bars, and that decided how every other contrast
  here is drawn too.** A rate on each side meant a row reading "3 of 6 vs 1 of
  9", and four numbers on a line is arithmetic the eye cannot do. `ContrastBars`
  (see CLAUDE.md's primitives list) is the answer, and the five mood contrasts
  moved onto it so the whole feature reads one way. `moodBarFraction` is
  anchored at zero rather than at 1, because the scale that starts at the bottom
  of the mood range turns a twentieth of the scale into a fifth of the track —
  this file refuses to overstate a comparison in words, so a bar may not do it in
  pixels.
- **It counts and never causes**, and the card says so in those words: it cannot
  tell a food apart from everything else about the days that food was eaten on.

The demo seeds coffee on three of the four hard days and three ordinary ones,
deliberately not all four. A clean sweep ("4 of 4 against 0 of 11") would read as
a proof, and a demo of an association has no business looking like one, least of
all for the read somebody might act on medically.

## Since your last entry

`MoodLog.change` (`worse` / `same` / `better`, column `mood_change`) is a second answer beside
the mood, for the day a 3 is the honest number but it is a different 3 from an hour ago. Four
rules hold it:

- **It is never a mood and never derived.** It is what the person said, stored as said. Nothing
  computes it from two moods, nothing converts it to a number, and `dayMoodAverage`, the
  contrasts and every `moodInsights.ts` read leave it out, so the fixed 1..5 scale keeps its
  comparability. It is shown on history rows and written to the export (`Since last entry`) as
  the person's own word, the same "what leaves is what was typed" rule the export already has.
- **It is only asked where it means something.** `changeAnchorFor` picks the most recent
  earlier entry *with a mood* inside the current logical day (it takes the day start, `getDayStart`, so
  it follows `dayResetTime`, never midnight or a 24-hour window). On a new day, or with none,
  the sheet does not show the row, because "better than last time" from yesterday is not a
  claim about last time. A new entry for a backdated day has no anchor and the row is hidden.
  It is also hidden unless the mood picked is the same level as the anchor's (`asksChange`): a
  different level already says which way it moved, and the row is for the day a 3 is a different
  3. An entry that already holds an answer keeps showing the row when edited, so it can be seen
  and cleared.
- **The sheet says what it is measured against** ("Last entry: Low, 3 hours ago") and the
  answer is dropped on save if the row stopped showing, so an answer is never saved unseen.
- **It counts as content.** A change with no mood is a complete entry, the same as a bare note
  or a symptom alone; an absent mood is still absent, never a 3.

It is optional, nothing starts selected, and tapping the chosen answer clears it. The Mood
screen shows one read of it: a tally of the last fourteen days (`changeTally`), a count of one
thing with no minimum, hidden when there are no answers. Nothing compares it with anything else;
a comparison (what tends to come before a "better") would be a claim about trends, which the
rules above under "What the insights are allowed to claim" apply to in full.

## Dreams and longer writing live in the journal

They used to be fields on the entry (a large note the sheet opened on, and a
dream beside it). Both moved out to their own log, and the entry keeps a short
note; see `docs/arch/journal.md` for why and for how existing dreams moved.

## Getting it off the device

`moodExport.ts` writes the log as CSV and hands it to the share sheet. This note
says elsewhere that the app must not fold two spellings of a symptom together
because the chart is one somebody may be about to show a doctor — and until this
existed there was no way to show anybody anything. A backup is the wrong shape
twice over: it is JSON for `parseBackup` to restore from, and it is the whole
database, so handing one to a clinician means handing over the shopping list and
everybody's birthday too.

- **One row per entry, and no day is collapsed.** A screen averages a day
  because a screen has to show one number. A record has no such excuse, and the
  morning that was fine is part of what happened.
- **Oldest first**, unlike every list in the app. A record is read forwards.
- **Nothing derived, and above all nothing from `moodInsights.ts`.** Those are
  associations that carry their sample size and their hedging in the UI around
  them; a spreadsheet cell holding "moderate" with none of that is exactly the
  overclaim the association-not-cause rule exists to prevent. What leaves the
  device is what the user typed.
- **The scale is spelled out** — the number and its label, severity as its word
  — because "2" means nothing on a page on its own.
- The file goes to the cache and is deleted the moment the share sheet closes,
  exactly as the backup export does. A health record accumulating silently in
  the app's own storage would be a second copy of the most sensitive thing here.

## Looking back, and the note

The log sheet opens on the mood, with symptoms and tags below it and the note
folded behind "Add a note" at the bottom: longer writing has its own place in
the journal (`docs/arch/journal.md`). An entry's row still prints the note at
body size in the primary text color, since what a person wrote is the part of
an entry worth reading back.

`lookBacks` (`moodHistory.ts`) powers the Mood screen's LOOKING BACK card: days
you wrote on, a month, three, six and then each year back. Three rules hold it:

- **Only entries with words count.** A mood with no note from a year ago is a
  number with nothing to say, not something to resurface.
- **A day with nothing is absent.** No placeholder, no "you didn't write
  here", and the card disappears when there is nothing at all (rule 3 above).
- **It reads and never interprets.** No comparison with today's mood and no
  "you were happier then". That would be a claim about the person, and notes
  stay out of `moodInsights.ts` entirely.

The rest of the diary reading is the same posture, not new features:

- **A day opens as a page** (`MoodDayScreen`, from a history day header or a
  Looking back row): the date, then that day's entries in the order they
  happened, the mood as a small marker by the time, symptoms and tags as quiet
  footnotes. **No day average is printed** (a number nobody logged, see
  `groupLogsByDay`) and nothing is compared with another day. Paging skips days
  with nothing logged (`adjacentLogDays`) rather than drawing blank pages.
- **Search reads notes only** (`searchMoodLogs`), by plain substring with every
  word required. Symptoms and tags already have chips; matching them here too
  would make "head" answer with every headache whether or not the word was
  written, and fuzzier matching is the `symptomKey` refusal again. "Has a note"
  is a switch in the filter that ANDs with the rest.
- **Writing prompts belong to the journal now** (`JOURNAL_PROMPTS` in
  `journal.ts`), offered on request over an empty page under the same rules:
  questions only, never written into the entry, none naming a feeling.

## Backdating, and the picker's new ceiling

`addLog` takes an optional instant; the sheet's Day row is how a person reaches
it. The day you forgot to log is the obvious thing to want, and without the row
a missed day was unloggable for good.

Two rules hold it:

- **The Day row shows only for a *new* entry.** `updateLog` deliberately cannot
  move `dayKey` or `loggedAt` (see above), so offering to change the day while
  editing would be a control that silently does nothing.
- **`WhenPicker` gained `allowFuture`, the exact mirror of `allowPast`.** An
  entry records how a day went and Thursday has not gone yet, so the mood sheet
  is the first caller to pass `allowFuture={false}`: the grid dims future cells,
  the forward chevron stops at this month, the natural-language field refuses a
  future date, and the Tomorrow quick button is hidden rather than left offering
  a day the grid won't take. The ceiling helpers (`isDayAfter`,
  `clampMonthToLatest`, `canPageToNextMonth`) sit beside the floor ones in
  `calendarGrid.ts`, written as their own trio rather than generalising both
  into a range — the two are always used independently.

A backdated entry records **noon** on the picked day, for the reason
`StuckScreen` parks its dates there: a date on a day boundary can be dragged
across it by a timezone or a DST hour, and which day it belongs to is the one
thing this entry must get right. And only a *today* entry completes the daily
check-in task — filling in the day you missed is not today's check-in.

## The one place it reaches back into Today

`lowMoodDeloadNote` puts one line under "Lighten today" in the Today options
menu, and the same line at the top of `DeloadSheet`, while a low run is going.
That is the whole of the feedback loop, and the shape is the argument. Three
things it deliberately is not:

- **Not a banner.** `ProjectNudgeBanner` was removed for good reasons: a strip
  above the list can't be deferred or dismissed per-thing and holds the header
  slot whether or not now is the moment. This is a line inside a menu the user
  opened, next to an action they were already considering, so it cannot nag.
- **Not a second nudge task.** `moodNudge` is the generator, and its rule is one
  task a week at the very most.
- **Not a change to what the deload plan pre-checks.** This was the tempting
  version: let a low run auto-check the soft-blocked rows too. Those blockers
  are `streak`, `started`, `high-priority` and `people` — so that version breaks
  a twelve-day streak, or moves something somebody else is waiting on, because
  you tapped a 2 three times. **Offering the sheet is help; deciding what comes
  off the day is not the app's call.** Don't wire the run into
  `buildDeloadPlan`'s defaults.

It needs no settings switch of its own: it appears only if you have been logging,
only inside a menu you opened, and it adds no row anywhere.

## Milestones — a before/after split, not a with/without one

`Milestone` answers a different question from everything above it in this
file: not "does this thing being present change my mood" but "did something
change on this day". Starting or stopping a medicine, a new job, moving
house — a dated marker read as a before/after split against the mood log,
rather than a with/without one.

**Its own entity, mirroring `PersonNote` rather than `MoodLog`.** A milestone
is closer to "a dated fact with its own lifecycle" than to "an entry stamped
with an instant several times a day" — there is exactly one of it per event,
not several a day, and its date is something the user picks rather than
something derived from `dayResetTime` at write time. So it is `{ id, label,
date, createdAt }`, CRUD in its own store (`useMilestoneStore`) and its own
table (`milestones`), the same shape `usePersonNoteStore`/`person_notes` take
and for the identical reason: a row with its own lifecycle that nothing else
points at.

**No fixed vocabulary, and deliberately no attempt to pair a "Started X" with
a later "Stopped X".** Same freeform call `LoggedSymptom` and `contextTags`
make, and the same reason `symptomKey` refuses fuzzy matching: guessing that
two labels name the same underlying change and silently merging them folds
two different questions — "how were things before I started" and "how were
things before I stopped" — into one chart. Each milestone is its own single
split point; recording both ends of a change is two milestones, each read on
its own.

**No archive column, unlike `PersonNote`.** A stale `PersonNote` is kept
around because staleness is itself part of what the note means (a birthday
note about someone you've stopped seeing degrades gracefully by going quiet
rather than by being deleted). A milestone has no equivalent "gone stale"
state — it is a fact about one day in the past, so a wrong one is edited or
deleted, never filed away.

**The date is required and noon-anchored, unlike `PersonNote.relevantOn`.**
A `PersonNote` can be about no particular day; a milestone *is* its day — it
is the split point every before/after read is built from, so there is no
"any time" state for it to have and `MilestoneSheet` gives it no way to
clear the date. Noon on the picked day is the same anchor `WhenPicker`
already gives a picked date and a backdated mood entry uses for the same
reason: a timezone or DST boundary must not drag the split point onto the
wrong calendar day.

**`milestoneMoodContrast` doesn't go through `contrastsFor`.** Every other
contrast in `moodInsights.ts` loops over a vocabulary of labels and produces
one row per label ("for each category…", "for each symptom…"). A milestone
names exactly one split point, not a set of labels, so it's its own function
with its own `MilestoneContrast` return type — `beforeDays`/`afterDays`/
`moodBefore`/`moodAfter`/`delta` in place of `GroupContrast`'s
`label`/`withDays`/`withoutDays`/`moodWith`/`moodWithout`, because "before"
and "after" read better in copy than "with" and "without" do for a date
split, and there is no `label` to iterate since the card already knows which
milestone it's drawing. Same gates as everywhere else: `MIN_PAIRED_DAYS`
before any comparison is offered at all, `MIN_CONTRAST_DAYS` on each side of
the split. **The milestone's own day counts as "after"**: it dates the day
the thing started or stopped, not the day it took effect.

**`trainingDayMoodContrast` is one `contrastsFor` row, with two rules of its own**
(docs/arch/workouts.md). A training day is a workout the app itself logged and
finished, never a Health workout: a day with no Health workout is ambiguous in
the way every Health absence is, so it could not honestly be called a rest day.
And a rest day is a day with a mood logged **on or after the first logged
workout**. Before that the person wasn't using the workout log at all, so every
one of those days would read as a rest day, and the contrast would say when
they started the feature rather than anything about rest. The usual gates
apply on top (`MIN_PAIRED_DAYS` counted from that first workout,
`MIN_CONTRAST_DAYS` each side), a day with a workout but no mood is on neither
side, and the caption says it doesn't show cause and effect, because people
tend to train on days they already feel well.

**The Experiments screen's MILESTONES card is a directory, like the Symptoms screen, not a
ranked top-four like the with/without cards above it.** Every milestone the
user has logged gets its own row — either a `ContrastBars` "Before"/"After"
row once it has enough days on each side, or a plain link row saying so
isn't possible yet — because a milestone the user typed in has to be findable
regardless of whether the data behind it has caught up, the same reasoning
`symptomStats`' directory exists beside the gated `symptomMoodContrasts`
rows.

## A finer rating for the symptoms you log every day

A symptom that sits at "mild" in every check-in has no room on a three-step
scale to show a small change. `LoggedSymptom.rating` (a whole number 1..10) is
the extra grain, and it is optional per symptom, per entry.

- **The severity is always still stored, derived from the rating**
  (`severityForRating`: 1-3 mild, 4-6 moderate, 7-10 severe). Every read built
  on the three levels (`daySymptoms`, the symptom page, the CSV, the MCP) keeps
  working with no knowledge of ratings. A tap on the three levels after a rating
  drops the rating (`withSymptom`), since the two would otherwise disagree.
- **0 is never stored.** "None right now" is the symptom being absent from the
  entry, the same as every other symptom not picked. So an untouched slider and
  a slider at 0 record the same thing, and a rating average is over the days it
  was rated, like the severity average is over the days it was logged.
- **It lives in the symptom's JSON**, so there is no migration, and sync and
  backup carry it as part of the row. `cleanSymptoms` and `daySymptoms` are the
  places that rebuild a symptom and must copy `rating` through; read it with
  `ratingOf`, which refuses anything that isn't a whole number 1..10.
- **Which symptoms get a slider is `pinnedSymptoms`**, a setting that syncs with
  the health record (`HEALTH_SYNC_SETTING_KEYS`), holding names (`pinnedSymptoms.ts`), matched by `symptomKey`. It is a list because the
  vocabulary is derived from entries and has no row to hold a flag. You pin one
  by holding a symptom in the check-in, which opens a menu: holding a picked
  chip used to remove it, and that is now the menu's second row.
- **A rated symptom's mean is its own line**, never merged with the severity
  mean (`ratingAverageLine` beside `severityAverageLine`): they are different
  scales, and a mean of the two is a number nobody gave. `SymptomSide` carries
  `daysRated` and `averageRating` for it.
- **The symptom page draws a rated symptom on its own 0 to 10 chart**
  (`symptomRatingOnDay`), under the level chart and only when a day in the last
  fortnight was rated. The two are never one chart: a day with only a level has
  no bar on the rated one, and the level chart keeps its three steps.
- **Search can log a rating** ("log brain fog 6") for a pinned symptom only, via
  `parseSymptomPhrase`'s `rating`. A number that is part of a name the log
  already has ("Vitamin 3 rash") stays part of the name, and a number on a
  symptom with no slider offers no row at all rather than a level nobody chose.
- **A slider can show a symptom that only has a level.** An older entry, or one
  set with the tap, opens on its level as a word with a hollow thumb, so the
  sheet never claims "None" for a symptom the entry holds.

## Reading from each day's first check-in

Mood moves through a day, and a morning symptom (the hangover-like headache
that is worst at 8 AM) is averaged away by the evening entries beside it.
`firstMoodEntries` keeps each day's earliest entry that has a mood, and an
experiment's read or a milestone's contrast runs on that instead of on every
entry. It is the one switch, "First of each day" on the experiment page and the
milestone list, and `firstCheckInOnly` on `list_experiments`.

- **Symptom-only entries are skipped, not the day's first.** A quick "lightheaded
  on standing" at 7 AM would otherwise become the morning check-in and hide the
  real one. The cost is that a day with only such entries is absent from this
  read, never a zero.
- **It orders by `loggedAt`, and a backdated entry is stamped at noon**, so it
  can be a day's first when nothing earlier was logged that day. There is no way
  to tell one from a real noon entry.
- **It filters entries, then runs the same read.** `experimentResult` and
  `buildMoodDays` are untouched, so every minimum-days rule above holds as it
  did, and a stretch that thins out under it reports "not enough days" rather
  than a number.

## Experiments — a bounded stretch against the one before it

`Experiment` answers "I'm going to try this for four weeks: does it help?",
which a milestone can't: a milestone is one split point whose "after" runs to
today, so it has no end, no baseline of its own, and nothing to say about
symptoms. The read is `experimentResult` (`src/utils/experiments.ts`), and the
app's experiment page and the MCP's `list_experiments` both call it.

**Its own entity, not a milestone with an end date.** It carries a start, an
end, the symptoms it is meant to change and what is expected, and it has a
state (not started, running, finished) that drives the Experiments screen's list and
the page. Folding that into `Milestone` would have made every milestone
reader ask which kind it is holding. Same shape otherwise: its own table
(`experiments`), CRUD-only store (`useExperimentStore`), tracked for sync and
in `HEALTH_SYNC_TABLES` beside milestones, for the same reasons.

**`Experiment.startedAt` is the moment it was started, when that was today** (`startedAtFor`, set by the
store's `addExperiment`/`startExperiment`). Entries logged on the first day before that moment are in
neither stretch: the baseline ends the day before, and `experimentResult` drops them from "during" (a
symptom's first-logged day still reads them, since it says when you began recording it). A backdated
start, a move of the first day, and an experiment from before this existed have null, so the whole
first day counts. Claude can set or forget it afterwards (`update_experiment`'s `startedAt`, refused
off the first day), the only way to give an experiment from before this existed its start time.

**The baseline is the same number of days, ending the day before it starts.**
There is no setting for it. Equal stretches compare like with like (a
four-week experiment against a fortnight would weigh a quieter or busier
patch twice as heavily on one side) and leave nothing to choose in the sheet.
The length is a preset (1, 2, 4 or 8 weeks) or a picked last day, and is
stored as the last day.

**Same three rules as `moodInsights.ts`.** Only days with an entry count on
either side; mood needs days with a mood. Nothing is compared below
`MIN_CONTRAST_DAYS` on each side and `MIN_PAIRED_DAYS` across both. A
symptom is counted only from the first day it was ever logged, as
`contrastsFor` does: the days before that are days it wasn't being recorded,
not days without it. A symptom is read as the share of logged days it was on,
at each day's worst severity (`daySymptoms`' rule), with the mean severity on
those days beside it to one decimal (`severityAverageLine`), not as a word: the
words round to a level, so 1.6 and 2.4 both read "moderate" and hide a real rise.

**Symptoms picked in advance are shown apart from the rest, and that split is
the point.** Comparing a dozen symptoms after the fact will turn up one that
moved by chance, and naming in advance what the change should affect is what
makes it a test rather than a search. The unpicked ones are still shown, under
OTHER SYMPTOMS with a caption saying so, because an effect nobody predicted is
worth seeing too. Only the comparable ones that turned up in either stretch are
listed there; a picked one is always listed, with why it can't be compared yet.

**Everything else that changed in those days is named on the page**
(`overlappingChanges`): a milestone dated in the baseline or the experiment,
and any other experiment overlapping it. The comparison is between two
stretches of time and can't separate this change from the others in them.

**Deleting an experiment touches nothing else.** It points at no entries, and
no entry points at it.

**A finished one shows its result on the Experiments screen** (`experimentSummary`):
mood, then up to two picked symptoms that can be compared, as the share of
logged days each was on. Unpicked symptoms stay on the page, beside the
caption about chance; a list row has no room for that caveat.

**Ending early is setting the last day to today** ("End it today" in the
sheet, `canEndToday`; `update_experiment` with today's date over MCP). The
baseline shortens with it, since it is always the same length.

**The finish notice fires the morning after the last day**
(`experimentNoticeAt`): the start of active hours on that logical day, pushed
past quiet hours. It names the experiment and says where to look, never a
result, which keeps changing as late entries come in. Experiments sync, so
each phone schedules its own from the rows it holds (`syncExperimentNotices`,
run by the app-level `useExperimentNotices` on every change to the rows or
the settings that place it), and it sends nothing in demo mode. A tap opens
the experiment's page.

## Planned, and started by a task

An experiment can be planned before its first day is known (a prescription still to arrive, a
referral to wait for). **A planned one has `startDate: null`, not a status field**: status is
derived from the dates (`experimentStatus`: planned, upcoming, running, finished), so there is no
second value to fall out of step with them. It has no span, no baseline, no comparison and no
finish notice; `days` is the length it gets when started. `experiments.start_date` and `end_date`
are NOT NULL and SQLite cannot relax that with an ALTER, so the db stores a missing day as `''`
and maps it back to null in `rowToExperiment` (`dayColumn`); the type never shows the sentinel.

**Starting sets the first day and places the last from `days`** (`startExperiment`), today by
default or an earlier day for "I actually started 3 days ago", so the baseline counts back from
the real start. A start day in the future is allowed in the app (it reads as upcoming) and
refused over MCP, which has no reason to make one.

**An open-ended one has a start and no last day** (`days: null`) and runs until it is stopped
(`stopExperiment`, "Stop experiment"). While it runs its span ends at today, so its baseline is as
long as it has run so far and grows with it: the comparison shifts a little each day, which is the
price of keeping the "same number of days before" rule. Stopping fixes both, and the usual
minimum-days gates then decide whether anything can be shown, so one stopped after two days says
there is not enough to compare. A fixed-length one ended early is the same write ("End it today").

**A task starts it, and checking the task off does not** (`Task.experimentId`,
`src/utils/experimentLink.ts`, modeled on `templateId`). The row shows "Start <label>" while the
experiment is planned, "View experiment" once it has begun, and "Experiment not found" when it is
missing, which also covers an experiment that is not on this phone (tasks sync everywhere,
experiments only with the health logs). Tapping Start begins it today and checks the task off; a
plain check-off asks "Also start the experiment?", because the start day anchors the comparison
and a check-off done a day late, or to clear the list, would silently move it. Starting from the
Mood list or the experiment's page checks off the open tasks that point at it
(`startPlannedExperiment`, the one function every Start goes through). Staggering one change at a
time is the task's own `waitsOn`, not a second ordering on the experiment. Deleting an experiment
leaves the id on its tasks, and the delete confirmation says how many.

## Experiment photos

An experiment can track pictures as well as ratings (`Experiment.photoAngles`, `Experiment.photos`,
`src/utils/experimentPhotos.ts`, `ExperimentPhotos`): a hair-loss treatment or a lifting block is
judged by looking at it. Having at least one angle ("Hairline", "Crown") is what turns it on; there
is no separate switch. Each angle is its own series, and the page compares the last photo from the
baseline stretch (the same days every other read of an experiment uses) with the latest photo taken
during it, falling back to the first photo during it when none was taken before. A photo can be added
while it is still planned, which is how a baseline gets taken.

- **Photos never leave the device.** The files are in the `experiment-photos` folder and `photos` is
  a device-local column (`SYNC_DEVICE_LOCAL_COLUMNS`), the journal's rule. The image sync cannot
  follow the health-logs switch: it is not withheld by `HEALTH_SYNC_TABLES` (that gates rows only),
  iCloud would receive the files without the experiment row, and the sync server carries no files at
  all. They travel in a backup (`storedFileBackup.ts`). The angles are an ordinary synced field, so
  another device shows the angles and an empty series.
- **A photo carries `dayKey`, stamped when it is added** with the logical day, not derived from
  `takenAt` on read (the same rule as `MoodLog.dayKey`), so a 1 AM photo belongs to the day before.
- **A file is never deleted with its photo or its experiment**, for the undo's sake. The launch
  sweep (`sweepExperimentPhotos`) is the only delete, and it waits for the experiment store to have
  loaded, since an empty list that means "not read yet" would name no photo and take every file.
- **An angle that has photos can't be removed in the sheet**; removing the photos first is the way
  out, so no photo is left under a name nothing shows.
- **A check-in can carry the photo** (`CheckInPhotoCard` in `MoodLogSheet`): shown while an experiment
  that tracks photos is running, upcoming or planned (`photoTargets`), it files the picture under the
  chosen experiment and angle on Save. The photo's `dayKey` is the day it is filed, not the check-in's
  backdated day.
- **A dropped angle keeps its photos on the page** (`trackedAngles`): a synced edit or Claude can
  replace the angle list while the photos are on this phone, and they stay visible under their angle.
- **The MCP sees and sets the angles only** (`photoAngles` on an experiment, in `add_experiment`,
  `plan_experiment` and `update_experiment`). It cannot read the files, and its rules say so.
- **Demo mode seeds the angles, not photos**: a file has no store action to seed through.

## It syncs, and it hides

`mood_logs` is in `SYNC_TRACKED_TABLES`. Half a person's health record on each
phone, with every correlation computed off whichever half, is worse than the
Stats-history split `focus_session_log` is tracked to avoid. `milestones` is
tracked beside it for the same reason: a before/after split has to read the
same on every phone, or it isn't a fact about the person, just about which
device answered.

**But not through iCloud.** `mood_logs`, `milestones`, `experiments`, `medication_logs` and
`food_logs` are in `HEALTH_SYNC_TABLES`, which iCloud never receives (App Review
5.1.3(ii): no personal health information in iCloud), and which a sync server
receives only with "Include health logs" on. The settings that name a symptom
or a medicine go the same way (`HEALTH_SYNC_SETTING_KEYS`). So for somebody syncing through
iCloud alone, the split this section warns about is exactly what they get: each
phone holds the entries and milestones made on it. That was chosen knowingly
over the guideline risk, and the full reasoning is in `docs/arch/mcp-server.md`.

The Mood screen is a `contentScreen` in `simpleMode` — like People and Stacks,
it holds rows that live nowhere else, so hiding it while it holds any would
strand them. Insights, Symptoms and Experiments are content screens that follow
Mood's own count (`screenShown`).

And `checkMoodTasks` refuses to run in demo mode, like every other
time-triggered generator: demo mode swaps the database, so a demo session's
entries are fiction and a task written off them would persist there as a claim
about the real person.

## Check-ins

A check-in is a question asked some time after a dose or a food: "is your headache better, the same,
or worse?", answered from a notification button or an alert. It is the person's own record of how it
went, and it is shown beside the dose; **it is not a contrast.** The rule in "What it refuses to
compute" holds: nothing here compares an answer with the medicine, and the answers are not fed to
`moodInsights.ts`. Better/Same/Worse after an as-needed dose is the same reverse-causation trap, so
an answer is displayed and never aggregated into an "effectiveness" figure.

- **Its own table (`check_ins`), keyed on `source_kind` + `source_id`, not columns on the logs.** A
  saved meal writes several food entries but is one check-in, and an answer must not restamp the dose
  it follows for sync. `source_id` is provenance and may dangle; `askCheckIn` drops a question whose
  dose or food is gone.
- **Opt in per dose or food, in the sheet.** The quick button, the widget, Siri, task completions and
  the other doors never start one. The wait is the person's: `suggestedWaitMinutes` is a starting
  point for common over-the-counter names, typed by hand, never stated as advice.
- **The row is the store's, the phone is `checkInRecording.ts`'s.** The MCP replica reads the store
  and can't load notifications, so it only reads (`medicationCheckIn` on `list_medication_logs`).
- **The notification asks for permission first** (`allowCheckInNotification`) and is gated on demo
  mode like every scheduler. A tap is often a cold launch, so `answerCheckIn` and `askCheckIn` load
  the stores themselves.
- **Undoing a dose cancels its check-in** (`unrecordDose`). Not yet covered: a saved meal's one-tap
  log, the Describe path and the offline estimate queue start none, and a deleted food's
  notification still fires once before `askCheckIn` finds nothing to ask about.
