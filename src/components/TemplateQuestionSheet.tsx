import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { TemplateQuestion, TemplateQuestionKind, TemplateQuestionSource } from '../types';
import { TITLE_MAX_LENGTH } from '../types';
import { useTemplateStore } from '../store/useTemplateStore';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, interaction, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { canAnswerFromOnCall } from '../utils/templateQuestions';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import { normalizePlaceholderName } from '../utils/templateUtils';
import { EditorSheet } from './EditorSheet';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SegmentedControl } from './SegmentedControl';
import { InlineAction } from './InlineAction';
import { TemplateQuestionItemsSheet } from './TemplateQuestionItemsSheet';
import { TextField } from './TextField';
import { HelpText } from './HelpText';
import { Toggle } from './Toggle';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  visible: boolean;
  templateId: string;
  /** The question being edited, or null to write a new one. */
  question: TemplateQuestion | null;
  onClose: () => void;
}

const KIND_OPTIONS: { value: TemplateQuestionKind; label: string }[] = [
  { value: 'choice', label: 'A choice' },
  { value: 'number', label: 'A number' },
  { value: 'text', label: 'Text' },
  { value: 'people', label: 'Who' },
];

const KIND_NOTES: Record<TemplateQuestionKind, string> = {
  choice: 'Pick one of the answers below. Items can be limited to certain answers.',
  number: 'Type a count. Item titles can do arithmetic on it: “Pack {nights / 2} pairs of jeans”, or cap it: “{nights + 1 max 7}”.',
  text: 'Type anything. Fills the blank of the same name in item titles and notes.',
  // Never creates a person, only picks from who's already been added — see
  // docs/arch/people.md. No "N of N" here: unlike choice, there's no fixed
  // answer list to name, and the sheet the answer is picked in says the rest.
  people: "Pick who’s coming when the template is applied. Every task the run creates names them.",
};

const SOURCE_OPTIONS: { value: TemplateQuestionSource; label: string }[] = [
  { value: 'none', label: 'Type it' },
  { value: 'nights', label: 'Nights' },
  { value: 'days', label: 'Days' },
];

const SOURCE_NOTES: Record<TemplateQuestionSource, string> = {
  none: 'The answer is typed in every time.',
  nights: 'Starts at the number of nights between the run’s start and end dates. The 3rd to the 10th is 7. You can still type over it, until the dates change.',
  days: 'Starts at the number of days between the run’s start and end dates, counting both. The 3rd to the 10th is 8. You can still type over it, until the dates change.',
};

/**
 * Write one of a template's questions — what the apply sheet asks about a run
 * before it creates anything.
 *
 * Its own sheet rather than a field inside `TemplateEditor`, because a question
 * is four decisions (what to ask, what kind of answer, what the answers are,
 * where it starts) and the editor's other fields are one apiece. The editor
 * keeps the list; this holds one row of it.
 */
export function TemplateQuestionSheet({ visible, templateId, question, onClose }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const addQuestion = useTemplateStore(s => s.addQuestion);
  const updateQuestion = useTemplateStore(s => s.updateQuestion);
  const deleteQuestion = useTemplateStore(s => s.deleteQuestion);

  const [prompt, setPrompt] = useState('');
  const [name, setName] = useState('');
  const [kind, setKind] = useState<TemplateQuestionKind>('choice');
  const [options, setOptions] = useState<string[]>([]);
  const [defaultValue, setDefaultValue] = useState('');
  const [fromDates, setFromDates] = useState<TemplateQuestionSource>('none');
  const [multiple, setMultiple] = useState(false);
  const [showForecast, setShowForecast] = useState(false);
  const [fromOnCall, setFromOnCall] = useState(false);
  const [itemsSheetVisible, setItemsSheetVisible] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setPrompt(question?.prompt ?? '');
    setName(question?.name ?? '');
    setKind(question?.kind ?? 'choice');
    setOptions(question?.options ?? ['', '']);
    setDefaultValue(question?.defaultValue ?? '');
    setFromDates(question?.fromDates ?? 'none');
    setMultiple(question?.multiple ?? false);
    setShowForecast(question?.showForecast ?? false);
    setFromOnCall(question?.fromOnCall ?? false);
    setItemsSheetVisible(false);
  }, [visible, question]);

  const setOption = (index: number, value: string) =>
    setOptions(prev => prev.map((o, i) => (i === index ? value : o)));

  const removeOption = (index: number) => {
    animateLayout();
    setOptions(prev => prev.filter((_, i) => i !== index));
  };

  const save = () => {
    const cleanedOptions = options.map(o => o.trim()).filter(Boolean);
    // A name is optional — a question can exist purely to condition items — but
    // one that's typed has to be a blank the engine will actually match again,
    // or the title keeps its literal `{2 nights}` forever. Forced empty for
    // 'people' regardless of what's typed: the field isn't even shown for that
    // kind (see above), so there's nothing here to validate.
    const cleanedName = kind !== 'people' && name.trim() ? normalizePlaceholderName(name) : '';
    if (cleanedName === null) {
      haptics.warning();
      Alert.alert(
        'That blank won’t fill in',
        'A blank’s name starts with a letter and can hold letters, numbers, spaces, hyphens and underscores. It can’t look like a sum (“nights-2”). Try “nights” or “trip type”.',
      );
      return;
    }
    // 'people' always has a prompt to fall back on requiring, since it has no
    // blank to fill in instead — "Give the question something to say" is the
    // only way this question can fail the check below.
    if (!prompt.trim() && !cleanedName) {
      haptics.warning();
      Alert.alert('Nothing to ask', 'Type the question, or name a blank for it to fill in.');
      return;
    }
    const values = {
      prompt: prompt.trim(),
      name: cleanedName,
      kind,
      options: kind === 'choice' ? cleanedOptions : [],
      defaultValue: kind === 'choice' || kind === 'people' ? '' : defaultValue.trim(),
      fromDates: kind === 'number' ? fromDates : ('none' as TemplateQuestionSource),
      multiple: kind === 'choice' && multiple,
      showForecast: kind === 'choice' && showForecast,
      // Only while the options are still a Yes and a No, so a saved flag never outlives what it needs.
      fromOnCall: fromOnCall && canAnswerFromOnCall({ kind, multiple, options: cleanedOptions }),
    };
    if (question) updateQuestion(templateId, question.id, values);
    else addQuestion(templateId, values);
    onClose();
  };

  const handleDelete = () => {
    if (!question) return;
    haptics.warning();
    confirmDelete({
      title: 'Delete this question?',
      message: 'Items that were only included for some of its answers will be included every time.',
      onConfirm: () => {
        animateLayout();
        deleteQuestion(templateId, question.id);
        onClose();
      },
    });
  };

  return (
    <EditorSheet
      visible={visible}
      onRequestClose={onClose}
      rootStyle={styles.root}
      headerStyle={styles.header}
      scrollStyle={styles.scroll}
      scrollContentStyle={styles.scrollContent}
      header={
        <SheetHeader
          bare
          title={question ? 'Edit question' : 'New question'}
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={onClose} minWidth={60} />}
          right={<SheetHeaderButton label={BUTTON_LABEL.save} onPress={save} minWidth={60} />}
        />
      }
    >
      <TextField
        style={styles.titleInput}
        value={prompt}
        onChangeText={setPrompt}
        placeholder="e.g. What kind of trip is it?"
        placeholderTextColor={colors.textTertiary}
        multiline
        maxLength={TITLE_MAX_LENGTH}
      />

      <View style={styles.sectionCard}>
        <Text style={styles.fieldLabel}>Answer</Text>
        <SegmentedControl
          options={KIND_OPTIONS}
          value={kind}
          onChange={next => { animateLayout(); setKind(next); }}
          label="Answer type"
        />
        <HelpText style={styles.note}>{KIND_NOTES[kind]}</HelpText>
      </View>

      {kind === 'choice' && (
        <View style={styles.sectionCard}>
          <Text style={styles.fieldLabel}>Answers</Text>
          <HelpText style={styles.note}>The first answer is the default.</HelpText>
          {options.map((option, index) => (
            <View key={index} style={styles.optionRow}>
              <TextField
                style={styles.optionInput}
                value={option}
                onChangeText={text => setOption(index, text)}
                placeholder={index === 0 ? 'e.g. Work' : 'e.g. Vacation'}
                placeholderTextColor={colors.textTertiary}
                maxLength={TITLE_MAX_LENGTH}
                returnKeyType="done"
                accessibilityLabel={`Answer ${index + 1}`}
              />
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => removeOption(index)}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={`Remove answer ${option || index + 1}`}
              >
                <Ionicons name="close-circle" size={20} color={colors.textTertiary} />
              </HoverTouchable>
            </View>
          ))}
          <InlineAction
            icon="add"
            label="Add answer"
            variant="neutral"
            onPress={() => { animateLayout(); setOptions(prev => [...prev, '']); }}
          />
        </View>
      )}

      {kind === 'choice' && (
        <View style={styles.sectionCard}>
          <TouchableOpacity
            style={styles.switchRow}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); setMultiple(v => !v); }}
            accessibilityRole="switch"
            accessibilityState={{ checked: multiple }}
            accessibilityLabel="Allow more than one answer"
          >
            <View style={styles.switchText}>
              <Text style={styles.switchLabel}>Allow more than one answer</Text>
              <HelpText style={styles.note}>
                A run can pick several answers. An item is checked if it is set for any of them.
              </HelpText>
            </View>
            <Toggle value={multiple} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.switchRow}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); setShowForecast(v => !v); }}
            accessibilityRole="switch"
            accessibilityState={{ checked: showForecast }}
            accessibilityLabel="Show the destination forecast"
          >
            <View style={styles.switchText}>
              <Text style={styles.switchLabel}>Show the destination forecast</Text>
              <HelpText style={styles.note}>
                Shows the forecast for the trip’s dates under this question.
                Needs a destination and dates, and Destination forecast turned on in Settings.
              </HelpText>
            </View>
            <Toggle value={showForecast} />
          </TouchableOpacity>
          {canAnswerFromOnCall({ kind, multiple, options }) && (
            <TouchableOpacity
              style={styles.switchRow}
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); setFromOnCall(v => !v); }}
              accessibilityRole="switch"
              accessibilityState={{ checked: fromOnCall }}
              accessibilityLabel="Answer from my on-call shifts"
            >
              <View style={styles.switchText}>
                <Text style={styles.switchLabel}>Answer from my on-call shifts</Text>
                <HelpText style={styles.note}>
                  Starts on Yes when the trip’s dates overlap a shift, and on No when they don’t.
                  Needs On call set up in Settings. You can still change the answer.
                </HelpText>
              </View>
              <Toggle value={fromOnCall} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {/* Which items are checked by default for which answer, all in one
          place instead of opening every item to tick its own pill. Only for
          a question that's already saved — there's no id yet to condition an
          item on until this question exists. */}
      {kind === 'choice' && question && (
        <View style={styles.sectionCard}>
          <Text style={styles.fieldLabel}>Items</Text>
          <HelpText style={styles.note}>
            Choose which items are checked by default for each answer.
          </HelpText>
          <InlineAction
            style={styles.itemsAction}
            icon="checkbox-outline"
            label="Set items for each answer"
            variant="neutral"
            onPress={() => { haptics.tap(); setItemsSheetVisible(true); }}
          />
        </View>
      )}

      {kind === 'number' && (
        <View style={styles.sectionCard}>
          <Text style={styles.fieldLabel}>Starts at</Text>
          <SegmentedControl
            options={SOURCE_OPTIONS}
            value={fromDates}
            onChange={next => { animateLayout(); setFromDates(next); }}
            label="Where the number starts"
          />
          <HelpText style={styles.note}>{SOURCE_NOTES[fromDates]}</HelpText>
        </View>
      )}

      {kind !== 'choice' && kind !== 'people' && fromDates === 'none' && (
        <View style={styles.sectionCard}>
          <Text style={styles.fieldLabel}>Default</Text>
          <TextField
            style={styles.valueInput}
            value={defaultValue}
            onChangeText={setDefaultValue}
            placeholder={kind === 'number' ? 'e.g. 3' : 'e.g. Portland'}
            placeholderTextColor={colors.textTertiary}
            keyboardType={kind === 'number' ? 'number-pad' : 'default'}
            maxLength={TITLE_MAX_LENGTH}
            returnKeyType="done"
          />
          <HelpText style={styles.note}>Leave empty to start blank.</HelpText>
        </View>
      )}

      {/* A people question fills no blank — its answer is a set of ids, not
          text a title could sensibly inline (see personIdsForAnswers). */}
      {kind !== 'people' && (
        <View style={styles.sectionCard}>
          <Text style={styles.fieldLabel}>Fills the blank</Text>
          <View style={styles.blankRow}>
            <Text style={styles.brace}>{'{'}</Text>
            <TextField
              style={styles.valueInput}
              value={name}
              onChangeText={setName}
              placeholder="e.g. nights"
              placeholderTextColor={colors.textTertiary}
              autoCapitalize="none"
              maxLength={TITLE_MAX_LENGTH}
              returnKeyType="done"
              accessibilityLabel="Blank this question fills"
            />
            <Text style={styles.brace}>{'}'}</Text>
          </View>
          <HelpText style={styles.note}>
            The answer fills this blank in item titles. Leave it empty for a
            question that only decides which items are included.
          </HelpText>
        </View>
      )}

      {question && (
        <TouchableOpacity
          activeOpacity={interaction.activeOpacity}
          style={styles.deleteRow}
          onPress={handleDelete}
          accessibilityRole="button"
          accessibilityLabel="Delete question"
        >
          <Ionicons name="trash-outline" size={18} color={colors.red} />
          <Text style={styles.deleteLabel}>Delete question</Text>
        </TouchableOpacity>
      )}

      {/* Nested inside this sheet rather than beside it — a sibling Modal
          would ask this screen's view controller to present a second sheet
          while this one is already up (same reason TemplateEditor nests this
          sheet, and GroceryCatalogSheet nests its own). */}
      {question && (
        <TemplateQuestionItemsSheet
          visible={itemsSheetVisible}
          templateId={templateId}
          question={question}
          onClose={() => setItemsSheetVisible(false)}
        />
      )}
    </EditorSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  itemsAction: { alignSelf: 'flex-end', marginTop: spacing.xs },
  root: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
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
    paddingBottom: spacing.xl,
  },
  titleInput: {
    color: colors.text,
    fontSize: font.xl,
    fontWeight: fontWeight.semibold,
    paddingVertical: spacing.sm,
  },
  sectionCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  fieldLabel: { ...fieldLabel(colors) },
  note: {
    color: colors.textTertiary,
    fontSize: font.xs,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  switchText: {
    flex: 1,
    gap: spacing.xxs,
  },
  switchLabel: {
    color: colors.text,
    fontSize: font.md,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  optionInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.bgTertiary,
  },
  blankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  brace: {
    color: colors.textTertiary,
    fontSize: font.md,
  },
  valueInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.bgTertiary,
  },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  deleteLabel: {
    color: colors.redText,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
});
