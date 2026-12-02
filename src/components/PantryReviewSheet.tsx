import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  PanResponder,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { useNavigation } from '@react-navigation/native';
import { useShallow } from 'zustand/react/shallow';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors, useTheme } from '../theme/ThemeContext';
import {
  animation,
  border,
  font,
  fontWeight,
  iconSize,
  interaction,
  radius,
  spacing,
  type Colors,
} from '../theme';
import type { GroceryItem, GroceryListEntry, ItemProduct } from '../types';
import { entryFor } from '../utils/groceryLists';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import {
  buildPantryReviewDeck,
  describeLastPurchase,
  describePantryAdded,
  describePantryDoubt,
  describePantryListNotice,
  describePantryReviewDone,
  pantryAnswerAddsToList,
  type PantryListNotice,
  type PantryReviewAnswer,
  type PantryReviewCard,
  type PantryReviewDeck,
} from '../utils/pantryReview';
import { haptics } from '../utils/haptics';
import { EmptyState } from './EmptyState';
import { PressableScale } from './PressableScale';
import { InlineAction } from './InlineAction';
import { GroceryItemSheet } from './GroceryItemSheet';
import { navigateToFoodSearchSettings } from './NutritionSearchSheet';
import { SheetHeaderButton } from './SheetHeaderButton';
import { useTextScale } from '../hooks/useTextScale';
import { ProgressBar } from './ProgressBar';
import { BUTTON_LABEL } from '../copy/shared';
import { useGroceryWhileOpen } from '../hooks/useGroceryWhileOpen';

/** What a catalog list reads as before the sheet has ever been opened (see `useGroceryWhileOpen`). */
const NO_ROWS: never[] = [];

interface Props {
  visible: boolean;
  onClose: () => void;
}

/** One card the deck has moved past — see the `history` state's own doc comment. */
type PantryReviewHistoryEntry =
  | {
      kind: 'answered';
      item: GroceryItem;
      entry: GroceryListEntry | null;
      answer: PantryReviewAnswer;
      /** Thawed portions the answer deleted, for Undo. See `answerPantryReview`. */
      portions: ItemProduct[];
    }
  | { kind: 'skipped'; item: GroceryItem };

/**
 * The pantry review deck — one card per doubtful thing, answered by swiping.
 *
 * **It is `fullScreen`, and that is not a style choice** (#1182). The cards run
 * on a `PanResponder`, and a `presentationStyle="pageSheet"` modal is presented
 * by a `UISheetPresentationController` whose pull-down pan lives on an ancestor
 * of this content — RN's own touch handler destroys its in-flight touches the
 * moment it has to arbitrate with a recognizer from outside its view. The
 * symptom is a card that follows the finger for a moment and then snaps back,
 * in both directions, with nothing else moving. `EditorSheet` and
 * `CategoryOrderSheet` are `fullScreen` for exactly this, with the same
 * `insets.top` standing in for the page sheet's own inset.
 *
 * **The deck is seeded once per open, not derived from the store.** Every
 * answer writes to `items`, so a deck recomputed on each render would reorder
 * and resize itself under the finger mid-session — the card you were about to
 * swipe becoming a different card. Same call `CategoryOrderSheet` makes about
 * its own local order, and for the same reason.
 *
 * **Three gestures, and three buttons that do the same three things.** A
 * swipe-only surface is unreachable for anyone not swiping and invisible to
 * anyone who hasn't been told, so the buttons are the real control and the
 * gesture is the accelerator. They are also where the accessibility labels
 * live, which a bare pan gesture has nowhere to put.
 *
 * **Skip is button-only, the same as Undo.** Not every card has an honest
 * "have/low/out" answer at the moment you're standing in front of the
 * cupboard — deciding later has to be a real option, or the deck is a trap
 * for the one card you can't currently answer. Skipping writes nothing, so a
 * skipped row carries no undo of its own in the finished review list; the
 * top-of-deck Undo still takes it back, same as it takes back an answer.
 */
export function PantryReviewSheet({ visible, onClose }: Props) {
  const colors = useColors();
  const { shadows } = useTheme();
  const insets = useSafeAreaInsets();
  const textScaleFactor = useTextScale();
  const styles = useMemo(() => makeStyles(colors, textScaleFactor), [colors, textScaleFactor]);

  const answerPantryReview = useGroceryStore(s => s.answerPantryReview);
  const revertPantryAnswer = useGroceryStore(s => s.revertPantryAnswer);
  const navigation = useNavigation<any>();
  const recipes = useRecipeStore(useShallow(s => s.recipes));
  // The item whose editor is open over the deck. The sheet saves as it is
  // edited, so there is nothing to guard on close, and it renders inside this
  // modal (below) because a sibling Modal can't present over a visible one.
  const [editingId, setEditingId] = useState<string | null>(null);
  // Read live, so a rename made in the editor shows on the card; the deck
  // itself stays as it was seeded.
  const liveItems = useGroceryWhileOpen(visible, s => s.items, NO_ROWS);

  const [deck, setDeck] = useState<PantryReviewDeck>(EMPTY_DECK);
  const [index, setIndex] = useState(0);
  /**
   * One entry per card the deck has moved past, newest last — what Undo
   * unwinds, and what the finished screen's review list is built from.
   *
   * A card either got answered or got skipped, and only the first kind wrote
   * anything: a `skipped` entry exists purely so `undo` and the progress
   * count have one stack to read instead of two, and it carries nothing to
   * revert — the row is exactly as the deck found it, unasked, still due for
   * a card on the next pass.
   *
   * An `answered` entry snapshots the row rather than just naming the
   * answer: the three answers aren't each other's opposites, so undoing
   * "Running low" means restoring the `lastAddedAt` it may have changed and
   * the trolley it may have put the row in, which only the row and its
   * membership as they stood can say. Both, and not just the row: membership
   * is a table now (see `GroceryListEntry`), so the item alone can't say
   * whether it was already on this list.
   *
   * `answer` rides along so the review list can show and change what was
   * picked without re-deriving it from the row — the columns three answers
   * write aren't each other's inverses either (see `answerPantryReview`), so
   * there's no reading a row back into "have/low/out".
   */
  const [history, setHistory] = useState<PantryReviewHistoryEntry[]>([]);

  const pan = useRef(new Animated.ValueXY({ x: 0, y: 0 })).current;
  // Read by the responder callbacks, which are built once and would otherwise
  // close over the first render's values for the life of the sheet.
  const deckRef = useRef(deck);
  const indexRef = useRef(index);
  deckRef.current = deck;
  indexRef.current = index;

  // The line under the card after an add-to-list answer. It lasts a few
  // seconds, or until the next answer, Skip or Undo, so it is never about a
  // card other than the one just answered.
  const [notice, setNotice] = useState<PantryListNotice | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearNotice = useCallback(() => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = null;
    setNotice(null);
  }, []);
  const showNotice = useCallback((n: PantryListNotice) => {
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    setNotice(n);
    AccessibilityInfo.announceForAccessibility(describePantryListNotice(n).title);
    noticeTimer.current = setTimeout(() => {
      noticeTimer.current = null;
      setNotice(null);
    }, NOTICE_MS);
  }, []);
  useEffect(() => clearNotice, [clearNotice]);

  useEffect(() => {
    clearNotice();
    if (!visible) return;
    const grocery = useGroceryStore.getState();
    // Bare `new Date()` for the reason every pantry read takes it: the windows
    // here are real elapsed days from a till receipt rather than logical days.
    setDeck(buildPantryReviewDeck(grocery.items, new Date(), grocery.itemProducts));
    setIndex(0);
    setHistory([]);
    setEditingId(null);
    pan.setValue({ x: 0, y: 0 });
  }, [visible, pan, clearNotice]);

  const commit = useCallback(
    (answer: PantryReviewAnswer) => {
      const card = deckRef.current.cards[indexRef.current];
      if (!card) return;
      const addToList = pantryAnswerAddsToList(answer);
      // Snapshotted from the store rather than from the card, so the row put
      // back by Undo is the one that was actually written over — the card holds
      // the item as the deck was built, which may be a few answers old by now.
      const state = useGroceryStore.getState();
      const live = state.items.find(i => i.id === card.item.id);
      // The home list, not the active one: "Running low" joins the list at
      // home (see answerPantryReview), so that is the membership Undo has to
      // know about. Read off the active list it said "wasn't in this trolley"
      // for a row the home list already held, and Undo took it off.
      const entry = entryFor(state.listEntries, card.item.id, null);
      haptics.tap();
      const portions = answerPantryReview(card.item.id, answer, { addToList });
      setHistory(h => [...h, { kind: 'answered', item: live ?? card.item, entry, answer, portions }]);
      setIndex(i => i + 1);
      if (answer === 'out' || answer === 'low') {
        showNotice({ name: live?.name ?? card.item.name, answer, added: entry === null, takenOff: false });
      } else {
        clearNotice();
      }
    },
    [answerPantryReview, showNotice, clearNotice]
  );

  /**
   * Move past the front card without answering it — nothing is written, so
   * the row is exactly as due for a card as it was before, next time the
   * deck is opened.
   */
  const skip = useCallback(() => {
    const card = deckRef.current.cards[indexRef.current];
    if (!card) return;
    haptics.tap();
    setHistory(h => [...h, { kind: 'skipped', item: card.item }]);
    setIndex(i => i + 1);
    clearNotice();
    pan.setValue({ x: 0, y: 0 });
  }, [pan, clearNotice]);

  /**
   * Fling the card out the way it was answered, then commit.
   *
   * The write happens in the animation's completion rather than up front so the
   * row underneath doesn't change while the card that named it is still on
   * screen — the deck is local, so nothing re-renders on the write, but the
   * finished state's counts would tick over a beat early.
   */
  const flingOut = useCallback(
    (answer: PantryReviewAnswer) => {
      const toValue =
        answer === 'low' ? { x: 0, y: -SCREEN_HEIGHT }
        : answer === 'new' ? { x: 0, y: SCREEN_HEIGHT }
        : { x: answer === 'have' ? SCREEN_WIDTH * 1.4 : -SCREEN_WIDTH * 1.4, y: 0 };
      // A second swipe or button tap before this animation finishes stops it
      // and fires this same callback with `finished: false` — Animated always
      // calls back on interruption, not just on completion (the same reason
      // TaskItem's own completion animations check the flag). Committing
      // unconditionally here double-committed the interrupted card: one
      // commit from the stopped animation and a second from whatever
      // restarted `pan`, advancing `index` twice for a single card and
      // leaving the next real card's fling stranded off-screen with the
      // pan value it never got reset from.
      Animated.timing(pan, {
        toValue,
        duration: animation.duration.fast,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) return;
        commit(answer);
        // `pan` is one shared node bound to whichever card sits at offset 0,
        // so resetting it here — before this commit's `setIndex` has actually
        // been rendered — snaps the card that just flew out back into view
        // for a frame, since it's still the mounted, pan-bound view until
        // React promotes the next one. Deferring a frame lets that render
        // land first, the same fix `TaskItem`'s `finishPacingOut` uses for
        // the same reason (see its comment).
        requestAnimationFrame(() => pan.setValue({ x: 0, y: 0 }));
      });
    },
    [commit, pan]
  );

  const undo = useCallback(() => {
    if (history.length === 0) return;
    haptics.tap();
    const previous = history[history.length - 1];
    if (previous.kind === 'answered') revertPantryAnswer(previous.item, previous.entry, previous.portions);
    setHistory(h => h.slice(0, -1));
    setIndex(i => Math.max(0, i - 1));
    clearNotice();
    pan.setValue({ x: 0, y: 0 });
  }, [history, pan, revertPantryAnswer, clearNotice]);

  /**
   * The line's "Take off": the answer stands and the row leaves the list.
   * Reverts the row to the snapshot taken before the answer and answers again
   * without the add, the same replace-not-layer a change on the review list
   * does, so the row's other columns can't keep anything the add wrote.
   */
  const takeOffList = useCallback(() => {
    if (!notice || !notice.added || notice.takenOff) return;
    // The line only ever describes the newest answer: the next answer, Skip and
    // Undo all clear or replace it.
    const i = history.length - 1;
    const entry = history[i];
    if (!entry || entry.kind !== 'answered') return;
    haptics.tap();
    revertPantryAnswer(entry.item, entry.entry, entry.portions);
    const portions = answerPantryReview(entry.item.id, entry.answer, { addToList: false });
    setHistory(h => h.map((e, idx) => (idx === i && e.kind === 'answered' ? { ...e, portions } : e)));
    showNotice({ ...notice, takenOff: true });
  }, [notice, history, revertPantryAnswer, answerPantryReview, showNotice]);

  /**
   * The review screen's per-row Undo — puts that one row back exactly as it
   * was and drops it from the list, without touching `index`.
   *
   * Unlike `undo` above this isn't a stack: a row picked from the middle of
   * the review list reverts on its own, because `revertPantryAnswer` restores
   * a snapshot of that row rather than inverting a sequence of edits. The
   * card stays answered-and-forgotten rather than coming back to be swiped
   * again — this screen is for taking back what was written, not for
   * reopening the deck.
   */
  const undoReviewEntry = useCallback(
    (i: number) => {
      const entry = history[i];
      if (!entry || entry.kind !== 'answered') return;
      haptics.tap();
      revertPantryAnswer(entry.item, entry.entry, entry.portions);
      setHistory(h => h.filter((_, idx) => idx !== i));
    },
    [history, revertPantryAnswer]
  );

  /**
   * The review screen's per-row "pick a different answer" — reverts to the
   * pristine snapshot first, then applies the new answer to it.
   *
   * Reapplying straight onto the already-answered row would leave the old
   * answer's columns standing alongside the new one (a swipe from "Running
   * low" to "Still have it" would keep `runningLowAt` set, since neither
   * answer clears the other's column on purpose — see `answerPantryReview`).
   * Restoring first is what makes "change" mean replace rather than layer.
   */
  const changeReviewAnswer = useCallback(
    (i: number, answer: PantryReviewAnswer) => {
      const entry = history[i];
      if (!entry || entry.kind !== 'answered' || entry.answer === answer) return;
      haptics.tap();
      revertPantryAnswer(entry.item, entry.entry, entry.portions);
      const portions = answerPantryReview(entry.item.id, answer, { addToList: pantryAnswerAddsToList(answer) });
      setHistory(h => h.map((e, idx) => (idx === i && e.kind === 'answered' ? { ...e, answer, portions } : e)));
    },
    [answerPantryReview, history, revertPantryAnswer]
  );

  const responder = useMemo(
    () =>
      PanResponder.create({
        // Claimed on touch-down, in both phases, which is what every pan
        // surface in this app that works does (the sheet drags, `Fab`,
        // `ReorderableList`, `SortableList`) and what the deck was missing:
        // it alone waited for `interaction.tapMoveThreshold` of movement on the
        // *bubble* phase only, and the card never moved at all.
        //
        // There is nothing the early claim can cost here. The comment it
        // replaces was guarding a tap on the card, and the card has no tap —
        // the three answers and Undo are buttons below it, outside this view,
        // which is the arrangement the accessibility note below describes. A
        // touch that lands on a card and doesn't travel is released as no
        // answer by `answerFor` and springs back, so a stray tap still costs
        // nothing.
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        // Nothing may take the card mid-swipe: the release is what writes the
        // answer, so a gesture handed over halfway is one the user made and the
        // pantry never heard.
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_e, g) => {
          // Vertical drags track vertically and horizontal ones horizontally,
          // never both: a card that follows the finger diagonally reads as
          // being dragged towards two answers at once, and the release then
          // picks one of them without having shown which.
          if (isVertical(g.dx, g.dy)) pan.setValue({ x: 0, y: g.dy });
          else pan.setValue({ x: g.dx, y: 0 });
        },
        onPanResponderRelease: (_e, g) => {
          const answer = answerFor(g.dx, g.dy);
          if (answer) flingOut(answer);
          else Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true, ...animation.spring.snappy }).start();
        },
        onPanResponderTerminate: () => {
          Animated.spring(pan, { toValue: { x: 0, y: 0 }, useNativeDriver: true, ...animation.spring.snappy }).start();
        },
      }),
    [flingOut, pan]
  );

  const cards = deck.cards;
  const card = cards[index];
  // Equal to `index` while swiping (they advance together in `commit`/`skip`/
  // `undo`) and the one that keeps moving once the deck is finished, as the
  // review list's own per-row Undo takes rows back out of it. Answered and
  // skipped both move the deck past a card, so this counts both — the label
  // reads "reviewed" rather than "checked" for the same reason.
  const reviewed = history.length;
  const answered = history.filter(h => h.kind === 'answered').length;
  const skipped = reviewed - answered;
  const finished = !card;

  const rotate = pan.x.interpolate({
    inputRange: [-SCREEN_WIDTH, 0, SCREEN_WIDTH],
    outputRange: ['-12deg', '0deg', '12deg'],
    extrapolate: 'clamp',
  });
  const stampOpacity = (kind: PantryReviewAnswer) => {
    if (kind === 'low') {
      return pan.y.interpolate({ inputRange: [-SWIPE_THRESHOLD, -8, 0], outputRange: [1, 0, 0], extrapolate: 'clamp' });
    }
    if (kind === 'new') {
      return pan.y.interpolate({ inputRange: [0, 8, SWIPE_THRESHOLD], outputRange: [0, 0, 1], extrapolate: 'clamp' });
    }
    const range = kind === 'have' ? [0, 8, SWIPE_THRESHOLD] : [-SWIPE_THRESHOLD, -8, 0];
    const out = kind === 'have' ? [0, 0, 1] : [1, 0, 0];
    return pan.x.interpolate({ inputRange: range, outputRange: out, extrapolate: 'clamp' });
  };

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <View style={[styles.root, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <View>
            <Text style={styles.overline}>Pantry</Text>
            <Text style={styles.title}>Still have it?</Text>
          </View>
          <SheetHeaderButton label={BUTTON_LABEL.done} onPress={onClose} minWidth={64} />
        </View>

        {cards.length > 0 && (
          <View style={styles.progress}>
            <ProgressBar progress={reviewed / cards.length} height={4} accessibilityLabel="Pantry items reviewed" />
            <Text style={styles.progressText}>
              {reviewed} of {cards.length} reviewed
            </Text>
          </View>
        )}

        {cards.length === 0 ? (
          <EmptyState
            icon="checkmark-done-outline"
            title="Nothing to check"
            subtitle="Nothing in the pantry needs checking right now."
          />
        ) : finished ? (
          <View style={styles.reviewWrap}>
            <View style={styles.reviewHead}>
              <View style={styles.reviewIcon}>
                <Ionicons name="checkmark-done-outline" size={iconSize.lg} color={colors.textTertiary} />
              </View>
              <Text style={styles.reviewTitle}>All done</Text>
              <Text style={styles.reviewSubtitle}>{describePantryReviewDone(answered, skipped, deck.omitted)}</Text>
            </View>
            {answered > 0 && (
              <ScrollView
                style={styles.reviewList}
                contentContainerStyle={{ paddingBottom: insets.bottom + spacing.lg }}
              >
                {history.map((entry, i) =>
                  entry.kind !== 'answered' ? null : (
                    <ReviewRow
                      key={entry.item.id}
                      entry={entry}
                      colors={colors}
                      styles={styles}
                      onChange={answer => changeReviewAnswer(i, answer)}
                      onUndo={() => undoReviewEntry(i)}
                    />
                  )
                )}
              </ScrollView>
            )}
          </View>
        ) : (
          <View style={styles.stage}>
            <View style={styles.deck}>
              {cards
                .slice(index, index + 3)
                .map((entry, offset) => ({ entry, offset }))
                .reverse()
                .map(({ entry, offset }) => (
                  // Always the same component type at this key, front or
                  // peeking — a card is promoted from a peeking `View` to the
                  // driven `Animated.View` exactly once, on the swipe after
                  // its own, and switching element type at an unchanged key
                  // tears the view down and remounts it, reconnecting `pan`'s
                  // native-driven node to a fresh native view in the same
                  // commit as the reset that's supposed to zero it out. The
                  // reconnect can race that reset, leaving the promoted card's
                  // real content transformed out of sight and only the plain
                  // card behind it showing — until something (backgrounding
                  // the app) forces iOS to redraw every layer and catch it up.
                  <Animated.View
                    key={entry.item.id}
                    {...(offset === 0 ? responder.panHandlers : null)}
                    style={[
                      styles.card,
                      shadows.card,
                      offset === 0
                        ? { transform: [{ translateX: pan.x }, { translateY: pan.y }, { rotate }] }
                        : {
                            transform: [{ scale: 1 - offset * 0.05 }, { translateY: -offset * 10 }],
                            opacity: 1 - offset * 0.3,
                          },
                    ]}
                  >
                    {offset === 0 && (
                      <>
                        <Animated.View style={[styles.stamp, styles.stampOut, { opacity: stampOpacity('out') }]}>
                          <Text style={[styles.stampText, { color: colors.redText }]}>Out of it</Text>
                        </Animated.View>
                        <Animated.View style={[styles.stamp, styles.stampHave, { opacity: stampOpacity('have') }]}>
                          <Text style={[styles.stampText, { color: colors.greenText }]}>Still have it</Text>
                        </Animated.View>
                        <Animated.View style={[styles.stamp, styles.stampLow, { opacity: stampOpacity('low') }]}>
                          <Text style={[styles.stampText, { color: colors.orangeText }]}>Running low</Text>
                        </Animated.View>
                        <Animated.View style={[styles.stamp, styles.stampNew, { opacity: stampOpacity('new') }]}>
                          <Text style={[styles.stampText, { color: colors.accentText }]}>Restocked</Text>
                        </Animated.View>
                        <CardBody card={entry} name={liveItems.find(i => i.id === entry.item.id)?.name ?? entry.item.name} styles={styles} />
                      </>
                    )}
                  </Animated.View>
                ))}
            </View>
            <View style={styles.cardActions}>
              {notice ? (
                <ListNotice notice={notice} colors={colors} styles={styles} onTakeOff={takeOffList} />
              ) : (
                <InlineAction
                  label="Edit item"
                  icon="create-outline"
                  variant="neutral"
                  surface="page"
                  onPress={() => setEditingId(card.item.id)}
                  accessibilityLabel={`Edit ${card.item.name}`}
                />
              )}
            </View>
          </View>
        )}

        {!finished && cards.length > 0 && (
          <>
            <View style={styles.actions}>
              <Action
                icon="arrow-undo-outline"
                label="Undo"
                small
                tint={colors.textSecondary}
                background={colors.bgTertiary}
                disabled={history.length === 0}
                onPress={undo}
                styles={styles}
              />
              <Action
                icon="close"
                label="Out of it"
                tint={colors.red}
                background={colors.red + '26'}
                onPress={() => flingOut('out')}
                styles={styles}
              />
              <Action
                icon="contrast-outline"
                label="Running low"
                tint={colors.orangeText}
                background={colors.orange + '26'}
                onPress={() => flingOut('low')}
                styles={styles}
              />
              <Action
                icon="checkmark"
                label="Still have it"
                tint={colors.green}
                background={colors.green + '2E'}
                onPress={() => flingOut('have')}
                styles={styles}
              />
              <Action
                icon="add"
                label="Restocked"
                tint={colors.accentText}
                background={colors.accent + '26'}
                onPress={() => flingOut('new')}
                styles={styles}
              />
              <Action
                icon="play-skip-forward-outline"
                label="Skip"
                small
                tint={colors.textSecondary}
                background={colors.bgTertiary}
                onPress={skip}
                styles={styles}
              />
            </View>
            <Text style={[styles.foot, { paddingBottom: insets.bottom + spacing.lg }]}>
              Swipe left, right, up or down
            </Text>
          </>
        )}

        <GroceryItemSheet
          visible={editingId !== null}
          itemId={editingId}
          onClose={() => setEditingId(null)}
          onOpenRecipe={recipeId => {
            setEditingId(null);
            onClose();
            navigation.navigate('RecipeDetail', { recipeId });
          }}
          onOpenSettings={entryId => {
            setEditingId(null);
            onClose();
            navigateToFoodSearchSettings(navigation, entryId);
          }}
          recipeExists={recipeId => recipes.some(r => r.id === recipeId)}
        />
      </View>
    </SheetModal>
  );
}

/**
 * What an "Out of it" or "Running low" just did to the list, in the spot Edit
 * item holds the rest of the time. "Take off" is the only way to opt out of the
 * add, and it is on screen exactly when something was added.
 */
function ListNotice({
  notice,
  colors,
  styles,
  onTakeOff,
}: {
  notice: PantryListNotice;
  colors: Colors;
  styles: Styles;
  onTakeOff: () => void;
}) {
  const { title, detail } = describePantryListNotice(notice);
  const tint = notice.answer === 'out' ? colors.red : colors.orangeText;
  return (
    <View style={styles.notice}>
      <Ionicons name={notice.answer === 'out' ? 'close' : 'contrast-outline'} size={iconSize.md} color={tint} />
      <View style={styles.noticeText}>
        <Text style={styles.noticeTitle} numberOfLines={2}>
          {title}
        </Text>
        {!!detail && <Text style={styles.noticeDetail}>{detail}</Text>}
      </View>
      {notice.added && !notice.takenOff && (
        <InlineAction
          label="Take off"
          tint={colors.orangeText}
          onPress={onTakeOff}
          accessibilityLabel={`Take ${notice.name} off the grocery list`}
        />
      )}
    </View>
  );
}

function CardBody({ card, name, styles }: { card: PantryReviewCard; name: string; styles: Styles }) {
  // `probablyHaveReason`'s own words while there are any. A lapsed card has
  // none by definition — the guess it would have quoted is what ran out — so it
  // falls back to the bare purchase date rather than showing a naked name.
  const line = card.reason ?? describeLastPurchase(card.item);
  const added = describePantryAdded(card.item);
  const doubt = describePantryDoubt(card);
  return (
    <>
      <Text style={styles.aisle} numberOfLines={1}>
        {card.item.aisle || 'Pantry'}
      </Text>
      <Text style={styles.name} numberOfLines={3}>
        {name}
      </Text>
      {!!line && <Text style={styles.reason}>{line}</Text>}
      {!!added && <Text style={styles.added}>{added}</Text>}
      {!!doubt && (
        <View style={styles.doubt}>
          <Text style={styles.doubtText}>{doubt}</Text>
        </View>
      )}
    </>
  );
}

/** Icon, label and color for each answer — the review row's chips and the swipe stamps agree on all three. */
const ANSWER_META: Record<
  PantryReviewAnswer,
  { icon: keyof typeof Ionicons.glyphMap; label: string; colorKey: 'red' | 'orange' | 'green' | 'accent' }
> = {
  out: { icon: 'close', label: 'Out of it', colorKey: 'red' },
  low: { icon: 'contrast-outline', label: 'Running low', colorKey: 'orange' },
  have: { icon: 'checkmark', label: 'Still have it', colorKey: 'green' },
  new: { icon: 'add', label: 'Restocked', colorKey: 'accent' },
};

/**
 * One row of the finished screen's review list — the item, the answer given
 * to it as three tappable chips (the filled one is what's standing), and an
 * Undo that reverts the row and drops it from the list.
 */
function ReviewRow({
  entry,
  colors,
  styles,
  onChange,
  onUndo,
}: {
  entry: { item: GroceryItem; answer: PantryReviewAnswer };
  colors: Colors;
  styles: Styles;
  onChange: (answer: PantryReviewAnswer) => void;
  onUndo: () => void;
}) {
  return (
    <View style={styles.reviewRow}>
      <Text style={styles.reviewName} numberOfLines={1}>
        {entry.item.name}
      </Text>
      <View style={styles.reviewChips}>
        {(['out', 'low', 'have', 'new'] as const).map(answer => {
          const meta = ANSWER_META[answer];
          const active = entry.answer === answer;
          const tint = colors[meta.colorKey];
          return (
            <PressableScale hitSlop={8}
              key={answer}
              onPress={() => onChange(answer)}
              accessibilityRole="button"
              accessibilityLabel={`${meta.label}, ${entry.item.name}`}
              accessibilityState={{ selected: active }}
              style={[styles.reviewChip, { backgroundColor: active ? tint + '26' : colors.bgTertiary }]}
            >
              <Ionicons name={meta.icon} size={iconSize.sm} color={active ? tint : colors.textTertiary} />
            </PressableScale>
          );
        })}
      </View>
      <PressableScale hitSlop={8}
        onPress={onUndo}
        accessibilityRole="button"
        accessibilityLabel={`Undo ${entry.item.name}`}
        style={styles.reviewUndo}
      >
        <Ionicons name="arrow-undo-outline" size={iconSize.sm} color={colors.textSecondary} />
      </PressableScale>
    </View>
  );
}

function Action({
  icon,
  label,
  tint,
  background,
  onPress,
  disabled,
  small,
  styles,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  tint: string;
  background: string;
  onPress: () => void;
  disabled?: boolean;
  small?: boolean;
  styles: Styles;
}) {
  return (
    <View style={[styles.action, small && styles.actionSmall]}>
      <PressableScale
        onPress={onPress}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: !!disabled }}
        style={[
          small ? styles.buttonSmall : styles.button,
          { backgroundColor: background },
          disabled && styles.buttonDisabled,
        ]}
      >
        <Ionicons name={icon} size={small ? iconSize.md : iconSize.xl} color={tint} />
      </PressableScale>
      <Text style={styles.actionLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

const EMPTY_DECK: PantryReviewDeck = { cards: [], omitted: 0 };
/** How long the "added to the list" line stays up if nothing else is answered. */
const NOTICE_MS = 6000;
const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
/**
 * How far a card has to travel before the release counts as an answer.
 *
 * A quarter of the screen: far enough that a scroll-ish flick doesn't write to
 * the pantry, short enough that eleven of them in a row isn't work.
 */
const SWIPE_THRESHOLD = SCREEN_WIDTH * 0.25;

/** Whether a drag reads as the up ("running low") or down ("restocked") one rather than a sideways answer. */
function isVertical(dx: number, dy: number): boolean {
  return Math.abs(dy) > Math.abs(dx);
}

/** Which answer a release means, or null when the card didn't travel far enough. */
function answerFor(dx: number, dy: number): PantryReviewAnswer | null {
  if (isVertical(dx, dy)) {
    if (dy < -SWIPE_THRESHOLD) return 'low';
    return dy > SWIPE_THRESHOLD ? 'new' : null;
  }
  if (dx > SWIPE_THRESHOLD) return 'have';
  if (dx < -SWIPE_THRESHOLD) return 'out';
  return null;
}

/**
 * Fixed so the stack behind the top card has something to sit against, and so
 * a long name can't resize the card mid-swipe. Tall enough for three lines of
 * name plus the reason and the doubt pill at the default text size, and
 * scaled with the system's (`useTextScale`), or a larger setting pushes the
 * pill out of the card.
 */
const CARD_HEIGHT = 260;

type Styles = ReturnType<typeof makeStyles>;

const makeStyles = (colors: Colors, textScaleFactor = 1) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: colors.bg },
    header: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
      paddingTop: spacing.md,
    },
    overline: {
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      color: colors.textSecondary,
      marginBottom: spacing.xs,
    },
    title: { fontSize: font.xxl, fontWeight: fontWeight.bold, color: colors.text },
    progress: { paddingHorizontal: spacing.md, marginTop: spacing.md },
    progressText: { fontSize: font.sm, color: colors.textSecondary, marginTop: spacing.sm },

    reviewWrap: { flex: 1 },
    reviewHead: { alignItems: 'center', paddingTop: spacing.xl, paddingBottom: spacing.lg, paddingHorizontal: spacing.lg },
    reviewIcon: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: colors.bgSecondary,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: spacing.sm,
    },
    reviewTitle: { fontSize: font.lg, fontWeight: fontWeight.semibold, color: colors.textSecondary },
    reviewSubtitle: {
      fontSize: font.sm,
      color: colors.textTertiary,
      textAlign: 'center',
      marginTop: spacing.xs,
      paddingHorizontal: spacing.xl,
    },
    reviewList: { flex: 1 },
    reviewRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginHorizontal: spacing.md,
      marginVertical: spacing.xxs,
      paddingVertical: spacing.sm + 2,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
      backgroundColor: colors.bgSecondary,
      gap: spacing.sm,
    },
    reviewName: { flex: 1, fontSize: font.md, color: colors.text },
    reviewChips: { flexDirection: 'row', gap: spacing.xs },
    reviewChip: {
      width: 32,
      height: 32,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    reviewUndo: {
      width: 32,
      height: 32,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      marginLeft: spacing.xs,
    },

    stage: { flex: 1, justifyContent: 'center', paddingHorizontal: spacing.md },
    cardActions: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: spacing.smd, marginTop: spacing.md },
    notice: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.smd,
      paddingVertical: spacing.sm,
      paddingLeft: spacing.md,
      paddingRight: spacing.sm,
      borderRadius: radius.md,
      backgroundColor: colors.bgSecondary,
    },
    noticeText: { flex: 1 },
    noticeTitle: { fontSize: font.md, fontWeight: fontWeight.semibold, color: colors.text },
    noticeDetail: { fontSize: font.sm, color: colors.textSecondary },
    deck: { height: Math.round(CARD_HEIGHT * textScaleFactor) },
    card: {
      position: 'absolute',
      left: 0,
      right: 0,
      top: 0,
      height: Math.round(CARD_HEIGHT * textScaleFactor),
      borderRadius: radius.lg,
      backgroundColor: colors.bgSecondary,
      padding: spacing.lg,
    },
    aisle: {
      fontSize: font.xs,
      fontWeight: fontWeight.semibold,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      color: colors.textSecondary,
    },
    name: { fontSize: font.xxl, fontWeight: fontWeight.bold, color: colors.text, marginTop: spacing.md },
    reason: { fontSize: font.md, color: colors.textSecondary, marginTop: spacing.sm },
    added: { fontSize: font.sm, color: colors.textSecondary, marginTop: spacing.xs },
    doubt: {
      alignSelf: 'flex-start',
      marginTop: spacing.md,
      paddingVertical: spacing.xs + 3,
      paddingHorizontal: spacing.sm + 4,
      borderRadius: radius.full,
      backgroundColor: colors.warningBg,
    },
    doubtText: { fontSize: font.sm, fontWeight: fontWeight.medium, color: colors.orangeText },

    stamp: {
      position: 'absolute',
      top: spacing.lg,
      zIndex: 2,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md - 2,
      borderRadius: radius.sm,
      borderWidth: border.md + 0.5,
      // Opaque, matching the card: the stamp lands on top of the aisle label
      // and the name, and a clear fill let both show through its text.
      backgroundColor: colors.bgSecondary,
    },
    stampOut: { right: spacing.lg, transform: [{ rotate: '11deg' }], borderColor: colors.red },
    stampHave: { left: spacing.lg, transform: [{ rotate: '-11deg' }], borderColor: colors.green },
    stampLow: { alignSelf: 'center', left: 0, right: 0, borderColor: colors.orange, alignItems: 'center' },
    stampNew: { alignSelf: 'center', left: 0, right: 0, borderColor: colors.accent, alignItems: 'center' },
    stampText: {
      fontSize: font.md,
      fontWeight: fontWeight.bold,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
    },

    // Six columns (Undo, the four answers, Skip) share the row, so the widths
    // are fixed and `space-between` spends what is left on the gaps.
    actions: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.md,
    },
    action: { alignItems: 'center', width: 56, gap: spacing.sm },
    actionSmall: { width: 48 },
    button: {
      width: 56,
      height: 56,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
    },
    buttonSmall: {
      width: interaction.minTouchTarget,
      height: interaction.minTouchTarget,
      borderRadius: radius.full,
      alignItems: 'center',
      justifyContent: 'center',
      marginVertical: spacing.sm,
    },
    buttonDisabled: { opacity: 0.4 },
    actionLabel: {
      fontSize: font.xs,
      fontWeight: fontWeight.medium,
      color: colors.textSecondary,
      textAlign: 'center',
    },
    foot: {
      fontSize: font.sm,
      color: colors.textTertiary,
      textAlign: 'center',
      paddingTop: spacing.lg,
    },
  });

