import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Keyboard,
  StyleSheet,
  Alert,
} from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTaskStore } from '../store/useTaskStore';
import { useCategoryStore } from '../store/useCategoryStore';
import { EditorRow } from './EditorRow';
import { CategoryMark } from './CategoryMark';
import { CategoryMarkSheet } from './CategoryMarkSheet';
import { InlineAction } from './InlineAction';
import { PressableScale } from './PressableScale';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, lineHeight, fontWeight, border, interaction, type Colors, textScale } from '../theme';
import { editorTitle, rowRun, sectionHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import {
  DAY_LABELS,
  FULL_DAY_NAMES,
  formatScheduleDays,
  formatScheduleTime,
} from '../utils/categorySchedule';
import { dateToHHMM, hhmmToDate } from '../utils/clockTime';
import { firstEmoji } from '../utils/emojiInput';
import { categoryMarkLabel, NO_MARK, type CategoryMarkValue } from '../utils/categoryIcons';
import { sameTimeSegments } from '../utils/visibilityUtils';
import { SheetHeaderButton } from './SheetHeaderButton';
import { FieldError } from './FieldError';
import { categoryRenameTaken } from '../utils/nameTaken';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { InlineTimePicker } from '../screens/settings/InlineTimePicker';
import type { SectionColor, TimeOfDay } from '../types';
import { SECTION_COLORS, categoryColorOf } from '../utils/sectionColor';
import { SectionColorPicker } from './SectionColorPicker';
import { TextField } from './TextField';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { Toggle } from './Toggle';
import { HelpText } from './HelpText';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from './HoverTouchable';

const DEFAULT_DAYS = [1, 2, 3, 4, 5];
const DEFAULT_START = '09:00';
const DEFAULT_END = '18:00';
const TIME_SEGMENTS: TimeOfDay[] = ['morning', 'afternoon', 'evening', 'night'];

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Props {
  visible: boolean;
  /** Name of the category being edited; null while the sheet is closed. */
  category: string | null;
  onClose: () => void;
}

/**
 * The one place a category is edited — name, emoji, color, visibility schedule,
 * vacation behaviour and deletion.
 *
 * These all used to be icon buttons crammed into the category list row, which
 * left no room for the name itself. Following the same progressive-disclosure
 * shape as the task/project editors keeps the list row down to identity plus
 * a summary, and gives every option a hint explaining what it does.
 */
export function CategoryEditor({ visible, category: liveCategory, onClose }: Props) {
  // Held past the host clearing it, so the `return null` below can't tear the
  // presented sheet out of the tree while it is still closing: every host
  // clears the name in the same commit that lowers `visible`, and that
  // unmount is the freeze CLAUDE.md's SheetModal notes describe.
  const category = useSheetSubject(liveCategory);
  const colors = useColors();
  const { isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });

  const cat = useCategoryStore(s => (category ? s.getCategoryByName(category) : null));
  const categories = useCategoryStore(s => s.categories);
  // The one Today is drawing now, picked or not.
  const shownColor = cat ? categoryColorOf(cat) : SECTION_COLORS[0];
  const setCategorySchedule = useCategoryStore(s => s.setCategorySchedule);
  const removeCategorySchedule = useCategoryStore(s => s.removeCategorySchedule);
  const setCategoryHideOnVacation = useCategoryStore(s => s.setCategoryHideOnVacation);
  const setCategoryExcludeFromSuggestions = useCategoryStore(s => s.setCategoryExcludeFromSuggestions);
  const setCategoryExcludeFromNewTasksBanner = useCategoryStore(s => s.setCategoryExcludeFromNewTasksBanner);
  const setCategorySlotIn = useCategoryStore(s => s.setCategorySlotIn);
  const setCategoryEmoji = useCategoryStore(s => s.setCategoryEmoji);
  const setCategoryIcon = useCategoryStore(s => s.setCategoryIcon);
  const setCategoryColor = useCategoryStore(s => s.setCategoryColor);
  const setCategoryDefaultTimeSegments = useCategoryStore(s => s.setCategoryDefaultTimeSegments);
  const renameCategory = useTaskStore(s => s.renameCategory);
  const deleteCategory = useTaskStore(s => s.deleteCategory);
  const setCategoryTimeSegments = useTaskStore(s => s.setCategoryTimeSegments);
  const taskCount = useTaskStore(s => (category ? s.tasksByCategory(category).length : 0));

  const [name, setName] = useState('');
  const [mark, setMark] = useState<CategoryMarkValue>(NO_MARK);
  const [color, setColor] = useState<SectionColor>(SECTION_COLORS[0]);
  const [scheduleOn, setScheduleOn] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [days, setDays] = useState<number[]>(DEFAULT_DAYS);
  const [start, setStart] = useState(DEFAULT_START);
  const [end, setEnd] = useState(DEFAULT_END);
  const [hideOnVacation, setHideOnVacation] = useState(false);
  const [excludeFromSuggestions, setExcludeFromSuggestions] = useState(false);
  const [excludeFromNewBanner, setExcludeFromNewBanner] = useState(false);
  const [slotIn, setSlotIn] = useState(false);
  const [defaultSegments, setDefaultSegments] = useState<TimeOfDay[]>([]);
  const [segmentsOpen, setSegmentsOpen] = useState(false);
  const [picker, setPicker] = useState<'start' | 'end' | null>(null);
  const [pickerDate, setPickerDate] = useState(() => new Date());
  const [markPickerOpen, setMarkPickerOpen] = useState(false);

  // Reload from the store each time the sheet opens on a category, so a
  // half-finished edit from last time never leaks into the next one. Keyed on
  // `visible` as well as the name, since the held name survives a close.
  useEffect(() => {
    if (!visible || !category) return;
    const hasSchedule = !!(cat?.scheduleDays && cat.scheduleStart && cat.scheduleEnd);
    setName(category);
    setMark({ emoji: cat?.emoji ?? null, icon: cat?.icon ?? null });
    setColor(shownColor);
    setScheduleOn(hasSchedule);
    setScheduleOpen(false);
    setDays(hasSchedule ? cat!.scheduleDays! : DEFAULT_DAYS);
    setStart(cat?.scheduleStart ?? DEFAULT_START);
    setEnd(cat?.scheduleEnd ?? DEFAULT_END);
    setHideOnVacation(!!cat?.hideOnVacation);
    setExcludeFromSuggestions(!!cat?.excludeFromSuggestions);
    setExcludeFromNewBanner(!!cat?.excludeFromNewTasksBanner);
    setSlotIn(!!cat?.slotIn);
    setDefaultSegments(cat?.defaultTimeSegments ?? []);
    setSegmentsOpen(false);
    setPicker(null);
    setMarkPickerOpen(false);
    // Intentionally keyed on the category name only — `cat` changes on every
    // store write, and re-syncing on those would stomp in-progress edits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, category]);

  const scheduleSummary = scheduleOn && days.length > 0
    ? `${formatScheduleDays(days)}, ${formatScheduleTime(start)}–${formatScheduleTime(end)}`
    : undefined;

  const segmentsSummary = defaultSegments.length > 0
    ? defaultSegments.map(capitalize).join(', ')
    : undefined;

  // How many of this category's live tasks the apply action would actually
  // move. The button names that number rather than the whole category, so a
  // second tap reads as "nothing left to do" instead of silently re-applying
  // to eight tasks that already agree — and it's why the action disappears
  // once the category is consistent.
  const pendingCount = useTaskStore(s =>
    category
      ? s.tasksByCategory(category).filter(t => !sameTimeSegments(t.timeSegments, defaultSegments)).length
      : 0
  );

  const toggleSchedule = () => {
    animateLayout();
    if (scheduleOpen) { setScheduleOpen(false); return; }
    setScheduleOpen(true);
    if (!scheduleOn) setScheduleOn(true);
  };

  const clearSchedule = () => {
    haptics.tap();
    animateLayout();
    setScheduleOn(false);
    setScheduleOpen(false);
    setPicker(null);
    setDays(DEFAULT_DAYS);
    setStart(DEFAULT_START);
    setEnd(DEFAULT_END);
  };

  const toggleSegments = () => {
    animateLayout();
    setSegmentsOpen(v => !v);
  };

  // Writes the segment onto the tasks themselves — the category default only
  // seeds tasks made after it was set, so this is the half that catches up the
  // ones already filed here. Confirmed rather than instant because it rewrites
  // several tasks' schedules at once; undoable either way.
  const applyToExisting = () => {
    if (!category || pendingCount === 0) return;
    haptics.warning();
    const noun = pendingCount === 1 ? 'task' : 'tasks';
    Alert.alert(
      defaultSegments.length > 0 ? `Move to ${segmentsSummary}?` : 'Clear time of day?',
      defaultSegments.length > 0
        ? `${pendingCount} ${noun} in “${category}” will be held back until ${defaultSegments.join(' or ')} each day. Shake your phone right after to undo.`
        : `${pendingCount} ${noun} in “${category}” will lose their time of day and show all day. Shake your phone right after to undo.`,
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          text: 'Apply',
          onPress: () => {
            animateLayout();
            setCategoryTimeSegments(category, defaultSegments);
            haptics.success();
          },
        },
      ],
    );
  };

  const toggleDay = (day: number) => {
    haptics.tap();
    setDays(prev => (prev.includes(day) ? prev.filter(d => d !== day) : [...prev, day].sort((a, b) => a - b)));
  };

  const openPicker = (which: 'start' | 'end') => {
    haptics.tap();
    animateLayout();
    setPickerDate(hhmmToDate(which === 'start' ? start : end));
    setPicker(which);
  };

  const confirmPicker = () => {
    const hhmm = dateToHHMM(pickerDate);
    if (picker === 'start') setStart(hhmm);
    else setEnd(hhmm);
    animateLayout();
    setPicker(null);
  };

  // Said under the field as it is typed, from the rule `renameCategory` refuses
  // on, so what the sheet flags and what the store accepts can't disagree.
  const nameTaken = !!category && categoryRenameTaken(categories.map(c => c.name), category, name);

  const saveAndClose = () => {
    Keyboard.dismiss();
    if (!category) { onClose(); return; }
    // Nothing is written while the name is refused, rather than writing the
    // other fields and then declining the rename. The sheet stays open on the
    // message, for Done and for a swipe down alike.
    if (nameTaken) { haptics.error(); return; }

    // Everything below is keyed by the category's *current* name, so the
    // rename has to happen last or the other writes would miss.
    if (scheduleOn && days.length > 0) {
      setCategorySchedule(category, days, start, end);
    } else if (cat?.scheduleDays) {
      removeCategorySchedule(category);
    }
    if (hideOnVacation !== !!cat?.hideOnVacation) {
      setCategoryHideOnVacation(category, hideOnVacation);
    }
    if (excludeFromSuggestions !== !!cat?.excludeFromSuggestions) {
      setCategoryExcludeFromSuggestions(category, excludeFromSuggestions);
    }
    if (excludeFromNewBanner !== !!cat?.excludeFromNewTasksBanner) {
      setCategoryExcludeFromNewTasksBanner(category, excludeFromNewBanner);
    }
    if (slotIn !== !!cat?.slotIn) {
      setCategorySlotIn(category, slotIn);
    }
    if (!sameTimeSegments(defaultSegments, cat?.defaultTimeSegments ?? [])) {
      setCategoryDefaultTimeSegments(category, defaultSegments);
    }
    // Clamped on the way out as well as on the way in — a category saved before
    // the picker existed can still be holding two emoji from the old text field.
    const singleEmoji = firstEmoji(mark.emoji) || null;
    if (singleEmoji !== (cat?.emoji ?? null)) setCategoryEmoji(category, singleEmoji);
    if (mark.icon !== (cat?.icon ?? null)) setCategoryIcon(category, mark.icon);
    if (color !== shownColor) setCategoryColor(category, color);

    const trimmedName = name.trim();
    // A refusal here is a name taken since the check above, which the live list
    // above shows as the same message on the next render.
    if (trimmedName && trimmedName !== category && !renameCategory(category, trimmedName)) {
      haptics.error();
      return;
    }
    onClose();
  };

  const handleDelete = () => {
    if (!category) return;
    haptics.warning();
    confirmDelete({
      title: 'Delete category',
      message: taskCount > 0
        ? `Remove “${category}” from ${taskCount} ${taskCount === 1 ? 'task' : 'tasks'}? They’ll become uncategorized. You can undo it right after.`
        : `Delete “${category}”? You can undo it right after.`,
      undoable: true,
      onConfirm: () => { Keyboard.dismiss(); animateLayout(); deleteCategory(category); onClose(); },
    });
  };

  if (!category) return null;

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={saveAndClose}>
      <View style={styles.root}>
        <View style={styles.header}>
          <SheetHeaderButton label={BUTTON_LABEL.done} onPress={saveAndClose} disabled={nameTaken} />
          <Text style={styles.headerTitle}>Edit category</Text>
          <HoverTouchable activeOpacity={interaction.activeOpacity} onPress={handleDelete} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Delete category ${category}`}>
            <Ionicons name="trash-outline" size={20} color={colors.red} />
          </HoverTouchable>
        </View>

        <ScrollView
          ref={keyboardScroll.ref}
          style={styles.scroll}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          {...keyboardScroll.props}
        >
          <View style={styles.identityRow}>
            <PressableScale
              style={[styles.markWell, { backgroundColor: colors.sections[color].tint }]}
              onPress={() => { Keyboard.dismiss(); setMarkPickerOpen(true); }}
              haptic
              accessibilityLabel={categoryMarkLabel(mark)}
              accessibilityHint="Opens the emoji and icon picker"
            >
              <CategoryMark
                emoji={mark.emoji}
                icon={mark.icon}
                size={mark.icon ? 32 : 26}
                color={colors.sections[color].ink}
                emojiStyle={styles.emojiDisplay}
                empty="happy-outline"
              />
            </PressableScale>
            <TextField
              style={styles.nameInput}
              value={name}
              onChangeText={setName}
              placeholder="Category name"
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="words"
              returnKeyType="done"
              accessibilityLabel="Category name"
            />
          </View>
          {nameTaken && <FieldError>{`A category named “${name.trim()}” already exists.`}</FieldError>}
          <Text style={styles.identityHint}>
            {taskCount === 1 ? '1 task' : `${taskCount} tasks`} in this category. Tap the square to pick an emoji or an icon.
          </Text>

          <Text style={styles.groupLabel}>Color</Text>
          <HelpText style={styles.colorHint}>The color of its heading on Today.</HelpText>
          <SectionColorPicker value={color} onChange={setColor} />

          <Text style={[styles.groupLabel, styles.groupLabelSpaced]}>Visibility</Text>
          <View style={styles.card}>
            <EditorRow
              icon="time-outline"
              label="Visibility schedule"
              hint="Show these tasks only on certain days and hours."
              value={scheduleSummary}
              expanded={scheduleOpen}
              onPress={toggleSchedule}
              onClear={scheduleOn ? clearSchedule : undefined}
            />
            {scheduleOpen && (
              <View style={styles.scheduleBody}>
                <View style={styles.daysRow}>
                  {DAY_LABELS.map((label, day) => {
                    const active = days.includes(day);
                    return (
                      <HoverTouchable
                        key={day}
                        style={[styles.dayPill, active && styles.dayPillActive]}
                        onPress={() => toggleDay(day)}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: active }}
                        accessibilityLabel={FULL_DAY_NAMES[day]}
                      >
                        <Text maxFontSizeMultiplier={textScale.badge} style={[styles.dayPillText, active && styles.dayPillTextActive]}>{label}</Text>
                      </HoverTouchable>
                    );
                  })}
                </View>
                <View style={styles.timePillRow}>
                  <HoverTouchable
                    style={[styles.timePill, picker === 'start' && styles.timePillActive]}
                    onPress={() => openPicker('start')}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`Show from ${formatScheduleTime(start)}`}
                  >
                    <Text style={styles.timePillLabel}>From</Text>
                    <Text style={styles.timePillValue}>{formatScheduleTime(start)}</Text>
                  </HoverTouchable>
                  <HoverTouchable
                    style={[styles.timePill, picker === 'end' && styles.timePillActive]}
                    onPress={() => openPicker('end')}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`Hide after ${formatScheduleTime(end)}`}
                  >
                    <Text style={styles.timePillLabel}>Until</Text>
                    <Text style={styles.timePillValue}>{formatScheduleTime(end)}</Text>
                  </HoverTouchable>
                </View>
                {picker !== null && (
                  <InlineTimePicker
                    value={pickerDate}
                    onChange={setPickerDate}
                    onCancel={() => { animateLayout(); setPicker(null); }}
                    onConfirm={confirmPicker}
                  />
                )}
                {days.length === 0 && (
                  <Text style={styles.warningText}>Pick at least one day, or the schedule is dropped.</Text>
                )}
              </View>
            )}
            <View style={styles.sep} />
            <TouchableOpacity
              style={styles.optionRow}
              onPress={() => { haptics.tap(); setHideOnVacation(v => !v); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="switch"
              accessibilityState={{ checked: hideOnVacation }}
              accessibilityLabel="Hide on vacation"
            >
              <Ionicons name="airplane-outline" size={18} color={hideOnVacation ? colors.accent : colors.textSecondary} />
              <View style={styles.optionContent}>
                <Text style={styles.optionLabel}>Hide on vacation</Text>
                <HelpText style={styles.optionHint}>Hides these tasks while vacation mode is on.</HelpText>
              </View>
              <Toggle value={hideOnVacation} />
            </TouchableOpacity>
            <View style={styles.sep} />
            <TouchableOpacity
              style={styles.optionRow}
              onPress={() => { haptics.tap(); setExcludeFromSuggestions(v => !v); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="switch"
              accessibilityState={{ checked: excludeFromSuggestions }}
              accessibilityLabel="Skip in suggestions"
            >
              <Ionicons name="color-wand-outline" size={18} color={excludeFromSuggestions ? colors.accent : colors.textSecondary} />
              <View style={styles.optionContent}>
                <Text style={styles.optionLabel}>Skip in suggestions</Text>
                <HelpText style={styles.optionHint}>Keeps these out of suggested pins and focus sessions. You can still pin or queue them by hand.</HelpText>
              </View>
              <Toggle value={excludeFromSuggestions} />
            </TouchableOpacity>
            <View style={styles.sep} />
            <TouchableOpacity
              style={styles.optionRow}
              onPress={() => { haptics.tap(); setExcludeFromNewBanner(v => !v); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="switch"
              accessibilityState={{ checked: excludeFromNewBanner }}
              accessibilityLabel="Skip in new tasks banner"
            >
              <Ionicons name="notifications-off-outline" size={18} color={excludeFromNewBanner ? colors.accent : colors.textSecondary} />
              <View style={styles.optionContent}>
                <Text style={styles.optionLabel}>Skip in new tasks banner</Text>
                <HelpText style={styles.optionHint}>Keeps these off the new tasks banner and the new dot on their row.</HelpText>
              </View>
              <Toggle value={excludeFromNewBanner} />
            </TouchableOpacity>
            <View style={styles.sep} />
            <TouchableOpacity
              style={styles.optionRow}
              onPress={() => { haptics.tap(); setSlotIn(v => !v); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="switch"
              accessibilityState={{ checked: slotIn }}
              accessibilityLabel="Wait if the day is full"
            >
              <Ionicons name="hourglass-outline" size={18} color={slotIn ? colors.accent : colors.textSecondary} />
              <View style={styles.optionContent}>
                <Text style={styles.optionLabel}>Wait if the day is full</Text>
                <HelpText style={styles.optionHint}>Moves these to the next day that isn’t full. A task can still keep its own date.</HelpText>
              </View>
              <Toggle value={slotIn} />
            </TouchableOpacity>
          </View>

          {/* Its own group rather than a fourth row in VISIBILITY, because it
              isn't a live category rule like the ones above it: it seeds the
              tasks and then stops mattering. Sitting under the schedule row it
              would read as one more thing the category does to its tasks
              every day. */}
          <Text style={[styles.groupLabel, styles.groupLabelSpaced]}>Default for new tasks</Text>
          <View style={styles.card}>
            <EditorRow
              icon="partly-sunny-outline"
              label="Time of day"
              hint="New tasks here start held back until this part of the day."
              value={segmentsSummary}
              expanded={segmentsOpen}
              onPress={toggleSegments}
              onClear={defaultSegments.length > 0 ? () => { haptics.tap(); setDefaultSegments([]); } : undefined}
            />
            {segmentsOpen && (
              <View style={styles.segmentPillRow}>
                {TIME_SEGMENTS.map(seg => {
                  const active = defaultSegments.includes(seg);
                  return (
                    <HoverTouchable
                      key={seg}
                      style={[styles.segmentPill, active && styles.segmentPillActive]}
                      onPress={() => {
                        haptics.tap();
                        setDefaultSegments(prev => (prev.includes(seg) ? [] : [seg]));
                      }}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: active }}
                      accessibilityLabel={capitalize(seg)}
                    >
                      <Text style={[styles.segmentPillText, active && styles.segmentPillTextActive]}>
                        {capitalize(seg)}
                      </Text>
                    </HoverTouchable>
                  );
                })}
              </View>
            )}
          </View>
          {/* The retroactive half, and the reason the row above is safe to be
              a mere default: changing what's already filed here is something
              the user asks for, not something a default does behind them. */}
          {pendingCount > 0 && (
            <View style={styles.applyRow}>
              <InlineAction
                label={
                  defaultSegments.length > 0
                    ? `Move ${pendingCount} existing ${pendingCount === 1 ? 'task' : 'tasks'} to ${segmentsSummary}`
                    : `Clear time of day on ${pendingCount} existing ${pendingCount === 1 ? 'task' : 'tasks'}`
                }
                icon="swap-horizontal-outline"
                onPress={applyToExisting}
              />
            </View>
          )}
        </ScrollView>

        <CategoryMarkSheet
          visible={markPickerOpen}
          value={mark}
          suggestFor={name}
          onSelect={setMark}
          onClose={() => setMarkPickerOpen(false)}
        />
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
  },
  headerTitle: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  scroll: { flex: 1 },
  scrollContent: { padding: spacing.md, paddingBottom: 120 },
  identityRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  markWell: {
    width: 56, height: 56, borderRadius: radius.md,
    alignItems: 'center', justifyContent: 'center',
  },
  emojiDisplay: { fontSize: font.xxl, textAlign: 'center' },
  nameInput: {
    flex: 1, minHeight: 56,
    ...editorTitle(colors),
    paddingVertical: spacing.sm,
  },
  identityHint: {
    color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm,
    marginTop: spacing.sm, marginBottom: spacing.lg,
  },
  groupLabel: {
    ...sectionHead(colors),
    marginBottom: spacing.sm,
  },
  groupLabelSpaced: { marginTop: spacing.lg },
  colorHint: { color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm, marginBottom: spacing.sm },
  card: { ...rowRun(spacing.md) },
  segmentPillRow: {
    flexDirection: 'row', gap: spacing.xs,
    paddingHorizontal: spacing.md, paddingBottom: spacing.sm,
  },
  segmentPill: {
    flex: 1, paddingVertical: 7, borderRadius: radius.full,
    backgroundColor: colors.bgTertiary, alignItems: 'center',
  },
  segmentPillActive: { backgroundColor: colors.accentFill },
  segmentPillText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
  segmentPillTextActive: { color: colors.onAccent, fontWeight: fontWeight.semibold },
  applyRow: { alignItems: 'flex-start', marginTop: spacing.sm, paddingHorizontal: spacing.xs },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: spacing.md },
  scheduleBody: { paddingHorizontal: spacing.md, paddingBottom: spacing.md, gap: spacing.sm },
  daysRow: { flexDirection: 'row', gap: spacing.xs, justifyContent: 'space-between' },
  dayPill: {
    flex: 1, aspectRatio: 1, maxHeight: 40, borderRadius: radius.full,
    backgroundColor: colors.bgTertiary, alignItems: 'center', justifyContent: 'center',
  },
  dayPillActive: { backgroundColor: colors.accentFill },
  dayPillText: { color: colors.text, fontSize: font.xs, fontWeight: fontWeight.medium },
  dayPillTextActive: { color: colors.onAccent, fontWeight: fontWeight.semibold },
  timePillRow: { flexDirection: 'row', gap: spacing.sm },
  timePill: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingVertical: 10,
    borderRadius: radius.full, backgroundColor: colors.bgTertiary,
    borderWidth: border.sm, borderColor: 'transparent',
  },
  // The label/value text never changes color here, so the border is the only
  // cue that isn't hue alone once grayscale accessibility mode flattens
  // accentSubtle against bgTertiary.
  timePillActive: { backgroundColor: colors.accentSubtle, borderColor: colors.accent },
  timePillLabel: { color: colors.textTertiary, fontSize: font.xs },
  timePillValue: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
  warningText: { color: colors.orangeText, fontSize: font.xs },
  optionRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.md, paddingVertical: 14,
  },
  optionContent: { flex: 1 },
  optionLabel: { color: colors.text, fontSize: font.lg },
  optionHint: { color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm, marginTop: 1 },
});
