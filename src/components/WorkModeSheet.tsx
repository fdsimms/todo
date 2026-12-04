import React, { useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import { SheetModal } from './SheetModal';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SegmentedControl, type SegmentOption } from './SegmentedControl';
import { ActiveFilterPill } from './ActiveFilterPill';
import { HelpText } from './HelpText';
import { HoverTouchable } from './HoverTouchable';
import { TextField } from './TextField';
import { Toggle } from './Toggle';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useFilterField } from '../hooks/useFilterField';
import { useSettingsStore } from '../store/useSettingsStore';
import { useCategoryStore } from '../store/useCategoryStore';
import { useProjectStore } from '../store/useProjectStore';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { filterCategories, optionLabel } from '../utils/categoryPicker';
import { togglePick, workModeHasPicks } from '../utils/workMode';
import { BUTTON_LABEL } from '../copy/shared';

type Tab = 'categories' | 'projects';

interface Props {
  visible: boolean;
  onClose: () => void;
}

interface PickRow {
  key: string;
  label: string;
}

/**
 * Work mode's switch and what it shows (`src/utils/workMode.ts`): one sheet, a tab for
 * categories and one for projects, each a find field over the whole list with the
 * picks gathered in a strip above it. Built for a long list (dozens of categories),
 * where a plain checklist is a long scroll to find the three that matter: the strip
 * says what is picked without scrolling, and the field finds the rest.
 *
 * Every tap commits straight to the settings store, so there is nothing staged and
 * no discard guard. The switch cannot be turned on while nothing is picked (the
 * store refuses it too), because on with nothing picked would narrow nothing and
 * look broken.
 */
export function WorkModeSheet({ visible, onClose }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });
  const workMode = useSettingsStore(s => s.workMode);
  const setWorkMode = useSettingsStore(s => s.setWorkMode);
  const categories = useCategoryStore(useShallow(s => s.categories));
  const projects = useProjectStore(useShallow(s => s.projects));
  const [tab, setTab] = useState<Tab>('categories');
  const { query, clear: clearQuery, props: filterField } = useFilterField();

  const canEnable = workModeHasPicks(workMode);
  const picks = tab === 'categories' ? workMode.categories : workMode.projectIds;

  // Rows for the open tab, in the user's own order (never re-ranked while filtering).
  const allRows = useMemo<PickRow[]>(() => {
    if (tab === 'categories') {
      return categories.map(c => ({ key: c.name, label: optionLabel({ name: c.name, emoji: c.emoji ?? null }) }));
    }
    return projects.filter(p => !p.archived && !p.completed).map(p => ({ key: p.id, label: p.title }));
  }, [tab, categories, projects]);

  const rows = useMemo<PickRow[]>(() => {
    const q = query.trim();
    if (!q) return allRows;
    if (tab === 'categories') {
      const options = categories.map(c => ({ name: c.name, emoji: c.emoji ?? null }));
      const matching = new Set(filterCategories(options, q).matches.map(o => o.name));
      return allRows.filter(r => matching.has(r.key));
    }
    const needle = q.toLowerCase();
    return allRows.filter(r => r.label.toLowerCase().includes(needle));
  }, [allRows, categories, query, tab]);

  // The strip shows a pick by name, and drops one whose project was archived or whose
  // category was deleted since, since there is no row left to un-pick it from.
  const picked = useMemo(() => {
    const byKey = new Map(allRows.map(r => [r.key, r.label] as const));
    return picks.filter(k => byKey.has(k)).map(k => ({ key: k, label: byKey.get(k)! }));
  }, [allRows, picks]);

  const tabOptions = useMemo<SegmentOption<Tab>[]>(() => [
    { value: 'categories', label: `Categories (${workMode.categories.length})` },
    { value: 'projects', label: `Projects (${workMode.projectIds.length})` },
  ], [workMode.categories.length, workMode.projectIds.length]);

  const toggleKey = (key: string) => {
    haptics.tap();
    if (tab === 'categories') setWorkMode({ categories: togglePick(workMode.categories, key) });
    else setWorkMode({ projectIds: togglePick(workMode.projectIds, key) });
  };

  const switchTab = (next: Tab) => {
    clearQuery();
    setTab(next);
  };

  const noun = tab === 'categories' ? 'category' : 'project';
  const trimmed = query.trim();

  return (
    <SheetModal
      name="WorkModeSheet"
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={[styles.root, { paddingTop: spacing.md }]}>
        <SheetHeader
          title="Work mode"
          left={<View style={{ width: 60 }} />}
          right={<SheetHeaderButton label={BUTTON_LABEL.done} onPress={onClose} />}
        />
        <ScrollView
          ref={keyboardScroll.ref}
          style={styles.scroll}
          contentContainerStyle={[styles.body, { paddingBottom: insets.bottom + spacing.xl }]}
          keyboardShouldPersistTaps="handled"
          {...keyboardScroll.props}
        >
          <TouchableOpacity
            style={styles.switchCard}
            activeOpacity={interaction.activeOpacity}
            disabled={!canEnable}
            onPress={() => { haptics.tap(); setWorkMode({ enabled: !workMode.enabled }); }}
            accessibilityRole="switch"
            accessibilityState={{ checked: workMode.enabled, disabled: !canEnable }}
            accessibilityLabel="Work mode"
          >
            <Text style={[styles.switchLabel, !canEnable && styles.dim]}>Work mode</Text>
            <Toggle value={workMode.enabled} look="settings" />
          </TouchableOpacity>
          <HelpText style={styles.help}>
            {canEnable
              ? 'Shows only the categories and projects you pick on this device. Reminders for everything else also stop on this device. Your other devices are not changed.'
              : 'Pick at least one category or project to turn this on.'}
          </HelpText>

          <View style={styles.tabs}>
            <SegmentedControl options={tabOptions} value={tab} onChange={switchTab} surface="page" />
          </View>

          <View style={styles.searchWrap}>
            <Ionicons name="search" size={iconSize.sm} color={colors.textTertiary} />
            <TextField
              style={styles.searchInput}
              {...filterField}
              placeholder={`Find a ${noun}`}
              placeholderTextColor={colors.textTertiary}
              returnKeyType="done"
              autoCorrect={false}
              accessibilityLabel={`Find a ${noun}`}
            />
            {!!trimmed && (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => clearQuery()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
              </HoverTouchable>
            )}
          </View>

          {picked.length > 0 && (
            <>
              <Text style={styles.groupLabel}>Selected</Text>
              <View style={styles.chips}>
                {picked.map(p => (
                  <ActiveFilterPill key={p.key} label={p.label} color={colors.accent} onRemove={() => toggleKey(p.key)} />
                ))}
              </View>
            </>
          )}

          <Text style={styles.groupLabel}>
            {trimmed ? 'Matches' : tab === 'categories' ? 'All categories' : 'All projects'}
          </Text>
          {rows.length === 0 ? (
            <Text style={styles.empty}>
              {trimmed ? `No ${noun} matches “${trimmed}”.` : `There are no ${noun === 'category' ? 'categories' : 'projects'} yet.`}
            </Text>
          ) : (
            <View style={styles.card}>
              {rows.map((row, i) => {
                const selected = picks.includes(row.key);
                return (
                  <TouchableOpacity
                    key={row.key}
                    style={[styles.row, i > 0 && styles.rowDivider]}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => toggleKey(row.key)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={row.label}
                  >
                    <Text style={[styles.rowName, selected && styles.rowNameSelected]} numberOfLines={2}>
                      {row.label}
                    </Text>
                    {selected && <Ionicons name="checkmark" size={17} color={colors.accent} />}
                  </TouchableOpacity>
                );
              })}
            </View>
          )}

          <HelpText style={styles.footer}>
            Tasks that are not filed under a category or project always show.
          </HelpText>
        </ScrollView>
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  body: { padding: spacing.md },
  switchCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 52,
  },
  switchLabel: { flex: 1, color: colors.text, fontSize: font.md },
  dim: { color: colors.textSecondary },
  help: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.sm, paddingHorizontal: spacing.xs },
  tabs: { marginTop: spacing.md, marginBottom: spacing.smd },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
  },
  // A height rather than a lineHeight, for the reason `CategoryPicker`'s field gives.
  searchInput: { flex: 1, color: colors.text, fontSize: font.md, minHeight: 40 },
  groupLabel: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold,
    textTransform: 'uppercase', letterSpacing: 0.8,
    paddingHorizontal: spacing.xs, marginTop: spacing.lg, marginBottom: spacing.sm,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xsm },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 10, minHeight: 44 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  rowName: { flex: 1, color: colors.text, fontSize: font.md },
  rowNameSelected: { fontWeight: fontWeight.semibold },
  empty: { fontSize: font.sm, color: colors.textSecondary, paddingVertical: spacing.sm, paddingHorizontal: spacing.xs },
  footer: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.md, paddingHorizontal: spacing.xs },
});
