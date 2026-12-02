import { format } from 'date-fns/format';
import type { GroceryItem, ItemProduct } from '../types';
import {
  OUT_OF_IT_UNTIL,
  isRunningLow,
  pantryGuessElapsedFraction,
  pantryGuessLapsedDays,
  probablyHaveReason,
} from './grocerySuggest';
import { PANTRY_CHECK_GRACE_DAYS } from './pantryCheckTasks';
import { daysUntilDay } from './freshness';
import { liveExpiresAt } from './groceryShelfLife';

/**
 * The pantry review deck — the whole cupboard, one card at a time.
 *
 * `pantryCheck` (see `pantryCheckTasks.ts`) asks "do you still have X" one
 * item at a time, metered to three rows and gated hard, because a question
 * arriving on Today unasked is expensive. This is the same question asked the
 * other way round: the user has opened the deck on purpose, is standing in
 * front of the cupboard, and wants to be asked about everything at once.
 *
 * **It is a correction pass, not an inventory.** `docs/arch/groceries.md` rules
 * out growing a check-in gesture onto `KitchenScreen`'s rows, and that stands —
 * the browsing surface must not become a chore you are behind on. What makes
 * this a different animal is that it is opened deliberately, it is finite, and
 * it writes nothing the two pantry pills could not already write. "Computed
 * first, corrected second" is the rule; this is the second half, in bulk.
 *
 * Four things keep it from turning back into the inventory it must not be:
 *
 * - **An answer stands.** `PANTRY_REVIEW_QUIET_DAYS` keeps a row that has just
 *   been answered out of the next deck, because none of the three answers takes
 *   the row out of the qualifying set by itself.
 * - **The deck ends.** `MAX_PANTRY_REVIEW_CARDS` bounds it and
 *   `PANTRY_CHECK_GRACE_DAYS` bounds what qualifies at all. Without the second
 *   one the qualifying set is most of the catalog, back to the first trip ever
 *   recorded — the same flood that constant was written for, and the reason
 *   it is imported rather than copied: one owner for "how stale a lapse can be
 *   and still be worth asking about", so the drip and the deck can't disagree
 *   about which items are in doubt.
 * - **It is ordered by doubt**, not by name or aisle. A deck that opens on the
 *   things the app is surest about is a deck that wastes the user's first ten
 *   swipes confirming what it already believed.
 * - **It answers with the assertions that already exist** — `onHandUntil`,
 *   `runningLowAt`, and the "Out of it" sentinel, plus the new-packet clear a
 *   receipt or scan already does. No quantities, no per-card expiry, no
 *   freezer. Those are the inventory creeping back in.
 */

/**
 * What a swipe says. Deliberately the states the pantry can already be told
 * about: `runningLowAt` is the middle of the scale that "Got it"/"Out of it"
 * was missing (see `docs/arch/groceries.md`), and it is the one answer with an
 * outlet — it puts the row on the shopping list, which is what gives a review
 * pass something to show for itself.
 *
 * `new` is "I just got another one": the packet the card was asking about is
 * gone and a fresh one is here. A restock is something you say standing at the
 * cupboard, so every place that asks about stock offers it: the deck, the
 * Describe and scan sheets' pantry control, the check card and the blank
 * picker's past-use-by row.
 */
export type PantryReviewAnswer = 'have' | 'low' | 'out' | 'new';

/**
 * Whether the deck puts the row on the home list with this answer. "Out of it"
 * and "Running low" both do, since flagging something as nearly gone is nearly
 * always a request to buy it; the exception is the deck's "Take off" line, shown
 * right after the swipe, which is why there is no switch to set beforehand. The
 * swipe, the buttons and the finished list's chips all ask here, so they can't
 * disagree.
 */
export function pantryAnswerAddsToList(answer: PantryReviewAnswer): boolean {
  return answer === 'out' || answer === 'low';
}

/** What the line under the card says after an add-to-list answer, in its three states. */
export interface PantryListNotice {
  name: string;
  answer: 'out' | 'low';
  /** False when the row was already on the home list, so nothing was added. */
  added: boolean;
  takenOff: boolean;
}

/** The line shown under the deck after "Out of it" or "Running low": what happened to the list, and the answer that stays. */
export function describePantryListNotice(n: PantryListNotice): { title: string; detail: string | null } {
  const standing = n.answer === 'out' ? 'Out of it' : 'Running low';
  if (n.takenOff) return { title: `${n.name} taken off the list`, detail: `Still marked ${standing.toLowerCase()}` };
  if (!n.added) return { title: `${n.name} is already on the list`, detail: standing };
  return { title: `${n.name} added to the list`, detail: standing };
}

/**
 * How many cards one session can hold.
 *
 * A pantry is hundreds of rows and a deck that long is the treadmill this
 * feature exists to avoid — twenty is about a minute of swiping, which is a
 * session rather than a chore. What the cap leaves out is reported rather than
 * silently dropped (`omitted` below), and the ordering means what it leaves out
 * is what the app was least unsure about.
 */
export const MAX_PANTRY_REVIEW_CARDS = 20;

/**
 * How long an answer stands before the same row is worth a card again.
 *
 * **Every answer this deck writes leaves the row still qualifying for it**, and
 * that was the hole. "Still have it" renews `onHandUntil` and "Running low"
 * sets `runningLowAt`; both make the row `asserted`, which is a tier the deck
 * cards on purpose (asked last, but asked). So a pass answered on Tuesday
 * evening dealt itself back the same twenty cards on Tuesday night, with the
 * answers as the reason they qualified. Only "Out of it" left, and only because
 * the sentinel excludes it.
 *
 * A week, which is comfortably more than the day an answer obviously has to
 * survive and less than the fortnight `PANTRY_CHECK_GRACE_DAYS` keeps a lapse
 * interesting for. The deck is a thing you open now and then rather than daily,
 * so the window that matters is "not the same cupboard twice in one shop".
 *
 * Plain elapsed days rather than logical ones, the same reading every pantry
 * window takes: how long ago the user said it is a real duration, not a
 * position in their day.
 */
export const PANTRY_REVIEW_QUIET_DAYS = 7;

/**
 * How many days past its use-by day a row on hand must be before it goes to the
 * front of the deck. Food a day or two past its date is questionable and the
 * kitchen already says so ("2 days past"); a week is where it is more likely
 * forgotten than still good, and the row is still being counted as on hand.
 */
export const PANTRY_PAST_USE_BY_DAYS = 7;

/**
 * How far through its purchase window a `guessed` row must be before it earns a
 * card. A purchase from this morning is the app's best evidence that you have
 * something, and asking about it is noise: the deck only cards a guess once
 * half its window has gone, when there is a real chance it has run down.
 * Lapsed and asserted rows are unaffected.
 */
export const PANTRY_GUESS_DOUBT_FRACTION = 0.5;

const DAY_MS = 86_400_000;

/**
 * Whether an answer already given about this row is still standing.
 *
 * An unparseable or missing stamp reads as "nothing said", which is the
 * generous direction: the worst it costs is one card the user has seen before,
 * where the other way round loses a row from the deck for good.
 */
function answerStillStands(item: GroceryItem, now: Date): boolean {
  if (!item.pantryReviewedAt) return false;
  const at = new Date(item.pantryReviewedAt).getTime();
  if (Number.isNaN(at)) return false;
  return (now.getTime() - at) / DAY_MS < PANTRY_REVIEW_QUIET_DAYS;
}

/**
 * How sure the app currently is about one row, worst first. The deck's sort
 * key, and the reason a card is in the deck at all.
 *
 * - `pastUseBy` — still counted as on hand, with a use-by day more than
 *   `PANTRY_PAST_USE_BY_DAYS` gone. The app is *sure* it has the thing, which is
 *   the problem: nothing else in the deck would ever ask about it, because a
 *   use-by day does not lapse the way a purchase guess does. Asked first, the
 *   longest overdue first, and the answers are the same three: "Out of it"
 *   clears the date, "Got it" says it is fine.
 * - `lapsed` — the purchase reading's window has run out, so the app has
 *   stopped having an opinion and nothing was written when it did. This is the
 *   one state change in the whole kitchen a person cannot see happen, and the
 *   single most useful thing a review can fix.
 * - `guessed` — still on hand, but only because a purchase says so. Confirming
 *   is not a no-op: it converts a guess with a shelf life into an explicit
 *   assertion, which is why these are in the deck rather than filtered out.
 * - `asserted` — the user has said something about this row (Got it, frozen,
 *   opened, running low). Asked last, because the app has already been told.
 */
export type PantryDoubt = 'pastUseBy' | 'lapsed' | 'guessed' | 'asserted';

const DOUBT_ORDER: readonly PantryDoubt[] = ['pastUseBy', 'lapsed', 'guessed', 'asserted'];

export interface PantryReviewCard {
  item: GroceryItem;
  doubt: PantryDoubt;
  /**
   * `probablyHaveReason`'s own words, or null once the guess has lapsed and
   * there is no reason left to give. That function owns this wording — the
   * same line the item sheet, the kitchen row and a week plan already show,
   * and a second phrasing here would be a second thing to keep true.
   */
  reason: string | null;
  /** Days since the purchase window closed, for a `lapsed` card only. */
  lapsedDays: number | null;
  /** Days past the use-by day, for a `pastUseBy` card only. */
  daysPastUseBy: number | null;
}

export interface PantryReviewDeck {
  cards: PantryReviewCard[];
  /**
   * Qualifying rows the cap left out. Rendered in the finished state rather
   * than swallowed: a session that quietly covered a fifth of the cupboard and
   * said "all done" is lying about what it did.
   */
  omitted: number;
}

/**
 * Every row worth asking about, worst doubt first.
 *
 * Four exclusions, each of which would otherwise put a card in the deck that
 * has no honest answer:
 *
 * - **Staples.** "Always have it" is a standing fact rather than a guess, and
 *   the deck's own left swipe contradicts it. `correctableHaveReason` draws the
 *   same line for the same reason.
 * - **Rows already marked "Out of it".** The question has been answered; asking
 *   again is the drip's `pantryCheckDeclinedAt` problem in card form.
 * - **Rows answered recently.** The three answers all leave the row qualifying
 *   for the deck, so without `PANTRY_REVIEW_QUIET_DAYS` a pass reopened after
 *   it finished dealt the same cards back — see that constant.
 * - **Rows only a box vouches for.** The three answers write the *item's*
 *   columns, and an item on hand solely because one packet is in the freezer is
 *   a claim about that packet — see `ItemProduct`'s four pantry columns. Saying
 *   "out of it" at the item level there would overwrite a box-level fact the
 *   user set deliberately, which is exactly the cascade the per-box actions
 *   refuse to do.
 */
export function buildPantryReviewDeck(
  items: readonly GroceryItem[],
  now: Date,
  products: readonly ItemProduct[] = []
): PantryReviewDeck {
  const candidates: PantryReviewCard[] = [];

  for (const item of items) {
    if (item.isStaple) continue;
    if (item.onHandUntil === OUT_OF_IT_UNTIL) continue;
    if (answerStillStands(item, now)) continue;

    // The item's own claim, deliberately read without its boxes. A row a box
    // answers for is skipped below rather than carded, so the products are
    // consulted only to tell "nothing vouches for this" apart from "a packet
    // does" — never to build the card itself.
    const reason = probablyHaveReason(item, now, []);
    if (reason) {
      // Before the tier tests below: a long-expired row is carded whatever else
      // the app believes about it. `liveExpiresAt` is null while frozen, so a
      // frozen packet's old date never counts.
      const useBy = liveExpiresAt(item);
      const past = useBy ? -daysUntilDay(useBy, now) : 0;
      if (past > PANTRY_PAST_USE_BY_DAYS) {
        candidates.push({ item, doubt: 'pastUseBy', reason, lapsedDays: null, daysPastUseBy: past });
        continue;
      }
      // An explicit assertion outranks the purchase reading inside
      // `probablyHaveReason`, so the columns are what decide the tier here
      // rather than the prose it returned — the same "read the columns, not
      // the string" rule `correctableHaveReason` follows.
      const asserted = isAsserted(item, now);
      // A guess from a purchase that has barely aged has nothing to doubt yet.
      if (!asserted && pantryGuessElapsedFraction(item, now) < PANTRY_GUESS_DOUBT_FRACTION) continue;
      candidates.push({
        item,
        doubt: asserted ? 'asserted' : 'guessed',
        reason,
        lapsedDays: null,
        daysPastUseBy: null,
      });
      continue;
    }

    // Nothing at item level. A packet still on hand answers for it, and that
    // is not an item-level question.
    if (probablyHaveReason(item, now, products)) continue;

    const lapsedDays = pantryGuessLapsedDays(item, now);
    if (lapsedDays === null || lapsedDays > PANTRY_CHECK_GRACE_DAYS) continue;
    candidates.push({ item, doubt: 'lapsed', reason: null, lapsedDays, daysPastUseBy: null });
  }

  candidates.sort(comparePantryReviewCards);
  return {
    cards: candidates.slice(0, MAX_PANTRY_REVIEW_CARDS),
    omitted: Math.max(0, candidates.length - MAX_PANTRY_REVIEW_CARDS),
  };
}

/**
 * Whether the row carries a live claim of its own rather than a purchase guess.
 *
 * Mirrors `probablyHaveReason`'s own precedence for the states that outrank the
 * purchase reading. `onHandUntil` is read as "live assertion" only while it is
 * still in the future: a lapsed "Got it" hands the question back to the guess
 * rather than counting as something the user said (see `onHandAssertion`).
 */
function isAsserted(item: GroceryItem, now: Date): boolean {
  if (isRunningLow(item, now) || item.frozenAt || item.openedAt) return true;
  if (!item.onHandUntil) return false;
  const until = new Date(item.onHandUntil).getTime();
  return !Number.isNaN(until) && until >= now.getTime();
}

/**
 * Worst doubt first, then the most answerable card inside each tier.
 *
 * A fresh lapse beats an old one and an old purchase beats a recent one, which
 * is the same idea twice: ask about the thing whose answer the user can still
 * remember, and about the guess closest to running out.
 */
function comparePantryReviewCards(a: PantryReviewCard, b: PantryReviewCard): number {
  const tier = DOUBT_ORDER.indexOf(a.doubt) - DOUBT_ORDER.indexOf(b.doubt);
  if (tier !== 0) return tier;
  if (a.doubt === 'pastUseBy') {
    const overdue = (b.daysPastUseBy ?? 0) - (a.daysPastUseBy ?? 0);
    if (overdue !== 0) return overdue;
  }
  if (a.doubt === 'lapsed') {
    const lapse = (a.lapsedDays ?? 0) - (b.lapsedDays ?? 0);
    if (lapse !== 0) return lapse;
  }
  if (a.doubt === 'guessed') {
    const purchase = (a.item.lastPurchasedAt ?? '').localeCompare(b.item.lastPurchasedAt ?? '');
    if (purchase !== 0) return purchase;
  }
  return a.item.name.localeCompare(b.item.name);
}

/**
 * The card's second line when there is no `reason` to show — a lapsed row has
 * dropped out of the pantry, so `probablyHaveReason` has nothing to say about
 * it and the card would otherwise be a bare name.
 *
 * Same `MMM d` shape the purchase reading itself uses, so the two lines read as
 * one voice rather than as two formats.
 */
export function describeLastPurchase(item: Pick<GroceryItem, 'lastPurchasedAt'>): string | null {
  if (!item.lastPurchasedAt) return null;
  const at = new Date(item.lastPurchasedAt);
  if (Number.isNaN(at.getTime())) return null;
  return `Last bought ${format(at, 'MMM d')}`;
}

/**
 * The card's "Added Nov 12" line: when the row first entered the pantry, so
 * the person can tell a row they have had for weeks from one just restocked.
 * Same `MMM d` shape as `describeLastPurchase`.
 */
export function describePantryAdded(item: Pick<GroceryItem, 'createdAt'>): string | null {
  if (!item.createdAt) return null;
  const at = new Date(item.createdAt);
  if (Number.isNaN(at.getTime())) return null;
  return `Added ${format(at, 'MMM d')}`;
}

/**
 * The doubt pill, or null for a card that hasn't got one.
 *
 * Only a `lapsed` or `pastUseBy` card carries one: it is the reason that card is at the front
 * of the deck, and the one fact about it the app has never had a way to show.
 * A `guessed` card's own reason line already says how sure the app is, and
 * captioning it twice is the noise `tripMarkerFor`'s silence-by-default rule
 * exists to avoid.
 */
export function describePantryDoubt(card: PantryReviewCard): string | null {
  if (card.doubt === 'pastUseBy' && card.daysPastUseBy !== null) {
    return `${Math.round(card.daysPastUseBy)} days past its use-by date`;
  }
  if (card.doubt !== 'lapsed' || card.lapsedDays === null) return null;
  // What lapsed is how long this usually lasts between purchases
  // (`pantryGuessLapsedDays`), not a use-by date: "Estimated use-by passed"
  // read as the food having gone off, on a jar of flour that hasn't.
  if (card.lapsedDays <= 0) return 'Usually gone by now';
  if (card.lapsedDays === 1) return 'Usually gone by yesterday';
  return `Usually gone ${Math.round(card.lapsedDays)} days ago`;
}

/**
 * What the finished state says. Names the cap's leftovers, and a session's
 * own skips, rather than letting either read as having covered the cupboard
 * — the same reasoning behind naming `omitted` at all, extended to a skip a
 * person chose rather than one the cap forced.
 */
export function describePantryReviewDone(answered: number, skipped: number, omitted: number): string {
  const things = answered === 1 ? '1 thing' : `${answered} things`;
  let head = answered === 0 ? 'Nothing checked' : `Checked ${things}`;
  if (skipped > 0) {
    const skippedThings = skipped === 1 ? '1 skipped' : `${skipped} skipped`;
    head = `${head}, ${skippedThings}`;
  }
  return omitted > 0 ? `${head}. ${omitted} more to go through next time.` : `${head}.`;
}
