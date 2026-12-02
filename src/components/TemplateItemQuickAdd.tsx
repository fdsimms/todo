import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Alert,
  Animated,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput, View,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { SafeBlurView } from './SafeBlurView';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, border, animation, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import { categoryLabel } from '../utils/categoryLabel';
import { formatOffsetWithAnchor } from '../utils/templateUtils';
import { useTaskStore } from '../store/useTaskStore';
import { useCategoryStore } from '../store/useCategoryStore';
import { useTemplateStore } from '../store/useTemplateStore';
import { useShallow } from 'zustand/react/shallow';
import type { Priority, TemplateAnchor, TemplateItem } from '../types';
import { PRIORITY_COLORS, TITLE_MAX_LENGTH } from '../types';
import { SegmentedControl } from './SegmentedControl';
import { SheetScrim } from './SheetScrim';
import { PRIORITY_SEGMENTS } from '../utils/prioritySegments';
import { TextField } from './TextField';
import { cleanPastedLines } from '../utils/pastedLines';
import { overlayCard } from '../utils/frameWidth';
import { HoverTouchable } from './HoverTouchable';
import { landingDuration } from '../utils/linkLanding';

/** Same short labels the main quick add uses, so the two priority rows read alike. */
const PRIORITY_LABELS_SHORT = ['None', 'Low', 'Med', 'High', 'Urgent'] as const;

type ActivePanel = 'when' | 'priority' | 'category' | null;

interface Props {
  visible: boolean;
  templateId: string;
  /** Named on the chip above the field so it's obvious what's being added to. */
  templateName: string;
  onClose: () => void;
  /** Hand off to the full TemplateItemEditor pre-filled with what's entered so far. */
  onOpenFull: (draft: Partial<TemplateItem>) => void;
  /** Close this sheet and open the nested-template picker instead of adding a plain item. */
  onAddNested: () => void;
  onCreated?: (item: TemplateItem) => void;
}

/**
 * Quick add for a template item — the same sheet as QuickAddModal /
 * QuickAddNameSheet, with the template's own fields on the toolbar: a centered
 * card that springs in over a blurred backdrop, a title field with the round
 * accent submit button beside it, icon-only attribute chips that grow a label
 * once set, and inline panels under them.
 *
 * Two mechanics come with that shell and are load-bearing, not decoration:
 *
 * - **The keyboard is answered by an Animated offset, not a
 *   KeyboardAvoidingView.** This sheet used to be bottom-anchored inside a
 *   `KeyboardAvoidingView`, which is the one layout in the app that can leave
 *   its own confirm button under the keyboard.
 * - **`animationType="none"`, with the fade driven here.** Handing off to the
 *   full editor or the nested-template picker presents a `pageSheet` Modal the
 *   moment this one closes; a UIKit-animated dismissal is still in flight at
 *   that point and the presentation is silently dropped, so "More details" and
 *   "Nest a template" did nothing at all. `dismiss(after)` runs the handoff
 *   after this sheet has gone, exactly as QuickAddNameSheet does.
 */
export function TemplateItemQuickAdd({ visible, templateId, templateName, onClose, onOpenFull, onAddNested, onCreated }: Props) {
  const tripTemplate = useTemplateStore(st => st.templates.find(t => t.id === templateId)?.anchorsAreAway ?? false);
  const colors = useColors();
  const { isDark, shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const allCategories = useTaskStore(useShallow(s => s.allCategories()));
  const categories = useCategoryStore(useShallow(s => s.categories));
  const addItem = useTemplateStore(s => s.addItem);
  const inputRef = useRef<TextInput>(null);

  const scaleAnim = useRef(new Animated.Value(0.95)).current;
  const translateYAnim = useRef(new Animated.Value(16)).current;
  const sheetOpacity = useRef(new Animated.Value(0)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  // The sheet glides to its new centered resting spot on its own spring rather
  // than tracking the keyboard 1:1 — same as the other quick adds.
  const keyboardOffsetAnim = useRef(new Animated.Value(0)).current;

  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<Priority>(0);
  const [category, setCategory] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<TemplateAnchor>('start');
  const [dueOffsetDays, setDueOffsetDays] = useState<number | null>(null);
  const [optional, setOptional] = useState(false);
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  // How many items this open of the sheet has added. The sheet stays open
  // after each one, since a template is a list and is usually built several
  // items at a time; the count says each Return landed.
  const [addedCount, setAddedCount] = useState(0);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, e => {
      const height = e.endCoordinates?.height ?? 0;
      Animated.spring(keyboardOffsetAnim, {
        toValue: -height / 2, ...animation.spring.smooth, useNativeDriver: true,
      }).start();
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      Animated.spring(keyboardOffsetAnim, {
        toValue: 0, ...animation.spring.smooth, useNativeDriver: true,
      }).start();
    });
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  useEffect(() => {
    if (!visible) return;
    setTitle('');
    setAddedCount(0);
    setPriority(0);
    setCategory(null);
    setAnchor('start');
    setDueOffsetDays(null);
    setOptional(false);
    setActivePanel(null);
    scaleAnim.setValue(0.95);
    translateYAnim.setValue(16);
    sheetOpacity.setValue(0);
    backdropOpacity.setValue(0);
    keyboardOffsetAnim.setValue(0);
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 1, ...animation.spring.smooth, useNativeDriver: true }),
      Animated.spring(translateYAnim, { toValue: 0, ...animation.spring.smooth, useNativeDriver: true }),
      Animated.timing(sheetOpacity, { toValue: 1, duration: animation.duration.normal, useNativeDriver: true }),
      Animated.timing(backdropOpacity, { toValue: 1, duration: animation.duration.normal, useNativeDriver: true }),
    ]).start();
    // Focus (and the keyboard's own slide-up) starts alongside the sheet
    // animation rather than after it, so the keyboard is up sooner — same
    // fix as QuickAddModal's (#1210).
    inputRef.current?.focus();
  }, [visible]);

  /** Fades the sheet out, closes it, then runs `after` — see the note above. */
  const dismiss = (after?: () => void) => {
    Keyboard.dismiss();
    Animated.parallel([
      Animated.timing(scaleAnim, { toValue: 0.95, duration: landingDuration(animation.duration.dismiss), useNativeDriver: true }),
      Animated.timing(sheetOpacity, { toValue: 0, duration: landingDuration(animation.duration.dismiss), useNativeDriver: true }),
      Animated.timing(backdropOpacity, { toValue: 0, duration: landingDuration(animation.duration.fast), useNativeDriver: true }),
    ]).start(() => {
      scaleAnim.setValue(0.95);
      sheetOpacity.setValue(0);
      onClose();
      after?.();
    });
  };

  const togglePanel = (panel: ActivePanel) => {
    haptics.tap();
    setActivePanel(prev => (prev === panel ? null : panel));
  };

  const draft = (): Partial<TemplateItem> => ({
    title: title.trim(),
    priority,
    category,
    anchor,
    dueOffsetDays,
    optional,
  });

  const trimmedTitle = title.trim();

  // Adds one item per title, each with the attributes chosen in the toolbar,
  // and keeps the sheet open for the next. Stops at the first refusal, which
  // leaves the titles it couldn't add in the field.
  const addTitles = (titles: string[]): boolean => {
    for (let i = 0; i < titles.length; i++) {
      const created = addItem(templateId, { ...draft(), title: titles[i] });
      // Dismissing regardless is how an add that never happened came to look
      // exactly like one that did. Nothing was stored, so the sheet stays put
      // with the title intact rather than closing on a row that will never
      // appear (see addItem in useTemplateStore).
      if (!created) {
        haptics.error();
        setTitle(titles.slice(i).join(' '));
        Alert.alert(
          'Couldn’t add that item',
          'Couldn’t find this template, so nothing was saved. Reopen it from Templates and try again.',
        );
        return false;
      }
      animateLayout();
      onCreated?.(created);
      setAddedCount(n => n + 1);
    }
    haptics.success();
    return true;
  };

  const createItem = () => {
    if (!trimmedTitle) return;
    if (addTitles([trimmedTitle])) {
      setTitle('');
      inputRef.current?.focus();
    }
  };

  // A pasted list becomes an item per line, the way a project's line field
  // takes one.
  const changeTitle = (next: string) => {
    if (!/[\r\n]/.test(next)) { setTitle(next); return; }
    const lines = cleanPastedLines(next.split(/\r?\n/));
    if (lines.length <= 1) { setTitle(lines[0] ?? ''); return; }
    setTitle('');
    addTitles(lines);
  };

  const handleOpenFull = () => {
    haptics.tap();
    const captured = draft();
    dismiss(() => onOpenFull(captured));
  };

  // No haptic here: openNestedPicker fires its own on the way in.
  const handleAddNested = () => dismiss(() => onAddNested());

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={() => dismiss()}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={() => dismiss()} label="Close without adding" />
      <View style={styles.centeredContainer} pointerEvents="box-none">
        <Animated.View
          style={[
            styles.sheet,
            shadows.sheet,
            {
              opacity: sheetOpacity,
              transform: [{ scale: scaleAnim }, { translateY: Animated.add(translateYAnim, keyboardOffsetAnim) }],
            },
          ]}
        >
          {/* Where this is going — the same chip the main quick add uses to
              name a placement, since the sheet otherwise says nothing about
              which template it belongs to. */}
          <View style={styles.seedRow}>
            <View style={styles.seedChip}>
              <Ionicons name="copy" size={13} color={colors.accent} />
              <Text style={styles.seedChipText} numberOfLines={1}>{templateName}</Text>
            </View>
            {addedCount > 0 && (
              <Text style={styles.addedText} accessibilityLiveRegion="polite">
                {addedCount === 1 ? '1 item added' : `${addedCount} items added`}
              </Text>
            )}
          </View>

          {/* Title input row */}
          <View style={styles.row}>
            <TextField
              ref={inputRef}
              style={styles.input}
              value={title}
              onChangeText={changeTitle}
              placeholder="New item…"
              placeholderTextColor={colors.textTertiary}
              maxLength={TITLE_MAX_LENGTH}
              returnKeyType="done"
              onSubmitEditing={createItem}
              blurOnSubmit={false}
            />
            <HoverTouchable activeOpacity={interaction.activeOpacity} hitSlop={8}
              style={[styles.addBtn, !trimmedTitle && styles.addBtnDisabled]}
              onPress={createItem}
              disabled={!trimmedTitle}
              accessibilityRole="button"
              accessibilityLabel="Add item"
            >
              <Ionicons name="arrow-up" size={18} color={trimmedTitle ? colors.onAccent : colors.textTertiary} />
            </HoverTouchable>
          </View>

          {/* Attribute toolbar — icon only until a value is set, then the value
              takes the chip's place. */}
          <View style={styles.toolbar}>
            <HoverTouchable
              style={[styles.toolChip, activePanel === 'when' && styles.toolChipActive, dueOffsetDays !== null && styles.toolChipSet]}
              onPress={() => togglePanel('when')}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={
                dueOffsetDays !== null
                  ? `Due: ${formatOffsetWithAnchor(dueOffsetDays, anchor, tripTemplate)}`
                  : 'Set when this item is due'
              }
            >
              <Ionicons
                name="calendar-outline"
                size={13}
                color={dueOffsetDays !== null ? colors.accent : colors.textTertiary}
              />
              {dueOffsetDays !== null && (
                <Text style={[styles.toolChipText, styles.toolChipTextSet, styles.toolChipTextTruncate]} numberOfLines={1}>
                  {formatOffsetWithAnchor(dueOffsetDays, anchor, tripTemplate)}
                </Text>
              )}
            </HoverTouchable>

            <HoverTouchable
              style={[styles.toolChip, activePanel === 'priority' && styles.toolChipActive, priority > 0 && styles.toolChipSet]}
              onPress={() => togglePanel('priority')}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={priority > 0 ? `Priority: ${PRIORITY_LABELS_SHORT[priority]}` : 'Set priority'}
            >
              <View style={[styles.priorityDot, { backgroundColor: priority > 0 ? PRIORITY_COLORS[priority] : colors.textTertiary }]} />
              {priority > 0 && (
                <Text style={[styles.toolChipText, styles.toolChipTextSet]}>
                  {PRIORITY_LABELS_SHORT[priority]}
                </Text>
              )}
            </HoverTouchable>

            {allCategories.length > 0 && (
              <HoverTouchable
                style={[styles.toolChip, activePanel === 'category' && styles.toolChipActive, category !== null && styles.toolChipSet]}
                onPress={() => togglePanel('category')}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={category !== null ? `Category: ${categoryLabel(category, categories)}` : 'Set category'}
              >
                <Ionicons
                  name="folder-outline"
                  size={13}
                  color={category !== null ? colors.accent : colors.textTertiary}
                />
                {category !== null && (
                  <Text style={[styles.toolChipText, styles.toolChipTextSet, styles.toolChipTextTruncate]} numberOfLines={1}>
                    {categoryLabel(category, categories)}
                  </Text>
                )}
              </HoverTouchable>
            )}

            {/* A toggle rather than a panel, so it keeps its word at all times —
                there's no glyph that says "skippable when the template runs". */}
            <HoverTouchable
              style={[styles.toolChip, optional && styles.toolChipSet]}
              onPress={() => { haptics.tap(); setOptional(v => !v); }}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="switch"
              accessibilityState={{ checked: optional }}
              accessibilityLabel="Optional"
              accessibilityHint="Optional items start unchecked when the template is applied"
            >
              <Ionicons
                name={optional ? 'help-circle' : 'help-circle-outline'}
                size={13}
                color={optional ? colors.accent : colors.textTertiary}
              />
              <Text style={[styles.toolChipText, optional && styles.toolChipTextSet]}>Optional</Text>
            </HoverTouchable>
          </View>

          {/* Inline panels */}
          {activePanel === 'when' && (
            <View style={styles.panel}>
              <Text style={styles.panelHint}>
                Template items have no fixed date. They’re offset from a date you pick when applying the template.
              </Text>
              {/* One question — what the offset counts from — even though it
                  reads off two pieces of state, so it's one track. "No date"
                  belongs in it: it's the third answer, not a way out of the
                  other two. */}
              <SegmentedControl
                label="Count days from"
                value={dueOffsetDays === null ? 'none' : anchor}
                onChange={next => {
                  if (next === 'none') { setDueOffsetDays(null); return; }
                  setAnchor(next);
                  setDueOffsetDays(d => d ?? 0);
                }}
                options={[
                  { value: 'none' as const, label: 'No date' },
                  { value: 'start' as const, label: 'From start', accessibilityLabel: 'Count days from the start date' },
                  { value: 'end' as const, label: 'From end', accessibilityLabel: 'Count days from the end date' },
                ]}
              />
              {dueOffsetDays !== null && (
                <View style={styles.intervalRow}>
                  <HoverTouchable activeOpacity={interaction.activeOpacity} hitSlop={8}
                    style={styles.intervalBtn}
                    onPress={() => { haptics.tap(); setDueOffsetDays(d => (d ?? 0) - 1); }}
                    accessibilityRole="button"
                    accessibilityLabel="One day earlier"
                  >
                    <Ionicons name="remove" size={16} color={colors.text} />
                  </HoverTouchable>
                  <Text style={styles.offsetValue}>{formatOffsetWithAnchor(dueOffsetDays, anchor, tripTemplate)}</Text>
                  <HoverTouchable activeOpacity={interaction.activeOpacity} hitSlop={8}
                    style={styles.intervalBtn}
                    onPress={() => { haptics.tap(); setDueOffsetDays(d => (d ?? 0) + 1); }}
                    accessibilityRole="button"
                    accessibilityLabel="One day later"
                  >
                    <Ionicons name="add" size={16} color={colors.text} />
                  </HoverTouchable>
                </View>
              )}
            </View>
          )}

          {activePanel === 'priority' && (
            <View style={styles.panel}>
              <SegmentedControl
                label="Priority"
                value={priority}
                onChange={setPriority}
                columns={3}
                options={PRIORITY_SEGMENTS}
              />
            </View>
          )}

          {activePanel === 'category' && (
            <View style={styles.panel}>
              <View style={styles.presetRow}>
                <HoverTouchable
                  style={[styles.presetChip, category === null && styles.presetChipActive]}
                  onPress={() => { haptics.tap(); setCategory(null); }}
                  activeOpacity={interaction.activeOpacity}
                >
                  <Text style={[styles.presetChipText, category === null && styles.presetChipTextActive]}>None</Text>
                </HoverTouchable>
                {allCategories.map(cat => (
                  <HoverTouchable
                    key={cat}
                    style={[styles.presetChip, category === cat && styles.presetChipActive]}
                    onPress={() => { haptics.tap(); setCategory(prev => (prev === cat ? null : cat)); }}
                    activeOpacity={interaction.activeOpacity}
                  >
                    <Text style={[styles.presetChipText, category === cat && styles.presetChipTextActive]}>
                      {categoryLabel(cat, categories)}
                    </Text>
                  </HoverTouchable>
                ))}
              </View>
            </View>
          )}

          {/* Secondary actions — spelled out, since neither is guessable from an icon. */}
          <View style={styles.moreRow}>
            <HoverTouchable
              style={styles.moreBtn}
              onPress={handleAddNested}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel="Add another template as an item"
            >
              <Ionicons name="git-branch-outline" size={15} color={colors.textSecondary} />
              <Text style={styles.moreBtnText}>Nest a template</Text>
            </HoverTouchable>
            <HoverTouchable
              style={styles.moreBtn}
              onPress={handleOpenFull}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel="Open the full editor with what’s entered so far"
            >
              <Ionicons name="create-outline" size={15} color={colors.textSecondary} />
              <Text style={styles.moreBtnText}>More details</Text>
            </HoverTouchable>
          </View>
        </Animated.View>
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  centeredContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  sheet: {
    ...overlayCard,
    backgroundColor: colors.bgSecondary,
    borderRadius: 20,
    padding: spacing.md,
  },
  seedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  addedText: { color: colors.textSecondary, fontSize: font.xs },
  seedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
    backgroundColor: colors.accentSubtle,
    maxWidth: '100%',
    flexShrink: 1,
  },
  seedChipText: {
    color: colors.accent,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    flexShrink: 1,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginBottom: spacing.sm,
  },
  input: {
    flex: 1,
    fontSize: font.md,
    color: colors.text,
    paddingVertical: spacing.sm,
  },
  addBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: colors.accentFill,
    alignItems: 'center', justifyContent: 'center',
  },
  addBtnDisabled: {
    backgroundColor: colors.bgTertiary,
  },
  toolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  toolChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
    borderWidth: border.sm,
    borderColor: 'transparent',
  },
  toolChipActive: {
    backgroundColor: colors.bgQuaternary,
  },
  // Border is the cue that survives grayscale accessibility mode. The other
  // chips (due date, priority, category, link) also swap their label text to
  // the live value, but Optional's label never changes, so it leans on this
  // border alone.
  toolChipSet: {
    backgroundColor: colors.accentSubtle,
    borderColor: colors.accent,
  },
  toolChipText: {
    color: colors.textTertiary,
    fontSize: font.xs,
    fontWeight: fontWeight.medium,
  },
  toolChipTextSet: {
    color: colors.accent,
  },
  toolChipTextTruncate: {
    maxWidth: 170,
  },
  priorityDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  panel: {
    marginTop: spacing.sm,
  },
  panelHint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    lineHeight: 16,
    marginBottom: spacing.sm,
  },
  presetRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
    alignItems: 'center',
  },
  presetChip: {
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.sm,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
  },
  presetChipActive: {
    backgroundColor: colors.accentFill,
  },
  presetChipText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
  presetChipTextActive: {
    color: colors.onAccent,
    fontWeight: fontWeight.semibold,
  },
  intervalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  intervalBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  offsetValue: {
    flex: 1,
    textAlign: 'center',
    color: colors.text,
    fontSize: font.sm,
    fontWeight: fontWeight.semibold,
  },
  moreRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    marginTop: spacing.md,
  },
  moreBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xsm,
    paddingVertical: 10,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
  },
  moreBtnText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
});
