import { isWandermentCallback } from './wandermentSync';
import { isBackfillArea, type BackfillArea } from './backfillAreas';
import { useEffect } from 'react';
import { Alert, Linking } from 'react-native';
import { alertKeyScanResult } from './keyScanAlert';
import type { JournalKind } from '../types';
import { runOrHoldForDemo } from './demoHold';
import { isDemoModeActive } from './demoState';
import { useTaskStore } from '../store/useTaskStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useStepTimerStore } from '../store/useStepTimerStore';
import { useFastStore } from '../store/useFastStore';
import { useFocusStore } from '../store/useFocusStore';
import { WORKOUT_LINK_VERBS, type WorkoutLink, type WorkoutLinkVerb } from './workoutLink';
import { applyWorkoutLink, skipRestFromLink } from './workoutLinkActions';
import { applyKeyScan } from './releaseBlocks';
import { useWidgetCompletionStore } from '../store/useWidgetCompletionStore';
import { haptics } from './haptics';
import { isOpenedFileUrl } from './alarmSounds';
import { normalizeLinkToken } from './nfcKey';
import { requestDismissAllSheets } from './sheetModal';
import { runAfterPaint } from './afterPaint';
import { landInstantly, launchSplash } from './linkLanding';
import { openScreenByName, openSettingsEntryById } from '../navigation/openScreen';
import {
  resetToToday,
  resetToGroceries,
  resetToRecipes,
  resetToRecipeDetail,
  resetToMealPlan,
  resetToCalendar,
  resetToKitchen,
  resetToPeople,
  resetToMood,
  resetToBackfill,
  resetToJournal,
  resetToFoodLog,
  resetToMedications,
  resetToBloodPressure,
  resetToWeight,
  resetToProjectPull,
  resetToProject,
  resetToSymptom,
  resetToProjects,
  resetToTask,
  resetToLocateTask,
  resetToFocusSession,
  resetToDeload,
  openQuickAddFromShortcut,
  openQuickAddEventFromShortcut,
  runWhenReady,
} from '../navigation/navigationRef';
import { MEAL_SLOTS, type MealPlanEntry, type MealSlot, type RecipeOverride } from '../types';
import { KNOWN_LINK_APPS, RETIRED_LINK_APPS } from '../constants/linkApps';

export interface AddTaskLink {
  title: string;
  notes?: string;
}

// Must match app.json's `expo.scheme`. Update here if the app is ever renamed again.
const SCHEME = 'dundundun';

// Decodes a query string into a plain map. Shared by every link in this file
// that takes parameters rather than written out per link — the escaping rules
// below are the fiddly half, and a second copy is how one of them would come to
// handle `+` and the other not.
function parseQuery(query: string): Record<string, string> {
  const params: Record<string, string> = {};
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const eq = pair.indexOf('=');
    const rawKey = eq === -1 ? pair : pair.slice(0, eq);
    const rawVal = eq === -1 ? '' : pair.slice(eq + 1);
    // `+` is a legal encoding for a space in query strings; decodeURIComponent
    // doesn't handle it, so normalise first. Swallow malformed escapes rather
    // than throwing on a stray `%`.
    const decode = (s: string) => {
      try {
        return decodeURIComponent(s.replace(/\+/g, ' '));
      } catch {
        return s.replace(/\+/g, ' ');
      }
    };
    params[decode(rawKey)] = decode(rawVal);
  }
  return params;
}

// Parses an "add task" deep link of the form `dundundun://add?title=…[&notes=…]`.
// Kept pure and dependency-free (no expo-linking) so it stays unit-testable
// under the node jest env and correctly decodes dictated text — which arrives
// full of spaces, apostrophes and the occasional ampersand. Returns null for
// anything that isn't a well-formed add link with a non-empty title.
export function parseAddTaskUrl(url: string): AddTaskLink | null {
  if (typeof url !== 'string') return null;

  // Match the scheme + `add` action, tolerating `dundundun://add`, `dundundun:///add`
  // and a trailing slash before the query string.
  const match = new RegExp(`^${SCHEME}:\\/\\/\\/?add\\/?(?:\\?(.*))?$`, 'i').exec(url.trim());
  if (!match) return null;

  const params = parseQuery(match[1] ?? '');

  const title = (params.title ?? '').trim();
  if (!title) return null;

  const notes = (params.notes ?? '').trim();
  return notes ? { title, notes } : { title };
}

// Asks before adding the task a link carries. Safe to call for any URL: non-add
// links are ignored. Returns true when the URL was an add link with a title.
//
// Asked rather than added at once, because anything can open a link: a web page
// or a message that somebody else wrote gets here the same way the person's own
// Shortcut does, and nothing in the URL says which. The question shows
// everything the link would write, the notes included. Capture without a
// question is the Add Task action (AddTaskIntent.swift), which only the person's
// own Siri, Shortcuts and Action Button can run.
export function handleIncomingUrl(url: string | null): boolean {
  if (!url) return false;
  const parsed = parseAddTaskUrl(url);
  if (!parsed) return false;
  runWhenReady(() => {
    Alert.alert(
      'Add this task from a link?',
      parsed.notes ? `${parsed.title}\n\nNotes: ${parsed.notes}` : parsed.title,
      [
        { text: 'Don’t add', style: 'cancel' },
        {
          text: 'Add task',
          onPress: () => {
            useTaskStore.getState().addTask({ title: parsed.title, notes: parsed.notes });
            haptics.success();
          },
        },
      ],
    );
  });
  return true;
}

// `dundundun://add` carrying no usable title — what the Today widget's "+"
// button opens. An add link *with* a title asks to add that task; with nothing
// to capture, the only sensible reading is "I want to type one", so it pops
// quick add instead of being dropped on the floor, which is what a title-less
// add link used to do. Defined in terms of parseAddTaskUrl rather than a second title check, so
// the two can't disagree about what counts as a title.
const ADD_PATH_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?add\\/?(?:\\?(.*))?$`, 'i');

export function isQuickAddUrl(url: string): boolean {
  if (typeof url !== 'string') return false;
  return ADD_PATH_RE.test(url.trim()) && parseAddTaskUrl(url) === null;
}

// `dundundun://addevent` — the Today widget's event shortcut (see
// targets/todo-widget/WidgetShared.swift's addEventURL), the event
// counterpart of quickAddURL: opens QuickEventSheet directly rather than
// quick add, the same one-line event capture the FAB's "Event" row offers
// (see AddTaskFab.tsx / quickEvent.ts) with the blank sheet the user then
// types into.
const ADD_EVENT_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?addevent\\/?$`, 'i');

export function isAddEventUrl(url: string): boolean {
  return typeof url === 'string' && ADD_EVENT_RE.test(url.trim());
}

// Matches the bare scheme with no path — what the Today widget's
// `.widgetURL` opens (see targets/todo-widget/TodoTodayWidget.swift). Tapping
// the widget should always surface the Today tab's Today sub-view, even if
// the app was left on a different tab/view when backgrounded.
const OPEN_APP_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?$`, 'i');

export function isOpenAppUrl(url: string): boolean {
  return typeof url === 'string' && OPEN_APP_RE.test(url.trim());
}

// `dundundun://groceries[?finish=1|?shop=<id>]` — what a recurring "Grocery
// run" task carries in its linkUrl, so the reminder to go opens the list to
// shop from. `shop` is one stop of a planned trip (see groceriesLinkUrl).
const GROCERIES_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?groceries\\/?(?:\\?(.*))?$`, 'i');

export function isGroceriesUrl(url: string): boolean {
  return typeof url === 'string' && GROCERIES_RE.test(url.trim());
}

/**
 * Does a groceries link ask for the finish sheet on arrival?
 *
 * `dundundun://groceries?finish=1` — the Finish button on the shopping trip's
 * Live Activity (targets/todo-widget/TripLiveActivity.swift). A Live Activity
 * button's intent can only run in the background, so ending a trip from the
 * Lock Screen has to be a plain deep link that opens the app, the same
 * mechanism the timer activity's Done button uses; unlike that one this
 * doesn't *do* anything on arrival, it opens the sheet that asks what the
 * store had. Which is the whole reason the trip activity had no button until
 * now: finishing is a question, not a verb, so it only makes sense inside the
 * app.
 *
 * Any other value — `finish=0`, a bare `?finish`, a different param — is a no,
 * because the only thing that ever writes this link writes `1`. The bare
 * `dundundun://groceries` a "Grocery run" task carries lands on the list
 * exactly as it always has.
 */
export function groceriesUrlFinish(url: string): boolean {
  if (typeof url !== 'string') return false;
  const match = GROCERIES_RE.exec(url.trim());
  if (!match) return false;
  return (parseQuery(match[1] ?? '').finish ?? '').trim() === '1';
}

// The bare groceries link, looked up by name rather than written out, so a
// "Grocery run" task picked from the link chips and the one the trip planner
// writes can't come to disagree.
const GROCERIES_LINK_URL = KNOWN_LINK_APPS.find(app => app.name === 'Groceries')!.scheme;

/**
 * The link a "Get groceries at X" task carries (#2938): the bare groceries
 * link, plus `?shop=<id>` when the task is one stop of a planned trip. The
 * reader is `groceriesUrlShop` below; GroceryScreen opens with that store's
 * section expanded and in view when the list is grouped by store.
 *
 * The id rather than the name, the way `kitchenLinkUrl` carries an entry id: a
 * store can be renamed between planning the trip and tapping the task, and an
 * id survives that where a name wouldn't.
 */
export function groceriesLinkUrl(shopId?: string | null): string {
  return shopId ? `${GROCERIES_LINK_URL}?shop=${encodeURIComponent(shopId)}` : GROCERIES_LINK_URL;
}

/**
 * Which store a groceries link names, or null (#2938).
 *
 * Opaque, like `kitchenUrlItemId`: GroceryScreen matches it against the store
 * sections it is showing and shrugs when there's no match (the store was
 * deleted, nothing on the list files under it, or the list isn't grouped by
 * store). **It never starts a trip.** Tapping a task named for a store is
 * planning to go there, not saying you're standing in it, and nothing infers
 * a trip (docs/arch/groceries.md). The bare link every older task carries
 * reads as null and opens the list exactly as it always has.
 */
export function groceriesUrlShop(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = GROCERIES_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').shop ?? '').trim();
  return id || null;
}

// `dundundun://recipes` — the peer of the groceries link, so a "plan meals"
// task can open the recipe box directly.
const RECIPES_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?recipes\\/?$`, 'i');

export function isRecipesUrl(url: string): boolean {
  return typeof url === 'string' && RECIPES_RE.test(url.trim());
}

// `dundundun://recipe?id=…` — a meal-slot task's own link once the slot holds
// a recipe (see mealSlotTasks.recipeLinkUrl), so "Make X" opens that recipe
// directly rather than the meal plan day it's cooked from.
const RECIPE_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?recipe\\/?(?:\\?(.*))?$`, 'i');

export function isRecipeUrl(url: string): boolean {
  return typeof url === 'string' && RECIPE_RE.test(url.trim());
}

/** The recipe a recipe link asks to open, or null for a malformed one. */
export function recipeUrlId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = RECIPE_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').id ?? '').trim();
  return id || null;
}

/**
 * The planned meal a recipe link was written for (`&entry=…`, see
 * `mealSlotTasks.recipeLinkUrl`), or null when it names none.
 *
 * Opaque like `mealPlanUrlShopEntryId`: the entry may have gone by the time
 * the row is tapped, and `plannedRecipeParams` shrugs when it has.
 */
export function recipeUrlEntryId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = RECIPE_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').entry ?? '').trim();
  return id || null;
}

/**
 * What a recipe link naming a planned meal opens RecipeDetail with: the meal's
 * own picks and scale, the same `choices`/`scale` params the Meal Plan screen's
 * "Open recipe" passes.
 *
 * Resolve-or-shrug, like every other cross-row pointer: an entry that has gone
 * (removed, or the week re-planned since the task was written) or that now
 * holds a *different* recipe gives nothing, and the recipe opens on its own
 * defaults exactly as a link without an entry does. The recipe check matters
 * because one recipe's picks are meaningless ids on another's.
 *
 * Here rather than beside `recipeLinkUrl` in `mealSlotTasks` because this file
 * is loaded by the app shell and that one reaches the database through
 * `dateUtils`.
 */
export function plannedRecipeParams(
  entry: Pick<MealPlanEntry, 'recipeId' | 'recipeChoices' | 'recipeOverrides' | 'recipeScale'> | null | undefined,
  recipeId: string
): { choices?: string[]; overrides?: RecipeOverride[]; scale?: number } {
  if (!entry || entry.recipeId !== recipeId) return {};
  return {
    choices: entry.recipeChoices,
    ...(entry.recipeOverrides.length > 0 ? { overrides: entry.recipeOverrides } : {}),
    scale: entry.recipeScale,
  };
}

// `dundundun://mealplan[?date=YYYY-MM-DD]` — the third kitchen link, so a
// recurring "Plan the week" task opens the week it's asking about, and one of
// the weekly nudge's seven day tasks opens on its own day.
const MEAL_PLAN_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?mealplan\\/?(?:\\?(.*))?$`, 'i');

// A day key and nothing else. The screen looks this up as a date, so anything
// that isn't one is dropped back to "open the meal plan" rather than carried
// through to be parsed into an Invalid Date halfway down the render.
const DAY_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isMealPlanUrl(url: string): boolean {
  return typeof url === 'string' && MEAL_PLAN_RE.test(url.trim());
}

/**
 * The day a meal-plan link asks to be opened on, or null for the bare link.
 *
 * Returns null both for "no date given" and "the date given is nonsense", which
 * are the same instruction as far as the screen is concerned: show the week
 * you'd have shown anyway. Non-meal-plan URLs return null too, so callers gate
 * on `isMealPlanUrl` first — the same shape `parseAddTaskUrl` has.
 */
export function mealPlanUrlDayKey(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = MEAL_PLAN_RE.exec(url.trim());
  if (!match) return null;
  const dayKey = (parseQuery(match[1] ?? '').date ?? '').trim();
  return DAY_KEY_RE.test(dayKey) ? dayKey : null;
}

// `dundundun://calendar[?date=YYYY-MM-DD]` — the Calendar widget's taps, so a
// day's line opens the calendar on that day.
const CALENDAR_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?calendar\\/?(?:\\?(.*))?$`, 'i');

export function isCalendarUrl(url: string): boolean {
  return typeof url === 'string' && CALENDAR_RE.test(url.trim());
}

/** The day a calendar link asks to be opened on, or null for the bare link or a date that isn't a day key. */
export function calendarUrlDayKey(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = CALENDAR_RE.exec(url.trim());
  if (!match) return null;
  const dayKey = (parseQuery(match[1] ?? '').date ?? '').trim();
  return DAY_KEY_RE.test(dayKey) ? dayKey : null;
}

/**
 * The slot a meal-plan link asks to open the picker on, or null when it doesn't
 * ask for one.
 *
 * `dundundun://mealplan?date=2026-08-22&pick=lunch` — the link an unanswered
 * meal task carries (see `mealSlotLinkUrl`), so its first step is one tap from
 * the sheet that answers it rather than a trip through the week to find the
 * right row. Answered slots carry the bare dated link and return null here,
 * which is how the same row stops offering to re-decide once it's been decided.
 *
 * Validated against MEAL_SLOTS rather than passed through: this ends up as a
 * navigation param the Meal Plan screen hands straight to the picker's
 * `defaultSlot`, and an unknown string there would select no chip at all.
 */
export function mealPlanUrlPickSlot(url: string): MealSlot | null {
  if (typeof url !== 'string') return null;
  const match = MEAL_PLAN_RE.exec(url.trim());
  if (!match) return null;
  const slot = (parseQuery(match[1] ?? '').pick ?? '').trim();
  return (MEAL_SLOTS as readonly string[]).includes(slot) ? (slot as MealSlot) : null;
}

/**
 * The meal plan entry a shopping task's link asks to open the add-to-list
 * sheet for, or null when it doesn't ask for one.
 *
 * `dundundun://mealplan?date=2026-08-22&shop=<entryId>` — carried by a
 * `mealShortfall` task's own link (see `mealShortfallTasks.mealShortfallLinkUrl`),
 * so tapping "Shop for Tue ragù" opens straight on the sheet that answers it
 * rather than the day it happens to fall on.
 *
 * Opaque like `projectsUrlPullId`: this is whatever id the task was generated
 * from, matched against the live entry list, and it may no longer resolve —
 * the meal can be re-planned, cooked or removed between the task being
 * written and the row being tapped. That's resolve-or-shrug, same as every
 * other cross-row pointer here: the Meal Plan screen falls back to the dated
 * link's own behavior (land on the day) rather than erroring.
 */
export function mealPlanUrlShopEntryId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = MEAL_PLAN_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').shop ?? '').trim();
  return id || null;
}

// `dundundun://kitchen[?item=…]` — what the grocery and leftover "Use up X"
// tasks carry (see kitchenInventory.kitchenLinkUrl), so tapping one opens the
// pantry/fridge view rather than the bare grocery list the groceries link
// opens, and opens straight to the one row named by `item` when there is one.
const KITCHEN_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?kitchen\\/?(?:\\?(.*))?$`, 'i');

// `dundundun://projects[?pull=…]` — a quiet project's review task (see
// utils/projectReviewTasks.projectReviewLinkUrl). The bare form opens the pull
// sheet over the whole board, the same thing the Today options row does; with
// a project id it opens scoped to that one.
const PROJECTS_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?projects\\/?(?:\\?(.*))?$`, 'i');

export function isProjectsUrl(url: string): boolean {
  return typeof url === 'string' && PROJECTS_RE.test(url.trim());
}

/**
 * The project a projects link asks the pull sheet to scope to, or null for the
 * bare link.
 *
 * Opaque like `kitchenUrlItemId`: it's whatever id the task was generated
 * from, matched straight against the live project list, and it may well no
 * longer resolve — the project can be deleted or archived between the task
 * being written and the row being tapped. That scopes the plan to nothing and
 * shows the sheet's own empty state, which is what it's for.
 */
export function projectsUrlPullId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = PROJECTS_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').pull ?? '').trim();
  return id || null;
}

/**
 * The day a projects link asks pulled tasks to land on (`on=YYYY-MM-DD`), or
 * null to leave it to the sheet. A malformed value is ignored rather than
 * trusted, since it is going to become a task's due date.
 */
export function projectsUrlPullDay(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = PROJECTS_RE.exec(url.trim());
  if (!match) return null;
  const day = (parseQuery(match[1] ?? '').on ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

// `dundundun://task?id=…` — opens one task's editor. Written by the MCP server
// into what its tools return (as the https universal link below), so a task
// Claude just made or changed is one tap away.
const TASK_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?task\\/?(?:\\?(.*))?$`, 'i');

export function isTaskUrl(url: string): boolean {
  return typeof url === 'string' && TASK_RE.test(url.trim());
}

/** The task a task link asks to open, or null for a malformed one. */
export function taskUrlId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = TASK_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').id ?? '').trim();
  return id || null;
}

/**
 * Does a task link ask to scroll to the task's row rather than open its
 * editor (`dundundun://task?id=…&locate=1`)? The Leave for X Live Activity
 * writes this: it is a glance at where the task sits on Today, not an edit.
 */
export function taskUrlWantsLocate(url: string): boolean {
  if (typeof url !== 'string') return false;
  const match = TASK_RE.exec(url.trim());
  if (!match) return false;
  const value = (parseQuery(match[1] ?? '').locate ?? '').trim();
  return value === '1' || value.toLowerCase() === 'true';
}

// `dundundun://alarm-skip?id=…` — the alarm Live Activity's Skip today button
// (targets/todo-widget/AlarmLiveActivity.swift). Opens the Alarms screen and
// asks whether to skip that alarm's ring today (alarmSkipPrompt.ts).
const ALARM_SKIP_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?alarm-skip\\/?(?:\\?(.*))?$`, 'i');

export function isAlarmSkipUrl(url: string): boolean {
  return typeof url === 'string' && ALARM_SKIP_RE.test(url.trim());
}

/** The alarm a skip link names, or null for a malformed one. */
export function alarmSkipUrlId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = ALARM_SKIP_RE.exec(url.trim());
  if (!match) return null;
  return (parseQuery(match[1] ?? '').id ?? '').trim() || null;
}

// `dundundun://project?id=…` — one project's own page. Singular, unlike
// `projects`, which opens the pull sheet (see PROJECTS_RE).
const PROJECT_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?project\\/?(?:\\?(.*))?$`, 'i');

export function isProjectUrl(url: string): boolean {
  return typeof url === 'string' && PROJECT_RE.test(url.trim());
}

/** The project a project link asks to open, or null for a malformed one. */
export function projectUrlId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = PROJECT_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').id ?? '').trim();
  return id || null;
}

// `dundundun://symptom?key=…` — one symptom's own page, keyed the way the
// page is (`symptomKey`). Carried by the see-a-doctor and check-in tasks
// (`symptomTasks.ts`), so the row opens the symptom it is about.
const SYMPTOM_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?symptom\\/?(?:\\?(.*))?$`, 'i');

export function isSymptomUrl(url: string): boolean {
  return typeof url === 'string' && SYMPTOM_RE.test(url.trim());
}

/** The symptom key a symptom link names, or null for a malformed one. */
export function symptomUrlKey(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = SYMPTOM_RE.exec(url.trim());
  if (!match) return null;
  return (parseQuery(match[1] ?? '').key ?? '').trim() || null;
}

/**
 * The hosts whose `https://<host>/open/…` links are this app's own, which must
 * match `ios.associatedDomains` in app.json (a test holds the two together).
 * The MCP server hands those links out because a chat app turns an https link
 * into something tappable and may not do that for a custom scheme; iOS opens
 * the app straight from one once the domain is associated.
 *
 * Restricted to named hosts, not any https URL with an `/open/` path: rows
 * route their own links through `openInAppUrl`, and somebody's task linking to
 * a web page that happens to live under /open/ must still open that page.
 */
export const UNIVERSAL_LINK_HOSTS: readonly string[] = ['dundundun-mcp.fly.dev'];

const UNIVERSAL_RE = /^https:\/\/([^/?#]+)\/open\/([^?#]+?)\/?(\?[^#]*)?(?:#.*)?$/i;

/**
 * `https://dundundun-mcp.fly.dev/open/task?id=x` as the `dundundun://task?id=x`
 * it stands for, or null when the URL is not one of this app's universal links.
 */
export function appUrlFromUniversalLink(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const match = UNIVERSAL_RE.exec(url.trim());
  if (!match) return null;
  if (!UNIVERSAL_LINK_HOSTS.includes(match[1].toLowerCase())) return null;
  return `${SCHEME}://${match[2]}${match[3] ?? ''}`;
}

export function isKitchenUrl(url: string): boolean {
  return typeof url === 'string' && KITCHEN_RE.test(url.trim());
}

// `dundundun://people?person=…` — a birthday task's own link
// (birthdayTasks.personLinkUrl). Had no handler here at all until now, so a
// tap fell through to Linking.openURL: an app-switch round trip that landed
// nowhere, since the 'url' listener it bounces back through calls this same
// function and found no match either.
const PEOPLE_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?people\\/?(?:\\?(.*))?$`, 'i');

export function isPeopleUrl(url: string): boolean {
  return typeof url === 'string' && PEOPLE_RE.test(url.trim());
}

// `dundundun://backfill[?area=recipe]` — what a "Fill in missing details" task
// carries, so the row opens the Backfill screen on the pool it is about. The
// bare link opens the screen as it always was.
const BACKFILL_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?backfill\\/?(?:\\?(.*))?$`, 'i');

export function isBackfillUrl(url: string): boolean {
  return typeof url === 'string' && BACKFILL_RE.test(url.trim());
}

/** The pool a backfill link names, or null for the bare link or an unknown value. */
export function backfillUrlArea(url: string): BackfillArea | null {
  if (typeof url !== 'string') return null;
  const match = BACKFILL_RE.exec(url.trim());
  if (!match) return null;
  const value = (parseQuery(match[1] ?? '').area ?? '').trim().toLowerCase();
  return isBackfillArea(value) ? value : null;
}

// `dundundun://mood[?log=1]` — what the daily check-in task carries, so the
// row asking how you're doing opens the sheet that answers it rather than only
// offering a tick box. The bare link lands on the history.
const MOOD_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?mood\\/?(?:\\?(.*))?$`, 'i');

export function isMoodUrl(url: string): boolean {
  return typeof url === 'string' && MOOD_RE.test(url.trim());
}

/** Does a mood link ask for the logging sheet on arrival? */
export function moodUrlWantsLog(url: string): boolean {
  if (typeof url !== 'string') return false;
  const match = MOOD_RE.exec(url.trim());
  if (!match) return false;
  const value = (parseQuery(match[1] ?? '').log ?? '').trim();
  return value === '1' || value.toLowerCase() === 'true';
}

// `dundundun://journal[?log=1]` and `dundundun://dreams[?log=1]` — what the
// journal and dream reminders carry, the mood link's shape for each kind.
const JOURNAL_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?(journal|dreams|notes)\\/?(?:\\?(.*))?$`, 'i');

/** Which journal kind a link opens, or null for any other link. */
export function journalUrlKind(url: string): JournalKind | null {
  if (typeof url !== 'string') return null;
  const match = JOURNAL_RE.exec(url.trim());
  if (!match) return null;
  const word = match[1].toLowerCase();
  return word === 'dreams' ? 'dream' : word === 'notes' ? 'note' : 'journal';
}

/** Does a journal or dreams link ask for the writing sheet on arrival? */
export function journalUrlWantsLog(url: string): boolean {
  if (typeof url !== 'string') return false;
  const match = JOURNAL_RE.exec(url.trim());
  if (!match) return false;
  const value = (parseQuery(match[2] ?? '').log ?? '').trim();
  return value === '1' || value.toLowerCase() === 'true';
}

/**
 * Does a journal or dreams link ask for the sheet to start listening (`mic=1`)?
 * Only the microphone button on the reminder task's row carries it; the row
 * itself and the bare `log=1` link open the sheet silent.
 */
export function journalUrlWantsMic(url: string): boolean {
  if (typeof url !== 'string') return false;
  const match = JOURNAL_RE.exec(url.trim());
  if (!match) return false;
  const value = (parseQuery(match[2] ?? '').mic ?? '').trim();
  return value === '1' || value.toLowerCase() === 'true';
}

/**
 * The entry a journal link opens (`?entry=<id>`), which is what a note to your
 * future self's reminder task carries (journalEntryLink), or null.
 */
export function journalUrlEntryId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = JOURNAL_RE.exec(url.trim());
  if (!match) return null;
  return (parseQuery(match[2] ?? '').entry ?? '').trim() || null;
}

// `dundundun://foodlog[?add=1]` — the Today widget's food log shortcut, the
// peer of `groceries`/`mealplan`/`kitchen`. `add=1` opens the add sheet on
// arrival, the mood link's `log=1`, so the widget's button lands on the thing
// it's for rather than on the diary.
const FOOD_LOG_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?foodlog\\/?(?:\\?(.*))?$`, 'i');

export function isFoodLogUrl(url: string): boolean {
  return typeof url === 'string' && FOOD_LOG_RE.test(url.trim());
}

/** Does a food log link ask for the add sheet on arrival? */
export function foodLogUrlWantsAdd(url: string): boolean {
  if (typeof url !== 'string') return false;
  const match = FOOD_LOG_RE.exec(url.trim());
  if (!match) return false;
  const value = (parseQuery(match[1] ?? '').add ?? '').trim();
  return value === '1' || value.toLowerCase() === 'true';
}

// `dundundun://open?screen=<name>` — any screen the menu offers, by its route
// or its label ("FoodLog", "food log"), for a Shortcut, a Focus filter or a
// link someone keeps in a note. Which screens are reachable is the menu's call
// (`resolveScreen`), made when the link lands.
const OPEN_SCREEN_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?open\\/?(?:\\?(.*))?$`, 'i');

/** The screen an `open` link names, or null for any other link or a missing name. */
export function openUrlScreen(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = OPEN_SCREEN_RE.exec(url.trim());
  if (!match) return null;
  return (parseQuery(match[1] ?? '').screen ?? '').trim() || null;
}

// `dundundun://settings?entry=<id>` — one Settings row, highlighted where it
// lives, by its id in `settingsIndex.ts` ("darkMode", "vacationMode").
const SETTINGS_ENTRY_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?settings\\/?(?:\\?(.*))?$`, 'i');

/** The Settings row a `settings` link names, or null. */
export function settingsUrlEntry(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = SETTINGS_ENTRY_RE.exec(url.trim());
  if (!match) return null;
  return (parseQuery(match[1] ?? '').entry ?? '').trim() || null;
}

// `dundundun://medications` — the Medications widget's tap, the same plain
// "open this screen" shape as `foodlog`.
const MEDICATIONS_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?medications\\/?$`, 'i');

export function isMedicationsUrl(url: string): boolean {
  return typeof url === 'string' && MEDICATIONS_RE.test(url.trim());
}

// `dundundun://weight[?log=1]` — what the weigh-in request carries, the exact
// shape the mood check-in's link takes and for a sharper version of its reason:
// ticking the request off without recording anything loses a number that cannot
// be reconstructed afterwards. The bare link lands on the chart.
const WEIGHT_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?weight\\/?(?:\\?(.*))?$`, 'i');

export function isWeightUrl(url: string): boolean {
  return typeof url === 'string' && WEIGHT_RE.test(url.trim());
}

/**
 * Does a `weight` or `bloodpressure` link say to stay on that screen once its
 * sheet closes (`stay=1`)? The Links widget's tiles do: nobody asked for them
 * from a tab, so there is none to hand back to.
 */
export function logUrlWantsStay(url: string): boolean {
  const query = url.split('?')[1];
  return query !== undefined && parseQuery(query).stay === '1';
}

/** Does a weight link ask for the recording sheet on arrival? */
export function weightUrlWantsLog(url: string): boolean {
  if (typeof url !== 'string') return false;
  const match = WEIGHT_RE.exec(url.trim());
  if (!match) return false;
  const value = (parseQuery(match[1] ?? '').log ?? '').trim();
  return value === '1' || value.toLowerCase() === 'true';
}

// `dundundun://bloodpressure[?log=1]` — what the blood pressure request carries,
// the weight link's shape for the weight link's reason. The bare link lands on
// the chart.
const BLOOD_PRESSURE_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?bloodpressure\\/?(?:\\?(.*))?$`, 'i');

export function isBloodPressureUrl(url: string): boolean {
  return typeof url === 'string' && BLOOD_PRESSURE_RE.test(url.trim());
}

/** Does a blood pressure link ask for the recording sheet on arrival? */
export function bloodPressureUrlWantsLog(url: string): boolean {
  if (typeof url !== 'string') return false;
  const match = BLOOD_PRESSURE_RE.exec(url.trim());
  if (!match) return false;
  const value = (parseQuery(match[1] ?? '').log ?? '').trim();
  return value === '1' || value.toLowerCase() === 'true';
}

/** The person a people link asks to open, or null for the bare link. */
export function peopleUrlPersonId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = PEOPLE_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').person ?? '').trim();
  return id || null;
}

// `dundundun://deload` — a short-night health task's own link (see
// utils/healthRules.ts), so "Keep today light" opens the sheet that actually
// lightens the day rather than sitting there as a title with no next step.
const DELOAD_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?deload\\/?$`, 'i');

export function isDeloadUrl(url: string): boolean {
  return typeof url === 'string' && DELOAD_RE.test(url.trim());
}

// `dundundun://completeTask?id=…` — the Done button on a task's timer Live
// Activity (see the Lock Screen/Dynamic Island button in
// targets/todo-widget/TimerLiveActivity.swift). A Live Activity button's
// intent can only run in the background — there's no AppIntent mechanism
// that opens the containing app from one — so this reuses the same deep-link
// scheme every other Live Activity/widget tap already opens the app with,
// carrying the task id as a query param instead of an App Group queue file.
const COMPLETE_TASK_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?completeTask\\/?(?:\\?(.*))?$`, 'i');

export function isCompleteTaskUrl(url: string): boolean {
  return typeof url === 'string' && COMPLETE_TASK_RE.test(url.trim());
}

export function completeTaskUrlId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = COMPLETE_TASK_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').id ?? '').trim();
  return id || null;
}

// `dundundun://key?token=…` — the link written to a key tag. iOS reads an https
// tag in the background and opens the app on it, which reaches here through
// `appUrlFromUniversalLink` (`https://<host>/open/key?token=…`). A scan flips
// the tag lock for an enrolled token and tells a stranger's token nothing but
// "not recognized": the answer must not say whether any key exists at all.
const KEY_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?key\\/?(?:\\?(.*))?$`, 'i');

export function isKeyUrl(url: string): boolean {
  return typeof url === 'string' && KEY_RE.test(url.trim());
}

/** The token a key link carries, or null when it carries none usable. */
export function keyUrlToken(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = KEY_RE.exec(url.trim());
  if (!match) return null;
  return normalizeLinkToken(parseQuery(match[1] ?? '').token);
}

// `dundundun://cookSession?key=cook:<id>|prep:<id>|step:<id>` — what tapping the
// body of a cooking Live Activity opens: the dish in Cook Mode, where the cook
// left off. It carries the activity's key rather than a recipe id because a step
// timer's activity knows only its own id; `cookSessionRecipeId` resolves it.
const COOK_SESSION_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?cookSession\\/?(?:\\?(.*))?$`, 'i');

export function isCookSessionUrl(url: string): boolean {
  return typeof url === 'string' && COOK_SESSION_RE.test(url.trim());
}

export function cookSessionUrlKey(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = COOK_SESSION_RE.exec(url.trim());
  if (!match) return null;
  const key = (parseQuery(match[1] ?? '').key ?? '').trim();
  return key || null;
}

/** The recipe a cooking activity's key points at, or null when it no longer resolves. */
export function cookSessionRecipeId(
  key: string,
  stepTimers: ReadonlyArray<{ id: string; recipeId?: string }>,
): string | null {
  if (key.startsWith('cook:') || key.startsWith('prep:')) return key.slice(5) || null;
  if (key.startsWith('step:')) {
    const id = key.slice('step:'.length);
    return stepTimers.find(t => t.id === id)?.recipeId || null;
  }
  return null;
}

// `dundundun://stopTimer?key=cook:<id>|prep:<id>|step:<id>|rest:<id>|fast:<id>|play:<id>` — the peer of
// completeTask above for the Done button on a recipe's cook/prep Live Activity
// and on a cooking step timer's. The host is still named for stopping because
// that is what the *timer* does in all three cases, but what Done means differs
// by kind, and only one of the three is just a stop: a prep timer logs its
// elapsed time (stopPrepTimer), a step timer, which measures nothing, is simply
// dismissed, and a cook timer logs its time *and* records the cooking the way
// ticking the meal off would (see the dispatch in openInAppUrl).
const STOP_TIMER_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?stopTimer\\/?(?:\\?(.*))?$`, 'i');

export function isStopTimerUrl(url: string): boolean {
  return typeof url === 'string' && STOP_TIMER_RE.test(url.trim());
}

export function stopTimerUrlKey(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = STOP_TIMER_RE.exec(url.trim());
  if (!match) return null;
  const key = (parseQuery(match[1] ?? '').key ?? '').trim();
  return key || null;
}

// `dundundun://focus[?do=next|pause|resume]` — the focus session's Live
// Activity (targets/todo-widget/FocusLiveActivity.swift). One host with an
// action param rather than four hosts, the same shape `groceries?finish=1`
// uses: they all land in the same place, and the bare link is the plain "open
// the session" a tap anywhere non-interactive on the activity gives.
//
// The action is applied *and* the session opens, unlike the trip activity's
// Finish link, which only opens a sheet: pausing or moving to the next step is
// a verb the store can answer on its own, and the session sheet arriving on
// top is how you see that it did. Every one of these opens the app either way
// — a Live Activity button's intent can only run in the background, which is
// the constraint TimerLiveActivity.swift's header spells out.
const FOCUS_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?focus\\/?(?:\\?(.*))?$`, 'i');

export type FocusLinkAction = 'next' | 'pause' | 'resume';

const FOCUS_ACTIONS: readonly FocusLinkAction[] = ['next', 'pause', 'resume'];

export function isFocusUrl(url: string): boolean {
  return typeof url === 'string' && FOCUS_RE.test(url.trim());
}

/**
 * What a focus link asks the session to do before it opens, or null when it
 * only asks to be opened.
 *
 * Validated against the three actions rather than passed through, same rule
 * `mealPlanUrlPickSlot` follows: an unknown verb is answered as "just open the
 * session", which is what the bare link does and the only safe reading — a
 * focus link is the one deep link in here that *changes* the thing it opens.
 */
export function focusUrlAction(url: string): FocusLinkAction | null {
  if (typeof url !== 'string') return null;
  const match = FOCUS_RE.exec(url.trim());
  if (!match) return null;
  const action = (parseQuery(match[1] ?? '').do ?? '').trim();
  return (FOCUS_ACTIONS as readonly string[]).includes(action) ? (action as FocusLinkAction) : null;
}

// `dundundun://workout[?do=set-done|rest-add|skip-rest&session=…&set=…&rest=…]`
// — the workout's Live Activity (targets/todo-widget/WorkoutLiveActivity.swift,
// payload in workoutLiveActivity.ts). The focus link's shape: one host, an
// action param, and the bare link for a tap anywhere else on the activity.
// Every one of them opens workout mode, with the action done first when it
// still applies (`planWorkoutLink` decides that, against the workout as it is
// now rather than as the Lock Screen last drew it).
const WORKOUT_RE = new RegExp(`^${SCHEME}:\\/\\/\\/?workout\\/?(?:\\?(.*))?$`, 'i');

export function isWorkoutUrl(url: string): boolean {
  return typeof url === 'string' && WORKOUT_RE.test(url.trim());
}

/**
 * A workout link's parts, or null for a URL that isn't one. The verb is checked
 * against `WORKOUT_LINK_VERBS` rather than passed through, `focusUrlAction`'s
 * rule: an unknown verb reads as the bare link, "just open".
 */
export function workoutUrlLink(url: string): WorkoutLink | null {
  if (typeof url !== 'string') return null;
  const match = WORKOUT_RE.exec(url.trim());
  if (!match) return null;
  const params = parseQuery(match[1] ?? '');
  const verb = (params.do ?? '').trim();
  const id = (key: string) => (params[key] ?? '').trim() || null;
  return {
    verb: (WORKOUT_LINK_VERBS as readonly string[]).includes(verb) ? (verb as WorkoutLinkVerb) : null,
    sessionId: id('session'),
    setId: id('set'),
    restId: id('rest'),
  };
}

/**
 * The specific pantry item or fridge container a kitchen link asks to open,
 * or null for the bare link.
 *
 * Opaque on purpose: it's whatever kitchenEntryId built, and KitchenScreen
 * matches it straight against a live KitchenEntry.id, so nothing here needs
 * to know its shape — or that it might no longer resolve to anything (the
 * item was used up and its row is gone by the time the link is tapped).
 */
export function kitchenUrlItemId(url: string): string | null {
  if (typeof url !== 'string') return null;
  const match = KITCHEN_RE.exec(url.trim());
  if (!match) return null;
  const id = (parseQuery(match[1] ?? '').item ?? '').trim();
  return id || null;
}

/**
 * Whether a kitchen link is asking for the pantry review deck to open on
 * arrival — what "Review what's in the pantry" carries (see
 * `pantryReviewTasks.PANTRY_REVIEW_LINK_URL`).
 *
 * A query on the kitchen link rather than a scheme of its own, exactly as
 * `groceriesUrlFinish` reads `?finish=1`: the destination is a screen this app
 * already routes to, and all that differs is which sheet it arrives with. Any
 * other value is a no, for that function's reason — the only thing that ever
 * writes this link writes `1`, and the bare `dundundun://kitchen` a "Use up X"
 * task carries must keep landing on the list exactly as it always has.
 */
export function kitchenUrlWantsReview(url: string): boolean {
  if (typeof url !== 'string') return false;
  const match = KITCHEN_RE.exec(url.trim());
  if (!match) return false;
  return (parseQuery(match[1] ?? '').review ?? '').trim() === '1';
}

/**
 * Which glyph a task row's link button should show — the destination's own
 * icon (the Groceries cart, a picked app's icon, the fork-and-knife a recipe
 * or meal plan link already uses on Today's context rows) rather than one
 * generic chain-link for every `linkUrl`. The chain read as "this leaves the
 * app" even for the links this app owns and navigates to in place — which is
 * most of them, since every auto-generated nudge (a meal, a "Use up X", a
 * birthday, a quiet project) carries one of these rather than a real URL.
 * Pure and side-effect free, unlike `openInAppUrl`, so a row can pick an icon
 * without navigating.
 */
export function linkIconFor(url: string | null | undefined): string {
  if (!url) return 'link';
  const knownApp = KNOWN_LINK_APPS.find(app => app.scheme === url)
    ?? RETIRED_LINK_APPS.find(app => app.scheme === url);
  if (knownApp) return knownApp.icon;
  if (isRecipeUrl(url) || isRecipesUrl(url) || isMealPlanUrl(url)) return 'restaurant-outline';
  if (isCalendarUrl(url)) return 'calendar-outline';
  if (isKitchenUrl(url)) return 'nutrition-outline';
  if (isGroceriesUrl(url)) return 'cart-outline';
  if (isPeopleUrl(url)) return 'people-outline';
  if (isBackfillUrl(url)) return 'albums-outline';
  if (isMoodUrl(url)) return 'happy-outline';
  if (isFoodLogUrl(url)) return 'fast-food-outline';
  if (isMedicationsUrl(url)) return 'medkit-outline';
  if (isWeightUrl(url)) return 'scale-outline';
  if (isBloodPressureUrl(url)) return 'pulse-outline';
  if (isProjectsUrl(url) || isProjectUrl(url)) return 'briefcase-outline';
  if (isDeloadUrl(url)) return 'leaf-outline';
  return 'link';
}

/**
 * Handles a URL this app owns itself, returning true when it did.
 *
 * Lets a row route to an in-app destination without going through
 * Linking.openURL. That *would* work — iOS hands your own scheme back to you
 * and the 'url' listener below fires — but it's an app-switch round trip that
 * flashes, for a navigation that never left the app.
 */
export function openInAppUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  url = appUrlFromUniversalLink(url) ?? url;
  // A calendar file opened in the app ("Open in…" from a download or Files). Required
  // here because this file is also loaded by the MCP server, which has no file system
  // or stores; see sharedCalendarFiles.ts.
  if (url.toLowerCase().startsWith('file://')) {
    const calendarFiles = require('./sharedCalendarFiles') as typeof import('./sharedCalendarFiles');
    if (calendarFiles.isCalendarFileUrl(url)) {
      void calendarFiles.openCalendarFileUrl(url, resetToToday);
      return true;
    }
  }
  if (isQuickAddUrl(url)) {
    openQuickAddFromShortcut();
    return true;
  }
  if (isAddEventUrl(url)) {
    // Event creation is off in demo mode, same as the FAB's own "Event" row
    // (AddTaskFab.tsx) — it would write to the real calendar — so the widget
    // tap lands on Today without a sheet that couldn't do anything anyway.
    if (isDemoModeActive()) resetToToday();
    else openQuickAddEventFromShortcut();
    return true;
  }
  if (isGroceriesUrl(url)) {
    resetToGroceries(groceriesUrlFinish(url), groceriesUrlShop(url));
    return true;
  }
  if (isRecipesUrl(url)) {
    resetToRecipes();
    return true;
  }
  if (isRecipeUrl(url)) {
    const id = recipeUrlId(url);
    if (!id) {
      resetToRecipes();
      return true;
    }
    // A meal task's link names its planned meal, so the recipe opens on that
    // night's scale and picks, the way the Meal Plan screen's "Open recipe"
    // does. Read when tapped, so a scale changed since the task was written
    // is the one that opens.
    const entryId = recipeUrlEntryId(url);
    const entry = entryId ? useMealPlanStore.getState().entryById(entryId) : null;
    resetToRecipeDetail(id, plannedRecipeParams(entry, id));
    return true;
  }
  if (isMealPlanUrl(url)) {
    resetToMealPlan(mealPlanUrlDayKey(url), mealPlanUrlPickSlot(url), mealPlanUrlShopEntryId(url));
    return true;
  }
  if (isCalendarUrl(url)) {
    resetToCalendar(calendarUrlDayKey(url));
    return true;
  }
  if (isKitchenUrl(url)) {
    resetToKitchen(kitchenUrlItemId(url), kitchenUrlWantsReview(url));
    return true;
  }
  if (isPeopleUrl(url)) {
    resetToPeople(peopleUrlPersonId(url));
    return true;
  }
  if (isBackfillUrl(url)) {
    resetToBackfill(backfillUrlArea(url));
    return true;
  }
  if (isMoodUrl(url)) {
    resetToMood(moodUrlWantsLog(url));
    return true;
  }
  const journalKind = journalUrlKind(url);
  if (journalKind) {
    resetToJournal(journalKind, journalUrlWantsLog(url), journalUrlEntryId(url), journalUrlWantsMic(url));
    return true;
  }
  if (isFoodLogUrl(url)) {
    resetToFoodLog(foodLogUrlWantsAdd(url));
    return true;
  }
  const screen = openUrlScreen(url);
  if (screen) return openScreenByName(screen);
  const settingsEntry = settingsUrlEntry(url);
  if (settingsEntry) return openSettingsEntryById(settingsEntry);
  if (isMedicationsUrl(url)) {
    resetToMedications();
    return true;
  }
  if (isWeightUrl(url)) {
    resetToWeight(weightUrlWantsLog(url), logUrlWantsStay(url));
    return true;
  }
  if (isBloodPressureUrl(url)) {
    resetToBloodPressure(bloodPressureUrlWantsLog(url), logUrlWantsStay(url));
    return true;
  }
  if (isProjectsUrl(url)) {
    resetToProjectPull(projectsUrlPullId(url), projectsUrlPullDay(url));
    return true;
  }
  if (isDeloadUrl(url)) {
    resetToDeload();
    return true;
  }
  if (isAlarmSkipUrl(url)) {
    const id = alarmSkipUrlId(url);
    // Required here, like cookRecipeNow below: the prompt reaches the alarm
    // store, which the MCP server (it loads this file for its links) can't.
    if (id) (require('./alarmSkipPrompt') as typeof import('./alarmSkipPrompt')).promptSkipAlarm(id);
    else openScreenByName('Reminders');
    return true;
  }
  if (isCompleteTaskUrl(url)) {
    const id = completeTaskUrlId(url);
    // Same hand-off the Today widget's checkbox uses (see
    // processPendingWidgetCompletions in widgetSync.ts) — enqueueing rather
    // than calling completeTask() directly lets TodayScreen play the same
    // tap-to-complete animation before the task actually disappears.
    if (id) {
      useWidgetCompletionStore.getState().enqueue([id]);
      resetToToday();
    }
    return true;
  }
  if (isKeyUrl(url)) {
    // Nothing happens in demo mode: the shield is refused there anyway, and a
    // real tag must not flip a lock inside the throwaway database.
    if (!isDemoModeActive()) {
      alertKeyScanResult(
        applyKeyScan('link', keyUrlToken(url)),
        { message: 'This tag isn’t one of your key tags. Add it on the Screen Time screen.' },
      );
    }
    resetToToday();
    return true;
  }
  if (isFocusUrl(url)) {
    const action = focusUrlAction(url);
    const focus = useFocusStore.getState();
    if (action === 'next') focus.advance();
    else if (action === 'pause') focus.pause();
    else if (action === 'resume') focus.resume();
    // Opened whatever the action was, including when there's no session left
    // to act on — every one of these arrives from a tap on the session's own
    // Live Activity, so landing anywhere else would be a tap that appeared to
    // do nothing.
    resetToFocusSession();
    return true;
  }
  const workoutLink = workoutUrlLink(url);
  if (workoutLink) {
    applyWorkoutLink(workoutLink);
    return true;
  }
  if (isCookSessionUrl(url)) {
    const key = cookSessionUrlKey(url);
    const recipeId = key ? cookSessionRecipeId(key, useStepTimerStore.getState().timers) : null;
    // Resolve-or-shrug: a timer finished since the activity was drawn leaves
    // nothing to return to, so the app just opens.
    if (recipeId) resetToRecipeDetail(recipeId, { openCookMode: true });
    return true;
  }
  if (isStopTimerUrl(url)) {
    const key = stopTimerUrlKey(url);
    if (key?.startsWith('cook:')) {
      const recipeId = key.slice('cook:'.length);
      // Two writes, because Done on a cook timer is two claims at once. The
      // first is the timer's own ✓: bank the elapsed minutes against the
      // recipe's cook-time log. The second is what the button actually says —
      // the dish is cooked — which this app records on the planned meal and on
      // the recipe's counters, and which the ✓ alone never did. Stopping first
      // so the elapsed run is still there to measure.
      useRecipeStore.getState().stopCookTimer(recipeId);
      // Required here, not imported: the MCP package loads this file in Node for its
      // link builders and can't take the settings store a plan-then-cook drags in.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      (require('./cookRecipeNow') as typeof import('./cookRecipeNow')).cookRecipeNow(recipeId);
      // And land on the dish. Every other link in here opens the thing it acted
      // on, for the reason the focus link spells out: a Lock Screen tap that
      // leaves you wherever the app happened to be is a tap that appears to
      // have done nothing. It's also where the post-cook sheet is answered.
      resetToRecipeDetail(recipeId);
    }
    // Prep is the half hour before a cooking, not a cooking — Done here banks
    // the prep time and claims nothing about the dish. It opens the recipe all
    // the same, so the minutes it just logged are visible.
    else if (key?.startsWith('prep:')) {
      const recipeId = key.slice('prep:'.length);
      useRecipeStore.getState().stopPrepTimer(recipeId);
      resetToRecipeDetail(recipeId);
    }
    // A cooking step timer's Done means "I've dealt with this pan": there is
    // no elapsed time to log, so the timer just goes, the way the row's own
    // dismiss does. Its alarm goes with it, which is the half that matters
    // from a Lock Screen — Done on a timer still ticking must not leave one
    // scheduled to ring about a pan that came off the heat. Nowhere to open:
    // the key names the timer, and the pan it was set for is as likely to be
    // one step of a dish somebody is still cooking as the end of anything.
    else if (key?.startsWith('step:')) useStepTimerStore.getState().remove(key.slice('step:'.length));
    // A workout's rest: Done skips it, the way the footer's Skip rest does.
    // The session is untouched and nothing moves on; the next set is logged
    // from the workout itself, which opens again if it was the one resting.
    else if (key?.startsWith('rest:')) skipRestFromLink(key.slice('rest:'.length));
    // A fast's Done ends it now, as the Food log card's End fast does. Only
    // the fast it names: one already ended from the app leaves nothing to do.
    else if (key?.startsWith('fast:')) {
      const fast = useFastStore.getState().fasts.find(f => f.id === key.slice('fast:'.length));
      if (fast && fast.endedAt === null) useFastStore.getState().endFast();
    }
    // An unlock's play timer: Done stops it, as the card's Stop does, keeping
    // the time used. Required for the reason cookRecipeNow is: the MCP package
    // loads this file in Node, and the unlock store reaches notifications.
    else if (key?.startsWith('play:')) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      (require('../store/useUnlockStore') as typeof import('../store/useUnlockStore')).useUnlockStore.getState().stopPlay(key.slice('play:'.length));
    }
    // A completion timer's Done ends its countdown early without touching
    // the task (already completed, long before this fired) or the pending
    // notification scheduleCompletionTimer set up alongside it — same
    // relationship a Timer app activity has to the alarm it's counting down
    // to. Nowhere to open: the reminder this dismisses is about something
    // already done, not a screen to jump back into.
    else if (key?.startsWith('completionTimer:')) {
      useTaskStore.getState().dismissCompletionTimer(key.slice('completionTimer:'.length));
    }
    return true;
  }
  if (isTaskUrl(url)) {
    const id = taskUrlId(url);
    if (id && taskUrlWantsLocate(url)) resetToLocateTask(id, false);
    else if (id) resetToTask(id);
    else resetToToday();
    return true;
  }
  if (isWandermentCallback(url)) {
    // Required, like openedAlarmSound: the MCP server loads this file.
    void (require('../store/useWandermentStore') as typeof import('../store/useWandermentStore')).useWandermentStore.getState().finishConnect(url);
    return true;
  }
  if (isProjectUrl(url)) {
    const id = projectUrlId(url);
    if (id) resetToProject(id);
    else resetToProjects();
    return true;
  }
  if (isSymptomUrl(url)) {
    const key = symptomUrlKey(url);
    if (key) resetToSymptom(key);
    else resetToMood(false);
    return true;
  }
  if (isOpenAppUrl(url)) {
    resetToToday();
    return true;
  }
  return false;
}

// Wires up deep-link handling for the app: the cold-start URL (the Shortcut
// launching the app) via getInitialURL, and warm links (app already running)
// via the 'url' event. Call once from the root component, after the store's
// initialize() has run so the SQLite DB exists.
export function useTaskDeepLinks(): void {
  useEffect(() => {
    // Held during a demo: see demoHold.ts.
    const handle = (url: string | null, landed?: () => void) => runOrHoldForDemo(() => {
      const asking = handleIncomingUrl(url);
      if (!url) { landed?.(); return; }
      // A link from outside lands on its destination, not under whatever sheet
      // was open when the app was left. An add only asks, so it leaves the screen alone.
      // Both without animating, so the old screen doesn't slide away in view
      // first (see linkLanding.ts).
      // Landing starts first: the hand-animated sheets read it as they close.
      landInstantly(() => {
        // An audio file shared from another app (openedAlarmSound.ts). Only
        // here, not in openInAppUrl, which a task's own link also goes through.
        // Required, like alarmSkipPrompt: it reaches the alarm store, which the
        // MCP server (it loads this file for its links) can't.
        if (isOpenedFileUrl(url)) (require('./openedAlarmSound') as typeof import('./openedAlarmSound')).addOpenedAlarmSound(url);
        else openInAppUrl(url);
        landed?.();
        // The native cover that hid the old screen while this link woke JS
        // (todo-link-cover) comes off once the destination has painted.
        // Required, like openedAlarmSound: the MCP server loads this file and has no native modules.
        runAfterPaint(() => (require('todo-link-cover') as typeof import('todo-link-cover')).releaseLinkCover());
      });
      if (!asking) requestDismissAllSheets({ instant: true });
    });
    // The launch link holds the splash until it has landed (linkLanding.ts),
    // and so does its absence. A link held for a demo doesn't: the splash
    // isn't kept up for the length of one.
    const landedAtLaunch = () => launchSplash.sourceHandled('link');
    Linking.getInitialURL()
      .then(url => {
        handle(url, landedAtLaunch);
        if (isDemoModeActive()) landedAtLaunch();
      })
      .catch(landedAtLaunch);
    const sub = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => sub.remove();
  }, []);
}
