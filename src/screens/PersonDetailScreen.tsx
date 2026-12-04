import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useWithoutLockedTasks } from '../hooks/useWithoutLockedTasks';
import { useWorkModeTasks } from '../hooks/useWorkModeTasks';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useShallow } from 'zustand/react/shallow';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import { PinIcon } from '../components/PinIcon';
import { useCalendarStore } from '../store/useCalendarStore';
import { usePersonNoteStore } from '../store/usePersonNoteStore';
import { format } from 'date-fns/format';
import { useJournalStore } from '../store/useJournalStore';
import { useJournalAccess } from '../hooks/useJournalAccess';
import { JournalDaySheet } from '../components/JournalDaySheet';
import { entriesAboutPerson, journalSnippet } from '../utils/journal';
import type { JournalKind } from '../types';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { TaskEditor } from '../components/TaskEditor';
import { LazySheet } from '../components/LazySheet';
import { useProjectStore } from '../store/useProjectStore';
import { DetailHeader } from '../components/DetailHeader';
import { EmptyState } from '../components/EmptyState';
import { InlineAction } from '../components/InlineAction';
import { EditorRow } from '../components/EditorRow';
import { ActionMenu } from '../components/ActionMenu';
import { BirthdayPicker } from '../components/BirthdayPicker';
import { PersonFieldSheet, type PersonFieldRequest } from '../components/PersonFieldSheet';
import {
  filledPersonFields, addablePersonFields, personFieldValue, personFieldPatch,
  type PersonFieldKey,
} from '../utils/personFields';
import { PersonEditor } from '../components/PersonEditor';
import { PersonHistorySheet } from '../components/PersonHistorySheet';
import { PersonNoteSheet } from '../components/PersonNoteSheet';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, fontWeight, radius, interaction, iconSize, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { navigateToTab } from '../navigation/navigationRef';
import { animateLayout } from '../utils/layoutAnimation';
import { dayKeyOf, getCurrentDayStart } from '../utils/dateUtils';
import type { PersonNote, PersonNoteKind } from '../types';
import { PERSON_NOTE_KINDS } from '../types';
import { suggestedHistoryEvents } from '../utils/calendarHistory';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { peopleForEvent, upcomingEventsWith } from '../utils/eventPeople';
import { isDemoModeActive } from '../utils/demoState';
import { QuickEventSheet } from '../components/QuickEventSheet';
import {
  PERSON_NOTE_HEADINGS,
  describeNoteDay,
  isStaleNote,
  notesOfKind,
} from '../utils/personNotes';
import { telUrl, smsUrl } from '../utils/phone';
import { personContactActions } from '../utils/peopleList';
import { type ReachOutKind } from '../utils/reachOutIntent';
import { tasksNaming } from '../utils/peopleRegistry';
import { nextPersonDate } from '../utils/personDateTasks';
import { openExternalUrl, type ExternalKind } from '../utils/openExternalUrl';
import {
  daysSinceTogether,
  describeDaysSince,
  describeLastTogether,
  lastTogether,
  personHistory,
  personUndated,
  personUpcoming,
  personWaiting,
  type HistoryEntry,
} from '../utils/personHistory';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { explainLockedDelete } from '../utils/lockedDelete';
import { HoverTouchable } from '../components/HoverTouchable';
import { taskById } from '../utils/taskRows';

type RootStackParamList = {
  // `returnTo` is the tab a task row's people link was tapped from (see
  // `resetToPeople`). Absent when opened from the People list itself.
  PersonDetail: { personId: string; returnTo?: string };
};

/** How many calendar offers show before the rest go behind "Show N more". */
const SUGGESTION_PREVIEW_COUNT = 5;

/**
 * One person: what you have done together, and what is coming up.
 *
 * **This is the one screen allowed to state a day count**, and the exception is
 * deliberate rather than an oversight — see rule 2 in `docs/arch/people.md`.
 * Opening somebody's screen is an act of going to look, and being told is what
 * grades you. It is rendered plainly, in the quiet grey, with no colour that
 * means late: a gap is not a debt.
 *
 * **What is coming up sits above what already happened**, which is most of what
 * stops the page reading as an obituary. A person you are seeing on Saturday
 * should say so before anything about March.
 *
 * **What you know about them sits above both**, which looks like it argues with
 * rule 1 ("lead with the good part") and does not. The headline fact rule 1 is
 * about is "Last together: March 14", and that is the first thing on the page,
 * in the summary row. What follows it is ordered by what somebody opens this
 * screen *for*: the notes are short, few, and the thing you came to check
 * before calling; the history is long and is the destination you scroll to. Put
 * the notes under it and they are behind however many afternoons you have had
 * together, which is the one place they are no use.
 *
 * There is no score, no streak, no bar, and nothing comparing this person to
 * any other. The history is a list of things you did, which is the artifact the
 * whole feature is built around (rule 1).
 *
 * **It is also the only place calendar events are offered as history**, and
 * that placement is the safeguard rather than a layout choice — see "Where the
 * two lines actually fall" in `docs/arch/people.md`. A guess about who you
 * spent an evening with may be *offered* on a screen you navigated to on
 * purpose; it may not be written down on its own, and it may not appear on
 * Today, in a banner, or as a count anywhere. Same argument that lets the day
 * count live here and nowhere else.
 */
export function PersonDetailScreen() {
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const navigation = useNavigation();
  const route = useRoute<RouteProp<RootStackParamList, 'PersonDetail'>>();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const person = usePersonStore(s => s.people.find(p => p.id === route.params.personId) ?? null);
  const addCompletedTask = useTaskStore(s => s.addCompletedTask);
  const updateTask = useTaskStore(s => s.updateTask);
  const deleteTask = useTaskStore(s => s.deleteTask);
  // The index rather than a scan: `Task.personIds` is an array on the row (see
  // the field note), so this is the reverse direction and it is rebuilt only
  // when the store replaces its array.
  const allTasks = useWorkModeTasks(useWithoutLockedTasks(useTaskStore(useShallow(s => s.tasks))));
  const [editing, setEditing] = useState(false);
  // The details card edits one field at a time, in a short card of its own.
  const [fieldRequest, setFieldRequest] = useState<PersonFieldRequest | null>(null);
  const [birthdayOpen, setBirthdayOpen] = useState(false);
  const [addDetailOpen, setAddDetailOpen] = useState(false);

  const personId = route.params.personId;
  const returnTo = route.params.returnTo;
  // A bare `goBack` lands on the People tab that `resetToPeople` switched to on
  // the way in. When the person was opened from another tab, go back there.
  const handleBack = () => {
    if (returnTo) navigateToTab(returnTo);
    else navigation.goBack();
  };
  const tasks =useMemo(() => tasksNaming(personId), [personId, allTasks]);
  // Projects that name this person (Project.personIds): the trip with them,
  // the party they're helping with. Active first, then finished; filed-away
  // ones left out. In the projects' own order, never ranked.
  const allProjects = useProjectStore(useShallow(s => s.projects));
  const theirProjects = useMemo(
    () => allProjects
      .filter(p => !p.archived && (p.personIds ?? []).includes(personId))
      .sort((a, b) => Number(a.completed) - Number(b.completed) || a.sortOrder - b.sortOrder),
    [allProjects, personId],
  );
  // Journal and dream entries that name this person (JournalEntry.personIds),
  // newest first. A list and no count: how often somebody is written about is
  // not a measure of them. Behind the journal lock like every reader of the
  // words, and a sealed note is left out (openEntries via entriesAboutPerson).
  const journalEntries = useJournalStore(s => s.entries);
  const { locked: journalLocked, unlock: unlockJournal } = useJournalAccess();
  const pages = useMemo(
    () => entriesAboutPerson(journalEntries, personId, dayKeyOf(getCurrentDayStart())),
    [journalEntries, personId],
  );
  const [pageDay, setPageDay] = useState<{ dayKey: string; kind: JournalKind } | null>(null);
  const [pageOpen, setPageOpen] = useState(false);
  const history = useMemo(() => personHistory(tasks), [tasks]);
  // A task waiting on them is listed under Waiting and nowhere else here, so
  // one carrying their id too doesn't also show as Coming up or No date.
  const upcoming = useMemo(() => personUpcoming(tasks, personId), [tasks, personId]);
  const undated = useMemo(() => personUndated(tasks, personId), [tasks, personId]);
  // Every task, not `tasks`: a wait is independent of `personIds`.
  const waiting = useMemo(() => personWaiting(allTasks, personId), [allTasks, personId]);

  // Everybody, archived included, because ambiguity has to be judged against
  // the whole list: with two Gideons on file, "Dinner w/ Gideon" names neither,
  // and filing one away doesn't make the title any clearer about which.
  const allPeople = usePersonStore(useShallow(s => s.people));
  const notePendingReachOut = usePersonStore(s => s.notePendingReachOut);
  const updatePerson = usePersonStore(s => s.updatePerson);
  const mapsApp = useSettingsStore(s => s.mapsApp);
  const directionsLink = person
    ? personContactActions(person, mapsApp).find(a => a.kind === 'directions')?.url ?? null
    : null;
  const calendarReadEnabled = useSettingsStore(s => s.calendarReadEnabled);
  const calendarPeopleHistory = useSettingsStore(s => s.calendarPeopleHistory);
  const pastEvents = useCalendarStore(useShallow(s => s.pastEvents));
  const handledHistory = useCalendarStore(s => s.handledHistory);
  const markHistoryHandled = useCalendarStore(s => s.markHistoryHandled);
  const calendarEvents = useCalendarStore(useShallow(s => s.events));
  const eventLinks = useEventPeopleStore(s => s.links);
  const [planningEvent, setPlanningEvent] = useState(false);
  const [showAllSuggestions, setShowAllSuggestions] = useState(false);
  const allNotes = usePersonNoteStore(useShallow(s => s.notes));
  const [noteSheet, setNoteSheet] = useState<{ note: PersonNote | null; kind: PersonNoteKind } | null>(null);
  // A coming-up, waiting or undated task opened from its row. Its id, read live from the store,
  // so an edit made in the editor shows straight away.
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const closeTaskEditor = useCallback(() => setEditingTaskId(null), []);
  const editingTask = useTaskStore(s => (editingTaskId ? taskById(s.tasks, editingTaskId) ?? null : null));
  // Two separate flags rather than one union: an in-progress add has no
  // `HistoryEntry` to carry (there's no task yet), so `entry: null` would be
  // ambiguous between "closed" and "adding".
  const [addingHistory, setAddingHistory] = useState(false);
  const [editingHistoryEntry, setEditingHistoryEntry] = useState<HistoryEntry | null>(null);

  // The one fetch, on open. `refreshPast` is never called on foreground: the
  // past window costs a quarter of events and nothing outside this screen reads
  // it, so it is paid for exactly where it is used.
  useEffect(() => {
    useCalendarStore.getState().refreshPast();
  }, [calendarReadEnabled, calendarPeopleHistory]);

  const today = getCurrentDayStart();
  const last = lastTogether(history);
  const daysSince = daysSinceTogether(last, today);

  /**
   * Tasks naming this person that are still ahead, and calendar events linked
   * to them (`eventPeople.ts`), sorted by the day each falls on. Events are
   * read out of the same two-week window Today uses, so a plan further out
   * appears once the window reaches it.
   */
  const comingUp = useMemo(() => {
    // `taskId` is set on a task's row, which opens that task. An event's row
    // has none: nothing in the app opens an existing calendar event.
    type Row = { key: string; title: string; when: string; icon: 'calendar-outline' | 'people-outline'; day: string; taskId?: string };
    const rows: Row[] =
      upcoming.map(entry => ({
        key: `task:${entry.taskId}`,
        taskId: entry.taskId,
        title: entry.title,
        when: new Date(entry.on).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        icon: 'calendar-outline' as const,
        day: dayKeyOf(new Date(entry.on)),
      }));
    for (const event of upcomingEventsWith(calendarEvents, eventLinks, personId, new Date())) {
      rows.push({
        key: `event:${event.id}|${event.start}`,
        title: event.title || 'Event',
        when: new Date(event.start).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
        icon: 'people-outline',
        day: dayKeyOf(new Date(event.start)),
      });
    }
    return rows.sort((a, b) => a.day.localeCompare(b.day));
  }, [upcoming, calendarEvents, eventLinks, personId]);

  /**
   * The three kinds, each with its own heading, and each shown only when it
   * has something in it.
   *
   * **A person with no notes shows no section at all**, never an empty prompt
   * to start filing facts about your friends — that prompt is the thing this
   * whole feature is trying not to be. The one way in is the "Add a note" row
   * at the bottom, which says what it will do rather than sitting there as an
   * empty heading waiting to be filled.
   */
  const noteSections = useMemo(
    () => PERSON_NOTE_KINDS
      .map(kind => ({ kind, notes: notesOfKind(allNotes, personId, kind, today) }))
      .filter(section => section.notes.length > 0),
    [allNotes, personId, today]
  );

  // Built across everybody and then narrowed, so one event naming two people
  // resolves to the same set of ids on either of their screens.
  const suggestions = useMemo(
    () => suggestedHistoryEvents(
      pastEvents, allPeople, handledHistory, new Date(),
      event => peopleForEvent(eventLinks, event)
    )
      .filter(s => s.personIds.includes(personId)),
    [pastEvents, allPeople, handledHistory, personId, eventLinks]
  );

  if (!person) {
    // Deleted while the screen was open. Popping is better than an empty shell
    // with a name it can no longer resolve.
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <DetailHeader title="" onBack={handleBack} />
        <EmptyState icon="person-outline" title="This person is gone" subtitle="They were deleted from another screen" />
      </View>
    );
  }

  const name = displayNameOf(person);
  const addableFields = addablePersonFields(person);

  const editField = (key: PersonFieldKey) => {
    if (key === 'birthday') { setBirthdayOpen(true); return; }
    setFieldRequest({
      field: key,
      initial: personFieldValue(person, key) ?? '',
      onSave: typed => updatePerson(person.id, personFieldPatch(key, typed)),
    });
  };

  const planSomething = () => {
    haptics.tap();
    if (isDemoModeActive()) return;
    setPlanningEvent(true);
  };

  const open = (url: string | null, kind?: ExternalKind) => {
    if (!url) return;
    haptics.tap();
    // No canOpenURL check, the same call TaskItem makes: tel:/sms:/mailto: need
    // no query and a wrongly hidden button is worse than a failed open, which
    // openExternalUrl now says out loud. The kind is read off the scheme unless
    // a caller knows better (a directions link is https like any other).
    void openExternalUrl(url, kind);
  };

  /**
   * The three buttons that are an attempt to reach somebody, rather than a way
   * of looking them up.
   *
   * The stamp is written *before* the hand-off, not after: `openURL` is the
   * point where this screen stops being in control, and on a device that puts
   * the call through immediately the app can be backgrounded before anything
   * queued behind it would have run.
   *
   * **The link button deliberately doesn't go through here**, and it is the one
   * exclusion worth keeping. It opens a chat app for some people and a plain
   * profile for others, so there is no single past-tense sentence the entry
   * could be written as — and "looked at their page" is not reaching out. Email
   * carries a false positive of its own (a draft abandoned in the compose
   * window reads exactly like a sent one), but that is what the prompt is for:
   * the question is asked, and an honest "Not now" costs one tap.
   */
  const reachOut = (kind: ReachOutKind, url: string | null) => {
    if (!url) return;
    notePendingReachOut(person.id, kind);
    open(url);
  };

  /**
   * Writes one thing you did into the history.
   *
   * **An ordinary completed task, never a second kind of record** — the whole
   * reason there is no interactions table, see `docs/arch/people.md`. The rule
   * itself moved to `useTaskStore.addCompletedTask` once a confirmed tap on
   * Call became a fourth caller, two of which aren't on this screen; what is
   * left here is the name this screen knows it by.
   */
  const recordTogether = (title: string, at: Date, personIds: string[]) => {
    addCompletedTask(title, at, personIds);
  };

  /**
   * The rare thing that was never a task.
   *
   * Opens `PersonHistorySheet` rather than writing directly: it used to record
   * "Time with {name}" at the current instant on a single tap, with nothing
   * shown first, which is exactly what made the entry both generic and a
   * surprise. The sheet is that missing step — same default title, same
   * default time, now visible and editable before anything is saved.
   */
  const addToHistory = () => {
    haptics.tap();
    setAddingHistory(true);
  };

  const saveHistoryEntry = (title: string, at: Date) => {
    if (editingHistoryEntry) {
      updateTask(editingHistoryEntry.taskId, { title, completedAt: at.toISOString() });
    } else {
      recordTogether(title, at, [person.id]);
    }
    setAddingHistory(false);
    setEditingHistoryEntry(null);
  };

  const deleteHistoryEntry = (taskId: string) => {
    if (!deleteTask(taskId)) explainLockedDelete();
    setEditingHistoryEntry(null);
  };

  /**
   * Yes, that was us.
   *
   * The event's own title and time, and **everybody the title named** rather
   * than just the person whose screen this is: "Dinner w/ Gideon and Tessa" is
   * one evening, and recording it twice from two screens would put the same
   * dinner in the Logbook as two. The title is right there to read before
   * tapping, which is the guard against a false positive.
   */
  const acceptSuggestion = (suggestion: { key: string; title: string; at: string; personIds: string[] }) => {
    haptics.success();
    animateLayout();
    recordTogether(suggestion.title, new Date(suggestion.at), suggestion.personIds);
    markHistoryHandled(suggestion.key, dayKeyOf(new Date(suggestion.at)));
  };

  /**
   * No, and don't ask again.
   *
   * Recorded against the *event* rather than against the pair, so an offer
   * turned down on one person's screen does not come back on another's. One
   * evening is one question, and asking it twice because two names were in the
   * title is the app not taking an answer.
   */
  const dismissSuggestion = (suggestion: { key: string; at: string }) => {
    haptics.tap();
    animateLayout();
    markHistoryHandled(suggestion.key, dayKeyOf(new Date(suggestion.at)));
  };

  // Capped for display only — nothing is dropped, and the rest is one tap away.
  // `PillGroup`'s "N more" rule, for the same reason: a standing weekly lunch
  // is thirteen real offers across the window, and thirteen rows would bury the
  // history this section sits under.
  const shownSuggestions = showAllSuggestions
    ? suggestions
    : suggestions.slice(0, SUGGESTION_PREVIEW_COUNT);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <DetailHeader
        title={name}
        onBack={handleBack}
        actions={
          <View style={styles.headerActions}>
            <TouchableOpacity
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); updatePerson(person.id, { pinned: !person.pinned }); }}
              hitSlop={8}
              accessibilityRole="switch"
              accessibilityState={{ checked: person.pinned }}
              accessibilityLabel={`Pin ${name} to the top of the list`}
            >
              <PinIcon
                filled={person.pinned}
                size={iconSize.md}
                color={person.pinned ? colors.accent : colors.textSecondary}
              />
            </TouchableOpacity>
            <HoverTouchable
              activeOpacity={interaction.activeOpacity}
              onPress={() => { haptics.tap(); setEditing(true); }}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${name}`}
            >
              <Ionicons name="ellipsis-horizontal" size={iconSize.md} color={colors.textSecondary} />
            </HoverTouchable>
          </View>
        }
      />

      <ScrollView
        ref={scrollTop.ref}
        {...scrollTop.listProps} style={styles.scroll} contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(120, scrollTop.clearance) }]}>
        {/* The reach-them row. Only the ones they actually have. */}
        {(person.phoneNumber || person.email || person.linkUrl || directionsLink) && (
          <View style={styles.actionRow}>
            {person.phoneNumber && (
              <>
                <ReachButton icon="call-outline" label="Call" onPress={() => reachOut('call', telUrl(person.phoneNumber))} styles={styles} colors={colors} />
                <ReachButton icon="chatbubble-outline" label="Text" onPress={() => reachOut('text', smsUrl(person.phoneNumber))} styles={styles} colors={colors} />
              </>
            )}
            {person.email && (
              <ReachButton icon="mail-outline" label="Email" onPress={() => reachOut('email', `mailto:${person.email}`)} styles={styles} colors={colors} />
            )}
            {person.linkUrl && (
              <ReachButton icon="link-outline" label="Open" onPress={() => open(person.linkUrl)} styles={styles} colors={colors} />
            )}
            {directionsLink && (
              <ReachButton icon="navigate-outline" label="Directions" onPress={() => open(directionsLink, 'directions')} styles={styles} colors={colors} />
            )}
          </View>
        )}

        {person.location && person.location.trim().length > 0 && (
          <View style={styles.summary}>
            <Text style={styles.summaryLabel}>Location</Text>
            <Text style={styles.summaryValue}>{person.location}</Text>
          </View>
        )}

        {/* Last together. The date leads; the day count is the quieter half,
            and this screen is the only place it is allowed to appear at all. */}
        {last && (
          <View style={styles.summary}>
            <Text style={styles.summaryLabel}>Last in touch</Text>
            <Text style={styles.summaryValue}>{describeLastTogether(last, today)}</Text>
            {/* Only once the phrase has become a plain date. Inside a week it
                already says it ("Last Tuesday"), and "Last Tuesday · 5 days
                ago" is the same fact twice — the count earns its place exactly
                where "March 1" stops telling you how long it has been. */}
            {daysSince !== null && daysSince >= 7 && (
              <Text style={styles.summaryAside}>{describeDaysSince(daysSince)}</Text>
            )}
          </View>
        )}

        {/* A person's other dates, the same line as the birthday's and the
            same rule: the date, never a countdown (docs/arch/people.md). */}
        {(person.dates ?? []).map(date => {
          const next = nextPersonDate(date, today);
          if (!next || !date.label.trim()) return null;
          return (
            <View key={date.id} style={styles.summary}>
              <Text style={styles.summaryLabel}>{date.label.trim()}</Text>
              <Text style={styles.summaryValue}>
                {next.toLocaleDateString(undefined, date.yearly ? { month: 'long', day: 'numeric' } : { month: 'long', day: 'numeric', year: 'numeric' })}
              </Text>
            </View>
          );
        })}

        {person.notes.trim().length > 0 && (
          <View style={styles.notesCard}>
            <Text style={styles.notes} selectable>{person.notes}</Text>
          </View>
        )}

        {/* Name and the other details, editable where they are read. Only the
            ones with a value are listed, so a person with nothing filled in
            costs one row; "Add detail" offers the rest. Type, dates, group,
            check-in cadence and archive stay in the sheet behind the "…". */}
        <Text style={styles.groupLabel}>DETAILS</Text>
        <View style={styles.card}>
          {filledPersonFields(person).map((field, i) => (
            <React.Fragment key={field.key}>
              {i > 0 && <View style={styles.sep} />}
              <EditorRow
                icon={field.icon}
                label={field.label}
                value={personFieldValue(person, field.key)}
                onPress={() => editField(field.key)}
              />
            </React.Fragment>
          ))}
        </View>
        {addableFields.length > 0 && (
          <View style={styles.addRow}>
            <InlineAction
              icon="add"
              label="Add detail"
              variant="neutral"
              surface="page"
              onPress={() => { haptics.tap(); setAddDetailOpen(true); }}
            />
          </View>
        )}

        {/* The notes themselves. Everything above `noteSections` says what this
            renders and why; it went missing from the JSX while the memo and its
            four helpers stayed, so a note could be written, stored, synced and
            backed up but never read back. A gift note still reached its own
            destination (the birthday task), which is why only the plain kind
            looked like it simply wasn't saving. */}
        {noteSections.map(section => (
          <React.Fragment key={section.kind}>
            <Text style={styles.groupLabel}>{PERSON_NOTE_HEADINGS[section.kind]}</Text>
            <View style={styles.card}>
              {section.notes.map((note, i) => {
                const stale = isStaleNote(note, today);
                return (
                  <View key={note.id}>
                    {i > 0 && <View style={styles.sep} />}
                    <TouchableOpacity
                      style={styles.entryRow}
                      onPress={() => { haptics.tap(); setNoteSheet({ note, kind: section.kind }); }}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="button"
                      accessibilityLabel={note.text}
                      accessibilityHint="Edits this note"
                    >
                      <Text
                        style={[styles.entryTitle, stale && styles.noteStale]}
                        numberOfLines={2}
                      >
                        {note.text}
                      </Text>
                      {note.relevantOn && (
                        <Text style={[styles.entryDate, stale && styles.noteStale]}>
                          {describeNoteDay(note.relevantOn, today)}
                        </Text>
                      )}
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          </React.Fragment>
        ))}

        {comingUp.length > 0 && (
          <>
            <Text style={styles.groupLabel}>COMING UP</Text>
            <View style={styles.card}>
              {comingUp.map((item, i) => (
                <View key={item.key}>
                  {i > 0 && <View style={styles.sep} />}
                  {item.taskId ? (
                    <TouchableOpacity
                      style={styles.entryRow}
                      onPress={() => { haptics.tap(); setEditingTaskId(item.taskId!); }}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${item.title}, ${item.when}`}
                    >
                      <Ionicons name={item.icon} size={14} color={colors.accent} />
                      <Text style={styles.entryTitle} numberOfLines={1}>{item.title}</Text>
                      <Text style={styles.entryDate}>{item.when}</Text>
                      <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                    </TouchableOpacity>
                  ) : (
                    <View style={styles.entryRow}>
                      <Ionicons name={item.icon} size={14} color={colors.accent} />
                      <Text style={styles.entryTitle} numberOfLines={1}>{item.title}</Text>
                      <Text style={styles.entryDate}>{item.when}</Text>
                    </View>
                  )}
                </View>
              ))}
            </View>
          </>
        )}

        {/* Waiting on them, then the undated tasks that name them (#3695).
            Rows and never a count, for "Waiting on a person" in
            docs/arch/people.md: a number under a name reads as a tally. */}
        {waiting.length > 0 && (
          <>
            <Text style={styles.groupLabel}>{`WAITING ON ${name.toUpperCase()}`}</Text>
            <View style={styles.card}>
              {waiting.map((entry, i) => {
                const when = entry.on
                  ? new Date(entry.on).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
                  : null;
                return (
                  <View key={entry.taskId}>
                    {i > 0 && <View style={styles.sep} />}
                    <TouchableOpacity
                      style={styles.entryRow}
                      onPress={() => { haptics.tap(); setEditingTaskId(entry.taskId); }}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${entry.title}${when ? `, ${when}` : ''}`}
                    >
                      <Ionicons name="hourglass-outline" size={14} color={colors.accent} />
                      <Text style={styles.entryTitle} numberOfLines={1}>{entry.title}</Text>
                      {when && <Text style={styles.entryDate}>{when}</Text>}
                      <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                    </TouchableOpacity>
                  </View>
                );
              })}
            </View>
          </>
        )}

        {undated.length > 0 && (
          <>
            <Text style={styles.groupLabel}>NO DATE</Text>
            <View style={styles.card}>
              {undated.map((entry, i) => (
                <View key={entry.taskId}>
                  {i > 0 && <View style={styles.sep} />}
                  <TouchableOpacity
                    style={styles.entryRow}
                    onPress={() => { haptics.tap(); setEditingTaskId(entry.taskId); }}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${entry.title}`}
                  >
                    <Ionicons name="calendar-clear-outline" size={14} color={colors.accent} />
                    <Text style={styles.entryTitle} numberOfLines={1}>{entry.title}</Text>
                    <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </>
        )}

        {theirProjects.length > 0 && (
          <>
            <Text style={styles.groupLabel}>PROJECTS</Text>
            <View style={styles.card}>
              {theirProjects.map((project, i) => (
                <View key={project.id}>
                  {i > 0 && <View style={styles.sep} />}
                  <TouchableOpacity
                    style={styles.entryRow}
                    onPress={() => { haptics.tap(); (navigation as any).navigate('ProjectDetail', { projectId: project.id }); }}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${project.title}${project.completed ? ', finished' : ''}`}
                  >
                    <Ionicons
                      name="folder-outline"
                      size={14}
                      color={project.completed ? colors.textTertiary : colors.accent}
                    />
                    <Text style={styles.entryTitle} numberOfLines={1}>{project.title}</Text>
                    {project.completed && <Text style={styles.entryDate}>Finished</Text>}
                    <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          </>
        )}

        {pages.length > 0 && (
          <>
            <Text style={styles.groupLabel}>IN YOUR WRITING</Text>
            <View style={styles.card}>
              {journalLocked ? (
                <TouchableOpacity
                  style={styles.entryRow}
                  onPress={() => { haptics.tap(); unlockJournal(); }}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityLabel="Unlock your journal to see what you wrote about them"
                >
                  <Ionicons name="lock-closed-outline" size={14} color={colors.textSecondary} />
                  <Text style={styles.entryTitle}>Unlock your journal to read these</Text>
                  <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                </TouchableOpacity>
              ) : (
                pages.map((entry, i) => (
                  <View key={entry.id}>
                    {i > 0 && <View style={styles.sep} />}
                    <TouchableOpacity
                      style={styles.entryRow}
                      onPress={() => { haptics.tap(); setPageDay({ dayKey: entry.dayKey, kind: entry.kind }); setPageOpen(true); }}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="button"
                      accessibilityLabel={`${entry.kind === 'dream' ? 'Dream' : entry.kind === 'note' ? 'Note' : 'Journal'} from ${format(new Date(`${entry.dayKey}T12:00:00`), 'MMMM d, yyyy')}: ${journalSnippet(entry.text)}`}
                    >
                      <Ionicons name={entry.kind === 'dream' ? 'cloudy-night-outline' : entry.kind === 'note' ? 'document-text-outline' : 'book-outline'} size={14} color={colors.accent} />
                      <Text style={styles.entryTitle} numberOfLines={2}>{journalSnippet(entry.text, 100)}</Text>
                      <Text style={styles.entryDate}>{format(new Date(`${entry.dayKey}T12:00:00`), 'MMM d, yyyy')}</Text>
                      <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                    </TouchableOpacity>
                  </View>
                ))
              )}
            </View>
          </>
        )}

        <Text style={styles.groupLabel}>HISTORY</Text>
        {history.length === 0 ? (
          <View style={styles.card}>
            {/* "Nothing yet" and "0" are different claims — see the note on
                daysSinceTogether. This says the first one. */}
            <Text style={styles.emptyHistory}>
              Nothing here yet. Tasks you check off with {name} on them show up here, whether
              that was a visit, a call or a text. To put them on a task, type @{name.split(' ')[0].toLowerCase()} in quick add.
            </Text>
          </View>
        ) : (
          <View style={styles.card}>
            {history.map((entry, i) => (
              <View key={entry.taskId}>
                {i > 0 && <View style={styles.sep} />}
                <TouchableOpacity
                  style={styles.entryRow}
                  onPress={() => { haptics.tap(); setEditingHistoryEntry(entry); }}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityLabel={`Edit “${entry.title}”${entry.note ? `, ${entry.note}` : ''}, ${describeLastTogether(new Date(entry.at), today)}`}
                >
                  <Ionicons
                    name="checkmark-circle-outline"
                    size={14}
                    color={colors.textTertiary}
                    style={entry.note ? styles.entryIconTop : undefined}
                  />
                  <View style={styles.entryText}>
                    <Text style={styles.entryTitleStacked} numberOfLines={1}>{entry.title}</Text>
                    {entry.note !== null && (
                      <Text style={styles.entryNote} numberOfLines={2}>{entry.note}</Text>
                    )}
                  </View>
                  <Text style={styles.entryDate}>
                    {describeLastTogether(new Date(entry.at), today)}
                  </Text>
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        {/* Offered, never asserted, and only here — see the header note and
            "Where the two lines actually fall" in docs/arch/people.md. */}
        {suggestions.length > 0 && (
          <>
            <Text style={styles.groupLabel}>FROM YOUR CALENDAR</Text>
            <View style={styles.card}>
              <Text style={styles.suggestHint}>
                Past calendar events that mention {name}. Add any that belong here.
              </Text>
              {shownSuggestions.map(suggestion => (
                <View key={suggestion.key}>
                  <View style={styles.sep} />
                  <View style={styles.entryRow}>
                    <Ionicons name="calendar-outline" size={14} color={colors.textTertiary} />
                    <View style={styles.suggestText}>
                      <Text style={styles.suggestTitle} numberOfLines={1}>{suggestion.title}</Text>
                      <Text style={styles.entryDate}>
                        {describeLastTogether(new Date(suggestion.at), today)}
                      </Text>
                    </View>
                    <View style={styles.suggestActions}>
                      <HoverTouchable
                        onPress={() => acceptSuggestion(suggestion)}
                        hitSlop={8}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={`Add ${suggestion.title} to history`}
                      >
                        <Ionicons name="add-circle-outline" size={iconSize.md} color={colors.accent} />
                      </HoverTouchable>
                      <HoverTouchable
                        onPress={() => dismissSuggestion(suggestion)}
                        hitSlop={8}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={`Don’t suggest ${suggestion.title} again`}
                      >
                        <Ionicons name="close" size={iconSize.md} color={colors.textTertiary} />
                      </HoverTouchable>
                    </View>
                  </View>
                </View>
              ))}
              {/* Inside the card rather than under it: it expands the list it
                  sits in, and as a second free-standing pill it read as a twin
                  of "Add to history" below, which is a different thing. */}
              {suggestions.length > shownSuggestions.length && (
                <>
                  <View style={styles.sep} />
                  <View style={styles.moreRow}>
                    <InlineAction
                      icon="chevron-down"
                      label={`Show ${suggestions.length - shownSuggestions.length} more`}
                      variant="neutral"
                      onPress={() => { haptics.tap(); animateLayout(); setShowAllSuggestions(true); }}
                    />
                  </View>
                </>
              )}
            </View>
          </>
        )}

        <View style={styles.addRow}>
          <InlineAction
            icon="create-outline"
            label="Add a note"
            variant="neutral"
            surface="page"
            onPress={() => { haptics.tap(); setNoteSheet({ note: null, kind: 'note' }); }}
          />
          <InlineAction icon="add" label="Add to history" variant="neutral" surface="page" onPress={addToHistory} />
          {/* Opens Apple's new-event sheet with them already linked. The
              link is the app's own and never an invite; see eventPeople.ts.
              Absent in a demo, where the event would reach the real calendar. */}
          {!isDemoModeActive() && (
            <InlineAction icon="calendar-outline" label="Plan something" variant="neutral" surface="page" onPress={planSomething} />
          )}
        </View>
      </ScrollView>

      <LazySheet open={fieldRequest !== null}>
        <PersonFieldSheet request={fieldRequest} onClose={() => setFieldRequest(null)} />
      </LazySheet>
      <LazySheet open={birthdayOpen}>
        <BirthdayPicker
          visible={birthdayOpen}
          month={person.birthdayMonth}
          day={person.birthdayDay}
          year={person.birthYear}
          onConfirm={(month, day, year) => {
            updatePerson(person.id, { birthdayMonth: month, birthdayDay: day, birthYear: year });
            setBirthdayOpen(false);
          }}
          // All three together: a year with no month and day has nothing to attach to.
          onClear={() => {
            updatePerson(person.id, { birthdayMonth: null, birthdayDay: null, birthYear: null });
            setBirthdayOpen(false);
          }}
          onCancel={() => setBirthdayOpen(false)}
        />
      </LazySheet>
      <ActionMenu
        visible={addDetailOpen}
        title="Add detail"
        actions={addableFields.map(f => ({
          key: f.key, label: f.label, icon: f.icon as never, onPress: () => editField(f.key),
        }))}
        onClose={() => setAddDetailOpen(false)}
      />
      <LazySheet open={editing}>
        <PersonEditor visible={editing} person={person} onClose={() => setEditing(false)} />
      </LazySheet>
      <LazySheet open={addingHistory || editingHistoryEntry !== null}>
        <PersonHistorySheet
          visible={addingHistory || editingHistoryEntry !== null}
          personName={name}
          entry={editingHistoryEntry}
          onSave={saveHistoryEntry}
          onDelete={deleteHistoryEntry}
          onClose={() => { setAddingHistory(false); setEditingHistoryEntry(null); }}
        />
      </LazySheet>
      <LazySheet open={planningEvent}>
        <QuickEventSheet
          visible={planningEvent}
          onClose={() => setPlanningEvent(false)}
          seed={{ personIds: [person.id] }}
        />
      </LazySheet>
      <LazySheet open={editingTaskId !== null} warm>
        <TaskEditor
          visible={editingTaskId !== null}
          task={editingTask}
          onClose={closeTaskEditor}
        />
      </LazySheet>
      <LazySheet open={noteSheet !== null}>
        <PersonNoteSheet
          visible={noteSheet !== null}
          personId={person.id}
          personName={name}
          note={noteSheet?.note ?? null}
          initialKind={noteSheet?.kind ?? 'note'}
          onClose={() => setNoteSheet(null)}
        />
      </LazySheet>
      <LazySheet open={pageOpen}>
        <JournalDaySheet
          visible={pageOpen}
          kind={pageDay?.kind ?? 'journal'}
          dayKey={pageDay?.dayKey ?? null}
          onEdit={entry => { setPageOpen(false); navigateToTab(entry.kind === 'dream' ? 'Dreams' : entry.kind === 'note' ? 'Notes' : 'Journal'); }}
          onClose={() => setPageOpen(false)}
        />
      </LazySheet>
      <ScrollToTopButton {...scrollTop.buttonProps} />
    </View>
  );
}

function ReachButton({ icon, label, onPress, styles, colors }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  styles: ReturnType<typeof makeStyles>;
  colors: Colors;
}) {
  return (
    <HoverTouchable
      style={styles.reachButton}
      onPress={onPress}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Ionicons name={icon} size={16} color={colors.accent} />
      <Text style={styles.reachLabel}>{label}</Text>
    </HoverTouchable>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  scroll: { flex: 1 },
  scrollContent: { padding: spacing.md, paddingBottom: 120 },
  actionRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md },
  reachButton: {
    flex: 1,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xsm,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.smd,
  },
  reachLabel: { color: colors.accent, fontSize: font.sm, fontWeight: fontWeight.medium },
  summary: {
    flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: 14,
    marginBottom: spacing.sm,
  },
  summaryLabel: { color: colors.textSecondary, fontSize: font.sm, flex: 1 },
  summaryValue: { color: colors.text, fontSize: font.md },
  // The day count lives here: quiet, and deliberately never in a colour that
  // means late.
  summaryAside: { color: colors.textTertiary, fontSize: font.xs },
  notesCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md, paddingVertical: 14,
    marginBottom: spacing.sm,
  },
  notes: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 20 },
  groupLabel: {
    color: colors.textSecondary, fontSize: font.xs, fontWeight: fontWeight.semibold,
    letterSpacing: 0.8, marginTop: spacing.lg, marginBottom: spacing.sm,
    paddingHorizontal: spacing.sm,
  },
  card: { backgroundColor: colors.bgSecondary, borderRadius: radius.md, overflow: 'hidden' },
  entryRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.smd,
  },
  entryTitle: { flex: 1, color: colors.text, fontSize: font.sm },
  // `entryTitle` without the `flex: 1`, for a title stacked over its note.
  entryTitleStacked: { color: colors.text, fontSize: font.sm },
  entryText: { flex: 1 },
  // What was said when the task was ticked, under its title. The icon drops to
  // the first line so it stays beside the title rather than between the two.
  entryNote: { color: colors.textSecondary, fontSize: font.sm, marginTop: 2 },
  entryIconTop: { alignSelf: 'flex-start', marginTop: 3 },
  noteText: { flex: 1, color: colors.text, fontSize: font.sm, lineHeight: 19 },
  // Dimmer, and that is the whole treatment: a note whose day has passed is
  // shown quieter, never struck through, never coloured, and never deleted.
  noteStale: { color: colors.textTertiary },
  // The title and its date stack rather than sitting on one line: the row also
  // carries two buttons, and an event title is long enough that all four across
  // a 390pt row truncates the one thing you have to read to answer.
  // Its own container so the wider gap applies between the two buttons and not
  // to the row's leading icon: at spacing.sm their hitSlops meet, and the
  // misfire that costs is tapping "don't ask again" when you meant "yes, that
  // was us".
  suggestActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  suggestText: { flex: 1, gap: spacing.xxs },
  // Deliberately not `entryTitle`: that one is `flex: 1` for a row, and reused
  // inside this column it would claim the leftover height instead of the width.
  suggestTitle: { color: colors.text, fontSize: font.sm },
  suggestHint: {
    color: colors.textTertiary, fontSize: font.xs, lineHeight: 17,
    paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: 10,
  },
  entryDate: { color: colors.textTertiary, fontSize: font.xs },
  emptyHistory: {
    color: colors.textTertiary, fontSize: font.sm, lineHeight: 20,
    paddingHorizontal: spacing.md, paddingVertical: 14,
  },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: spacing.md },
  addRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm,
    marginTop: spacing.md, alignItems: 'flex-start', paddingHorizontal: spacing.sm,
  },
  moreRow: { alignItems: 'flex-start', paddingHorizontal: spacing.md, paddingVertical: 10 },
});
