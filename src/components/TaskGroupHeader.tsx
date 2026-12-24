import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Task, TaskGroup } from '../types';
import { RootColors, useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, lineHeight, listRow, iconSize, interaction, type Colors } from '../theme';
import { groupRoster, isRelevantToGroupToday } from '../utils/visibilityUtils';
import { tagColor } from '../utils/tagColor';
import { haptics } from '../utils/haptics';
import { WhenPicker } from './WhenPicker';
import { SpotlightScrim } from './SpotlightOverlay';
import { SwipeableRow } from './SwipeableRow';
import { SwipeActionButtons } from './SwipeActionButtons';
import { AnimatedCollapsible } from './AnimatedCollapsible';
import { StackIcon } from './StackIcon';
import { PinIcon } from './PinIcon';
import { useSheetMount } from '../hooks/useSheetMount';
import { useAfterSheetDismiss } from '../hooks/useAfterSheetDismiss';
import { useProjectStore } from '../store/useProjectStore';
import { AnimatedNumber } from './AnimatedNumber';
import { RotatingChevron } from './RotatingChevron';
import { PointerView, pointerMenuItem, type PointerMenuItem } from './PointerView';
import { runningOnMac } from '../utils/runningOnMac';
import { listCountNote, sectionIsList } from '../utils/listMode';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  group: TaskGroup;
  // Every child regardless of current visibility — drives the "N/M done
  // today" tally (isRelevantToGroupToday), which needs to see completed and
  // not-yet-due children too, not just what's currently rendered below. Raw,
  // so it still carries every tombstone a recurring member has left behind
  // — routed through groupRoster() below before anything counts it, the same
  // as every other reader of a stack's membership.
  allChildren: Task[];
  // Overrides the "N/M" tally with an explicit child list instead of
  // deriving it from allChildren via isRelevantToGroupToday. Needed inside
  // Later Today, where a group's children are deferred and so never
  // currently visible — isRelevantToGroupToday would always read them as not
  // due, and the badge would never appear.
  dueTodayOverride?: Task[];
  // True when the list this header sits in is narrowed by an active
  // priority/effort filter. The tally is deliberately computed from the full
  // roster (see dueTodayOverride above) rather than what's rendered below,
  // so under a filter it can show a "3/8" badge next to two visible child
  // rows — a count that's honest about the stack but not about what's on
  // screen. Rather than pick a set to lie about, the badge and summary just
  // don't render while a filter is narrowing the list underneath them.
  filtered?: boolean;
  /**
   * Whether the tally counts today's work (the default, for Today) or the
   * whole roster passed in `dueTodayOverride`. A project's page passes
   * 'all': its sections are mostly undated work that is never "due today",
   * so the Today tally read as nothing done out of nothing.
   */
  tallyScope?: 'today' | 'all';
  /**
   * What is actually drawn under this header, when a caller can't take that
   * from `group.collapsed` alone (a drag folds the body without touching the
   * stored flag, say). Defaults to the stored flag, which is what every other
   * caller wants.
   */
  expanded?: boolean;
  // Takes the group's own id back for the reason the four below it do, and
  // needs it more than they do: this header is memoized, and its collapse is
  // the one transition a stray re-commit is visible in (see
  // AnimatedCollapsible), so a fresh closure per group per render would both
  // defeat the memo and land inside the 250ms it matters.
  onToggleCollapse: (groupId: string) => void;
  // These three (plus onPressEdit below) take the group's own id back rather
  // than closing over it — the same reason TaskItem's row handlers take
  // `task.id` — so TodayScreen can hand every header one stable `useCallback`
  // instead of a fresh closure per group per render.
  /**
   * Complete-all. `onlyIds` is what this header counts as today's work (its
   * tally), so a caller completes those and not a member due on Thursday;
   * undefined when the header counts nothing today (an Inbox stack of undated
   * tasks), where the whole roster is what's on show.
   */
  onComplete: (groupId: string, onlyIds?: string[]) => void;
  onDefer: (groupId: string, date: Date) => void;
  // Swipe left enters bulk editing with the stack's live roster selected —
  // see the roster note in TodayScreen. Omitted on a list with no bulk bar,
  // which hides the panel rather than revealing a no-op.
  onSwipeSelect?: (groupId: string) => void;
  /** Bulk selection is on: swiping stands down, same as every task row's. */
  selectionMode?: boolean;
  onPressEdit: (groupId: string) => void;
  /**
   * Opens the stack's whole roster on a screen of its own, from a long press
   * on the icon. Omitted (a project's section has no such screen), that long
   * press completes the group instead.
   */
  onPressOpen?: (groupId: string) => void;
  /** Long-pressing the title starts dragging the whole group (see TodayScreen). */
  onDrag?: () => void;
  /**
   * Whether every pin-eligible member (see pinGroup) is currently pinned —
   * drives the button's filled/orange state. Ignored when onPressPin is
   * omitted.
   */
  pinned?: boolean;
  /** True when there is nothing eligible to pin right now — greys the button out rather than hiding it, matching the stack editor's own pin-all button. */
  pinDisabled?: boolean;
  /** Omitted, no pin button renders at all. */
  onPressPin?: (groupId: string) => void;
}

/**
 * Memoized, and that is load-bearing rather than an optimisation.
 *
 * This header folds its summary line away on the same clock the rows below it
 * run on (see the AnimatedCollapsible further down), and a React commit landing
 * inside those 250ms repaints that section at a clamp the animation has
 * already moved off — AnimatedCollapsible's own header is the long version of
 * why. Today re-renders for reasons that have nothing to do with this stack (a
 * minute tick, any store write), and its list doesn't virtualize, so without
 * this every stack on screen took that commit. Every prop it is handed is kept
 * referentially stable at the call sites for the same reason; see the note on
 * `onToggleCollapse`.
 */
export const TaskGroupHeader = React.memo(function TaskGroupHeader({
  group,
  allChildren,
  dueTodayOverride,
  filtered,
  tallyScope = 'today',
  expanded,
  onToggleCollapse,
  onComplete,
  onDefer,
  onSwipeSelect,
  selectionMode = false,
  onPressEdit,
  onPressOpen,
  onDrag,
  pinned = false,
  pinDisabled = false,
  onPressPin,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const isExpanded = expanded ?? !group.collapsed;

  const toggleCollapse = useCallback(() => onToggleCollapse(group.id), [onToggleCollapse, group.id]);
  const [showDefer, setShowDefer] = useState(false);
  // Mounted on first open and kept, so it closes through `visible` rather
  // than by leaving the tree. See useSheetMount.
  const mountDefer = useSheetMount(showDefer);
  const { hold: holdUntilDismissed, onDismiss: onDeferDismiss } = useAfterSheetDismiss();

  const dueToday = useMemo(
    () => dueTodayOverride ?? groupRoster(allChildren).filter(isRelevantToGroupToday),
    [dueTodayOverride, allChildren],
  );
  const doneToday = dueToday.filter(c => c.completed).length;
  const totalToday = dueToday.length;
  // Only guards complete-all from re-running on a stack with nothing left to
  // complete. There's no done *state* for this header to show: a stack whose
  // work for today is finished has no visible rows left, so Today stops
  // rendering it entirely (see visibleGroupItems in TodayScreen).
  const allDone = totalToday > 0 && doneToday === totalToday;

  // Collapsed, the stack has to speak for itself: the children that would
  // have answered "how much is left, and what's next" aren't on screen. This
  // is also the one place with room to spell out which count the badge is —
  // the roster ("8 tasks", in the editor) and today's work are different
  // numbers, and a bare "3/8" pill doesn't say which one it means.
  const nextUp = dueToday.find(c => !c.completed);
  // A project that hides its next task hides it for its sections too, so
  // turning it on there doesn't mean visiting every section.
  const projectHidesNext = useProjectStore(s => !!group.projectId && !!s.projects.find(p => p.id === group.projectId)?.hideNextStep);
  const hideNext = !!group.hideNextStep || projectHidesNext;
  // A list section on its project's page (src/utils/listMode.ts) counts
  // items instead: no done/total badge and no "Next", since nothing on a list
  // is next. On Today it is a stack like any other, counting today's work.
  const isList = useProjectStore(s => !!group.projectId && sectionIsList(group, s.projects.find(p => p.id === group.projectId)));
  // An empty one says nothing here: its body already says it has no items.
  const listCount = isList && tallyScope === 'all' && !filtered && totalToday > 0
    ? listCountNote(totalToday - doneToday, doneToday)
    : null;
  // The count is the badge's job; spelling it out here again was redundant.
  const summary = totalToday === 0 || filtered || !nextUp || hideNext ? null
    : `Next: ${nextUp.title}`;
  const showTally = totalToday > 0 && !filtered && listCount === null;

  const completeAll = () => {
    if (allDone) return;
    haptics.impactMedium();
    // Today's work only, the same set the tally above counts. Completing the
    // whole roster finished members not due until later in the week too,
    // which each jumped to their next date.
    onComplete(group.id, totalToday > 0 ? dueToday.filter(c => !c.completed).map(c => c.id) : undefined);
  };

  // The icon's long press: the stack's own screen, or complete-all where the
  // header has none (the complete-all button is in the stack editor and the
  // screen's bulk bar).
  const openOrCompleteAll = () => {
    if (onPressOpen) { haptics.impactMedium(); onPressOpen(group.id); return; }
    completeAll();
  };

  // Shared by the swipe and the iPhone Mirroring buttons, so the two can't
  // disagree about what this row offers.
  const swipeSelect = onSwipeSelect ? {
    onSelect: () => onSwipeSelect(group.id),
    accessibilityLabel: `Select all of ${group.title}`,
  } : undefined;
  const swipeWhen = {
    onAction: () => setShowDefer(true),
    accessibilityLabel: `Reschedule all of ${group.title}`,
  };

  // What the header already offers, for a right-click on a Mac: a tap on the
  // title, the icon's long press, the swipes and its buttons, each under the
  // condition that shows it. None while selecting, when the rows are the
  // selection targets.
  const contextMenuItems: PointerMenuItem[] | undefined = !runningOnMac() || selectionMode ? undefined : [
    isExpanded ? pointerMenuItem('collapse', 'Collapse', 'chevron.up') : pointerMenuItem('collapse', 'Expand', 'chevron.down'),
    ...(!allDone ? [pointerMenuItem('complete', 'Complete All', 'checkmark.circle')] : []),
    pointerMenuItem('when', 'Reschedule All…', 'calendar'),
    ...(onPressPin && !pinDisabled
      ? [pinned ? pointerMenuItem('pin', 'Unpin All', 'pin.slash') : pointerMenuItem('pin', 'Pin All', 'pin')]
      : []),
    ...(onPressOpen ? [pointerMenuItem('open', 'Open Full Screen', 'arrow.up.left.and.arrow.down.right')] : []),
    pointerMenuItem('edit', group.projectId ? 'Edit Section…' : 'Edit Stack…', 'pencil'),
    ...(swipeSelect ? [pointerMenuItem('select', 'Select All', 'checklist')] : []),
  ];
  const handleContextMenu = (id: string) => {
    switch (id) {
      case 'collapse': toggleCollapse(); return;
      case 'complete': completeAll(); return;
      case 'when': swipeWhen.onAction(); return;
      case 'pin': onPressPin?.(group.id); return;
      case 'open': onPressOpen?.(group.id); return;
      case 'edit': onPressEdit(group.id); return;
      case 'select': swipeSelect?.onSelect(); return;
    }
  };

  return (
    <>
      <View style={styles.band}>
          {/* Deleting a stack lives in TaskGroupEditor (behind the ⋯), not
              here. It used to be this row's swipe-left, which both put a
              destructive action one flick away and meant the gesture said
              "delete" on stacks and "select" on every task under them. */}
          <SwipeableRow
            enabled={!selectionMode}
            selectAction={swipeSelect}
            whenAction={swipeWhen}
          >
            <PointerView menuItems={contextMenuItems} onMenuSelect={handleContextMenu}>
            <View style={styles.row}>
              {/* In the slot a task's checkbox takes, but not a checkbox: two of
                  them, one behind the other, and it never fills. This control
                  acts on the whole stack, so it must not pass for one task's. */}
              <HoverTouchable
                // Tap is just the row's own expand/collapse. Tap used to
                // cascade, which put an N-task completion (with its recurrence
                // spawns, chain advances and streak writes) one stray tap away
                // from the child checkboxes directly below it. Long-press opens
                // the stack's own screen, where complete-all is a deliberate
                // bulk action; a header with no such screen (a project's
                // section) keeps complete-all here.
                onPress={toggleCollapse}
                onLongPress={openOrCompleteAll}
                delayLongPress={interaction.delayLongPress}
                activeOpacity={interaction.activeOpacity}
                hitSlop={{ top: 10, bottom: 10, left: spacing.md, right: listRow.gap }}
                style={styles.glyph}
                // This glyph does nothing the row itself doesn't (tap collapses
                // either way), and its one unique function is a long-press,
                // which VoiceOver can't reach. So it stays out of the
                // accessibility tree entirely, and that function rides on the
                // row as a rotor action instead of as a second element saying
                // the same thing.
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <StackIcon size={GLYPH_SIZE} color={colors.text} />
              </HoverTouchable>

              <TouchableOpacity
                style={styles.content}
                onPress={toggleCollapse}
                onLongPress={onDrag}
                delayLongPress={interaction.delayLongPress}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityState={{ expanded: isExpanded }}
                // Spells the tally out rather than leaving it to the glyph:
                // a label set here overrides the row's children, so the
                // "3/8" is invisible to a screen reader on its own.
                accessibilityLabel={
                  listCount !== null
                    ? `${group.title} list, ${listCount}`
                    : showTally
                    ? `${group.title} ${isList ? 'list' : group.projectId ? 'section' : 'stack'}, ${doneToday} of ${totalToday} done${tallyScope === 'today' ? ' today' : ''}`
                    : `${group.title} ${isList ? 'list' : group.projectId ? 'section' : 'stack'}`
                }
                accessibilityHint={onDrag ? 'Long press to reorder' : undefined}
                // The glyph's long-press has no VoiceOver gesture — it's offered
                // here as a rotor action so it isn't sighted-only.
                accessibilityActions={onPressOpen
                  ? [{ name: 'longpress', label: 'Open stack' }]
                  : allDone ? undefined : [{ name: 'longpress', label: 'Complete all' }]}
                onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'longpress') openOrCompleteAll(); }}
              >
                <View style={styles.titleRow}>
                  <Text style={styles.title} numberOfLines={2}>{group.title}</Text>
                  {showTally && (
                    <AnimatedNumber
                      text={`${doneToday}/${totalToday}`}
                      value={doneToday}
                      style={styles.progressText}
                      containerStyle={styles.progressBox}
                    />
                  )}
                </View>
                {/* Folded away rather than unmounted, on the same clock and
                    easing TaskGroupBody's own collapse runs (AnimatedCollapsible
                    owns both). Rendering this on `group.collapsed` alone took a
                    line of text out of the header in the very commit that
                    started the body opening — an unanimated ~6pt step (~17pt
                    with tags, which ride along under it) against a 250ms grow.
                    Everything below the stack jumped *up* by that step on the
                    first frame and then eased back down, which is what read as
                    a jitter rather than a slide, and near the end of the list
                    the momentary content shrink also tripped ReorderableList's
                    bottom clamp. Collapsing was the same thing mirrored. */}
                {/* A list's count stays put open or closed: a line that never
                    leaves can't cause the step the note above is about. */}
                {listCount !== null && (
                  <Text style={styles.summary} numberOfLines={1}>{listCount}</Text>
                )}
                {summary !== null && listCount === null && (
                  <AnimatedCollapsible expanded={!isExpanded}>
                    <Text style={styles.summary} numberOfLines={1}>{summary}</Text>
                  </AnimatedCollapsible>
                )}
                {group.tags.length > 0 && (
                  <View style={styles.tagsRow}>
                    {group.tags.map(tag => (
                      <View key={tag} style={[styles.tagChip, { borderColor: tagColor(tag) }]}>
                        <Text style={[styles.tagChipText, { color: tagColor(tag) }]} numberOfLines={1}>{tag}</Text>
                      </View>
                    ))}
                  </View>
                )}
                {/* On a Mac, over the end of the title while the pointer is on
                    the row, so the title keeps the room the trailing copy
                    below no longer reserves (it draws nothing there). */}
                <SwipeActionButtons
                  placement="titleEnd"
                  enabled={!selectionMode}
                  whenAction={swipeWhen}
                  selectAction={swipeSelect}
                  dragHandle={onDrag}
                />
              </TouchableOpacity>

              {/* What acts on the whole stack waits until it is open, so a folded
                  one is its name and what is next. The swipes, the held press and
                  a right-click reach the same things folded. */}
              {isExpanded && onPressPin && (
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => { haptics.tap(); onPressPin(group.id); }}
                  disabled={pinDisabled}
                  hitSlop={8}
                  style={styles.iconBtn}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: pinDisabled, selected: pinned }}
                  accessibilityLabel={`${pinned ? 'Unpin' : 'Pin'} all tasks in ${group.title}`}
                >
                  <PinIcon
                    filled={pinned}
                    size={iconSize.md}
                    color={pinDisabled ? colors.textTertiary : (pinned ? colors.orangeText : colors.textSecondary)}
                  />
                </HoverTouchable>
              )}
              {isExpanded && (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => onPressEdit(group.id)}
                hitSlop={8}
                style={styles.iconBtn}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${group.title} ${group.projectId ? 'section' : 'stack'}`}
              >
                <Ionicons name="ellipsis-horizontal" size={iconSize.md} color={colors.textSecondary} />
              </HoverTouchable>
              )}
              <SwipeActionButtons overlayOnHover enabled={!selectionMode} whenAction={swipeWhen} selectAction={swipeSelect} />
              <TouchableOpacity
                onPress={toggleCollapse}
                activeOpacity={interaction.activeOpacity}
                hitSlop={{ top: 10, bottom: 10, left: 8, right: spacing.md }}
                style={styles.iconBtn}
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                <RotatingChevron open={isExpanded} closed="forward" size={iconSize.md} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            </PointerView>
          </SwipeableRow>
          <SpotlightScrim />
      </View>

      {/* Mounted on first open — see the same note in TaskItem. */}
      {mountDefer && (
        <RootColors>
        <WhenPicker
          visible={showDefer}
          value={null}
          title="Reschedule"
          allowPast={false}
          showTimeOfDay={false}
          showSuggest={false}
          // Held until the picker has dismissed: deferring the stack's members
          // takes the header off the list, and a picker torn out mid-dismiss
          // leaves a dim layer over the screen.
          onConfirm={date => { setShowDefer(false); if (date) holdUntilDismissed(() => onDefer(group.id, date)); }}
          onCancel={() => setShowDefer(false)}
          onDismiss={onDeferDismiss}
        />
        </RootColors>
      )}
    </>
  );
});

// Drawn a little over the checkbox's size: two offset squares read smaller than one.
const GLYPH_SIZE = 28;

const makeStyles = (colors: Colors) => StyleSheet.create({
  /**
   * A row like the tasks around it, with no box of its own. It used to be a
   * card with two card edges under it when folded and a caption in a sunken
   * tray when open, which was the grouping's job while every row was a box of
   * its own. With none, the icon says "several" and the indent and rail under
   * an open one (TaskGroupBody) say which rows are its.
   */
  band: {
    // Painted, not transparent: SwipeableRow renders its action panels under
    // the row and slides the row off them.
    backgroundColor: colors.bg,
  },
  row: {
    flexDirection: 'row',
    // Top-aligned, with the icon, the title and the buttons each centered on
    // the first line (`listRow.line`) and not on the row: the content column
    // changes height on every frame of the summary folding in or out, and
    // centering handed that height back and forth, so the title and the
    // buttons drifted through each toggle. Nothing here moves; the summary
    // grows under a title that stays put.
    alignItems: 'flex-start',
    paddingVertical: listRow.padY,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.bg,
  },
  glyph: {
    width: listRow.checkbox,
    height: listRow.line,
    marginRight: listRow.gap,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    paddingTop: (listRow.line - lineHeight.md) / 2,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  title: {
    flexShrink: 1,
    color: colors.text,
    fontSize: font.lg,
    // Explicit so `content`'s top inset can center it by arithmetic rather
    // than by measurement.
    lineHeight: lineHeight.md,
    fontWeight: fontWeight.medium,
  },
  progressBox: {
    minHeight: lineHeight.md,
    alignItems: 'center',
  },
  progressText: {
    color: colors.textSecondary,
    fontSize: font.smd,
    fontVariant: ['tabular-nums'],
  },
  summary: {
    color: colors.textSecondary,
    fontSize: font.smd,
    lineHeight: lineHeight.smd,
    marginTop: spacing.xxs,
  },
  tagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 4,
  },
  tagChip: {
    paddingHorizontal: spacing.xsm,
    paddingVertical: 1,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  tagChipText: {
    fontSize: font.xxs,
    fontWeight: fontWeight.medium,
  },
  iconBtn: {
    minHeight: listRow.line,
    justifyContent: 'center',
    marginLeft: spacing.smd,
  },
});
