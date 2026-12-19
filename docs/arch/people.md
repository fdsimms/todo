# People: keeping in touch, without keeping score

The rules behind `Person`, `Task.personIds` and the birthday generator. Read
this before changing anything in the people area: most of what follows is a
list of things the feature deliberately does **not** do, and each one is the
reason a similar feature elsewhere is unpleasant to use.

Moved out of `CLAUDE.md` so it is read when it applies rather than on every
task. The rules here are strong defaults with the reasoning
attached: read the reason before deviating from one. Where this note and the
code disagree, the code is what ships, so fix the note.

---

## The problem this is solving around

The feature is easy to build. The reason to be careful is that almost every
existing take on it is unpleasant, and each one is unpleasant for a specific,
nameable reason:

- **They score people.** A health bar, a percentage, a streak. Something that
  can go down. A friendship becomes a number you are failing.
- **They rank people.** Sorting by "most neglected" turns reaching out into
  triage, and turns the list into a table of who you have let down worst.
- **They ask you to file people into tiers.** Sorting the people you love into
  castes is an unpleasant afternoon, and then the tiers sit there looking at you.
- **They make you declare a cadence.** Choosing "every 14 days" for your mother
  is a small confession, and then the app turns out to be right about it.
- **They bill you in guilt.** "94 days since Sarah", in red. Overdue is a word
  about debts, and a friend is not a creditor.
- **They demand data entry about your friends.** Logging every coffee is
  tedious, and the record starts to feel like surveillance rather than memory.

The governing idea, and it is not a new one in this codebase: **the app can
never know the state of a friendship. It only ever knows what got written down.
So it must never assert a state, only surface an observation with its reason
attached.** That is exactly the discipline `grocerySuggest.ts` applies to a
cupboard it cannot see into, where `probablyHaveReason` is a guess, recomputed
at read time, carrying the reason it thinks so, and asking rather than
asserting. Most of what follows is that idea pointed at a new noun.

## The seven rules

Each is anchored to a decision already made elsewhere in the app, which is the
argument for it: none of these is a new opinion.

**1. Lead with the good part. The gap is a side effect, never the headline.**
The primary artifact is a record of things you actually did together, not a
countdown to your next obligation. Same data, opposite feeling. The last-seen
date falls out of the history as its top row and is never computed and stored
as its own field, because the moment it is a field it becomes something to sort
by. *(The Logbook already exists; a person's history is that record, filtered.)*

**2. A date is a fact. A duration is a judgment.** "Last together: March 14"
helps you remember; "94 days ago" grades you. Dates and soft relative phrases
everywhere the number would arrive uninvited: list rows, generated task titles,
the widget, Search. **One exception, decided deliberately: the person's own
detail screen may state a day count plainly**, because opening it is an act of
going to look, and being told is what grades you. No colour meaning late, on
that screen either. Note that `describeProjectQuiet` renders the same thing for
projects, correctly, and that copying it onto a list row is the likeliest way
this still goes wrong.

**3. Nobody is added in bulk.** No address book import, not for privacy but
because pulling in 400 contacts is precisely what makes the feature cold: a
list you did not write, full of people you do not think about, which then has
to be sorted somehow. People are added one at a time, and the act of adding
somebody is the act of saying they matter. **That hand order is the only ranking
the feature contains**, the same rule `aisleOrder` and the category list follow,
and it is a flat view behind the People header's reorder button, not the
default. `PeopleScreen` opens as people then businesses (`Person.kind`), each
A to Z (`peopleSections` in `peopleList.ts`), because a name and a kind are
facts you typed and say nothing about anybody. A sort by anything that measures
people (recency, neglect, how often you see them) never is allowed. The rows
carry Call, Text, Email and link buttons for the details a person has
(`personContactActions`), under the name rather than beside it, and the first
three stamp a pending reach-out exactly as the person's own screen does.

**Pinning is the one grouping the list has, and it is the person's own act.**
`Person.pinned` (a pin on the person's own screen, never set by the app) lifts
somebody into a "Pinned" section above the others. It sits next to the "Never"
bullet about tiers and is allowed under it for the reasons pinning a task is:
it is one flag you set per person, nobody starts in it, there is no second
level, and pinned people are still A to Z among themselves, so it never ranks
anybody against anybody else. Anything that would sort or fill Pinned from how
often you see somebody is out for the same reason a neglect sort is.

**4. Every person starts with no cadence and no nudges.** `nudgeOptIn` is false
and `cadenceDays` is 0 on a new row, and nothing about a person may appear in
any nudge surface until that is explicitly changed. This is what keeps "who am
I neglecting" a question the app never asks, since most people have no cadence
to compare. *(`Project.nudgeOptIn`, word for word.)* The one carve-out is
`waitingFollowUp` ("Follow up with Gideon about…"): its subject is a task you
yourself marked as waiting on that person, not the friendship, and it ships off
behind its own setting.

**5. Better: let the app offer the cadence rather than asking for one.**
Declaring a frequency for a friend is the coldest interaction in the feature.
Once there is enough history to say so honestly, the app can offer it instead,
with the number coming from your own history rather than from an estimate of
how much you care. Needs a sample floor and the discipline to say nothing below
it. *(`rhythms.ts` exactly: `MIN_SAMPLES`, a plain-language reason on every
claim, abstaining rather than reporting a pattern two data points wide.)*

**6. A nudge is a row you can put off, never a surface that demands attention.**
Deferrable, deletable, and deleting one records "not now" rather than a verdict.
Nothing about people ever becomes a banner, a tab badge, or a count in a
header. *(The whole argument of `projectReviewTasks.ts`.)*

**7. Prefer remembering over measuring.** The valuable thing is not "maintain
relationship #4", it is "Tessa starts the new job in September, ask her about
it". Wherever a nudge can take its content from something you wrote rather than
from the clock, it should. The clock is only the trigger; the note is the
message.

## Never

Written down so a locally reasonable change has something to fail against.
Every one of these is a thing a similar app does.

- A score, streak, percentage, health bar, or any number that goes down.
- Sorting people by neglect, anywhere, including as a non-default option.
- Tiers, circles, or any grouping that ranks closeness.
- Bulk address book import, or any picker that shows the whole address book at
  once. Filling one person in from Contacts is fine, and is the intended way
  their birthday gets entered; see "Where the two lines actually fall" below.
- A day count anywhere but the person's own detail screen.
- Red, or any colour meaning late, on anything to do with a person.
- A banner, tab badge, or header count about people.
- Any reading of messages, call logs, or calendar **attendees**. Event *titles*
  are a different read and are in scope; again see below. Note that iOS offers
  no call-log or message read to refuse in the first place — see "Tapping Call
  or Text, and the question that follows" for what is available instead, and
  why recording the app's own button being tapped is not this rule bending.
- Anything leaving the device.

## Where the two lines actually fall

Two of the nevers above are narrower than they sound, and both have been read
as broader than intended, so they are worth stating positively.

**Contacts.** The objection is not to the system contact book, it is to a list
you did not write. Pulling in 400 people produces one, and it then has to be
sorted somehow, which is the whole disease. **Filling in one person from
Contacts is the opposite of that** — it is the same deliberate act as typing
their name, minus the typing, and it is how a birthday is meant to get entered
in the first place (iOS stores one as `{day, month, year?}`, which is exactly
the split `Person` uses, optional year included).

So the rule is about the picker's *default view*, not about a count: for a
full grant it opens on a search field with nothing under it, and there is no
"select all". You cannot bulk-select an address book you are never shown.
That is also simply the better control — a contact book is mostly dentists,
plumbers and someone from a wedding in 2019, so browsing it for the people
you love means wading through noise.

**A `'limited'` grant (iOS 18+'s own "Selected Contacts" access) is the one
case where that noise is already gone**, and the picker's default view flips
for it: iOS's own chooser is how the user picked that set, in the same
deliberate, one-at-a-time spirit rule 3 asks for — so it is a list they wrote,
not the address book this feature otherwise refuses to show. The sheet reads
it once on open and browses it directly, no query required; a full grant is
unaffected and still never reads without one. See "Filling one person in from
Contacts" below for exactly where that read is gated and how it lands.

**Calendar.** "Attendees" and "event titles" are different reads and only the
first is out. Attendees is a broad structured sweep of everyone you sit in a
room with, twelve-person work meetings included. A title is *what you typed
about your own plans*, and it is where the social ones actually live: most
dinners with a friend are "Dinner w/ Gideon" in your own calendar, not an
invite with an attendee list. The app already reads titles — `BusyEvent.title`
renders on Today as a context row — so this is a new read of data already in
memory rather than a new capability or a new permission.

What stays absolutely fixed is that **a guess is never written down**. The app
may notice that a past event's title contains the name of somebody already in
your list, and it may *offer* that as history on that person's own screen. It
may not decide it happened, and it may not extract a person it does not already
know about. That is `probablyHaveReason` and `pantryCheck` again: guess what you
cannot verify, carry the reason, and ask. An offer about the *past* (this
evening happened, with them) is a pull surface on a screen you navigated to on
purpose, never a prompt on Today, for the same reason the day count is allowed
in exactly one place. An offer about a *plan* is different, and may be a task
on Today once it is switched on (`eventDetails`, "Add details to events" in
Automations, off by default): it asks who an upcoming event is with, which the
title already says, and it claims nothing about what happened. It is still an
offer, a tap per person, and still only for people already on the list.

## The link is an array on the task, not a join table

The app has both patterns in use: `grocery_item_shops` is a real composite-key
join table, and `tags` / `recurrenceDays` / `chainItems` / `timeSegments` are
JSON arrays on the row. For people the array wins on one decisive argument:
**rows get copied constantly here.** `completeTask` spreads `...effective` onto
a recurrence successor, `buildSeriesRow` materialises a date set, chains spawn
steps, templates instantiate. A JSON column rides every one of those for free.
A join table needs explicit copy logic at each, and the failure mode is silent:
a recurring "Sunday call with Mom" that quietly stops being about Mom at the
second occurrence.

The price is that "every task naming Gideon" has no index behind it, and that is
what `peopleRegistry.ts` is for — the `blockerRegistry.ts` shape, a memoized
index rebuilt only when the store replaces its array. Answered by scanning it
would be O(n) per row per render, the same O(n²) `waitingCountFor` exists to
avoid.

**Ids are never cleaned up when a person is deleted.** Every reader is
resolve-or-shrug (`resolvePerson` returns undefined, `peopleOn` skips), the same
way `canBlock(undefined)` is false and chain walks stop on a missed lookup.
Rewriting rows a delete isn't otherwise touching costs more than shrugging does,
and the retention note makes the same call about `previousOccurrenceId`.

## An "@name" mention stays in the title

`matchPersonMentions` (`src/utils/parseTaskInput.ts`) is the one sigil-based
quick-add parser that doesn't strip its match. `#category`, a pasted link, a
phone number — all metadata, and all read fine gone from the title once
they're a structured field. A person is frequently the sentence's own object:
"Call Kelsey" parsed the usual way leaves "Call", which is worse than doing
nothing. So an "@name" resolves into `personIds` the same as any other
mention, but the text stays, and every surface naming a task renders the
matched span as a tinted token in place instead — `TaskItem`, `LogbookScreen`,
Search and Quick Search, and `TaskEditor`'s own title field.


**The quick event line is the exception.** `parseQuickEvent` drops an "@name" from the event's title unless the sentence needs it: after "for", "to", "with" or "w/" (and names chained on with "and" or a comma), or before "'s" (`mentionSpansKeptInTitle`). `matchPersonMentions` reads "@gideon's" as "@gideon" plus "'s" (`mentionTarget`), but only when nobody answers to the whole token, so a name that really ends in "'s" still wins; the ambiguous-pick and override paths read it the same way. The person is linked either way and listed under "With" on the card. A line that is only the mention keeps the name, so the title is never empty.

- **It resolves live, with no tap to accept.** The other tooltip parsers in
  `QuickAddModal` mutate the title (strip a phrase, replace it with nothing)
  and need a confirm step for that reason (the tooltip's tap, or Add pressed
  while the tooltip is showing) — this one doesn't touch the text,
  so there's nothing to confirm. `personIds` is simply derived from whatever
  mentions are currently in the title; delete the "@name" and the link goes
  with it.
- **The rendering is purely visual and reads only `peopleOn(task)`, never the
  whole roster.** A saved task's title might say "@Kelsey" for a Kelsey
  who was later removed from `personIds` some other way (the People picker in
  `TaskEditor`, a template's `'people'` question) — that shouldn't relight.
  Matching against only the people the task actually names keeps the token
  honest: it lights up because the task links them, not because the text
  happens to spell a name that exists somewhere in the app.
- **`TaskEditor`'s title field never links someone just because the text
  names them.** It has its own People picker (rule 3), and the overlay only
  tints a mention already covered by `personIds`. What it does offer is a
  suggestion row for the token being typed (`getEditorMentionSuggestions`):
  every prefix match not already linked, and picking one both rewrites the
  token and adds the person to `personIds`. Linking is the tap, never the
  text.
- **A prefix never resolves a token, and an ambiguous exact name gets a
  pick-one list instead of only refusing.** `matchPersonMentions` only ever
  returns a token that resolves cleanly, by exact name, nickname or first
  word: "@kel" tags nobody (it gets the suggestion row below), and a group
  is never matched by prefix either, because tagging several people off half
  a word is a much bigger guess than tagging one. "@sam" with two Sams on
  file also resolves to nothing. `findAmbiguousMention` is the other half:
  it finds the first token more than one person answers to exactly and hands
  back its candidates, which is what `QuickAddModal`'s
  tooltip renders as a small pick-one row in place of the usual single "tap to
  set" bubble. The pick can't just rewrite the token text the way a
  suggestion does — two people who share an entire first name or nickname
  (two Sams) can never become unique that way — so it's recorded by token text
  instead
  (`QuickAddModal`'s `personOverrides`) and layered back onto the live matches
  by `applyMentionOverrides` on every render, the same derived-from-the-title
  design as everything else in this section. This is quick-add-only, since
  `TaskEditor` links through its suggestion row rather than by resolving a
  token (the bullet above).
- **A multi-word name or nickname resolves when spelled out after the "@"**
  ("@Sam Ortiz", "@Eye Q"). `PERSON_TOKEN_PATTERN` stops at the first space, so
  `matchPersonMentions` tries a phrase index (`buildPhraseIndex`/`phraseAt`)
  first; the prefix scan never answers a multi-word name by its first word.
  Groups have no phrase index, so a group's name still resolves one word at a
  time.
- **A person can have several nicknames, and a suggestion matches word by word.**
  `Person.nickname` stays one string, with the names comma-separated
  (`src/utils/nicknames.ts`): no column, nothing to sync. A reader of what to
  *call* them takes `primaryNickname` (the first), a reader of what they
  *answer to* takes `nicknamesOf`; the raw field would put the whole list in a
  title. A suggestion row matches the typed words in order against a
  multi-word name or nickname with periods and commas ignored, skipping words
  between (`typedStartsPhrase`), so "@dr. kush" finds "Dr. Arielle Kushman, MD".
  Resolving without the row still needs the full spelled-out name or one nickname.
- **A still-growing token gets a live suggestion row, not silence.**
  `getMentionSuggestions` (`src/utils/parseTaskInput.ts`) exists so someone
  partway into "@l" or "@luk" can tell whether they're spelling a real
  person's name or literal text, and it is the only way a prefix resolves. It only ever fires for the token currently being typed (the
  one running to the end of the title, so it disappears the moment you move
  on to the next word) and only for a token neither `matchPersonMentions` nor
  `findAmbiguousMention` already has an opinion about — an exact match
  (unique or ambiguous) is excluded, so this
  never competes with either. Picking a candidate **rewrites** the token to
  that person's resolving name (`QuickAddModal`'s `applyMentionSuggestion`),
  unlike the ambiguous-mention pick above: nothing here is an exact-name
  collision text can't spell, so there's no need for the override mechanism's
  workaround. `TaskEditor` has its own version, described above.

- **A row's link, call, text and mail buttons fall back to the one person it names.**
  `contactDetailsFor` (`peopleRegistry.ts`) returns the task's own number,
  address and link, else the single named person's. Generated tasks copy these onto
  themselves at creation; a hand-typed "Call @Dr. Kushman" only links the person,
  so without the fallback it had no button. Read at render, so it covers existing
  tasks and follows an edited number. With two people named it offers nothing
  (the bar `stampReachOut` already sets). `TaskItem` and `FocusSessionSheet` both
  read it.

## History is completed tasks, and there is no interactions table

A completed task carrying `personIds` **is** the record that something happened
with that person, so the history writes itself out of ordinary use.

An `interactions` table was designed and cut. The argument for it was that an
interaction wants an `occurredAt` distinct from `completedAt`, and a kind
(saw them / called / messaged). Both were sized for somebody who logs
constantly, and nobody does — which is the exact failure mode the sixth bullet
at the top is about. So: **one source.** The rare deliberate entry goes through
an "Add to history" row that creates a task already completed, backdatable
through the `datetime` mode `CalendarPicker` is kept alive for.

What that gives up, stated plainly: "saw them" and "texted them" are not
separable unless you say so in the title. A tag covers it later if it ever
matters, with no schema at all.

**A catch-up task joins the history only when it is answered.** The generated
reach-out task is written with no `personIds` (so the app never writes its own
rows into your history) and asks "What did you do?" on completion
(`deliverableKind: 'text'`). An answer is what says you did something, so
`completeTask` then stamps the person on the row (every member, for a folded
group: `reachOutNamedPeopleIds`) and the same row becomes the history entry,
with the answer as `HistoryEntry.note`. A tick with no answer stamps nothing,
so it can't reset the clock that wrote the task. `uncompleteTask` takes the
people back off, and correcting or clearing the answer in the Logbook
(`setDeliverableValue`) keeps the row in step. There is still one record, no
second row.

## The birthday generator

One of the generators (`docs/arch/generated-tasks.md`), and the one whose
trigger is known years in advance rather than derived from
something that just changed. That is what lets it put the task *before* the
thing it is about, and the lead is the whole point: a birthday you find out
about on the day is one you have already half missed.

- **The source id is `personId#year`.** The composite-key idea `mealSlot` uses
  for `2026-08-22#lunch`, and it makes "one task per person per year" true by
  construction. Without the year, the second year's task would be blocked by
  the first year's completed row and the feature would work exactly once.
- **`dueDate` is when to look; `deadline` is the birthday.** The lead-days
  setting moves only the first. A row is dated **today** when it enters the
  window, never computed backwards from the birthday: the app might not have
  been opened on the day the window opened, and a past date renders as overdue
  for a birthday that hasn't happened.
- **The month and the day are stored apart from the year, and that is what
  stops Feb 29 drifting.** `recurrenceAnchorDay` exists because a stored date
  clamped by `addMonths` feeds the next clamp (Jan 31, Feb 28, Mar 28, for ever,
  off a single February). Anchoring to the numbers the user typed makes that
  structurally impossible: 2027 is computed from (2, 29) again, not from what
  2026 resolved to. `birthdayTasks.test.ts` pins it across four years.
- **The task carries no `personIds`**, for the reason `projectReview` carries
  no `projectId`. A task naming somebody is the record that something happened
  *with* them, and the app writing that on its own behalf would put its own rows
  into a history meant to hold yours — and once the reach-out nudge reads that
  history, ticking off "Tessa's birthday" would reset a clock you never
  actually reached out on. It points at its person through `generatedSourceId`
  like every generator points at its source.
- **There is no cap.** A cap exists on the generators whose qualifying set is
  open-ended and mostly arbitrary (use-up tasks, project reviews). Birthdays are
  spread across a year by nature, the window is a few days wide, and every row
  names a real date that is about to happen. Three friends born in one week
  should produce three tasks; dropping one would be the app deciding which
  friend matters least.
- **Its opt-out is a permanent `false`** (`Person.birthdayTaskOptOut`), unlike
  `Project.reviewDeclinedAt`'s lapsing stamp. "Don't remind me about this
  birthday" is a durable thing to have said, where "this project isn't worth
  reviewing today" is not.
- **It ships on**, like `projectReview` and unlike `pantryCheck`. The real gate
  is per person and is simply whether a birthday has been entered at all, so an
  install with nobody in it sees nothing either way. Entering somebody's
  birthday is itself the request to be reminded of it.
- **It only chases a date that actually moved** (`birthdayDrift`), compared
  against the task's own `deadline` — the field recording the birthday the day
  was last derived from, exactly how `groceryUseUp` reads `expiresAt` off the
  deadline it wrote. A corrected birthday moves the row; a lead-time change does
  not, because by then the user may have deferred it.

**The lead-days setting is read through `parseBirthdayLeadDays`, not through a
clamp.** `Number(null)` and `Number('')` are `0`, not `NaN`, so a clamp alone
reads "nothing stored" as a deliberate zero, and every install that had never
touched the setting would get its birthday tasks on the morning of the birthday.
Zero is a real answer somebody can choose, so the two cases have to be told
apart before the string becomes a number.

### The birthday-gift task

A generator of its own (`birthdayGift` in the registry), living beside
`birthday` in `birthdayTasks.ts` rather than in a file of its own — it reuses
every rule above except the lead time and the title. Getting somebody a gift
and marking their birthday are two different questions, and the row that used
to carry both ("Tessa's birthday", with the gift ideas riding along as its
notes) had no honest way to be ticked off for one without the other.

- **Its own lead time, longer by default.** `DEFAULT_BIRTHDAY_GIFT_LEAD_DAYS`
  is ten days against the reminder's three, because buying or shipping
  something is rarely a same-day job the way a card or a table booking can be.
  A separate setting rather than a multiplier on the reminder's own, since the
  two are unrelated numbers somebody might want unrelated answers to.
- **It ships off, unlike the reminder beside it.** `birthday` ships on because
  its real gate — a birthday entered at all — is a fact that predates the
  feature; every install with people in it already made that choice before
  this existed. `birthdayGift` rides the exact same fact, so shipping it on
  would double every current birthday's task count for a want nobody had
  actually stated. Same "ask first" call `pantryCheck` and `mealShortfall`
  make for the identical reason: no recorded intent of its own to point to.
- **Two opt-outs, not one.** `Person.birthdayGiftTaskOptOut` sits beside
  `birthdayTaskOptOut`, same permanent-`false` shape, because "mark the day"
  and "remind me to shop" are separable wants — someone might keep the first
  and drop the second, but not the reverse: not wanting to be told a birthday
  is coming rules out wanting a task about shopping for it too, so
  `wantedBirthdayGiftTasks` honours both fields.
- **Both tasks carry the gift ideas, not just one.** `giftIdeasText` is read
  the same way at both drafts — creation only, never a reconcile, for the
  reason the section below states. One row names the day, the other is the
  shopping trip, and the ideas somebody wrote down in March are useful sitting
  on either. This was a real choice rather than an oversight: moving the notes
  onto the gift task alone would mean the reminder loses information the
  moment somebody opts into the second task, and the two generators otherwise
  know nothing about each other by design (see `generatedTasks.ts`'s note on
  what a registry entry is not allowed to share).
- **Same source id shape, same no-cap reasoning, same "dated today, not
  backwards from the birthday" rule** — see the birthday section above for
  why each of those is the way it is. The kind is what keeps two tasks sharing
  one `personId#year` string from being read as each other's
  (`generatedSourceOf`), the same guard that already separates every other
  pair of generators sharing the mechanism.

### Other dates (`Person.dates`)

An anniversary, the day you met, the day somebody starts a new job. Each is a
`PersonDate` on the person (a JSON list on the `people` row, not a table: it is
edited only from its person's editor and travels with them), and each puts a
task on the list a few days ahead through `src/utils/personDateTasks.ts`, kind
`personDate`. It is the birthday generator with one more key, and the rules
that differ are these:

- **The source id is `personId#dateId#year`.** The birthday's `personId#year`
  can't hold two dates of one person in the same year.
- **It shares the birthday's switch, lead time and category.** The kind is not
  in `GENERATED_KINDS` and renders no Settings row of its own (the `mealCook`
  precedent): to somebody reading Settings, an anniversary reminder is the
  same thing as a birthday reminder, and a second switch would leave half of
  that idea off.
- **A date can happen once.** `yearly: false` is wanted only in its own `year`
  and never again once passed, which is why a one-off needs a year and the
  editor says so beside it.
- **The opt-out is per date**: deleting the task turns that date's `remind`
  off (`writeGeneratedOptOut`), and the undo turns it back on.
- **The title is "Sam: Anniversary"**, not the birthday's possessive, because a
  label is whatever was typed and most don't read after "Sam's".
- **Contacts fills them in like the birthday** (`contactDates` in
  `contactsImport.ts`): a card's dated labels come over with their month moved
  off the native 0-11, a lunar or other non-Gregorian date is left out rather
  than read as Gregorian, and filling an existing person adds only names they
  don't already have, so a typed anniversary is never replaced by the card's.

The same rules as the birthday hold everywhere it shows: the person's page
prints the date, never a countdown, and nothing orders anybody by it.

## The reach-out nudge

`reachOutTasks.ts`, and structurally `projectReviewTasks.ts` one shelf over.
The differences are where the care is, because a project can be behind and a
person cannot.

- **Nothing about anybody until they are opted in.** `nudgeOptIn` and
  `cadenceDays` are both off on every new person, and the editor ties them
  together: setting a cadence *is* the opt-in, and clearing it is how somebody
  stops being nudged. The global setting only decides whether the pass runs.
- **There is no cap, but new rows are staggered.** Everybody whose cadence has
  run out gets a row, so nothing arrives because somebody else's row was
  finished and freed a slot. Rows that don't exist yet start on different days,
  `REACH_OUTS_PER_DAY` (2) at a time, in `sortOrder` (`staggerReachOutDays`), so
  several coming due at once don't all land on Today and ask for a ranking. A
  later one waits on Later with its date set; an existing row is never moved,
  it only counts toward how full a day is.
  Where an order is still needed (the queue "batch the reach-outs" builds), it
  is `sortOrder`, the hand drag on the People screen, never longest-since,
  which is ranking by neglect and is exactly what the "never" list rules out.
- **A swipe-away holds for a week, not for a day.** `projectReview` scopes its
  decline to the day, which is right there and nagging here: a nudge about
  Sarah returning tomorrow morning reads as the app disagreeing with you about
  a friendship. Capped at the cadence (`Math.min(7, cadence)`) so a four-day
  cadence is not silenced for seven, which is the objection to cadence-scoped declines pointed the only
  way it actually bites.
- **The note beats the clock.** `Person.askAbout` turns the title into "Ask
  Tessa about the new job" instead of "Catch up with Tessa" — a reason to get
  in touch rather than a prompt to. Rule 7, in one field.
- **It carries no `personIds`**, for the reason the birthday task carries none:
  ticking it off would otherwise reset the very clock that wrote it, without
  you having actually reached out.
- **Pushed past the postpone-check threshold, the task offers to turn its own
  cadence off** — `WhenPicker`'s reach-out variant of `PostponeCheckBanner`.
  A reach-out row is a `Task` like any other and already accrues
  `postponeCount`, so this reuses `shouldNudgePostpone` outright rather than
  inventing a second threshold. **The wording is the whole risk**: the offer
  names the reminder ("Turn off reminders for Sarah?"), never the friendship
  ("do you still want to keep up with her?") — the same discipline
  `reachOutTitle` already applies to the row itself. Accepting clears
  `cadenceDays`/`nudgeOptIn`/`cadenceSetAt`, the same "stop nudging me about
  this person" the editor offers, so there's no third state to invent.
  Declining — deferring the task again instead — stamps
  `Person.reachOutOfferDeclinedAt`, its own lapsing stamp rather than a reuse
  of `reachOutDeclinedAt` above: that one is a decline of the *row* (a swipe
  on Today), this one a decline of the *offer*, and collapsing them would
  make swiping the row away also silence an offer nobody has seen yet, or the
  reverse. Held for the same window `declineHoldDays` already gives the
  swipe-away, so the offer stays quiet for a while rather than repeating on
  the very next deferral. A reach-out task sourced from a `PersonGroup`
  (`reachOutPersonId` returning a group id) has no single person to turn
  reminders off for, so the picker falls back to the generic "Stop asking"
  mute for that one instead of guessing a member.

**Somebody with no history is measured from when the cadence was turned on, not
from nothing.** `Person.cadenceSetAt` is stamped on the off→on transition and
cleared when the cadence is turned back off, and it is what `wantedReachOuts`
measures against when `lastTogether` is null. Opting somebody in must not
itself read as "it's already time" — that reads as a countdown that started
before the user asked for one, which is exactly the debt-collector tone rule 2
rules out. A person with neither history nor a `cadenceSetAt` (an install that
opted in before this field existed) falls back to counting as due immediately,
which is the original behavior preserved for existing installs rather than a
silent re-date to today.

**The cadence can be offered rather than declared**, which is rule 5 and the
coldest interaction in the feature avoided. `observedCadenceDays` reads the
history and `describeObservedCadence` says it in words that carry where the
number came from. It is `rhythms.ts`'s discipline exactly: a sample floor
(`MIN_CADENCE_SAMPLES`), silence below it, and the **median** gap rather than
the mean, so one six-month stretch between otherwise-monthly visits does not
double the answer. The offer never phrases itself as a shortfall, and a test
asserts that — nothing here may read as the app's opinion about how often
somebody ought to see their friends.

## Batching the reach-outs into a focus session

`FocusSetupSheet`'s `reachOutSeed` prop, and the "Reach out to people" row in
the "…" menu. Fifteen minutes, four texts, done — rather than four separate
small guilts spread across a week.

- **No new plumbing, because the live reach-out set is already the whole
  answer.** A reach-out nudge is an ordinary generated `Task`, so it needs
  nothing `focusPlan.ts`/`useFocusStore.ts` don't already handle for any task:
  no `estimatedMinutes` falls back to the same "assumed" default an
  unestimated task always gets, and the row's call/text buttons already read
  `phoneNumber` generically. The only genuinely new code is the entry point.
- **`focusQueueFromPinned` is reused unchanged, not forked.** "Take this short
  hand-picked list as-is, filtered by eligibility and window-fit" is exactly
  what a ≤2-item reach-out list needs, and it's exactly what pinning already
  needed — `sortOrder` is the ranking here the way `pinnedOrder` is
  there. A second, reach-out-flavoured copy of that function would be the
  drift the shared-primitives notes elsewhere in this file exist to prevent.
- **The menu row is omitted, not shown-and-explained, when there's nothing to
  batch.** Unlike "Pull from projects" (always there, self-explains when
  empty) — a quiet project is always eventually true, most of the time nobody
  is due for a reach-out, and a row that only sometimes does anything is worse
  than no row.
- **Still no ranking by neglect.** The queue runs in the capped set's own
  order, which is `sortOrder`-broken (see the reach-out nudge section above) —
  batching doesn't get its own opinion about which person goes first.

## Calendar events offered as history

`calendarHistory.ts`, and the rule it exists to hold: **the app may notice, and
it may ask. It may not decide.** Every claim in the section above about titles
and attendees is settled; what follows is how the offer is kept from becoming an
assertion.

- **A pull surface, on the person's own screen and nowhere else.** No prompt on
  Today, no banner, no badge, no count. Same argument that lets the day count
  live in exactly one place: you went there to look, so nothing arrived
  uninvited. It is also why there is no cap on how many may be offered, only a
  "Show N more" once past five, which is display rather than suppression.
- **The fetch is its own window, and it is paid for where it is read.**
  `useCalendarStore`'s existing window is forward-looking, two weeks wide, and
  refreshed on every foreground because Today asks about it. Nothing on Today
  asks about last month, so `refreshPast` is called from the person's screen and
  from nowhere else. Widening the foreground window instead would charge every
  launch for a quarter of events to serve a screen most launches never open.
- **Its own switch** (`calendarPeopleHistory`), on by default once calendar
  reading is. This is a genuinely new *read* rather than a new use of data
  already in memory, and somebody who turned calendar reading on to be told
  whether today has room did not thereby ask for their past to be matched
  against their friends' names. It shows nothing at all until a name matches, so
  defaulting on costs a user who does not want it nothing they can see.
- **Whole-word, exact, and ambiguity resolves to nobody — with no pick-one
  offer, unlike the `@` parser.** `matchPersonMentions`'s refusal, one shelf
  over: "Dinner w/ Sam" with two Sams on file names neither, while "Dinner w/
  Sam Ortiz" still names one. The extra rule here is `MIN_CALENDAR_NAME_LENGTH`,
  and the asymmetry with the `@` parser is the point — typing "@al" is a
  deliberate act with a sigil in front of it, so an ambiguous one can offer a
  tap-to-pick list (see the bullet above); a calendar title is a guess about
  text written for another purpose, and the guess just gets the higher bar and
  no such offer.
- **All-day events are never offered.** `occupiesTime`'s own note already lists
  what they are: a birthday, a public holiday, a "Sarah out of office" marker.
  Every one would offer a date somebody's name is *on* as an afternoon you spent
  together, which is the app inventing the one thing it must never invent.
  Availability is deliberately not filtered on the same line — marking a dinner
  Free says it does not block your calendar, which is a different claim from
  whether it happened.
- **Accepting produces the same record everything else does**: an ordinary
  completed task carrying `personIds`, through the same helper the manual "Add
  to history" row uses, backdated to the event. No second kind of record, and
  once you have confirmed it, it is not a guess any more.
- **An accepted offer carries everybody the title named.** "Beach with Gideon and
  Tessa" is one afternoon, and recording it once from each of their screens
  would put one afternoon in the Logbook twice.
- **The answered record is keyed by event, not by pair, and both answers share
  it.** Accepted and dismissed both mean "don't ask again", so there is one
  record and nothing to keep in step. Keying by event rather than by
  (event, person) means an evening turned down on one screen does not come back
  on another's, which is the app taking an answer rather than asking twice about
  one thing.
- **The key carries the occurrence's day, because an event id is not one
  occurrence.** EventKit hands back every instance of a recurring event under
  the same identifier, so a standing "Lunch w/ Mom" is one id and thirteen
  lunches. `birthdaySourceId`'s `personId#year` and `mealSlot`'s
  `2026-08-22#lunch` answer the same problem the same way. The day is the
  event's own calendar day and deliberately **not** the logical one: it is an
  identity, not a scheduling decision, and reading it through `dayResetTime`
  would mean moving that setting silently re-keys the record and hands back
  every dismissal at once.
- **It is bounded by the window, which is what makes it allowed to exist.**
  `docs/arch/generated-tasks.md` rules out a generic `(kind, sourceId)`
  suppression record precisely because nothing prunes it. Here the pruning is
  arithmetic rather than a pass over anything: an event older than
  `PAST_CALENDAR_WINDOW_DAYS` can never be offered again, so its answer is
  dropped. The one thing that has to hold for that to be safe is that no offer
  is ever made for an event starting before the floor — EventKit returns events
  *overlapping* a range, so a long event that began earlier comes back with the
  rest, and offering one would write an answer already past the pruning line.
  `suggestedHistoryEvents` refuses those, and a test pins it.
- **It does not sync**, for `groceryImportLinks`' reason: an EventKit id names a
  record on one device, so the other phone would read the record as answers
  about events it has never seen.
- **It is gated on demo mode**, like every reader that turns a real calendar
  event into something in the mounted database (`eventTasks`, `calendarReview`).
  A reader that only shows calendar events as calendar events is honest
  whichever database is mounted; this one's output is a claim *about a demo
  row*, and the seed invents a Gideon. Without the gate a real event
  mentioning a real Gideon would be offered as history for the invented one, on
  a screen handed to somebody else. `enterDemoMode` deliberately does not
  re-initialize the settings store, so the real calendar settings are live
  inside a demo and the gate has to be explicit. The second half is a plain bug
  it also avoids: the answer would be written into the scratch settings table,
  so a dismissal made in a demo is lost and the real install is asked again.

## Who a calendar event is with

`src/utils/eventPeople.ts` + `useEventPeopleStore`. The user says which people
from the list an event is with, from the person button on a row in Today's
events sheet, or by starting the event from a person's page ("Plan something").

- **The event lives in the calendar; the link lives in the app.** New events
  are written straight into a device calendar (`saveEventDirect`) from the
  quick-add card, which the calendar screen, a person's "Plan something" and
  Today's events sheet open too (`QuickEventSeed`: a day, a title, the people).
  They land in a real calendar, Google included, and sync wherever that
  calendar does. Apple's own sheet (`presentEventCreate`) is left for the
  itinerary import, which wants a form to check what was read off a
  confirmation. The link is metadata only this app reads. Owning events
  in an app table was the alternative, and would have been a second calendar
  that Google and iCloud never see.
- **A link is never an attendee.** Inviting sends mail and publishes an
  address, and reading attendees back is on the Never list. Nothing about the
  link is written to the event.
- **A title match is offered, not applied.** The picker lists people the title
  names first, and each is still a tap. Same bar as the history offer. The
  event details task (`src/utils/eventDetailTasks.ts`, see
  `docs/arch/generated-tasks.md`) makes the same offer from Today for upcoming
  events, reading only the names after "with" or "w/", the quick-add card's own
  read (`peopleAfterWith`).
- **The picker never lays out the whole list.** `eventPeopleChoices` offers the
  people the title names, then the first few in the user's own order, and a find
  field searches everybody else. Linked people sit above it as filled chips. The
  row's details (edit, template, trip) are a separate panel from the picker.
- **After the event, a link makes an offer, not a record.** Linked people are
  offered the event under "From your calendar" even when the title never names
  them (`suggestedHistoryEvents`' `linkedPeople`). A link says who a plan was
  with; only the user knows it happened, so the existing four refusals and the
  answered record apply unchanged.
- **It is kept through the history window, then pruned**, on the start,
  matching the offer's own floor. Past that it has no reader.
- **It syncs, keyed by the calendar server's id.** One row per occurrence in
  `event_people_links`. EventKit's own id names a record on one phone (and,
  Apple documents, can be lost on a full resync), so the row names the event
  by `calendarItemExternalIdentifier`, the server's id, read by the
  `todo-eventkit-bridge` native module; a Google event has the same one on
  every device. Where it can't be read (an older build, a calendar with no
  server), the local id is used and the row matches nothing elsewhere, which
  is harmless. Readers look under both keys, preferred first.
- **Duplicates are the reader's to fold, not a constraint's to refuse.** Two
  phones can link one occurrence before they sync. `event_key` is not UNIQUE,
  since a violation would fail the whole sync apply; `peopleForEvent` unions
  the rows, and the next edit (`planEventPeopleWrite`) keeps one and deletes
  the rest. Per-person removal on one phone racing an add on the other is
  last-writer-wins, the table's merge rule.
- **The old device-local setting is migrated once** (`legacyEventPeopleRows`,
  behind `event_people_links_migration_done`) and deleted. Its rows keep the
  local id they were written under until their next edit moves them onto the
  server id.
- **The tasks-planned record below stays on the device**, since tasks are
  named by EventKit id there and the move offer is a per-phone prompt.
- **Creating is off in demo mode**: the event would reach the real calendar.

### Typing an event

`src/utils/quickEvent.ts` + `QuickEventSheet`, behind the Today add button's
"Event". One line ("lunch w/ @gideon sat 12pm") read by quick add's own two
parsers (`parseTaskInput` for the day and time, `matchPersonMentions` for
"@name"), so it reads exactly as a task line does, refusals included. It fills
the sheet (a page sheet, with the title fixed on top and When, Where and Details cards below, no steps) and saves straight into the calendar (`saveEventDirect`), with no
system sheet, then links the people. The word "with" or "w/" in the line does what
an "@" does for the names after it (`peopleAfterWith`: "Big walk with Tessa" links
Tessa), through the history offer's own whole-word, ambiguity-resolves-to-nobody
match, so only people already on the list link and a name before the word links
nobody. An opened event's own title is read plain, so it links nothing until edited. The rows Apple's form asked for are rows
in those cards (calendar, alert, repeat, and All day and Busy/Free as switches) that start as the last saved event
left them (`quickEventDefaults.ts`), plus a Notes or link field, a Starts and an Ends row (an end picked by hand is stored as a length, so it replaces a typed "for 2h") and a trailing
`at (place)` and `alert 30m` in the line, which win over a chip's earlier pick.
The same suffix grammar sets the rest of the chips, so a whole event can be typed:
"Open mic fri 7pm at Joe's walking 10 min early from home in Work calendar show as free note: bring a guitar"
(`parseTravelClause`, `parseArriveClause`, `parseOriginClause`, `parseCalendarClause`,
`parseAvailabilityClause`, `parseNotesClause`). `note: …` takes the rest of the line, so it is read first and must come last.
The `event:` line in task quick add reads the same clauses (`addAsEvent` passes the calendar list and saved places). Two rules keep them from eating a title. A clause that
names something (a saved place, a calendar on this device) is read only when the
name exists, and the arrival clause only at the chip's own steps ("12 min early"
stays in the title), so a clause never takes words out of the line and sets
nothing. The trip clauses also need the trip setting on (`travel`), and a bare "bus" or "car"
needs "by". A chip pick takes a typed clause out of the line (`cutFromLine`), as the alert does.
With "Suggest places" on (`placeSuggestionsEnabled`, off by default because it
sends what is typed to Apple), the location is looked up in Apple Maps as you
type (`src/services/placeSearch.ts`, MapKit through `todo-eventkit-bridge`), biased to a region around the saved Home place (else the first saved place with a pin) and ordered by how many typed words each result contains (`rankPlaces`). A
picked place is written as its name and address, and its coordinate becomes
the event's structured location, so Calendar draws a map and can estimate
travel time. The events list's directions button (and a "Leave for X" row's) routes to that pin
(`eventCoordinate`, read for one event on the tap) rather than searching the text. Nothing about
the place is kept in the app.
The line also reads a length ("for 90m", "12-1:30pm", "between 4 and 5:30pm"; an
hour otherwise). Against the calendar it already reads (`src/utils/eventConflicts.ts`) the card
warns when the event overlaps a busy one, and an untimed line ("lunch fri") starts at the first
free slot that day, 9am to 9pm, shown on the date chip. Both only offer: the warning never blocks
a save, and both stay quiet outside the window the calendar was read for, where silence would be a
guess. The last event saved with the same title fills in what the line leaves out (place, pin,
length, calendar, alert, Busy/Free) from `src/utils/eventMemory.ts`; the card says so and its ✕
waves it off for this event, and anything typed or picked wins over it.
A repeat phrase ("every monday") saves a repeat rule (`eventRecurrenceFor`);
"every 8 hours" and "3 days after completion" have no event counterpart and
read as their first day. Invitees and travel time are not set here: EventKit
cannot write either. A person's link is keyed on the first occurrence of a
repeating event. It is its own
sheet rather than a mode of `QuickAddModal`, since almost nothing that sheet
sets means anything for an event. Regular quick add reaches the same path
with a leading `event:` (`eventMarkerText`): the rest of the line is read the
same way and the Add button says "Add event". A leading word plus a colon, so
it cannot fire mid-title, and it is off in demo mode, where the line stays a
task.

### Changing an event

The same card edits an event that is already on the calendar, from "Edit event" in an event's
details on Today's events sheet and from a task's "Time block" row, so moving, retiming or
deleting one never goes through Apple's sheet. `readEventForEdit` fills it, `updateEventDirect`
saves it and `deleteEventDirect` removes it (`calendarSync.ts`, under the section for events the
user writes). The rules:

- **The save goes through `rewriteEvent`**, so invitees, a repeat rule, a time zone and every
  alert past the first come back unchanged. The fields the card shows are written as they stand;
  notes and the URL are written only when their one field changed, since the card shows them as
  one field and an event can hold both.
- **A repeating event is edited and deleted one occurrence at a time**, the one tapped
  (`futureEvents: false` with its start). "This and future" was the alternative and is the one
  answer that can't be undone from the card.
- **The title is a title until it changes.** An opened event's title is read plain (`plain` in
  `parseQuickEvent`), or "Dinner at 7" would move it to 7pm the moment it opened.
- **A read-only calendar refuses at open**, not at Save (`EventForEdit.editable`).
- **Nothing deletes an event on its own.** `deleteEventDirect` runs only from the card's Delete,
  after a confirm; every other path that loses track of an event drops its pointer instead.
- **People move with the event** (`useEventPeopleStore.updateEvent`), since a link is keyed by
  occurrence and a moved event would otherwise leave them on the old slot. A move made outside the app is followed by
  `followMovedEvents` when the calendar reloads, on the rules `movedPeopleLinks` reads a move by: the
  old start still ahead and inside the window, that occurrence gone, exactly one live occurrence of
  the event (a series is refused). It re-keys without asking, since a link has no side effects. Two
  phones can each re-key before they sync; the reader unions the duplicates.
- **A time block is the same card**: `planTimeBlock` answers whether to open the block for editing
  or propose a new one (the slot `timeBlockFieldsFor` found), and `linkTimeBlock` /
  `unlinkTimeBlock` record what the card saved or deleted. The reconcile that moves a block with
  its task is unchanged.

### Tasks planned around an event

`src/utils/eventTaskLinks.ts` + `useEventTaskLinkStore`, the sibling record.
The events sheet's "+" and its "Plan from a template" (a template run whose
two anchors are the event's first and last day, named after it and carrying
its linked people) both record the tasks they create against the occurrence.
Any template run can do the same: `ApplyTemplateSheet`'s "For an event" row
(details screen, shown only while the calendar has an upcoming event and the run
isn't going into an existing project) picks one from `EventPickerSheet`, replaces
the dates, fills a blank name with the title, adds the event's people and records
the created tasks. The events sheet's own button is the `event` prop of the same
sheet, so there is one copy of that logic. Demo mode has no events to pick: the
calendar reads are gated off there.

- **A record, not a `Task` field.** Per-task provenance is refused in
  `docs/arch/away-dates.md` (a column plus the four-site `TemplateItem`
  parity); the event already has a record here, so the ids hang off that.
- **It exists to notice a move, and it only offers.** `movedLinkedEvents`
  calls an event moved only when its old occurrence is gone, the old start was
  inside the window (so absence means something), and exactly one occurrence
  of the id is in the window (a series is refused rather than guessed). The
  row then offers `AwayShiftSheet`, the trip move's own "these move with it?",
  or "Keep their dates". Either answer rekeys the record so it is not asked
  twice. Today's own row for the event carries a "Moved, 3 tasks" chip
  (`movedEventNote`, via `eventContextRows`' `movedNote`) so the offer is seen
  without opening the sheet. An event that moved *off* today, which today's
  rows can never show, gets a row of its own on Today (`movedEventContextRows`)
  that opens the sheet on just that event, and goes away once the move is
  answered.
- **Device-local and pruned a week after the event** (`eventTaskLinks.ts`).
  The people link is different: it syncs, and is kept for the 90-day history
  window.

## Tapping Call or Text, and the question that follows

`reachOutIntent.ts` (the rules), `usePersonStore`'s three `*PendingReachOut`
actions (the stamp), `useReachOutPrompt` (the question), and
`useTaskStore.addCompletedTask` (the answer). The buttons are on
`PersonDetailScreen` and on a task row carrying a phone number or an email
address. The sibling of the calendar offer above, arriving from the other
direction: that one guesses from something you wrote, this one from something
you tapped.

**Start with what iOS does not allow, because it is the whole reason this is
shaped the way it is.** There is no way to detect that you called or texted
anybody, and the platform is not merely missing a history API:

- **CallKit** hands out `CXCall` objects carrying `uuid`, `isOutgoing`,
  `hasConnected`, `hasEnded` and `isOnHold`, and nothing else. There is no
  number and no identity on it at all, so even during a call, with the app
  foregrounded, it cannot say who. `CXCallObserver` observes calls *in
  progress* while the app runs; nothing enumerates past ones.
- **Messages** has no read API whatsoever. IdentityLookup is the one extension
  point nearby and its own framework page describes it as managing "unwanted
  SMS messages and spam calls" — it fires for senders who are *not* in your
  contacts, which is exactly the complement of the set this feature is about,
  and its extension is sandboxed away from the containing app regardless.
- **Contacts** stores no last-contacted date, and **Screen Time** reports usage
  per app rather than per person.

So the Never list's "any reading of messages, call logs, or calendar
attendees" is not being bent here, and it could not be even if somebody wanted
to. **Nothing is read.** What exists instead is a fact the app produces itself:
its own Call button was tapped, on a screen naming one person.

Three rules hold the rest of it in place.

**A tap is an intention, so it is never written down on its own.** It cannot
distinguish a call that connected from a number that rang out, and it is blind
to every call placed from the Phone app directly, which is most of them. So it
is stamped, and on the way back the user is asked, and only the answer becomes
history. `probablyHaveReason` and `pantryCheck` again, and the calendar offer
one section up: guess what you cannot verify, carry the reason, and ask. The
prompt shows the entry it would write in full, title and time, because what has
to be checked is whether it happened and only the user can check it.

**The answer is an ordinary completed task, through the same writer the other
ways in use** — `useTaskStore.addCompletedTask`, in the store because one of its
callers (`useReachOutPrompt`) is not on a screen that could own it. No
interactions table, no second kind of record, and nothing marking it as
machine-suggested afterwards: once confirmed it is not a guess any more, which
is the rule `acceptSuggestion` already follows.

**The prompt is mounted at the app root, not on a screen, and that is the one
place this feature is allowed to speak up where it wasn't invited.** The tap and
the answer happen in different places: Call on "Call Mom" from Today hands off to
the dialler and comes back to Today, so a question waiting on Mom's page would
usually expire unasked. It is allowed because of what it is. The calendar offer
one section up still may never prompt on Today, and the line between them is
that it volunteers an observation about your life, which is the kind of thing
that grades you, while this confirms an action you took thirty seconds ago and
tells you nothing you did not already know. It carries no count, no colour and
no claim about the friendship, and "Not now" leaves no mark.

**A task row only stamps when it names exactly one person.** A row with no
`personIds` has nobody to write an entry against, and one naming several holds a
single number belonging to one of them with nothing to say which. Resolve-or-
shrug, as everywhere else a person id is read here: shrugging costs a prompt
nobody gets, guessing costs a wrong entry in somebody's history.

**"Not now" leaves no mark, and that is deliberate.** There is no declined
stamp here as there is for the reach-out nudge (`reachOutDeclinedAt`,
`reachOutOfferDeclinedAt`), because those record a decision about being
reminded and this would record one about a phone call that, as far as the app
can tell, may simply not have happened. A tap you did not confirm is not a
decision about anybody.

Three smaller decisions worth not re-deriving:

- **Coming back from the background is the trigger, not opening the screen.** A
  tap does not mean the app ever went away: iOS puts its own "call this number?"
  sheet in front of a `tel:` hand-off, and cancelling it leaves the app exactly
  where it was. A screen that asked about any live stamp it found on mount would
  therefore greet somebody with a question about the call they had just
  cancelled. So mount asks only about a stamp that outlived the process which
  wrote it (`isStampFromEarlierLaunch`), which is the one case with no
  transition coming: the long call during which iOS reclaimed the app. Anything
  newer waits for a real foreground.
- **The stamp is cleared before the alert goes up, not from its buttons.** A
  second foreground while the alert is still on screen would otherwise stack a
  duplicate. The failure that leaves open — the app dying mid-question and
  never asking again — is the one worth having, since an unanswered question
  already means no.
- **It keeps no in-memory copy**, unlike `useSharedLinkStore` and
  `useStepTimerStore`, the two other stores holding settings-backed state.
  Both of those had to be given a `reload` that `useDemoStore` calls by hand on
  the way in and the way out. Reading the `settings` row on the spot follows
  whichever database is live, so demo mode is correct with no wiring, and a
  value read at most twice per visit has nothing for a cache to buy.

**The link button deliberately does not participate**, and it is the one
exclusion worth keeping. It opens a chat app for some people and a plain
profile for others, so there is no single past-tense sentence the entry could
be written as, and "looked at their page" is not reaching out. Call, Text and
Email all are, so all three stamp. Email carries a false positive of its own —
a draft abandoned in the compose window reads exactly like a sent one — but
that is precisely what the prompt is for, and the answer costs one tap.


## Filling one person in from Contacts

`contactsImport.ts` (the rules) and `contactsAccess.ts` (permission and the one
native read), the same split `calendarBusy.ts` and `calendarSync.ts` keep.
Entering a birthday by hand is the tedious half of adding somebody and the
system contact book already has it.

- **The default view is the rule, and it is enforced in the read rather than in
  the UI — for a full grant.** `searchContacts` refuses a query shorter than
  `MIN_CONTACT_QUERY_LENGTH` outright instead of falling back to "everyone", and
  the name filter is passed *to* the native query rather than applied after it.
  So an unqueried picker doesn't merely hide the address book, it never reads
  it — which is the "you cannot bulk-select a book you are never shown" rule
  made structural rather than a layout decision one refactor could undo. There
  is no "select all" at any point, and no browse.
- **A `'limited'` grant gets `fetchLimitedContacts` instead, and the same
  discipline applies the other way.** `getContactsAccessScope` reads
  `accessPrivileges` off the permission response (`'all' | 'limited'`, iOS 18+
  only — anything older reads as `'all'`, since there is no narrower grant on
  offer to have made) and `fetchLimitedContacts` re-checks it itself before
  reading rather than trusting whichever screen called it, so a full grant
  can't reach the browsable path by a UI mistake any more than a short query
  can reach the address book on the other side. What it returns is not "the
  address book minus noise" as a design choice — it is structurally incapable
  of being more than the set iOS's own chooser bounded it to, because that
  bound is enforced by the OS on every query the app makes, filtered or not.
  `contactsImport.ts`'s `browsableContacts`/`filterBrowsableContacts` sort and
  narrow that set locally, with no `MIN_CONTACT_QUERY_LENGTH` floor: it is
  already small and already curated, so narrowing it to one letter is filtering
  a list the user wrote, not opening one they didn't.
- **An existing person can be filled in after the fact** (`fillingPersonId` on the
  picker, `fillFromContactPatch`, from the person editor). It is still a copy:
  it writes only fields the person has empty, never the name, and takes the
  birthday as a whole. The person is left out of the duplicate check so they
  don't hide their own contact, and the sheet closes after one pick.
- **One tap adds one person and the sheet stays open**, so a run of three is
  three taps without the picker ever becoming a checklist of everybody.
- **The month arrives 0-indexed.** The native module follows the JS `Date`
  convention and `Person.birthdayMonth` is 1-12, so a straight copy puts every
  birthday a month early — silently, since every value is still in range. That
  conversion is the one piece of arithmetic in the feature and it has its own
  test. **The year rides along too, when the contact has one** (`contactBirthday`)
  — `Person.birthYear` came back for its own sake (#2103, see "The birthday
  picker" below), so there is somewhere to put it again. It is still never kept
  on its own: a year with no month/day is not a birthday, the same "both halves
  together" rule the month and day already follow.
- **A copy, never a link.** Nothing on a `Person` points back at a contact. A
  linked person would mean holding the permission indefinitely, a background
  reconcile, and rows changing under the user; a stale number is a smaller
  problem than any of those. It also means the duplicate check has no id to work
  from, so `alreadyAdded` matches on name (against both name and nickname) or on
  the last seven digits of the phone — the digits so a country code on one side
  doesn't defeat it, seven so short numbers don't collide.
- **Refused or unavailable is the ordinary "type a name" path**, with one line
  saying so and no nagging. The name field is literally the sheet behind this
  one, so there is nothing here worth pushing.
- **Demo mode reads nothing** (`isDemoModeActive`, with a test). It is the same
  direction the past-calendar gate runs in: the read consumes nothing, but a
  picker offering the real address book inside a demo puts real names on a
  screen handed to somebody else. Nothing is seeded either, for the same reason
  — there is no fake contact book to seed one from.
- **It needs a fresh native build**, not a JS reload: `expo-contacts` is a native
  module and its permission string is a config-plugin entry in `app.json`.

## The memory layer

`PersonNote` and `personNotes.ts`. **Rule 7 in full, and the part that makes the
feature a thing you like rather than a thing you tolerate.** The valuable thing
is not "maintain relationship #4", it is "Tessa starts the new job in September,
ask her about it". `Person.askAbout` shipped a one-field slice of this early, so
the first nudge anybody sees is warm rather than clock-driven; this is the rest.

**Each kind has its own heading on the person's own screen, and `gift` also
lands somewhere second** — the birthday task, as its notes — which is what
each kind's hint in the sheet actually says.

- **Rows rather than fields on `Person`**, unlike `askAbout` beside them. The
  argument this doc makes for `Task.personIds` being a JSON array does not
  transfer: task rows get copied constantly (a recurrence successor, a series
  member, a chain step) and a JSON column rides every copy for free, where a
  person row is never copied at all. What these need instead is to be added and
  removed one at a time and to carry their own date, which is a row.
- **`relevantOn` is what separates a note from `Person.notes`.** That field is a
  static description; a dated note can go stale, which is the entire point of
  the distinction. Null is the common case and is not missing data — "no
  shellfish" is not about a day, and treating an undated note as expiring would
  quietly grey out the ones that are always true.
- **Stale is a display state, never a delete.** A note whose day has passed is
  shown quieter and sunk below the live ones. Nothing in the app deletes a note
  on its own, and nothing is ever struck through or coloured: a note you meant
  to act on is not a debt.
- **Nothing ever says how long a note has been stale.** `describeNoteDay` counts
  *forward* ("Today", "In 3 days") because anticipation is not a tally, and says
  only "Passed" in the other direction. "94 days ago" about a thing you meant to
  ask is precisely the scoreboard the top of this doc is about.
- **A person with no notes shows no section at all.** Not an empty heading, not
  a prompt to start filing facts about your friends. The one way in is an "Add a
  note" row that says what it will do.
- **Gift ideas are written onto the birthday task at creation only**, never on a
  reconcile. `category` takes the same line and `mealSlotTaskDraft` states the
  rule: a field the generator does not *own* is applied once and then belongs to
  the user. `notes` is emphatically theirs to edit, and a drift pass rewriting it
  would eat what they added on the day. In practice ideas are written months
  ahead and the row days ahead, so it arrives carrying them.
- **Stale gift ideas are dropped from the birthday task rather than sunk.** A
  gift idea whose day has passed is one you either bought or missed, and a
  birthday task is not the place to be shown either.
- **There are two kinds, `note` and `gift`.** A third, `food`, was meant to
  show on a planned meal the person was a guest at; meal plan guests were
  removed, and the kind followed once nothing read it. `rowToPersonNote` reads
  a stored `food` row as a plain note, so what was written under it stays on
  the person's page.
- **Deleting a person deletes their notes**, and it is the one place this layer
  does not shrug at a dangling pointer. A note is *about* somebody and has no
  meaning without them, unlike a task naming them, which is still a thing you
  did — leaving the rows would be keeping a private file on somebody the user
  asked to be rid of. Done inside `removePersonRow` so a second call site can't
  forget it, and the confirm says so.
- **Nothing counts them.** There is no "3 notes" anywhere, because a count about
  a person is a number about a person, and this feature has nowhere one may
  appear.

## A warm year in review, in Stats

`peopleStats.ts`. "Aggregates about you are fine; aggregates about individual
people are the thing to refuse" — the non-goals in the original plan, and the
one line this whole section exists to obey.

- **No per-person breakdown, anywhere, including as intermediate state.** The
  reach-out section above rules out sorting by neglect "even done invisibly
  where nobody sees it" — this file holds the same line one step earlier: it
  never builds a `Map<personId, count>` on the way to a total, because a
  structure that *could* answer "who did I see most" is the disease this doc
  exists to prevent whether or not a line of it ever reaches the screen. One
  plain integer, nothing keyed by a person id.
- **One fact: time spent with somebody** — a completed top-level task naming
  them, the same two filters `personHistory()` uses: `isRealCompletion`, so a
  miss stored as completed doesn't count, and top-level only, so a subtask
  doesn't multiply one occasion.
- **Never a zero.** "You spent time with people 0 times this year" is the same
  debt "94 days ago" is (rule 2) — the sentence is either a cheerful fact or it
  says nothing.

## Waiting on a person

`Task.waitingOnPersonId`, and `canWaitOn` / `personBlockerOf` in `blocking.ts`.
The same pointer as `blockedById` with a person on the other end, so it inherits
the Stuck screen's waiting half whole.

- **It hides the task exactly as a task blocker does**, and it earns that
  because the Stuck screen can *name* what it is waiting on — this one is a
  clause inside `isTaskBlocked` rather than a separate predicate.
- **Nothing ends it on its own, and that is the whole risk.** A blocker task
  completes and frees its waiters; nobody completes a person. So the clearing
  action is on the row itself (the chip is a button, unlike the blocker chip
  beside it) and on the Stuck screen, not only in the editor. Hiding a task
  behind a wait with no obvious way back is how this becomes a way to lose one.
- **A deleted or archived person frees their waiters**, which is `canBlock`'s
  shape exactly and for its reason: a stranded waiter is invisible with no user
  action able to recover it. It is also what makes a cascade unnecessary when
  somebody is deleted.
- **No count under a person's name.** The blocker-task header carries a
  "N waiting" badge and the person header deliberately does not: a number under
  somebody's name reads as a tally against them rather than as a fact about your
  own list. The name alone.
- **Independent of `personIds`.** Waiting on Gideon for the photos is not time
  spent with Gideon, and it must never land in his history. A task carrying both
  is filed under its blocker task, so one row never appears twice.

## Deload leaves people alone

`deloadBlockerFor` reports a **soft** blocker for a task carrying `personIds`,
joining `streak`, `started` and `high-priority`. Other people are involved, so
moving it has a social cost the day-load math cannot see: "beach with Gideon and
Tessa" is not the same thing to push to Saturday as "clean the bathroom", even
when the minutes agree.

Soft rather than hard, because the day might genuinely need to get lighter and
refusing outright would be the app deciding you cannot reschedule seeing a
friend. It sits last, so a pinned or urgent task still reports the harder reason
it cannot move at all. The label names the fact and judges nothing, and
`lookAhead` inherits it for free by asking the same helper.

## The birthday picker is three wheels, not a calendar (#2103)

`PersonEditor` opens `BirthdayPicker`, not `WhenPicker`. `WhenPicker` is built
for scheduling a task and it shows: a Today/Tomorrow shortcut row (a birthday
being today or tomorrow is a ~1-in-180 chance, not a shortcut worth a whole
row), a month calendar grid whose day-of-week and current-year placement mean
nothing for a birthday, and day-load bars scored against the current year's
actual tasks — all of it noise for "what month and day were they born". A
birthday is a month and a day the user already knows, so three native spinner
wheels (month, day, year) answer the question directly instead of routing it
through a control built to answer a different one.

**The year is a separate decision from the month and day, gated by its own
"Include year" toggle.** The native spinner always shows some concrete year —
there is no blank wheel position — so without an explicit toggle there would
be no way to tell "this person's year is 1992" apart from "the wheel happened
to be sitting on 1992". On by default for a new birthday, since capturing the
year is the common intent and a toggle sitting below the wheel is easy to
miss on the way to Save; reopening an existing birthday reflects whatever was
actually saved instead (on if a year is on file, off if it isn't), so a
year-less entry someone chose deliberately doesn't grow a year just from
being reopened. Turning it off doesn't clear a year already on file until
Save; turning it on takes whatever year the wheel is currently sitting on.

**Save also appears as a full-width button at the bottom, beside Clear.**
The header keeps its own `SheetHeaderButton` Save alongside Cancel, matching
every other sheet in the app, but both buttons at the bottom of this sheet
used to look identical in weight — a small header Save and a big red Clear
below the wheel — and Clear reads at a glance as "the button here" simply by
being the only full-width one. The bottom Save button gives Save equal visual
weight to Clear so the two aren't distinguishable only by remembering which
one is small and blue versus big and red.

**`Person.birthYear` is never read to compute anything.** It existed once
before, solely to back a "Turning 34" chip, and once that display was removed
(#2083) the field had no purpose left, so it went too — the SQLite column
stayed (`birth_year`, unread) because dropping a column means a table
rebuild. This is a second, unrelated life for the same column: something
worth recording about somebody, with nothing anywhere deriving an age from
it. Don't wire one back up; that was tried and undone once already.

## Templates that ask who

A template question can be kind `'people'` (#2090) — "Who's coming?" on a
Camping Trip template, answered once per apply, written onto `personIds` for
every task the run creates. `TemplateQuestionKind` gained it as a fourth kind
rather than a variant of `'choice'`, because a choice's answer set is a fixed
list the author typed in the editor and its answer is one of them; a people
question's set is whoever exists on the People screen at apply time, and its
answer is a set of them, not one.

- **The answer is the same JSON-array-in-a-string encoding `Task.personIds`
  itself uses on its SQLite column**, because the rest of this module treats a
  question's answer as one string (`Record<string, string>`, see
  `resolveAnswers`), and a person picker's answer is a set. `personIdsFromAnswer`
  / `personIdsToAnswer` in `templateQuestions.ts` are the two directions, and
  `personIdsToAnswer([])` is deliberately `''` rather than `'[]'` — `resolveAnswers`
  falls back to the default on a falsy typed answer, so unpicking the last
  person by hand has to produce the same falsy string an untouched question
  would, or the field gets stuck instead of handing itself back to the default.
  Both shrug rather than throw on a hand-edited or corrupted answer, same as
  every other cross-row pointer in this doc.
- **`personIdsForAnswers(questions, answers)` unions every `'people'` question's
  answer** into one list — a template can ask "who's on the flight" and "who's
  at the hotel" separately, and a task naming either of them is a task naming
  somebody.
- **An unattended run never names anyone, and the guarantee lives in
  `defaultAnswer`, not in `personIdsForAnswers`.** `checkScheduledTemplates`
  calls `resolveAnswers(questions, {}, anchors)` — nothing typed — so every
  `'people'` question resolves through `defaultAnswer`, which for this kind is
  never anything but `''` (not the `'choice'` rule of defaulting to the first
  option — nobody is the only honest default when nobody is present to pick).
  That in turn depends on `normalizeTemplateQuestion` forcing `defaultValue`
  (and `name`, so a stray value can't leak into a title substitution either)
  to `''` for this kind regardless of what a hand-edited or restored row
  claims — `personIdsForAnswers` itself stays generic and doesn't need to know
  whether a person present is answering or an unattended run is, the same way
  `placeholderValuesFor` beside it doesn't. A test pins the whole chain down:
  `checkScheduledTemplates` never produces a task with a `personIds` override,
  even on a template carrying a `'people'` question.
- **`ApplyTemplateOptions.personIds` lands on every task built from a template
  item, not on the run's container.** A run stack or run project has no
  `personIds` field to set; a `'task'` container's own parent row and its
  items' own subtask stubs (`addSubtask` takes no field overrides) don't get it
  either. "Every task the run creates" means every leaf the apply actually
  builds from an item, the same scope every other per-run override in
  `applyTemplate` — `groupId`, `parentId`, `projectId` — already has.
- **The picker is `PillGroup` with no `onCreate`, and it disappears entirely
  when nobody has been added on the People screen yet** — rule 3 again: adding
  somebody is a deliberate act performed on the People screen, and a picker
  that could invent one, or that sits there empty as a prompt to start filing
  friends, is the thing this doc rules out. Here that means the one question
  row goes missing rather than a whole
  block, since a template can ask a `'people'` question alongside an ordinary
  one and the other question still has to render. `ApplyTemplateSheet` filters
  it out of `visibleQuestions` before render, not just visually hides it, so a
  lone `'people'` question on a template nobody has anyone for shows no
  "Questions" section at all rather than an empty one.
- **`PillGroup` gained an optional `pluralNoun` prop** for this caller.
  Every existing `noun` pluralizes by appending "s" ("aisle" → "aisles"), which
  the component's own "N more…" label already assumed; "person" doesn't
  ("people", not "persons"). `pluralNoun="people"` overrides just that label;
  every other caller is unaffected since the prop defaults to `` `${noun}s` ``.

## Filling in the gaps a few at a time

`peopleBackfill.ts`, and the People segment on the Backfill screen — one pool
among several (tasks, categories, projects, items, recipes), and the one that
had to argue for itself. A wizard that walks your friends one at a time asking a question about
each is, described that way, the "sort the people you love into castes"
afternoon this doc opens by refusing. What makes it a different thing is where
it lives and what it asks.

- **It is a pull surface, and that is the whole permission.** It sits behind a
  screen you navigate to, pick a pool on, and then pick a field on — three
  deliberate acts before anybody's name appears. Nothing about it is a prompt on
  Today, a banner or a badge, which is the same argument that lets the day count
  live on the person's own screen and lets `calendarHistory` offer an evening at
  all: you went to look.
- **The queue is `sortOrder`, not alphabetical**, where the sibling pools sort by
  name. Here a default of alphabetical would be the app replacing an order
  somebody made on purpose with one it worked out (the People screen's own
  A–Z is the default there, but it never writes `sortOrder`, so the hand order
  is still what this queue reads). `reachOutTasks` breaks its
  cap tie the same way for the same reason.
- **Four fields, and they are the ones that unlock something**: a birthday
  (the birthday and gift generators are gated on nothing else), a cadence (the
  reach-out nudge, same), `askAbout` (what makes that nudge a reason rather
  than a prompt), and `location` (what the trip planner, `peopleLocations.ts`,
  searches). Deliberately not `nickname`, `notes`, `email` or `linkUrl` —
  being walked through your friends supplying nicknames is data entry about the
  people you love, which is the sixth bullet at the top of this doc, and none of
  those four turns anything on.
- **The cadence field is only tolerable because of the offer.** Rule 5 is that
  the app should offer a frequency out of your own history rather than ask you
  to declare one, and this is the field where being asked cold would bite
  hardest, three or four people in a row. So the card carries the same
  `observedCadenceDays`/`describeObservedCadence` offer `PersonEditor` does,
  built from the same two calls, with the same sample floor and the same silence
  below it. Below the floor the field is an honest question with no suggestion
  attached, which is what it already was in the editor.
- **The person card shows a name, their group if they're in one, and their
  `notes` — and nothing else.** Its sibling pools' cards carry meta chips — a
  due date, a task count — and every *number* available here is one this doc
  rules out: a task count under somebody's name reads as a tally against
  them, and a last-together date or a day count belongs on their own screen.
  A group is a fact rather than a count, the same standing a birthday
  already has, and it's the context the cadence field's own group offer and
  toggle (below) refer to by name — so it's shown on all three cards, not
  only the cadence one, the same way `notes` is. Otherwise sparse is correct.

- **The cadence field also reads the current person's group, two ways —
  `groupmateCadenceOffer` and `groupmatesOf` in `peopleBackfill.ts`.** A
  couple who already share a reminder in practice usually want the same
  number, so:
  - **If a groupmate already has a cadence on file, it's offered** the same
    way the observed-history offer is — same shape, same "tap to use it",
    just a different honest source. It sits below the observed offer rather
    than replacing it: a groupmate's stated cadence and this person's own
    history are two different reasons to suggest a number, and either can be
    the one worth showing.
  - **Setting a cadence can also be applied to the rest of the group in the
    same tap**, via a checkbox that defaults off and resets every time the
    card changes — opt-in every time, never remembered across cards, because
    applying a value to somebody you weren't asked about yet is a bigger
    assumption than applying it to the one person the card is about.
    `personCadencePatch` is still called once per person, so an
    already-opted-in groupmate keeps their own `cadenceSetAt` anchor rather
    than having it silently restamped — the same rule the field already
    holds for the Previous button landing on somebody already answered.
    Whichever groupmates get set this way simply stop being missing, so they
    never come up again in the same pass — no extra bookkeeping needed
    beyond the ordinary "still missing?" filter every field already runs.
- **The field-picker counts are about the field, not about anybody.** "Not set
  for 6 people" rather than "6 people need one": the first is a fact about your
  own data entry, the second reads as a list of ways you are behind on your
  friends. It carries no person and never appears on a card, which is the line
  `peopleStats.ts` draws one shelf over — aggregates about you are fine,
  aggregates about individual people are not.
- **Redo from scratch exists, behind a confirm.** It was left out at first,
  because walking past everybody you know to reconsider a cadence for each of
  them is the afternoon above, and added later on request so every Backfill pool
  has the same header button. What keeps it from being that afternoon: it opens
  only by choice (the button, then a confirm), nobody's value changes until
  their own card is answered, the order is still your own hand order, and
  nothing in it reads history or ranks anybody. A business is still left out of
  the three fields that don't apply to one (`isPersonFieldApplicable`).
- **A dismissal is about the field, not the person.**
  `Person.backfillDismissedFields` records "I'm not going to put a birthday on
  this one", the same session-outliving decision its three siblings hold. It is
  deliberately separate from `birthdayTaskOptOut`/`birthdayGiftTaskOptOut`
  beside it: those are permanent answers about what the app *writes*, this is
  only about what it *asks*.
- **`personCadencePatch` exists so the anchor can't be re-stamped.**
  `cadenceSetAt` is the clock somebody with no history is measured against, so
  writing it for a person already opted in silently restarts their wait — and
  the screen's Previous button can land on somebody already answered, even
  though the queue itself never offers one. The helper holds the same off→on
  rule `PersonEditor.saveAndClose` does, and hands back the off state whole for
  a cadence of 0, so "opted in to nothing" is unrepresentable rather than left
  to the caller to avoid.
- **The pool renders nothing at all until somebody has been added.** Not three
  rows reading "set for everyone" over an empty list. Same rule the template
  `'people'` question follows, for the same reason: an empty people surface is
  a prompt to start filing your friends.

## Businesses don't get check-ins

`Person.kind`, `'individual'` unless set otherwise. An optometrist, a vet, a
dry cleaner — a `Person` row for the same reason a friend is one (you want
their number and a place to leave notes), but not a friend, and two of this
doc's own mechanisms assumed one without saying so.

- **A company name isn't "first name, last name".** The "@" mention index
  (`buildPersonNameIndex` in `parseTaskInput.ts`) and the calendar-title guess
  (`nameTokensOf` in `calendarHistory.ts`) both answer to a name's first word
  on the assumption that it *is* a first name — "Gideon Reyes" answering to
  "@gideon" is the whole point of that fallback. Read a business's name the
  same way and "Eye Q" answers to "@eye" and to any event mentioning "eye
  exam", as though "Eye" were somebody's given name. Both skip the fallback
  for a business. The mention index goes one step further for a multi-word
  business name: it doesn't even index the full name for the *prefix* scan
  `matchPersonMentions` runs before falling back to literal text: a multi-word
  name resolves only when spelled out in full, through the phrase index, and
  prefix-indexing it would only ever be a backdoor to the first-word guess
  this exists to avoid. A single-word business name (or
  nickname) is unaffected and resolves exactly as a person's name would.
- **The reach-out nudge is off, structurally, not just by default.** Rule 4
  already starts every person with no cadence and no nudges, but a business
  has no cadence to eventually turn on: there's no "getting back in touch"
  with a dry cleaner, and the whole apparatus above this section —
  `cadenceDays`, `nudgeOptIn`, the observed-cadence offer, `askAbout` — is
  about a friendship, not a vendor. `PersonEditor` hides the whole "Keeping in
  touch" card for one, and forces `nudgeOptIn`/`cadenceDays`/`askAbout` to
  their off state on save regardless of what the hidden fields hold — the
  same belt that keeps an already-running cadence from surviving a switch away
  from it. `wantedReachOuts`
  (`reachOutTasks.ts`) carries its own `person.kind === 'business'` gate on
  top of that: it's the function that actually decides who gets nudged, so it
  has to hold even for a row that somehow still carries a cadence — a stale
  one synced from before this field existed, or a hand-edited import. The
  Backfill screen's `cadence` and `askAbout` fields (`peopleBackfill.ts`) read
  as never-missing for a business for the same reason: there's nothing to
  backfill toward.
- **A business has no birthday.** `PersonEditor` hides the Birthday card for
  one, and `wantedBirthdayTasks` skips it and the Backfill screen never asks, so a
  birthday left over from before the card was hidden stays on the row but
  produces nothing. Nothing is erased, so switching back to Person brings it
  back.
- **Everything else about a `Person` is unaffected.** Notes, location,
  groups, waiting-on and the call/text/email buttons all work identically —
  the distinction this field draws is narrow and specific to the mechanisms
  above, not a second, stripped-down kind of row.

## Groups: a couple counted once

`PersonGroup`, `Person.groupId`, `usePersonGroupStore`. The feature request
this answers is plain: two people you never think to catch up with apart
shouldn't cost two separate nudges, or need "@gideon @tessa" spelled out
every time you mean the pair. A group is a lightweight, renameable label —
the `TaskGroup` ("Stacks") shape, one shelf over — that changes three
things: how the reach-out nudge batches people, how an "@" mention resolves,
and how the Backfill screen offers and applies a cadence (see "Filling in
the gaps" above). It carries no cadence, no history and no nudge settings of
its own; those stay on each `Person`, so nothing here becomes a second place
to score or rank anybody.

- **`Person.groupId`, not a member array on the group.** The same argument
  this doc already makes for `Task.personIds` over a join table: a person row
  is simple to query by group (there are never more than a handful of
  people, unlike tasks), and a single-valued pointer makes "which group is
  Gideon in" unambiguous by construction rather than a rule to enforce.
  Membership is looked up by scanning `people` for a matching `groupId`
  (`groupMembers` in `peopleRegistry.ts`), which is fine at this scale the
  same way `groupChildrenOf` would be expensive at task scale and this
  never is.
- **A group is deleted, never a person.** `removeGroupRow` frees every
  current member's `groupId` back to null before dropping the row — the
  same shrug-not-cascade instinct that leaves `Task.personIds` pointing at a
  deleted person; a group disappearing must not take anybody with it.

### The reach-out nudge treats a group as one candidate, twice over

Two separate mechanisms, because the pain point has two shapes:

- **Shared history first.** A grouped person's `lastTogether` is read from
  every task naming *any* current member of their group, not just their own
  `personId` (`namedIdsFor` in `checkReachOutTasks`). Most of the time this
  alone keeps two independently-opted-in members' cadences from drifting
  apart at all — a couple tagged together on every shared plan already
  shares a "last together" date, since both of their ids show up on the same
  completed rows.
- **Collapsing the wants that still coincide.** Cadences are still per-person
  (`Person.cadenceDays`/`nudgeOptIn`), so two members can genuinely become
  due on the same day for different reasons. `collapseGroupedReachOuts`
  (`reachOutTasks.ts`) folds any wants sharing a group into one row —
  "Catch up with {group name}" — **after** `wantedReachOuts` runs uncapped
  and so a couple due at
  once merges into a single row instead of one of them losing the contest
  for a capped slot. Order is preserved from the already-sorted want list, so
  the cap's own tie-break still runs on the user's hand-order
  (`Person.sortOrder`), never on who happened to come due first.
- **A collapsed task's `generatedSourceId` is the group's id, not either
  member's.** `reachOutPersonId` now resolves to either shape; every reader
  that needs to tell them apart checks `usePersonGroupStore` first, the same
  resolve-or-shrug every other cross-entity pointer in this file uses. Both
  the "handled recently" set and a swipe-away decline expand a group id back
  into every current member's own id — completing or declining a collapsed
  task must silence the *whole* group, or the member whose id wasn't the
  sourceId would pop right back up on the next sweep having never been told
  "not now" at all.
- **Still no `personIds` on the row**, for the reason a solo reach-out task
  carries none: ticking it off would otherwise reset the very clock the
  shared history above reads.
- **A group can opt out of both mechanisms** (`PersonGroup.catchUpSeparately`,
  off by default). Some pairs are tagged together on plans but caught up with
  apart: a friend you see with their partner and call on your own. With it on,
  a member's last-together reads only tasks naming them, and their wants are
  never folded, so each gets their own row on their own cadence. Both sides
  read `sharedReachOutGroupId` (`reachOutTasks.ts`) so the history and the
  collapse can't disagree. The "@" mention still tags the whole group. An
  existing collapsed row for the group is dropped as stale on the next sweep
  and replaced per person, and the handled and decline holds already expand a
  group id to its members, so nobody pops back up early.

### An "@" mention can name a group, and expand into several people

`matchPersonMentions` (`parseTaskInput.ts`) tries `groups` only for a token
no person answers to at all — never as a second opinion once a person has,
so a group whose name happens to share a member's own first word can never
shadow that person's own mention. A resolved group expands into one
`PersonMention` per member, all sharing the token's span: "@household"
naming two people renders and saves exactly as "@gideon @tessa" would have,
which is what lets every downstream reader (the tinted-token rendering,
`personIds`) stay ignorant that groups exist at all — the same "stays in the
title, resolves live, no lift-out" mention design the section above
describes, reused rather than duplicated.

One real limitation, inherited rather than introduced: the "@" grammar only
ever matches a single word (`PERSON_TOKEN_PATTERN`), the same ceiling that
already keeps two people who share a full name from ever being one-word
mentionable. A group named "Gideon & Tessa" is not typeable as one token at
all, and a group named "The Ortegas" resolves only by its first word, "The"
— generic enough to collide with any other group starting the same way. A
group meant to be tagged wants a single tag-friendly word for a name, the
same as a person's own name already needs to be; the demo seed's "Household"
is exactly that.

**Display re-tinting stays honest the same way an individual mention
already is.** `TaskItem`/`LogbookScreen`/`SearchScreen`/`QuickSearchModal`
match only against `peopleOn(task)`, never the whole roster — and the group
tokens they pass alongside it are restricted to groups whose *entire*
current membership is already in that task's `personIds`
(`groupMentionTokens(task.personIds)` in `peopleRegistry.ts`). A group that
grew a third member after a task was tagged doesn't relight for someone the
task never named; it simply stops resolving as that group at all, the same
"only what the row still supports" rule the single-person case follows.
