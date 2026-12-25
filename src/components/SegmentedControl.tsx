import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, View, Text, TouchableOpacity, StyleSheet, type LayoutChangeEvent } from 'react-native';
import { NamedIcon } from './CoinIcon';
import { useColors, useTheme } from '../theme/ThemeContext';
import { animation, font, fontWeight, iconSize, interaction, radius, spacing, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { useReduceMotion } from '../utils/useReduceMotion';
import { segmentRows } from '../utils/segmentColumns';
import { segmentLayout, type SegmentRow } from '../utils/segmentLayout';

export interface SegmentOption<T> {
  value: T;
  label: string;
  /** Icon name (Ionicons, or a drawn one `NamedIcon` knows), for the option sets that carry one. */
  icon?: string;
  /**
   * A colour swatch before the label, on *every* segment rather than only the
   * chosen one — priority, whose colour is information (it's the same dot the
   * task row shows) and not decoration. Filling the selected segment with it
   * instead was the old pill treatment, and it says the colour only once you've
   * already picked: you could never see that Urgent is red without choosing it.
   */
  dot?: string;
  /**
   * Drawn in place of the label, for a set whose options are pictures (the
   * mood faces). `label` is then only the fallback spoken name, so give it an
   * `accessibilityLabel` or a readable `label`.
   */
  node?: (selected: boolean) => React.ReactNode;
  /** Spoken label, when the visible one is too terse to read aloud ("2nd"). */
  accessibilityLabel?: string;
  /**
   * Dimmed and unpressable. For an option that exists but isn't available yet
   * — the chain editor's "On the next repeat" with no repeat set. Shown rather
   * than dropped, so the choice, and what unlocks it, stay visible.
   */
  disabled?: boolean;
}

interface Props<T> {
  options: SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /**
   * Lay the segments out as this many equal-width columns instead of one row.
   * For a set that is always better as a grid: twelve months, or four options
   * where one of them is "Same day as due date".
   *
   * Not needed only to keep a label from being cut: the control sees to that by
   * itself (`segmentLayout`), here as well, since a grid set by hand at one text
   * size cuts its labels at a larger one. Wrapping *ragged* (each segment its
   * natural width, the line ending where it ends) is still what neither does —
   * that's a row of pills again, just inside a box.
   *
   * The rows are built by `segmentRows`, not by wrapping one flex line; see
   * that module for why a percentage-width cell can't make this grid.
   */
  columns?: number;
  /** Names the group for screen readers: "Repeats". */
  label?: string;
  /**
   * Which surface the track sits on. `card` (the default) is inside a
   * `bgSecondary` card or sheet, where `bgTertiary` reads as a step down.
   * `page` is straight onto `colors.bg`, where in the light theme those two are
   * a shade apart and the track all but disappears — the reason this control
   * used to be unusable outside a card. Same distinction `InlineAction` and
   * `PillGroup` already draw, and it only changes the light theme: on either
   * dark palette `bgTertiary` stands off the page perfectly well.
   */
  surface?: 'page' | 'card';
  /**
   * Makes the chosen segment tappable again to clear the choice. For a control
   * whose "nothing picked" state is real (the macro presets open with none
   * chosen and a lit one reads as waiting to be applied). Omitted, a tap on the
   * chosen segment does nothing, as before.
   */
  onDeselect?: () => void;
}

/**
 * Pick exactly one of a small, closed set — the task's kind, the repeat type,
 * the end mode, priority.
 *
 * The distinction it draws is the one the app kept losing: **a closed
 * single-choice set is one control, and an open or multi-select set is many.**
 * Rendered as free-width pills, four options read as four objects, so an
 * editor holding four such rows reads as sixteen things to consider rather
 * than four questions to answer — which is what made these sheets hard to
 * scan. A bounded track with equal segments reads as one field whatever it
 * contains.
 *
 * So: reach for this whenever the options are fixed and exactly one is chosen.
 * Keep pills (or `PillGroup`) for the other two jobs — a set the user builds
 * themselves (tags, categories, aisles), and a set where several can be on at
 * once (weekdays, time-of-day segments). Those genuinely are many objects, and
 * a weekday row sitting next to one of these should look different from it.
 *
 * The selected segment is *raised* rather than filled with the accent: a row of
 * these otherwise puts a saturated blue blob at a random horizontal position in
 * every row, which is most of the noise. Elevation survives grayscale
 * accessibility mode as well as a border does, and it leaves the accent to mean
 * "you can change this" the way it does everywhere else.
 *
 * Six things the #1497 sweep, #1786 and #2135 looked at and deliberately left
 * as pills. They're here so the next one doesn't have to re-derive them:
 *
 * - **Effort.** Eight options, each a name over a duration ("M" / "~1-2hr"),
 *   plus a Custom that opens a number pad. A segment is one line of text by
 *   construction, and a 4×2 grid of two-line cells is the pill grid it would
 *   have replaced. It stays pills.
 * - **A row of *presets* beside a free input** — quick add's timer minutes, the
 *   link-app shortcuts above a URL field. The set on screen isn't the set of
 *   possible values, so no segment can be the current one; a preset is a
 *   shortcut, and shortcuts are objects.
 * - **A filter over a list** (the meal-type row in `SuggestMealsSheet`). It
 *   narrows what's on screen rather than setting a value on anything, "All" is a
 *   reset and not a value, and which options exist depends on the user's data.
 *   The app's other filter rows are pills; one track among them would be the
 *   drift, not the fix.
 * - **A unit beside a `CountStepper`** (the nudge cadence's Days/Weeks/Months).
 *   It has a state no track can show — *no* unit lit, which is how "Never"
 *   reads — and it sits inline next to the stepper rather than owning a row.
 * - **`RecipeScaleChips`'s factor row** (½ · 1 · 1½ · 2 · 3). It assumed a
 *   card or sheet surface until #1669 added `surface="page"`, and #1786
 *   mocked the conversion once that blocker was gone. The pairing with its
 *   `CountStepper` reads fine either way; what doesn't survive is the accent
 *   fill. A selected chip currently takes the same accent tint a scaled
 *   ingredient quantity does elsewhere on the same screen (see Unit
 *   conversion's `≈` note in CLAUDE.md) — chip and quantities visibly agree
 *   that the recipe is being read scaled. This track's *raised*, not
 *   accent-filled, selection would look identical at 1× and at 3×, breaking
 *   that echo for the one control in the app where "not the recipe's own
 *   number" is the entire point of the row. Stays pills.
 * - **`CategoryMarkSheet`'s group tabs** (People · Nature · Food · Activity ·
 *   Places · Objects · Symbols). Seven options, and they are *icon-only on
 *   purpose*: labelled tabs ran off the right edge and buried Objects and
 *   Symbols, the two groups a category is most often named from. This control
 *   always renders its label `Text`, so converting re-creates that exact bug —
 *   and `columns={4}` trades it for a two-row block with a ragged gap where a
 *   one-line row of glyphs is the denser, better read. Its selected state is
 *   also a *border*, not a raised surface, and the comment on `tabActive` says
 *   why: with no text or weight to fall back on, the border is the only cue
 *   that survives grayscale accessibility mode flattening `accentSubtle`
 *   against `bgTertiary`. Both would have to change here first. Stays pills.
 *
 * It assumed a card or sheet surface until #1669: `bgTertiary` against a light
 * theme's `bg` is nearly invisible, which is what kept it out of the one place
 * a lens switch belongs — straight under a screen's header. `surface="page"`
 * is that fix.
 *
 * **The raised surface is one thumb that slides**, not a style each segment
 * switches on. Restyling the newly chosen segment made the highlight jump; one
 * object travelling on the snappy spring reads as the same thing moving, the
 * way the iOS control does. The thumb sits behind the segments, absolutely
 * placed at the chosen one's measured frame (row offset added in grid mode,
 * so it travels in two dimensions there). Until it has a frame to go to, the
 * chosen segment raises itself as it used to, so the first frame can't show
 * nothing chosen. Reduce Motion moves it without the slide.
 *
 * **No label is cut short.** Segments are equal while every label fits one; past
 * that the row is shared out by label, and past that it becomes two rows or more
 * (`segmentLayout`). Equal segments cut "Bodyweight" at the normal text size and
 * a good share of the app's sets at a larger one. The labels are measured by a
 * copy nobody sees, because a label that is already cut reports the width it was
 * cut to.
 */
export function SegmentedControl<T extends string | number | boolean | null>({
  options, value, onChange, columns, label, surface = 'card', onDeselect,
}: Props<T>) {
  const colors = useColors();
  const { isDark, shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark, surface), [colors, isDark, surface]);
  const reduceMotion = useReduceMotion();

  // ==== whole labels ====
  // Null while equal segments (or the grid `columns` asks for) hold every label.
  const [fitted, setFitted] = useState<SegmentRow[] | null>(null);
  // Rows worked out for another set of options have nothing to say about this one.
  const rows = fitted && fitted.reduce((n, row) => n + row.indexes.length, 0) === options.length ? fitted : null;
  const stacked = rows ? rows.length > 1 : !!columns;
  // A picture has no label to cut, and a lone option has the whole track.
  const measured = options.length > 1 && !options.some(o => o.node);
  const trackRef = useRef<View>(null);
  const rulerRef = useRef<View>(null);
  const labelRefs = useRef(new Map<number, Text>());
  const inner = useRef(0);
  const labelWidths = useRef(new Map<number, number>());

  const refit = () => {
    if (!options.every((_, i) => labelWidths.current.has(i))) return;
    const widths = options.map((o, i) => segmentWidth(labelWidths.current.get(i)!, o));
    const next = segmentLayout(widths, inner.current, spacing.xxs, columns);
    setFitted(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  };

  // Read before the first frame is drawn, so a set that needs two rows opens on them.
  // The layout callbacks below keep it right after: a turned phone, a new text size.
  const labels = options.map(o => o.label).join('\n');
  useLayoutEffect(() => {
    const track = trackRef.current;
    labelWidths.current.clear();
    if (!measured || !track) {
      setFitted(null);
      return;
    }
    // `measureLayout` and not `measure`, which counts a sheet's opening scale.
    rulerRef.current?.measureLayout(track, (_x, _y, width) => { inner.current = width; refit(); }, () => {});
    options.forEach((_, i) => {
      labelRefs.current.get(i)?.measureLayout(track, (_x, _y, width) => {
        labelWidths.current.set(i, width);
        refit();
      }, () => {});
    });
    // The labels are all of `options` this reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [labels, measured, columns]);

  // ==== the sliding thumb ====
  // Frames are measured, never computed: segments are flex: 1, so where one
  // sits depends on the track's width, and a grid's rows each have an offset.
  const frames = useRef(new Map<string, { x: number; y: number; width: number; height: number; row: number }>());
  const rowOffsets = useRef(new Map<number, { x: number; y: number }>());
  const thumbX = useRef(new Animated.Value(0)).current;
  const thumbY = useRef(new Animated.Value(0)).current;
  const thumbOpacity = useRef(new Animated.Value(0)).current;
  const [thumbSize, setThumbSize] = useState<{ width: number; height: number } | null>(null);
  // Whether the thumb is showing; a frame it has never been to is a jump, not a slide.
  const shownRef = useRef(false);

  const frameOf = (key: string) => {
    const f = frames.current.get(key);
    if (!f) return null;
    const offset = stacked ? rowOffsets.current.get(f.row) : { x: 0, y: 0 };
    if (!offset) return null;
    return { x: offset.x + f.x, y: offset.y + f.y, width: f.width, height: f.height };
  };

  const placeThumb = (slide: boolean) => {
    const target = frameOf(String(value));
    if (!target) {
      // Nothing chosen (a control that can be cleared), or not measured yet.
      if (shownRef.current && !options.some(o => o.value === value)) {
        shownRef.current = false;
        Animated.timing(thumbOpacity, { toValue: 0, duration: animation.duration.fast, useNativeDriver: true }).start();
      }
      return;
    }
    setThumbSize(prev => (prev && prev.width === target.width && prev.height === target.height
      ? prev
      : { width: target.width, height: target.height }));
    thumbX.stopAnimation();
    thumbY.stopAnimation();
    if (!slide || !shownRef.current || reduceMotion) {
      thumbX.setValue(target.x);
      thumbY.setValue(target.y);
      if (!shownRef.current) {
        shownRef.current = true;
        thumbOpacity.setValue(1);
      }
      return;
    }
    Animated.parallel([
      Animated.spring(thumbX, { toValue: target.x, ...animation.spring.snappy, useNativeDriver: true }),
      Animated.spring(thumbY, { toValue: target.y, ...animation.spring.snappy, useNativeDriver: true }),
    ]).start();
  };

  useEffect(() => {
    placeThumb(true);
    // Only a change of choice slides; a re-layout re-places at once (below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const onSegmentLayout = (key: string, row: number) => (e: LayoutChangeEvent) => {
    const l = e.nativeEvent?.layout;
    if (!l) return;
    frames.current.set(key, { x: l.x, y: l.y, width: l.width, height: l.height, row });
    if (key === String(value)) placeThumb(false);
  };
  const onRowLayout = (row: number) => (e: LayoutChangeEvent) => {
    const l = e.nativeEvent?.layout;
    if (!l) return;
    rowOffsets.current.set(row, { x: l.x, y: l.y });
    const chosen = frames.current.get(String(value));
    if (chosen?.row === row) placeThumb(false);
  };
  const thumbReady = thumbSize !== null;

  const renderSegment = (opt: SegmentOption<T>, row = 0, basis?: number, alone = false) => {
    const selected = opt.value === value;
    const key = String(opt.value);
    return (
      <TouchableOpacity
        key={key}
        onLayout={onSegmentLayout(key, row)}
        style={[
          styles.segment,
          basis !== undefined && { flexBasis: basis },
          // Raised by the thumb once it's placed; by itself until then.
          selected && !thumbReady && [styles.segmentSelected, shadows.card],
          opt.disabled && styles.segmentDisabled,
        ]}
        onPress={() => {
          if (selected) {
            onDeselect?.();
            return;
          }
          haptics.tap();
          onChange(opt.value);
        }}
        disabled={opt.disabled}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="radio"
        accessibilityState={{ selected, disabled: opt.disabled }}
        accessibilityLabel={opt.accessibilityLabel ?? opt.label}
      >
        {!!opt.icon && (
          <NamedIcon
            name={opt.icon}
            size={iconSize.sm}
            color={selected ? colors.text : colors.textSecondary}
          />
        )}
        {!!opt.dot && <View style={[styles.dot, { backgroundColor: opt.dot }]} />}
        {opt.node ? opt.node(selected) : (
          <Text
            style={[styles.segmentText, selected && styles.segmentTextSelected]}
            // On a row of its own it has all the room there is, so it wraps.
            numberOfLines={alone ? undefined : 1}
          >
            {opt.label}
          </Text>
        )}
      </TouchableOpacity>
    );
  };

  return (
    <View
      ref={trackRef}
      style={[styles.track, stacked && styles.trackGrid]}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      {measured && (
        <View
          ref={rulerRef}
          style={styles.ruler}
          pointerEvents="none"
          collapsable={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          onLayout={e => {
            inner.current = e.nativeEvent.layout.width;
            refit();
          }}
        >
          {options.map((o, i) => (
            <Text
              key={i}
              ref={node => {
                if (node) labelRefs.current.set(i, node);
                else labelRefs.current.delete(i);
              }}
              style={[styles.segmentText, styles.segmentTextSelected, styles.rulerLabel]}
              numberOfLines={1}
              onLayout={e => {
                labelWidths.current.set(i, e.nativeEvent.layout.width);
                refit();
              }}
            >
              {o.label}
            </Text>
          ))}
        </View>
      )}
      {thumbReady && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.thumb,
            styles.segmentSelected,
            shadows.card,
            {
              width: thumbSize.width,
              height: thumbSize.height,
              opacity: thumbOpacity,
              transform: [{ translateX: thumbX }, { translateY: thumbY }],
            },
          ]}
        />
      )}
      {rows
        ? rows.length === 1
          ? options.map((opt, i) => renderSegment(opt, 0, rows[0].basis?.[i]))
          : rows.map((row, i) => (
            // Keyed by what is on it, so a regrouped row measures its segments afresh.
            <View key={row.indexes.join()} style={styles.row} onLayout={onRowLayout(i)}>
              {row.indexes.map((at, j) => renderSegment(options[at], i, row.basis?.[j], row.indexes.length === 1))}
            </View>
          ))
        : columns
        ? segmentRows(options, columns).map((row, i) => (
            <View key={i} style={styles.row} onLayout={onRowLayout(i)}>
              {row.map((opt, j) => (
                opt ? renderSegment(opt, i) : <View key={`gap-${j}`} style={styles.segment} />
              ))}
            </View>
          ))
        : options.map(opt => renderSegment(opt))}
    </View>
  );
}

/** Between a segment's icon or dot and its label. */
const SEGMENT_GAP = spacing.xs + 2;
const DOT_SIZE = 8;

/** The least a segment can be with its label whole. The one over is for a width rounded down. */
function segmentWidth<T>(label: number, option: SegmentOption<T>): number {
  return label + spacing.xs * 2 + 1
    + (option.icon ? iconSize.sm + SEGMENT_GAP : 0)
    + (option.dot ? DOT_SIZE + SEGMENT_GAP : 0);
}

/**
 * The track's gray. On a light page it steps *down* rather than up: nothing sits above
 * `bgSecondary` in that palette, so a lighter track would leave the raised segment with
 * no surface of its own to be raised onto. On the gray page of a card screen
 * (`pageColors`) `bgSunken` is the card's white, the raised segment's own color, so the
 * track is the gray that palette keeps for one.
 */
function trackColor(colors: Colors, isDark: boolean, surface: 'page' | 'card'): string {
  if (isDark || surface === 'card' || colors.bgSunken === colors.bgSecondary) return colors.bgTertiary;
  return colors.bgSunken;
}

const makeStyles = (colors: Colors, isDark: boolean, surface: 'page' | 'card') => StyleSheet.create({
  track: {
    flexDirection: 'row',
    backgroundColor: trackColor(colors, isDark, surface),
    borderRadius: radius.md,
    padding: spacing.xxs,
    gap: spacing.xxs,
  },
  // In grid mode the track stacks its rows; each row lays its own cells out.
  trackGrid: { flexDirection: 'column' },
  row: { flexDirection: 'row', gap: spacing.xxs },
  // As wide as the segments' own space, and of no height, so it changes nothing.
  ruler: {
    position: 'absolute', left: spacing.xxs, right: spacing.xxs, top: 0, height: 0,
    overflow: 'hidden', opacity: 0,
  },
  // Out of the flow, so each is as wide as its own words.
  rulerLabel: { position: 'absolute', left: 0, top: 0 },
  segment: {
    flex: 1,
    // Not `minTouchTarget`: a segment is wide, and a stack of 44pt tracks turns
    // an editor into a scroll. 32 + the track's 2pt padding is `pillHeight`,
    // so a track and the weekday circles beside it are the same height.
    minHeight: interaction.pillHeight - 4,
    minWidth: 0,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: SEGMENT_GAP,
    paddingHorizontal: spacing.xs,
    borderRadius: radius.sm,
  },
  /**
   * Raised, not accent-filled. In light the card colour reads as lifted off
   * the track; in dark that's the *page* colour and would read as a hole, so
   * it takes the one surface above `bgTertiary` instead.
   */
  segmentSelected: {
    backgroundColor: isDark ? colors.bgQuaternary : colors.bgSecondary,
  },
  segmentDisabled: { opacity: 0.4 },
  thumb: { position: 'absolute', left: 0, top: 0, borderRadius: radius.sm },
  dot: { width: DOT_SIZE, height: DOT_SIZE, borderRadius: DOT_SIZE / 2 },
  segmentText: {
    color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium,
    flexShrink: 1, textAlign: 'center',
  },
  segmentTextSelected: { color: colors.text, fontWeight: fontWeight.semibold },
});
