import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ScrollView,
  Animated,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PinIcon } from './PinIcon';
import { WhenPicker } from './WhenPicker';
import { PressableScale } from './PressableScale';
import { useTheme } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, border, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { useBulkBarEntrance } from '../hooks/useBulkBarEntrance';
import { useAfterSheetDismiss } from '../hooks/useAfterSheetDismiss';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import { PRIORITY_LABELS, PRIORITY_COLORS, type Difficulty, type Priority, type TimeOfDay } from '../types';
import { DIFFICULTY_SEGMENTS } from '../utils/rewards';
import { tagColor } from '../utils/tagColor';
import { CategoryPickerSheet } from './CategoryPicker';
import { TextField } from './TextField';
import { GlassLayer, glassSupported } from './GlassLayer';
import { BUTTON_LABEL } from '../copy/shared';
import { FieldLabel } from './FieldLabel';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  selectedCount: number;
  totalCount: number;
  existingTags: string[];
  onComplete: () => void;
  /**
   * How many of the selection a Complete would actually complete. The action
   * hides at 0, which is a selection of nothing but negative habits — those are
   * never completed, so the button would do nothing. Optional, defaulting to
   * "there is something": a caller that never lists negative habits needn't
   * compute it. See useTaskSelection, which derives it for every caller.
   */
  completableCount?: number;
  onDelete: () => void;
  /** `null` clears the dates; `undefined` keeps each task's own date and sets only the time of day. */
  /**
   * `timeSegments` of `null` means the time-of-day pills weren't touched, so
   * each task keeps its own (the picker opens with none, which is not the same
   * as the person choosing none).
   */
  onSetWhen: (date: Date | null | undefined, timeSegments: TimeOfDay[] | null) => void;
  /** Where to move the selection. `null` clears the category. Creating a new one happens in the picker. */
  onSetCategory: (category: string | null) => void;
  onAddTags: (tags: string[]) => void;
  onSetPriority: (priority: Priority) => void;
  // Optional, and omitted by a caller while rewards are off: only the coin
  // rules read a difficulty, so the row would set something that changes
  // nothing. Null clears the rating.
  onSetDifficulty?: (difficulty: Difficulty | null) => void;
  /** Marks every recurring task in the selection missed — a no-op for anything else, same guard as the per-row action. */
  onMarkMissed: () => void;
  /** Rolls every repeating task in the selection to its next date without a record; a no-op for anything else. */
  onSkip: () => void;
  // Optional: a screen that bulk-selects tasks but has no stack to file them
  // into omits this and the action hides. Today (all four sub-views) and a
  // project's page pass it.
  onGroup?: (title: string) => void;
  // Pinning is a Today concept, so it's omitted the same way grouping is.
  onTogglePin?: () => void;
  /**
   * Unfiles the selection from the project it's in. Passed only by
   * ProjectDetailScreen, and hidden everywhere else the way grouping and
   * pinning are: on any other screen the selection spans projects, or none.
   *
   * It exists because adding a task to a project was a first-class flow with
   * its own picker while taking one out was reachable from nowhere on that
   * screen — the store action had one caller, the non-cascading delete, and by
   * hand it meant opening the task's own editor and setting Project to "Not
   * set".
   */
  onRemoveFromProject?: () => void;
  /**
   * Files the selection under another project. Passed by ProjectDetailScreen
   * alongside onRemoveFromProject, with the projects it may go to (the one on
   * screen left out). The list is a panel in the bar rather than a sheet of its
   * own, the way Priority is, so there's no second modal to stack over the bar.
   */
  moveToProject?: {
    projects: ReadonlyArray<{ id: string; title: string }>;
    onMove: (projectId: string) => void;
  };
  /**
   * Files the selection into a stack that already exists, listed in the Stack
   * panel under the field that makes a new one. Passed beside `onGroup`; with
   * it left out the panel only makes new stacks, as it always did.
   */
  addToGroup?: {
    groups: ReadonlyArray<{ id: string; title: string }>;
    onAdd: (groupId: string) => void;
  };
  /** True when every selected task is already pinned — the action then reads "Unpin". */
  allPinned?: boolean;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onCancel: () => void;
  /** Clearance to leave below the bar — the floating tab bar's rendered height, not just the safe-area inset. */
  bottomInset: number;
  /** Reports the bar's rendered height so the caller can reserve matching space at the bottom of its list, keeping the bar from covering the last rows. */
  onHeightChange?: (height: number) => void;
}

// Category is absent on purpose: it opens `CategoryPickerSheet` rather than a
// panel in the bar, which had the same problem the quick-add pill grid did —
// four rows of chips over a floating bar is no room to find anything in.
type Panel = 'actions' | 'more' | 'priority' | 'difficulty' | 'tags' | 'group' | 'project';

export function BulkActionBar({
  selectedCount,
  totalCount,
  existingTags,
  onComplete,
  completableCount,
  onDelete,
  onSetWhen,
  onSetCategory,
  onAddTags,
  onSetPriority,
  onSetDifficulty,
  onMarkMissed,
  onSkip,
  onGroup,
  onRemoveFromProject,
  moveToProject,
  addToGroup,
  onTogglePin,
  allPinned = false,
  onSelectAll,
  onDeselectAll,
  onCancel,
  bottomInset,
  onHeightChange,
}: Props) {
  const { colors, shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const entranceStyle = useBulkBarEntrance();
  const [panel, setPanel] = useState<Panel>('actions');
  const [whenVisible, setWhenVisible] = useState(false);
  const [categoryVisible, setCategoryVisible] = useState(false);
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [newTagText, setNewTagText] = useState('');
  const [groupTitle, setGroupTitle] = useState('');

  // The bar floats at the bottom of the screen, so the Tags and Stack panels'
  // fields open under the keyboard. Lift the bar onto it while one is up. The
  // hook keeps its last height once inactive, hence the gate on `typing`.
  const typing = panel === 'tags' || panel === 'group';
  const liveKeyboardHeight = useKeyboardHeight(typing);
  const keyboardHeight = typing ? liveKeyboardHeight : 0;

  const allSelected = selectedCount === totalCount;
  const none = selectedCount === 0;

  // Save with no day picked changes only the time of day. `null` would clear
  // every selected task's date, which only Clear means.
  //
  // Every host exits selection right after the change, which unmounts this bar
  // and the picker's Modal inside it. Torn out in the commit that hides it, the
  // Modal never finishes dismissing and iOS leaves its dim layer over the
  // screen. So a choice made in a sheet is held until that sheet has dismissed
  // (`useAfterSheetDismiss`) rather than run in the same tick.
  const { hold: holdUntilSheetGone, onDismiss: runAfterSheet } = useAfterSheetDismiss();
  const handleConfirmWhen = (date: Date | null, segs: TimeOfDay[], _release: () => void, touched: boolean) => {
    setWhenVisible(false);
    if (date) holdUntilSheetGone(() => onSetWhen(date, touched ? segs : null));
    else if (segs.length > 0) holdUntilSheetGone(() => onSetWhen(undefined, segs));
  };

  const handleTagToggle = (tag: string) => {
    setSelectedTags(prev => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag); else next.add(tag);
      return next;
    });
  };

  const handleApplyTags = () => {
    const trimmed = newTagText.trim();
    const tags = Array.from(new Set([...selectedTags, ...(trimmed ? [trimmed] : [])]));
    if (tags.length > 0) onAddTags(tags);
    setPanel('actions');
    setSelectedTags(new Set());
    setNewTagText('');
  };

  const handleSetPriority = (p: Priority) => {
    haptics.tap();
    onSetPriority(p);
    setPanel('actions');
  };

  const handleSetDifficulty = (d: Difficulty | null) => {
    haptics.tap();
    onSetDifficulty?.(d);
    setPanel('actions');
  };

  const handleApplyGroup = () => {
    const trimmed = groupTitle.trim();
    if (!trimmed || !onGroup) return;
    onGroup(trimmed);
    setPanel('actions');
    setGroupTitle('');
  };

  const existingGroups = addToGroup?.groups ?? [];
  const handleAddToGroup = (groupId: string) => {
    if (!addToGroup) return;
    haptics.success();
    addToGroup.onAdd(groupId);
    setPanel('actions');
    setGroupTitle('');
  };

  const goBack = () => {
    setPanel('actions');
    setSelectedTags(new Set());
    setNewTagText('');
    setGroupTitle('');
  };

  return (
    <>
      <Animated.View
        style={[styles.container, glassSupported() ? styles.containerGlass : shadows.sheet, { bottom: (keyboardHeight > 0 ? keyboardHeight : bottomInset) + spacing.sm }, entranceStyle]}
        onLayout={onHeightChange ? e => onHeightChange(e.nativeEvent.layout.height) : undefined}
      >
        <GlassLayer style={styles.glassRadius} />
        {panel === 'actions' && (
          <>
            <View style={styles.topRow}>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                style={styles.selectAllBtn}
                onPress={() => { haptics.tap(); allSelected ? onDeselectAll() : onSelectAll(); }}
              >
                <Text style={styles.selectAllText}>
                  {allSelected ? 'Deselect all' : 'Select all'}
                </Text>
              </HoverTouchable>
              <Text style={styles.countText}>{selectedCount} selected</Text>
              <HoverTouchable activeOpacity={interaction.activeOpacity} style={styles.cancelBtn} onPress={onCancel} hitSlop={8} accessibilityRole="button" accessibilityLabel="Cancel selection">
                <Ionicons name="close" size={18} color={colors.textSecondary} />
              </HoverTouchable>
            </View>
            <View style={styles.actionRow}>
              {(completableCount ?? 1) > 0 && (
                <PressableScale
                  style={[styles.actionBtn, none && styles.actionBtnDisabled]}
                  disabled={none}
                  onPress={() => { haptics.success(); onComplete(); }}
                >
                  <Ionicons name="checkmark-circle" size={24} color={colors.done} />
                  <Text style={[styles.actionLabel, { color: colors.greenText }]}>Complete</Text>
                </PressableScale>
              )}
              <PressableScale
                style={[styles.actionBtn, none && styles.actionBtnDisabled]}
                  disabled={none}
                onPress={() => { haptics.tap(); setWhenVisible(true); }}
              >
                <Ionicons name="calendar" size={24} color={colors.accent} />
                <Text style={[styles.actionLabel, { color: colors.accent }]}>When</Text>
              </PressableScale>
              <PressableScale
                style={[styles.actionBtn, none && styles.actionBtnDisabled]}
                  disabled={none}
                onPress={() => { haptics.tap(); setCategoryVisible(true); }}
              >
                <Ionicons name="folder" size={24} color={colors.purple} />
                <Text style={[styles.actionLabel, { color: colors.purpleText }]}>Move</Text>
              </PressableScale>
              {onTogglePin && (
                <PressableScale
                  style={[styles.actionBtn, none && styles.actionBtnDisabled]}
                  disabled={none}
                  onPress={() => { haptics.tap(); onTogglePin(); }}
                >
                  <PinIcon filled={allPinned} size={24} color={colors.orangeText} />
                  <Text style={[styles.actionLabel, { color: colors.orangeText }]}>
                    {allPinned ? 'Unpin' : 'Pin'}
                  </Text>
                </PressableScale>
              )}
              <PressableScale
                style={[styles.actionBtn, none && styles.actionBtnDisabled]}
                  disabled={none}
                onPress={() => { haptics.impactMedium(); onDelete(); }}
              >
                <Ionicons name="trash" size={24} color={colors.red} />
                <Text style={[styles.actionLabel, { color: colors.redText }]}>{BUTTON_LABEL.delete}</Text>
              </PressableScale>
              <PressableScale
                style={[styles.actionBtn, none && styles.actionBtnDisabled]}
                  disabled={none}
                onPress={() => { haptics.tap(); setPanel('more'); }}
              >
                <Ionicons name="ellipsis-horizontal-circle" size={24} color={colors.textSecondary} />
                <Text style={[styles.actionLabel, { color: colors.textSecondary }]}>More</Text>
              </PressableScale>
            </View>
          </>
        )}

        {panel === 'more' && (
          <View style={styles.subPanel}>
            <View style={styles.subHeader}>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={goBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to bulk actions">
                <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
              </HoverTouchable>
              <Text style={styles.subTitle}>More actions</Text>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={onCancel} hitSlop={8} style={{ width: 28, alignItems: 'flex-end' }} accessibilityRole="button" accessibilityLabel="Cancel selection">
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </HoverTouchable>
            </View>
            {onGroup && (
              <TouchableOpacity activeOpacity={interaction.activeOpacity} style={styles.moreRow} onPress={() => setPanel('group')}>
                <Ionicons name="layers-outline" size={18} color={colors.textSecondary} />
                <Text style={styles.moreRowText}>Stack</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            )}
            <TouchableOpacity activeOpacity={interaction.activeOpacity} style={styles.moreRow} onPress={() => setPanel('tags')}>
              <Ionicons name="pricetag-outline" size={18} color={colors.textSecondary} />
              <Text style={styles.moreRowText}>Tag</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </TouchableOpacity>
            <TouchableOpacity activeOpacity={interaction.activeOpacity} style={styles.moreRow} onPress={() => setPanel('priority')}>
              <Ionicons name="arrow-up-circle-outline" size={18} color={colors.textSecondary} />
              <Text style={styles.moreRowText}>Priority</Text>
              <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
            </TouchableOpacity>
            {onSetDifficulty && (
              <TouchableOpacity activeOpacity={interaction.activeOpacity} style={styles.moreRow} onPress={() => setPanel('difficulty')}>
                <Ionicons name="speedometer-outline" size={18} color={colors.textSecondary} />
                <Text style={styles.moreRowText}>Difficulty</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            )}
            {/* No chevron — this fires immediately instead of opening a sub-panel. */}
            <TouchableOpacity
              activeOpacity={interaction.activeOpacity}
              style={styles.moreRow}
              onPress={() => { haptics.impactMedium(); onMarkMissed(); }}
            >
              <Ionicons name="close-circle-outline" size={18} color={colors.textSecondary} />
              <Text style={styles.moreRowText}>Missed</Text>
            </TouchableOpacity>
            <TouchableOpacity
              activeOpacity={interaction.activeOpacity}
              style={styles.moreRow}
              onPress={() => { haptics.tap(); onSkip(); }}
              accessibilityRole="button"
              accessibilityLabel="Skip repeating tasks"
            >
              <Ionicons name="play-skip-forward-outline" size={18} color={colors.textSecondary} />
              <Text style={styles.moreRowText}>Skip</Text>
            </TouchableOpacity>
            {/* Same immediate shape, and deliberately not destructive-tinted:
                the tasks keep everything else and stay in the list, they just
                stop being filed here. */}
            {moveToProject && (
              <TouchableOpacity
                activeOpacity={interaction.activeOpacity}
                style={styles.moreRow}
                onPress={() => setPanel('project')}
                accessibilityRole="button"
                accessibilityLabel="Move to another project"
              >
                <Ionicons name="arrow-forward-circle-outline" size={18} color={colors.textSecondary} />
                <Text style={styles.moreRowText}>Move to project</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
              </TouchableOpacity>
            )}
            {onRemoveFromProject && (
              <TouchableOpacity
                activeOpacity={interaction.activeOpacity}
                style={styles.moreRow}
                onPress={() => { haptics.impactMedium(); onRemoveFromProject(); }}
                accessibilityRole="button"
                accessibilityLabel="Remove from project"
              >
                <Ionicons name="briefcase-outline" size={18} color={colors.textSecondary} />
                <Text style={styles.moreRowText}>Remove from project</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {panel === 'project' && moveToProject && (
          <View style={styles.subPanel}>
            <View style={styles.subHeader}>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={goBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to bulk actions">
                <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
              </HoverTouchable>
              <Text style={styles.subTitle}>Move to project</Text>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={onCancel} hitSlop={8} style={{ width: 28, alignItems: 'flex-end' }} accessibilityRole="button" accessibilityLabel="Cancel selection">
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </HoverTouchable>
            </View>
            {moveToProject.projects.length === 0 ? (
              <Text style={styles.panelNote}>There are no other active projects to move these to.</Text>
            ) : (
              <ScrollView style={styles.projectList} contentContainerStyle={styles.projectListContent}>
                {moveToProject.projects.map(p => (
                  <TouchableOpacity
                    activeOpacity={interaction.activeOpacity}
                    key={p.id}
                    style={styles.moreRow}
                    onPress={() => { haptics.success(); moveToProject.onMove(p.id); }}
                    accessibilityRole="button"
                    accessibilityLabel={`Move to ${p.title}`}
                  >
                    <Ionicons
                      name="briefcase-outline"
                      size={18}
                      color={colors.textSecondary}
                    />
                    <Text style={styles.moreRowText} numberOfLines={1}>{p.title}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        )}

        {panel === 'priority' && (
          <View style={styles.subPanel}>
            <View style={styles.subHeader}>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={goBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to bulk actions">
                <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
              </HoverTouchable>
              <Text style={styles.subTitle}>Set priority</Text>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={onCancel} hitSlop={8} style={{ width: 28, alignItems: 'flex-end' }} accessibilityRole="button" accessibilityLabel="Cancel selection">
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </HoverTouchable>
            </View>
            <View style={styles.priorityRow}>
              {([0, 1, 2, 3, 4] as Priority[]).map(p => (
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  key={p}
                  style={[
                    styles.priorityBtn,
                    { borderColor: p === 0 ? colors.bgQuaternary : PRIORITY_COLORS[p] },
                  ]}
                  onPress={() => handleSetPriority(p)}
                >
                  {p > 0 && (
                    <View style={[styles.priorityDot, { backgroundColor: PRIORITY_COLORS[p] }]} />
                  )}
                  <Text style={[
                    styles.priorityLabel,
                    { color: p === 0 ? colors.textSecondary : PRIORITY_COLORS[p] },
                  ]}>
                    {PRIORITY_LABELS[p]}
                  </Text>
                </HoverTouchable>
              ))}
            </View>
          </View>
        )}

        {panel === 'difficulty' && (
          <View style={styles.subPanel}>
            <View style={styles.subHeader}>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={goBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to bulk actions">
                <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
              </HoverTouchable>
              <Text style={styles.subTitle}>Set difficulty</Text>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={onCancel} hitSlop={8} style={{ width: 28, alignItems: 'flex-end' }} accessibilityRole="button" accessibilityLabel="Cancel selection">
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </HoverTouchable>
            </View>
            <View style={styles.priorityRow}>
              {[...DIFFICULTY_SEGMENTS, { value: null, label: 'Not set' }].map(d => (
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  key={d.label}
                  style={[styles.priorityBtn, { borderColor: colors.bgQuaternary }]}
                  onPress={() => handleSetDifficulty(d.value)}
                >
                  <Text style={[styles.priorityLabel, { color: d.value === null ? colors.textSecondary : colors.text }]}>
                    {d.label}
                  </Text>
                </HoverTouchable>
              ))}
            </View>
          </View>
        )}

        {panel === 'tags' && (
          <View style={styles.subPanel}>
            <View style={styles.subHeader}>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={goBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to bulk actions">
                <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
              </HoverTouchable>
              <Text style={styles.subTitle}>Add tags</Text>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                style={[styles.applyBtn, (selectedTags.size === 0 && !newTagText.trim()) && styles.applyBtnDisabled]}
                onPress={handleApplyTags}
              >
                <Text style={[
                  styles.applyBtnText,
                  (selectedTags.size === 0 && !newTagText.trim()) && styles.applyBtnTextDisabled,
                ]}>
                  Apply
                </Text>
              </HoverTouchable>
            </View>
            {existingTags.length > 0 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.tagScroll}
                contentContainerStyle={styles.tagScrollContent}
              >
                {existingTags.map(tag => (
                  <HoverTouchable
                    activeOpacity={interaction.activeOpacity}
                    key={tag}
                    style={[
                      styles.tagChip,
                      selectedTags.has(tag) && { backgroundColor: tagColor(tag) + '33', borderColor: tagColor(tag) },
                    ]}
                    onPress={() => { haptics.tap(); handleTagToggle(tag); }}
                  >
                    <View style={[styles.tagDot, { backgroundColor: tagColor(tag) }]} />
                    <Text style={[
                      styles.tagChipText,
                      selectedTags.has(tag) && { color: tagColor(tag) },
                    ]}>
                      {tag}
                    </Text>
                  </HoverTouchable>
                ))}
              </ScrollView>
            )}
            <View style={styles.tagInputRow}>
              <TextField
                style={styles.tagInput}
                placeholder="New tag…"
                placeholderTextColor={colors.textTertiary}
                value={newTagText}
                onChangeText={setNewTagText}
                returnKeyType="done"
                onSubmitEditing={handleApplyTags}
                autoCapitalize="none"
              />
            </View>
          </View>
        )}

        {panel === 'group' && (
          <View style={styles.subPanel}>
            <View style={styles.subHeader}>
              <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={goBack} hitSlop={8} accessibilityRole="button" accessibilityLabel="Back to bulk actions">
                <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
              </HoverTouchable>
              <Text style={styles.subTitle}>Stack tasks</Text>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                style={[styles.applyBtn, !groupTitle.trim() && styles.applyBtnDisabled]}
                onPress={handleApplyGroup}
              >
                <Text style={[styles.applyBtnText, !groupTitle.trim() && styles.applyBtnTextDisabled]}>
                  Create
                </Text>
              </HoverTouchable>
            </View>
            <FieldLabel>Stack name</FieldLabel>
            <View style={styles.tagInputRow}>
              <TextField
                style={styles.tagInput}
                placeholder="e.g. Take supplements"
                placeholderTextColor={colors.textTertiary}
                value={groupTitle}
                onChangeText={setGroupTitle}
                returnKeyType="done"
                onSubmitEditing={handleApplyGroup}
                // Not when there are stacks to pick from: the keyboard would
                // cover the list, and picking one is the likelier errand.
                autoFocus={existingGroups.length === 0}
              />
            </View>
            {existingGroups.length > 0 && (
              <>
                <Text style={styles.listLabel}>Or add to a stack</Text>
                <ScrollView style={styles.projectList} contentContainerStyle={styles.projectListContent} keyboardShouldPersistTaps="handled">
                  {existingGroups.map(g => (
                    <TouchableOpacity
                      activeOpacity={interaction.activeOpacity}
                      key={g.id}
                      style={styles.moreRow}
                      onPress={() => handleAddToGroup(g.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`Add to ${g.title}`}
                    >
                      <Ionicons name="layers-outline" size={18} color={colors.textSecondary} />
                      <Text style={styles.moreRowText} numberOfLines={1}>{g.title}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </>
            )}
          </View>
        )}
      </Animated.View>

      <WhenPicker
        visible={whenVisible}
        allowPast={false}
        value={null}
        onConfirm={handleConfirmWhen}
        onClear={() => { setWhenVisible(false); holdUntilSheetGone(() => onSetWhen(null, [])); }}
        onCancel={() => setWhenVisible(false)}
        onDismiss={runAfterSheet}
      />
      {/* No `value`: the selection can span categories, so there's nothing to
          tick — every row here is a destination. */}
      <CategoryPickerSheet
        visible={categoryVisible}
        title="Move to category"
        onSelect={name => holdUntilSheetGone(() => onSetCategory(name))}
        onClose={() => setCategoryVisible(false)}
        onDismiss={runAfterSheet}
      />
    </>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: {
    position: 'absolute',
    left: spacing.md,
    right: spacing.md,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    borderWidth: border.md,
    borderColor: colors.separator,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  // The glass draws its own edge and depth, so the solid card's fill, hairline
  // and drop shadow come off together.
  containerGlass: {
    backgroundColor: 'transparent',
    borderWidth: 0,
  },
  glassRadius: { borderRadius: radius.lg },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  countText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: '600',
  },
  selectAllBtn: {
    paddingVertical: 4,
  },
  selectAllText: {
    color: colors.accent,
    fontSize: font.sm,
    fontWeight: '500',
  },
  cancelBtn: {
    padding: 4,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingBottom: spacing.xs,
  },
  // The row holds up to six of these (Complete and Pin are both conditional),
  // and it neither wraps nor shrinks, so its width has to be affordable at the
  // narrowest phone: the card leaves 323pt of content at 390pt, and six at the
  // old minWidth 56 plus 8pt of padding each side needed ~348pt. They spilled
  // past the card's own border on both ends, worse as label widths grew. 44 is
  // the iOS minimum tap target and the padding rides on the row's space-around
  // distribution instead, which brings six to ~280pt. flexShrink lets a future
  // seventh degrade by narrowing rather than by hanging outside the card.
  actionBtn: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: spacing.xs,
    paddingHorizontal: spacing.xs,
    minWidth: 44,
    flexShrink: 1,
  },
  actionBtnDisabled: { opacity: 0.4 },
  actionLabel: {
    fontSize: font.xxs,
    fontWeight: '600',
    letterSpacing: 0.2,
  },
  subPanel: {
    gap: spacing.sm,
  },
  subHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  subTitle: {
    color: colors.text,
    fontSize: font.md,
    fontWeight: '600',
  },
  moreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
  },
  // Tall enough for five rows before it scrolls, so a long list of projects
  // doesn't push the bar up over the tasks being moved.
  projectList: { maxHeight: 260 },
  // The section-label treatment every list header in the app uses.
  listLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    paddingHorizontal: spacing.sm,
    marginTop: spacing.md,
    marginBottom: spacing.xs,
  },
  projectListContent: { gap: spacing.xs },
  panelNote: {
    color: colors.textSecondary,
    fontSize: font.sm,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
  },
  moreRowText: {
    flex: 1,
    color: colors.text,
    fontSize: font.md,
    fontWeight: '500',
  },
  priorityRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    flexWrap: 'wrap',
    paddingBottom: spacing.xs,
  },
  priorityBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.md,
    paddingVertical: 9,
    borderRadius: radius.full,
    borderWidth: 1.5,
    backgroundColor: colors.bgTertiary,
  },
  priorityDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  priorityLabel: {
    fontSize: font.sm,
    fontWeight: '600',
  },
  applyBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.accentFill,
  },
  applyBtnDisabled: {
    backgroundColor: colors.bgTertiary,
  },
  applyBtnText: {
    color: colors.onAccent,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
  applyBtnTextDisabled: {
    color: colors.textTertiary,
  },
  tagScroll: {
    flexGrow: 0,
  },
  tagScrollContent: {
    gap: spacing.sm,
    paddingVertical: spacing.xxs,
  },
  tagChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
    borderRadius: radius.full,
    borderWidth: 1.5,
    borderColor: colors.bgQuaternary,
    backgroundColor: colors.bgTertiary,
  },
  tagDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  tagChipText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: '500',
  },
  tagInputRow: {
    paddingBottom: spacing.xs,
  },
  tagInput: {
    color: colors.text,
    fontSize: font.md,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
});
