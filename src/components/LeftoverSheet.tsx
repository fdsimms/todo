import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSubmitOnce } from '../hooks/useSubmitOnce';
import { FactLines } from './FactLines';
import { clampCookedWeight } from '../utils/mealLog';
import {
  Platform,
  View,
  Text,
  TouchableOpacity,
  Animated,
  PanResponder,
  ScrollView,
  StyleSheet,
  Keyboard,
  useWindowDimensions,
} from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { subDays } from 'date-fns/subDays';
import { getLogicalToday } from '../utils/dateUtils';
import type { FoodNutrition, Leftover } from '../types';
import { describeAIError, estimateMealNutrition } from '../services/aiSuggestions';
import { estimateToPanel } from '../utils/nutritionEstimate';
import { useAiRoute } from '../hooks/useOnDeviceAi';
import { InlineAction } from './InlineAction';
import { HelpText } from './HelpText';
import {
  LEFTOVER_KEEP_DAYS_DEFAULT,
  LEFTOVER_KEEP_DAYS_MAX,
  LEFTOVER_KEEP_DAYS_MIN,
  LEFTOVER_NAME_MAX_LENGTH,
} from '../types';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, border, animation, interaction, iconSize, sheetBottomInset, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { confirmDiscard } from '../utils/confirmDiscard';
import { SafeBlurView } from './SafeBlurView';
import { CountStepper } from './CountStepper';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SheetActionRow } from './SheetActionRow';
import { SegmentedControl } from './SegmentedControl';
import { ScrollEdgeFade } from './ScrollEdgeFade';
import { SheetScrim } from './SheetScrim';
import {
  cleanLeftoverTitle,
  leftoverFacts,
  describeOutcome,
  isLiveLeftover,
  keepDaysBetween,
  leftoverContainersFor,
  type LeftoverDestination,
  type LeftoverPart,
  type LeftoverPick,
} from '../utils/leftovers';
import { useScrollEdgeFade } from '../hooks/useScrollEdgeFade';
import { useSheetMotion } from '../hooks/useSheetMotion';
import { TextField } from './TextField';
import { CookwareWeighIn } from './CookwareWeighIn';
import { useWeighIn } from '../hooks/useWeighIn';
import { BUTTON_LABEL } from '../copy/shared';
import { overlayDock } from '../utils/frameWidth';

/** Kept clear above the sheet so its first row never slides under the status bar. */
const TOP_INSET = 72;

/** How far back "put away" can be nudged from the sheet. */
const PUT_AWAY_CHOICES = [0, 1, 2, 3] as const;

// Short forms for the last two so the four chips stay on one line at 390pt —
// "2 days ago" and "3 days ago" spelled out push the fourth chip onto a second
// row. The spoken label below says the whole thing.
const PUT_AWAY_LABELS: Record<number, string> = {
  0: 'Today',
  1: 'Yesterday',
  2: '2 days',
  3: '3 days',
};

const PUT_AWAY_SPOKEN: Record<number, string> = {
  0: 'today',
  1: 'yesterday',
  2: '2 days ago',
  3: '3 days ago',
};

/**
 * Where it's going, asked once at log time.
 *
 * A closed set of three with exactly one chosen, so it's a `SegmentedControl`
 * rather than the chip row above it — the same rule that keeps "Put away" as
 * chips, read the other way: those are four points on one dial, these are
 * three different places.
 */
const DESTINATIONS: { value: LeftoverDestination; label: string; spoken: string }[] = [
  { value: 'fridge', label: 'Fridge', spoken: 'In the fridge' },
  { value: 'freezer', label: 'Freezer', spoken: 'In the freezer' },
  { value: 'both', label: 'Both', spoken: 'Some in the fridge and some in the freezer' },
];

export interface LeftoverSeed {
  /** Prefills the title — the dish the "Log leftovers" action came from. */
  title?: string;
  recipeId?: string | null;
  sourceEntryId?: string | null;
  /**
   * The dish and its components, when the meal was a composed recipe — see
   * leftoverPartsFor. Two or more turns the title field into a pick list; one
   * or none leaves the sheet exactly as it was.
   */
  parts?: LeftoverPart[];
  /**
   * What the "Keep for" stepper opens on, when the dish has an opinion — see
   * Recipe.leftoverKeepDays. Omitted (a hand-logged container, or a recipe that
   * never said) falls to LEFTOVER_KEEP_DAYS_DEFAULT, which is what every open
   * did before this existed.
   *
   * **The whole meal's number, not the ticked parts'.** The sheet writes one
   * window for everything ticked (they came out of the same oven), so following
   * the ticks would mean a stepper that moves under a finger that has already
   * adjusted it — and the number on screen is exactly what gets stored either
   * way, which is the property worth keeping.
   */
  keepDays?: number;
}

interface Props {
  visible: boolean;
  /**
   * The row being edited, or null to log a new one. Read live from the store by
   * id so the caption follows an edit the sheet just made — same discipline
   * MealEntrySheet's `entry` prop keeps.
   */
  leftover: Leftover | null;
  /** Used only when `leftover` is null. */
  seed?: LeftoverSeed;
  /**
   * Every container the user ticked, all sharing one put-away day and one
   * keep-for window — they came out of the same oven at the same moment. Each
   * still becomes its own row with its own clock, so the mash can be finished
   * off on Thursday and the steak thrown out on Friday.
   *
   * A pick carries its own `frozen`, already multiplied out from the sheet's
   * fridge/freezer/both answer, so a caller only ever writes one row per pick.
   */
  onLog: (
    picks: LeftoverPick[],
    storedAt: string,
    keepDays: number,
    weightG: number | null,
    /** The container's own figures, when an estimate was accepted for it. */
    nutrition: FoodNutrition | null,
  ) => void;
  onRename: (title: string) => void;
  onSetStoredAt: (storedAt: string) => void;
  onSetKeepDays: (days: number) => void;
  /**
   * What the container holds, in grams, or null to clear it. Only ever called
   * for a container already in the fridge — a new one carries its weight
   * through `onLog` instead, the same split every other field here makes.
   */
  onSetWeight: (grams: number | null) => void;
  /** Sets or clears what the whole container contains. Only called for a container already in the fridge. */
  onSetNutrition?: (nutrition: FoodNutrition | null) => void;
  onFinish: (outcome: 'eaten' | 'tossed') => void;
  /**
   * Into the freezer, or back out. Not an outcome — a frozen container is
   * still live and still plannable (see `Leftover.frozenAt`), so this sits
   * above the two rows that actually close one out.
   */
  onSetFrozen: (frozen: boolean) => void;
  /**
   * Copies this container onto the opposite side of the fridge/freezer line,
   * keeping the original exactly where it is. For a pot logged whole that
   * turns out to be more than one meal's worth — the "Both" log-time answer,
   * arrived at after the fact instead of at the sink.
   */
  onSplit: () => void;
  onReopen: () => void;
  onDelete: () => void;
  onClose: () => void;
  /**
   * Set only when `leftover.recipeId` still resolves to a recipe that exists —
   * a leftover's link is resolve-or-shrug, same as MealPlanEntry's, so a
   * deleted recipe just leaves this row off rather than opening a dead one.
   */
  onOpenRecipe?: () => void;
  /**
   * Hides the storage fields (put away, keep for, weighs) and leaves the name,
   * the caption and the actions. For the sheet a completed "Use up" task opens,
   * where the question is what happened to the container, not how it's kept.
   */
  actionsOnly?: boolean;
}

/**
 * Logging a container into the fridge, and everything you can do to one that's
 * already in there.
 *
 * One sheet for both because the fields are identical and the difference is
 * only *when* the write lands: a new leftover is a draft held here until "Log
 * it", an existing one applies every tap immediately, the way MealEntrySheet's
 * move chips do. Splitting them would be two copies of the same two controls.
 *
 * **"Put away" is a chip row of relative days, not a calendar.** A leftover is
 * hours-to-days old by definition — nobody is logging one they made in March —
 * so a date picker would be four taps to say "yesterday", and the arithmetic
 * this feature does is in calendar days from that day anyway.
 *
 * **A composed meal is logged part by part** (#1322): when the seed carries
 * more than one part, the name field is replaced by a tick list of the dish and
 * the components it was actually cooked with, and each tick becomes its own
 * container. The whole dish starts ticked and nothing else does, so a composed
 * recipe still logs in exactly the one tap it did before this existed — the
 * parts are an offer, not a question. The list only appears when there is
 * genuinely something to choose, which is why an uncomposed recipe never sees
 * it and keeps its free-text name (renaming a part afterwards is what reopening
 * the row in the fridge is for).
 */
export function LeftoverSheet({
  visible, leftover, seed, onLog, onRename, onSetStoredAt, onSetKeepDays, onSetWeight, onSetNutrition,
  onFinish, onSetFrozen, onSplit, onReopen, onDelete, onClose, onOpenRecipe,
  actionsOnly = false,
}: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const fade = useScrollEdgeFade();
  const { height: windowHeight } = useWindowDimensions();

  const sheet = useSheetMotion(visible);
  const { translateY, backdropOpacity } = sheet;
  // The sheet is bottom-anchored, the same edge the keyboard docks to — with
  // nothing accounting for it, an autofocused TextInput (fresh, unseeded
  // "Log a leftover") raises a keyboard that covers the sheet entirely rather
  // than sitting beside it. Same fix TemplateItemQuickAdd's doc comment
  // describes: track the keyboard's own height and slide the sheet up by it.
  const keyboardOffset = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, e => {
      Animated.timing(keyboardOffset, {
        toValue: -(e.endCoordinates?.height ?? 0),
        duration: e.duration ?? animation.duration.normal,
        useNativeDriver: true,
      }).start();
    });
    const hideSub = Keyboard.addListener(hideEvent, e => {
      Animated.timing(keyboardOffset, {
        toValue: 0,
        duration: e.duration ?? animation.duration.normal,
        useNativeDriver: true,
      }).start();
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, [keyboardOffset]);

  const editing = leftover !== null;
  const live = leftover ? isLiveLeftover(leftover) : true;
  // A container being logged fresh is never frozen — logLeftover writes null,
  // and the freezer is somewhere you move a container that already exists.
  const frozen = !!leftover?.frozenAt;

  const [title, setTitle] = useState('');
  // Only meaningful while logging — an existing row's controls write straight
  // through, so there is no draft to hold.
  const [draftDaysAgo, setDraftDaysAgo] = useState(0);
  const [draftKeepDays, setDraftKeepDays] = useState<number | null>(LEFTOVER_KEEP_DAYS_DEFAULT);
  const [pickedKeys, setPickedKeys] = useState<string[]>([]);
  const [weightText, setWeightText] = useState('');
  // The container's figures while logging one, staged like everything else
  // until "Log it". An existing row's are read off the row and written at once.
  const [draftNutrition, setDraftNutrition] = useState<FoodNutrition | null>(null);
  // An estimate waiting to be accepted: the model proposes, the person decides.
  const [proposal, setProposal] = useState<FoodNutrition | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const estimateToken = useRef(0);
  const estimateRoute = useAiRoute('nutritionEstimate');
  // Opens on the fridge, which is where most of a week's leftovers go, so the
  // ordinary log still costs the taps it always did.
  const [destination, setDestination] = useState<LeftoverDestination>('fridge');

  const parts = seed?.parts ?? [];
  // One part is not a choice — that's every uncomposed recipe, and every
  // hand-logged container, which keep the plain name field.
  const choosing = !editing && parts.length > 1;

  const storedDaysAgo = leftover ? daysAgoOf(leftover.storedAt) : draftDaysAgo;
  const keepDays = leftover
    ? keepDaysBetween(leftover.storedAt, leftover.keepUntil)
    : (draftKeepDays ?? LEFTOVER_KEEP_DAYS_DEFAULT);

  useEffect(() => {
    if (!visible) return;
    sheet.show();
    // A fresh open always starts from the row (or the seed) rather than from
    // whatever the last one was left on.
    setTitle(leftover?.title ?? seed?.title ?? '');
    setDraftDaysAgo(0);
    setDraftKeepDays(seed?.keepDays ?? LEFTOVER_KEEP_DAYS_DEFAULT);
    // The whole dish and nothing else, so the composed case costs the same one
    // tap the simple one does. Falls back to the first part for a seed that
    // somehow carries only components.
    setPickedKeys(seed?.parts?.length ? [(seed.parts.find(p => p.whole) ?? seed.parts[0]).key] : []);
    setDestination('fridge');
    setWeightText(leftover?.weightG === null || leftover?.weightG === undefined
      ? ''
      : String(leftover.weightG));
    weighIn.clear();
    estimateToken.current += 1;
    setDraftNutrition(null);
    setProposal(null);
    setEstimating(false);
    setEstimateError(null);
  }, [visible, leftover?.id]);

  const dismiss = (after?: () => void) => {
    // With cookware to pick, leaving the field no longer saves a typed weight
    // (see the field's onBlur), so leaving the sheet does.
    if (weighIn.hasCookware && weighed?.ok) commitWeight();
    Keyboard.dismiss();
    sheet.hide(() => {
      // No re-arming setValue here — see useSheetMotion.
      onClose();
      after?.();
    });
  };

  // A fresh log stages everything until "Log it", so the three ways out
  // that aren't it (scrim, swipe, Cancel) ask before dropping a draft that
  // differs from what the sheet opened with. An existing row's controls
  // write straight through, so there's nothing to lose there.
  const draftDirty = !editing && (
    title !== (seed?.title ?? '')
    || weightText.trim() !== ''
    || draftDaysAgo !== 0
    || (draftKeepDays ?? LEFTOVER_KEEP_DAYS_DEFAULT) !== (seed?.keepDays ?? LEFTOVER_KEEP_DAYS_DEFAULT)
    || destination !== 'fridge'
    || draftNutrition !== null
  );
  const requestDismiss = () => {
    if (!draftDirty) { dismiss(); return; }
    confirmDiscard(() => dismiss(), { onKeepEditing: () => sheet.restore() });
  };
  // The pan responder is built once, so it reaches the current draft through
  // a ref rather than the closure it was created in.
  const requestDismissRef = useRef(requestDismiss);
  requestDismissRef.current = requestDismiss;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dy }) => dy > 4,
      onPanResponderMove: (_, { dy }) => {
        if (dy > 0) translateY.setValue(dy);
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > 80 || vy > 1.2) requestDismissRef.current();
        else sheet.restore();
      },
    })
  ).current;

  const cleanTitle = cleanLeftoverTitle(title);

  // What the container's contents weigh: the typed number as it is, or, with
  // a pot or tub picked, the scale's reading less that cookware. A reading
  // lighter than the cookware comes to nothing here and says why under the
  // pots (CookwareWeighIn).
  const weighIn = useWeighIn();
  const once = useSubmitOnce(visible);
  const weighed = weightText.trim() ? weighIn.convert(weightText) : null;
  const typedWeight = weighed?.ok ? weighed.grams : null;

  // What "Log it" is about to write: the ticked parts, or the one thing that's
  // been typed, each multiplied out by where it's going. Empty means the button
  // is inert rather than writing nothing.
  const picks: LeftoverPick[] = leftoverContainersFor(
    choosing
      ? parts.filter(p => pickedKeys.includes(p.key))
      : cleanTitle
        ? [{ title: cleanTitle, recipeId: seed?.recipeId ?? null }]
        : [],
    destination
  );

  const togglePart = (key: string) => {
    haptics.tap();
    setPickedKeys(keys => (keys.includes(key) ? keys.filter(k => k !== key) : [...keys, key]));
  };

  // Writes first, then animates out — the opposite order to MealEntrySheet's
  // destructive actions, which dismiss first so the list doesn't reflow under a
  // sheet that's still on screen. Nothing reflows here (the row this adds is
  // behind the modal), and writing first keeps the caller's handler free of any
  // dependence on state `onClose` has already cleared.
  const commit = () => {
    if (picks.length === 0 || !once.claim()) return;
    haptics.success();
    onLog(
      picks,
      instantDaysAgo(draftDaysAgo),
      draftKeepDays ?? LEFTOVER_KEEP_DAYS_DEFAULT,
      typedWeight,
      draftNutrition,
    );
    dismiss();
  };

  // ==== nutrition ====
  // Only a container with no recipe needs asking: a recipe's own figures, scaled
  // to what the container weighs, are what logging it uses (`containerFigures`).
  const nutrition = leftover ? leftover.nutrition : draftNutrition;
  const showNutrition = !actionsOnly && !choosing && (!editing || !!onSetNutrition)
    && !(editing ? leftover?.recipeId : seed?.recipeId)
    && (!!nutrition || estimateRoute !== 'unavailable');

  const runEstimate = async () => {
    const text = cleanTitle;
    if (!text || estimating) return;
    haptics.tap();
    Keyboard.dismiss();
    const token = ++estimateToken.current;
    setEstimating(true);
    setEstimateError(null);
    try {
      const result = await estimateMealNutrition(text);
      if (token !== estimateToken.current) return;
      const panel = estimateToPanel(result);
      if (!panel) setEstimateError('The estimate came back with no figures. Try again.');
      else setProposal({ ...panel, servingText: 'whole container' });
    } catch (e) {
      if (token === estimateToken.current) setEstimateError(describeAIError(e));
    } finally {
      if (token === estimateToken.current) setEstimating(false);
    }
  };

  const setNutrition = (next: FoodNutrition | null) => {
    if (leftover) onSetNutrition?.(next);
    else setDraftNutrition(next);
  };

  /**
   * The typed weight, or null while there is nothing usable in the field.
   *
   * Committed on blur and on submit for a row already in the fridge, the same
   * rule the title above follows and for a plainer reason: a half-typed "14"
   * of "1450" is a real number, and storing it would record a container a
   * tenth of its size.
   */
  const commitWeight = () => {
    if (!leftover) return;
    // What the store keeps: rounded to the gram and held to its range.
    const kept = clampCookedWeight(typedWeight);
    if (kept !== leftover.weightG) onSetWeight(typedWeight);
    // The field shows the kept figure. With cookware picked the text is a scale
    // reading rather than the stored grams, so it is left as read.
    if (!weighIn.hasCookware) setWeightText(kept === null ? '' : String(kept));
  };

  // An existing row's title commits on blur/submit rather than on every
  // keystroke: each write re-sorts the whole fridge, and re-sorting under a
  // caret is how a list jumps while you're still typing into it.
  const commitRename = () => {
    const clean = cleanLeftoverTitle(title);
    if (!leftover) return;
    if (!clean || clean === leftover.title) {
      setTitle(leftover.title);
      return;
    }
    onRename(clean);
    setTitle(clean);
  };

  /**
   * Deleting takes the row and its history, but `deleteLeftover` files an
   * undo the bar offers, so it runs at once rather than asking first.
   */
  const handleDeleteLeftover = () => {
    haptics.warning();
    confirmDelete({
      title: `Delete ${leftover?.title ?? 'this leftover'}?`,
      message: 'This removes it from the fridge and the history. You can undo it right after.',
      undoable: true,
      onConfirm: () => dismiss(onDelete),
    });
  };

  const pickDaysAgo = (days: number) => {
    if (leftover) onSetStoredAt(instantDaysAgo(days));
    else setDraftDaysAgo(days);
  };

  // Editing a container the fridge already holds, or logging exactly one that
  // came off a recipe. Two tubs and one field is a weight nobody can attribute.
  const showWeight = editing
    ? !!leftover?.recipeId
    : picks.length === 1 && !!picks[0].recipeId;

  const pickKeepDays = (days: number | null) => {
    const next = days ?? LEFTOVER_KEEP_DAYS_DEFAULT;
    if (leftover) onSetKeepDays(next);
    else setDraftKeepDays(next);
  };

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={requestDismiss}>
      <NumberPadAccessory />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={requestDismiss} />

      <Animated.View
        onLayout={sheet.onCardLayout}
        style={[
          styles.sheetOuter,
          { maxHeight: windowHeight - TOP_INSET },
          { transform: [{ translateY: Animated.add(translateY, keyboardOffset) }] },
        ]}
      >
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>

        {/* The card scrolls, same as MealEntrySheet's and for the same reason:
            the parts list grows with the meal's components and the actions
            below it are conditional, so a composed dish logged from a live row
            is taller than the sheet can be. */}
        <View style={styles.cardWrap}>
        <ScrollView
          style={styles.card}
          contentContainerStyle={styles.cardContent}
          bounces={false}
          showsVerticalScrollIndicator={false}
          {...fade.scrollProps}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.headerRow}>
            <Text style={styles.heading}>
              {editing ? 'In the fridge' : choosing ? 'Log leftovers' : 'Log a leftover'}
            </Text>
            {!editing && (
              <SheetHeaderButton
                // The count is the only thing saying how many containers this
                // is about to add, since the sheet dismisses before they render.
                label={picks.length > 1 ? `Log ${picks.length}` : 'Log it'}
                onPress={commit}
                disabled={picks.length === 0}
              />
            )}
          </View>

          {choosing ? (
            <>
              <Text style={styles.label}>What’s left</Text>
              <Text style={styles.hintBlock}>
                Each one becomes its own container.
              </Text>
              <View style={styles.parts}>
                {parts.map((part, i) => {
                  const on = pickedKeys.includes(part.key);
                  return (
                    <TouchableOpacity
                      key={part.key}
                      style={[styles.partRow, i > 0 && styles.partRowDivided]}
                      onPress={() => togglePart(part.key)}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={part.whole ? `${part.title}, the whole dish` : part.title}
                    >
                      <Ionicons
                        name={on ? 'checkmark-circle' : 'ellipse-outline'}
                        size={iconSize.md}
                        color={on ? colors.accent : colors.textSecondary}
                      />
                      <View style={styles.partText}>
                        <Text style={styles.partTitle} numberOfLines={1}>{part.title}</Text>
                        {part.whole && <Text style={styles.partCaption}>The whole dish</Text>}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          ) : (
            <TextField
              style={styles.titleInput}
              value={title}
              onChangeText={setTitle}
              onBlur={editing ? commitRename : undefined}
              onSubmitEditing={editing ? commitRename : commit}
              placeholder="What’s in the container?"
              placeholderTextColor={colors.textTertiary}
              // Only when logging fresh with nothing to start from — a seeded
              // title (from "Log leftovers" on a planned meal) is already a
              // complete answer, not a draft to type over, so the keyboard
              // shouldn't summon itself on top of it.
              autoFocus={!editing && !seed?.title}
              returnKeyType={editing ? 'done' : 'go'}
              // A food name, and one whose rename commits on blur — the same
              // autocorrect trap GroceryRow's inline rename describes.
              autoCorrect={false}
              spellCheck={false}
              maxLength={LEFTOVER_NAME_MAX_LENGTH}
              accessibilityLabel="Leftover name"
            />
          )}

          {editing && leftover && (
            <FactLines style={styles.caption} facts={live ? leftoverFacts(leftover) : [describeOutcome(leftover)]} />
          )}

          {/* The three field rows (put away, keep for, weighs) describe how a
              container is stored, which is not what someone completing its
              "Use up" task is deciding. `actionsOnly` leaves just the name, the
              caption and the actions. */}
          {!actionsOnly && (
            <>
              <Text style={styles.label}>Put away</Text>
              <View style={styles.destination}>
                <SegmentedControl
                  options={PUT_AWAY_CHOICES.map(days => ({
                    value: days,
                    label: PUT_AWAY_LABELS[days],
                    accessibilityLabel: `Put away ${PUT_AWAY_SPOKEN[days]}`,
                  }))}
                  value={storedDaysAgo}
                  onChange={pickDaysAgo}
                />
              </View>
              {/* Older than the chips offer, so the row still reads honestly rather
                  than showing four unselected chips and no explanation. */}
              {storedDaysAgo > PUT_AWAY_CHOICES[PUT_AWAY_CHOICES.length - 1] && (
                <Text style={styles.hint}>{`Put away ${storedDaysAgo} days ago`}</Text>
              )}
            </>
          )}

          {/* Only while logging. An existing container moves between the two
              with the "Put in the freezer" action further down, which is a
              different question — that one restarts a clock that has been
              running, this one says where the container starts. */}
          {!editing && (
            <>
              <Text style={styles.label}>Where it’s going</Text>
              <View style={styles.destination}>
                <SegmentedControl
                  options={DESTINATIONS.map(d => ({
                    value: d.value,
                    label: d.label,
                    accessibilityLabel: d.spoken,
                  }))}
                  value={destination}
                  onChange={setDestination}
                  label="Where it’s going"
                />
              </View>
              {destination === 'both' && (
                <Text style={styles.hint}>
                  Each one is logged twice, once for the fridge and once for the freezer.
                </Text>
              )}
            </>
          )}

          {!actionsOnly && (
          <View style={styles.keepRow}>
            <View style={styles.keepText}>
              <Text style={styles.keepLabel}>Keep for</Text>
              <Text style={styles.hintInline}>
                {/* A container logged straight into the freezer is asking the
                    same question a frozen row does: the window isn't running
                    yet, it's what it gets when it comes back out. "Both" keeps
                    the fridge wording, because one of the two is counting down
                    from today and that's the half worth naming. */}
                {frozen || (!editing && destination === 'freezer')
                  ? 'How long it keeps once it comes out of the freezer'
                  : 'How long before it should be used or thrown out'}
              </Text>
            </View>
            <CountStepper
              value={keepDays}
              onChange={pickKeepDays}
              min={LEFTOVER_KEEP_DAYS_MIN}
              max={LEFTOVER_KEEP_DAYS_MAX}
              format={n => (n === 0 ? 'Today' : `${n}d`)}
              label="Keep for"
              describeValue={n => (n === 0 ? 'Use today' : `${n} days`)}
            />
          </View>
          )}

          {/* Only where a weight would be used, which is a container that came
              off a recipe: the number is measured against that dish's own
              cooked weight (see Leftover.weightG), and there is nothing to
              divide for half a takeaway. Withheld while several containers are
              about to be written at once, since one number cannot be the
              weight of two tubs. */}
          {showWeight && !actionsOnly && (
            <View style={styles.keepRow}>
              <View style={styles.keepText}>
                <Text style={styles.keepLabel}>Weighs</Text>
                <Text style={styles.hintInline}>
                  Eating it logs by weight instead of by serving
                </Text>
              </View>
              <View style={styles.weightField}>
                <TextField
                  style={styles.weightInput}
                  value={weightText}
                  onChangeText={setWeightText}
                  // A reading typed before its pot is picked would be saved as
                  // the contents; with cookware to pick, submit or closing saves it.
                  onBlur={weighIn.hasCookware ? undefined : commitWeight}
                  onSubmitEditing={commitWeight}
                  keyboardType="decimal-pad"
                  inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                  placeholder="e.g. 420"
                  placeholderTextColor={colors.textTertiary}
                  maxLength={6}
                  returnKeyType="done"
                  accessibilityLabel={weighIn.picked.length > 0 ? 'Weight on the scale in grams' : 'What this container weighs, in grams'}
                  selectTextOnFocus
                />
                <Text style={styles.hintInline}>g</Text>
              </View>
            </View>
          )}
          {showWeight && !actionsOnly && (
            <View style={styles.weighInWrap}>
              <CookwareWeighIn weighIn={weighIn} scaleText={weightText} />
            </View>
          )}

          {showNutrition && (
            <View style={styles.nutritionBlock}>
              <View style={styles.keepText}>
                <Text style={styles.keepLabel}>Nutrition</Text>
                <HelpText style={styles.hintInline}>
                  Lets the food log add this from the fridge with its figures
                </HelpText>
              </View>
              {proposal ? (
                <>
                  <Text style={styles.nutritionValue}>
                    {`About ${Math.round(proposal.amounts.calorieKcal ?? 0)} cal for the whole container (estimate)`}
                  </Text>
                  <View style={styles.nutritionActions}>
                    <InlineAction
                      label="Use this"
                      onPress={() => { haptics.tap(); setNutrition(proposal); setProposal(null); }}
                      accessibilityLabel="Save this estimate on the container"
                    />
                    <InlineAction
                      label="Discard"
                      variant="neutral"
                      onPress={() => { haptics.tap(); setProposal(null); }}
                      accessibilityLabel="Discard this estimate"
                    />
                  </View>
                </>
              ) : (
                <>
                  <Text style={styles.nutritionValue}>
                    {nutrition
                      ? `About ${Math.round(nutrition.amounts.calorieKcal ?? 0)} cal for the whole container${nutrition.source === 'estimated' ? ' (estimate)' : ''}`
                      : 'Not set'}
                  </Text>
                  <View style={styles.nutritionActions}>
                    <InlineAction
                      icon="sparkles-outline"
                      label={estimating ? 'Estimating…' : nutrition ? 'Estimate again' : 'Estimate'}
                      onPress={runEstimate}
                      accessibilityLabel={`Estimate the nutrition of ${cleanTitle || 'this container'}`}
                    />
                    {!!nutrition && (
                      <InlineAction
                        label="Remove"
                        variant="neutral"
                        onPress={() => { haptics.tap(); setNutrition(null); }}
                        accessibilityLabel="Remove the nutrition from this container"
                      />
                    )}
                  </View>
                </>
              )}
              {!!estimateError && <Text style={styles.nutritionError}>{estimateError}</Text>}
            </View>
          )}

          {editing && !!onOpenRecipe && (
            <>
              <View style={styles.sep} />
              <SheetActionRow
                icon="restaurant-outline"
                color={colors.accent}
                label="Open recipe"
                onPress={() => { haptics.tap(); dismiss(onOpenRecipe); }}
                accessibilityLabel="Open the recipe this leftover was made from"
              />
            </>
          )}

          {editing && live && (
            <>
              <View style={styles.sep} />
              {/* Above freezing because it's the row that makes freezing (or
                  fridging) *half* possible — this container stays whole
                  otherwise. Dismisses, unlike the freeze row below: the copy it
                  writes doesn't change anything this sheet is showing, so
                  there's nothing left here worth a caption to confirm. */}
              <SheetActionRow
                icon="copy-outline"
                color={colors.accent}
                label={frozen ? 'Split into the fridge' : 'Split into the freezer'}
                onPress={() => { haptics.success(); dismiss(() => onSplit()); }}
                accessibilityLabel={
                  frozen
                    ? 'Split this leftover: original stays in the freezer, copy goes in the fridge'
                    : 'Split this leftover: original stays in the fridge, copy goes in the freezer'
                }
              />

              <View style={styles.sep} />
              {/* Above the two closing rows because it isn't one: freezing
                  keeps the container, it doesn't end it. The sheet stays open
                  rather than dismissing, unlike every row below — the state it
                  writes is one the caption right above reports, so closing
                  would hide the only confirmation there is. */}
              <SheetActionRow
                icon={frozen ? 'sunny-outline' : 'snow-outline'}
                color={colors.accent}
                label={frozen ? 'Take out of the freezer' : 'Put in the freezer'}
                onPress={() => { haptics.tap(); onSetFrozen(!frozen); }}
                accessibilityLabel={
                  frozen
                    ? 'Take this leftover out of the freezer, restarting how long it keeps'
                    : 'Put this leftover in the freezer, pausing how long it keeps'
                }
              />

              <View style={styles.sep} />
              <SheetActionRow
                icon="checkmark-circle-outline"
                color={colors.green}
                label="Finished it"
                onPress={() => { haptics.success(); dismiss(() => onFinish('eaten')); }}
                accessibilityLabel="Mark this leftover finished"
              />

              <View style={styles.sep} />
              <SheetActionRow
                icon="trash-bin-outline"
                color={colors.orangeText}
                label="Threw it out"
                onPress={() => { haptics.warning(); dismiss(() => onFinish('tossed')); }}
                accessibilityLabel="Mark this leftover thrown out"
              />
            </>
          )}

          {editing && !live && (
            <>
              <View style={styles.sep} />
              <SheetActionRow
                icon="arrow-undo-outline"
                color={colors.accent}
                label="Back in the fridge"
                onPress={() => { haptics.tap(); dismiss(onReopen); }}
                accessibilityLabel="Put this leftover back in the fridge"
              />
            </>
          )}

          {editing && (
            <>
              <View style={styles.sep} />
              <SheetActionRow
                icon="close-circle-outline"
                color={colors.redText}
                destructive
                label={BUTTON_LABEL.delete}
                onPress={handleDeleteLeftover}
                accessibilityLabel="Delete this leftover"
              />
            </>
          )}
        </ScrollView>
        <ScrollEdgeFade edge="bottom" opacity={fade.bottomOpacity} color={colors.bgSecondary} />
        </View>

        <TouchableOpacity
          style={styles.cancelCard}
          onPress={() => {
            // Tapping Done can beat the title field's own blur — flush it
            // first instead of dropping whatever was typed.
            if (editing) { commitRename(); dismiss(); }
            else requestDismiss();
          }}
          activeOpacity={interaction.activeOpacity}
        >
          <Text style={styles.cancelLabel}>{editing ? BUTTON_LABEL.done : BUTTON_LABEL.cancel}</Text>
        </TouchableOpacity>
      </Animated.View>
    </SheetModal>
  );
}

/** Local midday `n` days back — a put-away instant the chips can round-trip. */
function instantDaysAgo(days: number): string {
  // Counted back from the logical day, not the calendar one: the chips say
  // "today" and "yesterday", and before a 02:00 day reset the day the user is
  // still in is yesterday by the clock. What this dates is a shelf life, so a
  // day out here moves the use-by and the task that chases it. `daysAgoOf`
  // below has to measure from the same anchor or the chip that comes back
  // selected isn't the one that was tapped.
  const d = subDays(getLogicalToday(), days);
  // Midday rather than now-minus-n-days so nudging "yesterday" late at night
  // can't land the instant on a third calendar day once the clock rolls over
  // mid-session. The time is never displayed; only its calendar day is read.
  d.setHours(12, 0, 0, 0);
  return d.toISOString();
}

function daysAgoOf(storedAt: string): number {
  const then = new Date(storedAt);
  then.setHours(12, 0, 0, 0);
  // The same anchor `instantDaysAgo` writes from — see the note there.
  const now = getLogicalToday();
  now.setHours(12, 0, 0, 0);
  return Math.max(0, Math.round((+now - +then) / 86_400_000));
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  sheetOuter: {
    position: 'absolute',
    ...overlayDock,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: sheetBottomInset,
  },
  handleArea: {
    alignItems: 'center',
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.bgQuaternary,
  },
  // Wraps the scrolling card so the fade can be anchored to its bottom
  // edge. It carries the card's outer layout — the shrink that lets the
  // card give way to the sheet's maxHeight, the gap below it, and the
  // rounded clip the band has to sit inside — because an absolute child
  // is positioned from its parent's border box: left on the card, the
  // band would overhang the corners and the margin below it.
  cardWrap: {
    flexShrink: 1,
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.sm,
  },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    overflow: 'hidden',
    // See MealEntrySheet's: lets the card give way to the sheet's maxHeight
    // rather than taking its content's full height and overflowing it.
    flexShrink: 1,
  },
  cardContent: {
    paddingBottom: spacing.sm,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  heading: {
    color: colors.text,
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
  },
  // No lineHeight — RN maps it onto the iOS paragraph style with no baseline
  // compensation and the glyphs sit low in the box. See CLAUDE.md.
  titleInput: {
    color: colors.text,
    fontSize: font.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    minHeight: 36,
  },
  // Bottom padding so the line doesn't sit on the separator above the first
  // action row when nothing else (no field rows) follows it.
  caption: {
    color: colors.textSecondary,
    fontSize: font.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.xs,
    paddingBottom: spacing.md,
  },
  label: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  hint: {
    color: colors.textSecondary,
    fontSize: font.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  destination: {
    paddingHorizontal: spacing.md,
  },
  hintBlock: {
    color: colors.textSecondary,
    fontSize: font.xs,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  // A sunken region rather than a second card: these rows sit *inside* the
  // sheet's card, and the enclosure is what ties them together — the same call
  // TaskGroupTray makes about a stack's children.
  parts: {
    marginHorizontal: spacing.md,
    backgroundColor: colors.bgSunken,
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  partRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 10,
  },
  partRowDivided: {
    borderTopWidth: border.hairline,
    borderTopColor: colors.separator,
  },
  partText: { flex: 1, gap: 1 },
  partTitle: {
    color: colors.text,
    fontSize: font.md,
    fontWeight: fontWeight.medium,
  },
  partCaption: {
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  keepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    marginBottom: spacing.md,
  },
  nutritionBlock: { paddingHorizontal: spacing.md, marginBottom: spacing.md, gap: spacing.sm },
  nutritionValue: { color: colors.text, fontSize: font.sm },
  nutritionActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  nutritionError: { color: colors.redText, fontSize: font.sm },
  weighInWrap: { paddingHorizontal: spacing.md, marginBottom: spacing.md },
  keepText: { flex: 1, gap: spacing.xxs },
  weightField: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  weightInput: {
    color: colors.text,
    fontSize: font.md,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minWidth: 92,
    textAlign: 'right',
  },
  keepLabel: {
    color: colors.text,
    fontSize: font.md,
    fontWeight: fontWeight.medium,
  },
  hintInline: {
    color: colors.textSecondary,
    fontSize: font.xs,
  },
  sep: {
    height: border.hairline,
    backgroundColor: colors.separator,
  },
  cancelCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    paddingVertical: 18,
    alignItems: 'center',
  },
  cancelLabel: {
    color: colors.text,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
});
