import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { useShallow } from 'zustand/react/shallow';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { BusyEvent } from '../utils/calendarBusy';
import { formatTimeOfDay } from '../utils/dateUtils';
import { openEventDirections, openEventInCalendarApp } from '../utils/eventDirections';
import { readEventJoinLink } from '../utils/calendarSync';
import { describeEventTiming } from '../utils/calendarAgenda';
import { describeTravelEstimate, estimateFor, travelModeFor, travelOriginForEvent, travelOriginKey, travelWalkUnderFor } from '../utils/travelTasks';
import { useTravelTimeStore } from '../store/useTravelTimeStore';
import { readSavedPlaces } from '../utils/savedPlaces';
import { haptics } from '../utils/haptics';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, border, iconSize, interaction, type Colors } from '../theme';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SheetHeader } from './SheetHeader';
import { PressableScale } from './PressableScale';
import { MinutesSegments } from './MinutesSegments';
import { useEventReminderStore } from '../store/useEventReminderStore';
import {
  EVENT_REMINDER_OFFSETS,
  describeEventReminderOffset,
  eventReminderKey,
} from '../utils/eventReminders';
import { useHiddenEventsStore } from '../store/useHiddenEventsStore';
import { hiddenEventKey } from '../utils/hiddenEvents';
import { animateLayout } from '../utils/layoutAnimation';
import { useTaskStore } from '../store/useTaskStore';
import { useTasksWhileOpen } from '../hooks/useTasksWhileOpen';
import { useSettingsStore } from '../store/useSettingsStore';
import { taskFieldsFromEvent } from '../utils/calendarEventImport';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import { peopleForEvent } from '../utils/eventPeople';
import { EventPeoplePanel } from './EventPeoplePanel';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { QuickEventSheet, type QuickEventEditTarget } from './QuickEventSheet';
import { isDemoModeActive } from '../utils/demoState';
import { InlineAction } from './InlineAction';
import { TemplatePickerSheet } from './TemplatePickerSheet';
import { ProjectPickerSheet } from './ProjectPickerSheet';
import { ApplyTemplateSheet } from './ApplyTemplateSheet';
import { AwayShiftSheet } from './AwayShiftSheet';
import { useTemplateStore } from '../store/useTemplateStore';
import { useEventTaskLinkStore } from '../store/useEventTaskLinkStore';
import { useCalendarStore } from '../store/useCalendarStore';
import { useProjectStore } from '../store/useProjectStore';
import { useNavigation } from '@react-navigation/native';
import { awayFieldsFromEvent, destinationFromEvent, projectForTripEvent, spansDays } from '../utils/tripEvents';
import {
  eventTaskKey,
  movedLinkedEvents,
  tasksForEvent,
  type MovedEvent,
} from '../utils/eventTaskLinks';
import type { TaskTemplate } from '../types';
import { BUTTON_LABEL } from '../copy/shared';
import { openExternalUrl } from '../utils/openExternalUrl';

/** `null` is the "no reminder" segment — distinct from 0, which is a real offset (at start time). */
/** A typed reminder runs from a minute to a day before the event. */
const EVENT_REMINDER_RANGE = { min: 1, max: 24 * 60 };

/** Which of a row's two fold-out panels is open. One at a time across the sheet. */
type OpenPanel = { key: string; panel: 'reminder' | 'details' | 'people' };

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Today's live events, in start order — see eventsIn. */
  events: BusyEvent[];
  /**
   * Title/color per calendar id, keyed the same way `BusyEvent.calendarId`
   * is. Omit (or pass an empty map) to leave every row untagged — the caller
   * only fills this in once more than one calendar is being read, same gate
   * `eventContextRows` uses for the Today list.
   */
  calendarsById?: Readonly<Record<string, { title: string; color: string }>>;
  /** Header title. Defaults to today's; the Calendar screen names its day. */
  title?: string;
  /**
   * The day these events are on, which is where "New event" starts. Defaults
   * to the current logical day.
   */
  day?: Date;
  /**
   * One event to open on, from a tap on it in the Calendar: the sheet narrows
   * to it, its details start open, and a heading says how soon it is and
   * offers the call link when it has one. Null or omitted lists the day.
   */
  focus?: BusyEvent | null;
}

/**
 * The full read of today's calendar (#1489) — what an event row on Today opens
 * into (see `DayContextRow`; it replaced the strip this used to hang off).
 *
 * Deliberately not a calendar view: no grid, no hour rows, no laying events
 * out against a clock face. It's a plain time-ordered list, same footprint as
 * `CategoryOrderSheet` — a header and rows, nothing else on screen — because
 * that's all the question "what else is on today" needs answered. Each row
 * shows the time (or "All day"), the title, and location when EventKit has
 * one. The event itself is still read-only (see `calendarSync.ts`); a
 * location gets a directions button (opening the system Maps app isn't a
 * write to the event, so it doesn't break that rule), the bell lets a
 * row carry a lightweight local reminder — see `src/utils/eventReminders.ts`
 * for why that's a small standalone mechanism rather than a `Task` — and the
 * eye lets a row stop showing up here and on Today at all, the same way and
 * for the same reason (`src/utils/hiddenEvents.ts`).
 *
 * **All-day events don't get the bell, but do get the eye.** "N minutes
 * before start" means "before local midnight" for an all-day event, which
 * isn't a useful reminder the way it's used here (a birthday, a holiday) —
 * but a birthday you don't want reminding about is exactly the case hiding
 * is for, so that button isn't timed-event-only.
 *
 * **The person button links an event to people on the People list**
 * (`src/utils/eventPeople.ts`; the picker is `EventPeoplePanel`, which offers a
 * few suggestions and a find field rather than the whole list). Tapping the row
 * itself opens its details (edit, template, trip, and a "Who it's with" row that
 * opens the same picker). That link is the app's own metadata and never
 * an attendee on the event, so nothing is sent to anybody. People the title
 * already names are listed first as a suggestion, and are still a tap each:
 * a title match is a guess, and only the user says who a plan is with. A task
 * added from a linked row carries the same people.
 *
 * **Tasks can be planned around an event** (`src/utils/eventTaskLinks.ts`):
 * the "+" adds one, and "Plan from a template" in the row's details runs a
 * template anchored to the event's first and last day, named after it and
 * carrying its people (`ApplyTemplateSheet`'s `event`, the same thing its "For
 * an event" row does from any other entry point). Either records the tasks
 * against the event, and if the
 * event later moves, its row says so and offers to move them with it (the
 * trip move's `AwayShiftSheet`). The offer is all it does: nothing moves
 * until the user says which tasks were tied to the date.
 *
 * **An event spanning days can become a trip** (`src/utils/tripEvents.ts`):
 * "Make this a trip" in the details makes a project away for exactly its
 * days and opens it, or opens the one already away for them; "Add to a
 * project" puts the same dates on one picked from the list instead.
 *
 * The template sheets and the move sheet render **inside** this sheet's Modal,
 * not beside it, for the sibling-Modal rule in CLAUDE.md.
 */
export function TodayEventsSheet({ visible, onClose, events, calendarsById, title, day, focus = null }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // The one event a focused sheet is about, matched in the day's list so its
  // row stays current; the focus itself stands in if the read has moved on.
  const focusKey = focus ? eventReminderKey(focus) : null;
  const shownEvents = useMemo(() => {
    if (!focus || focusKey === null) return events;
    const match = events.filter(e => eventReminderKey(e) === focusKey);
    return match.length > 0 ? match : [focus];
  }, [events, focus, focusKey]);
  const focused = focus ? shownEvents[0] : null;
  // The call link, read for the focused event when it opens: the notes it
  // lives in are never kept (`videoCallLink`). Checked against the event it
  // was asked for, since another can be opened while the read is out.
  const [joinLink, setJoinLink] = useState<string | null>(null);
  const joinFor = useRef<string | null>(null);
  useEffect(() => {
    setJoinLink(null);
    joinFor.current = focusKey;
    if (!visible || !focused || !focused.videoCall) return;
    const asked = focusKey;
    void readEventJoinLink(focused.id, focused.start).then(link => {
      if (joinFor.current === asked) setJoinLink(link);
    });
    // Keyed on the occurrence, not the object, which a re-read replaces.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, focusKey]);
  const remindersByKey = useEventReminderStore(s => s.remindersByKey);
  const setReminder = useEventReminderStore(s => s.setReminder);
  const clearReminder = useEventReminderStore(s => s.clearReminder);
  const hiddenByKey = useHiddenEventsStore(s => s.hiddenByKey);
  const hideEvent = useHiddenEventsStore(s => s.hideEvent);
  const unhideEvent = useHiddenEventsStore(s => s.unhideEvent);
  const [openPanel, setOpenPanel] = useState<OpenPanel | null>(null);
  // Called from outside the SheetModal it renders, so `ownsSheet`.
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true });
  const eventPeople = useEventPeopleStore(s => s.links);
  const setEventPeople = useEventPeopleStore(s => s.setPeople);
  const [newEventOpen, setNewEventOpen] = useState(false);
  // The event open in the edit card. Kept set while the card fades out, so
  // its contents don't empty mid-exit; `editOpen` is what shows it.
  const [editingEvent, setEditingEvent] = useState<QuickEventEditTarget | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  // The Leave-by reminders' trip estimates, shown under an event's location
  // while that setting is on. Nothing is asked from here: the travel store
  // estimates the same upcoming events and this only reads what it holds.
  const travelEstimates = useSettingsStore(s => s.travelEstimates);
  const travelMode = useSettingsStore(s => s.travelMode);
  const travelWalkUnder = useSettingsStore(s => s.travelWalkUnderMinutes);
  const travelEventPrefs = useSettingsStore(s => s.travelEventPrefs);
  const travelOriginPlaceId = useSettingsStore(s => s.travelOriginPlaceId);
  const savedPlaces = useMemo(() => readSavedPlaces(), [travelOriginPlaceId, travelEventPrefs]);
  const estimates = useTravelTimeStore(s => s.estimates);
  const allPeople = usePersonStore(useShallow(s => s.people));
  const people = useMemo(() => allPeople.filter(p => !p.archived), [allPeople]);
  const hasTemplates = useTemplateStore(s => s.templates.length > 0);
  const taskLinks = useEventTaskLinkStore(s => s.links);
  const addEventTasks = useEventTaskLinkStore(s => s.addTasks);
  const rekeyEventTasks = useEventTaskLinkStore(s => s.rekey);
  const allTasks = useTasksWhileOpen(visible, { shallow: true });
  const liveTaskIds = useMemo(() => new Set(allTasks.map(t => t.id)), [allTasks]);
  // Moves are read against the whole window rather than this sheet's day,
  // since an event that moved to another day has left it.
  // Read from the store rather than `calendarsById`, which is left out with a
  // single calendar chosen, so a read-only one is still known.
  const storeCalendars = useCalendarStore(s => s.calendarsById);
  const gridCalendars = useCalendarStore(s => s.gridCalendarsById);
  const isReadOnlyEvent = (event: BusyEvent) => (storeCalendars[event.calendarId] ?? gridCalendars[event.calendarId])?.readOnly === true;
  const windowEvents = useCalendarStore(useShallow(s => s.events));
  const windowStart = useCalendarStore(s => s.windowStart);
  const windowEnd = useCalendarStore(s => s.windowEnd);
  const movedByKey = useMemo(() => {
    const out: Record<string, MovedEvent> = {};
    if (!windowStart || !windowEnd) return out;
    for (const moved of movedLinkedEvents(taskLinks, windowEvents, new Date(windowStart), new Date(windowEnd))) {
      out[eventTaskKey(moved.event)] = moved;
    }
    return out;
  }, [taskLinks, windowEvents, windowStart, windowEnd]);
  // The event a template is being planned around, from picking one through
  // applying it; and the one whose tasks the move sheet is open for.
  const [planningFor, setPlanningFor] = useState<BusyEvent | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [applyTemplate, setApplyTemplate] = useState<TaskTemplate | null>(null);
  const [shifting, setShifting] = useState<MovedEvent | null>(null);
  // Which rows have had a task added *from this sheet, since it opened*, and
  // deliberately nothing more. It is feedback for a tap, not a claim that the
  // task still exists (that is `eventTaskLinks`' record, which the details
  // panel counts against the live task list), so the honest scope of the mark
  // is the one interaction it is confirming. Tapping twice adds two tasks, the
  // same as tapping "+" twice anywhere else does.
  const [addedKeys, setAddedKeys] = useState<readonly string[]>([]);

  // Closing forgets which rows were ticked, so reopening never shows a
  // checkmark against a task the user may since have deleted — the mark says
  // "you just added one", and once the sheet has gone it has nothing left to
  // be about. Same call `RuleListSheet` makes about its own expanded row.
  useEffect(() => {
    if (!visible) setAddedKeys([]);
  }, [visible]);

  // A focused sheet opens with the event's details showing: that is what the
  // tap on it was for.
  useEffect(() => {
    if (visible && focusKey !== null) setOpenPanel({ key: focusKey, panel: 'details' });
  }, [visible, focusKey]);

  const openJoinLink = async () => {
    if (!joinLink) return;
    haptics.tap();
    await openExternalUrl(joinLink, 'link');
  };

  const togglePanel = (key: string, panel: OpenPanel['panel']) => {
    animateLayout();
    setOpenPanel(current => (current?.key === key && current.panel === panel ? null : { key, panel }));
  };

  const togglePerson = (event: BusyEvent, personId: string) => {
    haptics.tap();
    const linked = peopleForEvent(eventPeople, event);
    setEventPeople(
      event,
      linked.includes(personId) ? linked.filter(id => id !== personId) : [...linked, personId]
    );
  };

  const projects = useProjectStore(s => s.projects);
  const createProject = useProjectStore(s => s.createProject);
  const updateProject = useProjectStore(s => s.updateProject);
  // The event whose dates are going onto a project picked from the list.
  const [tripTarget, setTripTarget] = useState<BusyEvent | null>(null);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const navigation = useNavigation<any>();

  /**
   * "Make this a trip": a project away for exactly the event's days
   * (`tripEvents.ts`), named after it and with the event's people, then opened, since the project page is
   * where a trip is filled in (destination, the list, a template). When a
   * project is already away for those days the button opens that one instead,
   * so asking twice never makes two.
   */
  const openTrip = (event: BusyEvent) => {
    const existing = projectForTripEvent(projects, event, dayResetTime);
    let projectId = existing?.id ?? null;
    if (!projectId) {
      const fields = awayFieldsFromEvent(event);
      if (!fields) return;
      projectId = createProject(event.title.trim() || 'Trip', { ...fields, destination: destinationFromEvent(event) }).id;
      // Who the event is with comes along (#3690), so the trip shows on each
      // of their pages. Its location becomes the destination's text (see
      // destinationFromEvent), on the page this opens, where it can be edited.
      const people = peopleForEvent(eventPeople, event);
      if (people.length > 0) updateProject(projectId, { personIds: people });
      haptics.success();
    } else {
      haptics.tap();
    }
    onClose();
    navigation.navigate('ProjectDetail', { projectId });
  };

  /**
   * The other half of "Make this a trip": the event's dates onto a project that
   * already exists (a trip planned before it was booked). A project already
   * holding away dates asks first, since replacing them moves what the span
   * drives (vacation mode, the away list, look ahead).
   */
  const putTripOn = (projectId: string | null) => {
    const event = tripTarget;
    setTripTarget(null);
    if (!event || !projectId) return;
    const fields = awayFieldsFromEvent(event);
    const project = projects.find(p => p.id === projectId);
    if (!fields || !project) return;
    // The event's people join any the project already names; none is dropped.
    const people = peopleForEvent(eventPeople, event);
    const personIds = [...new Set([...(project.personIds ?? []), ...people])];
    // A destination already typed stays; an empty one takes the event's.
    const destination = project.destination ? null : destinationFromEvent(event);
    const apply = () => {
      updateProject(projectId, {
        ...fields,
        ...(personIds.length > (project.personIds ?? []).length ? { personIds } : {}),
        ...(destination ? { destination } : {}),
      });
      haptics.success();
      onClose();
      navigation.navigate('ProjectDetail', { projectId });
    };
    if (!project.awayStart) { apply(); return; }
    Alert.alert(
      'Replace away dates?',
      `${project.title} already has away dates. Use this event’s dates instead?`,
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Replace', onPress: apply },
      ],
    );
  };

  const planFromTemplate = (event: BusyEvent) => {
    haptics.tap();
    setPlanningFor(event);
    setPickerOpen(true);
  };

  // Answering the move offer either way moves the record onto where the event
  // is now, so the same move is not offered twice.
  const keepDates = (moved: MovedEvent) => {
    haptics.tap();
    animateLayout();
    rekeyEventTasks(moved.link.key, moved.event);
  };

  // The quick-add card, on this sheet's day (or today) at the next whole hour.
  // It is rendered inside this sheet's Modal below, never beside it.
  const newEvent = () => {
    haptics.tap();
    setNewEventOpen(true);
  };

  // Same no-canOpenURL, silently-ignore-failure pattern as TaskItem's
  // link/call/text/email buttons — see maps.ts for why https: needs no check.
  // Copies one event onto the task list, filed under the same category the
  // day's own event rows already render under (`calendarEventCategory`) — the
  // task and the event it came from are one subject to the person reading
  // Today, the call `calendarReviewTasks.ts` makes for its own row.
  //
  // Writes the task outright rather than opening `TaskEditor` pre-filled the
  // way an imported confirmation does. Two reasons: there is nothing to review
  // (the date is the event's own, not a read of anything), and adding a task
  // for each of three back-to-back meetings should not cost three round trips
  // out of this list and back.
  const addTaskForEvent = (event: BusyEvent, key: string) => {
    haptics.success();
    const category = useSettingsStore.getState().calendarEventCategory;
    const task = useTaskStore.getState().addTask({
      ...taskFieldsFromEvent(event),
      category: category ?? undefined,
      personIds: peopleForEvent(eventPeople, event),
    });
    addEventTasks(event, [task.id]);
    animateLayout();
    setAddedKeys(keys => (keys.includes(key) ? keys : [...keys, key]));
  };

  // Routes to the event's map pin when it has one (a place picked in quick
  // add), read for this one event on the tap, else searches for the text.
  const openDirections = (event: BusyEvent) => openEventDirections(event.id, event.location);

  return (
    <SheetModal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.root}>
        <SheetHeader
          title={title ?? 'Today’s events'}
          left={<View style={styles.headerSpacer} />}
          right={<SheetHeaderButton label={BUTTON_LABEL.done} onPress={onClose} minWidth={64} />}
        />

        <ScrollView
          ref={keyboardScroll.ref}
          {...keyboardScroll.props}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
        >
          {focused && (() => {
            const calendar = calendarsById?.[focused.calendarId];
            const timing = focused.allDay
              ? null
              : describeEventTiming(new Date(focused.start), new Date(focused.end), new Date());
            return (
              <View style={styles.focusHeading}>
                <Text style={styles.focusTitle}>{focused.title || 'Event'}</Text>
                <Text style={styles.focusWhen}>
                  {focused.allDay
                    ? 'All day'
                    : `${formatTimeOfDay(new Date(focused.start))} – ${formatTimeOfDay(new Date(focused.end))}`}
                </Text>
                {calendar ? (
                  <View style={styles.focusCalendarRow} accessibilityLabel={`Calendar: ${calendar.title}`}>
                    <Ionicons name="calendar-outline" size={iconSize.sm} color={calendar.color || colors.textSecondary} />
                    <Text style={styles.focusCalendar}>{calendar.title}</Text>
                  </View>
                ) : null}
                {timing && <Text style={styles.focusTiming}>{timing}</Text>}
                {joinLink && (
                  <View style={styles.focusActions}>
                    <InlineAction icon="videocam-outline" label="Join call" onPress={() => { void openJoinLink(); }} />
                  </View>
                )}
              </View>
            );
          })()}
          {shownEvents.map(event => {
            const calendar = calendarsById?.[event.calendarId];
            const key = eventReminderKey(event);
            const reminder = remindersByKey[key];
            const reminderOpen = openPanel?.key === key && openPanel.panel === 'reminder';
            const detailsOpen = openPanel?.key === key && openPanel.panel === 'details';
            const peopleOpen = openPanel?.key === key && openPanel.panel === 'people';
            const moved = movedByKey[eventTaskKey(event)];
            const movedTasks = moved ? moved.link.taskIds.filter(id => liveTaskIds.has(id)).length : 0;
            const hidden = hiddenEventKey(event) in hiddenByKey;
            const linkedIds = peopleForEvent(eventPeople, event);
            const linkedNames = people.filter(p => linkedIds.includes(p.id)).map(displayNameOf);
            // A panel under the row continues its card, so the row's bottom
            // corners go square; rounded ones leave a notch of page showing
            // between the two surfaces.
            const joined = peopleOpen || reminderOpen || detailsOpen || (!!moved && movedTasks > 0);
            return (
              <View key={key}>
                <View style={[styles.row, joined && styles.rowJoined, hidden && styles.rowHidden]}>
                  <View style={styles.rowIcon}>
                    <Ionicons name="calendar-outline" size={iconSize.sm} color={colors.accent} />
                  </View>
                  <TouchableOpacity
                    style={styles.rowInfo}
                    onPress={() => togglePanel(key, 'details')}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`${event.title || 'Event'}. Show details.`}
                  >
                    <Text style={styles.rowTitle} numberOfLines={2}>{event.title || 'Event'}</Text>
                    <View style={styles.rowMetaRow}>
                      <Text style={styles.rowTime}>
                        {event.allDay
                          ? 'All day'
                          : `${formatTimeOfDay(new Date(event.start))}–${formatTimeOfDay(new Date(event.end))}`}
                      </Text>
                      {/* Which calendar, when it's worth saying — see Props.calendarsById. */}
                      {calendar && (
                        <View style={styles.rowCalendarTag}>
                          <View style={[styles.calendarDot, { backgroundColor: calendar.color }]} />
                          <Text style={styles.rowTime} numberOfLines={1}>{calendar.title}</Text>
                        </View>
                      )}
                    </View>
                    {linkedNames.length > 0 && (
                      <Text style={styles.rowPeople} numberOfLines={1}>With {linkedNames.join(', ')}</Text>
                    )}
                    {!!event.location && (
                      <View style={styles.locationRow}>
                        <Text style={styles.rowLocation} numberOfLines={1}>{event.location}</Text>
                        <PressableScale
                          onPress={() => { void openDirections(event); }}
                          hitSlop={8}
                          accessibilityLabel={`Get directions to ${event.location}`}
                        >
                          <Ionicons name="navigate-outline" size={iconSize.sm} color={colors.accent} />
                        </PressableScale>
                      </View>
                    )}
                    {(() => {
                      const estimate = travelEstimates && event.location ? estimateFor(event, estimates, travelModeFor(event.id, travelEventPrefs, travelMode), travelOriginKey(travelOriginForEvent(event.id, travelEventPrefs, travelOriginPlaceId, savedPlaces)), travelWalkUnderFor(event.id, travelEventPrefs, travelMode, travelWalkUnder)) : null;
                      return estimate ? (
                        <Text style={styles.rowEstimate} numberOfLines={1}>
                          {describeTravelEstimate(estimate.minutes, estimate.mode)}
                        </Text>
                      ) : null;
                    })()}
                  </TouchableOpacity>
                  <View style={styles.rowActions}>
                    <PressableScale hitSlop={8}
                      style={styles.actionButton}
                      onPress={() => addTaskForEvent(event, key)}
                      accessibilityLabel={`Add a task for ${event.title || 'this event'}`}
                    >
                      <Ionicons
                        name={addedKeys.includes(key) ? 'checkmark-circle' : 'add-circle-outline'}
                        size={iconSize.sm}
                        color={addedKeys.includes(key) ? colors.green : colors.textTertiary}
                      />
                    </PressableScale>
                    {people.length > 0 && (
                      <PressableScale hitSlop={8}
                        style={styles.actionButton}
                        onPress={() => togglePanel(key, 'people')}
                        haptic
                        accessibilityLabel={
                          linkedNames.length > 0
                            ? `With ${linkedNames.join(', ')}. Tap to change who this is with.`
                            : `Choose who ${event.title || 'this event'} is with`
                        }
                      >
                        <Ionicons
                          name={linkedIds.length > 0 ? 'people' : 'people-outline'}
                          size={iconSize.sm}
                          color={linkedIds.length > 0 ? colors.accent : colors.textTertiary}
                        />
                      </PressableScale>
                    )}
                    {!event.allDay && (
                      <PressableScale hitSlop={8}
                        style={styles.actionButton}
                        onPress={() => togglePanel(key, 'reminder')}
                        haptic
                        accessibilityLabel={
                          reminder
                            ? `Reminder set, ${describeEventReminderOffset(reminder.offsetMinutes).toLowerCase()}. Tap to change.`
                            : `Set a reminder for ${event.title || 'this event'}`
                        }
                      >
                        <Ionicons
                          name={reminder ? 'notifications' : 'notifications-outline'}
                          size={iconSize.sm}
                          color={reminder ? colors.accent : colors.textTertiary}
                        />
                      </PressableScale>
                    )}
                    <PressableScale hitSlop={8}
                      style={styles.actionButton}
                      onPress={() => (hidden ? unhideEvent(event) : hideEvent(event))}
                      haptic
                      accessibilityLabel={
                        hidden
                          ? `Show ${event.title || 'this event'} on Today again`
                          : `Hide ${event.title || 'this event'} from Today`
                      }
                    >
                      <Ionicons
                        name={hidden ? 'eye-off' : 'eye-off-outline'}
                        size={iconSize.sm}
                        color={hidden ? colors.accent : colors.textTertiary}
                      />
                    </PressableScale>
                  </View>
                </View>

                {/* Said on the row where the event now sits, since that is
                    where somebody looking at the day will find it. */}
                {moved && movedTasks > 0 && (
                  <View style={styles.reminderPanel}>
                    <Text style={styles.panelHint}>
                      This event moved from {formatMovedFrom(moved.link.eventStart)}.{' '}
                      {movedTasks === 1 ? '1 task was' : `${movedTasks} tasks were`} planned around it.
                    </Text>
                    <View style={styles.pillRow}>
                      <InlineAction icon="arrow-forward" label="Move tasks" onPress={() => { haptics.tap(); setShifting(moved); }} />
                      <InlineAction icon="checkmark" label="Keep their dates" variant="neutral" onPress={() => keepDates(moved)} />
                    </View>
                  </View>
                )}

                {detailsOpen && (
                  <View style={styles.reminderPanel}>
                    <View style={[styles.pillRow, people.length > 0 && styles.pillRowAboveDivider]}>
                      {isReadOnlyEvent(event) ? (
                        <InlineAction
                          icon="calendar-outline"
                          label="Open in Calendar"
                          onPress={() => openEventInCalendarApp(event.start)}
                        />
                      ) : (
                        <InlineAction
                          icon="create-outline"
                          label="Edit event"
                          onPress={() => {
                            haptics.tap();
                            setEditingEvent({ eventId: event.id, occurrenceStart: event.start });
                            setEditOpen(true);
                          }}
                        />
                      )}
                      {hasTemplates && (
                        <InlineAction icon="copy-outline" label="Plan from a template" onPress={() => planFromTemplate(event)} />
                      )}
                      {spansDays(event) && (
                        <InlineAction
                          icon="airplane-outline"
                          label={projectForTripEvent(projects, event, dayResetTime) ? 'Open trip' : 'Make this a trip'}
                          onPress={() => openTrip(event)}
                        />
                      )}
                      {spansDays(event) && !projectForTripEvent(projects, event, dayResetTime) && (
                        <InlineAction
                          icon="folder-outline"
                          label="Add to a project"
                          variant="neutral"
                          onPress={() => { haptics.tap(); setTripTarget(event); }}
                        />
                      )}
                    </View>
                    {people.length > 0 && (
                      <TouchableOpacity
                        style={styles.detailRow}
                        onPress={() => togglePanel(key, 'people')}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={`Who ${event.title || 'this event'} is with. ${linkedNames.length > 0 ? linkedNames.join(', ') : 'No one'}.`}
                      >
                        <Ionicons name="people-outline" size={iconSize.sm} color={colors.accent} />
                        <Text style={styles.detailLabel}>Who it’s with</Text>
                        <Text style={styles.detailValue} numberOfLines={1}>
                          {linkedNames.length > 0 ? linkedNames.join(', ') : 'No one'}
                        </Text>
                        <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                {peopleOpen && (
                  <View style={styles.reminderPanel}>
                    <EventPeoplePanel
                      people={people}
                      title={event.title}
                      linkedIds={linkedIds}
                      onToggle={personId => togglePerson(event, personId)}
                    />
                  </View>
                )}

                {reminderOpen && (
                  <View style={styles.reminderPanel}>
                    <MinutesSegments
                      label="Reminder"
                      columns={3}
                      value={reminder ? reminder.offsetMinutes : null}
                      onChange={value => {
                        if (value === null) clearReminder(event);
                        else setReminder(event, value);
                      }}
                      range={EVENT_REMINDER_RANGE}
                      describe={minutes => describeEventReminderOffset(minutes).replace(' before', '')}
                      presets={[
                        { value: null, label: 'Off' },
                        ...EVENT_REMINDER_OFFSETS.map(minutes => ({
                          value: minutes,
                          label: minutes === 0 ? 'At start' : describeEventReminderOffset(minutes).replace(' before', ''),
                        })),
                      ]}
                    />
                  </View>
                )}
              </View>
            );
          })}
          {/* Nothing to create in a demo: the event would land in the real calendar. */}
          {!isDemoModeActive() && !focus && (
            <View style={styles.newEventRow}>
              <InlineAction icon="add" label="New event" surface="page" onPress={newEvent} />
            </View>
          )}
        </ScrollView>

        {/* Nested inside this sheet's Modal, never beside it: see the
            sibling-Modal rule in CLAUDE.md. */}
        <ProjectPickerSheet
          visible={tripTarget !== null}
          onClose={() => setTripTarget(null)}
          value={null}
          onSelect={putTripOn}
        />
        <TemplatePickerSheet
          visible={pickerOpen}
          onClose={() => setPickerOpen(false)}
          onSelect={template => { setPickerOpen(false); setApplyTemplate(template); }}
        />
        <ApplyTemplateSheet
          visible={applyTemplate !== null}
          template={applyTemplate}
          event={planningFor}
          onClose={() => setApplyTemplate(null)}
          onApplied={() => setPlanningFor(null)}
        />
        <QuickEventSheet
          visible={newEventOpen}
          onClose={() => setNewEventOpen(false)}
          seed={day ? { day } : null}
        />
        <QuickEventSheet
          visible={editOpen && editingEvent !== null}
          onClose={() => setEditOpen(false)}
          seed={null}
          editing={editingEvent}
          onSaved={() => setOpenPanel(null)}
          onDeleted={() => setOpenPanel(null)}
        />
        <AwayShiftSheet
          visible={shifting !== null}
          tasks={shifting ? allTasks.filter(t => shifting.link.taskIds.includes(t.id)) : []}
          from={shifting ? new Date(shifting.link.eventStart) : null}
          to={shifting ? new Date(shifting.event.start) : null}
          projectTitle={shifting?.event.title || 'Event'}
          onApplied={() => { if (shifting) rekeyEventTasks(shifting.link.key, shifting.event); }}
          onClose={() => setShifting(null)}
        />
      </View>
    </SheetModal>
  );
}

/** "Fri, Sep 26": the day a moved event used to be on. */
function formatMovedFrom(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  // The focused event's own heading, above its row.
  focusHeading: {
    marginHorizontal: spacing.md,
    marginBottom: spacing.md,
    gap: spacing.xs,
  },
  focusTitle: { color: colors.text, fontSize: font.xl, fontWeight: fontWeight.bold },
  focusWhen: { color: colors.textSecondary, fontSize: font.md },
  focusCalendarRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xsm },
  focusCalendar: { flex: 1, color: colors.textSecondary, fontSize: font.md },
  focusTiming: { color: colors.accentText, fontSize: font.sm, fontWeight: fontWeight.semibold },
  focusActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.xs },
  headerSpacer: { width: 64 },
  list: { paddingTop: spacing.md, paddingBottom: spacing.xl },
  // Same inset-grouped card footprint as CategoryOrderSheet's rows.
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    backgroundColor: colors.bgSecondary,
    marginHorizontal: spacing.md,
    marginVertical: spacing.xxs,
    borderRadius: radius.md,
    paddingVertical: spacing.smd,
    paddingHorizontal: spacing.md,
  },
  rowJoined: { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
  rowIcon: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accentSubtle,
  },
  rowInfo: { flex: 1, gap: spacing.xxs },
  rowTitle: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
  rowMetaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowTime: { color: colors.textSecondary, fontSize: font.sm },
  rowCalendarTag: { flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1 },
  calendarDot: { width: 6, height: 6, borderRadius: radius.full },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  rowLocation: { flexShrink: 1, color: colors.textTertiary, fontSize: font.xs },
  rowEstimate: { color: colors.textSecondary, fontSize: font.xs, marginTop: spacing.xxs },
  rowPeople: { color: colors.textSecondary, fontSize: font.xs },
  panelHint: { color: colors.textSecondary, fontSize: font.xs, marginBottom: spacing.sm },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  // The "Who it's with" row below draws a hairline on its top edge, so the
  // pills need their own gap above it or they sit right on the line.
  pillRowAboveDivider: { marginBottom: spacing.smd },
  detailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    paddingVertical: spacing.smd,
    borderTopWidth: border.hairline,
    borderTopColor: colors.separator,
  },
  detailLabel: { color: colors.text, fontSize: font.md },
  detailValue: { flex: 1, textAlign: 'right', color: colors.accentText, fontSize: font.sm },
  newEventRow: { flexDirection: 'row', marginHorizontal: spacing.md, marginTop: spacing.md },
  // A hidden event stays in this list (it's how you find your way back to
  // un-hiding it) but reads as put-away, the same dimming a completed task
  // row gets elsewhere in the app.
  rowHidden: { opacity: 0.5 },
  rowActions: { flexDirection: 'row', alignItems: 'center' },
  actionButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reminderPanel: {
    marginHorizontal: spacing.md,
    marginTop: -2,
    marginBottom: spacing.sm,
    backgroundColor: colors.bgSecondary,
    borderBottomLeftRadius: radius.md,
    borderBottomRightRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm + 2,
    paddingTop: spacing.xs,
  },
});
