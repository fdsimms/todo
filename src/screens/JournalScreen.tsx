import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, FlatList, StyleSheet, TouchableOpacity, Alert, type GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useRoute } from '@react-navigation/native';
import { format } from 'date-fns/format';
import type { JournalEntry, JournalKind } from '../types';
import { useJournalStore } from '../store/useJournalStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import { CardSection } from '../components/CardSection';
import { PageColors, useCardColors, useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, sectionCard, type Colors } from '../theme';
import Ionicons from '@expo/vector-icons/Ionicons';
import { haptics } from '../utils/haptics';
import { dayKeyOf, getCurrentDayStart, pastDayHeading } from '../utils/dateUtils';
import {
  JOURNAL_KIND_COPY,
  countWords,
  daysReachingWordGoal,
  entriesOfKind,
  entriesWithTag,
  groupJournalByDay,
  journalSnippet,
  journalStats,
  justOpened,
  onThisDay,
  randomJournalDay,
  formatWordCount,
  openEntries,
  searchJournal,
  sealedEntries,
  type JournalDay,
} from '../utils/journal';
import { dropSealedNoteReminder } from '../utils/sealedNoteTasks';
import {
  journalExportCsv,
  journalExportFileName,
  journalExportMarkdown,
  journalExportSummary,
  type JournalExportFormat,
} from '../utils/journalExport';
import { writeExportFile, shareCsvFile, shareMarkdownFile, discardBackupFile, canShare } from '../utils/backupFile';
import { navigateToTab } from '../navigation/navigationRef';
import { useFilterField } from '../hooks/useFilterField';
import { useRouteArrival } from '../hooks/useRouteArrival';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useJournalAccess } from '../hooks/useJournalAccess';
import { HeaderFact, ScreenHeader } from '../components/ScreenHeader';
import { HubPills } from '../components/HubPills';
import { ScreenSettingsSheet } from '../components/ScreenSettingsSheet';
import { useScreenSettings } from '../hooks/useScreenSettings';
import { ActionMenu, type ActionMenuAction } from '../components/ActionMenu';
import type { CardAnchor } from '../components/CardSheet';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { EmptyState } from '../components/EmptyState';
import { SearchField } from '../components/SearchField';
import { JournalEntrySheet } from '../components/JournalEntrySheet';
import { JournalPhotoStrip } from '../components/JournalPhotoStrip';
import { JournalText } from '../components/JournalText';
import { JournalWordGoalSheet } from '../components/JournalWordGoalSheet';
import { JournalDaySheet } from '../components/JournalDaySheet';
import { JournalMonthSheet } from '../components/JournalMonthSheet';
import { SheetFlow } from '../components/SheetFlow';
import { journalPlainText } from '../utils/journalMarkdown';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { Fab, useFabClearance } from '../components/Fab';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { BUTTON_LABEL } from '../copy/shared';
import { LazySheet } from '../components/LazySheet';
import { animateLayout } from '../utils/layoutAnimation';
import { useClockTimeToken } from '../hooks/useClockTimeToken';
import { HoverTouchable } from '../components/HoverTouchable';

/**
 * The labels and people on an entry, under its words. A tag is a button that
 * narrows the list to it; the people are plain text, since their page is where
 * the entries about them are read.
 */
function EntryMeta({ entry, personName, onTag, styles }: {
  entry: JournalEntry;
  personName: (id: string) => string | null;
  onTag: (tag: string) => void;
  styles: ReturnType<typeof makeRowStyles>;
}) {
  const names = (entry.personIds ?? []).map(personName).filter((n): n is string => n !== null);
  const tags = entry.tags ?? [];
  if (tags.length === 0 && names.length === 0) return null;
  return (
    <View style={styles.metaRow}>
      {names.length > 0 && <Text style={styles.metaText}>{`About ${names.join(', ')}`}</Text>}
      {tags.map(tag => (
        <HoverTouchable
          key={tag}
          style={styles.tagChip}
          activeOpacity={interaction.activeOpacity}
          onPress={() => { haptics.tap(); onTag(tag); }}
          accessibilityRole="button"
          accessibilityLabel={`Show only entries tagged ${tag}`}
        >
          <Text style={styles.tagChipText}>{tag}</Text>
        </HoverTouchable>
      ))}
    </View>
  );
}

/** What each kind's screen calls itself, by kind. The copy that varies with the writing is `JOURNAL_KIND_COPY`. */
const KIND_UI: Record<JournalKind, {
  route: 'Journal' | 'Dreams' | 'Notes';
  hub: 'writing';
  icon: 'book-outline' | 'cloudy-night-outline' | 'document-text-outline';
  settingsTitle: string;
  shareTitle: string;
  randomLabel: string;
  writeLabel: string;
  emptyAction: string;
  searchLabel: string;
  lockedTitle: string;
}> = {
  journal: {
    route: 'Journal', hub: 'writing', icon: 'book-outline', settingsTitle: 'Journal settings', shareTitle: 'Share your journal',
    randomLabel: 'Read a random journal page', writeLabel: 'Write in your journal', emptyAction: 'Write an entry',
    searchLabel: 'Search your journal', lockedTitle: 'Journal is locked',
  },
  dream: {
    route: 'Dreams', hub: 'writing', icon: 'cloudy-night-outline', settingsTitle: 'Dream settings', shareTitle: 'Share your dreams',
    randomLabel: 'Read a random dream page', writeLabel: 'Write down a dream', emptyAction: 'Write down a dream',
    searchLabel: 'Search your dreams', lockedTitle: 'Dreams are locked',
  },
  note: {
    route: 'Notes', hub: 'writing', icon: 'document-text-outline', settingsTitle: 'Notes settings', shareTitle: 'Share your notes',
    randomLabel: 'Read a random notes page', writeLabel: 'Write a note', emptyAction: 'Write a note',
    searchLabel: 'Search your notes', lockedTitle: 'Notes are locked',
  },
};

/**
 * The journal, the dream log, or notes: one screen over `useJournalStore`, split by
 * `kind` — see `docs/arch/journal.md`.
 *
 * Read as a diary: days newest first, each day one page, its entries (the
 * snippets the part-of-day reminders ask for) in the order they were written
 * with only their time between them, the words at body size. Counts only, and nothing derived from
 * what was written.
 */
function JournalLogContent({ kind }: { kind: JournalKind }) {
  const timeToken = useClockTimeToken();
  const pullSearch = usePullToSearch();
  const colors = useColors();
  const cardColors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const rowStyles = useMemo(() => makeRowStyles(cardColors), [cardColors]);
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const fabClearance = useFabClearance();
  const copy = JOURNAL_KIND_COPY[kind];
  const ui = KIND_UI[kind];
  const route = ui.route;
  const screenSettings = useScreenSettings(route, ui.settingsTitle);

  const all = useJournalStore(s => s.entries);
  const openNow = useJournalStore(s => s.openNow);
  const todayKey = dayKeyOf(getCurrentDayStart());
  const written = useMemo(() => entriesOfKind(all, kind), [all, kind]);
  // A sealed note to your future self is read nowhere before its day, the
  // list, search, the counts and the export included (openEntries). It shows
  // only as the count above the list.
  const entries = useMemo(() => openEntries(written, todayKey), [written, todayKey]);
  const sealed = useMemo(() => sealedEntries(written, todayKey), [written, todayKey]);
  const opened = useMemo(() => justOpened(entries, todayKey), [entries, todayKey]);
  const search = useFilterField();
  // One tag the list is narrowed to, set by tapping a tag on an entry.
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  // A tag tapped on an entry narrows the list in place, so the rows that
  // drop out ease away rather than vanishing in one frame.
  const filterByTag = useCallback((tag: string) => {
    animateLayout();
    setTagFilter(tag);
  }, []);
  const days = useMemo(() => {
    const found = searchJournal(entries, search.query);
    return groupJournalByDay(tagFilter ? entriesWithTag(found, tagFilter) : found);
  }, [entries, search.query, tagFilter]);
  const pastYears = useMemo(() => onThisDay(entries, kind, todayKey), [entries, kind, todayKey]);
  const people = usePersonStore(s => s.people);
  const personName = (id: string): string | null => {
    const person = people.find(p => p.id === id);
    return person ? displayNameOf(person) : null;
  };
  // The month grid and the page it opens, or a random page.
  const [monthOpen, setMonthOpen] = useState(false);
  const [dayOpen, setDayOpen] = useState(false);
  const [shownDay, setShownDay] = useState<string | null>(null);
  const [dayIsRandom, setDayIsRandom] = useState(false);
  const showDay = (dayKey: string, random: boolean) => {
    setShownDay(dayKey);
    setDayIsRandom(random);
    setMonthOpen(false);
    setDayOpen(true);
  };
  const showRandomDay = () => {
    const pick = randomJournalDay(entries, kind, todayKey);
    if (pick) showDay(pick, true);
  };
  const stats = useMemo(() => journalStats(entries, todayKey.slice(0, 7)), [entries, todayKey]);
  // Only the journal has a goal: a dream is written down as it is remembered.
  const wordGoal = useSettingsStore(s => (kind === 'journal' ? s.journalWordGoal : null));
  const [goalOpen, setGoalOpen] = useState(false);
  // Every snippet of a day, not just the ones a search leaves showing.
  const wordsByDay = useMemo(() => {
    const byDay = new Map<string, number>();
    for (const e of entries) byDay.set(e.dayKey, (byDay.get(e.dayKey) ?? 0) + countWords(e.text));
    return byDay;
  }, [entries]);
  const goalDays = useMemo(
    () => (wordGoal === null ? 0 : daysReachingWordGoal(entries, wordGoal)),
    [entries, wordGoal],
  );
  const keyboardScroll = useKeyboardInsetScroll<FlatList<JournalDay>>({ refreshing: pullSearch.pulling });
  const scrollTop = useListScrollToTop(keyboardScroll);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<JournalEntry | null>(null);

  // `dundundun://journal?log=1` / `dreams?log=1`, the reminder task's link.
  // Stamped and tracked against what was handled, as MoodScreen's openLog is,
  // with the same `returnTo` hand-back once the sheet closes.
  const routeInfo = useRoute<{ key: string; name: string; params?: { openLog?: number; openEntry?: string; dictate?: number; returnTo?: string } }>();
  // `mic=1`, the row's microphone: the sheet opens already listening. Cleared
  // when it closes, so reopening it any other way starts silent.
  const [dictateOnOpen, setDictateOnOpen] = useState(false);
  const [returnTo, setReturnTo] = useState<string | undefined>(undefined);
  useRouteArrival(routeInfo.params?.openLog, () => {
    const params = routeInfo.params;
    setReturnTo(params?.returnTo);
    // `entry=<id>`, a sealed note's reminder: that note, once it's open.
    // One still sealed (the task tapped from Later) or since deleted opens
    // nothing, rather than a blank page in its place.
    const wanted = params?.openEntry;
    if (wanted) {
      const entry = entries.find(e => e.id === wanted);
      if (!entry) return;
      setEditing(entry);
      setSheetOpen(true);
      return;
    }
    setEditing(null);
    setDictateOnOpen(params?.dictate !== undefined);
    setSheetOpen(true);
  });

  /** Offers to open the soonest sealed note now rather than on its day. */
  const openSealedEarly = () => {
    const next = sealed[0];
    if (!next) return;
    haptics.tap();
    Alert.alert(
      'Open a note early?',
      `The next one was written on ${format(new Date(`${next.dayKey}T00:00:00`), 'MMMM d, yyyy')} to open on ${format(new Date(`${next.openOn}T00:00:00`), 'MMMM d, yyyy')}.`,
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          text: 'Open it now',
          onPress: () => {
            openNow(next.id);
            dropSealedNoteReminder(next.id);
            setReturnTo(undefined);
            setEditing({ ...next, openOn: null });
            setSheetOpen(true);
          },
        },
      ],
    );
  };

  const openNew = () => { setReturnTo(undefined); setEditing(null); setSheetOpen(true); };
  const openEdit = (entry: JournalEntry) => { haptics.tap(); setReturnTo(undefined); setEditing(entry); setSheetOpen(true); };
  const closeSheet = () => {
    setSheetOpen(false);
    setEditing(null);
    setDictateOnOpen(false);
    if (returnTo) {
      navigateToTab(returnTo);
      setReturnTo(undefined);
    }
  };

  const [sharing, setSharing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [moreAnchor, setMoreAnchor] = useState<CardAnchor | null>(null);
  const shareTitle = ui.shareTitle;

  /**
   * Hand this kind's entries to the share sheet as Markdown or CSV, the
   * medication screen's flow: the summary is confirmed before anything is written, and
   * the file is deleted the moment the share sheet closes.
   */
  const share = async () => {
    if (entries.length === 0 || sharing) return;
    haptics.tap();
    const chosen = await new Promise<JournalExportFormat | null>(resolve => {
      Alert.alert(shareTitle, journalExportSummary(entries, kind), [
        { text: BUTTON_LABEL.cancel, style: 'cancel', onPress: () => resolve(null) },
        { text: 'Share as Markdown', onPress: () => resolve('markdown') },
        { text: 'Share as CSV', onPress: () => resolve('csv') },
      ], { onDismiss: () => resolve(null) });
    });
    if (!chosen) return;

    setSharing(true);
    let uri: string | null = null;
    try {
      if (!(await canShare())) {
        Alert.alert('Can’t share from this device', 'This device cannot open a share sheet.');
        return;
      }
      const body = chosen === 'markdown'
        ? journalExportMarkdown(entries, kind, personName)
        : journalExportCsv(entries, kind, personName);
      uri = writeExportFile(body, journalExportFileName(kind, new Date(), chosen));
      await (chosen === 'markdown' ? shareMarkdownFile(uri, shareTitle) : shareCsvFile(uri, shareTitle));
    } catch {
      Alert.alert('Couldn’t export', 'The file couldn’t be written. Try again.');
    } finally {
      if (uri) discardBackupFile(uri);
      setSharing(false);
    }
  };

  // The header's facts: days written in, then this month's, then days that reached the goal.
  const headerFacts = stats.dayCount === 0 ? [] : [
    `${stats.dayCountInMonth} this month`,
    ...(wordGoal === null ? [] : [`${goalDays} reached ${wordGoal.toLocaleString('en-US')} words`]),
  ];

  /** A day's name with its date beside it, in gold for today. */
  const dayHeading = (dayKey: string) => {
    const { title, date, isToday } = pastDayHeading(dayKey);
    return { title, aside: date, tone: isToday ? 'gold' : 'gray' } as const;
  };

  /** What else its heading says: its words, set against the goal when there is one. */
  const dayWordsLabel = (dayKey: string): string => {
    const words = wordsByDay.get(dayKey) ?? 0;
    return wordGoal === null
      ? formatWordCount(words)
      : `${words.toLocaleString('en-US')} of ${wordGoal.toLocaleString('en-US')} words`;
  };

  const moreActions: ActionMenuAction[] = [
    ...(kind === 'journal' ? [{
      key: 'goal', label: wordGoal === null ? 'Set a word goal' : 'Edit your word goal', icon: 'text-outline',
      onPress: () => setGoalOpen(true),
    } as const] : []),
    // Only once there is something to read or share.
    ...(entries.length > 0 ? [
      { key: 'random', label: ui.randomLabel, icon: 'shuffle', onPress: showRandomDay },
      { key: 'share', label: shareTitle, icon: 'share-outline', onPress: () => { void share(); } },
    ] as const : []),
    ...(screenSettings.hasSettings ? [{
      key: 'settings', label: ui.settingsTitle, icon: 'settings-outline', onPress: () => screenSettings.open(moreAnchor),
    } as const] : []),
  ];

  const header = (
    <>
      <ScreenHeader
        title={copy.title}
        overline={stats.dayCount === 0 ? undefined : `${stats.dayCount} ${stats.dayCount === 1 ? 'day' : 'days'}`}
        overlineExtra={headerFacts.map(fact => <HeaderFact key={fact} text={fact} />)}
        actions={[
          ...(entries.length > 0 ? [{
            icon: 'calendar-outline' as const,
            onPress: () => { haptics.tap(); setMonthOpen(true); },
            accessibilityLabel: 'See the days you have written',
          }] : []),
          ...(moreActions.length > 0 ? [{
            icon: 'ellipsis-horizontal' as const,
            onPress: (e: GestureResponderEvent) => {
              haptics.tap();
              setMoreAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
              setMoreOpen(true);
            },
            loading: sharing,
            accessibilityLabel: 'More options',
          }] : []),
        ]}
      />
      <ActionMenu visible={moreOpen} title={copy.title} actions={moreActions} anchor={moreAnchor} onClose={() => setMoreOpen(false)} />
      <ScreenSettingsSheet {...screenSettings.sheet} />
      <JournalWordGoalSheet visible={goalOpen} onClose={() => setGoalOpen(false)} />
    </>
  );
  const tabs = <HubPills hub={ui.hub} active={route} />;
  const addButton = <Fab onPress={openNew} accessibilityLabel={ui.writeLabel} />;

  const sheet = (
    <>
      <LazySheet open={sheetOpen}>
        <JournalEntrySheet visible={sheetOpen} kind={kind} editing={editing} dictateOnOpen={dictateOnOpen} onClose={closeSheet} />
      </LazySheet>
      {/* The month grid and the page it opens are one sheet that crossfades,
          not one sliding down and the other sliding up. See `SheetFlow`. */}
      <LazySheet open={monthOpen || dayOpen}>
        <SheetFlow name="Journal pages" visible={monthOpen || dayOpen}>
          <JournalMonthSheet
            visible={monthOpen}
            kind={kind}
            onPickDay={dayKey => showDay(dayKey, false)}
            onClose={() => setMonthOpen(false)}
          />
          <JournalDaySheet
            visible={dayOpen}
            kind={kind}
            dayKey={shownDay}
            onAnother={dayIsRandom ? showRandomDay : undefined}
            onEdit={entry => { setDayOpen(false); openEdit(entry); }}
            onClose={() => setDayOpen(false)}
          />
        </SheetFlow>
      </LazySheet>
    </>
  );

  // A note for later and nothing else is still something written, so the
  // list (with its sealed card) shows rather than the empty state.
  if (entries.length === 0 && sealed.length === 0) {
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        {header}
        <PageColors>
        {tabs}
        <EmptyState
          icon={ui.icon}
          title={copy.emptyTitle}
          subtitle={copy.emptySubtitle}
          actionLabel={ui.emptyAction}
          onAction={() => { haptics.tap(); openNew(); }}
          bottomOffset={tabBarHeight}
        />
        </PageColors>
        {addButton}
        {sheet}
      </View>
    );
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      {header}
      <PageColors>
      {tabs}
      <SearchField
        field={search}
        placeholder={ui.searchLabel}
        accessibilityLabel={ui.searchLabel}
        style={styles.search}
      />
      {tagFilter && (
        <View style={styles.activeFilterRow}>
          <TouchableOpacity
            style={styles.activeFilter}
            activeOpacity={interaction.activeOpacity}
            onPress={() => { haptics.tap(); animateLayout(); setTagFilter(null); }}
            accessibilityRole="button"
            accessibilityLabel={`Showing only ${tagFilter}. Clear this filter`}
          >
            <Text style={styles.activeFilterText}>{tagFilter}</Text>
            <Ionicons name="close" size={iconSize.sm} color={colors.onAccent} />
          </TouchableOpacity>
        </View>
      )}
      <FlatList
        ref={scrollTop.ref}
        refreshControl={pullSearch.refreshControl}
        {...keyboardScroll.props}
        {...scrollTop.listProps}
        style={styles.list}
        data={days}
        keyExtractor={day => day.dayKey}
        contentContainerStyle={{ paddingBottom: Math.max(tabBarHeight + fabClearance, scrollTop.clearance) }}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={search.query || tagFilter ? null : (
          <>
            {pastYears.length > 0 && (
              <CardSection title="On this day" tone="purple">
                {pastYears.map(past => (
                  <TouchableOpacity
                    key={past.dayKey}
                    style={rowStyles.entryRow}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); showDay(past.dayKey, false); }}
                    accessibilityRole="button"
                    accessibilityLabel={`${past.yearsAgo === 1 ? 'A year ago' : `${past.yearsAgo} years ago`}: ${journalSnippet(past.entries[0].text)}`}
                  >
                    <Text style={rowStyles.entryTime}>
                      {`${past.yearsAgo === 1 ? '1 year ago' : `${past.yearsAgo} years ago`}, ${format(new Date(`${past.dayKey}T12:00:00`), 'MMMM d, yyyy')}`}
                    </Text>
                    <Text style={rowStyles.entryText} numberOfLines={3}>{journalSnippet(past.entries[0].text)}</Text>
                  </TouchableOpacity>
                ))}
              </CardSection>
            )}
            {sealed.length > 0 && (
              <CardSection>
                <TouchableOpacity
                  style={rowStyles.sealedRow}
                  activeOpacity={interaction.activeOpacity}
                  onPress={openSealedEarly}
                  accessibilityRole="button"
                  accessibilityLabel={`${sealedLabel(sealed.length)}. The next opens ${format(new Date(`${sealed[0].openOn}T00:00:00`), 'EEEE, MMMM d, yyyy')}`}
                  accessibilityHint="Offers to open the next one early"
                >
                  <Ionicons name="lock-closed-outline" size={iconSize.md} color={colors.textSecondary} />
                  <View style={rowStyles.sealedText}>
                    <Text style={rowStyles.sealedTitle}>{sealedLabel(sealed.length)}</Text>
                    <Text style={rowStyles.sealedSub}>
                      {`The next opens ${format(new Date(`${sealed[0].openOn}T00:00:00`), 'EEEE, MMMM d, yyyy')}.`}
                    </Text>
                  </View>
                </TouchableOpacity>
              </CardSection>
            )}
            {opened.length > 0 && (
              <CardSection title="Just opened" tone="purple">
                {opened.map(entry => (
                  <TouchableOpacity
                    key={entry.id}
                    style={rowStyles.entryRow}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => openEdit(entry)}
                    accessibilityRole="button"
                    accessibilityLabel={`Note written on ${format(new Date(`${entry.dayKey}T00:00:00`), 'MMMM d, yyyy')}: ${journalPlainText(entry.text)}`}
                  >
                    <Text style={rowStyles.entryTime}>
                      {`Written ${format(new Date(`${entry.dayKey}T00:00:00`), 'MMMM d, yyyy')}`}
                    </Text>
                    <JournalText text={entry.text} textStyle={rowStyles.entryText} />
                  </TouchableOpacity>
                ))}
              </CardSection>
            )}
          </>
        )}
        ListEmptyComponent={
          search.query || entries.length > 0
            ? <Text style={styles.noMatch}>Nothing matches that search.</Text>
            : null
        }
        renderItem={({ item: day }) => (
          <CardSection {...dayHeading(day.dayKey)} count={dayWordsLabel(day.dayKey)}>
            <View style={rowStyles.page}>
              {day.entries.map(entry => (
                <TouchableOpacity
                  key={entry.id}
                  style={rowStyles.pageEntry}
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => openEdit(entry)}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit ${copy.one} from ${format(new Date(entry.loggedAt), timeToken)}: ${journalPlainText(entry.text)}`}
                >
                  <Text style={rowStyles.entryTime}>{format(new Date(entry.loggedAt), timeToken)}</Text>
                  <JournalText text={entry.text} textStyle={rowStyles.entryText} />
                  {(entry.photos ?? []).length > 0 && (
                    <View style={rowStyles.entryPhotos}>
                      <JournalPhotoStrip photos={entry.photos ?? []} title={format(new Date(entry.loggedAt), `MMMM d, ${timeToken}`)} size={72} />
                    </View>
                  )}
                  <EntryMeta entry={entry} personName={personName} onTag={filterByTag} styles={rowStyles} />
                </TouchableOpacity>
              ))}
            </View>
          </CardSection>
        )}
      />
      </PageColors>
      {addButton}
      {sheet}
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
    </View>
  );
}

function sealedLabel(count: number): string {
  return count === 1 ? '1 note for later' : `${count} notes for later`;
}

/**
 * The journal lock (Settings › Privacy & AI) in front of the screen. The
 * content is a separate component so none of its stores, searches or sheets
 * mount while locked, and a reminder's `?log=1` link is handled once it is
 * opened, since the route params are still there when it mounts.
 */
function JournalLogScreen({ kind }: { kind: JournalKind }) {
  const { locked, unlock } = useJournalAccess();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const tabBarHeight = useBottomTabBarHeight();
  const copy = JOURNAL_KIND_COPY[kind];
  const route = KIND_UI[kind].route;

  // Asks as soon as the screen is shown, as the app lock does. A cancel leaves
  // the button below for another go.
  useEffect(() => {
    if (locked) unlock();
  }, [locked, unlock]);

  if (!locked) return <JournalLogContent kind={kind} />;
  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader title={copy.title} />
      <PageColors>
      <HubPills hub={KIND_UI[kind].hub} active={route} />
      <EmptyState
        icon="lock-closed-outline"
        title={KIND_UI[kind].lockedTitle}
        subtitle="Unlock with Face ID to read and write here."
        actionLabel="Unlock"
        onAction={() => { unlock(); }}
        bottomOffset={tabBarHeight}
      />
      </PageColors>
    </View>
  );
}

export function JournalScreen() {
  return <JournalLogScreen kind="journal" />;
}

export function DreamsScreen() {
  return <JournalLogScreen kind="dream" />;
}

export function NotesScreen() {
  return <JournalLogScreen kind="note" />;
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  search: { marginHorizontal: sectionCard.inset, marginTop: spacing.sm },
  activeFilterRow: { paddingHorizontal: sectionCard.inset, paddingTop: spacing.sm, flexDirection: 'row' },
  activeFilter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.accentFill,
    borderRadius: radius.full,
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.xsm,
  },
  activeFilterText: { color: colors.onAccent, fontSize: font.sm, fontWeight: fontWeight.semibold },
  list: { flex: 1 },
  noMatch: {
    fontSize: font.sm,
    color: colors.textSecondary,
    textAlign: 'center',
    marginTop: spacing.lg,
  },
});

/** What is inside a section's card, from `useCardColors`. */
const makeRowStyles = (colors: Colors) => StyleSheet.create({
  entryPhotos: { marginTop: spacing.sm },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  metaText: { color: colors.textSecondary, fontSize: font.xs },
  tagChip: {
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.full,
    paddingHorizontal: spacing.smd,
    paddingVertical: spacing.xxs,
  },
  tagChipText: { color: colors.text, fontSize: font.xs },
  // One page per day: no rule between snippets, just their times, so a day
  // written in three sittings reads as one entry.
  page: { paddingBottom: spacing.sm },
  pageEntry: { paddingTop: spacing.smd, paddingHorizontal: spacing.md },
  entryRow: { paddingVertical: spacing.smd, paddingHorizontal: spacing.md },
  entryTime: {
    fontSize: font.xs,
    color: colors.textSecondary,
    marginBottom: spacing.xs,
  },
  entryText: {
    fontSize: font.md,
    color: colors.text,
  },
  sealedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.md,
  },
  sealedText: { flex: 1, gap: spacing.xxs },
  sealedTitle: { fontSize: font.md, fontWeight: fontWeight.medium, color: colors.text },
  sealedSub: { fontSize: font.sm, color: colors.textSecondary },
});
