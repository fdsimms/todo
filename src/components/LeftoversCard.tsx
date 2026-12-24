import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, type TextStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Leftover, LeftoverFreshness } from '../types';
import { FactLines } from './FactLines';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, border, fontWeight, interaction, iconSize, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { useNowTick } from '../hooks/useNowTick';
import { useDragToDay, type DayDragHandlers } from '../hooks/useDragToDay';
import { useFabIntentSelector, type FabIntentChannel } from './FabDropZones';
import { slotLabel } from '../utils/mealPlan';
import {
  fridgeFacts,
  leftoverStatus,
  leftoversCount,
  liveFreshnessOf,
  isPlannedPastKeepUntil,
  liveLeftovers,
} from '../utils/leftovers';
import { HoverTouchable } from './HoverTouchable';
import { SectionHeading } from './SectionHeading';
import { SectionCardRow } from './SectionCard';

/** How many rows an opened list shows before folding the rest behind "Show N more". */
const FIRST_ROWS = 3;

/**
 * What a row reports while it's being dragged onto the week below it — the
 * shared shape in useDragToDay, named here for the prop that takes it.
 *
 * **The card reports positions and decides nothing.** Where the week is, which
 * day a given pageY is over and what a release there should write are all the
 * screen's business — it already owns the day drop zones the add button uses,
 * so a fridge row dropping onto one goes through exactly the same registry
 * rather than a second copy of the hit-testing. Same split `FabDragHandlers`
 * draws for the add button, and for the same reason. It is also what lets a
 * planned meal be dragged by the identical gesture (see MealSlotRow): the two
 * differ only in what the screen writes at the end of one.
 */
export type LeftoverDragHandlers = DayDragHandlers<Leftover>;

interface Props {
  /** Every leftover the store holds; the card takes the live ones itself. */
  leftovers: readonly Leftover[];
  onPress: (leftover: Leftover) => void;
  /** Puts this container on a night — see the note on the row's two actions. */
  onPlan: (leftover: Leftover) => void;
  onAdd: () => void;
  /** Opens FridgeHistorySheet. Offered only once something has been closed out. */
  onHistory: () => void;
  /**
   * Lets a row be dragged straight onto a day. Omit on any surface with no week
   * under the card — the rows stay tap-and-button only, exactly as they were.
   */
  drag?: LeftoverDragHandlers;
}

/**
 * "Leftovers": what is in the fridge and freezer, most urgent first, above the
 * week.
 *
 * **This is the in-app nudge**, and it stays even now that a leftover about
 * to go bad can also spawn a "Use up X" Task (src/utils/leftoverTasks.ts,
 * Task.leftoverId) — the two aren't redundant. The task is what lands on
 * Today, away from the meal plan, for whoever isn't looking at this screen;
 * this is what lands in front of the user at the exact moment they're
 * deciding what to eat, which is still the moment the nudge is most
 * actionable. Turning the task off in Settings doesn't touch this.
 *
 * **It starts folded to two lines: how many to use up, and their names.** That
 * is the whole nudge, and it is what lets today's meals be on the first screen.
 * A full fridge as rows was most of a screen standing between the header and
 * the plan (#1375). The names are in the rows' order, so the ones the line has
 * room for are the ones to eat first.
 *
 * It renders nothing at all when the fridge is empty *and* nothing has been
 * closed out. An empty state here would be a permanent block of chrome on the
 * meal plan for everyone who never uses the feature, and unlike a screen with
 * nothing on it, this one has a whole week underneath it that wants the space.
 *
 * **Each row has two actions, and the second is the point.** Tapping the row
 * opens the editor — rename, put-away day, keep-for, delete — which is what it
 * always did and is not what this is shouting about. It exists to say "eat
 * this", so the row carries a calendar button that puts the container on a
 * night (#1370). Without it the only route from "the chilli needs eating" to a
 * plan was the add button, the picker, and the "In the fridge" section of it:
 * three steps away from the row already naming the thing.
 *
 * **And the row can be dragged onto a day directly.** The button opens a sheet
 * of day chips, which is two taps and a sheet for a decision the user has
 * usually already made — the week is on screen, right underneath, and Thursday
 * is a thing they can point at. So a hold lifts the container and a release
 * over a day band plans it there, in the meal the band's own width picks (see
 * slotAtX in fabDrop.ts, and DayDropHighlight for the columns it draws). The
 * button stays: a drag is the shortcut, not the route, and it is unreachable
 * with VoiceOver or a shaky hand, so the tappable path has to keep working
 * unchanged (same reason Today keeps a menu item for everything its swipes
 * do).
 *
 * **A drag copies rather than moves, and the row deliberately doesn't leave.**
 * A pot of soup feeds two dinners: planning it against Thursday doesn't take it
 * out of the fridge (see Leftover.finishedAt), so the row dims for the lift and
 * is back at full strength the moment the finger is up.
 *
 * **History is the one thing that keeps it on screen with an empty fridge**,
 * and only for someone who has actually used the feature inside the last
 * `LEFTOVER_RETENTION_DAYS`. That's a deliberate narrowing of the rule above
 * rather than an exception to it: the objection was to chrome for people who
 * never use this, and a closed-out row is proof they do. It self-clears when
 * the purge takes the last one, so it can't become permanent for someone who
 * has moved on — and the moment the fridge empties is exactly when "did we eat
 * it or bin it" gets asked, which is precisely when the old rule hid the
 * answer. With nothing live it shrinks to one line, the status and the two icon
 * actions beside it, not to a full empty state.
 */
export function LeftoversCard({ leftovers, onPress, onPlan, onAdd, onHistory, drag }: Props) {
  // The count and every row's use-by line are derived from `now` at render
  // time (leftoversCount, leftoverStatus) — this sits inside
  // MealPlanScreen, which never unmounts, so with nothing else to trigger a
  // re-render those go stale exactly like a memoized TaskItem's clock-derived
  // fields would without this same subscription (#1732; see nowTick.ts).
  useNowTick();

  const [open, setOpen] = useState(false);
  const live = useMemo(() => liveLeftovers(leftovers), [leftovers]);
  const hasHistory = useMemo(() => leftovers.some(l => !!l.finishedAt), [leftovers]);
  if (live.length === 0 && !hasHistory) return null;

  const places = <FridgePlaces leftovers={leftovers} onAdd={onAdd} onHistory={hasHistory ? onHistory : undefined} />;
  if (live.length === 0) return places;

  return (
    <View>
      <SectionHeading
        title="Leftovers"
        tone="teal"
        alone={!open}
        count={leftoversCount(leftovers)}
        summary={live.map(l => l.title).join(', ')}
        collapsed={!open}
        onPress={() => {
          haptics.tap();
          animateLayout();
          setOpen(o => !o);
        }}
      />
      {open && (
        <SectionCardRow first={false} last line={false}>
          {places}
          <LeftoverRows live={live} onPress={onPress} onPlan={onPlan} drag={drag} />
        </SectionCardRow>
      )}
    </View>
  );
}

/** Where they are, with the two things done to the fridge rather than to one container. */
function FridgePlaces({ leftovers, onAdd, onHistory }: {
  leftovers: readonly Leftover[];
  onAdd: () => void;
  onHistory?: () => void;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.places}>
      <View style={styles.placeFacts}>
        <FactLines style={styles.meta} facts={fridgeFacts(leftovers)} />
      </View>
      {onHistory && (
        <HoverTouchable
          style={styles.icon}
          onPress={onHistory}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel="What happened to past leftovers"
        >
          <Ionicons name="time-outline" size={iconSize.md} color={colors.textSecondary} />
        </HoverTouchable>
      )}
      <HoverTouchable
        style={styles.icon}
        onPress={onAdd}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityLabel="Log a leftover"
      >
        <Ionicons name="add-circle" size={iconSize.lg} color={colors.accent} />
      </HoverTouchable>
    </View>
  );
}

/** The rows themselves, in the card's own colors. Folding the section away resets "Show N more". */
function LeftoverRows({ live, onPress, onPlan, drag }: Pick<Props, 'onPress' | 'onPlan' | 'drag'> & { live: Leftover[] }) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [showAll, setShowAll] = useState(false);

  // The hold-and-drop gesture itself, shared with the meal rows on the week
  // below (useDragToDay) — this owns only what a row looks like while
  // it's lifted.
  const { draggingId, panHandlers, containerHandlers, registerRow, startDrag } =
    useDragToDay<Leftover>(drag);

  // Sorted by urgency (see sortLeftovers), so the ones that fold away are
  // always the ones with the most time left — never the one about to go off.
  const shown = showAll ? live : live.slice(0, FIRST_ROWS);
  const hidden = live.length - shown.length;

  return (
    <View
      {...(drag ? panHandlers : {})}
      // The raw touch alongside the responder — see containerHandlers in
      // useDragToDay for why both are needed.
      {...(drag ? containerHandlers : {})}
    >
      {shown.map((leftover, i) => (
        // A wrapper rather than a ref on the Touchable itself, so what gets
        // measured is a plain host view — the same reason FabDropZone wraps
        // its rows instead of reaching into them.
        <View
          key={leftover.id}
          ref={registerRow(leftover.id)}
          collapsable={false}
          style={draggingId === leftover.id && styles.rowLifted}
        >
          {i > 0 && <View style={styles.rule} />}
          <TouchableOpacity
            style={styles.row}
            onPress={() => { haptics.tap(); onPress(leftover); }}
            onLongPress={drag ? () => startDrag(leftover) : undefined}
            delayLongPress={interaction.delayLongPress}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="button"
            accessibilityLabel={`${leftover.title}, ${leftoverStatus(leftover)}`}
            accessibilityHint={drag ? 'Hold and drag onto a day to plan it there. Left to right across the day picks breakfast, lunch, dinner or a snack.' : undefined}
          >
            <View style={styles.rowText}>
              <Text style={styles.rowTitle} numberOfLines={1}>{leftover.title}</Text>
              <Text style={[styles.meta, statusStyle(leftover, colors)]} numberOfLines={1}>{leftoverStatus(leftover)}</Text>
            </View>
            {/* A bare glyph, not a tinted tile — the chevron beside it is
                bare too, and a filled tile here would read as a second kind
                of row rather than an action on this one. Same call the
                recipe rows make. */}
            <HoverTouchable
              style={styles.icon}
              onPress={() => { haptics.tap(); onPlan(leftover); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={`Plan ${leftover.title} onto a day`}
            >
              <Ionicons name="calendar-outline" size={iconSize.md} color={colors.accent} />
            </HoverTouchable>
            <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
          </TouchableOpacity>
        </View>
      ))}
      {hidden > 0 && <View style={styles.rule} />}
      {hidden > 0 && (
        <TouchableOpacity
          style={[styles.row, styles.moreRow]}
          onPress={() => { haptics.tap(); animateLayout(); setShowAll(true); }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
        >
          <Text style={[styles.meta, styles.strong]}>{`Show ${hidden} more`}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

/**
 * How a leftover's use-by line is drawn. liveFreshnessOf, not freshnessOf: a
 * frozen container's stored day is suspended, so tinting from it would glow red
 * about food in no danger at all.
 */
function statusStyle(leftover: Leftover, colors: Colors): TextStyle | undefined {
  const freshness = liveFreshnessOf(leftover);
  return freshness && freshness !== 'fresh'
    ? { color: freshnessColor(freshness, colors), fontWeight: fontWeight.semibold }
    : undefined;
}

/**
 * The container itself, on its way to a day — what the screen floats under the
 * finger for the length of a drag.
 *
 * It lives here rather than in the screen so it can't drift from the row it is
 * a copy of: same title, same shape, off the same stylesheet. What
 * differs is the caption, which is the whole reason a floating card beats a
 * bare label — it stops describing the fridge and starts describing the drop,
 * naming the day *and the meal* a release right now would plan onto. That's the
 * same job the add button's `dragLabel` does, and it reads the same channel to
 * do it.
 *
 * **The caption is what makes the meal columns usable, not the columns
 * themselves.** This card is full width and sits under the finger, so on a day
 * with nothing planned it covers most of the band it is being held over — the
 * lit column shows around its edges on a taller day and not much on a short
 * one. The line of text on the card is the thing that is always legible, which
 * is why it names the slot rather than leaving it to the highlight underneath.
 *
 * **A day past the keep-until is named, not blocked** (see
 * isPlannedPastKeepUntil): the caption says so in the freshness colours the
 * rows already use, and the drop lands anyway.
 */
export function LeftoverDragCard({
  leftover,
  channel,
}: {
  leftover: Leftover;
  channel: FabIntentChannel;
}) {
  const colors = useColors();
  const { shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // Selected as plain strings and booleans, never as the intent: most pointer
  // samples don't change either, and one that doesn't must cost nothing. See
  // useFabIntentSelector. Split in two rather than one combined string so the
  // slot name can carry its own emphasis — it's the half that changes as a
  // finger crosses meal columns, the day label doesn't.
  const captionPrefix = useFabIntentSelector(channel, intent => {
    if (intent?.kind !== 'day') return null;
    // The use-by warning replaces the meal rather than sitting after it: the
    // caption is one line, and all three would truncate to the part
    // that matters least. Which day it's late for is the point; which meal of
    // that day is not.
    return isPlannedPastKeepUntil(leftover, intent.dayKey)
      ? `Past its use-by on ${intent.dayLabel}`
      : `${intent.dayLabel} `;
  });
  const captionSlot = useFabIntentSelector(channel, intent => {
    if (intent?.kind !== 'day' || isPlannedPastKeepUntil(leftover, intent.dayKey)) return null;
    return slotLabel(intent.slot).toLowerCase();
  });
  const late = useFabIntentSelector(
    channel,
    intent => intent?.kind === 'day' && isPlannedPastKeepUntil(leftover, intent.dayKey),
  );

  return (
    <View style={[styles.dragCard, shadows.fab]}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={1}>{leftover.title}</Text>
        {captionPrefix === null ? (
          <Text style={[styles.meta, statusStyle(leftover, colors)]} numberOfLines={1}>{leftoverStatus(leftover)}</Text>
        ) : (
          <Text style={[styles.meta, late && styles.late]} numberOfLines={1}>
            {captionPrefix}
            {captionSlot != null && <Text style={styles.slotTarget}>{captionSlot}</Text>}
          </Text>
        )}
      </View>
    </View>
  );
}

/**
 * The colour a freshness state reads in.
 *
 * Three levels for four states, on purpose. `fresh` is the ordinary tertiary
 * text colour rather than green — most of the fridge is fine most of the time,
 * and a list of green lines makes the one orange one harder to find, not easier.
 * `soon` and `due` share orange because the words already say which ("Use by
 * tomorrow" / "Use by today"); the alternative was yellow for `soon`, which is
 * `colors.warning` and is a banner fill, not a text colour: it fails on the
 * light theme's white page.
 */
export function freshnessColor(freshness: LeftoverFreshness, colors: Colors): string {
  switch (freshness) {
    case 'over': return colors.redText;
    case 'due':
    case 'soon': return colors.orangeText;
    default: return colors.textTertiary;
  }
}

/**
 * `freshnessColor` as a badge fill under a white count (the Meals pill's
 * badge). Text and fill need different shades of the same hue, see the note on
 * `green` in `Colors`. A fresh fridge is a plain count, so it takes the same
 * `accentFill` every other count badge uses; the grey a caption gets would
 * leave the white number unreadable.
 */
export function freshnessFill(freshness: LeftoverFreshness, colors: Colors): string {
  switch (freshness) {
    case 'over': return colors.redFill;
    case 'due':
    case 'soon': return colors.orangeFill;
    default: return colors.accentFill;
  }
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  // The right inset is a row's less the room around the add button's own glyph,
  // so it ends in line with the chevrons under it.
  places: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: interaction.minTouchTarget,
    paddingLeft: spacing.md,
    paddingRight: spacing.xsm,
  },
  placeFacts: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.smd },
  icon: {
    width: interaction.minTouchTarget,
    height: interaction.minTouchTarget,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Opaque, since the drag's floating copy passes over it.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 60,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    backgroundColor: colors.bg,
  },
  // From the names' own edge to the card's, as the rows of any section card are parted.
  rule: { height: border.hairline, marginLeft: spacing.md, backgroundColor: colors.separator },
  // The row a drag picked up. It stays in place and stays legible — the
  // container isn't going anywhere, the copy on the finger is.
  rowLifted: {
    opacity: 0.4,
  },
  moreRow: { minHeight: interaction.minTouchTarget },
  // The floating copy: a raised card, since it is the one thing here that is off
  // the page. The screen insets it from the card by `xs`, which this padding makes up, so its
  // words start over the row's own.
  dragCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.smd,
    flexDirection: 'row',
  },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { ...rowTitle(colors) },
  meta: { ...rowMeta(colors) },
  strong: { fontWeight: fontWeight.semibold },
  late: { color: colors.redText, fontWeight: fontWeight.semibold },
  slotTarget: { color: colors.accentText, fontWeight: fontWeight.semibold },
});
