import React, { useEffect, useRef, useState } from 'react';
import { useTaskStore } from '../store/useTaskStore';
import { useGroceryStore } from '../store/useGroceryStore';
import { useMealPlanStore } from '../store/useMealPlanStore';
import { useLeftoverStore } from '../store/useLeftoverStore';
import { usePersonStore } from '../store/usePersonStore';
import { usePersonGroupStore } from '../store/usePersonGroupStore';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useMedicationStore } from '../store/useMedicationStore';
import { useMoodStore } from '../store/useMoodStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { InlineAction } from './InlineAction';
import { BannerBar } from './BannerBar';
import { useBesideFab } from './Fab';
import { spacing } from '../theme';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { freshest, offersOnUndoBar, redoIsCurrent, topOf } from '../utils/undoHistory';

/** What the bar is currently offering: the undo of an action, or its redo. */
type Shown = { mode: 'undo' | 'redo'; label: string; run: () => void };

// How long the bar stays up before it dismisses itself. Short enough that it
// never overstays a moment the user has already moved past, long enough to
// read a label and reach for the button — the same trade-off shake-to-undo
// avoids by asking first instead of guessing.
const VISIBLE_MS = 6000;

// The bar is deliberately a solid card, not Liquid Glass. It floats over list
// rows and the FABs, and glass let their text and purple bleed through the
// label and the button, which made it hard to read.

/**
 * Undo #1691 — the only route to `undoLastAction()` used to be shaking the
 * phone, an affordance announced nowhere except a row in Appearance settings
 * someone would have to already know about to go looking for. This is the
 * discoverable half: a transient bar naming the action and offering to
 * reverse it, for the short list of actions that genuinely warrant one.
 *
 * **Destructive actions, plus the few that announce themselves**
 * (`UndoableAction.destructive` / `announce`). Every store keeps registering
 * the other kind (an add, a complete) exactly as before — those stay
 * shake-only, on purpose. A bar after every one of them is chrome nobody
 * asked for; a bar after a delete or a clear is the rescue the issue is about.
 * See the flag's own doc comment in each store for the reasoning, and for
 * which ones are marked.
 *
 * A reschedule a person makes is one that announces (the row's date picker,
 * a defer, the bulk bar's When): the task usually leaves the list it was on,
 * so unlike a tick there is no row left on screen to put it back from, and a
 * day picked by mistake was otherwise found only by shaking the phone.
 *
 * One completion marks itself destructive and so does reach this bar: the one
 * that ends a recurrence ("Last one, this won't repeat again", in
 * `completeTask`). A tick you can undo by un-ticking the row needs no bar; a
 * schedule reaching its end leaves no row to un-tick and nothing else on
 * screen saying it happened. Don't fold it back in with the rest.
 *
 * **iPhone Mirroring widens it to every action** (`mirroringMode`,
 * `offersOnUndoBar`). Driven from a Mac the phone can't be shaken, so the
 * rule above would leave a reschedule or a grocery check with no way back.
 * Only a destructive entry buzzes, in either mode.
 *
 * **One bar for ten independent histories.** Mirrors `useShakeToUndo`:
 * offers whichever of the ten stores' top entry is freshest, so a grocery
 * clear and a task delete can't both want the slot at once.
 *
 * **It stays up to offer the redo.** Undoing from the bar replaces it with
 * the same bar naming what was just undone and offering it back, which is
 * where redo is discoverable at all — the shake gesture announces itself
 * nowhere, which is the whole reason this component exists. The redo offer
 * follows the same rule the dialog uses (`redoIsCurrent`): it is shown while
 * it is still the next step forward, and goes as soon as anything else
 * happens.
 *
 * **Mounted once at the navigator root**, a sibling of `DemoBanner` —
 * same reasoning: this isn't a place you navigate to, it's a state the
 * whole app can be in for a few seconds after any screen's destructive
 * action.
 */
export function UndoBar() {
  // Beside the add button rather than above it, so the button stays in view while it's up.
  const { bottom, edges } = useBesideFab();
  const everyAction = useSettingsStore(s => s.mirroringMode);

  const taskAction = useTaskStore(s => topOf(s.undoStack));
  const taskRedo = useTaskStore(s => topOf(s.redoStack));
  const undoTask = useTaskStore(s => s.undoLastAction);
  const redoTask = useTaskStore(s => s.redoLastUndone);
  const groceryAction = useGroceryStore(s => topOf(s.undoStack));
  const groceryRedo = useGroceryStore(s => topOf(s.redoStack));
  const undoGrocery = useGroceryStore(s => s.undoLastAction);
  const redoGrocery = useGroceryStore(s => s.redoLastUndone);
  const mealPlanAction = useMealPlanStore(s => topOf(s.undoStack));
  const mealPlanRedo = useMealPlanStore(s => topOf(s.redoStack));
  const undoMealPlan = useMealPlanStore(s => s.undoLastAction);
  const redoMealPlan = useMealPlanStore(s => s.redoLastUndone);
  const leftoverAction = useLeftoverStore(s => topOf(s.undoStack));
  const leftoverRedo = useLeftoverStore(s => topOf(s.redoStack));
  const undoLeftover = useLeftoverStore(s => s.undoLastAction);
  const redoLeftover = useLeftoverStore(s => s.redoLastUndone);
  const personAction = usePersonStore(s => topOf(s.undoStack));
  const personRedo = usePersonStore(s => topOf(s.redoStack));
  const undoPerson = usePersonStore(s => s.undoLastAction);
  const redoPerson = usePersonStore(s => s.redoLastUndone);
  const personGroupAction = usePersonGroupStore(s => topOf(s.undoStack));
  const personGroupRedo = usePersonGroupStore(s => topOf(s.redoStack));
  const undoPersonGroup = usePersonGroupStore(s => s.undoLastAction);
  const redoPersonGroup = usePersonGroupStore(s => s.redoLastUndone);
  const foodLogAction = useFoodLogStore(s => topOf(s.undoStack));
  const foodLogRedo = useFoodLogStore(s => topOf(s.redoStack));
  const undoFoodLog = useFoodLogStore(s => s.undoLastAction);
  const redoFoodLog = useFoodLogStore(s => s.redoLastUndone);
  const moodAction = useMoodStore(s => topOf(s.undoStack));
  const moodRedo = useMoodStore(s => topOf(s.redoStack));
  const undoMood = useMoodStore(s => s.undoLastAction);
  const redoMood = useMoodStore(s => s.redoLastUndone);
  const medicationAction = useMedicationStore(s => topOf(s.undoStack));
  const medicationRedo = useMedicationStore(s => topOf(s.redoStack));
  const undoMedication = useMedicationStore(s => s.undoLastAction);
  const redoMedication = useMedicationStore(s => s.redoLastUndone);
  const recipeAction = useRecipeStore(s => topOf(s.undoStack));
  const recipeRedo = useRecipeStore(s => topOf(s.redoStack));
  const undoRecipe = useRecipeStore(s => s.undoLastAction);
  const redoRecipe = useRecipeStore(s => s.redoLastUndone);

  const candidates = [
    { action: taskAction, redoEntry: taskRedo, undo: undoTask, redo: redoTask },
    { action: groceryAction, redoEntry: groceryRedo, undo: undoGrocery, redo: redoGrocery },
    { action: mealPlanAction, redoEntry: mealPlanRedo, undo: undoMealPlan, redo: redoMealPlan },
    { action: leftoverAction, redoEntry: leftoverRedo, undo: undoLeftover, redo: redoLeftover },
    { action: personAction, redoEntry: personRedo, undo: undoPerson, redo: redoPerson },
    { action: personGroupAction, redoEntry: personGroupRedo, undo: undoPersonGroup, redo: redoPersonGroup },
    { action: foodLogAction, redoEntry: foodLogRedo, undo: undoFoodLog, redo: redoFoodLog },
    { action: moodAction, redoEntry: moodRedo, undo: undoMood, redo: redoMood },
    { action: medicationAction, redoEntry: medicationRedo, undo: undoMedication, redo: redoMedication },
    { action: recipeAction, redoEntry: recipeRedo, undo: undoRecipe, redo: redoRecipe },
  ];
  const freshestUndo = freshest(
    candidates.filter(c => offersOnUndoBar(c.action, everyAction)),
    c => c.action?.at
  );
  const freshestRedo = freshest(
    candidates.filter(c => offersOnUndoBar(c.redoEntry, everyAction)),
    c => c.redoEntry?.at
  );
  const redoCurrent = redoIsCurrent(
    freshestRedo?.redoEntry ?? null,
    candidates.map(c => c.action)
  );

  const undoAt = freshestUndo?.action?.at ?? 0;
  const redoAt = redoCurrent ? freshestRedo?.redoEntry?.at ?? 0 : 0;
  // Whichever of the two just happened is what the bar is about: a fresh
  // destructive action raises the undo offer, and undoing one raises the redo
  // offer in its place.
  const latestAt = Math.max(undoAt, redoAt);

  const [visible, setVisible] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  // Still drawn while it drops away, until BannerBar says it has gone.
  const [leaving, setLeaving] = useState(false);
  const shownAtRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Turning mirroring on widens the filter, which can surface an entry from
  // minutes ago as if it had just happened. Only what lands after the switch
  // flips raises the bar. Declared ahead of the effect below so it runs first
  // in the commit where both change.
  const filterChangedAtRef = useRef(0);
  const everyActionRef = useRef(everyAction);
  useEffect(() => {
    if (everyActionRef.current === everyAction) return;
    everyActionRef.current = everyAction;
    filterChangedAtRef.current = Date.now();
  }, [everyAction]);

  useEffect(() => {
    if (latestAt === 0 || latestAt <= Math.max(shownAtRef.current, filterChangedAtRef.current)) return;
    shownAtRef.current = latestAt;
    const showRedo = redoAt > undoAt && freshestRedo;
    const entry = showRedo ? freshestRedo!.redoEntry! : freshestUndo!.action!;
    setShown(
      showRedo
        ? { mode: 'redo', label: entry.label, run: freshestRedo!.redo }
        : { mode: 'undo', label: entry.label, run: freshestUndo!.undo }
    );
    setVisible(true);
    setLeaving(false);
    if (entry.destructive) haptics.warning();
    if (timerRef.current) clearTimeout(timerRef.current);
    // Time's up: the bar drops away (see BannerBar's `leaving`) and only then
    // stops rendering, rather than vanishing in one frame.
    timerRef.current = setTimeout(() => setLeaving(true), VISIBLE_MS);
  }, [latestAt]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  if (!visible || !shown) return null;

  const handlePress = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setLeaving(true);
    // tap, not success: undoing takes something back rather than finishing it.
    // The layout animation lets a restored row open back up in place.
    haptics.tap();
    animateLayout();
    shown.run();
  };

  // Swiped away by hand. The action stays undoable by shake, as after the timer.
  // SwipeDismiss has already carried it off screen, so it goes at once.
  const handleDismiss = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setLeaving(false);
    setVisible(false);
  };

  const handleLeft = () => {
    setLeaving(false);
    setVisible(false);
  };

  const verb = shown.mode === 'redo' ? 'Redo' : 'Undo';

  return (
    <BannerBar
      bottom={bottom}
      edges={edges}
      label={shown.mode === 'redo' ? `Undone: ${shown.label}` : shown.label}
      labelLines={3}
      onDismiss={handleDismiss}
      leaving={leaving}
      onLeft={handleLeft}
      lifetime={{ ms: VISIBLE_MS, key: shown }}
      actions={<InlineAction label={verb} onPress={handlePress} accessibilityLabel={`${verb} “${shown.label}”`} />}
    />
  );
}
