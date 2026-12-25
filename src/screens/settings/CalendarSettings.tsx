import React, { useState, useMemo } from 'react';
import { View, Alert, AppState, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { addDays } from 'date-fns/addDays';
import type { Calendar as DeviceCalendar } from 'expo-calendar/legacy';
import { useSettingsStore, type MapsApp } from '../../store/useSettingsStore';
import { CALENDAR_WINDOW_DAYS, useCalendarStore } from '../../store/useCalendarStore';
import {
  getCalendarPermission,
  listEventCalendars,
  requestCalendarPermission,
  type CalendarPermission,
} from '../../utils/calendarSync';
import { busyMinutesIn, eventsIn, isLiveEvent, nextEventAfter } from '../../utils/calendarBusy';
import { calendarStatusLine, failedCalendarsLabel, todayFallback } from '../../utils/calendarReadSummary';
import { formatDuration } from '../../utils/effort';
import { getDayStart, formatTimeOfDay } from '../../utils/dateUtils';
import { useColors } from '../../theme/ThemeContext';
import { animateLayout } from '../../utils/layoutAnimation';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { SettingsNested } from './SettingsNested';
import { SettingsChoiceTray } from './SettingsChoiceTray';
import { SettingsSegments } from './SettingsSegments';
import { type SegmentOption } from '../../components/SegmentedControl';
import { makeSettingsStyles } from './settingsStyles';
import { PillGroup } from '../../components/PillGroup';
import { useCategoryStore, ensureCalendarEventCategory } from '../../store/useCategoryStore';
import { categoryLabel } from '../../utils/categoryLabel';
import { haptics } from '../../utils/haptics';
import { CalendarColorsTray } from './CalendarColorsTray';
import { SavedPlacesRows } from './SavedPlacesRows';
import { SavedEventsRows } from './SavedEventsRows';
import { OnCallRows } from './OnCallRows';
import { alertPermissionOff } from '../../utils/permissionAlert';

const MAPS_APP_OPTIONS: SegmentOption<MapsApp>[] = [
  { value: 'apple', label: 'Apple Maps', icon: 'map-outline' },
  { value: 'google', label: 'Google Maps', icon: 'logo-google' },
  { value: 'waze', label: 'Waze', icon: 'car-outline' },
];

/**
 * Reading the device calendar.
 *
 * Sits beside the Apple Reminders import because they're the same integration
 * surface — both are EventKit, both are iOS-only, both are a permission the
 * user grants to a specific list — but it is the opposite kind of feature:
 * that one moves things and deletes them, this one only ever looks. So there is
 * no confirmation alert here and no count to name. Nothing is written, so
 * nothing needs guarding.
 *
 * "Google Calendar" is what most people are after, and a Google account added
 * on the device surfaces its calendars here like any other. The app never asks
 * which service is behind one — see #1495.
 */
export function CalendarSettings() {
  const calendarReadEnabled = useSettingsStore(s => s.calendarReadEnabled);
  const calendarPeopleHistory = useSettingsStore(s => s.calendarPeopleHistory);
  const setCalendarPeopleHistory = useSettingsStore(s => s.setCalendarPeopleHistory);
  const mergeDuplicateEvents = useSettingsStore(s => s.mergeDuplicateEvents);
  const setMergeDuplicateEvents = useSettingsStore(s => s.setMergeDuplicateEvents);
  const setCalendarReadEnabled = useSettingsStore(s => s.setCalendarReadEnabled);
  const calendarIds = useSettingsStore(s => s.calendarIds);
  const setCalendarIds = useSettingsStore(s => s.setCalendarIds);
  const vacationMode = useSettingsStore(s => s.vacationMode);
  const vacationHiddenCalendarIds = useSettingsStore(s => s.vacationHiddenCalendarIds);
  const setVacationHiddenCalendarIds = useSettingsStore(s => s.setVacationHiddenCalendarIds);
  const calendarColors = useSettingsStore(s => s.calendarColors);
  const setCalendarColor = useSettingsStore(s => s.setCalendarColor);
  const reminderMeetingNudgeEnabled = useSettingsStore(s => s.reminderMeetingNudgeEnabled);
  const setReminderMeetingNudgeEnabled = useSettingsStore(s => s.setReminderMeetingNudgeEnabled);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const calendarEventCategory = useSettingsStore(s => s.calendarEventCategory);
  const setCalendarEventCategory = useSettingsStore(s => s.setCalendarEventCategory);
  const categories = useCategoryStore(s => s.categories);
  const use24HourTime = useSettingsStore(s => s.use24HourTime);
  const mapsApp = useSettingsStore(s => s.mapsApp);
  const setMapsApp = useSettingsStore(s => s.setMapsApp);
  const placeSuggestionsEnabled = useSettingsStore(s => s.placeSuggestionsEnabled);
  const setPlaceSuggestionsEnabled = useSettingsStore(s => s.setPlaceSuggestionsEnabled);
  const events = useCalendarStore(s => s.events);
  const loaded = useCalendarStore(s => s.loaded);
  const readFailed = useCalendarStore(s => s.readFailed);
  const perCalendar = useCalendarStore(s => s.perCalendar);
  const refreshEvents = useCalendarStore(s => s.refresh);

  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);

  // Re-read on focus *and* on foreground, for the reason the Reminders screen
  // gives: the permission row sends people to the system Settings app, which
  // doesn't unfocus this screen, and the set of calendars can change while
  // they're over there — adding the Google account is exactly that.
  const [permission, setPermission] = useState<CalendarPermission | null>(null);
  const [calendars, setCalendars] = useState<DeviceCalendar[] | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);
  const syncNow = async () => {
    haptics.tap();
    setSyncingNow(true);
    try {
      await refreshEvents();
    } finally {
      setSyncingNow(false);
    }
  };
  const refreshState = React.useCallback(() => {
    getCalendarPermission()
      .then(async result => {
        setPermission(result);
        setCalendars(result === 'granted' ? await listEventCalendars() : null);
      })
      .catch(() => setPermission(null));
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      refreshState();
      refreshEvents();
      const sub = AppState.addEventListener('change', state => {
        if (state === 'active') refreshState();
      });
      return () => sub.remove();
    }, [refreshState, refreshEvents])
  );

  const [pickerOpen, setPickerOpen] = useState(false);
  const togglePicker = () => {
    animateLayout();
    setPickerOpen(!pickerOpen);
  };

  const [colorsOpen, setColorsOpen] = useState(false);
  const toggleColors = () => {
    animateLayout();
    setColorsOpen(!colorsOpen);
  };

  const [vacationPickerOpen, setVacationPickerOpen] = useState(false);
  const toggleVacationPicker = () => {
    animateLayout();
    setVacationPickerOpen(!vacationPickerOpen);
  };
  // A calendar left the read entirely (unpicked, or removed from the
  // device) drops out of this set too, or it would sit here doing nothing
  // and the count above would lie about how many are actually excluded.
  const toggleVacationHidden = (id: string) => {
    haptics.tap();
    setVacationHiddenCalendarIds(
      vacationHiddenCalendarIds.includes(id)
        ? vacationHiddenCalendarIds.filter(hiddenId => hiddenId !== id)
        : [...vacationHiddenCalendarIds, id]
    );
    void refreshEvents();
  };

  const selected = (calendars ?? []).filter(c => calendarIds.includes(c.id));
  // Counted over the calendars still read, so a color left for a calendar
  // that was unpicked or removed doesn't inflate it.
  const colorsEdited = selected.filter(c => calendarColors[c.id] !== undefined).length;
  const missingCount = calendarIds.length - selected.length;
  const summary =
    selected.length === 0 ? undefined
    : selected.length === 1 ? selected[0].title
    : `${selected.length} calendars`;
  const readingHint =
    selected.length === 0 ? undefined
    : selected.length === 1 ? `Events in “${selected[0].title}” are read`
    : `Events in ${selected.length} calendars are read`;

  // Stale ids (a calendar unpicked or removed from the device since it was
  // last hidden) don't count here — see toggleVacationHidden.
  const vacationHiddenCount = selected.filter(c => vacationHiddenCalendarIds.includes(c.id)).length;
  const vacationHiddenSummary =
    vacationHiddenCount === 0 ? 'None'
    : vacationHiddenCount === selected.length ? 'All'
    : `${vacationHiddenCount} calendar${vacationHiddenCount === 1 ? '' : 's'}`;

  /**
   * Per-calendar read status (#1744) — `fetchEvents` now reads each chosen
   * calendar with its own `getEventsAsync` call, so a shared calendar whose
   * access lapsed doesn't blank every other one's events, and this can say
   * exactly which calendar it was. Shown as a second line under each option
   * in the picker tray below, and rolled up into the warning row further
   * down for when the tray itself is collapsed.
   */
  // The calendars the read actually asks about: vacation mode leaves the
  // ones hidden for it out, and those say so rather than saying nothing.
  const isHiddenForVacation = (id: string) => vacationMode && vacationHiddenCalendarIds.includes(id);
  const readCount = selected.filter(c => !isHiddenForVacation(c.id)).length;
  // Counted from the events rather than perCalendar's eventCount, so a canceled
  // event doesn't count here when it doesn't count on Today either.
  const calendarStatusSubtitle = (id: string): string | undefined =>
    calendarStatusLine({
      status: perCalendar[id],
      liveCount: events.filter(e => e.calendarId === id && isLiveEvent(e)).length,
      hiddenForVacation: isHiddenForVacation(id),
      readFailed,
      windowDays: CALENDAR_WINDOW_DAYS,
    });
  const failedIds = Object.keys(perCalendar).filter(id => !perCalendar[id].ok);

  /**
   * What the app can currently see, said back. The one row that proves the
   * whole thing is working — every other consumer of this read is on another
   * screen, so without it turning the switch on shows nothing at all.
   */
  const todaySummary = (): string => {
    const fallback = todayFallback({ loaded, readFailed, readCount });
    if (fallback !== null) return fallback;
    const start = getDayStart(new Date(), dayResetTime);
    const end = addDays(start, 1);
    const today = eventsIn(events, start, end);
    if (today.length === 0) return 'Nothing on today';
    const busy = busyMinutesIn(events, start, end);
    const next = nextEventAfter(events, new Date(), end);
    const count = `${today.length} event${today.length === 1 ? '' : 's'}`;
    // Busy can be zero with events on — an all-day birthday, or something
    // marked Free. Saying "0m booked" there would read as a bug.
    const booked = busy > 0 ? `\n${formatDuration(busy)} booked` : '';
    const upcoming = next ? `\nNext: ${next.title || 'event'} at ${formatTimeOfDay(new Date(next.start), use24HourTime)}` : '';
    return `${count}${booked}${upcoming}`;
  };

  /**
   * Turning the read on also gives the day's events somewhere to land — see
   * ensureCalendarEventCategory. Both enable paths go through here so neither
   * can switch the read on and leave the events with no section, which looks
   * exactly like the read having failed.
   */
  const enableRead = () => {
    setCalendarReadEnabled(true);
    ensureCalendarEventCategory({ force: true });
  };

  const toggleCalendar = (item: DeviceCalendar) => {
    const next = calendarIds.includes(item.id)
      ? calendarIds.filter(id => id !== item.id)
      : [...calendarIds, item.id];
    setCalendarIds(next);
    // The switch follows the set both ways. Picking the first calendar is the
    // moment the feature has something to do, and un-picking the last leaves it
    // claiming to read something it isn't — turning it off is what makes the
    // row above tell the truth.
    if (next.length > 0 && !calendarReadEnabled) enableRead();
    if (next.length === 0 && calendarReadEnabled) setCalendarReadEnabled(false);
  };

  /**
   * Turning it on: permission, then calendars, then the picker. Nothing is
   * enabled until a calendar is chosen — with none picked the feature reads
   * nothing, so the switch would be on and inert.
   */
  const onToggle = async () => {
    if (calendarReadEnabled) {
      setCalendarReadEnabled(false);
      return;
    }
    if (permission === 'denied') {
      Linking.openSettings();
      return;
    }
    if (permission !== 'granted' && !(await requestCalendarPermission())) {
      refreshState();
      alertPermissionOff(
        'Calendar access is off',
        'Reading your calendars needs permission. Turn it on in Settings, then try again.',
      );
      return;
    }
    refreshState();
    const list = await listEventCalendars();
    setCalendars(list);
    if (list.length === 0) {
      // The failure this feature will actually hit: someone who reads their
      // calendar in the Google Calendar app and has never added the account to
      // the device. There is nothing to pick, and no other screen will say why.
      Alert.alert(
        'No calendars on this device',
        'To read a Google calendar, add the account in Settings under Calendar › Accounts. Its calendars then appear in the list.',
      );
      return;
    }
    // Calendars picked before it was last switched off — nothing to choose
    // again.
    if (calendarIds.length > 0) {
      enableRead();
      return;
    }
    animateLayout();
    setPickerOpen(true);
  };

  const showCalendarsRow = permission === 'granted' && (calendarReadEnabled || pickerOpen);

  return (
    <>
    <SettingsSection
      label="Calendar"
      footer="Reads the calendars you pick to see what else is on a day, and never adds, changes or deletes events. Events marked Free and all-day events don’t count as time taken."
    >
      <SettingsRow
        entryId="calendarRead"
        icon="calendar-outline"
        iconColor={calendarReadEnabled ? colors.accent : undefined}
        label="Read my calendar"
        hint={calendarReadEnabled
          ? readingHint ?? (calendars === null ? 'Checking…' : 'The calendars it was reading are no longer on this device')
          : undefined}
        toggle={calendarReadEnabled}
        onPress={onToggle}
        accessibilityLabel="Read my calendar"
      />

      {/* Denied stays visible with the feature off — that's the state where
          the switch above looks broken. */}
      {(calendarReadEnabled || permission === 'denied') && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="calendarPermission"
            icon={permission === 'granted' ? 'lock-open-outline' : 'lock-closed-outline'}
            iconColor={
              permission === 'granted' ? colors.accent
              : permission === 'denied' ? colors.warningText
              : undefined
            }
            label="Calendar access"
            hint={
              permission === 'granted' ? 'Allowed. This app can read the calendars below'
              : permission === 'denied' ? 'Blocked. Nothing can be read until you turn it back on.'
              : permission === 'undetermined' ? 'Not enabled yet. Nothing can be read until you allow it'
              : permission === 'unsupported' ? 'Not available on this platform'
              : 'Checking…'
            }
            value={
              permission === 'denied' ? 'Open Settings'
              : permission === 'undetermined' ? 'Allow'
              : undefined
            }
            onPress={
              permission === 'denied' ? () => Linking.openSettings()
              : permission === 'undetermined' ? async () => {
                  await requestCalendarPermission();
                  refreshState();
                }
              : undefined
            }
            accessibilityLabel={
              permission === 'granted' ? 'Calendar access is allowed'
              : permission === 'denied' ? 'Calendar access is blocked. Opens Settings.'
              : permission === 'undetermined' ? 'Calendar access not enabled yet. Double tap to allow.'
              : 'Calendar access'
            }
          />
        </>
      )}

      {showCalendarsRow && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="calendarList"
            icon="list-outline"
            iconColor={colors.accent}
            label="Calendars"
            value={summary}
            expanded={pickerOpen}
            onPress={togglePicker}
            accessibilityLabel="Choose which calendars to read"
          />
          {pickerOpen && (
            <SettingsChoiceTray
              caption="Read"
              options={(calendars ?? []).map(c => ({ id: c.id, title: c.title }))}
              selectedIds={calendarIds}
              onSelect={option => {
                const match = (calendars ?? []).find(c => c.id === option.id);
                if (match) toggleCalendar(match);
              }}
              emptyText="No calendars on this device. Add an account in Settings under Calendar › Accounts."
              subtitleFor={option => calendarStatusSubtitle(option.id)}
              accessibilityLabelFor={option => {
                const subtitle = calendarStatusSubtitle(option.id);
                return `Read ${option.title}${subtitle ? `, ${subtitle}` : ''}`;
              }}
            />
          )}
        </>
      )}

      {calendarReadEnabled && permission === 'granted' && selected.length > 0 && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="calendarColors"
            icon="color-palette-outline"
            iconColor={colorsEdited > 0 ? colors.accent : undefined}
            label="Calendar colors"
            hint="The color events use in the app"
            value={colorsEdited > 0 ? `${colorsEdited} changed` : undefined}
            expanded={colorsOpen}
            onPress={toggleColors}
            accessibilityLabel="Choose a color for each calendar"
          />
          {colorsOpen && (
            <CalendarColorsTray
              calendars={selected.map(c => ({ id: c.id, title: c.title, deviceColor: c.color ?? '' }))}
              overrides={calendarColors}
              onPick={setCalendarColor}
            />
          )}
        </>
      )}

      {/* Picking one calendar to hide out of one being read is just turning
          the feature off, which the switch above already does — so this
          only offers a choice once there's actually one to make. */}
      {calendarReadEnabled && permission === 'granted' && selected.length > 1 && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="calendarVacationHidden"
            icon="airplane-outline"
            iconColor={vacationHiddenCount > 0 ? colors.accent : undefined}
            label="Hide during vacation"
            hint={vacationMode
              ? 'Not read while vacation mode is on'
              : 'Takes effect once vacation mode is turned on'}
            value={vacationHiddenSummary}
            expanded={vacationPickerOpen}
            onPress={toggleVacationPicker}
            accessibilityLabel="Choose which calendars to hide during vacation mode"
          />
          {vacationPickerOpen && (
            <SettingsChoiceTray
              caption="Hide"
              options={selected.map(c => ({ id: c.id, title: c.title }))}
              selectedIds={vacationHiddenCalendarIds}
              onSelect={option => toggleVacationHidden(option.id)}
              accessibilityLabelFor={option =>
                `Hide ${option.title} during vacation mode`
              }
            />
          )}
        </>
      )}

      {/* Only the calendars being read can hold an on-call event. */}
      {calendarReadEnabled && permission === 'granted' && selected.length > 0 && (
        <OnCallRows calendars={selected.map(c => ({ id: c.id, title: c.title }))} />
      )}

      {/* Only worth saying once it's biting: a calendar removed from the
          device leaves its id here, and the feature quietly reads less. */}
      {calendarReadEnabled && permission === 'granted' && calendars !== null && missingCount > 0 && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            icon="alert-circle-outline"
            iconColor={colors.warningText}
            label={missingCount === calendarIds.length
              ? 'Those calendars aren’t on this device'
              : `${missingCount} chosen calendar${missingCount === 1 ? ' isn’t' : 's aren’t'} on this device`}
            hint="Pick again above, or turn this off."
          />
        </>
      )}

      {/* A calendar that's still on the device but failed its own
          getEventsAsync call this pass (#1744) — a different problem from
          missingCount above, which is about a calendar gone entirely. Shown
          even with the picker collapsed, since that's where this is easy to
          miss otherwise. */}
      {calendarReadEnabled && permission === 'granted' && !readFailed && failedIds.length > 0 && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            icon="alert-circle-outline"
            iconColor={colors.warningText}
            label={failedCalendarsLabel(failedIds.length, readCount)}
            hint="Try again later, or check the account in Settings under Calendar › Accounts."
          />
        </>
      )}

      {calendarReadEnabled && permission === 'granted' && selected.length > 0 && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="calendarToday"
            icon="today-outline"
            iconColor={colors.accent}
            label="Today"
            hint={todaySummary()}
            accessibilityLabel={`Today: ${todaySummary().replace(/\n/g, ', ')}`}
          />
        </>
      )}

      {calendarReadEnabled && permission === 'granted' && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="calendarSyncNow"
            icon="refresh-outline"
            iconColor={colors.accent}
            label="Sync now"
            busy={syncingNow}
            onPress={() => void syncNow()}
            disabled={syncingNow}
          />
        </>
      )}

      {calendarReadEnabled && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="calendarEventsOnToday"
            icon="calendar-outline"
            iconColor={calendarEventCategory ? colors.accent : undefined}
            label="Show events on Today"
            toggle={!!calendarEventCategory}
            onPress={() => {
              // Off is the cleared category (see ensureCalendarEventCategory);
              // on files them under the default category again.
              if (calendarEventCategory) setCalendarEventCategory(null);
              else ensureCalendarEventCategory({ force: true });
            }}
            accessibilityLabel="Show events on Today"
          />
          {calendarEventCategory && (
            <SettingsNested>
              <SettingsRow
                entryId="calendarEventCategory"
                label="Show events under"
                value={categoryLabel(calendarEventCategory, categories)}
                tight
              />
              <View style={styles.pillGroupRow}>
                <PillGroup
                  noun="category"
                  options={categories.map(c => ({
                    key: c.name,
                    label: categoryLabel(c.name, categories),
                    selected: c.name === calendarEventCategory,
                    accessibilityLabel: `Show events under: ${categoryLabel(c.name, categories)}`,
                    onPress: () => { haptics.tap(); setCalendarEventCategory(c.name); },
                  }))}
                />
              </View>
            </SettingsNested>
          )}
        </>
      )}

      {calendarReadEnabled && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="reminderMeetingNudge"
            icon="notifications-outline"
            iconColor={reminderMeetingNudgeEnabled ? colors.accent : undefined}
            label="Move reminders out of meetings"
            hint="A reminder due during an event fires right after it ends instead. When off, reminders fire at the time you set"
            toggle={reminderMeetingNudgeEnabled}
            onPress={() => setReminderMeetingNudgeEnabled(!reminderMeetingNudgeEnabled)}
            accessibilityLabel="Move reminders out of meetings"
          />
        </>
      )}

      {calendarReadEnabled && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="calendarPeopleHistory"
            icon="people-outline"
            iconColor={calendarPeopleHistory ? colors.accent : undefined}
            label="Match events to people"
            hint="A person’s screen lists past events with their name in the title"
            toggle={calendarPeopleHistory}
            onPress={() => setCalendarPeopleHistory(!calendarPeopleHistory)}
            accessibilityLabel="Match events to people"
          />
          <View style={styles.sep} />
          <SettingsRow
            entryId="mergeDuplicateEvents"
            icon="copy-outline"
            iconColor={mergeDuplicateEvents ? colors.accent : undefined}
            label="Merge duplicate events"
            hint="An event that is on more than one calendar shows as one block in the Day and 3 Day views and as one line in the agenda, marked with how many calendars it is on"
            toggle={mergeDuplicateEvents}
            onPress={() => setMergeDuplicateEvents(!mergeDuplicateEvents)}
            accessibilityLabel="Merge duplicate events"
          />
        </>
      )}

    </SettingsSection>

    {/* Shown whether or not the calendar is read: a task's own location has
        the same directions button, and the event sheet's place lookup and
        saved events work on events written from the app. A section of its own
        so the rows that read the calendar and the rows that add to it aren't
        one run of eighteen. */}
    <SettingsSection label="Adding events and directions">
      <SettingsRow
        entryId="mapsApp"
        icon="navigate-outline"
        iconColor={colors.accent}
        label="Directions"
        tight
      />
      <SettingsSegments
        attached
        options={MAPS_APP_OPTIONS}
        selected={mapsApp}
        onSelect={setMapsApp}
        accessibilityLabelFor={o => `Open directions in ${o.label}`}
      />
      <View style={styles.sep} />
      <SettingsRow
        entryId="placeSuggestions"
        icon="location-outline"
        iconColor={placeSuggestionsEnabled ? colors.accent : undefined}
        label="Suggest places"
        hint="Looks up a new event’s location in Apple Maps as you type it, which sends what you type to Apple. When off, the location is saved as you type it and nothing is looked up."
        toggle={placeSuggestionsEnabled}
        onPress={() => setPlaceSuggestionsEnabled(!placeSuggestionsEnabled)}
        accessibilityLabel="Suggest places"
      />
      <SavedPlacesRows />
      <SavedEventsRows />
    </SettingsSection>
    </>
  );
}
