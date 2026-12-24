import React, { useRef, useState, useMemo, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useNavigation } from '@react-navigation/native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useTemplateStore } from '../store/useTemplateStore';
import { linkedTaskCounts, linkedTasksNote } from '../utils/templateLink';
import { useTemplateCategoryStore } from '../store/useTemplateCategoryStore';
import { useShallow } from 'zustand/react/shallow';
import { useTaskStore } from '../store/useTaskStore';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { HubPills } from '../components/HubPills';
import { EmptyState } from '../components/EmptyState';
import { WhichToUseSheet } from '../components/WhichToUseSheet';
import { useWhichToUse } from '../hooks/useWhichToUse';
import { WHICH_TO_USE_LABEL } from '../utils/organizeGuide';
import { QuickAddNameSheet } from '../components/QuickAddNameSheet';
import { Fab, type FabDragHandlers, useFloatBottom, useFabClearance } from '../components/Fab';
import {
  FabDropZone,
  FabDropZoneProvider,
  useFabIntentChannel,
  useFabIntentSelector,
  type FabDropZonesHandle,
  type FabIntentChannel,
} from '../components/FabDropZones';
import {
  categoriesByIndex,
  type DragScroller,
  type DropZone,
  type FabDropIntent,
} from '../utils/fabDrop';
import { ReorderableList } from '../components/ReorderableList';
import { SwipeableRow } from '../components/SwipeableRow';
import { SwipeActionButtons } from '../components/SwipeActionButtons';
import { SelectionDot } from '../components/SelectionDot';
import { PaintSelectionProvider, usePaintSelectionRow } from '../components/PaintSelection';
import { ApplyTemplateSheet } from '../components/ApplyTemplateSheet';
import { TemplateEditor } from '../components/TemplateEditor';
import { TemplateAppliedToast } from '../components/TemplateAppliedToast';
import { templateRunDestination, templateRunDestinationLabel, type TemplateRunDestination } from '../utils/templateRunDestination';
import { goToTemplateRun } from '../navigation/navigationRef';
import { ListBulkBar } from '../components/ListBulkBar';
import { useRowSelection } from '../hooks/useRowSelection';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { groupTemplatesByCategory, resolveTemplateDrop, templateMatchesQuery, type TemplateListItem } from '../utils/templateGrouping';
import { useFilterField } from '../hooks/useFilterField';
import { SearchField } from '../components/SearchField';
import { SectionCardRow } from '../components/SectionCard';
import { SectionHeading, type SectionTone } from '../components/SectionHeading';
import { PageColors, useCardColors, useColors } from '../theme/ThemeContext';
import { spacing, radius, interaction, flattenOverlay, sectionCard, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { MIDDLE_ROW, cardEdgesByKey } from '../utils/sectionCards';
import { templateCategoryColorOf } from '../utils/sectionColor';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import { templateHasBrokenRefs, templateHasMissingRefs } from '../utils/templateUtils';
import type { TaskTemplate } from '../types';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from '../components/HoverTouchable';

// The add button, naming what a release right now would do.
function AddTemplateFabWithDropLabel({
  channel,
  ...props
}: {
  channel: FabIntentChannel;
} & Omit<React.ComponentProps<typeof Fab>, 'dragLabel'>) {
  const label = useFabIntentSelector(channel, intent => {
    if (intent?.kind === 'cancel') return BUTTON_LABEL.cancel;
    if (intent?.kind !== 'insert') return null;
    return intent.category ? `New template in ${intent.category}` : 'New template here';
  });
  return <Fab {...props} dragLabel={label} />;
}

const SEARCH_BAR_MIN_TEMPLATES = 8;

export function TemplatesScreen() {
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const whichToUse = useWhichToUse();
  const floatBottom = useFloatBottom();
  const fabClearance = useFabClearance();
  const tabBarHeight = useBottomTabBarHeight();
  const colors = useColors();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('Templates', 'Template settings');
  const cardColors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const rowStyles = useMemo(() => makeRowStyles(cardColors), [cardColors]);
  const navigation = useNavigation();

  const templates = useTemplateStore(useShallow(s => s.templates));
  // Flags a template whose items name a category or tag that's since been
  // deleted or renamed — nothing rewrites templates when that happens, so this
  // is the only place you'd find out before applying it (see findMissingRefs).
  const allCategories = useTaskStore(useShallow(s => s.allCategories()));
  const allTags = useTaskStore(useShallow(s => s.allTags()));
  const addTemplate = useTemplateStore(s => s.addTemplate);
  const reorderTemplatesWithCategoryUpdates = useTemplateStore(s => s.reorderTemplatesWithCategoryUpdates);
  const bulkSetTemplateCategory = useTemplateStore(s => s.bulkSetTemplateCategory);
  const bulkDeleteTemplates = useTaskStore(s => s.bulkDeleteTemplates);
  const templateCategories = useTemplateCategoryStore(useShallow(s => s.categories));
  const addTemplateCategory = useTemplateCategoryStore(s => s.addCategory);

  const [quickAddVisible, setQuickAddVisible] = useState(false);
  const [applyTemplateId, setApplyTemplateId] = useState<string | null>(null);
  const [editingTemplate, setEditingTemplate] = useState<TaskTemplate | null>(null);
  // Named straight off a successful apply — this screen has no task list of
  // its own to land the created tasks in, so without this the run leaves no
  // trace beyond wherever its container happens to be.
  const [templateAppliedCount, setTemplateAppliedCount] = useState<number | null>(null);
  const [templateAppliedDest, setTemplateAppliedDest] = useState<TemplateRunDestination | null>(null);
  const [bulkBarHeight, setBulkBarHeight] = useState(0);

  // Selection is entered from the header rather than from a row: both of a
  // row's gestures are already spoken for here — tap opens the template, long
  // press starts a reorder drag.
  const {
    selectionMode,
    selectedIds,
    enterSelectionMode,
    toggleSelection,
    exitSelection,
    selectAll,
    deselectAll,
    painting,
    paintProps,
  } = useRowSelection();

  const applyTemplateObj = templates.find(t => t.id === applyTemplateId) ?? null;

  // Stable and taking the template they act on, so `TemplateRow`'s memo holds
  // through a screen-state change — see its own note.
  const handleRowPress = useCallback((template: TaskTemplate) => {
    if (selectionMode) { toggleSelection(template.id); return; }
    (navigation as any).navigate('TemplateDetail', { templateId: template.id });
  }, [selectionMode, toggleSelection, navigation]);

  const handleRowEdit = useCallback((template: TaskTemplate) => setEditingTemplate(template), []);

  const handleRowApply = useCallback((template: TaskTemplate) => {
    // An empty template has nothing to run, so this opens it to be filled in
    // rather than applying nothing.
    if (template.items.length === 0) {
      (navigation as any).navigate('TemplateDetail', { templateId: template.id });
      return;
    }
    haptics.tap();
    setApplyTemplateId(template.id);
  }, [navigation]);
  const templatesById = useMemo(() => new Map(templates.map(t => [t.id, t])), [templates]);

  const templateCategoryOrder = useMemo(
    () => [...templateCategories].sort((a, b) => a.sortOrder - b.sortOrder).map(c => c.name),
    [templateCategories]
  );
  const categoryColors = useMemo(
    () => new Map(templateCategories.map(c => [c.name, templateCategoryColorOf(c)])),
    [templateCategories]
  );
  // A filter over the list once it is long enough to need one, the way
  // Projects does it: shown at SEARCH_BAR_MIN_TEMPLATES, and kept while a
  // query is typed so clearing it can't strand the field. Reordering is off
  // while it filters, since a drop between two matches has no honest place
  // among the templates the filter hid.
  const search = useFilterField();
  const query = search.query.trim();
  const showSearch = templates.length >= SEARCH_BAR_MIN_TEMPLATES || search.query.length > 0;
  const templateListItems = useMemo(
    () => groupTemplatesByCategory(
      query ? templates.filter(t => templateMatchesQuery(t, query)) : templates,
      templateCategoryOrder,
    ),
    [templates, templateCategoryOrder, query]
  );
  const edges = useMemo(
    () => cardEdgesByKey(templateListItems, item => item.key, item => (item.type === 'header' ? 'heading' : 'row')),
    [templateListItems]
  );
  // What the bulk bar offers to file into: the registered categories, plus any
  // name a template still carries that was never registered — the list shows a
  // section for those (see groupTemplatesByCategory), so the picker has to name
  // them too or moving a template back into one would mean retyping it.
  const bulkCategoryOptions = useMemo(
    () => Array.from(new Set([
      ...templateCategoryOrder,
      ...templates.map(t => t.category).filter((c): c is string => !!c).sort(),
    ])),
    [templates, templateCategoryOrder]
  );

  // ——— Dragging the add button into the list ———————————————————————————
  //
  // Same gesture as Projects' (see that screen for the fuller writeup): no
  // stacks and nothing pinned here either, so a drop means a category section
  // and a spot in it.

  const dropZonesRef = useRef<FabDropZonesHandle>(null);
  // Lets the drag scroll the list once it reaches either end of the screen.
  const scrollControl = useRef<DragScroller | null>(null);
  // What the drag is aimed at goes through a channel rather than state: it
  // changes as the finger crosses each row, and re-rendering this screen
  // re-runs every row's renderItem. Only the button's label reads it.
  const fabIntentChannel = useFabIntentChannel();
  // The drop that opened the sheet, read once when the template comes back.
  const pendingDropRef = useRef<FabDropIntent | null>(null);

  const zoneByKey = useMemo(() => {
    const categoriesFor = categoriesByIndex(
      templateListItems.map(item => (item.type === 'header' ? item.label : null)),
    );
    const map = new Map<string, DropZone>();
    templateListItems.forEach((item, i) => {
      map.set(
        item.key,
        item.type === 'header'
          ? { kind: 'header', key: item.key, category: item.label }
          : { kind: 'task', key: item.key, category: categoriesFor[i] ?? null },
      );
    });
    return map;
  }, [templateListItems]);

  /**
   * Give the freshly created template the position it was dropped at.
   *
   * Same trick ProjectsScreen's placeCreatedProject uses: splice the new row
   * into the list at the drop point and hand the result to the same
   * resolveTemplateDrop a finished row drag runs, rather than duplicating its
   * category-from-nearest-header rule and sortOrder renumber.
   */
  const placeCreatedTemplate = (template: TaskTemplate, intent: Extract<FabDropIntent, { kind: 'insert' }>) => {
    const base = templateListItems.filter(item => item.type === 'header' || item.template.id !== template.id);
    const anchor = base.findIndex(item => item.key === intent.anchorKey);
    if (anchor < 0) return;

    const spliced: TemplateListItem[] = [...base];
    spliced.splice(intent.before ? anchor : anchor + 1, 0, { type: 'template', template, key: template.id });
    const { templateIds, categoryUpdates } = resolveTemplateDrop(spliced, templateCategoryOrder);
    reorderTemplatesWithCategoryUpdates(templateIds, categoryUpdates);
  };

  // Rebuilt each render so it closes over fresh state; the button reads it
  // through a ref, and its responder is built once regardless.
  const fabDrag: FabDragHandlers = {
    onStart: () => {
      dropZonesRef.current?.begin();
    },
    onMove: (pageY, home) => dropZonesRef.current?.moveTo(pageY, home),
    onEnd: (pageY, home) => {
      const intent = dropZonesRef.current?.end(pageY, home) ?? { kind: 'plain' };
      if (intent.kind === 'cancel') {
        haptics.tap();
        return;
      }
      pendingDropRef.current = intent;
      setQuickAddVisible(true);
    },
    onCancel: () => {
      dropZonesRef.current?.cancel();
    },
  };

  const handleAddTemplate = (name: string) => {
    const dropped = pendingDropRef.current;
    pendingDropRef.current = null;
    animateLayout();
    const tpl = addTemplate(name);
    if (dropped?.kind === 'insert') placeCreatedTemplate(tpl, dropped);
    // Drop straight into the editor so the new template doesn't sit empty.
    (navigation as any).navigate('TemplateDetail', { templateId: tpl.id });
  };

  // Extra bottom padding so the last rows aren't hidden behind the floating
  // bulk bar, same as the other bulk-selecting screens.
  const selectionListPadding = tabBarHeight + spacing.sm + bulkBarHeight + spacing.sm;

  const handleBulkSetCategory = (category: string | null) => {
    animateLayout();
    bulkSetTemplateCategory(Array.from(selectedIds), category);
    exitSelection();
  };

  const handleBulkDelete = () => {
    const ids = Array.from(selectedIds);
    const plural = ids.length === 1 ? 'template' : 'templates';
    const totalLinked = Array.from(linkedTaskCounts(useTaskStore.getState().tasks, ids).values()).reduce((a, b) => a + b, 0);
    haptics.warning();
    confirmDelete({
      title: `Delete ${ids.length} ${plural}?`,
      message: [`This deletes ${ids.length} ${plural}. You can undo it right after.`, linkedTasksNote(totalLinked, ids.length)].filter(Boolean).join(' '),
      undoable: true,
      onConfirm: () => {
        animateLayout();
        bulkDeleteTemplates(ids);
        exitSelection();
      },
    });
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader title="Templates" actions={withScreenSettings([whichToUse.action], screenSettings.action)} />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      <WhichToUseSheet {...whichToUse.sheet} />
      <PageColors>
      <HubPills hub="organize" active="Templates" />
      {showSearch && (
        <SearchField
          field={search}
          placeholder="Search templates and their tasks"
          style={styles.searchBar}
          accessibilityLabel="Search templates"
        />
      )}

      {/* A drag down the column of selection dots picks up a run of templates
          (#2944), as on every other selectable list. Outside the drop zones,
          the way ProjectsScreen nests the same two. */}
      <PaintSelectionProvider {...paintProps}>
      <FabDropZoneProvider
        ref={dropZonesRef}
        onIntentChange={fabIntentChannel.publish}
        scroller={scrollControl}
      >
      <ReorderableList
        refreshControl={pullSearch.refreshControl}
        data={templateListItems}
        keyExtractor={item => item.key}
        // The user can't scroll during an add-button drag (the button's
        // responder has the touch); the drag scrolls it instead, through the
        // control below. Same while a paint gesture owns the touch: iOS has
        // to be told directly (see PaintSelectionProvider).
        scrollEnabled={!painting}
        scrollControlRef={scrollControl}
        scrollToTop={{ bottom: floatBottom }}
        // Never fires while a query filters the list: no row offers a drag.
        onReorder={data => {
          const { templateIds, categoryUpdates } = resolveTemplateDrop(data, templateCategoryOrder);
          reorderTemplatesWithCategoryUpdates(templateIds, categoryUpdates);
        }}
        contentContainerStyle={templateListItems.length === 0 ? styles.emptyContainer : undefined}
        placeholderStyle={styles.dropSlot}
        // No spacer when the list is empty — the empty state centres itself in
        // whatever box the content container gives it, and a fixed-height
        // footer takes that height off the bottom of the box. When there are
        // rows, the spacer clears whichever thing is floating over them.
        ListFooterComponent={
          templateListItems.length === 0
            ? null
            : <View style={{ height: selectionMode ? selectionListPadding : tabBarHeight + fabClearance }} />
        }
        ListEmptyComponent={query ? (
          <EmptyState
            icon="search-outline"
            title="No matches"
            subtitle={`No template or template task mentions “${query}”`}
            actionLabel="Clear search"
            onAction={search.clear}
            bottomOffset={tabBarHeight}
          />
        ) : (
          <EmptyState
            icon="copy-outline"
            title="No templates yet"
            subtitle="Create a reusable set of tasks, like a pre-vacation checklist, and add them all in one tap."
            actionLabel="Create template"
            onAction={() => setQuickAddVisible(true)}
            secondaryActionLabel={WHICH_TO_USE_LABEL}
            secondaryActionIcon="help-circle-outline"
            onSecondaryAction={whichToUse.open}
            bottomOffset={tabBarHeight}
          />
        )}
        // Every row doubles as a target for the add button being dragged in.
        // The wrapper only measures — it adds no styling and claims no
        // touches — so a row behaves exactly as it did without one, and the
        // dragged row's floating copy registers nothing (a null zone) rather
        // than claiming the real row's slot under the same key.
        renderItem={({ item, drag, isActive }) => {
          if (item.type === 'header') {
            return (
              <FabDropZone zone={isActive ? null : zoneByKey.get(item.key) ?? null}>
                <SectionHeading title={item.label} tone={categoryColors.get(item.label) ?? 'gray'} />
              </FabDropZone>
            );
          }
          const tpl = item.template;
          return (
            <FabDropZone zone={isActive ? null : zoneByKey.get(item.key) ?? null}>
              <SectionCardRow {...(edges.get(item.key) ?? MIDDLE_ROW)} lifted={isActive} lineInset={ROW_TEXT_INSET}>
              <TemplateRow
                template={tpl}
                tone={tpl.category ? categoryColors.get(tpl.category) ?? 'gray' : null}
                broken={templateHasBrokenRefs(tpl, templatesById)}
                missingRefs={templateHasMissingRefs(tpl, allCategories, allTags)}
                colors={cardColors}
                styles={rowStyles}
                // Reordering is off while selecting: the long press that would
                // start a drag is how a mis-tapped row gets picked up instead.
                drag={selectionMode || query ? undefined : drag}
                isActive={isActive}
                selectionMode={selectionMode}
                selected={selectedIds.has(tpl.id)}
                onPress={handleRowPress}
                onEdit={handleRowEdit}
                onSwipeSelect={enterSelectionMode}
                onApply={handleRowApply}
              />
              </SectionCardRow>
            </FabDropZone>
          );
        }}
      />
      </FabDropZoneProvider>
      </PaintSelectionProvider>
      </PageColors>

      {/* The bulk bar sits where the button does, and adding a template isn't
          something you're doing mid-selection anyway. */}
      {!selectionMode && (
        <AddTemplateFabWithDropLabel
          channel={fabIntentChannel}
          onPress={() => setQuickAddVisible(true)}
          accessibilityLabel="Add template"
          drag={query ? undefined : fabDrag}
          dragHint="Drop on the list to add a template there. Drop on the button to cancel."
        />
      )}

      {selectionMode && (
        <ListBulkBar
          selectedCount={selectedIds.size}
          totalCount={templates.length}
          category={{
            title: 'Move to category',
            options: bulkCategoryOptions,
            onSet: handleBulkSetCategory,
            onCreate: name => addTemplateCategory(name),
          }}
          actions={[
            { key: 'delete', icon: 'trash', label: BUTTON_LABEL.delete, tone: 'destructive', onPress: handleBulkDelete },
          ]}
          onSelectAll={() => selectAll(templates.map(t => t.id))}
          onDeselectAll={deselectAll}
          onCancel={exitSelection}
          bottomInset={tabBarHeight}
          onHeightChange={setBulkBarHeight}
        />
      )}

      <QuickAddNameSheet
        visible={quickAddVisible}
        placeholder="New template…"
        noun="template"
        onSubmit={handleAddTemplate}
        onClose={() => {
          pendingDropRef.current = null;
          setQuickAddVisible(false);
        }}
      />

      {/* Used when applying from the template list. */}
      <ApplyTemplateSheet
        visible={applyTemplateObj !== null}
        template={applyTemplateObj}
        onClose={() => setApplyTemplateId(null)}
        onApplied={tasks => {
          if (tasks.length === 0) return;
          setTemplateAppliedCount(tasks.length);
          setTemplateAppliedDest(templateRunDestination(tasks));
        }}
      />

      <TemplateEditor
        visible={editingTemplate !== null}
        template={editingTemplate}
        onClose={() => setEditingTemplate(null)}
      />

      {templateAppliedCount !== null && (
        <TemplateAppliedToast
          count={templateAppliedCount}
          bottom={floatBottom}
          goTo={templateAppliedDest ? {
            label: templateRunDestinationLabel(templateAppliedDest),
            onPress: () => goToTemplateRun(templateAppliedDest),
          } : undefined}
          onDismiss={() => { setTemplateAppliedCount(null); setTemplateAppliedDest(null); }}
        />
      )}
      {pullSearch.sheet}
    </View>
  );
}

/**
 * Template list row. Swipe left enters bulk selection (#1378), same contract
 * as every other list in the app; long press still reorders, and the two
 * coexist the way TaskItem's row already proves they can (SwipeableRow's
 * ~10pt horizontal-travel threshold never fires for a stationary long-press).
 * Nothing to reschedule, so no `whenAction`. Deleting used to be a swipe
 * *right* — the direction that reschedules everywhere else — and now lives in
 * TemplateEditor behind the ⋯ button, or in the bulk bar.
 */
const TemplateRow = React.memo(function TemplateRow({
  template, tone, broken, missingRefs, colors, styles, drag, isActive, selectionMode, selected, onPress, onEdit, onApply, onSwipeSelect,
}: {
  template: TaskTemplate;
  /** Its category's color, for the tile. Null for one with no category, whose tile is the accent's. */
  tone: SectionTone | null;
  /** True if a template this one nests (at any depth) was deleted or is itself broken. */
  broken: boolean;
  /** True if one of this template's own items names a category or tag that no longer exists. */
  missingRefs: boolean;
  colors: Colors;
  styles: ReturnType<typeof makeRowStyles>;
  /** Omitted while selecting, which is what turns reordering off. */
  drag?: () => void;
  /** The drag overlay's floating copy, which stays out of the paint registry. */
  isActive?: boolean;
  selectionMode: boolean;
  selected: boolean;
  // Each takes the template it acts on rather than the screen closing over it
  // once per row, so one stable function serves every row and the memo holds.
  onPress: (template: TaskTemplate) => void;
  onEdit: (template: TaskTemplate) => void;
  onApply: (template: TaskTemplate) => void;
  onSwipeSelect: (templateId: string) => void;
}) {
  // Registers the card with the screen's PaintSelectionProvider, so a drag
  // down the column of selection dots picks up this row (#2944). Not the
  // floating drag copy, which would claim this row's id and evict it on
  // unmount.
  const paintRef = usePaintSelectionRow(isActive ? null : template.id);
  // Shared by the swipe and the iPhone Mirroring button.
  const swipeSelect = { onSelect: () => onSwipeSelect(template.id), accessibilityLabel: `Select ${template.name}` };

  const rowBody = (
    <TouchableOpacity
      style={[styles.tplRow, selectionMode && selected && styles.tplRowSelected]}
      onPress={() => onPress(template)}
      onLongPress={drag}
      delayLongPress={interaction.delayLongPress}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole={selectionMode ? 'checkbox' : 'button'}
      accessibilityState={selectionMode ? { checked: selected } : undefined}
      accessibilityLabel={`${template.name}, ${template.items.length === 0 ? 'no items' : `${template.items.length} item${template.items.length === 1 ? '' : 's'}`}${broken ? ', a nested template is missing' : missingRefs ? ', uses a category or tag that no longer exists' : ''}`}
    >
      {/* The tile stays put while selecting. Selection is the SelectionDot at
          the other end of the row, the split every other selectable list
          makes (#2944). */}
      <View style={[styles.tplIcon, { backgroundColor: tone ? colors.sections[tone].tint : colors.accentSubtle }]}>
        <Ionicons name="copy" size={18} color={tone ? colors.sections[tone].ink : colors.accent} />
      </View>
      <View style={styles.tplInfo}>
        <View style={styles.tplNameRow}>
          <Text style={styles.tplName}>{template.name}</Text>
          {/* One glyph for both faults rather than two side by side — either
              way the row is saying "open me, something in here is stale", and
              the detail screen is where they're told apart per item. A missing
              nested template is named first: it's the one that stops the
              template working rather than just applying a dead name. */}
          {(broken || missingRefs) && (
            <Ionicons
              name="alert-circle"
              size={14}
              color={colors.warningText}
              accessibilityLabel={
                broken
                  ? 'A nested template is missing'
                  : 'Uses a category or tag that no longer exists'
              }
            />
          )}
        </View>
        <Text style={styles.tplHint}>
          {template.items.length === 0
            ? 'No items'
            : `${template.items.length} item${template.items.length === 1 ? '' : 's'}`}
        </Text>
      </View>
      {/* Nothing a row can do to itself while a selection is being built —
          each of these acts on one template and would fight the bar. */}
      {!selectionMode && (
        <>
          <HoverTouchable
            onPress={() => onEdit(template)}
            style={styles.rowButton}
            activeOpacity={interaction.activeOpacity}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Edit ${template.name}`}
          >
            <Ionicons name="ellipsis-horizontal" size={16} color={colors.textTertiary} />
          </HoverTouchable>
          <HoverTouchable
            onPress={() => onApply(template)}
            style={styles.rowButton}
            activeOpacity={interaction.activeOpacity}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityRole="button"
            accessibilityLabel={`Apply template ${template.name}`}
          >
            <Ionicons name="chevron-down-circle-outline" size={18} color={colors.accent} />
          </HoverTouchable>
          <SwipeActionButtons enabled={!selectionMode} selectAction={swipeSelect} />
          <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
        </>
      )}
      {/* In the slot the row's buttons give up while selecting, so nothing
          moves aside for it. On every row, picked or not: the empty rings are
          what say selection is on. */}
      {selectionMode && (
        <SelectionDot selected={selected} onPress={() => onPress(template)} />
      )}
    </TouchableOpacity>
  );
  return (
    <View ref={paintRef} style={styles.tplItemWrapper}>
      {/* SwipeableRow stays mounted through the selectionMode toggle rather
          than swapping for a bare rowBody — swapping it unmounts the panel
          mid-close-animation (the very moment its own select action just
          fired), which is what read as the swipe panel freezing instead of
          sliding shut. `enabled` turns the gesture off without disturbing
          the mount, same as every other list's row. */}
      <SwipeableRow
        enabled={!selectionMode}
        selectAction={swipeSelect}
      >
        {rowBody}
      </SwipeableRow>
    </View>
  );
});

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.page,
  },
  // See the note on TemplateDetailScreen's: `flex: 1` needs a full-height box
  // to centre in, and the list's padding would move that centre.
  emptyContainer: { flexGrow: 1 },
  searchBar: {
    marginHorizontal: sectionCard.inset,
    marginTop: spacing.sm,
  },
  dropSlot: {
    marginHorizontal: sectionCard.inset,
    borderWidth: spacing.xs,
    borderColor: colors.card,
    backgroundColor: colors.bgTertiary,
  },
});

const TILE = 36;
/** Where a name starts, which is where the hairline between two rows does. */
const ROW_TEXT_INSET = spacing.md + TILE + spacing.md;

/** What is inside a section's card, from `useCardColors`. */
const makeRowStyles = (colors: Colors) => StyleSheet.create({
  // The row's resting background, split from `tplRow`
  // below so a SwipeableRow's child renders flush — see the matching split
  // in GroceryRow.tsx (#1378).
  tplItemWrapper: {
    backgroundColor: colors.bg,
    overflow: 'hidden',
  },
  // Same flat footprint as TaskItem rows.
  tplRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: spacing.md,
  },
  // Opaque, not a translucent tint directly: this can be applied the instant
  // a swipe-select commits, while SwipeableRow's own panel is still open
  // behind this row mid-close-animation — see the note on `flattenOverlay`.
  tplRowSelected: {
    backgroundColor: flattenOverlay(colors.accentTint + '1A', colors.bg),
  },
  tplIcon: {
    width: TILE,
    height: TILE,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tplInfo: {
    flex: 1,
    gap: spacing.xxs,
  },
  tplNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  tplName: { ...rowTitle(colors) },
  tplHint: { ...rowMeta(colors) },
  rowButton: {
    padding: 4,
  },
});
