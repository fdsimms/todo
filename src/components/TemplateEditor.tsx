import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { TaskTemplate, TemplateContainer, TemplateQuestion, TemplateSchedule, TemplateScheduleFrequency } from '../types';
import { TITLE_MAX_LENGTH } from '../types';
import { useTemplateStore } from '../store/useTemplateStore';
import { linkedTaskCounts, linkedTasksNote } from '../utils/templateLink';
import { useTemplateCategoryStore } from '../store/useTemplateCategoryStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { useShallow } from 'zustand/react/shallow';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, lineHeight, fontWeight, interaction, type Colors } from '../theme';
import { editorTitle, fieldLabel, rowRun, sectionHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { confirmDelete } from '../utils/confirmDelete';
import { findTemplatesReferencing } from '../utils/templateUtils';
import { describeQuestion, questionLabel } from '../utils/templateQuestions';
import { defaultTemplateSchedule, describeTemplateSchedule, ordinal } from '../utils/templateSchedule';
import { formatHHMM, hhmmToDate } from '../utils/clockTime';
import { CollapsibleField } from './CollapsibleField';
import { SegmentedControl } from './SegmentedControl';
import { CountStepper } from './CountStepper';
import { EditorRow } from './EditorRow';
import { InlineTimePicker } from '../screens/settings/InlineTimePicker';
import { InlineAction } from './InlineAction';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SheetHeader } from './SheetHeader';
import { EditorSheet } from './EditorSheet';
import { TemplateQuestionSheet } from './TemplateQuestionSheet';
import { TextField } from './TextField';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { Toggle } from './Toggle';
import { HelpText } from './HelpText';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from './HoverTouchable';
import { FactLines } from './FactLines';

interface Props {
  visible: boolean;
  template: TaskTemplate | null;
  onClose: () => void;
}

export function TemplateEditor({ visible, template: liveTemplate, onClose }: Props) {
  // Held past the host clearing it, so the `return null` below can't tear the
  // presented sheet out of the tree while it is still closing: every host
  // clears the template in the same commit that lowers `visible`, and that
  // unmount is the freeze CLAUDE.md's SheetModal notes describe.
  const template = useSheetSubject(liveTemplate);
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const renameTemplate = useTemplateStore(s => s.renameTemplate);
  const setTemplateCategory = useTemplateStore(s => s.setTemplateCategory);
  const setTemplateContainer = useTemplateStore(s => s.setTemplateContainer);
  const setTemplateAnchorsAreAway = useTemplateStore(s => s.setTemplateAnchorsAreAway);
  const setTemplateList = useTemplateStore(s => s.setTemplateList);
  const setSchedule = useTemplateStore(s => s.setSchedule);
  const deleteTemplate = useTaskStore(s => s.deleteTemplate);
  const templates = useTemplateStore(useShallow(s => s.templates));
  const categories = useTemplateCategoryStore(useShallow(s => s.categories));
  const addCategory = useTemplateCategoryStore(s => s.addCategory);
  const use24HourTime = useSettingsStore(s => s.use24HourTime);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [container, setContainer] = useState<TemplateContainer>('stack');
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  // Collapsed to the chosen category until tapped, like every other editor.
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [containerOpen, setContainerOpen] = useState(false);
  const [anchorsAreAway, setAnchorsAreAway] = useState(false);
  const [makesList, setMakesList] = useState(false);
  const [schedule, setScheduleDraft] = useState<TemplateSchedule | null>(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [timePickerOpen, setTimePickerOpen] = useState(false);
  const [pickerDate, setPickerDate] = useState<Date>(() => hhmmToDate('09:00'));
  // null = closed; a question = editing it; 'new' = writing one.
  const [editingQuestion, setEditingQuestion] = useState<TemplateQuestion | 'new' | null>(null);

  // Keyed on `visible` too, now that the held template survives a close: a
  // reopen on the same row has to reseed from it rather than show the last
  // opening's state.
  useEffect(() => {
    if (!visible || !template) return;
    setName(template.name);
    setCategory(template.category);
    setContainer(template.applyContainer);
    setAnchorsAreAway(template.anchorsAreAway);
    setMakesList(!!template.list);
    setScheduleDraft(template.schedule);
    setCategoryOpen(false);
    setContainerOpen(false);
    setScheduleOpen(false);
    setTimePickerOpen(false);
    setEditingQuestion(null);
  }, [visible, template]);

  const closeCategory = () => { animateLayout(); setCategoryOpen(false); };
  const closeContainer = () => { animateLayout(); setContainerOpen(false); };

  // Done can fire before the new-category field's own blur or Enter has
  // committed it — same race TaskEditor's resolveLinkUrl guards against.
  // Read the live text box instead of trusting stale `category` state.
  const resolveCategory = () => {
    const c = newCategory.trim();
    if (addingCategory && c) {
      addCategory(c);
      return c;
    }
    return category;
  };

  const saveAndClose = () => {
    if (!template) { onClose(); return; }
    const trimmed = name.trim();
    if (trimmed) renameTemplate(template.id, trimmed);
    setTemplateCategory(template.id, resolveCategory());
    setTemplateContainer(template.id, container);
    setTemplateAnchorsAreAway(template.id, anchorsAreAway);
    setTemplateList(template.id, makesList);
    setSchedule(template.id, schedule);
    onClose();
  };

  // Deleting lives here rather than on the row's swipe, so it takes a
  // deliberate trip into the editor and can spell out what breaks — a template
  // nested inside others leaves them showing a broken-reference warning.
  const handleDelete = () => {
    if (!template) return;
    haptics.warning();
    const referencing = findTemplatesReferencing(templates, template.id);
    const base = `Delete “${template.name}”? Tasks already created from it are unaffected. You can undo it right after.`;
    const linkedNote = linkedTasksNote(linkedTaskCounts(useTaskStore.getState().tasks, [template.id]).get(template.id) ?? 0);
    const message = referencing.length === 0
      ? base
      : referencing.length === 1
        ? `${base} It’s used inside “${referencing[0].name}”, which will show a warning until you remove or replace the reference.`
        : `${base} It’s used inside ${referencing.length} other templates (${referencing.map(t => t.name).join(', ')}), which will show a warning until you remove or replace the reference.`;
    confirmDelete({
      title: 'Delete template',
      message: linkedNote ? `${message} ${linkedNote}` : message,
      onConfirm: () => {
        animateLayout();
        deleteTemplate(template.id);
        onClose();
      },
    });
  };

  if (!template) return null;

  // Questions save as you go through their own sheet (see the comment on the
  // card below), so this list has to track the store rather than the `template`
  // prop, which is a draft snapshot that only catches up to the store on Done.
  const liveQuestions = templates.find(t => t.id === template.id)?.questions ?? template.questions;

  return (
    <EditorSheet
      visible={visible}
      onRequestClose={saveAndClose}
      rootStyle={styles.root}
      headerStyle={styles.header}
      scrollStyle={styles.scroll}
      scrollContentStyle={styles.scrollContent}
      header={
        <SheetHeader
          bare
          left={<SheetHeaderButton label={BUTTON_LABEL.done} onPress={saveAndClose} minWidth={40} />}
          right={
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={handleDelete}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Delete template ${template.name}`}
            >
              <Ionicons name="trash-outline" size={20} color={colors.red} />
            </HoverTouchable>
          }
        />
      }
    >
      <TextField
        style={styles.titleInput}
        value={name}
        onChangeText={setName}
        placeholder="Template name"
        placeholderTextColor={colors.textTertiary}
        multiline
        maxLength={TITLE_MAX_LENGTH}
      />

      {/* One run of rows, each its own question. */}
      <View style={styles.run}>
        <View>
          <CollapsibleField
            label="Template category"
            summary={category ?? undefined}
            hint="Groups this template with others of the same kind."
            expanded={categoryOpen}
            onToggle={() => setCategoryOpen(v => !v)}
          >
            <View style={styles.pillRow}>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                style={[styles.pill, !category && styles.pillActiveNeutral]}
                onPress={() => { haptics.tap(); setCategory(null); closeCategory(); }}
              >
                <Text style={[styles.pillText, !category && styles.pillTextActive]}>None</Text>
              </HoverTouchable>
              {categories.map(cat => (
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  key={cat.id}
                  style={[styles.pill, category === cat.name && styles.pillActiveNeutral]}
                  onPress={() => { haptics.tap(); setCategory(cat.name); closeCategory(); }}
                >
                  <Text style={[styles.pillText, category === cat.name && styles.pillTextActive]}>{cat.name}</Text>
                </HoverTouchable>
              ))}
              {addingCategory ? (
                <TextField
                  autoFocus
                  style={styles.tagInput}
                  value={newCategory}
                  onChangeText={setNewCategory}
                  onSubmitEditing={() => {
                    const c = newCategory.trim();
                    if (c) { addCategory(c); setCategory(c); closeCategory(); }
                    setNewCategory(''); setAddingCategory(false);
                  }}
                  onBlur={() => {
                    const c = newCategory.trim();
                    if (c) { addCategory(c); setCategory(c); closeCategory(); }
                    setNewCategory(''); setAddingCategory(false);
                  }}
                  placeholder="Category name"
                  placeholderTextColor={colors.textTertiary}
                  returnKeyType="done"
                  autoCapitalize="words"
                />
              ) : (
                <InlineAction icon="add" label="New" accessibilityLabel="New category" onPress={() => setAddingCategory(true)} />
              )}
            </View>
          </CollapsibleField>
        </View>

        <View style={styles.ruled}>
          <CollapsibleField
            label="When applied"
            summary={CONTAINER_LABELS[container]}
            hint="Where a run of this template puts its tasks, once you name the run."
            expanded={containerOpen}
            onToggle={() => setContainerOpen(v => !v)}
          >
            <View style={styles.pillRow}>
              {CONTAINER_OPTIONS.map(opt => (
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  key={opt}
                  style={[styles.pill, container === opt && styles.pillActiveNeutral]}
                  onPress={() => { haptics.tap(); setContainer(opt); closeContainer(); }}
                >
                  <Text style={[styles.pillText, container === opt && styles.pillTextActive]}>
                    {CONTAINER_LABELS[opt]}
                  </Text>
                </HoverTouchable>
              ))}
            </View>
            <Text style={styles.containerNote}>{CONTAINER_NOTES[container]}</Text>
            {container === 'stack' && template.itemGroups.length > 0 && (
              <Text style={styles.containerNote}>
                This template’s item groups already become stacks. A named run of it
                uses a project instead to hold them.
              </Text>
            )}
            {container === 'task' && template.itemGroups.length > 0 && (
              <Text style={styles.containerNote}>
                Every item becomes a subtask here, so this template’s
                item groups won’t form stacks.
              </Text>
            )}
          </CollapsibleField>
        </View>

        {/* Sits under "When applied" because it is the same question one step on:
            that field says where a run lands, this says what its two dates mean
            once it gets there. Nominated rather than inferred from a nights
            question — see TaskTemplate.anchorsAreAway. */}
        <View style={styles.ruled}>
          <TouchableOpacity
            style={styles.optionRow}
            onPress={() => { haptics.tap(); setAnchorsAreAway(v => !v); }}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="switch"
            accessibilityLabel="These dates are days away from home"
            accessibilityState={{ checked: anchorsAreAway }}
          >
            <Ionicons
              name="airplane-outline"
              size={18}
              color={anchorsAreAway ? colors.accent : colors.textSecondary}
            />
            <View style={styles.optionContent}>
              <Text style={styles.optionLabel}>These dates are days away from home</Text>
              <Text style={styles.optionHint}>
                {anchorsAreAway
                  ? "A run asks for Leaving and Coming back, which become the project’s away dates."
                  : 'A run asks for a start and end date. The end date becomes the project’s deadline.'}
              </Text>
            </View>
            <Toggle value={anchorsAreAway} />
          </TouchableOpacity>
        </View>

        {/* TaskTemplate.list. Only where a run makes its own project: applied
            into an existing project, that project's setting stands. */}
        {container === 'project' && (
          <View style={styles.ruled}>
            <TouchableOpacity
              style={styles.optionRow}
              onPress={() => { haptics.tap(); setMakesList(v => !v); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="switch"
              accessibilityLabel="Makes a list"
              accessibilityState={{ checked: makesList }}
            >
              <Ionicons name="list-outline" size={18} color={makesList ? colors.accent : colors.textSecondary} />
              <View style={styles.optionContent}>
                <Text style={styles.optionLabel}>Makes a list</Text>
                <HelpText style={styles.optionHint}>
                  {makesList
                    ? 'The project a run makes is a list: items to check off rather than tasks to schedule.'
                    : 'The project a run makes is an ordinary project.'}
                </HelpText>
              </View>
              <Toggle value={makesList} />
            </TouchableOpacity>
          </View>
        )}

        {/* Applies itself (#1781). Under "When applied" on purpose: that field
            says where a run lands, this one says whether a run can start without
            anyone asking, and reading them the other way round makes the second
            question hard to place. */}
        <View style={styles.ruled}>
          <CollapsibleField
            label="Applies itself"
            summary={describeTemplateSchedule(schedule, use24HourTime)}
            hint="Creates this template’s tasks on a schedule. A run starts when you next open the app on or after its day."
            expanded={scheduleOpen}
            onToggle={() => setScheduleOpen(v => !v)}
          >
            <SegmentedControl<TemplateScheduleFrequency | 'never'>
              options={FREQUENCY_OPTIONS}
              value={schedule?.frequency ?? 'never'}
              onChange={next => {
                animateLayout();
                setTimePickerOpen(false);
                setScheduleDraft(
                  next === 'never'
                    ? null
                    : { ...(schedule ?? defaultTemplateSchedule()), frequency: next }
                );
              }}
            />

            {schedule?.frequency === 'weekly' && (
              <View style={styles.scheduleControl}>
                <SegmentedControl<number>
                  label="Day"
                  columns={4}
                  options={WEEKDAY_OPTIONS}
                  value={schedule.weekday}
                  onChange={weekday => setScheduleDraft({ ...schedule, weekday })}
                />
              </View>
            )}

            {schedule?.frequency === 'yearly' && (
              <View style={styles.scheduleControl}>
                <SegmentedControl<number>
                  label="Month"
                  columns={4}
                  options={MONTH_OPTIONS}
                  value={schedule.month}
                  onChange={month => setScheduleDraft({ ...schedule, month })}
                />
              </View>
            )}

            {(schedule?.frequency === 'monthly' || schedule?.frequency === 'yearly') && (
              <View style={styles.scheduleControl}>
                <Text style={styles.scheduleLabel}>Day of the month</Text>
                <CountStepper
                  value={schedule.monthDay}
                  onChange={next => setScheduleDraft({ ...schedule, monthDay: next ?? 1 })}
                  min={1}
                  max={31}
                  label="Day of the month"
                  format={n => ordinal(n)}
                />
                <Text style={styles.containerNote}>
                  A day later than a month has runs on that month’s last day.
                </Text>
              </View>
            )}

            {schedule !== null && (
              <>
                <EditorRow
                  icon="alarm-outline"
                  label="Runs at"
                  value={formatHHMM(schedule.time)}
                  expanded={timePickerOpen}
                  onPress={() => {
                    animateLayout();
                    if (timePickerOpen) { setTimePickerOpen(false); return; }
                    setPickerDate(hhmmToDate(schedule.time));
                    setTimePickerOpen(true);
                  }}
                />
                {timePickerOpen && (
                  <InlineTimePicker
                    value={pickerDate}
                    onChange={setPickerDate}
                    onCancel={() => { animateLayout(); setTimePickerOpen(false); }}
                    onConfirm={() => {
                      animateLayout();
                      const hh = String(pickerDate.getHours()).padStart(2, '0');
                      const mm = String(pickerDate.getMinutes()).padStart(2, '0');
                      setScheduleDraft({ ...schedule, time: `${hh}:${mm}` });
                      setTimePickerOpen(false);
                    }}
                  />
                )}

                <View style={styles.scheduleControl}>
                  <Text style={styles.scheduleLabel}>Run length</Text>
                  <CountStepper
                    value={schedule.anchorSpanDays}
                    onChange={anchorSpanDays => setScheduleDraft({ ...schedule, anchorSpanDays })}
                    min={1}
                    max={365}
                    allowNull
                    emptyLabel="One day"
                    format={n => `${n} ${n === 1 ? 'night' : 'nights'}`}
                    label="Run length"
                  />
                  <Text style={styles.containerNote}>
                    Sets the run’s end date, which items can count back from and questions can
                    read as a number of nights or days.
                  </Text>
                </View>

                <Text style={styles.containerNote}>
                  Questions use their default answers, and optional items stay unchecked,
                  the same as applying this template without changing
                  anything.
                </Text>
              </>
            )}
          </CollapsibleField>
        </View>
      </View>

      {/* Questions. Their own run of rows rather than a CollapsibleField like
          the two above: those pick one value, this is a list you build — the
          same distinction the detail screen's item list makes, and the reason
          these save as you go while the fields above save on Done. */}
      <View style={[styles.run, styles.questionsCard]}>
        <Text style={styles.questionsLabel}>Questions</Text>
        <Text style={styles.containerNote}>
          Asked when you apply this template. An answer fills the blank of the same name in item
          titles, and items can be included only for certain answers.
        </Text>
        {liveQuestions.map(question => (
          <TouchableOpacity
            activeOpacity={interaction.activeOpacity}
            key={question.id}
            style={styles.questionRow}
            onPress={() => { haptics.tap(); setEditingQuestion(question); }}
            accessibilityRole="button"
            accessibilityLabel={`Edit question ${questionLabel(question)}`}
          >
            <View style={styles.questionText}>
              <Text style={styles.questionTitle} numberOfLines={1}>{questionLabel(question)}</Text>
              <FactLines style={styles.questionSub} facts={describeQuestion(question)} />
            </View>
            <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
          </TouchableOpacity>
        ))}
        <View style={[styles.pillRow, styles.newQuestionRow]}>
          <InlineAction
            icon="add"
            label="New question"
            variant="neutral"
            onPress={() => { haptics.tap(); setEditingQuestion('new'); }}
          />
        </View>
      </View>

      {/* Nested inside this sheet rather than beside it — a sibling Modal would
          ask this screen's view controller to present a second sheet while this
          one is already up (same reason GroceryCatalogSheet nests its own). */}
      <TemplateQuestionSheet
        visible={editingQuestion !== null}
        templateId={template.id}
        question={editingQuestion === 'new' ? null : editingQuestion}
        onClose={() => setEditingQuestion(null)}
      />
    </EditorSheet>
  );
}

const FREQUENCY_OPTIONS: Array<{ value: TemplateScheduleFrequency | 'never'; label: string }> = [
  { value: 'never', label: 'Never' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'yearly', label: 'Yearly' },
];

// date-fns getDay() convention, 0 = Sunday. Three letters so seven fit a
// four-column grid at 390pt without truncating.
const WEEKDAY_OPTIONS = [
  { value: 0, label: 'Sun', accessibilityLabel: 'Sunday' },
  { value: 1, label: 'Mon', accessibilityLabel: 'Monday' },
  { value: 2, label: 'Tue', accessibilityLabel: 'Tuesday' },
  { value: 3, label: 'Wed', accessibilityLabel: 'Wednesday' },
  { value: 4, label: 'Thu', accessibilityLabel: 'Thursday' },
  { value: 5, label: 'Fri', accessibilityLabel: 'Friday' },
  { value: 6, label: 'Sat', accessibilityLabel: 'Saturday' },
];

const MONTH_OPTIONS = [
  { value: 1, label: 'Jan', accessibilityLabel: 'January' },
  { value: 2, label: 'Feb', accessibilityLabel: 'February' },
  { value: 3, label: 'Mar', accessibilityLabel: 'March' },
  { value: 4, label: 'Apr', accessibilityLabel: 'April' },
  { value: 5, label: 'May', accessibilityLabel: 'May' },
  { value: 6, label: 'Jun', accessibilityLabel: 'June' },
  { value: 7, label: 'Jul', accessibilityLabel: 'July' },
  { value: 8, label: 'Aug', accessibilityLabel: 'August' },
  { value: 9, label: 'Sep', accessibilityLabel: 'September' },
  { value: 10, label: 'Oct', accessibilityLabel: 'October' },
  { value: 11, label: 'Nov', accessibilityLabel: 'November' },
  { value: 12, label: 'Dec', accessibilityLabel: 'December' },
];

const CONTAINER_OPTIONS: TemplateContainer[] = ['none', 'stack', 'project', 'task'];

const CONTAINER_LABELS: Record<TemplateContainer, string> = {
  none: 'Nothing',
  stack: 'A stack',
  project: 'A project',
  task: 'A task',
};

const CONTAINER_NOTES: Record<TemplateContainer, string> = {
  none: 'Tasks are added loose, and the run name only fills in {blanks}.',
  stack: 'Tasks are headed by a stack named after the run. Best for most templates.',
  project: 'Tasks go in a project named after the run, dated from the start and end dates you give it. Best for multi-week templates.',
  task: 'Tasks become subtasks of one task named after the run. Best for a routine you want a single checkbox for.',
};

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: spacing.md,
    gap: spacing.md,
  },
  titleInput: {
    ...editorTitle(colors),
    paddingVertical: spacing.sm,
  },
  run: { ...rowRun(spacing.md) },
  ruled: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  // The same option-row + toggle shape ProjectEditor and TaskEditor use for a
  // per-row switch. Restated here rather than shared, matching the ten files
  // that already carry it; pulling it into a primitive is its own change.
  optionRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.md, paddingVertical: 14,
  },
  optionContent: { flex: 1 },
  optionLabel: { color: colors.text, fontSize: font.lg },
  optionHint: { color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm, marginTop: 1 },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  pill: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
  },
  pillActiveNeutral: {
    backgroundColor: colors.accentFill,
  },
  pillText: {
    color: colors.text,
    fontSize: font.sm,
  },
  pillTextActive: {
    color: colors.onAccent,
    fontWeight: fontWeight.medium,
  },
  tagInput: {
    color: colors.text,
    fontSize: font.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
    minWidth: 100,
  },
  // Stacked blocks inside the schedule field: margin on both sides, since the
  // control below has no top margin of its own (see the design-system note).
  scheduleControl: {
    marginTop: spacing.md,
    marginBottom: spacing.md,
  },
  scheduleLabel: { ...fieldLabel(colors), marginBottom: spacing.sm },
  containerNote: {
    color: colors.textTertiary,
    fontSize: font.xs,
    marginTop: spacing.sm,
  },
  questionsCard: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  // The hint (or the last question row) above has no bottom margin of its own.
  newQuestionRow: {
    marginTop: spacing.md,
  },
  questionsLabel: { ...sectionHead(colors) },
  questionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
    marginTop: spacing.sm,
  },
  questionText: {
    flex: 1,
    gap: spacing.xxs,
  },
  questionTitle: {
    color: colors.text,
    fontSize: font.md,
  },
  questionSub: {
    color: colors.textTertiary,
    fontSize: font.xs,
  },
});
