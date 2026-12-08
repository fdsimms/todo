import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, View, Text, TextInput, TouchableOpacity, ScrollView, Animated, StyleSheet, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SheetModal } from './SheetModal';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import { useScrollEdgeFade } from '../hooks/useScrollEdgeFade';
import { useKeyboardLift } from '../hooks/useKeyboardLift';
import { useColors, useTheme } from '../theme/ThemeContext';
import {
  spacing,
  radius,
  font,
  fontWeight,
  border,
  iconSize,
  interaction,
  checkboxRadius,
  animation,
  type Colors,
} from '../theme';
import { SafeBlurView } from './SafeBlurView';
import { useGroceryStore, type PlannedRow } from '../store/useGroceryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { convertQuantity, showContainerCount, STACKED_QTY_LENGTH } from '../utils/unitConvert';
import { defaultOnHandUntil } from '../utils/grocerySuggest';
import type { ClassifiedIngredient } from '../utils/mealPlanGroceries';
import { NumberPadAccessory, NUMBER_PAD_ACCESSORY_ID } from './NumberPadAccessory';
import { CookwareWeighIn } from './CookwareWeighIn';
import { useWeighIn } from '../hooks/useWeighIn';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SheetHeader } from './SheetHeader';
import { InlineAction } from './InlineAction';
import { PressableScale } from './PressableScale';
import { ScrollEdgeFade } from './ScrollEdgeFade';
import { SheetScrim } from './SheetScrim';
import { haptics } from '../utils/haptics';
import { useMeasuredTextWidth } from '../hooks/useMeasuredTextWidth';
import { TextField } from './TextField';
import { BUTTON_LABEL } from '../copy/shared';
import { overlayCard } from '../utils/frameWidth';
import { useGroceryWhileOpen } from '../hooks/useGroceryWhileOpen';
import { landingDuration } from '../utils/linkLanding';

/** What a catalog list reads as before the sheet has ever been opened (see `useGroceryWhileOpen`). */
const NO_ROWS: never[] = [];

const CHECKBOX_SIZE = 22;

interface Props {
  visible: boolean;
  /** The meal as it was cooked — the sheet's subject, under the title. */
  title: string;
  /** The fridge section, or null when this meal has nothing to put in one. */
  onLogLeftovers?: () => void;
  /**
   * "Don't ask again" under that question: this recipe, or this title for a
   * meal with no recipe, stops raising it. Unset leaves the row without one.
   */
  onNeverAskLeftovers?: () => void;
  /** "Don't ask again" was just pressed here: the row says so, with an Undo. */
  leftoversMuted?: boolean;
  onUndoNeverAskLeftovers?: () => void;
  /**
   * Names of the containers already logged from this cooking. The question
   * stays up so a second one can be logged, but says what was saved.
   */
  loggedLeftovers?: string[];
  /**
   * The weigh-the-dish section, or null when there is nothing to ask — a meal
   * with no recipe to remember it on, one whose weight is already recorded, or
   * a dish whose figures the nutrition rollup declined, where a weight would
   * scale nothing.
   *
   * `onSet` takes what this cooking weighed on the scale, scale and all: the
   * host divides by the meal's own `recipeScale` before storing it on the
   * recipe, since a doubled batch weighs twice what the recipe makes.
   */
  cookedWeight?: { onSet: (weighedGrams: number) => void };
  /**
   * What the app is currently claiming you had before this cooking
   * (`consumedRows`), recomputed live by the host. Empty leaves the ticking
   * half out; with `restockRows` also empty the whole section goes.
   */
  rows: readonly ClassifiedIngredient[];
  /**
   * The dish's ingredients that aren't on the shopping list (`restockRows`),
   * empty when the restock offer is switched off. Shown by name — unlike
   * `rows` above, these are added straight to the list from this sheet
   * (`handleAddToList`), so what "Add N to list" is about to do has to be
   * legible before the tap, not discovered after it.
   */
  restockRows: readonly ClassifiedIngredient[];
  /** Skip, Done, and the swipe-down are all the same thing: the ask is over. */
  onClose: () => void;
  /**
   * The sheet this one hands off to (the fridge log), rendered inside this
   * Modal rather than beside it — the same nesting `GroceryItemSheet` uses,
   * since a Modal presents from the view controller its React parent belongs
   * to and a sibling would ask the screen's controller to present a second
   * sheet while this one is up.
   */
  children?: React.ReactNode;
}

/**
 * The post-cook sheet: what it left and what it used up, asked once, on the
 * tap that said you cooked it. It does not ask how it was: a tick can come
 * before anyone has eaten, so the rating is asked by `LogMealPrompt`, when a
 * meal is logged as eaten.
 *
 * **It replaced three separate asks off one tap** (#2115). Marking a meal
 * cooked used to raise a native "How was it?" alert, then `CookedUseUpOffer`'s
 * banner over the list, and then — only once that one had been answered or
 * dismissed — the restock banner ranked behind it. Each was individually
 * defensible and the sequence was not: a tick about eating dinner produced a
 * dialog, a banner, and a second banner that looked exactly like the first,
 * spread over as long as it took to notice them. The banners' own note in
 * `OfferBanner` argued that a modal after a cooking reads as presumptuous, and
 * that was true of what it replaced — `RecipeToListSheet` opening outright,
 * pre-ticked, on a tap that had nothing to do with shopping. It isn't an
 * argument against *asking*; it's an argument against answering on someone's
 * behalf, which is why nothing here is ticked or filled in when it opens and
 * Skip is a single tap in the corner.
 *
 * Three rules hold it to that:
 *
 * - **The weight question is asked here because here is where the scale is.**
 *   Weighing the finished dish is what makes logging a plate of it accurate
 *   (see `Recipe.cookedWeightG`), and the only moment it can be done is while
 *   the pan is still out. It is asked once per recipe — the answer is a fact
 *   about the dish, so the section is gone the next time it is cooked.
 * - **Every section is gated on its own subject**, so this is only ever as long
 *   as the cooking earned. A repeat cook of a rated dish with a full pantry is
 *   nothing: the fridge question never opens the sheet alone, since the food isn't
 *   put away yet. `CookRecap` declines to open it when every other section is empty.
 * - **Nothing in either checklist is ticked when it opens**, the rule
 *   `CookedUseUpSheet` set: a pre-ticked sheet makes silence mean "out of
 *   everything". The restock rows (`restockRows`) were once pre-ticked on the
 *   argument that the set is narrow, but it is only "known items with no record
 *   of you having them", which for someone who doesn't log purchases is most of
 *   a recipe, so a tap on Add would have bought the whole dish again.
 * - **The fridge and "Add to list" write immediately; the pantry
 *   ticks wait for Done.** A logged container and a restock add
 *   are each a complete answer on their own, while the pantry ticks are a
 *   batch — which is why the confirm button counts them ("Mark 2") rather
 *   than saying Done, the same wording the sheet this section came from used.
 *   "Add N to list" means what it says: it writes to the shopping list on the
 *   tap, not on a later Done.
 *
 * **A centered card, not a full-screen page sheet** — the same
 * treatment `QuickAddModal` uses: a blurred/dimmed backdrop, a card capped to
 * `sheetMaxHeight` that scrolls internally past that, spring in and fade out.
 * A full-screen sheet reads as a destination; this is a quick aside off one
 * tap, over in a couple of taps more, and the card says so by leaving the
 * screen behind it visible. Unlike `QuickAddModal` there's no keyboard to
 * make room for, and the header stays a fixed sibling above the `ScrollView`
 * rather than scrolling with the rest — Done has to stay reachable without
 * scrolling back up on a cooking with a long pantry list. A tap on the
 * backdrop is Skip's cancel, not Done's confirm, same as the swipe-down the
 * old page sheet answered with `onClose` rather than `handleDone`.
 */
export function CookRecapSheet({
  visible,
  title,
  onLogLeftovers,
  onNeverAskLeftovers,
  loggedLeftovers = [],
  leftoversMuted,
  onUndoNeverAskLeftovers,
  cookedWeight,
  rows,
  restockRows,
  onClose,
  children,
}: Props) {
  const colors = useColors();
  const { isDark, shadows } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const sheetMaxHeight = windowHeight - insets.top - insets.bottom - spacing.xl * 2;
  const styles = useMemo(() => makeStyles(colors, sheetMaxHeight), [colors, sheetMaxHeight]);
  const fade = useScrollEdgeFade();

  // The dish-weight field sits partway down a centered dialog, and a centered
  // dialog's lower half is exactly where the keyboard lands. So the dialog
  // re-centers in the room left above the keyboard and caps itself to it,
  // and once the keyboard is up the focused field is scrolled into that room.
  // This sheet is mounted outside NavigationContainer (see AppNavigator), so
  // `useKeyboardInsetScroll`, which reads screen focus, isn't available here.
  const keyboard = useKeyboardLift(visible);
  const liftedMaxHeight = keyboard.height > 0
    ? windowHeight - insets.top - keyboard.height - spacing.xl * 2
    : null;
  const scrollRef = useRef<ScrollView>(null);
  const scrollY = useRef(0);
  const onScroll = fade.scrollProps.onScroll;
  const scrollProps = useMemo(() => ({
    ...fade.scrollProps,
    onScroll: (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollY.current = e.nativeEvent.contentOffset.y;
      onScroll(e);
    },
  }), [fade.scrollProps, onScroll]);
  useEffect(() => {
    if (!visible) return;
    // `keyboardDidShow`, not the will-show `useKeyboardLift` hears: by now the
    // dialog has laid out in its lifted size, so the two measurements agree.
    const sub = Keyboard.addListener('keyboardDidShow', () => {
      const input = TextInput.State.currentlyFocusedInput();
      const scroll = scrollRef.current;
      const scrollHost = scroll?.getNativeScrollRef();
      if (!input || !scroll || !scrollHost) return;
      scrollHost.measureInWindow((_sx, scrollTop, _sw, scrollHeight) => {
        input.measureInWindow((_ix, inputTop, _iw, inputHeight) => {
          const below = inputTop + inputHeight + spacing.md - (scrollTop + scrollHeight);
          const above = scrollTop - inputTop;
          if (below > 0) scroll.scrollTo({ y: scrollY.current + below, animated: true });
          else if (above > 0) scroll.scrollTo({ y: Math.max(0, scrollY.current - above - spacing.md), animated: true });
        });
      });
    });
    return () => sub.remove();
  }, [visible]);

  const scaleAnim = useRef(new Animated.Value(0.95)).current;
  const translateYAnim = useRef(new Animated.Value(16)).current;
  const sheetOpacity = useRef(new Animated.Value(0)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;

  // Springs in and out with `visible`, not just on mount. `visible` isn't
  // only driven by this sheet's own Skip/backdrop/Done — `CookRecap` also
  // drops it to false out from under an open sheet when the leftover-finish
  // Alert takes over the same tap (`waiting`) or when the cooking that raised
  // it gets un-ticked (`useMealPlanStore.setCooked` clearing `cookRecap`
  // directly). Animating only from this component's own handlers left those
  // paths with no way to bring the opacity/scale values back down: the sheet
  // was told to close by its `visible` prop while its own Animated values
  // stayed wherever they were, so it froze mid-fade instead of finishing the
  // close — a translucent card stuck over whatever was behind it. Reacting to
  // `visible` itself covers every path that can flip it, not just this
  // component's own.
  useEffect(() => {
    if (visible) {
      Animated.parallel([
        Animated.spring(scaleAnim, { toValue: 1, ...animation.spring.smooth, useNativeDriver: true }),
        Animated.spring(translateYAnim, { toValue: 0, ...animation.spring.smooth, useNativeDriver: true }),
        Animated.timing(sheetOpacity, { toValue: 1, duration: animation.duration.normal, useNativeDriver: true }),
        Animated.timing(backdropOpacity, { toValue: 1, duration: animation.duration.normal, useNativeDriver: true }),
      ]).start();
    } else {
      Keyboard.dismiss();
      Animated.parallel([
        Animated.timing(scaleAnim, { toValue: 0.95, duration: landingDuration(animation.duration.dismiss), useNativeDriver: true }),
        Animated.timing(sheetOpacity, { toValue: 0, duration: landingDuration(animation.duration.dismiss), useNativeDriver: true }),
        Animated.timing(backdropOpacity, { toValue: 0, duration: landingDuration(animation.duration.fast), useNativeDriver: true }),
      ]).start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Skip, the backdrop tap, and the hardware back button all just say the ask
  // is over — the fade/scale-out itself now runs off `visible` above, the
  // same as it does for a close this component didn't ask for.
  const dismiss = () => onClose();

  const items = useGroceryWhileOpen(visible, s => s.items, NO_ROWS);
  const markOutOfMany = useGroceryStore(s => s.markOutOfMany);
  const setOnHandUntil = useGroceryStore(s => s.setOnHandUntil);
  const addFromPlan = useGroceryStore(s => s.addFromPlan);
  const unitSystem = useSettingsStore(s => s.unitSystem);
  const hideHelpText = useSettingsStore(s => s.hideHelpText);

  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [weightText, setWeightText] = useState('');
  const weightTextWidth = useMeasuredTextWidth();
  const weighIn = useWeighIn();
  // Which restock rows are queued to add. Starts empty like `ticked` above:
  // the app only knows it has no record of the item, not that it ran out.
  const [restockTicked, setRestockTicked] = useState<Set<string>>(new Set());
  // Restock rows answered "Still have it". The row is kept here, with the place
  // it held and what the item's on-hand mark was before, because the write
  // reclassifies it out of `restockRows` (and into `rows`, as a thing to ask
  // about using up) and the answer has to stay on screen where it was given,
  // with its way back.
  const [haveAnswered, setHaveAnswered] = useState<Map<string, { row: ClassifiedIngredient; index: number; prior: string | null }>>(new Map());

  // Cleared/reseeded on every opening. A sheet that hands back last cook's
  // answers would be asserting them about this one.
  useEffect(() => {
    if (visible) {
      setTicked(new Set());
      setWeightText('');
      weighIn.clear();
      setRestockTicked(new Set());
      setHaveAnswered(new Map());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const itemsByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of items) map.set(item.nameKey, item.id);
    return map;
  }, [items]);

  const toggle = (row: ClassifiedIngredient) => {
    haptics.tap();
    setTicked(prev => {
      const next = new Set(prev);
      if (next.has(row.nameKey)) next.delete(row.nameKey);
      else next.add(row.nameKey);
      return next;
    });
  };

  const toggleRestock = (row: ClassifiedIngredient) => {
    haptics.tap();
    setRestockTicked(prev => {
      const next = new Set(prev);
      if (next.has(row.nameKey)) next.delete(row.nameKey);
      else next.add(row.nameKey);
      return next;
    });
  };

  /**
   * "Still have it" on a restock row: the answer to a cooking that used
   * something the app had no record of buying. The same write the item sheet's
   * "Got it" pill makes (`setOnHandUntil` with the cadence window), by catalog
   * id, so nothing is parsed out of the row's name and no row is minted: a
   * restock row is `known`, which is what puts it in this section at all.
   *
   * Writes at once, like the fridge and "Add to list" — a complete answer on
   * its own, not part of Done's batch. A row the user had ticked for the list
   * is un-ticked, since the two answers contradict.
   */
  const markHave = (row: ClassifiedIngredient, index: number) => {
    const id = itemsByKey.get(row.nameKey);
    const item = id ? items.find(i => i.id === id) : undefined;
    if (!item) return;
    haptics.tap();
    setOnHandUntil(item.id, defaultOnHandUntil(item, new Date()));
    setHaveAnswered(prev => new Map(prev).set(row.nameKey, { row, index, prior: item.onHandUntil ?? null }));
    setRestockTicked(prev => {
      if (!prev.has(row.nameKey)) return prev;
      const next = new Set(prev);
      next.delete(row.nameKey);
      return next;
    });
  };

  const undoHave = (row: ClassifiedIngredient) => {
    const answered = haveAnswered.get(row.nameKey);
    const id = itemsByKey.get(row.nameKey);
    if (!answered || !id) return;
    haptics.tap();
    setOnHandUntil(id, answered.prior);
    setHaveAnswered(prev => {
      const next = new Map(prev);
      next.delete(row.nameKey);
      return next;
    });
  };

  /**
   * Writes the ticks and forgets them.
   *
   * Resolved back to catalog ids here rather than carried on the row: a
   * `ClassifiedIngredient` is keyed by name, and the pantry assertion lives on
   * the id. A key with no live row is dropped rather than minting one — this
   * only ever corrects rows that already exist.
   *
   * `'usedUp'` rather than a question, because the section's whole subject is
   * what the cooking consumed: the answer is already in the tap. It's also the
   * one place several rows are reported at once, and asking per row would be
   * the "recall five kitchens" `bulkSetCooked` declines to do.
   */
  const commitTicks = () => {
    const ids = Array.from(ticked)
      .map(key => itemsByKey.get(key))
      .filter((id): id is string => !!id);
    const marked = markOutOfMany(ids, 'usedUp');
    if (marked > 0) haptics.success();
    setTicked(new Set());
    return marked;
  };

  /**
   * Writes the typed weight, if there is one to write.
   *
   * Committed on leaving the field and again on Done, rather than on every
   * keystroke: a half-typed "14" of "1450" is a real number and storing it
   * would be storing a dish a tenth of its size. Nothing is written for an
   * empty field, which is what skipping the question looks like.
   */
  const commitWeight = () => {
    if (!cookedWeight) return;
    // The food's weight once any picked pot is taken off. A reading lighter
    // than the pot is left in the field with its reason showing (see
    // CookwareWeighIn) rather than saved as a tiny dish.
    const net = weightText.trim() ? weighIn.convert(weightText) : null;
    if (!net || !net.ok) return;
    cookedWeight.onSet(net.grams);
    setWeightText('');
    weighIn.clear();
    haptics.success();
  };

  // The scrim and the swipe-down used to save a typed weight only because
  // leaving the field committed it. With cookware saved the blur no longer
  // does (see the field's onBlur), so these two commit it themselves; Skip is
  // the explicit way to throw it away.
  const closeKeepingWeight = () => {
    commitWeight();
    dismiss();
  };

  const handleDone = () => {
    commitWeight();
    commitTicks();
    dismiss();
  };

  /**
   * Writes the checked restock rows straight to the shopping list — no
   * intermediate sheet. This sheet shows the `restockRows` by name, so there's
   * nothing left for a second review screen to add.
   */
  const handleAddToList = () => {
    const toAdd = restockRows.filter(r => restockTicked.has(r.nameKey));
    if (toAdd.length === 0) return;
    const plannedRows: PlannedRow[] = toAdd.map(r => ({
      name: r.name,
      quantity: r.quantity || null,
      aisle: r.aisle,
      sourceRecipeId: r.sourceRecipeId,
      sourceRecipeTitle: r.sourceRecipeTitle,
      choiceGroup: r.choiceGroup,
    }));
    addFromPlan(plannedRows);
    haptics.success();
  };

  const restockAddCount = restockRows.filter(r => restockTicked.has(r.nameKey)).length;
  // A row answered "Still have it" is now `probablyHave`, so it would turn up
  // under "Out of anything?" asking whether the cooking used up the thing just
  // said to be left. It stays where it was answered instead.
  const pantryRows = useMemo(() => rows.filter(r => !haveAnswered.has(r.nameKey)), [rows, haveAnswered]);
  const restockShown = useMemo(() => {
    const list = restockRows.filter(r => !haveAnswered.has(r.nameKey));
    for (const { row, index } of haveAnswered.values()) list.splice(Math.min(index, list.length), 0, row);
    return list;
  }, [restockRows, haveAnswered]);
  const showPantry = pantryRows.length > 0;
  const showBuy = restockShown.length > 0;

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={closeKeepingWeight}>
      <NumberPadAccessory />
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={closeKeepingWeight} />

      <View style={[styles.centeredContainer, { paddingBottom: spacing.xl + keyboard.height }]} pointerEvents="box-none">
        <Animated.View
          style={[
            styles.dialogCard,
            liftedMaxHeight != null && { maxHeight: liftedMaxHeight },
            shadows.sheet,
            { opacity: sheetOpacity, transform: [{ scale: scaleAnim }, { translateY: translateYAnim }] },
          ]}
        >
          <SheetHeader
            title="Meal eaten"
            left={<SheetHeaderButton label="Skip" role="cancel" onPress={dismiss} minWidth={80} />}
            right={
              <SheetHeaderButton
                label={ticked.size > 0 ? `Mark ${ticked.size}` : BUTTON_LABEL.done}
                onPress={handleDone}
                minWidth={80}
              />
            }
          />

          <ScrollView
            ref={scrollRef}
            style={styles.scrollBody}
            contentContainerStyle={styles.body}
            showsVerticalScrollIndicator={false}
            {...scrollProps}
          >
            <Text style={styles.subject} numberOfLines={2}>{title}</Text>

            {onLogLeftovers && (
              <>
                <Text style={styles.groupLabel}>Leftovers</Text>
                <View style={styles.card}>
                  <View style={styles.choiceRow}>
                    <Ionicons name="cube-outline" size={18} color={colors.textSecondary} />
                    <Text style={styles.choiceLabel}>
                      {leftoversMuted ? 'Won’t ask about this meal again.' : 'Anything left over?'}
                    </Text>
                    {leftoversMuted && onUndoNeverAskLeftovers && (
                      <InlineAction label="Undo" variant="neutral" onPress={onUndoNeverAskLeftovers} accessibilityLabel="Ask about leftovers for this meal again" />
                    )}
                  </View>
                  {!leftoversMuted && loggedLeftovers.length > 0 && (
                    <View style={styles.loggedRow}>
                      <Ionicons name="checkmark-circle" size={18} color={colors.greenText} />
                      <Text style={styles.loggedText} numberOfLines={2}>
                        Logged {loggedLeftovers.join(', ')}
                      </Text>
                    </View>
                  )}
                  {!leftoversMuted && (
                    <View style={styles.leftoverActions}>
                      <PressableScale
                        onPress={onLogLeftovers}
                        style={styles.logLeftoversButton}
                        accessibilityRole="button"
                        accessibilityLabel="Log leftovers"
                      >
                        <Text style={styles.logLeftoversLabel}>{loggedLeftovers.length > 0 ? 'Log more leftovers' : 'Log leftovers'}</Text>
                      </PressableScale>
                      {onNeverAskLeftovers && loggedLeftovers.length === 0 && (
                        <TouchableOpacity
                          onPress={onNeverAskLeftovers}
                          activeOpacity={interaction.activeOpacity}
                          style={styles.neverAskLink}
                          accessibilityRole="button"
                          accessibilityLabel="Don’t ask about leftovers for this meal again"
                        >
                          <Text style={styles.neverAskText}>Don’t ask about this meal again</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>
              </>
            )}

            {cookedWeight && (
              <>
                <Text style={styles.groupLabel}>Cooked weight</Text>
                {!hideHelpText && (
                  <Text style={styles.hint}>
                    Weigh the finished dish without the pan to log a plate of it by weight
                    instead of servings.
                  </Text>
                )}
                <View style={styles.card}>
                  <View style={styles.weightRow}>
                    <Ionicons name="scale-outline" size={18} color={colors.textSecondary} />
                    {/* Invisible twin of the input below, measured so the input
                        can be sized to hug what's typed rather than stretching
                        the row and stranding the unit label far past a short
                        number. */}
                    <Text
                      style={[styles.weightInput, styles.weightMirror]}
                      onLayout={weightTextWidth.onLayout}
                    >
                      {weightText || 'e.g. 1450'}
                    </Text>
                    <TextField
                      style={[styles.weightInput, { width: weightTextWidth.width || undefined }]}
                      value={weightText}
                      onChangeText={setWeightText}
                      // A reading typed before its pot is picked would be saved
                      // as the dish; with cookware to pick, Done saves it instead.
                      onBlur={weighIn.hasCookware ? undefined : commitWeight}
                      keyboardType="decimal-pad"
                      inputAccessoryViewID={NUMBER_PAD_ACCESSORY_ID}
                      placeholder="e.g. 1450"
                      placeholderTextColor={colors.textTertiary}
                      maxLength={6}
                      accessibilityLabel={weighIn.picked.length > 0 ? 'Weight on the scale in grams' : 'Weight of the finished dish in grams'}
                    />
                    <Text style={styles.weightUnit}>g</Text>
                  </View>
                  <View style={styles.weighInWrap}>
                    <CookwareWeighIn weighIn={weighIn} scaleText={weightText} />
                  </View>
                </View>
              </>
            )}

            {showPantry && (
              <>
                <Text style={styles.groupLabel}>Out of anything?</Text>
                {/* Says the mechanism, since this is the only place it's
                    explained: what ticking does, and what happens next
                    because of it. */}
                {!hideHelpText && (
                  <Text style={styles.hint}>
                    Things you probably had before cooking this. Check whatever it used up and they’ll stop
                    counting as on hand.
                  </Text>
                )}

                <View style={styles.card}>
                  {pantryRows.map((row, i) => {
                    const on = ticked.has(row.nameKey);
                    const shownQuantity = showContainerCount(convertQuantity(row.quantity, unitSystem).text);
                    // A long amount drops under the name rather than being cut
                    // short in a capped pill beside it.
                    const stackQty = shownQuantity.length > STACKED_QTY_LENGTH;
                    const qty = !!shownQuantity && (
                      <View style={[styles.qtyPill, stackQty && styles.qtyPillStacked]}>
                        <Text style={styles.qtyText} numberOfLines={stackQty ? undefined : 1}>{shownQuantity}</Text>
                      </View>
                    );
                    return (
                      <React.Fragment key={row.nameKey}>
                        {i > 0 && <View style={styles.sep} />}
                        <TouchableOpacity
                          style={styles.row}
                          activeOpacity={interaction.activeOpacity}
                          onPress={() => toggle(row)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: on }}
                          accessibilityLabel={[row.name, shownQuantity, row.reason].filter(Boolean).join(', ')}
                          accessibilityHint="Marks it as used up"
                        >
                          <View style={[styles.checkbox, on && styles.checkboxOn]}>
                            {on && <Ionicons name="checkmark" size={iconSize.sm} color={colors.onAccent} />}
                          </View>
                          <View style={styles.rowBody}>
                            <Text style={styles.name} numberOfLines={1}>{row.name}</Text>
                            {/* probablyHaveReason's own words — the same line
                                the pantry and the item sheet show, so why the
                                app thought you had it is answered where you're
                                being asked. */}
                            {!!row.reason && (
                              <Text style={styles.reason} numberOfLines={1}>{row.reason}</Text>
                            )}
                            {stackQty && qty}
                          </View>
                          {!stackQty && qty}
                        </TouchableOpacity>
                      </React.Fragment>
                    );
                  })}
                </View>
              </>
            )}

            {showBuy && (
              <>
                {/* Its own label and hint, deliberately not folded under "Out of
                    anything?" above — these rows come from the recipe's own
                    ingredient list against what's on the shopping list, not from
                    anything checked in the pantry section, and sitting right
                    below that checklist made the two easy to read as one list. */}
                <Text style={styles.groupLabel}>{showPantry ? 'Restock' : 'Restock?'}</Text>
                {!hideHelpText && (
                  <Text style={styles.hint}>
                    Ingredients from this recipe that aren’t on your grocery list. Check the ones you need,
                    then tap Add to list. If you still have one, tap Still have it.
                  </Text>
                )}

                <View style={styles.card}>
                  {restockShown.map((row, i) => {
                    const on = restockTicked.has(row.nameKey);
                    const have = haveAnswered.has(row.nameKey);
                    const shownQuantity = showContainerCount(convertQuantity(row.quantity, unitSystem).text);
                    const stackQty = shownQuantity.length > STACKED_QTY_LENGTH;
                    const qty = !!shownQuantity && (
                      <View style={[styles.qtyPill, stackQty && styles.qtyPillStacked]}>
                        <Text style={styles.qtyText} numberOfLines={stackQty ? undefined : 1}>{shownQuantity}</Text>
                      </View>
                    );
                    return (
                      <React.Fragment key={row.nameKey}>
                        {i > 0 && <View style={styles.sep} />}
                        <TouchableOpacity
                          style={styles.restockRow}
                          activeOpacity={interaction.activeOpacity}
                          onPress={() => toggleRestock(row)}
                          accessibilityRole="checkbox"
                          accessibilityState={{ checked: on }}
                          accessibilityLabel={[row.name, shownQuantity, have ? 'in your pantry' : ''].filter(Boolean).join(', ')}
                          accessibilityHint="Adds it to your grocery list"
                        >
                          <View style={[styles.checkbox, styles.restockLead, on && styles.checkboxOn]}>
                            {on && <Ionicons name="checkmark" size={iconSize.sm} color={colors.onAccent} />}
                          </View>
                          <View style={styles.restockBody}>
                            <Text style={styles.name} numberOfLines={1}>{row.name}</Text>
                            {/* One control that turns over: the tinted pill is the
                                question, the filled one with a tick is the answer,
                                and a second tap takes it back. */}
                            {have ? (
                              <PressableScale
                                style={styles.haveOn}
                                onPress={() => undoHave(row)}
                                accessibilityRole="button"
                                accessibilityLabel={`${row.name} is in your pantry`}
                                accessibilityHint="Undoes it"
                              >
                                <Ionicons name="checkmark" size={14} color={colors.onAccent} />
                                <Text style={styles.haveOnLabel}>In your pantry</Text>
                              </PressableScale>
                            ) : (
                              <InlineAction
                                label="Still have it"
                                onPress={() => markHave(row, i)}
                                accessibilityLabel={`I still have ${row.name}`}
                              />
                            )}
                            {stackQty && qty}
                          </View>
                          {!stackQty && qty}
                        </TouchableOpacity>
                      </React.Fragment>
                    );
                  })}
                </View>

                {restockAddCount > 0 && (
                  <InlineAction
                    label={`Add ${restockAddCount} to list`}
                    icon="basket-outline"
                    onPress={handleAddToList}
                    accessibilityLabel={`Add ${restockAddCount} ingredient${restockAddCount === 1 ? '' : 's'} to your grocery list`}
                    style={styles.restockAdd}
                  />
                )}
              </>
            )}
          </ScrollView>
          <ScrollEdgeFade
            edge="bottom"
            opacity={fade.bottomOpacity}
            color={colors.bgSecondary}
            style={styles.scrollFade}
          />
        </Animated.View>
      </View>

      {children}
    </SheetModal>
  );
}

const makeStyles = (colors: Colors, sheetMaxHeight: number) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  centeredContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  // No `overflow: 'hidden'` here — on iOS that clips the shadow along with
  // the content, and (see QuickAddModal/QuickAddNameSheet) it's not needed:
  // the header has no background of its own to square off against the
  // rounded corners, and the scrollable rows below are inset from the edges
  // by their own margin.
  dialogCard: {
    ...overlayCard,
    backgroundColor: colors.bgSecondary,
    borderRadius: 20,
    maxHeight: sheetMaxHeight,
  },
  scrollBody: { flexShrink: 1 },
  // The card rounds its corners but can't clip them — `overflow: 'hidden'`
  // there would take the sheet shadow with it — so the band carries the
  // bottom radius itself rather than squaring off over them.
  scrollFade: {
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
    overflow: 'hidden',
  },
  body: { paddingBottom: spacing.xl },
  subject: {
    color: colors.text,
    fontSize: font.xl,
    fontWeight: fontWeight.bold,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
  },
  // Uppercase textSecondary with the app's own letter spacing — the same
  // treatment every section header and editor group label gets.
  groupLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
  },
  hint: {
    fontSize: font.sm,
    color: colors.textTertiary,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
    lineHeight: font.sm * 1.35,
  },
  // One surface up from `dialogCard` — the page sheet this replaced nested
  // bgSecondary inside a bg screen, and the floating card takes bg's old
  // slot, so what sits on it steps up the same one level too.
  card: {
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    marginHorizontal: spacing.md,
    overflow: 'hidden',
  },
  sep: {
    height: border.hairline,
    backgroundColor: colors.separator,
    marginLeft: spacing.md + CHECKBOX_SIZE + spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.md,
  },
  checkbox: {
    width: CHECKBOX_SIZE,
    height: CHECKBOX_SIZE,
    borderRadius: checkboxRadius(CHECKBOX_SIZE),
    borderWidth: border.md,
    borderColor: colors.separator,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.accentFill, borderColor: colors.accent },
  rowBody: { flex: 1, gap: spacing.xxs },
  name: { fontSize: font.md, fontWeight: fontWeight.medium, color: colors.text },
  reason: { fontSize: font.xs, color: colors.textTertiary },
  qtyPill: {
    backgroundColor: colors.bgQuaternary,
    borderRadius: radius.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    maxWidth: 90,
  },
  qtyPillStacked: { maxWidth: undefined, alignSelf: 'flex-start' },
  qtyText: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.textSecondary },
  // Mirrors EditorRow's own row layout so the unanswered and answered states
  // of the Leftovers question line up exactly.
  choiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
  },
  // Under the question rather than beside it, so the question keeps its row.
  leftoverActions: { paddingHorizontal: spacing.md, paddingBottom: spacing.smd },
  logLeftoversButton: {
    alignItems: 'center',
    paddingVertical: spacing.smd,
    borderRadius: radius.md,
    backgroundColor: colors.accentFill,
  },
  logLeftoversLabel: { color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.semibold },
  neverAskLink: { alignItems: 'center', paddingTop: spacing.smd, paddingBottom: spacing.xs },
  neverAskText: { color: colors.textSecondary, fontSize: font.sm },
  loggedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.smd,
  },
  loggedText: { flex: 1, color: colors.textSecondary, fontSize: font.sm },
  choiceLabel: { flexGrow: 1, flexShrink: 0, color: colors.text, fontSize: font.md },
  // The same row geometry as choiceRow above, with a field where its label is.
  weighInWrap: { paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: spacing.xs },
  weightRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
  },
  weightInput: { color: colors.text, fontSize: font.md, paddingVertical: spacing.sm },
  // Off-screen and unbounded, so it always reports the full rendered width of
  // whatever it's holding rather than wrapping like the visible input would.
  weightMirror: { position: 'absolute', opacity: 0, paddingHorizontal: 0 },
  weightUnit: { color: colors.textSecondary, fontSize: font.sm },
  choiceButtons: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  // Both margins, not just the one above: nothing below this has a top margin
  // of its own, and the section that follows would otherwise sit against it.
  // The name has the row's first line to itself and the answer sits under it,
  // never beside it: a pill claiming its width first is what truncates a name.
  restockRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.md,
  },
  restockLead: { marginTop: 1 },
  restockBody: { flex: 1, gap: spacing.xsm, alignItems: 'flex-start' },
  // InlineAction's own geometry, filled: the answered state of that pill.
  haveOn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: 7,
    paddingHorizontal: 12,
    minHeight: 32,
    borderRadius: radius.full,
    backgroundColor: colors.accentFill,
  },
  haveOnLabel: { fontSize: font.sm, fontWeight: fontWeight.semibold, color: colors.onAccent },
  restockAdd: { alignSelf: 'flex-start', marginHorizontal: spacing.md, marginTop: spacing.md },
});
