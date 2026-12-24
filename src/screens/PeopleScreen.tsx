import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import type { Person } from '../types';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { ScreenHeader } from '../components/ScreenHeader';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings, withScreenSettings } from '../hooks/useScreenSettings';
import { HubPills } from '../components/HubPills';
import { EmptyState } from '../components/EmptyState';
import { ReorderableList } from '../components/ReorderableList';
import { PersonEditor } from '../components/PersonEditor';
import { QuickAddNameSheet } from '../components/QuickAddNameSheet';
import { ContactPickerSheet } from '../components/ContactPickerSheet';
import { TripPlannerSheet } from '../components/TripPlannerSheet';
import { Fab, type FabDragHandlers, useFloatBottom, useFabClearance } from '../components/Fab';
import {
  FabDropZone,
  FabDropZoneProvider,
  useFabIntentChannel,
  useFabIntentSelector,
  type FabDropZonesHandle,
  type FabIntentChannel,
} from '../components/FabDropZones';
import type { DragScroller, FabDropIntent } from '../utils/fabDrop';
import { SelectionDot } from '../components/SelectionDot';
import { SimpleBulkBar } from '../components/SimpleBulkBar';
import { SwipeableRow } from '../components/SwipeableRow';
import { SwipeActionButtons } from '../components/SwipeActionButtons';
import { PaintSelectionProvider, usePaintSelectionRow } from '../components/PaintSelection';
import { useRowSelection } from '../hooks/useRowSelection';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { SectionCardRow } from '../components/SectionCard';
import { SectionHeading } from '../components/SectionHeading';
import { PageColors, useCardColors, useColors } from '../theme/ThemeContext';
import { spacing, font, lineHeight, fontWeight, radius, interaction, iconSize, sectionCard, flattenOverlay, type Colors, textScale } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { MIDDLE_ROW, cardEdgesByKey } from '../utils/sectionCards';
import { haptics } from '../utils/haptics';
import { animateLayout } from '../utils/layoutAnimation';
import {
  hasBirthday,
  nextBirthday,
} from '../utils/birthdayTasks';
import { getCurrentDayStart } from '../utils/dateUtils';
import { anyoneHasLocation } from '../utils/peopleLocations';
import { openExternalUrl } from '../utils/openExternalUrl';
import {
  peopleSectionColorOf,
  peopleSections,
  personContactActions,
  type PersonContactKind,
  type PeopleSection,
} from '../utils/peopleList';
import { BUTTON_LABEL } from '../copy/shared';
import { LazySheet } from '../components/LazySheet';
import { HoverTouchable } from '../components/HoverTouchable';

/**
 * The people list.
 *
 * **Never ranked by anything that measures a person.** Sorting by "who haven't
 * I seen in longest" is the move that turns a list of the people in your life
 * into a queue of the ones you have let down, and `docs/arch/people.md` rules
 * that out for good. The default view is people then businesses, each A to Z:
 * a name and a kind are facts you typed, so neither order says anything about
 * anybody. The hand order (`sortOrder`, the same drag the categories and aisles
 * use) is a flat lens behind the header's reorder button. It is off again on
 * next launch, and the A to Z view disables drag so a reorder can't silently
 * apply to the sorted view instead of the hand order underneath it.
 *
 * There is no count of anything per person, no colour that means late, and no
 * summary line about how a relationship is going. The one derived thing a row
 * shows is whose birthday is coming up, which is a fact about a calendar rather
 * than a claim about a friendship.
 */
// The add button, naming what a release right now would do.
function AddPersonFabWithDropLabel({
  channel,
  ...props
}: {
  channel: FabIntentChannel;
} & Omit<React.ComponentProps<typeof Fab>, 'dragLabel'>) {
  const label = useFabIntentSelector(channel, intent => {
    if (intent?.kind === 'cancel') return BUTTON_LABEL.cancel;
    return intent?.kind === 'insert' ? 'New person here' : null;
  });
  return <Fab {...props} dragLabel={label} />;
}

export function PeopleScreen() {
  const pullSearch = usePullToSearch();
  const insets = useSafeAreaInsets();
  const floatBottom = useFloatBottom();
  const fabClearance = useFabClearance();
  const navigation = useNavigation<{ navigate: (screen: string, params?: object) => void }>();
  const route = useRoute<{ key: string; name: string; params?: { openPerson?: number; personId?: string } }>();
  const tabBarHeight = useBottomTabBarHeight();
  const colors = useColors();
  // This screen's own settings, from a gear in its header. See SCREEN_SETTINGS.
  const screenSettings = useScreenSettings('People', 'People settings');
  const cardColors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const rowStyles = useMemo(() => makeRowStyles(cardColors), [cardColors]);

  const people = usePersonStore(useShallow(s => s.people));
  const createPerson = usePersonStore(s => s.createPerson);
  const updatePerson = usePersonStore(s => s.updatePerson);
  const reorderPeople = usePersonStore(s => s.reorderPeople);
  const applyPersonArchived = usePersonStore(s => s.applyPersonArchived);
  const bulkRemovePeople = usePersonStore(s => s.bulkRemovePeople);
  const birthdayLeadDays = useSettingsStore(s => s.birthdayLeadDays);

  // Only ever the person just created from "More details" — an existing one is
  // edited from their own screen now, which is where the "…" lives.
  const [newPerson, setNewPerson] = useState<Person | null>(null);
  const [quickAddVisible, setQuickAddVisible] = useState(false);
  const [contactPickerVisible, setContactPickerVisible] = useState(false);
  const [tripPlannerVisible, setTripPlannerVisible] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  // Off by default: the list opens as people then businesses, each A to Z (see
  // the header comment and docs/arch/people.md, rule 3). The hand-dragged order
  // is a flat lens on top of that, same session-only shape as showArchived
  // above. sortOrder is untouched either way.
  const [handOrder, setHandOrder] = useState(false);
  const notePendingReachOut = usePersonStore(s => s.notePendingReachOut);
  const [bulkBarHeight, setBulkBarHeight] = useState(0);

  // The same bulk-selection machinery every other selectable list uses — see
  // useRowSelection. Reachable from the header icon and, like every other
  // bulk-selecting list in the app, from swiping a row left — the row's long
  // press is spoken for by drag-to-reorder (the list's one hand-made ranking,
  // see docs/arch/people.md rule 3), but that only rules out long-press as a
  // second entry point, not swipe, which is a distinct gesture and coexists
  // with drag everywhere else it's used (Projects, Stacks, Today).
  const {
    selectionMode, selectedIds, enterSelectionMode, toggleSelection,
    exitSelection, selectAll, deselectAll, painting, paintProps,
  } = useRowSelection();

  // One handler for every row, so `PersonRow`'s memo holds through a drag —
  // see its own note. Selection is checked here rather than at the call site
  // because the row no longer closes over `selectionMode`.
  const openPerson = useCallback((personId: string) => {
    if (selectionMode) { toggleSelection(personId); return; }
    haptics.tap();
    navigation.navigate('PersonDetail', { personId });
  }, [selectionMode, toggleSelection, navigation]);

  // The list's rows in the order they are drawn: a heading row before each
  // kind when both are present, otherwise just the people. Hand order is flat.
  const { visiblePeople, listRows } = useMemo(() => {
    const filtered = people.filter(p => p.archived === showArchived);
    if (handOrder) {
      return {
        visiblePeople: filtered,
        listRows: filtered.map((person): ListRow => ({ key: person.id, person })),
      };
    }
    const sections = peopleSections(filtered, displayNameOf);
    const rows: ListRow[] = [];
    sections.forEach(section => {
      if (sections.length > 1) rows.push({ key: `heading-${section.kind}`, section });
      section.people.forEach(person => rows.push({ key: person.id, person }));
    });
    return { visiblePeople: sections.flatMap(s => s.people), listRows: rows };
  }, [people, showArchived, handOrder]);
  const edges = useMemo(
    () => cardEdgesByKey(listRows, row => row.key, row => ('section' in row ? 'heading' : 'row')),
    [listRows],
  );

  // One handler for every row, like openPerson. Call, Text and Email are an
  // attempt to reach somebody, so they stamp a pending reach-out before the
  // hand-off (the question comes back from the app root, see "Tapping Call or
  // Text" in docs/arch/people.md). The link doesn't: it is a way of looking
  // somebody up, and no single past-tense sentence fits it.
  const reachPerson = useCallback((personId: string, kind: PersonContactKind, url: string) => {
    haptics.tap();
    if (kind === 'call' || kind === 'text' || kind === 'email') notePendingReachOut(personId, kind);
    // No canOpenURL check (see openExternalUrl); a failed open says so.
    void openExternalUrl(url, kind === 'text' ? 'message' : kind);
  }, [notePendingReachOut]);

  // Archiving and unarchiving are both reversible, so — like ArchivedScreen's
  // own bulk restore — there is nothing to confirm. One call per row rather
  // than a bulk store action: there is no bulk write this list needs that a
  // loop over the existing per-person one doesn't already give it.
  const handleBulkArchive = () => {
    const ids = Array.from(selectedIds);
    animateLayout();
    ids.forEach(id => applyPersonArchived(id, !showArchived));
    haptics.success();
    exitSelection();
  };

  // No confirm, same as the single-person delete in PersonEditor:
  // bulkRemovePeople files one undo on the bar for the whole batch, notes
  // included.
  const handleBulkDelete = () => {
    const ids = Array.from(selectedIds);
    haptics.warning();
    animateLayout();
    bulkRemovePeople(ids);
    exitSelection();
  };

  // A link naming an archived person still has to land somewhere sensible: the
  // detail screen is pushed on top of this list by resetToPeople, and this list
  // filters archived people out, so flip the lens rather than leaving the back
  // chevron pointing at a list that does not contain them.
  const [handledOpenPerson, setHandledOpenPerson] = useState<number | undefined>(undefined);
  useEffect(() => {
    if (route.params?.openPerson === undefined || route.params.openPerson === handledOpenPerson) return;
    setHandledOpenPerson(route.params.openPerson);
    const target = people.find(p => p.id === route.params?.personId);
    if (target?.archived) setShowArchived(true);
  }, [route.params?.openPerson, route.params?.personId, handledOpenPerson, people]);

  const today = getCurrentDayStart();

  // ——— Dragging the add button into the list ———————————————————————————
  //
  // Same gesture as Templates and Projects: a drop means a spot in the hand
  // order. Off while the list is sorted A to Z, for the reason a row drag is:
  // the visible order isn't the order a new person would be filed in, so a
  // drop there is a plain add.

  const dropZonesRef = useRef<FabDropZonesHandle>(null);
  const scrollControl = useRef<DragScroller | null>(null);
  const fabIntentChannel = useFabIntentChannel();
  // The spot a drop asked for, read by `add` when the person is created.
  const pendingDropRef = useRef<Extract<FabDropIntent, { kind: 'insert' }> | null>(null);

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
      pendingDropRef.current = intent.kind === 'insert' ? intent : null;
      setQuickAddVisible(true);
    },
    onCancel: () => {
      dropZonesRef.current?.cancel();
    },
  };

  const add = (name: string) => {
    animateLayout();
    const person = createPerson(name);
    const dropped = pendingDropRef.current;
    pendingDropRef.current = null;
    if (dropped) {
      // Splice into the hand order the way a finished row drag would; the
      // store's own list is read so the new person is already in it.
      const order = usePersonStore.getState().people.filter(p => !p.archived && p.id !== person.id);
      const anchor = order.findIndex(p => p.id === dropped.anchorKey);
      if (anchor >= 0) {
        const ids = order.map(p => p.id);
        ids.splice(dropped.before ? anchor : anchor + 1, 0, person.id);
        reorderPeople(ids);
      }
    }
    return person;
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader
        title="People"
        subtitle={visiblePeople.length > 0
          ? showArchived
            ? `${visiblePeople.length} archived`
            : `${visiblePeople.length} ${visiblePeople.length === 1 ? 'person' : 'people'}`
          : undefined}
        actions={selectionMode ? undefined : withScreenSettings([
          // A list-level way in, beside the FAB rather than inside it: filling
          // somebody in from Contacts replaces typing their name rather than
          // acting on what has been typed, so it doesn't belong in a card whose
          // whole job is the name field. Hidden on the archived lens for the
          // same reason the FAB is. See docs/arch/people.md, "Where the two
          // lines actually fall".
          ...(showArchived ? [] : [{
            icon: 'person-add-outline' as const,
            onPress: () => { haptics.tap(); setContactPickerVisible(true); },
            accessibilityLabel: 'Add someone from Contacts',
          }]),
          {
            icon: 'reorder-three-outline',
            onPress: () => { haptics.tap(); animateLayout(); setHandOrder(v => !v); },
            active: handOrder,
            accessibilityLabel: handOrder ? 'Sort alphabetically' : 'Sort by hand order',
          },
          // Only once somebody actually has a location on file — a row that
          // opens onto an empty search is a feature with nothing to offer yet.
          ...(showArchived || !anyoneHasLocation(people) ? [] : [{
            icon: 'airplane-outline' as const,
            onPress: () => { haptics.tap(); setTripPlannerVisible(true); },
            accessibilityLabel: 'Plan a trip',
          }]),
          {
            icon: 'archive-outline',
            onPress: () => { haptics.tap(); animateLayout(); setShowArchived(v => !v); },
            active: showArchived,
            accessibilityLabel: showArchived ? 'Show current people' : 'Show archived people',
          },
          // Selecting is reached by swiping a row now, same as every other
          // bulk-selecting list — no header button needed.
        ], screenSettings.action)}
      />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      <PageColors>
      <HubPills hub="organize" active="People" />

      {visiblePeople.length === 0 ? (
        <EmptyState
          icon={showArchived ? 'archive-outline' : 'people-outline'}
          title={showArchived ? 'Nobody archived' : 'Nobody here yet'}
          // Says what the list is for in plain terms, and says the thing that
          // makes it not a contact book: you add the handful of people you
          // actually want to keep up with, one at a time. See rule 3 in
          // docs/arch/people.md for why there is no import.
          subtitle={showArchived
            ? 'People you archive will show up here'
            : 'Add the people you want to keep up with. Add their birthday to get a reminder, and attach anyone to a task you’re planning together.'}
          actionLabel={showArchived ? undefined : 'Add someone'}
          onAction={showArchived ? undefined : () => setQuickAddVisible(true)}
          bottomOffset={tabBarHeight}
        />
      ) : (
        <PaintSelectionProvider {...paintProps}>
          <FabDropZoneProvider
            ref={dropZonesRef}
            onIntentChange={fabIntentChannel.publish}
            scroller={scrollControl}
          >
          {/* A long-press drags only once hand order is on (see canDrag), and
              before that it does nothing, so say where the switch is. */}
          {!handOrder && !showArchived && people.length > 1 && (
            <Text style={styles.reorderNote}>
              Sorted A to Z. Tap the reorder button at the top to arrange people by hand.
            </Text>
          )}
          <ReorderableList
            refreshControl={pullSearch.refreshControl}
            data={listRows}
            keyExtractor={row => row.key}
            scrollToTop={{ bottom: floatBottom }}
            // A paint gesture owns the touch for its duration — see the note in
            // PaintSelectionProvider on why the list can't be allowed to scroll
            // out from under it.
            scrollEnabled={!painting}
            scrollControlRef={scrollControl}
            ListFooterComponent={
              <View style={{
                height: selectionMode
                  ? tabBarHeight + spacing.sm + bulkBarHeight + spacing.sm
                  : tabBarHeight + fabClearance,
              }} />
            }
            placeholderStyle={styles.dropSlot}
            // dragTick rather than tap: a fast drag crosses several rows between
            // frames and unthrottled ticks run together into one long buzz. The
            // lift itself is fired by ReorderableList.
            onReorder={reordered => reorderPeople(reordered.flatMap(row => ('person' in row ? [row.person.id] : [])))}
            renderItem={({ item: row, drag, isActive }) => {
              if ('section' in row) {
                const { kind, title, people: filed } = row.section;
                return <SectionHeading title={title} tone={peopleSectionColorOf(kind)} count={filed.length} />;
              }
              const person = row.person;
              const name = displayNameOf(person);
              const birthday = hasBirthday(person) ? nextBirthday(person, today) : null;
              // Only inside the same window the generator uses, so the row and
              // the task agree about when a birthday is "coming up" rather than
              // each having their own idea of soon.
              const soon = birthday
                ? (birthday.getTime() - today.getTime()) / 86_400_000 <= birthdayLeadDays
                : false;
              const birthdayLabel = birthday
                ? birthday.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
                : null;
              // A drag while sorted A to Z would reorder the visible (sorted)
              // rows rather than the hand order underneath them, so dragging is
              // off for the duration. Same trade as being off while selecting,
              // just for a different reason.
              const canDrag = !selectionMode && handOrder;
              return (
                // Every row doubles as a target for the add button being
                // dragged in; the floating copy of a dragged row registers
                // nothing, and nothing registers while sorted A to Z.
                <FabDropZone
                  zone={isActive || !handOrder ? null : { kind: 'task', key: person.id, category: null }}
                >
                <SectionCardRow {...(edges.get(row.key) ?? MIDDLE_ROW)} lifted={isActive} lineInset={ROW_TEXT_INSET}>
                <PersonRow
                  person={person}
                  name={name}
                  birthdayLabel={birthdayLabel}
                  soon={soon}
                  isActive={isActive}
                  selectionMode={selectionMode}
                  selected={selectedIds.has(person.id)}
                  onPress={openPerson}
                  onReach={reachPerson}
                  onLongPress={canDrag ? drag : undefined}
                  canDrag={canDrag}
                  onToggleSelect={toggleSelection}
                  onSwipeSelect={enterSelectionMode}
                  styles={rowStyles}
                  colors={cardColors}
                />
                </SectionCardRow>
                </FabDropZone>
              );
            }}
          />
          </FabDropZoneProvider>
        </PaintSelectionProvider>
      )}
      </PageColors>

      {!showArchived && !selectionMode && (
        <AddPersonFabWithDropLabel
          channel={fabIntentChannel}
          onPress={() => { pendingDropRef.current = null; setQuickAddVisible(true); }}
          accessibilityLabel="Add person"
          drag={fabDrag}
          dragHint="Drop on the list to add a person there. Drop on the button to cancel."
        />
      )}

      {selectionMode && (
        <SimpleBulkBar
          selectedCount={selectedIds.size}
          totalCount={visiblePeople.length}
          primary={{
            icon: showArchived ? 'arrow-undo' : 'archive',
            label: showArchived ? 'Unarchive' : 'Archive',
            onPress: handleBulkArchive,
            accessibilityLabel: showArchived ? 'Unarchive selected people' : 'Archive selected people',
          }}
          onDelete={handleBulkDelete}
          deleteAccessibilityLabel="Delete selected people"
          onSelectAll={() => selectAll(visiblePeople.map(p => p.id))}
          onDeselectAll={deselectAll}
          onCancel={exitSelection}
          bottomInset={tabBarHeight}
          onHeightChange={setBulkBarHeight}
        />
      )}

      <LazySheet open={quickAddVisible}>
        <QuickAddNameSheet
          visible={quickAddVisible}
          placeholder="New person…"
          noun="person"
          autoCapitalize="words"
          moreLabel="More details"
          onSubmit={(name) => { add(name); setQuickAddVisible(false); }}
          // Straight into the sheet with the row already created, so the birthday
          // (the reason most people are added at all) is one tap away rather than
          // needing the row to be found again afterwards.
          onOpenFull={(name) => { setNewPerson(add(name)); setQuickAddVisible(false); }}
          onClose={() => { pendingDropRef.current = null; setQuickAddVisible(false); }}
        />
      </LazySheet>

      <LazySheet open={contactPickerVisible}>
        <ContactPickerSheet
          visible={contactPickerVisible}
          // One tap adds one person and the sheet stays open, so a run of them is
          // possible without the picker ever becoming a checklist of everybody.
          onPick={draft => {
            const person = add(draft.name);
            updatePerson(person.id, {
              phoneNumber: draft.phoneNumber,
              email: draft.email,
              birthdayMonth: draft.birthdayMonth,
              birthdayDay: draft.birthdayDay,
              birthYear: draft.birthYear,
              address: draft.address,
              ...(draft.dates?.length ? { dates: draft.dates } : {}),
            });
          }}
          onClose={() => setContactPickerVisible(false)}
        />
      </LazySheet>

      <LazySheet open={newPerson !== null}>
        <PersonEditor
          visible={newPerson !== null}
          person={newPerson}
          isNew
          onClose={() => setNewPerson(null)}
        />
      </LazySheet>

      <LazySheet open={tripPlannerVisible}>
        <TripPlannerSheet
          visible={tripPlannerVisible}
          people={people}
          onPickPerson={personId => {
            setTripPlannerVisible(false);
            navigation.navigate('PersonDetail', { personId });
          }}
          onClose={() => setTripPlannerVisible(false)}
        />
      </LazySheet>
      {pullSearch.sheet}
    </View>
  );
}

/** One drawn row: a person, or the heading over a kind's section. */
type ListRow =
  | { key: string; person: Person }
  | { key: string; section: PeopleSection };

interface PersonRowProps {
  person: Person;
  name: string;
  birthdayLabel: string | null;
  soon: boolean;
  isActive: boolean;
  selectionMode: boolean;
  selected: boolean;
  // Each takes the person it acts on rather than the screen closing over them
  // per row, so one stable function serves every row and the memo below holds.
  // This list is a ReorderableList, so without it a drag re-rendered every
  // mounted row on every frame of the drag.
  onPress: (personId: string) => void;
  onReach: (personId: string, kind: PersonContactKind, url: string) => void;
  onLongPress: (() => void) | undefined;
  // Drag is also off while sorted A to Z (see canDrag at the call
  // site), which needs its own hint text distinct from selectionMode's.
  canDrag: boolean;
  onToggleSelect: (personId: string) => void;
  onSwipeSelect: (personId: string) => void;
  styles: ReturnType<typeof makeRowStyles>;
  colors: Colors;
}

/** One row of the list — same shape as ArchivedScreen's own row: a tappable
 * body plus a trailing slot that's the chevron normally and a SelectionDot
 * while bulk-selecting. Swipe left enters bulk selection, same contract as
 * every other list in the app; long press still reorders (see canDrag), and
 * swiping is disabled while already selecting so it can't fight the dot. */
const PersonRow = React.memo(function PersonRow({
  person, name, birthdayLabel, soon, isActive, selectionMode, selected,
  onPress, onReach, onLongPress, canDrag, onToggleSelect, onSwipeSelect, styles, colors,
}: PersonRowProps) {
  const paintRef = usePaintSelectionRow(person.id);
  // By what they are, so a pinned business still looks like one.
  const avatar = colors.sections[peopleSectionColorOf(person.kind)];
  const press = () => onPress(person.id);
  const toggleSelect = () => onToggleSelect(person.id);
  // Only the ones this person has details for, and none while selecting, when
  // the row's job is being picked rather than reached.
  const mapsApp = useSettingsStore(s => s.mapsApp);
  const contactActions = useMemo(
    () => (selectionMode ? [] : personContactActions(person, mapsApp)),
    [person, selectionMode, mapsApp],
  );
  const spokenMeta = birthdayLabel ? `Birthday ${birthdayLabel}` : null;
  // Shared by the swipe and the iPhone Mirroring button.
  const swipeSelect = { onSelect: () => onSwipeSelect(person.id), accessibilityLabel: `Select ${name}` };
  return (
    <SwipeableRow
      enabled={!selectionMode}
      selectAction={swipeSelect}
    >
      <View
        ref={paintRef}
        style={[styles.row, isActive && styles.rowActive, selectionMode && selected && styles.rowSelected]}
      >
        <View style={styles.rowTop}>
        <TouchableOpacity
          style={styles.rowBody}
          onPress={press}
          onLongPress={onLongPress}
          delayLongPress={interaction.delayLongPress}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole={selectionMode ? 'checkbox' : 'button'}
          accessibilityState={selectionMode ? { checked: selected } : undefined}
          accessibilityLabel={spokenMeta ? `${name}. ${spokenMeta}` : name}
          accessibilityHint={selectionMode || !canDrag ? undefined : 'Long press to reorder'}
        >
          <View style={[styles.avatar, { backgroundColor: avatar.tint }]}>
            <Text maxFontSizeMultiplier={textScale.badge} style={[styles.avatarText, { color: avatar.ink }]}>{name.slice(0, 1).toUpperCase()}</Text>
          </View>
          <View style={styles.info}>
            <Text style={styles.name} numberOfLines={1}>{name}</Text>
            {birthdayLabel && (
              <View style={styles.metaRow}>
                <Ionicons
                  name="gift-outline"
                  size={11}
                  // Accent only inside the lead window, and accent rather than a
                  // warning colour: a birthday coming up is a nice thing, not a
                  // debt. Nothing on this screen is ever red.
                  color={soon ? colors.accent : colors.textTertiary}
                />
                <Text style={[styles.metaText, soon && styles.metaSoon]} numberOfLines={1}>
                  {birthdayLabel}
                </Text>
              </View>
            )}
          </View>
        </TouchableOpacity>
        <SwipeActionButtons enabled={!selectionMode} selectAction={swipeSelect} />
        {selectionMode ? (
          <SelectionDot selected={selected} onPress={toggleSelect} />
        ) : (
          <Ionicons name="chevron-forward" size={16} color={colors.textTertiary} />
        )}
        </View>
        {/* Under the name rather than beside it, so the name keeps the whole
            row and a person with all four buttons still reads in full. */}
        {contactActions.length > 0 && (
          <View style={styles.contactRow}>
            {contactActions.map(action => (
              <HoverTouchable
                key={action.kind}
                style={styles.contactButton}
                // 36pt drawn, 44pt touched. The row's 8pt gap is exactly the two slops.
                hitSlop={4}
                onPress={() => onReach(person.id, action.kind, action.url)}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={`${action.label} ${name}`}
              >
                <Ionicons name={action.icon} size={iconSize.sm} color={colors.accent} />
              </HoverTouchable>
            ))}
          </View>
        )}
      </View>
    </SwipeableRow>
  );
});

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  reorderNote: {
    marginHorizontal: spacing.md, marginTop: spacing.smd,
    color: colors.textSecondary, fontSize: font.sm, lineHeight: lineHeight.sm,
  },
  dropSlot: {
    marginHorizontal: sectionCard.inset,
    borderWidth: spacing.xs,
    borderColor: colors.card,
    backgroundColor: colors.bgTertiary,
  },
});

const AVATAR = 36;
/** Where a name starts, which is where the hairline between two rows does. */
const ROW_TEXT_INSET = spacing.md + AVATAR + spacing.md;

/** What is inside a section's card, from `useCardColors`. */
const makeRowStyles = (colors: Colors) => StyleSheet.create({
  // Flush, so it slides over the swipe panel rather than beside it.
  row: {
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.md, paddingVertical: 14,
  },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  // Lined up under the name: the avatar's width plus the gap after it.
  contactRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm,
    marginLeft: AVATAR + spacing.md, marginTop: spacing.smd,
  },
  contactButton: {
    width: 36, height: 36, borderRadius: radius.full,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.accentSubtle,
  },
  rowActive: { backgroundColor: colors.bgTertiary },
  // Opaque, not `colors.accentSubtle` directly: this can be applied the
  // instant a swipe-select commits, while SwipeableRow's own panel is still
  // open behind this row mid-close-animation — see the note on
  // `flattenOverlay`.
  rowSelected: { backgroundColor: flattenOverlay(colors.accentSubtle, colors.bg) },
  rowBody: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, minWidth: 0 },
  avatar: {
    width: AVATAR, height: AVATAR, borderRadius: radius.full,
    alignItems: 'center', justifyContent: 'center',
  },
  avatarText: { fontSize: font.md, fontWeight: fontWeight.semibold },
  info: { flex: 1 },
  name: { ...rowTitle(colors) },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: spacing.xxs },
  metaText: { ...rowMeta(colors) },
  metaSoon: { color: colors.accent },
});
