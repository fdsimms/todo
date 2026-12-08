import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { ContextRow } from '../types';
import { useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, lineHeight, fontWeight, border, iconSize, interaction, checkboxRadius, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { calendarCountText } from '../utils/mergeCalendarEvents';
import { SpotlightScrim } from './SpotlightOverlay';
import type { CardPosition } from '../utils/contextCards';
import { CheckPop } from './CheckPop';
import { PressableScale } from './PressableScale';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  row: ContextRow;
  /**
   * Opens the day's events or the meal plan. Omit for a row with nowhere to
   * go.
   */
  onPress?: () => void;
  /**
   * Marks the meal cooked. Meal rows only — an event is EventKit's row and this
   * app only reads it, so there is nothing here to tick. Omit and the glyph goes
   * back to being a plain glyph.
   */
  onMarkCooked?: () => void;
  /**
   * Set on a readout (a calendar event) that sits in a run
   * of them: the run is drawn as one card, with this row's corners and hairline
   * taken from where it falls in it. Omit for a meal or a moved event, which
   * stay their own cards (see `contextCards.ts`).
   */
  cardPosition?: CardPosition;
  /**
   * Opens directions to an event's location. Set only for an event row that has
   * one; it is its own button beside the row's press target, not part of it.
   */
  onDirections?: () => void;
  /** Opens the event's video call. Set only for an event that has one. */
  onJoinCall?: () => void;
}

/**
 * A row on Today that isn't a task — a calendar event, or a meal with no meal
 * task behind it (#1571).
 *
 * **It is styled as an ordinary task row, and the glyph is the only tell.**
 * Card surface, card margins, card shadow, `TaskItem`'s own paddings, a
 * full-strength title, and the caption carried as a meta chip under it exactly
 * where a task reports its category or its time. The one substitution is at the
 * leading edge: the checkbox is replaced, in the same 24pt column, by the
 * glyph of whichever source the row came from.
 *
 * This reverses the original treatment, which was deliberately card-less on the
 * grounds that a glance should separate what you can act on from what's merely
 * true about the day. In use that isn't what it did: a run of bare rows between
 * inset cards reads as a *different list* wedged into this one, and the seam is
 * loudest in exactly the section that has most of them (Meals). Blending in
 * costs the at-a-glance distinction and buys back one list.
 *
 * **A meal's glyph is a button, and it's drawn as one** — the fork and knife
 * sits inside a rounded box borrowed from the checkbox (`checkboxRadius`,
 * `border.md`, `controlBorder`; see GLYPH_BOX_SIZE for the one number that
 * differs) in the column the checkbox would have used. An event's does not, and
 * that split is the rule: the leading control says whether the row is yours to
 * finish.
 * The row used to state flatly that nothing here was actionable, which was true
 * of an event and never really true of a meal — a leftover or a takeaway
 * planned for tonight is a thing you do, and the only place to tick it off was
 * the Meal plan screen. A bare glyph is not something anyone taps, so the
 * border is what makes the capability findable rather than a secret.
 *
 * Two things that predate this and still hold:
 *
 * - **The icon sits *in* the checkbox column rather than beside it** (hence the
 *   left margin matching a card's own), so every title on the screen starts at
 *   the same x. Getting that wrong is what made the first mock read as two
 *   lists interleaved — and it matters more now, not less, since the card no
 *   longer signals which kind of row this is.
 * - **It carries no `SelectionDot`**, which is what makes it inert during a
 *   bulk edit: that control's design is that every *eligible* row grows an
 *   empty ring the moment selection starts, so a row without one is already
 *   saying it isn't part of this. Nothing else had to learn about these rows —
 *   `useTaskSelection` is keyed by task id, and `PaintSelection`'s registry
 *   only ever holds rows that registered themselves. A tickable glyph doesn't
 *   change that: ticking one meal is not being selected for a bulk edit, and
 *   Today's bulk bar acts on tasks.
 *
 * **A run of readouts is one card, though** (`cardPosition`): events are drawn
 * as a single card with hairlines between them, the same width as a task card,
 * so a day's calendar reads as one block rather than as N things to do. Only rows with no action join (`contextCards.ts` holds that
 * line); a meal's tick and a moved event's offer stay on their own cards.
 *
 * The card is a plain `View` with **two touchables side by side** rather than
 * one wrapping the other, copied from `TaskItem` for its reason as much as its
 * look: a `TouchableOpacity` is `accessible` by default, so a nested button is
 * swallowed into the parent's label and VoiceOver never offers it. The leading
 * gutter belongs to the glyph (its `hitSlop` reaches the card edge) and the
 * content drops its own left slop so it can't win that back — later sibling,
 * so hit-testing reaches it first.
 *
 * The one alternative still rejected is a **quiet card** — card surface at
 * reduced opacity, or on a dimmer background. That reads as a disabled or
 * already-completed task, which is a worse thing to be mistaken for than a
 * plain one. If these need to recede again, it isn't by half-drawing the card.
 */
export function DayContextRow({ row, onPress, onMarkCooked, cardPosition, onDirections, onJoinCall }: Props) {
  const { colors, shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // A cooked meal leaves Today, and it used to leave on the tap itself, so the
  // box never showed a check at all. It now checks (the same pop a task's
  // circle gives) and hands off a beat later, once the check has been seen.
  // A row unmounted inside that beat (a tab switch, the list changing) still
  // counts the tap: the cleanup sends it on the way out.
  const [marked, setMarked] = useState(false);
  const pendingMark = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onMarkRef = useRef(onMarkCooked);
  onMarkRef.current = onMarkCooked;
  useEffect(() => () => {
    if (pendingMark.current === null) return;
    clearTimeout(pendingMark.current);
    pendingMark.current = null;
    onMarkRef.current?.();
  }, []);
  const markCooked = () => {
    if (marked) return;
    haptics.success();
    setMarked(true);
    pendingMark.current = setTimeout(() => {
      pendingMark.current = null;
      onMarkRef.current?.();
    }, MARK_COOKED_BEAT_MS);
  };

  // Two sources, each with a glyph fixed per kind. Health's readings are not
  // drawn here: they live in the Biostats widget (`BiostatsWidget`).
  //
  // Meal is the fall-through arm because it was here first, and that is worth
  // knowing before adding another kind: a new one added without an arm
  // silently draws cutlery.
  const glyphName = row.kind === 'event' ? 'calendar-outline' : 'restaurant-outline';

  const leading = onMarkCooked ? (
    <HoverTouchable
      style={styles.slot}
      onPress={markCooked}
      disabled={marked}
      activeOpacity={interaction.activeOpacity}
      hitSlop={{ top: 12, bottom: 12, left: spacing.md, right: 12 }}
      accessibilityRole="button"
      accessibilityLabel={`Mark ${row.title} cooked`}
    >
      <View>
        <CheckPop checked={marked} style={styles.glyphBox} checkedStyle={styles.glyphBoxDone} popScale={1.35}>
          <Ionicons name="checkmark" size={GLYPH_SIZE} color={colors.onDone} />
        </CheckPop>
        {!marked && (
          <View pointerEvents="none" style={styles.glyphOver}>
            <Ionicons name={glyphName} size={GLYPH_SIZE} color={colors.textSecondary} />
          </View>
        )}
      </View>
    </HoverTouchable>
  ) : (
    <View style={styles.slot}>
      <Ionicons name={glyphName} size={iconSize.sm} color={colors.textTertiary} />
    </View>
  );

  const hasMeta = row.caption !== '' || !!row.calendarTag || !!row.calendarCount || !!row.movedNote;
  const a11yLabel = [row.title, row.caption, row.calendarCount ? calendarCountText(row.calendarCount) : '', row.movedNote].filter(Boolean).join(', ');

  const body = (
    <>
      <Text style={[styles.title, row.now && styles.titleNow]} numberOfLines={1}>
        {row.title}
      </Text>
      {/* One meta chip, shaped like TaskItem's. Every caption these rows can
          carry says *when* — "4:15 PM", "All day", "Now", "Lunch", "Use by
          today" — so one clock covers all of them, and it's the glyph the
          row's own time-ish meta would use if it were a task. */}
      {hasMeta && (
      <View style={styles.metaRow}>
        {row.caption !== '' && (
        <View style={styles.metaChip}>
          <Ionicons
            name="time-outline"
            size={iconSize.xs}
            color={row.now ? colors.accent : colors.textTertiary}
          />
          <Text style={[styles.caption, row.now && styles.captionNow]} numberOfLines={1}>
            {row.caption}
          </Text>
        </View>
        )}
        {/* Which calendar this came from — only ever set when reading more than
            one, see ContextRow.calendarTag. Same dot-plus-label chip shape
            LogbookFilterSheet's category filter already uses. */}
        {row.calendarTag && (
          <View style={styles.metaChip}>
            <View style={[styles.calendarDot, { backgroundColor: row.calendarTag.color }]} />
            <Text style={[styles.caption, styles.captionShrink]} numberOfLines={1}>
              {row.calendarTag.name}
            </Text>
          </View>
        )}
        {/* The same event on several calendars (mergeCalendarEvents.ts): one row, so it says
            how many rather than naming whichever copy stands for them. */}
        {row.calendarCount ? (
          <View style={styles.metaChip}>
            <Ionicons name="calendar-outline" size={iconSize.xs} color={colors.textTertiary} />
            <Text style={[styles.caption, styles.captionShrink]} numberOfLines={1}>
              {calendarCountText(row.calendarCount)}
            </Text>
          </View>
        ) : null}
        {/* An event that moved with tasks planned around it. Tapping the row
            opens the events sheet, where the offer to move them is. */}
        {row.movedNote && (
          <View style={styles.metaChip}>
            <Ionicons name="swap-horizontal-outline" size={iconSize.xs} color={colors.accent} />
            <Text style={[styles.caption, styles.captionNow, styles.captionShrink]} numberOfLines={1}>
              {row.movedNote}
            </Text>
          </View>
        )}
      </View>
      )}
      {/* Where the event is, and how long it takes to get there when the
          Leave-by estimates are on. Its own line so a long address can't
          crowd the time and calendar chips out of the line above. */}
      {row.location && (
        <View style={styles.metaRow}>
          <View style={styles.metaChip}>
            <Ionicons name="location-outline" size={iconSize.xs} color={colors.textTertiary} />
            <Text style={[styles.caption, styles.captionShrink]} numberOfLines={1}>{row.location}</Text>
          </View>
          {row.travelNote ? (
            <Text style={[styles.caption, styles.travelNote]} numberOfLines={1}>{row.travelNote}</Text>
          ) : null}
        </View>
      )}
    </>
  );

  // Corners and margins for a row inside a joined card. The ends keep the
  // single row's rounding and the half-step margin; everything between is
  // square and butted against its neighbours.
  const roundTop = cardPosition === undefined || cardPosition === 'single' || cardPosition === 'first';
  const roundBottom = cardPosition === undefined || cardPosition === 'single' || cardPosition === 'last';
  const joinedShape = cardPosition === undefined || cardPosition === 'single' ? null : {
    marginTop: roundTop ? spacing.xxs : 0,
    marginBottom: roundBottom ? spacing.xxs : 0,
    borderTopLeftRadius: roundTop ? radius.md : 0,
    borderTopRightRadius: roundTop ? radius.md : 0,
    borderBottomLeftRadius: roundBottom ? radius.md : 0,
    borderBottomRightRadius: roundBottom ? radius.md : 0,
  };
  const clipShape = joinedShape && {
    borderTopLeftRadius: joinedShape.borderTopLeftRadius,
    borderTopRightRadius: joinedShape.borderTopRightRadius,
    borderBottomLeftRadius: joinedShape.borderBottomLeftRadius,
    borderBottomRightRadius: joinedShape.borderBottomRightRadius,
  };
  const separated = cardPosition === 'middle' || cardPosition === 'last';

  // A blank event row held while the calendar read is under way on a cold
  // launch (ContextRow.placeholder). Built from the same Text lines a real
  // event row draws, with the text made invisible and a bar laid in each, so
  // the space it holds is the row's own height at any text size.
  if (row.placeholder) {
    return (
      <View
        style={[styles.card, joinedShape, shadows.card]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <View style={[styles.clip, clipShape]}>
          <View style={[styles.row, separated && styles.rowSeparated]}>
            <View style={styles.slot}>
              <View style={styles.placeholderGlyph} />
            </View>
            <View style={styles.content}>
              <View>
                <Text style={[styles.title, styles.placeholderText]}> </Text>
                <View style={[styles.placeholderBar, styles.placeholderTitleBar]} />
              </View>
              <View>
                <Text style={[styles.caption, styles.placeholderText]}> </Text>
                <View style={[styles.placeholderBar, styles.placeholderCaptionBar]} />
              </View>
              {/* The location line a real row draws under its time, for a row
                  that had one, so this holds the same height. */}
              {row.placeholder.withLocation && (
                <View>
                  <Text style={[styles.caption, styles.placeholderText]}> </Text>
                  <View style={[styles.placeholderBar, styles.placeholderLocationBar]} />
                </View>
              )}
            </View>
          </View>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.card, joinedShape, shadows.card]}>
      {/* Separate from `card`: overflow hidden there would clip the card
          shadow on iOS (same split TaskItem's itemWrapper/cardClip make). */}
      <View style={[styles.clip, clipShape]}>
        <View style={[styles.row, separated && styles.rowSeparated]}>
          {leading}
          {onPress ? (
            <TouchableOpacity
              style={styles.content}
              onPress={() => { haptics.tap(); onPress(); }}
              activeOpacity={interaction.activeOpacity}
              // TaskItem.content's slop, and deliberately 0 on the left for its
              // reason — that gap is the glyph's.
              hitSlop={{ top: 14, bottom: 14, left: 0, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel={a11yLabel}
              accessibilityHint={
                row.kind === 'event' ? "Opens the day’s events" : 'Opens Meal plan'
              }
            >
              {body}
            </TouchableOpacity>
          ) : (
            <View style={styles.content} accessible accessibilityLabel={a11yLabel}>
              {body}
            </View>
          )}
          {/* The next event's countdown, on that one row only. */}
          {row.startsIn ? (
            <Text style={styles.startsIn} numberOfLines={1}>{row.startsIn}</Text>
          ) : null}
          {(onJoinCall || onDirections) && (
            // Its own group so the icons sit further from the text and from
            // each other than the row's 8pt gap, which read as cramped.
            <View style={styles.actions}>
              {onJoinCall && (
                <PressableScale
                  onPress={onJoinCall}
                  hitSlop={10}
                  accessibilityLabel={`Join the call for ${row.title}`}
                >
                  <Ionicons name="videocam-outline" size={iconSize.md} color={colors.accent} />
                </PressableScale>
              )}
              {onDirections && (
                <PressableScale
                  onPress={onDirections}
                  hitSlop={10}
                  accessibilityLabel={`Get directions to ${row.location ?? row.title}`}
                >
                  <Ionicons name="navigate-outline" size={iconSize.md} color={colors.accent} />
                </PressableScale>
              )}
            </View>
          )}
        </View>
        {/* Same scrim TaskItem draws over itself while another row is
            spotlighted (focus session, expanded row). This row never
            expands, so unlike TaskItem it has no isSpotlighted case to
            skip. */}
        <SpotlightScrim />
      </View>
    </View>
  );
}

/**
 * The tickable glyph's box, and the glyph inside it.
 *
 * 22 rather than TaskItem's 20, and the glyph well under `iconSize.sm`: a
 * checkbox is empty, and `restaurant-outline` is a detailed glyph that closes
 * up against a border it's within 2pt of — at 20/16 the fork and knife is a
 * smudge. 22 is the largest box the 24pt column takes and still reads as the
 * checkbox's sibling rather than as something louder than the tasks around it;
 * 13 is what leaves even clearance inside it. Both are literals for the reason
 * TaskItem's own in-box glyphs are (12pt checkmark in a 20pt circle) — a size
 * chosen against one specific box isn't a scale step.
 */
const GLYPH_BOX_SIZE = 22;
const GLYPH_SIZE = 13;
/** How long a cooked meal's check shows before the row leaves: the pop, then a beat. */
const MARK_COOKED_BEAT_MS = 420;

// Every number below is TaskItem's, and that's the point — they're duplicated
// rather than exported because this row is *shaped like* a task rather than
// built from one, and a shared style object would be the first step towards
// giving it the rest of TaskItem's behaviour.
const makeStyles = (colors: Colors) => StyleSheet.create({
  // TaskItem.itemWrapper. No cardClip counterpart: nothing here slides sideways
  // over a swipe panel, so there is nothing to clip and the radius can sit on
  // the card itself.
  card: {
    marginHorizontal: spacing.md,
    marginVertical: spacing.xxs,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
  },
  // TaskItem.cardClip — rounds the scrim to the card's corners without
  // clipping the shadow drawn on `card` itself.
  clip: {
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  // TaskItem.row.
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 10,
    paddingRight: spacing.md,
  },
  // The hairline between two rows of a joined card.
  rowSeparated: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginLeft: spacing.xs,
  },
  startsIn: {
    color: colors.accentText,
    fontSize: font.xs,
    lineHeight: lineHeight.xs,
    fontWeight: fontWeight.semibold,
  },
  // Matches a task row's checkbox column exactly — spacing.md of card padding
  // plus the 24pt box — so every title on the list starts at the same x. This
  // is now the only thing telling these rows apart from their neighbours, so
  // it's also the only place the difference is allowed to show.
  slot: {
    width: 24,
    marginLeft: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // TaskItem.circle, minus the states a checkbox has and this doesn't: there is
  // no half-done meal, and a cooked one leaves the list rather than filling in.
  glyphBox: {
    width: GLYPH_BOX_SIZE,
    height: GLYPH_BOX_SIZE,
    borderRadius: checkboxRadius(GLYPH_BOX_SIZE),
    borderCurve: 'continuous',
    borderWidth: border.md,
    borderColor: colors.controlBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // A tick on the box before a cooked meal leaves (see markCooked).
  glyphBoxDone: {
    backgroundColor: colors.done,
    borderColor: colors.done,
  },
  // The meal glyph, laid over CheckPop's box.
  glyphOver: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    gap: spacing.xxs,
  },
  title: {
    color: colors.text,
    fontSize: font.md,
    lineHeight: lineHeight.md,
    fontWeight: fontWeight.regular,
  },
  // The one emphasis in the treatment, and only while an event is actually
  // running — see ContextRow.now. Weight only: the title is already at full
  // strength now that the row is a card, so the colour has nowhere left to go.
  titleNow: {
    fontWeight: fontWeight.medium,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  calendarDot: {
    width: 6,
    height: 6,
    borderRadius: radius.full,
  },
  caption: {
    color: colors.textTertiary,
    fontSize: font.xs,
    lineHeight: lineHeight.xs,
  },
  // A caption inside a shrinking chip must shrink too, or it paints over the
  // text beside it instead of truncating.
  captionShrink: { flexShrink: 1 },
  // Not shrinkable: the figure matters more than the end of a long address.
  travelNote: { flexShrink: 0 },
  // The placeholder's parts: bgTertiary, the one surface a step brighter than
  // the card, so it reads as space held rather than as content.
  placeholderText: { color: 'transparent' },
  placeholderGlyph: {
    width: 18,
    height: 18,
    borderRadius: 5,
    backgroundColor: colors.bgTertiary,
  },
  placeholderBar: {
    position: 'absolute',
    left: 0,
    top: '25%',
    bottom: '25%',
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
  },
  placeholderTitleBar: { width: '52%' },
  placeholderCaptionBar: { width: '34%' },
  placeholderLocationBar: { width: '44%' },
  captionNow: {
    color: colors.accent,
    fontWeight: fontWeight.medium,
  },
});
