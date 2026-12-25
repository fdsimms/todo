import React, { useState, useMemo } from 'react';
import { View, Alert, AppState, Linking, Platform } from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useShallow } from 'zustand/react/shallow';
import { useSettingsStore, DEFAULT_REMINDER_LEAD_OPTIONS } from '../../store/useSettingsStore';
import { useTaskStore } from '../../store/useTaskStore';
import {
  getNotificationPermission,
  requestNotificationPermissions,
  pendingReminderStats,
  scheduleDailyAgenda,
  rescheduleTripReminder,
  MAX_PENDING_REMINDERS,
  type NotificationPermission,
} from '../../utils/notifications';
import { useGroceryStore } from '../../store/useGroceryStore';
import { useEventReminderStore } from '../../store/useEventReminderStore';
import { dateToHHMM, hhmmToDate } from '../../utils/clockTime';
import { formatHHMM } from '../../utils/dateUtils';
import { useColors } from '../../theme/ThemeContext';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { SettingsNested } from './SettingsNested';
import { SettingsMinutesSegments, SettingsSegments } from './SettingsSegments';
import { shortMinutesLabel } from '../../utils/customMinutes';
import { type SegmentOption } from '../../components/SegmentedControl';
import { InlineTimePicker } from './InlineTimePicker';
import { makeSettingsStyles } from './settingsStyles';
import { alertPermissionOff } from '../../utils/permissionAlert';
import { haptics } from '../../utils/haptics';
import { navigateToSettingsEntry, openSettingsGroup } from '../../navigation/openSettings';

const REMINDER_LEAD_OPTIONS: SegmentOption<number | null>[] =
  DEFAULT_REMINDER_LEAD_OPTIONS.map(o => ({ value: o.value, label: o.label }));

/** A typed lead time runs from a minute to a day, the same range the MCP server accepts for it. */
const REMINDER_LEAD_RANGE = { min: 1, max: 24 * 60 };

export function NotificationSettings() {
  const navigation = useNavigation();
  const dailyAgendaEnabled = useSettingsStore(s => s.dailyAgendaEnabled);
  const setDailyAgendaEnabled = useSettingsStore(s => s.setDailyAgendaEnabled);
  const dailyAgendaTime = useSettingsStore(s => s.dailyAgendaTime);
  const dailyAgendaSpoken = useSettingsStore(s => s.dailyAgendaSpoken);
  const setDailyAgendaSpoken = useSettingsStore(s => s.setDailyAgendaSpoken);
  const setDailyAgendaTime = useSettingsStore(s => s.setDailyAgendaTime);
  // The trip reminder is about a shopping trip, which only exists while the
  // grocery area does — and the index has always flagged it `kitchen`, so with
  // the area off the row was on screen and unfindable by search, the inverse of
  // the leak that flag exists to prevent.
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const tripReminderEnabled = useSettingsStore(s => s.tripReminderEnabled);
  const setTripReminderEnabled = useSettingsStore(s => s.setTripReminderEnabled);
  const defaultReminderLeadMinutes = useSettingsStore(s => s.defaultReminderLeadMinutes);
  const setDefaultReminderLeadMinutes = useSettingsStore(s => s.setDefaultReminderLeadMinutes);
  const alarmLiveActivity = useSettingsStore(s => s.alarmLiveActivity);
  const setAlarmLiveActivity = useSettingsStore(s => s.setAlarmLiveActivity);

  const quietHoursStart = useSettingsStore(s => s.quietHoursStart);
  const quietHoursEnd = useSettingsStore(s => s.quietHoursEnd);
  const setQuietHours = useSettingsStore(s => s.setQuietHours);
  const activeHoursStart = useSettingsStore(s => s.activeHoursStart);
  const activeHoursEnd = useSettingsStore(s => s.activeHoursEnd);
  const quietHoursEnabled = quietHoursStart !== null && quietHoursEnd !== null;

  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);

  const allTasks = useTaskStore(useShallow(s => s.tasks));
  // The active trip and the event reminders are passed in because they spend
  // the same 64-slot budget the reminders do (see nonReminderSlots): counted
  // without them, the "N reminders won't fire" line below under-reports by
  // however many of each the queue is currently holding. Both are subscribed to
  // rather than read through getState() so the line recomputes when they change.
  const tripShopId = useGroceryStore(s => s.tripShopId);
  const tripStartedAt = useGroceryStore(s => s.tripStartedAt);
  const shops = useGroceryStore(useShallow(s => s.shops));
  const eventReminders = useEventReminderStore(useShallow(s => Object.values(s.remindersByKey)));
  // pendingReminderStats reads these out of the store rather than taking them,
  // so they have to be subscribed to *and* in the dep array below or the line
  // keeps showing a count taken under the old settings. Quiet hours and the
  // active hours decide how many pace nudges are really scheduled; the agenda
  // and trip toggles decide whether those spend a slot at all; dayResetTime
  // moves the day both are anchored to; vacation mode hides whole runs.
  const budgetSettings = useSettingsStore(
    useShallow(s => [
      s.quietHoursStart, s.quietHoursEnd, s.activeHoursStart, s.activeHoursEnd,
      s.dailyAgendaEnabled, s.dailyAgendaTime, s.tripReminderEnabled,
      s.dayResetTime, s.vacationMode,
    ])
  );
  const reminderStats = useMemo(
    () => pendingReminderStats(allTasks, new Date(), {
      trip: { shopId: tripShopId, startedAt: tripStartedAt, shops },
      eventReminders,
    }),
    [allTasks, tripShopId, tripStartedAt, shops, eventReminders, budgetSettings]
  );

  // Both ways reminders can quietly not happen. The permission is re-read on
  // focus *and* on foreground: sending someone to the system Settings app to
  // flip it doesn't unfocus this screen, so focus alone would come back and
  // still show the stale state.
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | null>(null);
  const refreshNotifPermission = React.useCallback(() => {
    getNotificationPermission().then(setNotifPermission).catch(() => setNotifPermission(null));
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      refreshNotifPermission();
      const sub = AppState.addEventListener('change', state => {
        if (state === 'active') refreshNotifPermission();
      });
      return () => sub.remove();
    }, [refreshNotifPermission])
  );

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerDate, setPickerDate] = useState<Date>(new Date());

  const [quietPickerKey, setQuietPickerKey] = useState<'start' | 'end' | null>(null);
  const [quietPickerDate, setQuietPickerDate] = useState<Date>(new Date());

  // Defaults a fresh "on" to a plausible sleep window rather than leaving both
  // fields blank — matches the shape dailyAgendaTime's own default takes.
  const onToggleQuietHours = (next: boolean) => {
    if (next) setQuietHours(quietHoursStart ?? '22:00', quietHoursEnd ?? '07:00');
    else setQuietHours(null, null);
    setQuietPickerKey(null);
  };

  const openQuietPicker = (key: 'start' | 'end') => {
    if (quietPickerKey === key) { setQuietPickerKey(null); return; }
    setQuietPickerDate(hhmmToDate((key === 'start' ? quietHoursStart : quietHoursEnd) ?? '00:00'));
    setQuietPickerKey(key);
  };

  const confirmQuietPicker = () => {
    const hhmm = dateToHHMM(quietPickerDate);
    if (quietPickerKey === 'start') setQuietHours(hhmm, quietHoursEnd ?? '07:00');
    else if (quietPickerKey === 'end') setQuietHours(quietHoursStart ?? '22:00', hhmm);
    setQuietPickerKey(null);
  };

  // The mirror of the awake-hours span, not a copy of it: awake hours name
  // when the user is up, so quiet hours run from awake-end to awake-start —
  // asleep is exactly the complement of awake.
  const matchAwakeHours = () => {
    setQuietHours(activeHoursEnd, activeHoursStart);
    setQuietPickerKey(null);
  };

  const askForNotifications = async () => {
    await requestNotificationPermissions();
    refreshNotifPermission();
  };

  /**
   * Turning the agenda on is the one place the app needs notification
   * permission for something the user just explicitly asked for, so it's the
   * one place worth telling them when permission is missing. Everything else
   * (reminders, timer alarms) is set up long before it fires, where a
   * permission alert would be noise.
   */
  const onToggleDailyAgenda = async (next: boolean) => {
    if (next && !(await requestNotificationPermissions())) {
      // The Reminders row sits directly above this one and would otherwise
      // still be showing whatever it read on focus — including the "Allow"
      // affordance for a prompt that has now been answered.
      refreshNotifPermission();
      alertPermissionOff(
        'Notifications are turned off',
        'The daily agenda needs notification permission. Turn it on in Settings, then try again.',
      );
      return;
    }
    setDailyAgendaEnabled(next);
    // Reads the flag it just set, so this both schedules and cancels.
    scheduleDailyAgenda(useTaskStore.getState().tasks);
  };

  const confirmPicker = () => {
    setDailyAgendaTime(dateToHHMM(pickerDate));
    // The pending agenda was scheduled against the old time.
    scheduleDailyAgenda(useTaskStore.getState().tasks);
    setPickerOpen(false);
  };

  /**
   * Same permission gate as the agenda toggle, for the same reason: turning
   * this on is the one moment the user just explicitly asked for it.
   */
  const onToggleTripReminder = async (next: boolean) => {
    if (next && !(await requestNotificationPermissions())) {
      refreshNotifPermission();
      alertPermissionOff(
        'Notifications are turned off',
        'The trip reminder needs notification permission. Turn it on in Settings, then try again.',
      );
      return;
    }
    setTripReminderEnabled(next);
    // Reads the flag it just set, and schedules or cancels depending on
    // whether a trip happens to be running right now — turning this on
    // mid-trip shouldn't wait for the next startTrip to take effect.
    const { tripShopId, tripStartedAt, shops } = useGroceryStore.getState();
    rescheduleTripReminder(tripShopId, tripStartedAt, shops);
  };

  return (
    <>
    <SettingsSection
      label="Notifications"
      footer="Reminders and the daily agenda need notification permission. The agenda counts tasks due that day, carried over from earlier days, or with a deadline that day, and isn’t sent when there are none. It pauses if you don’t open the app for days."
    >
      {/* Nothing surfaced the permission before, so a declined prompt
          just looked like reminders were broken. */}
      <SettingsRow
        entryId="notifPermission"
        icon={notifPermission === 'granted' ? 'notifications' : 'notifications-off-outline'}
        iconColor={
          notifPermission === 'granted' ? colors.accent
          : notifPermission === 'denied' ? colors.warningText
          : undefined
        }
        label="Reminders"
        hint={
          notifPermission === 'granted' ? 'Allowed'
          : notifPermission === 'denied' ? 'Blocked. Reminders won’t arrive until you allow notifications in Settings'
          : notifPermission === 'undetermined' ? 'Not enabled yet. Reminders won’t arrive until you allow them'
          : notifPermission === 'unsupported' ? 'Not available on this platform'
          : 'Checking…'
        }
        action={
          notifPermission === 'denied' ? 'Open Settings'
          : notifPermission === 'undetermined' ? 'Allow'
          : undefined
        }
        onPress={
          notifPermission === 'denied' ? () => Linking.openSettings()
          : notifPermission === 'undetermined' ? askForNotifications
          : undefined
        }
        accessibilityLabel={
          notifPermission === 'granted' ? 'Reminders are allowed'
          : notifPermission === 'denied' ? 'Reminders are blocked. Opens Settings.'
          : notifPermission === 'undetermined' ? 'Reminders not enabled yet. Double tap to allow.'
          : 'Reminder permission'
        }
      />

      {/* Only worth saying once it's actually biting — the cap is
          invisible and irrelevant until something is being dropped. */}
      {reminderStats.dropped > 0 && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            icon="alert-circle-outline"
            iconColor={colors.warningText}
            label={`${reminderStats.scheduled} of ${reminderStats.wanted} reminders scheduled`}
            hint={`iOS only holds ${MAX_PENDING_REMINDERS} at once, so the ${reminderStats.dropped} furthest out ${reminderStats.dropped === 1 ? 'is' : 'are'} waiting. They’re scheduled automatically as nearer ones pass.`}
          />
        </>
      )}

      <View style={styles.sep} />
      <SettingsRow
        entryId="dailyAgenda"
        icon="newspaper-outline"
        iconColor={dailyAgendaEnabled ? colors.accent : undefined}
        label="Daily agenda"
        hint="One notification each morning with the day’s count, dinner and birthdays. When off, nothing arrives unless a task has its own reminder"
        toggle={dailyAgendaEnabled}
        onPress={() => onToggleDailyAgenda(!dailyAgendaEnabled)}
      />

      {dailyAgendaEnabled && (
        <SettingsNested>
          <SettingsRow
            entryId="dailyAgendaTime"
            label="Time"
            value={formatHHMM(dailyAgendaTime)}
            onPress={() => {
              if (pickerOpen) { setPickerOpen(false); return; }
              setPickerDate(hhmmToDate(dailyAgendaTime!));
              setPickerOpen(true);
            }}
          />
          {pickerOpen && (
            <InlineTimePicker
              value={pickerDate}
              onChange={setPickerDate}
              onCancel={() => setPickerOpen(false)}
              onConfirm={confirmPicker}
            />
          )}
          <View style={styles.sep} />
          <SettingsRow
            entryId="dailyAgendaSpoken"
            label="Read aloud"
            hint="Tapping the notification reads the agenda aloud. When off, tapping it opens the app without sound"
            toggle={dailyAgendaSpoken}
            onPress={() => setDailyAgendaSpoken(!dailyAgendaSpoken)}
          />
        </SettingsNested>
      )}

      {kitchenEnabled && (
      <>
      <View style={styles.sep} />
      <SettingsRow
        entryId="tripReminder"
        icon="storefront-outline"
        iconColor={tripReminderEnabled ? colors.accent : undefined}
        label="Trip reminder"
        hint="One notification if a shopping trip is still running two hours after it started"
        toggle={tripReminderEnabled}
        onPress={() => onToggleTripReminder(!tripReminderEnabled)}
      />
      </>
      )}

      <View style={styles.sep} />
      <SettingsRow
        entryId="quietHours"
        icon="moon-outline"
        iconColor={quietHoursEnabled ? colors.accent : undefined}
        label="Quiet hours"
        hint="Reminders and the daily agenda wait until this window ends. Timer alarms in it are skipped. When off, they arrive at any hour"
        toggle={quietHoursEnabled}
        onPress={() => onToggleQuietHours(!quietHoursEnabled)}
      />

      {quietHoursEnabled && (
        <SettingsNested>
          <SettingsRow
            entryId="quietHoursStart"
            label="From"
            value={formatHHMM(quietHoursStart ?? '00:00')}
            onPress={() => openQuietPicker('start')}
          />
          {quietPickerKey === 'start' && (
            <InlineTimePicker
              value={quietPickerDate}
              onChange={setQuietPickerDate}
              onCancel={() => setQuietPickerKey(null)}
              onConfirm={confirmQuietPicker}
            />
          )}
          <View style={styles.sep} />
          <SettingsRow
            entryId="quietHoursEnd"
            label="Until"
            value={formatHHMM(quietHoursEnd ?? '00:00')}
            onPress={() => openQuietPicker('end')}
          />
          {quietPickerKey === 'end' && (
            <InlineTimePicker
              value={quietPickerDate}
              onChange={setQuietPickerDate}
              onCancel={() => setQuietPickerKey(null)}
              onConfirm={confirmQuietPicker}
            />
          )}
          <View style={styles.sep} />
          <SettingsRow
            entryId="quietHoursFromAwake"
            label="Set from awake hours"
            action="Set"
            hint="Sets quiet hours to the hours outside your awake hours in Day & time."
            onPress={matchAwakeHours}
          />
        </SettingsNested>
      )}
    </SettingsSection>


    <SettingsSection
        label="Default reminder"
        footer="Applies to tasks with a start time. Tasks with only a due date or a time of day get no default reminder. A reminder you set or cleared yourself is left as is."
      >
        <SettingsRow
          entryId="defaultReminderLead"
          icon="alarm-outline"
          iconColor={defaultReminderLeadMinutes === null ? undefined : colors.accent}
          label="Remind me before"
          hint={defaultReminderLeadMinutes === null
            ? 'Off. Set a reminder on each task yourself'
            : `New start times get a reminder ${(DEFAULT_REMINDER_LEAD_OPTIONS.find(o => o.value === defaultReminderLeadMinutes)?.label ?? shortMinutesLabel(defaultReminderLeadMinutes)).toLowerCase()} early`}
          tight
        />
        <SettingsMinutesSegments
          attached
          presets={REMINDER_LEAD_OPTIONS}
          selected={defaultReminderLeadMinutes}
          onSelect={setDefaultReminderLeadMinutes}
          range={REMINDER_LEAD_RANGE}
          label="Default reminder lead time"
        />
      </SettingsSection>

      {Platform.OS === 'ios' && (
        <SettingsSection
          label="Alarms"
          footer="Requires iOS 17. On iOS 26 and later it appears on its own, as long as you have opened the app since the alarm was set. On earlier versions it appears only if the app is open in the 10 minutes before. iOS shows a notice when it appears."
        >
          <SettingsRow
            entryId="alarmLiveActivity"
            icon="alarm-outline"
            iconColor={alarmLiveActivity ? colors.accent : undefined}
            label="Live Activity before an alarm"
            hint="Counts down the 10 minutes before a repeating alarm on the Lock Screen and Dynamic Island, with a Skip today button. When off, skipping stays on the Alarms screen"
            toggle={alarmLiveActivity}
            onPress={() => setAlarmLiveActivity(!alarmLiveActivity)}
          />
        </SettingsSection>
      )}

      {/* Reminders and nudges come from more than this group: tasks the app
          adds on its own, and projects that bring themselves back up, each
          keep their own times where their feature lives. Links rather than
          copies, so there is still one place each setting is changed. */}
      <SettingsSection
        label="Other reminders and nudges"
      >
        <SettingsRow
          icon="sparkles-outline"
          label="Tasks the app adds"
          hint="Travel, birthdays, empty weekends, meals, journal and more, each with its own time of day."
          onPress={() => { haptics.tap(); openSettingsGroup(navigation, 'generated'); }}
        />
        <View style={styles.sep} />
        <SettingsRow
          icon="folder-open-outline"
          label="Project nudges"
          onPress={() => { haptics.tap(); navigateToSettingsEntry(navigation, 'defaultProjectNudgeCadence'); }}
        />
      </SettingsSection>
    </>
  );
}
