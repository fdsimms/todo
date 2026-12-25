import { primaryNickname } from './nicknames';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import type { Person, PersonGroup, Task } from '../types';
import { getDayStart } from './dateUtils';
import { generatedSourceOf, liveGeneratedTasksOfKind } from './generatedTasks';
import type { HistoryEntry } from './personHistory';

/**
 * "Catch up with Sarah" — the nudge, and the most dangerous thing in the people
 * layer to get wrong.
 *
 * Read `docs/arch/people.md` before changing anything here. Structurally this
 * is `projectReviewTasks.ts` one shelf over and that file's header is worth
 * reading too, but the differences are where the care is: a project can be
 * behind and a person cannot, so nothing here ranks anybody, scores anybody, or
 * says how a relationship is going.
 *
 * Pure, and takes `today` rather than reading the clock.
 */

/**
 * How long a swipe-away holds for.
 *
 * `projectReview` scopes its decline to the *day*, which is right there and
 * nagging here: a project you put off is still sitting in your work, whereas a
 * nudge about Sarah returning tomorrow morning reads as the app disagreeing
 * with you about a friendship. A week is long enough to mean "not now" and
 * short enough that a real intention is not lost.
 *
 * Floored at the cadence, so somebody you asked to be reminded about every four
 * days is not silenced for seven by one swipe. That was the objection to
 * cadence-scoped declines in `projectReview` (a fortnightly project buried for
 * a fortnight by one tap) and it only bites in the other direction.
 */
export const REACH_OUT_DECLINE_DAYS = 7;

export function declineHoldDays(cadenceDays: number): number {
  return cadenceDays > 0 ? Math.min(REACH_OUT_DECLINE_DAYS, cadenceDays) : REACH_OUT_DECLINE_DAYS;
}

/** Whether this person's nudge was swiped away recently enough to still hold. */
export function declinedRecently(
  person: Pick<Person, 'reachOutDeclinedAt' | 'cadenceDays'>,
  today: Date
): boolean {
  if (!person.reachOutDeclinedAt) return false;
  const since = differenceInCalendarDays(today, getDayStart(new Date(person.reachOutDeclinedAt)));
  return since < declineHoldDays(person.cadenceDays);
}

/**
 * Whether the "turn off reminders for X" offer (WhenPicker's reach-out
 * variant of the postpone-check banner) was declined recently enough to stay
 * quiet — same hold window `declinedRecently` gives the row's own swipe-away,
 * so a person who says "not now" either way gets the same breathing room.
 */
export function offerDeclinedRecently(
  person: Pick<Person, 'reachOutOfferDeclinedAt' | 'cadenceDays'>,
  today: Date
): boolean {
  if (!person.reachOutOfferDeclinedAt) return false;
  const since = differenceInCalendarDays(today, getDayStart(new Date(person.reachOutOfferDeclinedAt)));
  return since < declineHoldDays(person.cadenceDays);
}

/**
 * The id a reach-out task speaks for, or null for any other task — a
 * personId for a solo nudge, or a `PersonGroup` id once
 * `collapseGroupedReachOuts` has folded several people into one row. The name
 * predates groups; callers that need to tell the two apart resolve the id
 * against `usePersonGroupStore` first, the same resolve-or-shrug every other
 * cross-entity pointer in this layer uses.
 */
export function reachOutPersonId(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId'>
): string | null {
  return generatedSourceOf(task, 'reachOut');
}

/**
 * Who a reach-out task's answer is logged against: the person when its source is
 * a person, or every member when it is a `PersonGroup` the nudge folded several
 * people into. Empty when the source no longer resolves (a deleted person),
 * which leaves the task unlogged rather than writing an id nothing can read.
 */
export function reachOutNamedPeopleIds(
  sourceId: string,
  people: readonly Pick<Person, 'id' | 'groupId'>[],
  groups: readonly Pick<PersonGroup, 'id'>[]
): string[] {
  if (people.some(p => p.id === sourceId)) return [sourceId];
  if (!groups.some(g => g.id === sourceId)) return [];
  return people.filter(p => p.groupId === sourceId).map(p => p.id);
}

/**
 * The people a catch-up task's answer logs it against, or none when it isn't a
 * catch-up task, has no answer, or its person is gone. Those ids go on the
 * completed row, which is what puts it in their history. See `CATCH_UP_PROMPT`.
 */
export function catchUpLogIds(
  task: Pick<Task, 'generatedKind' | 'generatedSourceId'>,
  answer: string | null | undefined,
  people: readonly Pick<Person, 'id' | 'groupId'>[],
  groups: readonly Pick<PersonGroup, 'id'>[],
): string[] {
  const sourceId = reachOutPersonId(task);
  if (!sourceId || !answer?.trim()) return [];
  return reachOutNamedPeopleIds(sourceId, people, groups);
}

/**
 * The prompt a catch-up task asks when it is ticked, in place of the generic
 * "Answer". **The answer is the log**: a catch-up task carries no `personIds`
 * (see `checkReachOutTasks`), and `completeTask` stamps them only when this
 * question was answered, so ticking it without one claims nothing happened.
 */
export const CATCH_UP_PROMPT = {
  label: 'What did you do?',
  placeholder: 'e.g. Called, talked about the move',
  help: 'Added to their history.',
  skip: 'Complete without logging',
} as const;

/**
 * The row's title.
 *
 * **The note wins when there is one**, which is rule 7 in miniature and most of
 * what keeps this warm: "Ask Tessa about the new job" is a reason to get in
 * touch, where "Catch up with Tessa" is only a prompt to. The clock decides
 * *when* to speak; what it says should come from something you wrote whenever
 * there is something to use.
 *
 * The fallback proposes an action rather than reporting a deficit. "Catch up
 * with Sarah" is a thing to do; "You haven't seen Sarah" is a scoreboard with
 * one entry, and it is the one string in the feature that arrives uninvited.
 */
export function reachOutTitle(person: Pick<Person, 'name' | 'nickname' | 'askAbout'>): string {
  const who = primaryNickname(person.nickname) || person.name.trim();
  const ask = person.askAbout.trim();
  if (ask) return `Ask ${who} about ${ask}`;
  return `Catch up with ${who}`;
}

/**
 * People whose nudge has already been dealt with, and for how long that counts.
 *
 * Ticking one off leaves no live task, so without this the next foreground
 * writes an identical row — the same blind spot `projectsReviewedToday` covers.
 * Archiving counts too, being the app's other explicit "I've dealt with this".
 *
 * Held for the same window a decline is, rather than for the day: completing
 * "Catch up with Sarah" without logging anything should not hand it straight
 * back tomorrow. A real catch-up usually also produces a history entry, which
 * resets the clock properly on its own.
 */
export function reachOutsHandledRecently(
  tasks: readonly Pick<Task, 'generatedKind' | 'generatedSourceId' | 'completed' | 'completedAt' | 'archived' | 'archivedAt'>[],
  today: Date,
  holdDays: number = REACH_OUT_DECLINE_DAYS
): Set<string> {
  const done = new Set<string>();
  for (const task of tasks) {
    const personId = reachOutPersonId(task);
    if (!personId) continue;
    const stamp = (task.completed && task.completedAt) || (task.archived && task.archivedAt) || null;
    if (!stamp) continue;
    if (differenceInCalendarDays(today, getDayStart(new Date(stamp))) < holdDays) done.add(personId);
  }
  return done;
}

/** One person who should have a reach-out task sitting on the list right now. */
export interface ReachOutWant {
  personId: string;
  title: string;
  phoneNumber: string | null;
}

/** What the pass needs to know about one person, with their history folded in. */
export interface ReachOutCandidate {
  person: Person;
  /** Null when nothing is on file, which counts as "it has been long enough". */
  lastTogether: Date | null;
}

/**
 * Who should have a nudge right now.
 *
 * **The order is the user's own, not a ranking of neglect.** This is the one
 * place the cap forces the app to choose between people, and sorting by
 * longest-since — the obvious answer — is precisely the thing
 * `docs/arch/people.md` rules out, even done invisibly. So the tie is broken by
 * `sortOrder`, the hand-drag on the People screen, which is the only ranking
 * the feature is allowed to contain because it is the one somebody made on
 * purpose.
 *
 * The cost, stated plainly: somebody at the bottom of a long list whose two
 * neighbours above are perpetually due could wait. In practice the set rotates,
 * because acting on a nudge resets that person's clock and drops them out. It
 * is the honest trade, and the alternative is the app quietly deciding which
 * friend it thinks you have let down most.
 *
 * Somebody with no history at all is measured against `cadenceSetAt` instead —
 * the day the cadence was turned on. Opting somebody in must not itself read as
 * "it has already been long enough": the first nudge waits out the cadence from
 * there, same as it eventually will from real history. A person with neither
 * (an install that opted in before this field existed) falls back to counting
 * as due immediately, which is the old behavior rather than a new one.
 */
export function wantedReachOuts(
  candidates: readonly ReachOutCandidate[],
  today: Date,
  handledRecently: ReadonlySet<string> = new Set(),
  cap: number = Infinity
): ReachOutWant[] {
  return candidates
    .filter(({ person, lastTogether }) => {
      // A business gets no check-ins at all — see docs/arch/people.md,
      // "Businesses don't get check-ins". `PersonEditor` already forces
      // `nudgeOptIn`/`cadenceDays` off when saving one, but this is the gate
      // that actually decides who gets nudged, so it holds even if a business
      // somehow carries a cadence (a stale row from before this existed, a
      // hand-edited import).
      if (person.kind === 'business') return false;
      // The real gate, and it is off on every new person: nothing about
      // somebody may appear in a nudge surface until this is explicitly true.
      if (!person.nudgeOptIn || person.cadenceDays <= 0) return false;
      if (person.archived) return false;
      if (handledRecently.has(person.id)) return false;
      if (declinedRecently(person, today)) return false;
      const anchor = lastTogether ?? (person.cadenceSetAt ? new Date(person.cadenceSetAt) : null);
      if (!anchor) return true;
      // The anchor is a raw timestamp and `today` a logical day, so the anchor
      // is moved onto its logical day too, or a catch-up ticked off before the
      // reset hour counts from the calendar day after and nudges a day late.
      return differenceInCalendarDays(today, getDayStart(anchor)) >= person.cadenceDays;
    })
    .sort((a, b) => a.person.sortOrder - b.person.sortOrder)
    .slice(0, Math.max(0, cap))
    .map(({ person }) => ({
      personId: person.id,
      title: reachOutTitle(person),
      phoneNumber: person.phoneNumber,
    }));
}

/**
 * How many new catch-ups may land on one day. Several people coming due at once
 * (a cadence turned on for a whole address book, or a trip away) would otherwise
 * put all of them on Today together, which asks for a ranking nobody wants to
 * make and is easy to answer by doing none of them.
 */
export const REACH_OUTS_PER_DAY = 2;

/**
 * Which day each new catch-up lands on, as a whole number of days from today.
 *
 * **Staggers, never caps.** Everybody who is due still gets a row; the later
 * ones simply start on a later day (Later, until then), so no row is withheld
 * and nothing arrives because somebody else's row freed a slot. That keeps the
 * "no cap" rule in `docs/arch/people.md` while stopping a pile-up.
 *
 * `newIds` must already be in the user's own `sortOrder`, since that is the
 * only order the feature may use. `takenOffsets` is where the live catch-ups
 * already sit (a negative one counts as today), so a day that is full of
 * earlier rows is skipped rather than overfilled.
 */
export function staggerReachOutDays(
  newIds: readonly string[],
  takenOffsets: readonly number[],
  perDay: number = REACH_OUTS_PER_DAY
): Map<string, number> {
  const load = new Map<number, number>();
  for (const offset of takenOffsets) {
    const day = Math.max(0, offset);
    load.set(day, (load.get(day) ?? 0) + 1);
  }
  const limit = Math.max(1, perDay);
  const placed = new Map<string, number>();
  let day = 0;
  for (const id of newIds) {
    while ((load.get(day) ?? 0) >= limit) day += 1;
    placed.set(id, day);
    load.set(day, (load.get(day) ?? 0) + 1);
  }
  return placed;
}

/**
 * The rows whose reason has gone.
 *
 * A nudge stops being wanted the moment anything lands in that person's history
 * — including from this very row — and nothing about completing a task knows a
 * "Catch up with Sarah" is sitting on Today. Same argument
 * `staleProjectReviewTasks` makes for running on a sweep.
 *
 * Judged against everybody still due rather than against the capped set: losing
 * the contest for a slot is no reason to delete a row the user already deferred
 * to Saturday.
 */
export function staleReachOutTasks<
  T extends Pick<Task, 'generatedKind' | 'generatedSourceId' | 'completed' | 'archived'>
>(tasks: readonly T[], stillDue: ReadonlySet<string>): T[] {
  return liveGeneratedTasksOfKind(tasks, 'reachOut').filter(task => {
    const personId = reachOutPersonId(task);
    return !personId || !stillDue.has(personId);
  });
}

/**
 * When the newest of a person's history rows was written, as epoch ms, or null
 * when they have none.
 *
 * Not when it happened (`HistoryEntry.at`, which a backdated "Add to history"
 * puts in the past) but when the row came to exist: the later of its
 * `createdAt` and its `completedAt`. A catch-up row ticked with an answer was
 * created when it was offered and joins the history at its completion; an
 * entry added by hand today and dated last week was written today.
 */
export function latestHistoryWrite(
  tasks: readonly Pick<Task, 'id' | 'createdAt' | 'completedAt'>[],
  entries: readonly Pick<HistoryEntry, 'taskId'>[]
): number | null {
  const byId = new Map(tasks.map(t => [t.id, t]));
  let latest: number | null = null;
  for (const entry of entries) {
    const task = byId.get(entry.taskId);
    if (!task) continue;
    const created = Date.parse(task.createdAt);
    const completed = task.completedAt ? Date.parse(task.completedAt) : NaN;
    const written = Math.max(Number.isNaN(created) ? -Infinity : created, Number.isNaN(completed) ? -Infinity : completed);
    if (Number.isFinite(written) && (latest === null || written > latest)) latest = written;
  }
  return latest;
}

/**
 * Whether a catch-up row that is no longer due was answered (something landed
 * in the history after it was offered) rather than written without the history
 * that makes it unneeded.
 *
 * Only the first is satisfaction, and kept ready to tick. The second is a row a
 * device wrote before it had seen that history: the background run, or a
 * foreground pass that beat the sync pull, reads Thanksgiving as missing and
 * offers "Catch up with Mom" two weeks early. When the history then arrives,
 * keeping the row as "answered" would leave that early copy on the list for
 * good, so it is withdrawn instead. A cadence lengthened since the row was
 * offered lands here too: nothing was done, so nothing is ready.
 */
export function answeredSinceOffered(
  row: Pick<Task, 'createdAt'>,
  latestWrite: number | null
): boolean {
  if (latestWrite === null) return false;
  const offered = Date.parse(row.createdAt);
  return Number.isNaN(offered) || latestWrite >= offered;
}

/**
 * A `ReachOutWant` that may speak for more than one person — see
 * `collapseGroupedReachOuts`. `sourceId` is what gets written as the
 * generated task's `generatedSourceId`: a lone want's own `personId`, or the
 * shared group's id once collapsed.
 */
export interface GroupedReachOutWant extends ReachOutWant {
  sourceId: string;
}

/**
 * The group a person's reach-out is shared through, or null when it is theirs
 * alone: ungrouped, a group that vanished, or one set to catch up separately.
 * Both the shared history and the collapse read this, so the two can't
 * disagree about whether somebody is part of a pair.
 */
export function sharedReachOutGroupId(
  person: Pick<Person, 'groupId'>,
  groups: readonly Pick<PersonGroup, 'id' | 'catchUpSeparately'>[]
): string | null {
  if (!person.groupId) return null;
  const group = groups.find(g => g.id === person.groupId);
  return group && !group.catchUpSeparately ? group.id : null;
}

/** Whose tasks count toward this person's last-together date. */
export function reachOutHistoryIds(
  person: Pick<Person, 'id' | 'groupId'>,
  people: readonly Pick<Person, 'id' | 'groupId'>[],
  groups: readonly Pick<PersonGroup, 'id' | 'catchUpSeparately'>[]
): string[] {
  const groupId = sharedReachOutGroupId(person, groups);
  return groupId ? people.filter(p => p.groupId === groupId).map(p => p.id) : [person.id];
}

/**
 * Folds simultaneous wants naming people in the same `PersonGroup` into one
 * row — a couple due for a nudge at once gets "Catch up with the Ortegas"
 * once, not "Catch up with Sam" and "Catch up with Jamie" back to back. See
 * the "Groups" section of `docs/arch/people.md`.
 *
 * Deliberately a pass over `wantedReachOuts`' own output rather than a change
 * to that function: `wantedReachOuts` is what the existing tests pin down —
 * the cadence gate, the decline hold, the sortOrder tie-break — and none of
 * that changes for a solo want or for a group with only one member currently
 * due. This only ever *merges* rows that function already decided were each
 * independently due.
 *
 * **Order is preserved from `wants`**, so pass the uncapped, already
 * `sortOrder`-sorted list (`wantedReachOuts(candidates, today, handled,
 * candidates.length)`) and cap the result of this instead — capping first
 * would cut a couple's second member out of the set before they had a chance
 * to collapse, silently defeating the whole point on a day both happen to be
 * due. A collapsed entry lands at its earliest-ranked member's position, so
 * the cap's own tie-break still runs on hand-order, never on who asked first.
 */
export function collapseGroupedReachOuts(
  wants: readonly ReachOutWant[],
  groupIdOf: (personId: string) => string | null,
  groupNameOf: (groupId: string) => string | null
): GroupedReachOutWant[] {
  const seen = new Set<string>();
  const collapsed: GroupedReachOutWant[] = [];
  for (const want of wants) {
    if (seen.has(want.personId)) continue;
    const groupId = groupIdOf(want.personId);
    if (!groupId) {
      seen.add(want.personId);
      collapsed.push({ ...want, sourceId: want.personId });
      continue;
    }
    const groupMates = wants.filter(w => !seen.has(w.personId) && groupIdOf(w.personId) === groupId);
    groupMates.forEach(w => seen.add(w.personId));
    if (groupMates.length === 1) {
      collapsed.push({ ...want, sourceId: want.personId });
      continue;
    }
    const name = groupNameOf(groupId);
    // personId and phoneNumber have to name the same person, or the row's
    // link button (built from personId) and its call/text buttons (built
    // from phoneNumber) would point at two different members of the group.
    const representative = groupMates.find(w => w.phoneNumber) ?? groupMates[0];
    collapsed.push({
      // Kept for readers that still expect a single person, not written
      // anywhere as this want's identity — `sourceId` is that.
      personId: representative.personId,
      title: name ? `Catch up with ${name}` : want.title,
      phoneNumber: representative.phoneNumber,
      sourceId: groupId,
    });
  }
  return collapsed;
}

/**
 * How often you two actually get together, in days, or null when there is not
 * enough to say so honestly.
 *
 * **This is what lets the app offer a cadence instead of asking you to declare
 * one**, which is rule 5 and the coldest interaction in the feature avoided.
 * Picking "every 14 days" for somebody you love is a small confession; being
 * shown a number that came out of your own history is not.
 *
 * `rhythms.ts`'s discipline, deliberately: a sample floor, and silence below
 * it. Three coffees is not a rhythm, and a suggestion built on two would be the
 * app inventing a fact about a friendship.
 *
 * The **median** gap rather than the mean, because one six-month stretch
 * between two otherwise-monthly visits should not double the answer. Rounded up
 * to a whole day, and never below one.
 */
export const MIN_CADENCE_SAMPLES = 4;

export function observedCadenceDays(entries: readonly HistoryEntry[]): number | null {
  // N entries give N-1 gaps, so the floor is on the gaps rather than the rows.
  if (entries.length < MIN_CADENCE_SAMPLES) return null;
  const times = entries.map(e => new Date(e.at).getTime()).sort((a, b) => a - b);
  const gaps: number[] = [];
  for (let i = 1; i < times.length; i++) {
    gaps.push(Math.max(1, Math.round((times[i] - times[i - 1]) / 86_400_000)));
  }
  if (gaps.length === 0) return null;
  gaps.sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median = gaps.length % 2 === 0 ? (gaps[mid - 1] + gaps[mid]) / 2 : gaps[mid];
  return Math.max(1, Math.round(median));
}

/**
 * The offer's own words, or null when there is nothing honest to say.
 *
 * Carries the reason it thinks so, the way every claim in `rhythms.ts` does:
 * the number came from your own history, and saying so is what stops it reading
 * as the app's opinion about how often you ought to see somebody.
 */
export function describeObservedCadence(days: number | null): string | null {
  if (days === null) return null;
  if (days <= 10) return `You two usually get together about every ${days} ${days === 1 ? 'day' : 'days'}`;
  if (days <= 24) return 'You two usually get together about every couple of weeks';
  if (days <= 45) return 'You two usually get together about once a month';
  if (days <= 100) return 'You two usually get together every couple of months';
  return 'You two usually get together a few times a year';
}
