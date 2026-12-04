import React, { createContext, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Swipeable } from 'react-native-gesture-handler';
import { useColors } from '../theme/ThemeContext';
import { font, fontWeight, iconSize, spacing, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { nextSwipeArm, swipeArmDistance } from '../utils/swipeArm';
import { runningOnMac } from '../utils/runningOnMac';
import { HoverTouchable } from './HoverTouchable';

/**
 * Whether the pointer is over the row, for `SwipeActionButtons`, which shows
 * its buttons only then. Null where nothing tracks a pointer (anywhere but a
 * Mac, iPhone Mirroring included), which reads as "always show".
 */
export const RowHoverContext = createContext<boolean | null>(null);

/** Every revealed panel is this wide, on every screen. */
const ACTION_WIDTH = 80;
/** See the note on the Swipeable's `friction` prop below. */
const FRICTION = 2;
/** Raw finger travel at which letting go commits (Swipeable's own release rule). */
const ARM_AT = swipeArmDistance(ACTION_WIDTH, FRICTION);
/** How far back past that line the finger comes before the row disarms. */
const DISARM_HYSTERESIS = 8;

export interface WhenAction {
  /** Ionicon for the panel. Defaults to the clock used for rescheduling. */
  icon?: keyof typeof Ionicons.glyphMap;
  /** Panel background. Defaults to colors.orangeFill — the app's "when" color. */
  tint?: string;
  onAction: () => void;
  /** Spoken label, e.g. `Reschedule ${task.title}`. */
  accessibilityLabel: string;
}

export interface SelectAction {
  onSelect: () => void;
  accessibilityLabel: string;
}

export interface UndoAction {
  /** Takes back something the person just did to this row (a dose marked taken). */
  onUndo: () => void;
  accessibilityLabel: string;
}

export interface StopAction {
  /** Takes the row's thing off the list (a medication you no longer take). */
  onStop: () => void;
  accessibilityLabel: string;
}

interface Props {
  /**
   * Swipe left. Always "enter bulk editing with this row selected" — omit it
   * on a list that has no bulk mode rather than revealing a panel that no-ops.
   * Replaced by `undoAction` if a caller passes both.
   */
  selectAction?: SelectAction;
  /**
   * Swipe right. The row's one non-destructive "when" action — rescheduling a
   * task, deferring a stack, moving a Logbook entry's completion date. Omit it
   * for item types with nothing time-shaped to offer.
   */
  whenAction?: WhenAction;
  /**
   * Swipe left, in place of `selectAction`: a labelled "Undo" panel for a row
   * that records something already done, where a tap would be the wrong place
   * to take it back (a finished record has no reason to react to a tap). It is
   * an exception to "nothing destructive on a swipe", and only for a row whose
   * result the person can redo in one tap. It takes the select slot, so use it
   * only on a list with no bulk mode (the medication log's Today card).
   */
  undoAction?: UndoAction;
  /**
   * Swipe left, in place of `selectAction`: a labelled "Stopped" panel for a
   * row that is something the person does, and then no longer does (a
   * medication). Like `undoAction` it is an exception to "nothing destructive
   * on a swipe", and only for a row whose result is one tap to reverse: the
   * medication moves to Archived, and recording another dose brings it back.
   * It takes the select slot, so use it only on a list with no bulk mode.
   * `undoAction` wins if a caller passes both.
   */
  stopAction?: StopAction;
  /** Turns the gesture off without unmounting it — see the note below. */
  enabled?: boolean;
  /** Applied to the clipping view wrapping the row. */
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * The one swipe treatment every list row in the app uses.
 *
 * The contract it exists to enforce, since it used to be re-derived per screen
 * and drifted every time: **swipe left enters bulk editing (or, on a list with no
 * bulk mode, undoes a record), swipe right is the row's "when" action, and
 * nothing destructive lives on a swipe at all.**
 * Deleting belongs in an editor or the bulk bar, where it can be confirmed and
 * undone in context — a full-swipe commit is far too easy to trigger by
 * accident for an action that can't be taken back.
 *
 * Two implementation details are load-bearing:
 *
 * - **The Swipeable stays mounted when `enabled` is false.** Swapping it for a
 *   plain View to disable the gesture changes the element type at this position
 *   in the tree, which remounts the entire row — it reads as the row flashing
 *   every time some unrelated row is tapped. Pass `enabled` instead.
 * - **The action panel is clipped by this component, not the row.** A row that
 *   carries its own `marginHorizontal` and `borderRadius` leaves the panel
 *   rendered full-bleed behind it, so the color runs to the screen edge with
 *   square corners while the card slides over it. Put the card's margins on
 *   this component's `style` and let the row inside be flush.
 * - **The row handed in must not round its own corners either**, for the same
 *   reason one step in: it slides over the panel, so its leading and trailing
 *   edges are interior seams against that panel while one is open, not card
 *   corners. A radius there opens a notch of backing between the panel and the
 *   card, and slices whatever sits on that edge — TaskItem's priority bar is
 *   3pt wide, so a 12pt radius tapered it into a spike that looked torn out of
 *   the orange. `style` is the only place the card's radius belongs; it rounds
 *   the row and its panels together as one silhouette.
 * - **…and neither does this component**, for the same reason one step further
 *   out. `clip` is `overflow: hidden` only. It used to default to `radius.md`,
 *   which re-imposed the very clip the rule above exists to prevent: an
 *   expanded TaskItem's row is only the *top* of its card, so rounding the
 *   bottom of the row cut the priority bar off ~4-12pt early and left a
 *   tapered break where the row meets its expanded panel. Every caller either
 *   passes a radius through `style` or sits inside its own rounded clip, so
 *   the default was never doing work — it was only ever able to round a seam
 *   that isn't a corner.
 */
export function SwipeableRow({ selectAction, whenAction, undoAction, stopAction, enabled = true, style, children }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const ref = useRef<Swipeable>(null);
  // ==== hover ====
  // On a Mac the row's action buttons (SwipeActionButtons, for mirroring
  // mode) wait for the pointer. Tracked here because every row offering those
  // buttons is one of these, and handed down through context so only the
  // buttons re-render: `children` is the caller's element, unchanged.
  const tracksHover = runningOnMac();
  const [hovered, setHovered] = useState(false);
  const onPointerEnter = useCallback(() => setHovered(true), []);
  const onPointerLeave = useCallback(() => setHovered(false), []);
  // Whether this gesture has already run its action — see the note on
  // onSwipeableWillOpen below. Cleared at the start of every new drag rather
  // than on close, so an interrupted close animation can't leave the row's
  // swipe permanently dead.
  const committed = useRef(false);

  const commit = (action: () => void) => {
    if (committed.current) return;
    committed.current = true;
    action();
  };
  // A swipe's action, a frame after the release. Swipeable's spring back is
  // a native animation, but its start is only queued in JS and sent to the UI
  // thread at the end of the current batch of work, and React renders the
  // action's state change (the reschedule picker mounting, Today entering
  // selection mode) in that same batch, ahead of it. Run in the same tick, the
  // action held the row frozen where the finger let go for as long as that
  // render took. One frame later, the spring is already running on its own.
  const commitAfterFrame = (action: () => void) => {
    if (committed.current) return;
    committed.current = true;
    requestAnimationFrame(action);
  };

  // ==== arming haptic ====
  // A light tick the moment the swipe crosses the line where letting go would
  // commit, and a selection tick if the finger brings it back, so the line is
  // felt before the finger lifts rather than discovered after (nextSwipeArm).
  //
  // Swipeable's `dragX` is an Animated.Value driven natively by the pan, so its
  // updates only reach JS while something is listening. The listener is added
  // when a drag starts and removed as soon as the row starts opening or
  // closing, so a list of idle rows costs nothing.
  //
  // Processing is deferred a microtask on purpose. On release, Swipeable calls
  // `dragX.setValue(0)` synchronously *before* onSwipeableWillClose and
  // onSwipeableWillOpen, which would otherwise read as the finger coming back
  // and tick a disarm on every commit. By the time the microtask runs,
  // `released` is set and the update is dropped.
  const armed = useRef(false);
  const released = useRef(true);
  const latestDrag = useRef(0);
  const pending = useRef(false);
  const listener = useRef<{ id: string; value: Animated.Value } | null>(null);
  const hasLeft = !!whenAction;
  const hasRight = !!(undoAction || stopAction || selectAction);
  const sides = useRef({ left: hasLeft, right: hasRight });
  sides.current = { left: hasLeft, right: hasRight };

  const stopWatching = () => {
    released.current = true;
    const l = listener.current;
    listener.current = null;
    if (l) l.value.removeListener(l.id);
  };
  const startWatching = () => {
    stopWatching();
    const value = ref.current?.state.dragX;
    if (!value) return;
    released.current = false;
    armed.current = false;
    const id = value.addListener(({ value: x }) => {
      latestDrag.current = x;
      if (pending.current) return;
      pending.current = true;
      queueMicrotask(() => {
        pending.current = false;
        if (released.current) return;
        const next = nextSwipeArm(armed.current, latestDrag.current, sides.current, ARM_AT, DISARM_HYSTERESIS);
        if (next === armed.current) return;
        armed.current = next;
        if (next) haptics.impactLight();
        else haptics.tap();
      });
    });
    listener.current = { id, value };
  };
  useEffect(() => stopWatching, []);

  // No haptic here: a panel tap can only follow a swipe, which already passed
  // through onSwipeableWillOpen and gave its feedback there. Firing again on
  // commit stacks two impacts a few frames apart.
  const fire = (action: () => void) => {
    ref.current?.close();
    commit(action);
  };

  // Right-hand panel, revealed by swiping left.
  const renderRightActions = undoAction
    ? () => (
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          style={styles.undoAction}
          onPress={() => fire(undoAction.onUndo)}
          accessibilityRole="button"
          accessibilityLabel={undoAction.accessibilityLabel}
        >
          <Ionicons name="arrow-undo" size={iconSize.md} color={colors.onAccent} />
          <Text style={styles.undoLabel}>Undo</Text>
        </HoverTouchable>
      )
    : stopAction
    ? () => (
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          style={styles.stopAction}
          onPress={() => fire(stopAction.onStop)}
          accessibilityRole="button"
          accessibilityLabel={stopAction.accessibilityLabel}
        >
          <Ionicons name="stop-circle-outline" size={iconSize.md} color={colors.onFill} />
          <Text style={styles.stopLabel}>Stopped</Text>
        </HoverTouchable>
      )
    : selectAction
    ? () => (
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          style={styles.selectAction}
          onPress={() => fire(selectAction.onSelect)}
          accessibilityRole="button"
          accessibilityLabel={selectAction.accessibilityLabel}
        >
          <Ionicons name="ellipsis-horizontal-circle-outline" size={iconSize.md} color={colors.onAccent} />
        </HoverTouchable>
      )
    : undefined;

  // Left-hand panel, revealed by swiping right.
  const renderLeftActions = whenAction
    ? () => (
        <HoverTouchable
          activeOpacity={interaction.activeOpacity}
          style={[styles.whenAction, whenAction.tint ? { backgroundColor: whenAction.tint } : null]}
          onPress={() => fire(whenAction.onAction)}
          accessibilityRole="button"
          accessibilityLabel={whenAction.accessibilityLabel}
        >
          <Ionicons name={whenAction.icon ?? 'time'} size={iconSize.md} color={colors.onAccent} />
        </HoverTouchable>
      )
    : undefined;

  return (
    <View
      style={[styles.clip, style]}
      onPointerEnter={tracksHover ? onPointerEnter : undefined}
      onPointerLeave={tracksHover ? onPointerLeave : undefined}
    >
      <RowHoverContext.Provider value={tracksHover ? hovered : null}>
      <Swipeable
        ref={ref}
        renderRightActions={renderRightActions}
        renderLeftActions={renderLeftActions}
        overshootRight={false}
        overshootLeft={false}
        // `overshootRight/Left: false` caps the whole gesture at ACTION_WIDTH
        // (80pt) — with the library's default friction of 1, that's the same
        // 80pt of raw finger travel needed to reveal the panel at all, which
        // is close enough to the recognizer's own dead zone
        // (dragOffsetFrom*Edge, 10pt) that any real swipe reached full reveal
        // before it read as a swipe growing in, rather than a button that had
        // just appeared. Friction slows the panel down relative to the
        // finger (see the prop's own doc comment) without changing where it
        // ends up, so the reveal now tracks a swipe long enough to feel
        // deliberate.
        friction={FRICTION}
        // Not enableTrackpadTwoFingerGesture: on an iPad a two-finger trackpad or wheel scroll is also
        // how a list scrolls, and a row claiming it stopped the list scrolling.
        enabled={enabled}
        onSwipeableOpenStartDrag={() => { committed.current = false; startWatching(); }}
        onSwipeableWillClose={stopWatching}
        // A full swipe commits on release, and the row springs straight back
        // from where the finger let go (`springBackOnOpen`, our patch to
        // Swipeable). The panel never rests open, since every open runs its
        // action at once. It used to spring the rest of the way to the
        // panel's 80pt and close only from that spring's completion callback,
        // which waits for a critically damped spring to settle and then for a
        // hop back to JS. That hop landed while JS was busy rendering the
        // picker the swipe had just opened, so the row sat open for that whole
        // render before it started back: the sluggish bounce.
        //
        // `direction` names the side that would have opened, so 'right' is the
        // right-hand panel — i.e. the user swiped left.
        //
        // The haptic belongs to the arming tick above. A flick fast enough to
        // open without ever crossing the line gets that same light tick here
        // instead, so every commit is felt exactly once. Select adds none of
        // its own: every onSelect enters selection mode, which fires its own
        // heavy impact (useRowSelection), and a second one here stacked two
        // impacts on the same frame.
        onSwipeableWillOpen={direction => {
          const wasArmed = armed.current;
          stopWatching();
          if (direction === 'right') {
            if (undoAction) {
              if (!wasArmed) haptics.impactLight();
              commitAfterFrame(undoAction.onUndo);
            } else if (stopAction) {
              if (!wasArmed) haptics.impactLight();
              commitAfterFrame(stopAction.onStop);
            } else if (selectAction) commitAfterFrame(selectAction.onSelect);
            return;
          }
          if (!wasArmed) haptics.impactLight();
          if (whenAction) commitAfterFrame(whenAction.onAction);
        }}
        springBackOnOpen
      >
        {children}
      </Swipeable>
      </RowHoverContext.Provider>
      {/* The pointer is over the row. Drawn over the row rather than behind its content, since this
          component doesn't own the row's background, and faint (a few percent of the text colour,
          which reads as a lift in every theme) so the text under it is unchanged. Inside the clip,
          so it takes the radius a caller gives `style`. It stays put while a swipe slides the row
          over its panel: a pointer drag is a swipe, and the overlay is that faint. */}
      {tracksHover && hovered && <View pointerEvents="none" style={styles.hoverTint} />}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  clip: {
    overflow: 'hidden',
  },
  hoverTint: {
    ...StyleSheet.absoluteFill,
    // Alpha on the text colour: 6% over a card.
    backgroundColor: colors.text + '0F',
  },
  selectAction: {
    width: ACTION_WIDTH,
    backgroundColor: colors.accentFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whenAction: {
    width: ACTION_WIDTH,
    backgroundColor: colors.orangeFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  undoAction: {
    width: ACTION_WIDTH,
    backgroundColor: colors.accentFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
  },
  stopAction: {
    width: ACTION_WIDTH,
    backgroundColor: colors.orangeFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
  },
  stopLabel: {
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    color: colors.onFill,
  },
  undoLabel: {
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    color: colors.onAccent,
  },
});
