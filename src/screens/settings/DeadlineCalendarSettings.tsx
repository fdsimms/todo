import React, { useState, useMemo } from 'react';
import { View, Alert, AppState, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import type { Calendar as DeviceCalendar } from 'expo-calendar/legacy';
import { useSettingsStore } from '../../store/useSettingsStore';
import {
  getCalendarPermission,
  listWritableCalendars,
  requestCalendarPermission,
  type CalendarPermission,
} from '../../utils/calendarSync';
import { useColors } from '../../theme/ThemeContext';
import { animateLayout } from '../../utils/layoutAnimation';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { SettingsChoiceTray } from './SettingsChoiceTray';
import { makeSettingsStyles } from './settingsStyles';
import { alertPermissionOff } from '../../utils/permissionAlert';

/** The tray's explicit "no calendar" option — `''` because ids are never empty. */
const OFF_OPTION = { id: '', title: 'Off' };

/**
 * Where a task's deadline goes when it's mirrored onto the calendar (#1493).
 *
 * The opposite kind of feature from `CalendarSettings` right above it in the
 * capture group — that one only ever looks, this one writes an all-day event
 * — so it gets its own section rather than folding into a screen whose footer
 * promises "nothing is added, changed or deleted."
 *
 * There is no separate on/off switch: which calendar to write into *is* the
 * switch. With none picked there's nothing for a task's own "Add to
 * calendar" toggle (in the task editor) to write to, so picking one here is
 * what turns the feature on, the same way `calendarIds` turns
 * `calendarReadEnabled` on in `CalendarSettings`.
 */
export function DeadlineCalendarSettings() {
  const deadlineCalendarId = useSettingsStore(s => s.deadlineCalendarId);
  const setDeadlineCalendarId = useSettingsStore(s => s.setDeadlineCalendarId);

  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);

  const [permission, setPermission] = useState<CalendarPermission | null>(null);
  const [calendars, setCalendars] = useState<DeviceCalendar[] | null>(null);
  const refreshState = React.useCallback(() => {
    getCalendarPermission()
      .then(async result => {
        setPermission(result);
        setCalendars(result === 'granted' ? await listWritableCalendars() : null);
      })
      .catch(() => setPermission(null));
  }, []);

  // Same reasoning as CalendarSettings: the permission row can send someone
  // to the system Settings app, which doesn't unfocus this screen, and which
  // calendars are writable can change while they're over there.
  useFocusEffect(
    React.useCallback(() => {
      refreshState();
      const sub = AppState.addEventListener('change', state => {
        if (state === 'active') refreshState();
      });
      return () => sub.remove();
    }, [refreshState])
  );

  const [pickerOpen, setPickerOpen] = useState(false);
  const togglePicker = () => {
    animateLayout();
    setPickerOpen(!pickerOpen);
  };

  const selected = (calendars ?? []).find(c => c.id === deadlineCalendarId) ?? null;
  // The picked calendar isn't writable any more — deleted, or its
  // allowsModifications flag changed underneath the app.
  const missing = !!deadlineCalendarId && calendars !== null && !selected;

  const summary = deadlineCalendarId
    ? (selected ? selected.title : missing ? undefined : 'Checking…')
    : undefined;

  /**
   * First tap: permission, then the calendar list, then the picker. Nothing
   * is written until a calendar is actually chosen in the tray below —
   * asking here and then showing an empty list would be a dead end.
   */
  const onOpen = async () => {
    if (permission === 'denied') {
      Linking.openSettings();
      return;
    }
    if (permission !== 'granted' && !(await requestCalendarPermission())) {
      refreshState();
      alertPermissionOff(
        'Calendar access is off',
        'Writing to your calendar needs permission. Turn it on in Settings, then try again.',
      );
      return;
    }
    refreshState();
    const list = await listWritableCalendars();
    setCalendars(list);
    if (list.length === 0 && !deadlineCalendarId) {
      // Every calendar on the device is read-only — a shared or subscribed
      // one, most often. There's genuinely nothing to pick.
      Alert.alert(
        'No calendar you can write to',
        'Every calendar on this device is read-only. Add or unlock one in Settings under Calendar › Accounts.',
      );
      return;
    }
    animateLayout();
    setPickerOpen(true);
  };

  return (
    <SettingsSection
      label="Deadlines on your calendar"
      footer="Adds an all-day deadline event to the calendar you pick, for tasks with “Add to calendar” turned on in their editor."
      explain={{
        title: 'How deadline events work',
        paragraphs: [
          'If you pick a different calendar, a task’s event moves there the next time you edit that task.',
          'Moving or deleting the event doesn’t change the task’s deadline.',
        ],
      }}
    >
      <SettingsRow
        entryId="deadlineCalendar"
        icon="calendar-outline"
        iconColor={deadlineCalendarId ? colors.accent : undefined}
        label="Write deadlines to"
        hint={summary
          ? `Adds an all-day event to “${summary}”`
          : missing ? undefined : 'Off. No deadline is added to any calendar'}
        value={summary ?? undefined}
        expanded={pickerOpen}
        onPress={() => { if (permission === 'granted') togglePicker(); else onOpen(); }}
        accessibilityLabel="Which calendar deadlines are written to"
      />

      {(pickerOpen || permission === 'denied') && (
        <>
          <View style={styles.sep} />
          {permission === 'denied' ? (
            <SettingsRow
              icon="lock-closed-outline"
              iconColor={colors.warningText}
              label="Calendar access"
              hint="Blocked. Nothing can be written until you turn it back on in Settings."
              action="Open Settings"
              onPress={() => Linking.openSettings()}
              accessibilityLabel="Calendar access is blocked. Opens Settings."
            />
          ) : (
            <SettingsChoiceTray
              caption="Write to"
              options={[OFF_OPTION, ...(calendars ?? []).map(c => ({ id: c.id, title: c.title }))]}
              selectedId={deadlineCalendarId ?? OFF_OPTION.id}
              onSelect={option => {
                setDeadlineCalendarId(option.id || null);
                togglePicker();
              }}
              emptyText="Every calendar on this device is read-only. Add or unlock one in Settings under Calendar › Accounts."
              accessibilityLabelFor={option => (option.id ? `Write to ${option.title}` : 'Off')}
            />
          )}
        </>
      )}

      {/* Only worth saying once it's biting: the picked calendar went away
          and the feature is now silently writing nothing. */}
      {missing && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            icon="alert-circle-outline"
            iconColor={colors.warningText}
            label="That calendar isn’t on this device"
            hint="Pick again above, or turn this off."
          />
        </>
      )}
    </SettingsSection>
  );
}
