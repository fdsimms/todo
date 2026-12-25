import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { CategoryName } from './CategoryMark';
import type { Effort, Priority, TitleRule, TitleRuleMatch } from '../types';
import { PRIORITY_LABELS } from '../types';
import { effortTimeLabel } from '../utils/effort';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, lineHeight, interaction, type Colors } from '../theme';
import { sheetHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { tagColor } from '../utils/tagColor';
import { categoryLabel } from '../utils/categoryLabel';
import {
  KEYWORD_MAX_LENGTH, MIN_KEYWORD_LENGTH,
  emptyTitleRule, normalizeKeywords, resolveTitleRules, titleRuleIsUseless,
} from '../utils/titleRules';
import { linkAppLabel } from '../constants/linkApps';
import { useSavedLinks } from '../hooks/useSavedLinks';
import { askAboutLink, deferForLinkAnswer, linkNeedsAnswer, settledLink } from '../utils/linkCleanPrompt';
import { LinkFieldActions, SavedLinksHint } from './SavedLinkParts';
import { useTaskStore } from '../store/useTaskStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useCategoryStore } from '../store/useCategoryStore';
import { useProjectStore } from '../store/useProjectStore';
import { useShallow } from 'zustand/react/shallow';
import { PRIORITY_SEGMENTS } from '../utils/prioritySegments';
import { SegmentedControl, type SegmentOption } from './SegmentedControl';
import { CollapsibleField } from './CollapsibleField';
import { InlineAction } from './InlineAction';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { EditorSheet } from './EditorSheet';
import { TextField } from './TextField';
import { Toggle } from './Toggle';
import { BUTTON_LABEL } from '../copy/shared';
import { FieldLabel } from './FieldLabel';
import { RotatingChevron } from './RotatingChevron';
import { animateLayout } from '../utils/layoutAnimation';
import { HoverTouchable } from './HoverTouchable';

const NO_TAGS: string[] = [];

type FieldKey = 'category' | 'project' | 'tags' | 'priority' | 'effort' | 'link';

const MATCH_OPTIONS: SegmentOption<TitleRuleMatch>[] = [
  { value: 'startsWith', label: 'Starts with' },
  { value: 'contains', label: 'Contains' },
];

const EFFORT_OPTIONS: SegmentOption<Effort>[] =
  ([0, 1, 2, 3, 4, 5, 6] as Effort[]).map(value => ({ value, label: value === 0 ? 'None' : effortTimeLabel(value, '') }));

interface Props {
  visible: boolean;
  /** The rule being edited, or null for a new one. */
  rule: TitleRule | null;
  onSave: (rule: TitleRule) => void;
  onDelete?: () => void;
  onClose: () => void;
}

/**
 * One title rule: the words that trigger it on the left, what it files a task
 * as on the right.
 *
 * Shaped like `FollowUpTaskSheet` — the same question ("what will this task look
 * like when something else fills it in") answered from the same primitives, so
 * the two forms can't drift into two idioms for one job. What it deliberately
 * doesn't borrow is that sheet's notes and subtasks: see `TitleRule` for why a
 * rule that writes a task's contents is a template.
 *
 * **Nothing is saved until the rule can actually do something.** A rule needs
 * both a keyword to fire on and a field to fill, and the two halves fail
 * differently enough to be worth saying separately — hence the footer line,
 * which names whichever half is still missing rather than greying out Done
 * with no explanation.
 */
export function TitleRuleSheet({ visible, rule, onSave, onDelete, onClose }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // Only while open, as quick add does: collecting them is a pass over every task.
  const allTags = useTaskStore(useShallow(s => (visible ? s.allTags() : NO_TAGS)));
  const allCategories = useTaskStore(useShallow(s => s.allCategories()));
  const categories = useCategoryStore(useShallow(s => s.categories));
  const projects = useProjectStore(useShallow(s => s.projects.filter(p => !p.archived)));
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);

  const [draft, setDraft] = useState<TitleRule>(emptyTitleRule);
  const [keywordInput, setKeywordInput] = useState('');
  const [openFields, setOpenFields] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [addingTag, setAddingTag] = useState(false);
  const [newTag, setNewTag] = useState('');
  const [customLinkText, setCustomLinkText] = useState('');

  // Seeded when the sheet opens rather than on `rule` changing: the save hands
  // a fresh object back up, and re-seeding from it mid-edit would fight
  // whatever is being typed. Same call FollowUpTaskSheet makes.
  useEffect(() => {
    if (!visible) return;
    setDraft(rule ?? emptyTitleRule());
    setKeywordInput('');
    setOpenFields({});
    setAddingTag(false);
    setNewTag('');
    setCustomLinkText('');
    // `rule` is deliberately not a dependency — see above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const patch = (fields: Partial<TitleRule>) => setDraft(prev => ({ ...prev, ...fields }));

  const fieldOpen = (key: FieldKey) => openFields[key] ?? false;
  // The app shortcuts stay folded unless the rule's link already is one: most links are a web address.
  const [linkAppsOpen, setLinkAppsOpen] = useState(false);
  const savedLinks = useSavedLinks(kitchenEnabled, fieldOpen('link'));
  const toggleField = (key: FieldKey) => setOpenFields(prev => ({ ...prev, [key]: !(prev[key] ?? false) }));
  const closeField = (key: FieldKey) => setOpenFields(prev => ({ ...prev, [key]: false }));

  const commitKeyword = () => {
    const next = normalizeKeywords([...draft.keywords, keywordInput]);
    if (next.length > draft.keywords.length) haptics.tap();
    patch({ keywords: next });
    setKeywordInput('');
  };

  const addTagFromInput = () => {
    const t = newTag.trim();
    if (t && !draft.tags.includes(t)) patch({ tags: [...draft.tags, t] });
    setNewTag('');
    setAddingTag(false);
  };

  // Same live-read-over-committed-state deal as the keyword input below —
  // typing a custom URL and tapping Done never goes through the field's own
  // onBlur, so what's on screen is `customLinkText`, not yet `draft.linkUrl`.
  const commitCustomLink = () => {
    const typed = customLinkText.trim();
    const finish = (t: string) => { patch({ linkUrl: t || null }); closeField('link'); };
    if (linkNeedsAnswer(savedLinks.saved, typed, draft.linkUrl)) void askAboutLink(typed).then(finish);
    else finish(settledLink(typed));
  };
  const typedLinkUrl = settledLink(customLinkText);
  const effectiveLinkUrl = fieldOpen('link') && typedLinkUrl ? typedLinkUrl : draft.linkUrl;

  // Includes whatever is still sitting in the input. Pressing Done blurs the
  // field, and the commit that blur triggers is a state update this render
  // hasn't seen — so reading only `draft.keywords` here would both grey Done
  // out under a perfectly good keyword and then drop it on save.
  const keywords = normalizeKeywords([...draft.keywords, keywordInput]);
  const blocked = titleRuleIsUseless({ ...draft, keywords, linkUrl: effectiveLinkUrl })
    ? keywords.length === 0
      ? 'Add a word for this rule to look for.'
      : 'Pick at least one thing for this rule to set.'
    : null;

  // Runs the rule the user is writing against a title built from its own first
  // keyword, so "Remove the word from the title" shows what it does instead of
  // describing it. Only ever shown once the rule is savable — a preview of a
  // rule that can't fire is noise on top of the reason it can't.
  const strippedExample = useMemo(() => {
    if (blocked || !draft.stripKeyword) return null;
    const sample = `${keywords[0]} the client lunch`;
    const fill = resolveTitleRules(sample, [{ ...draft, keywords }]);
    return fill && fill.cleanTitle !== sample ? { from: sample, to: fill.cleanTitle } : null;
  }, [blocked, draft, keywords]);

  const save = () => {
    if (blocked) return;
    if (fieldOpen('link') && deferForLinkAnswer(savedLinks.saved, customLinkText, draft.linkUrl, save)) return;
    // A tag typed but not submitted counts, for the same reason a keyword does
    // (see `keywords` above) — Done blurs the field, and the commit that blur
    // triggers hasn't landed in `draft` yet.
    const pendingTag = newTag.trim();
    const tags = pendingTag && !draft.tags.includes(pendingTag)
      ? [...draft.tags, pendingTag]
      : draft.tags;
    onSave({ ...draft, keywords, tags, linkUrl: effectiveLinkUrl });
    onClose();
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
          title={rule ? 'Edit rule' : 'New rule'}
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={onClose} minWidth={64} />}
          right={<SheetHeaderButton label={BUTTON_LABEL.done} onPress={save} disabled={!!blocked} minWidth={64} />}
        />
      }
    >
      <Text style={styles.groupLabel}>When a title…</Text>
      <View style={styles.sectionCard}>
        <View style={styles.matchRow}>
          <SegmentedControl
            label="Match"
            value={draft.match}
            onChange={match => patch({ match })}
            options={MATCH_OPTIONS}
          />
        </View>
        <View style={styles.cardSep} />
        <View style={styles.keywordSection}>
          <View style={styles.tagRow}>
            {normalizeKeywords(draft.keywords).map(keyword => (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                key={keyword}
                style={styles.keywordChip}
                onPress={() => { haptics.tap(); patch({ keywords: draft.keywords.filter(k => k !== keyword) }); }}
                accessibilityRole="button"
                accessibilityLabel={`Remove keyword ${keyword}`}
              >
                <Text style={styles.keywordChipText}>{keyword}</Text>
                <Ionicons name="close" size={12} color={colors.accent} />
              </HoverTouchable>
            ))}
            <TextField
              style={styles.keywordInput}
              value={keywordInput}
              onChangeText={setKeywordInput}
              onSubmitEditing={commitKeyword}
              onBlur={commitKeyword}
              placeholder={draft.keywords.length === 0 ? 'e.g. expense' : 'e.g. reimburse'}
              placeholderTextColor={colors.textTertiary}
              maxLength={KEYWORD_MAX_LENGTH}
              returnKeyType="done"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              accessibilityLabel="Add a word this rule looks for"
            />
          </View>
          <Text style={styles.keywordHint}>
            Matches whole words, ignoring capitals.
            “expense” doesn’t match “expensive” or “expenses”, so add each form you need.
            Each word needs at least{' '}
            {MIN_KEYWORD_LENGTH} letters.
          </Text>
        </View>
      </View>

      <Text style={styles.groupLabel}>…file it as</Text>
      <View style={styles.sectionCard}>
        <CollapsibleField
          label="Category"
          summary={draft.category ? categoryLabel(draft.category, categories) : undefined}
          emptySummary="Not set"
          hint="Where a matching task is filed, unless you pick a category yourself when adding it."
          expanded={fieldOpen('category')}
          onToggle={() => toggleField('category')}
        >
          <View style={styles.pillRow}>
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              style={[styles.pill, !draft.category && styles.pillActive]}
              onPress={() => { haptics.tap(); patch({ category: null }); closeField('category'); }}
            >
              <Text style={[styles.pillText, !draft.category && styles.pillTextActive]}>Not set</Text>
            </HoverTouchable>
            {allCategories.map(cat => (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                key={cat}
                style={[styles.pill, draft.category === cat && styles.pillActive]}
                onPress={() => { haptics.tap(); patch({ category: cat }); closeField('category'); }}
              >
                <Text style={[styles.pillText, draft.category === cat && styles.pillTextActive]}>
                  <CategoryName name={cat} />
                </Text>
              </HoverTouchable>
            ))}
          </View>
        </CollapsibleField>

        {projects.length > 0 && (
          <>
            <View style={styles.cardSep} />
            <CollapsibleField
              label="Project"
              summary={projects.find(p => p.id === draft.projectId)?.title}
              emptySummary="Not set"
              hint="Matching tasks added in quick add go into this project. Tasks captured without a screen, like dictated reminders, go to your Inbox instead."
              expanded={fieldOpen('project')}
              onToggle={() => toggleField('project')}
            >
              <View style={styles.pillRow}>
                <HoverTouchable
                  activeOpacity={interaction.activeOpacity}
                  style={[styles.pill, !draft.projectId && styles.pillActive]}
                  onPress={() => { haptics.tap(); patch({ projectId: null }); closeField('project'); }}
                >
                  <Text style={[styles.pillText, !draft.projectId && styles.pillTextActive]}>Not set</Text>
                </HoverTouchable>
                {projects.map(p => (
                  <HoverTouchable
                    activeOpacity={interaction.activeOpacity}
                    key={p.id}
                    style={[styles.pill, draft.projectId === p.id && styles.pillActive]}
                    onPress={() => { haptics.tap(); patch({ projectId: p.id }); closeField('project'); }}
                  >
                    <Text style={[styles.pillText, draft.projectId === p.id && styles.pillTextActive]}>{p.title}</Text>
                  </HoverTouchable>
                ))}
              </View>
            </CollapsibleField>
          </>
        )}

        <View style={styles.cardSep} />

        <CollapsibleField
          label="Tags"
          summary={draft.tags.length > 0 ? draft.tags.join(', ') : undefined}
          emptySummary="Not set"
          hint="Added to the task’s existing tags."
          expanded={fieldOpen('tags')}
          onToggle={() => toggleField('tags')}
        >
          <View style={styles.tagRow}>
            {draft.tags.map(tag => (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                key={tag}
                style={[styles.tagChip, { backgroundColor: tagColor(tag) + '33' }]}
                onPress={() => { haptics.tap(); patch({ tags: draft.tags.filter(t => t !== tag) }); }}
                accessibilityRole="button"
                accessibilityLabel={`Remove tag ${tag}`}
              >
                <View style={[styles.tagDot, { backgroundColor: tagColor(tag) }]} />
                <Text style={[styles.tagChipText, { color: tagColor(tag) }]}>{tag}</Text>
                <Ionicons name="close" size={12} color={tagColor(tag)} />
              </HoverTouchable>
            ))}
            {addingTag ? (
              <TextField
                autoFocus
                style={styles.tagInput}
                value={newTag}
                onChangeText={setNewTag}
                onSubmitEditing={addTagFromInput}
                onBlur={addTagFromInput}
                placeholder="Tag name"
                placeholderTextColor={colors.textTertiary}
                returnKeyType="done"
                autoCapitalize="none"
              />
            ) : (
              <InlineAction icon="add" label="Add tag" variant="neutral" onPress={() => setAddingTag(true)} />
            )}
          </View>
          {allTags.filter(t => !draft.tags.includes(t)).length > 0 && (
            <View style={styles.tagSuggestions}>
              {allTags.filter(t => !draft.tags.includes(t)).slice(0, 6).map(tag => (
                <TouchableOpacity
                  activeOpacity={interaction.activeOpacity}
                  key={tag}
                  style={styles.tagSuggestion}
                  onPress={() => patch({ tags: [...draft.tags, tag] })}
                >
                  <Text style={styles.tagSuggestionText}>{tag}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </CollapsibleField>

        <View style={styles.cardSep} />

        <CollapsibleField
          label="Priority"
          summary={draft.priority > 0 ? PRIORITY_LABELS[draft.priority] : undefined}
          emptySummary="Not set"
          hint="Ranks a matching task against everything else on its day."
          expanded={fieldOpen('priority')}
          onToggle={() => toggleField('priority')}
        >
          <SegmentedControl
            label="Priority"
            value={draft.priority}
            onChange={(priority: Priority) => { patch({ priority }); closeField('priority'); }}
            columns={3}
            options={PRIORITY_SEGMENTS}
          />
        </CollapsibleField>

        <View style={styles.cardSep} />

        <CollapsibleField
          label="Effort"
          summary={draft.effort > 0 ? effortTimeLabel(draft.effort, '') : undefined}
          emptySummary="Not set"
          expanded={fieldOpen('effort')}
          onToggle={() => toggleField('effort')}
        >
          <SegmentedControl
            label="Effort"
            value={draft.effort}
            onChange={(effort: Effort) => { patch({ effort }); closeField('effort'); }}
            columns={4}
            options={EFFORT_OPTIONS}
          />
        </CollapsibleField>

        <View style={styles.cardSep} />

        <CollapsibleField
          label="Link"
          summary={draft.linkUrl ? linkAppLabel(draft.linkUrl, savedLinks.saved) : undefined}
          emptySummary="Not set"
          expanded={fieldOpen('link')}
          onToggle={() => {
            if (!fieldOpen('link') && draft.linkUrl && !savedLinks.isChip(draft.linkUrl)) {
              setCustomLinkText(draft.linkUrl);
            }
            if (!fieldOpen('link')) {
              setLinkAppsOpen(!!draft.linkUrl && savedLinks.isChip(draft.linkUrl));
            }
            toggleField('link');
          }}
        >
          <FieldLabel>Web address</FieldLabel>
          <View style={styles.linkCustomRow}>
            <Ionicons name="globe-outline" size={16} color={colors.textSecondary} />
            <TextField
              style={styles.linkCustomInput}
              value={customLinkText}
              onChangeText={setCustomLinkText}
              onSubmitEditing={commitCustomLink}
              onBlur={commitCustomLink}
              placeholder="e.g. https://... or app://"
              placeholderTextColor={colors.textTertiary}
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              returnKeyType="done"
              accessibilityLabel="Custom link URL this rule sets"
            />
          </View>
          <LinkFieldActions
            links={savedLinks}
            typed={customLinkText}
            current={draft.linkUrl}
            onSet={commitCustomLink}
            style={styles.linkFieldActions}
          />

          <TouchableOpacity
            activeOpacity={interaction.activeOpacity}
            style={styles.linkAppsToggle}
            onPress={() => { haptics.tap(); animateLayout(); setLinkAppsOpen(v => !v); }}
            accessibilityRole="button"
            accessibilityLabel="Open an app"
            accessibilityState={{ expanded: linkAppsOpen }}
          >
            <Text style={styles.linkAppsToggleText}>Or open an app</Text>
            <RotatingChevron open={linkAppsOpen} size={14} color={colors.textSecondary} />
          </TouchableOpacity>
          {linkAppsOpen && (
          <View style={styles.pillRow}>
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              style={[styles.pill, !draft.linkUrl && styles.pillActive]}
              onPress={() => { haptics.tap(); patch({ linkUrl: null }); setCustomLinkText(''); closeField('link'); }}
            >
              <Text style={[styles.pillText, !draft.linkUrl && styles.pillTextActive]}>Not set</Text>
            </HoverTouchable>
            {savedLinks.chips.map(app => (
              <TouchableOpacity
                activeOpacity={interaction.activeOpacity}
                key={app.scheme}
                style={[styles.linkAppChip, draft.linkUrl === app.scheme && styles.linkAppChipActive]}
                onPress={() => { haptics.tap(); patch({ linkUrl: app.scheme }); setCustomLinkText(''); closeField('link'); }}
                onLongPress={app.saved ? () => savedLinks.manage(app) : undefined}
                delayLongPress={interaction.delayLongPress}
              >
                <Ionicons
                  name={app.icon as never}
                  size={13}
                  color={draft.linkUrl === app.scheme ? colors.onAccent : colors.textSecondary}
                />
                <Text style={[styles.linkAppChipText, draft.linkUrl === app.scheme && styles.linkAppChipTextActive]}>
                  {app.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          )}
          {linkAppsOpen && <SavedLinksHint links={savedLinks} />}
        </CollapsibleField>
      </View>

      <View style={styles.sectionCard}>
        <TouchableOpacity
          style={styles.optionRow}
          onPress={() => { haptics.tap(); patch({ stripKeyword: !draft.stripKeyword }); }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="switch"
          accessibilityLabel="Remove the word from the title"
          accessibilityState={{ checked: draft.stripKeyword }}
        >
          <Ionicons
            name="cut-outline"
            size={18}
            color={draft.stripKeyword ? colors.accent : colors.textSecondary}
          />
          <View style={styles.optionContent}>
            <Text style={styles.optionLabel}>Remove the word from the title</Text>
            <Text style={styles.optionHint}>
              {strippedExample
                ? `“${strippedExample.from}” is saved as “${strippedExample.to}”`
                : 'The matched word is removed from the title, unless that would leave it empty.'}
            </Text>
          </View>
          <Toggle value={draft.stripKeyword} onColor={colors.orange} />
        </TouchableOpacity>
        <View style={styles.cardSep} />
        <TouchableOpacity
          style={styles.optionRow}
          onPress={() => { haptics.tap(); patch({ enabled: !draft.enabled }); }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="switch"
          accessibilityLabel="Rule is on"
          accessibilityState={{ checked: draft.enabled }}
        >
          <Ionicons
            name="power-outline"
            size={18}
            color={draft.enabled ? colors.accent : colors.textSecondary}
          />
          <View style={styles.optionContent}>
            <Text style={styles.optionLabel}>Rule is on</Text>
            <Text style={styles.optionHint}>
              {draft.enabled
                ? 'Applied to new tasks as you type them'
                : 'Kept in the list but not applied to new tasks'}
            </Text>
          </View>
          <Toggle value={draft.enabled} onColor={colors.orange} />
        </TouchableOpacity>
      </View>

      {!!blocked && <Text style={styles.blockedNote}>{blocked}</Text>}

      {!!onDelete && (
        <TouchableOpacity
          style={styles.deleteRow}
          onPress={() => { haptics.warning(); onDelete(); onClose(); }}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel="Delete this rule"
        >
          <Text style={styles.deleteText}>Delete rule</Text>
        </TouchableOpacity>
      )}
    </EditorSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
  },
  scroll: { flex: 1 },
  scrollContent: { paddingTop: spacing.md, paddingBottom: 120 },
  groupLabel: {
    ...sheetHead(colors),
    marginHorizontal: spacing.md,
    marginBottom: spacing.xs,
  },
  sectionCard: {
    marginHorizontal: spacing.md, marginBottom: spacing.lg,
    backgroundColor: colors.bgSecondary, borderRadius: radius.md, overflow: 'hidden',
  },
  cardSep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator },
  matchRow: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  keywordSection: { paddingHorizontal: spacing.md, paddingVertical: spacing.md },
  keywordChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 5,
    borderRadius: radius.full, backgroundColor: colors.accentTint + '22',
  },
  keywordChipText: { color: colors.accent, fontSize: font.sm, fontWeight: '500' },
  keywordInput: {
    color: colors.text, fontSize: font.sm,
    borderBottomWidth: 1, borderBottomColor: colors.accent,
    paddingVertical: 4, paddingHorizontal: 4, minWidth: 110,
  },
  keywordHint: { color: colors.textTertiary, fontSize: font.xs, marginTop: spacing.sm, lineHeight: 16 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  pill: {
    paddingHorizontal: 14, paddingVertical: 8,
    borderRadius: radius.full, backgroundColor: colors.bgTertiary, alignItems: 'center',
  },
  pillActive: { backgroundColor: colors.bgQuaternary },
  pillText: { color: colors.text, fontSize: font.sm, fontWeight: '500' },
  pillTextActive: { color: colors.text, fontWeight: '600' },
  linkAppChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 7,
    borderRadius: radius.full, backgroundColor: colors.bgTertiary,
  },
  linkAppChipActive: { backgroundColor: colors.accentFill },
  linkAppChipText: { color: colors.textSecondary, fontSize: font.sm, fontWeight: '500' },
  linkAppChipTextActive: { color: colors.onAccent, fontWeight: '600' },
  linkAppsToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  linkAppsToggleText: { color: colors.textSecondary, fontSize: font.sm, fontWeight: '500' },
  linkCustomRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingTop: spacing.sm,
  },
  linkFieldActions: { paddingTop: spacing.sm },
  linkCustomInput: {
    flex: 1, color: colors.text, fontSize: font.sm,
    borderBottomWidth: 1, borderBottomColor: colors.accent,
    paddingVertical: 4,
  },
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, alignItems: 'center' },
  tagChip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.full,
  },
  tagDot: { width: 6, height: 6, borderRadius: 3 },
  tagChipText: { fontSize: font.sm, fontWeight: '500' },
  tagInput: {
    color: colors.text, fontSize: font.sm,
    borderBottomWidth: 1, borderBottomColor: colors.accent,
    paddingVertical: 4, paddingHorizontal: 4, minWidth: 80,
  },
  tagSuggestions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: spacing.sm },
  tagSuggestion: {
    paddingHorizontal: 8, paddingVertical: 3,
    borderRadius: radius.full, backgroundColor: colors.bgTertiary,
  },
  tagSuggestionText: { color: colors.textSecondary, fontSize: font.xs },
  optionRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.md, paddingVertical: 13,
  },
  optionContent: { flex: 1 },
  optionLabel: { color: colors.text, fontSize: font.lg },
  optionHint: { color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm, marginTop: 1 },
  blockedNote: {
    color: colors.textTertiary, fontSize: font.xs,
    marginHorizontal: spacing.md + spacing.xs, marginBottom: spacing.lg,
  },
  deleteRow: {
    marginHorizontal: spacing.md, marginBottom: spacing.lg,
    backgroundColor: colors.bgSecondary, borderRadius: radius.md,
    paddingVertical: 13, alignItems: 'center',
  },
  deleteText: { color: colors.redText, fontSize: font.md },
});
