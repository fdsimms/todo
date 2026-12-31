import { format } from 'date-fns/format';
import { useCookModeStore } from '../store/useCookModeStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useHealthStore } from '../store/useHealthStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useMedicationStore } from '../store/useMedicationStore';
import { usePersonNoteStore } from '../store/usePersonNoteStore';
import { usePersonStore } from '../store/usePersonStore';
import { isProjectLocked, useProjectLockStore } from '../store/useProjectLockStore';
import { useProjectStore } from '../store/useProjectStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useStepTimerStore } from '../store/useStepTimerStore';
import { useTaskStore } from '../store/useTaskStore';
import { useWorkoutStore } from '../store/useWorkoutStore';
import type { Recipe, Task } from '../types';
import { effectiveCalorieTargetKcal } from './activeEnergyBoost';
import { clockTimeToken } from './clockTime';
import { cookSteps, hasMiseEnPlace, moveCook, type CookPlace } from './cookMode';
import { restingCookPosition, saveCookPosition, savedCookPosition, savedCookSetup } from './cookPosition';
import { getLogicalDayKey, getLogicalNow, getLogicalTomorrowKey } from './dateUtils';
import { isDemoModeActive } from './demoState';
import { storedKgFromTyped, weightScale } from './dumbbellLoad';
import { catalogExercise, exerciseName } from './exerciseCatalog';
import { foodLogTotals } from './foodLog';
import { itemsOnList, listedAnywhere } from './groceryLists';
import { onHandNameKeys } from './grocerySuggest';
import { compareKitchenEntries, kitchenInventory, useUpEntries } from './kitchenInventory';
import { linePendingFields } from './listLineParse';
import { recipeIndex, sortMealEntries, titleForEntry } from './mealPlan';
import { resolveQueuedDoseName } from './medicationIndex';
import { formatDose, medicationKey } from './medicationLog';
import { limitStatus, prefsFor } from './medicationSettings';
import { isNegativeTask } from './negativeHabits';
import { nicknamesOf } from './nicknames';
import { ovenSetupsFor } from './ovenTemp';
import { scheduleClockInstant } from './parseTaskInput';
import { recipeBlanksIn } from './recipeBlanks';
import { flattenRecipeIngredients } from './recipeComponents';
import { waterTargetTodayMl, waterTodayMl } from './searchActionRun';
import * as say from './siriAnswers';
import { matchNames, type NamedRow } from './siriNames';
import type { SiriReply, SiriRequest } from './siriRequests';
import { standingSwapMap } from './standingSwaps';
import { stepIngredientLines } from './stepIngredients';
import { taskById } from './taskRows';
import { displayTitleFor, getVisibleAt, isQuotaTask, quotaRidesOutTheDay } from './visibilityUtils';
import { describeWater } from './waterLog';
import { widgetTapNeedsAppReason } from './widgetQuietTaps';
import { isWidgetWorthy } from './widgetSnapshot';
import { drainForSiri } from './widgetSync';
import { nextSetWords } from './workoutLiveActivity';
import { formatSetLine, nextSet, setFieldsFor } from './workoutSession';
import { tickSet } from './workoutTick';

/**
 * Answers what a Siri tool asked (`siriRequests.ts`), from the stores and
 * through the same actions a tap uses. The words are `siriAnswers.ts`.
 *
 * Runs with or without a screen (`runSiriWork`, backgroundRefresh.ts), and
 * with nobody looking at one, so nothing here opens a sheet, asks in an alert
 * or navigates: whatever needs the app is answered with where to do it.
 */

// ==== tasks ====

type TaskRow = NamedRow & { task: Task };

/**
 * The tasks a name can mean. A locked project's are left out even while the
 * app is unlocked, as they are on the widget: Siri can't ask for Face ID.
 */
function taskRows(): TaskRow[] {
  const store = useTaskStore.getState();
  const onToday = new Set(store.visibleTasks().map(t => t.id));
  const projects = new Map(useProjectStore.getState().projects.map(p => [p.id, p.title]));
  return store.tasks
    .filter(t => !t.completed && !t.archived && !t.parentId && !isNegativeTask(t) && !isProjectLocked(t.projectId))
    .map(task => ({
      id: task.id,
      name: displayTitleFor(task),
      detail: (task.projectId ? projects.get(task.projectId) : null) ?? task.category,
      near: onToday.has(task.id),
      task,
    }));
}

function currentTask(id: string): Task | undefined {
  return taskById(useTaskStore.getState().tasks, id);
}

function nextTask(): SiriReply {
  const store = useTaskStore.getState();
  // Pinned rows are their own section at the top of Today.
  const pinned = store.pinnedTasks();
  const pinnedIds = new Set(pinned.map(t => t.id));
  const rows = [...pinned, ...store.visibleTasks().filter(t => !pinnedIds.has(t.id))]
    // A row just ticked is still held on the list for a moment.
    .filter(t => !t.completed && isWidgetWorthy(t) && !isProjectLocked(t.projectId));
  return say.nextTaskAnswer(rows.map(displayTitleFor));
}

/** Why this task can't be ticked from outside the app, in words, or null when it can. */
function needsApp(task: Task): SiriReply | null {
  const reason = widgetTapNeedsAppReason(task, useSettingsStore.getState().mealLogPrompt);
  if (!reason) return null;
  const due = reason === 'locked' ? getVisibleAt(task) : null;
  return say.needsAppAnswer(displayTitleFor(task), reason, due && format(due, 'EEEE, MMMM d'));
}

/** `amount` taps on the task's own checkbox, and what they came to. */
function tapTask(task: Task, amount: number): SiriReply {
  const title = displayTitleFor(task);
  const before = task.progressCount;
  let logged = 0;
  for (let i = 0; i < amount; i++) {
    const now = currentTask(task.id);
    if (!now || needsApp(now)) break;
    if (isQuotaTask(now)) useTaskStore.getState().logQuotaUnit(task.id);
    else useTaskStore.getState().completeTask(task.id);
    const after = currentTask(task.id);
    if (!after || after.completed) return say.checkedOff(title);
    if (after.progressCount === now.progressCount) break;
    logged += 1;
  }
  const after = currentTask(task.id);
  if (!after || logged === 0 || after.progressCount === before) return say.couldNotDo(title);
  const pastTheTarget = quotaRidesOutTheDay(after) && after.progressCount > after.targetCount!;
  return say.loggedUnits(title, logged, after.progressCount, pastTheTarget ? null : after.targetCount);
}

function completeTask(request: Extract<SiriRequest, { kind: 'completeTask' }>): SiriReply {
  const found = say.settleName(request.task, taskRows(), request.chosen, 'task');
  if ('reply' in found) return found.reply;
  return needsApp(found.row.task) ?? tapTask(found.row.task, 1);
}

function logUnit(request: Extract<SiriRequest, { kind: 'logUnit' }>): SiriReply {
  const found = say.settleName(request.task, taskRows(), request.chosen, 'task');
  if ('reply' in found) return found.reply;
  const { task } = found.row;
  if (!isQuotaTask(task)) return say.notCounted(displayTitleFor(task));
  return needsApp(task) ?? tapTask(task, request.amount);
}

function moveTask(request: Extract<SiriRequest, { kind: 'moveTask' }>): SiriReply {
  const { dayResetTime, use24HourTime } = useSettingsStore.getState();
  const now = getLogicalNow(dayResetTime);
  const schedule = say.readSpokenWhen(request.when, now, new Date(), dayResetTime);
  if (!schedule) return say.unreadableWhen(request.when);
  if (!say.isOneDay(schedule)) return say.moveTakesOneDay(request.when);
  const found = say.settleName(request.task, taskRows(), request.chosen, 'task');
  if ('reply' in found) return found.reply;
  // The row's own day picker: a null time of day is "just the day".
  useTaskStore.getState().bulkSetWhen(
    [found.row.id],
    schedule.dueDate,
    schedule.timeSegments.length > 0 ? schedule.timeSegments : null,
  );
  const at = schedule.explicitClockTime ? scheduleClockInstant(schedule, dayResetTime) : null;
  return say.movedTask(found.row.name, schedule, at && format(at, clockTimeToken(use24HourTime)), now);
}

function addTask(request: Extract<SiriRequest, { kind: 'addTask' }>): SiriReply {
  const { dayResetTime, use24HourTime } = useSettingsStore.getState();
  const now = getLogicalNow(dayResetTime);
  const schedule = request.when ? say.readSpokenWhen(request.when, now, new Date(), dayResetTime) : null;
  if (request.when && !schedule) return say.unreadableWhen(request.when);

  let project: { id: string; name: string } | null = null;
  if (request.project) {
    const live = useProjectStore.getState().projects.filter(p => !p.archived && !p.completed);
    const rows = live.filter(p => !isProjectLocked(p.id)).map(p => ({ id: p.id, name: p.title, detail: p.category }));
    const found = say.settleName(request.project, rows, request.chosen, 'project');
    if ('reply' in found) {
      // Said only when there is one, and never which: the name stays hidden.
      const locked = !found.reply.options && useProjectLockStore.getState().lockedIds.length > 0;
      return locked ? { say: `${found.reply.say} A locked project can’t be added to with Siri.` } : found.reply;
    }
    project = found.row;
  }

  const reminderAt = schedule?.explicitClockTime ? scheduleClockInstant(schedule, dayResetTime) : null;
  const { draft, seriesDates } = linePendingFields({ schedule, reminderAt, priority: null });
  const task = useTaskStore.getState().addTask({ ...draft, title: request.title, projectId: project?.id ?? null });
  if (seriesDates) useTaskStore.getState().applyTaskDates(task.id, seriesDates);
  return say.addedTask(task.title, { project: project?.name ?? null, schedule, reminderAt, now, use24Hour: use24HourTime });
}

function giftIdea(request: Extract<SiriRequest, { kind: 'giftIdea' }>): SiriReply {
  const rows = usePersonStore.getState().people.filter(p => !p.archived).map(p => ({
    id: p.id,
    name: p.name,
    aliases: nicknamesOf(p.nickname),
  }));
  const found = say.settleName(request.person, rows, request.chosen, 'person');
  if ('reply' in found) return found.reply;
  const note = usePersonNoteStore.getState().addNote(found.row.id, 'gift', request.idea);
  return note ? say.addedGiftIdea(found.row.name, note.text) : say.NOT_UNDERSTOOD;
}

// ==== medication ====

function lastDose(request: Extract<SiriRequest, { kind: 'lastDose' }>): SiriReply {
  const { logs, registered, settings } = useMedicationStore.getState();
  const name = resolveQueuedDoseName({ id: request.medicationId, name: request.name, at: null }, logs, registered);
  const now = new Date();
  const status = limitStatus(logs, name, prefsFor(settings, name).limit, now);
  const last = logs.find(l => medicationKey(l.name) === medicationKey(name) && Date.parse(l.takenAt) === Date.parse(status.lastTakenAt ?? ''));
  return say.lastDoseAnswer(name, status, last ? formatDose(last) : null, now, useSettingsStore.getState().use24HourTime);
}

// ==== food and groceries ====

const KITCHEN = 'Groceries & meals';

function meal(request: Extract<SiriRequest, { kind: 'meal' }>): SiriReply {
  const { dayResetTime } = useSettingsStore.getState();
  const now = new Date();
  const dayKey = request.day === 'tomorrow' ? getLogicalTomorrowKey(now, dayResetTime) : getLogicalDayKey(now, dayResetTime);
  const recipes = recipeIndex(useRecipeStore.getState().recipes);
  const entries = sortMealEntries(useMealPlanStore.getState().entriesForDayLive(dayKey));
  return say.mealAnswer(
    entries.map(e => ({ slot: e.slot, cookedAt: e.cookedAt, title: titleForEntry(e, recipes) })),
    request.slot,
    request.day,
  );
}

function nutrition(request: Extract<SiriRequest, { kind: 'nutrition' }>): SiriReply {
  const settings = useSettingsStore.getState();
  const key = request.nutrient ? say.spokenNutrient(request.nutrient) : null;
  if (request.nutrient && !key) return { say: `Couldn’t find a nutrient called ${say.quoted(request.nutrient)}.` };
  if (key === 'waterMl') {
    const target = waterTargetTodayMl();
    return say.waterAnswer(describeWater(waterTodayMl(), settings.waterUnit), target === undefined ? null : describeWater(target, settings.waterUnit));
  }
  const todayKey = getLogicalDayKey(new Date(), settings.dayResetTime);
  const health = useHealthStore.getState().today;
  // The movement boost included, so this is the figure Today and the Food log show.
  const calorieKcal = effectiveCalorieTargetKcal(
    settings.nutritionTargets.calorieKcal,
    health?.dayKey === todayKey ? health.activeEnergyKcal ?? null : null,
    settings.activeEnergyBoost,
  );
  const day = {
    totals: foodLogTotals(useFoodLogStore.getState().recentEntries(todayKey, todayKey)).total,
    targets: { ...settings.nutritionTargets, ...(calorieKcal === undefined ? {} : { calorieKcal }) },
    limits: settings.nutritionLimits,
  };
  return key ? say.nutrientAnswer(key, day) : say.limitsAnswer(day);
}

function useUp(): SiriReply {
  const grocery = useGroceryStore.getState();
  const foods = kitchenInventory(
    grocery.items,
    useLeftoverStore.getState().leftovers,
    new Date(),
    grocery.itemProducts,
    listedAnywhere(grocery.listEntries),
  );
  return say.useUpAnswer(useUpEntries(foods).sort(compareKitchenEntries));
}

function gotGrocery(request: Extract<SiriRequest, { kind: 'gotGrocery' }>): SiriReply {
  const { items, listEntries, activeListId } = useGroceryStore.getState();
  const rows = itemsOnList(items, listEntries, activeListId).map(i => ({ ...i, detail: null, near: !i.checked }));
  const found = say.settleName(request.item, rows, request.chosen, 'grocery');
  if ('reply' in found) return found.reply;
  const { id, name, checked } = found.row;
  if (checked) return say.alreadyInCart(name);
  useGroceryStore.getState().setCheckedMany([id], true, { listId: activeListId });
  // Ticking an option is how the app makes the choice, so the others come off.
  const choice = listEntries.find(e => e.itemId === id && e.listId === activeListId)?.choiceGroup;
  if (choice) useGroceryStore.getState().resolveChoice(id, { listId: activeListId });
  const after = useGroceryStore.getState();
  const left = itemsOnList(after.items, after.listEntries, activeListId);
  return say.gotGrocery(name, choice !== null && left.length < rows.length, left.filter(i => !i.checked).length);
}

// ==== cooking ====

interface Cooking {
  recipe: Recipe;
  steps: { id: string; text: string }[];
  hasMise: boolean;
  lines: () => { name: string; quantity: string }[];
}

/**
 * The dish being cooked: the one cook mode is open on, or else the one whose
 * cook timer is running with a place kept for it, which is a cook who left the
 * page (`cookPosition.ts`). Null with neither, since a recipe that is only
 * being read has no step to be on.
 */
function cooking(): Cooking | null {
  const { recipes } = useRecipeStore.getState();
  const { page, setup } = useCookModeStore.getState();
  const recipe = page
    ? recipes.find(r => r.id === page.recipeId)
    : recipes
        .filter(r => r.timerStartedAt !== null && savedCookPosition(r.id) !== null)
        .sort((a, b) => Date.parse(b.timerStartedAt!) - Date.parse(a.timerStartedAt!))[0];
  if (!recipe) return null;
  const { items, itemProducts, itemSubs } = useGroceryStore.getState();
  const { unitSystem } = useSettingsStore.getState();
  const kept = page && setup?.recipeId === recipe.id ? setup : savedCookSetup(recipe.id);
  const resolution = {
    chosen: kept?.choices ?? [],
    ...(kept?.overrides.length ? { overrides: kept.overrides } : {}),
    onHand: onHandNameKeys(items, new Date(), itemProducts),
  };
  const byId = recipeIndex(recipes);
  const steps = cookSteps(recipe, byId, resolution);
  if (steps.length === 0) return null;
  const ingredients = flattenRecipeIngredients(recipe, byId, resolution, standingSwapMap(itemSubs, items));
  return {
    recipe,
    steps,
    hasMise: hasMiseEnPlace({
      ingredients: ingredients.length,
      blanks: recipeBlanksIn(recipe, byId, resolution).length,
      ovenSetups: ovenSetupsFor(recipe, byId, unitSystem, steps, resolution).length,
    }),
    lines: () => stepIngredientLines(ingredients, kept?.scale ?? 1, unitSystem)
      .map(line => ({ name: line.swappedTo ?? line.name, quantity: line.quantity })),
  };
}

function cookStep(request: Extract<SiriRequest, { kind: 'cookStep' }>): SiriReply {
  const dish = cooking();
  if (!dish) return say.NOT_COOKING;
  const { recipe, steps, hasMise } = dish;
  const { page } = useCookModeStore.getState();
  let place: CookPlace;
  if (page) {
    place = request.move === 'repeat' ? page.place() : page.move(request.move);
  } else {
    const kept = restingCookPosition(recipe.id, true, hasMise, steps.map(s => s.id));
    place = request.move === 'repeat' ? kept : moveCook(kept, request.move, { stepCount: steps.length, hasMise });
    // The cook timer is already running, so leaving the ingredients behind only
    // has the prep timer to stop (`startCookingPlan`).
    if (kept.rawIndex === -1 && place.rawIndex >= 0) useRecipeStore.getState().pausePrepTimer(recipe.id);
    const { stepId: _, ...rest } = kept;
    saveCookPosition(recipe.id, { ...rest, ...place, ...(place.rawIndex >= 0 ? { stepId: steps[place.rawIndex].id } : {}) });
  }
  return say.cookStepAnswer(place, steps, recipe.name);
}

function cookAmount(request: Extract<SiriRequest, { kind: 'cookAmount' }>): SiriReply {
  const dish = cooking();
  if (!dish) return say.NOT_COOKING;
  const rows = dish.lines().map((line, i) => ({ ...line, id: String(i) }));
  const { rows: matched } = matchNames(request.ingredient, rows);
  return say.ingredientAnswer(request.ingredient, matched);
}

// ==== workouts ====

function logSet(request: Extract<SiriRequest, { kind: 'logSet' }>): SiriReply {
  const workouts = useWorkoutStore.getState();
  const session = workouts.liveSession();
  if (!session) return say.NO_WORKOUT;
  const set = nextSet(workouts.setsBySession[session.id] ?? workouts.loadSets(session.id));
  if (!set) return say.NO_SETS_LEFT;
  const settings = useSettingsStore.getState();
  const exercise = catalogExercise(workouts.exercises, set.exerciseId);
  const kind = exercise?.kind ?? 'weight_reps';
  const name = exerciseName(workouts.exercises, set.exerciseId);
  const fields = setFieldsFor(kind);
  if (request.reps !== null && !fields.includes('reps')) return say.setTakesNo(name, 'reps');
  if (request.weight !== null && !fields.includes('weight')) return say.setTakesNo(name, 'weight');
  const scale = weightScale(exercise, settings.dumbbellEntry);
  // Nothing may have read the timers back yet on a background launch, and a
  // rest started over an unread stack is written over the ones still running.
  useStepTimerStore.getState().hydrate();
  const ticked = tickSet(session.id, set.id, new Date(), {
    ...(request.reps !== null ? { reps: Math.round(request.reps) } : {}),
    ...(request.weight !== null ? { weightKg: storedKgFromTyped(request.weight, settings.workoutUnit, scale) } : {}),
  });
  if (!ticked) return say.couldNotDo(name);
  const { setsBySession, exercises } = useWorkoutStore.getState();
  const sets = setsBySession[session.id] ?? [];
  const done = sets.find(s => s.id === set.id) ?? set;
  return say.loggedSet(
    name,
    formatSetLine(done, kind, settings.workoutUnit, settings.workoutDistanceUnit, true, scale),
    nextSetWords(sets, exercises, settings.workoutUnit, settings.workoutDistanceUnit, settings.dumbbellEntry),
  );
}

// ==== the one door ====

async function answer(request: SiriRequest): Promise<SiriReply> {
  const { kitchenEnabled, workoutsEnabled } = useSettingsStore.getState();
  switch (request.kind) {
    case 'nextTask': return nextTask();
    case 'addTask': return addTask(request);
    case 'completeTask': return completeTask(request);
    case 'moveTask': return moveTask(request);
    case 'logUnit': return logUnit(request);
    case 'giftIdea': return giftIdea(request);
    case 'lastDose': return lastDose(request);
    case 'meal': return kitchenEnabled ? meal(request) : say.areaIsOff(KITCHEN);
    case 'nutrition': return kitchenEnabled ? nutrition(request) : say.areaIsOff(KITCHEN);
    case 'useUp': return kitchenEnabled ? useUp() : say.areaIsOff(KITCHEN);
    case 'gotGrocery': return kitchenEnabled ? gotGrocery(request) : say.areaIsOff(KITCHEN);
    case 'cookStep': return kitchenEnabled ? cookStep(request) : say.areaIsOff(KITCHEN);
    case 'cookAmount': return kitchenEnabled ? cookAmount(request) : say.areaIsOff(KITCHEN);
    case 'logSet': return workoutsEnabled ? logSet(request) : say.areaIsOff('Workouts');
    case 'capture': return { say: (await drainForSiri(request.queue)) ?? '' };
    case 'unknown': return say.NOT_UNDERSTOOD;
  }
}

/** Never throws: Siri is waiting, and an error is an answer too. */
export async function answerSiri(request: SiriRequest): Promise<SiriReply> {
  // The stores hold the sample data, and the drains leave their queues alone.
  if (isDemoModeActive()) return say.inDemoMode(request.kind === 'capture');
  try {
    return await answer(request);
  } catch (error) {
    console.error('Answering Siri failed', request.kind, error);
    return say.WENT_WRONG;
  }
}
