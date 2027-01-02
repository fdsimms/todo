import React, { useState, useMemo } from 'react';
import { View, Alert, AppState, Linking } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSettingsStore } from '../../store/useSettingsStore';
import {
  countImportableReminders,
  getRemindersPermission,
  importReminders,
  lastImportOutcome,
  listReminderLists,
  requestRemindersPermission,
  type RemindersPermission,
} from '../../utils/remindersImportSync';
import { findReminderList, reminderListOptions } from '../../utils/remindersImport';
import type { Calendar as ReminderList } from 'expo-calendar/legacy';
import { useColors } from '../../theme/ThemeContext';
import { animateLayout } from '../../utils/layoutAnimation';
import { SettingsSection } from './SettingsSection';
import { SettingsRow } from './SettingsRow';
import { SettingsChoiceTray } from './SettingsChoiceTray';
import { makeSettingsStyles } from './settingsStyles';
import { ReminderCapturesSheet } from '../../components/ReminderCapturesSheet';
import { LazySheet } from '../../components/LazySheet';
import { SiriPhrasesSheet } from '../../components/SiriPhrasesSheet';
import { siriPhrasesSummary } from '../../utils/siriPhrases';
import { activeReminderCaptures, captureListIds } from '../../utils/reminderCaptures';
import { alertPermissionOff } from '../../utils/permissionAlert';
import { BUTTON_LABEL } from '../../copy/shared';
import { useBusy } from '../../hooks/useBusy';

/**
 * Apple Reminders import — labelled in full throughout, because "reminders"
 * already means the per-task notification in the Notifications group.
 *
 * This is the one feature that destroys data the user owns in another app, so
 * the safety rules here are load-bearing rather than ceremony: create the task
 * then delete the reminder, never the reverse; a list is only offered if it
 * allows modification; and nothing runs until an alert naming the list and the
 * exact count has been accepted, keyed on the list id so switching lists asks
 * again. See `remindersImportSync.ts` for the rest.
 */
export function RemindersCaptureSettings() {
  const remindersImportEnabled = useSettingsStore(s => s.remindersImportEnabled);
  const setRemindersImportEnabled = useSettingsStore(s => s.setRemindersImportEnabled);
  const remindersImportListId = useSettingsStore(s => s.remindersImportListId);
  const setRemindersImportListId = useSettingsStore(s => s.setRemindersImportListId);
  const setRemindersImportConfirmedListId = useSettingsStore(s => s.setRemindersImportConfirmedListId);
  const remindersImportReview = useSettingsStore(s => s.remindersImportReview);
  const setRemindersImportReview = useSettingsStore(s => s.setRemindersImportReview);
  const remindersImportDelete = useSettingsStore(s => s.remindersImportDelete);
  const setRemindersImportDelete = useSettingsStore(s => s.setRemindersImportDelete);
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const workoutsEnabled = useSettingsStore(s => s.workoutsEnabled);
  const groceryImportEnabled = useSettingsStore(s => s.groceryImportEnabled);
  const setGroceryImportEnabled = useSettingsStore(s => s.setGroceryImportEnabled);
  const groceryImportListId = useSettingsStore(s => s.groceryImportListId);
  const setGroceryImportListId = useSettingsStore(s => s.setGroceryImportListId);
  const setGroceryImportConfirmedListId = useSettingsStore(s => s.setGroceryImportConfirmedListId);
  const groceryImportDelete = useSettingsStore(s => s.groceryImportDelete);
  const setGroceryImportDelete = useSettingsStore(s => s.setGroceryImportDelete);
  const groceryImportTwoWay = useSettingsStore(s => s.groceryImportTwoWay);
  const setGroceryImportTwoWay = useSettingsStore(s => s.setGroceryImportTwoWay);
  const groceryImportAutoBought = useSettingsStore(s => s.groceryImportAutoBought);
  const setGroceryImportAutoBought = useSettingsStore(s => s.setGroceryImportAutoBought);
  const reminderCaptures = useSettingsStore(s => s.reminderCaptures);

  const colors = useColors();
  const styles = useMemo(() => makeSettingsStyles(colors), [colors]);

  // Re-read on focus *and* on foreground: the permission row sends people to
  // the system Settings app, which doesn't unfocus this screen, and the set of
  // Reminders lists can change while they're over there too.
  const [remindersPermission, setRemindersPermission] = useState<RemindersPermission | null>(null);
  const [reminderLists, setReminderLists] = useState<ReminderList[] | null>(null);
  const refreshRemindersState = React.useCallback(() => {
    getRemindersPermission()
      .then(async permission => {
        setRemindersPermission(permission);
        setReminderLists(permission === 'granted' ? await listReminderLists() : null);
      })
      .catch(() => setRemindersPermission(null));
  }, []);

  useFocusEffect(
    React.useCallback(() => {
      refreshRemindersState();
      const sub = AppState.addEventListener('change', state => {
        if (state === 'active') refreshRemindersState();
      });
      return () => sub.remove();
    }, [refreshRemindersState])
  );

  const [listPickerOpen, setListPickerOpen] = useState(false);
  const [groceryPickerOpen, setGroceryPickerOpen] = useState(false);
  // The choices unfold below the row rather than in a sheet, so the motion is
  // what tells you where they went — without it the tray simply appears, three
  // rows down, and reads as content that was always there.
  const togglePicker = (set: (open: boolean) => void, open: boolean) => {
    animateLayout();
    set(!open);
  };
  const [capturesOpen, setCapturesOpen] = useState(false);
  const [siriPhrasesOpen, setSiriPhrasesOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const selectedReminderList = findReminderList(reminderLists ?? [], remindersImportListId);
  const selectedGroceryList = findReminderList(reminderLists ?? [], groceryImportListId);
  // Every destination must be disjoint: handledIds is one flat set across the
  // whole drain, so a list wired to two of them would send each reminder to
  // whichever target `drainTargets` reached first — a coin toss, and a silent
  // one, since by the time a drain reads the list it cannot tell which
  // destination was meant.
  //
  // The captures count here, not just these two legs against each other. They
  // were left out, so a list already confirmed for a capture was still offered
  // on these rows: picking it put the Inbox leg first, which imported and (by
  // default) deleted every reminder, leaving the capture's own target to fetch
  // a list that had already been handled. Dictated meals landed as plain Inbox
  // tasks with no filing, and nothing said so. `ReminderCapturesSheet` has
  // always excluded both directions; this is the other half of it.
  const captureLists = captureListIds(reminderCaptures);
  const taskListChoices = reminderListOptions(reminderLists ?? [], [
    ...(groceryImportListId ? [groceryImportListId] : []),
    ...captureLists,
  ]);
  const groceryListChoices = reminderListOptions(reminderLists ?? [], [
    ...(remindersImportListId ? [remindersImportListId] : []),
    ...captureLists,
  ]);
  const lastImport = lastImportOutcome();
  /**
   * How many captures are actually running, not how many rows exist. A row with
   * no list picked, or one whose confirmation was cleared by changing where it
   * files, is configured but inert — and saying "3" for it would be the row
   * claiming reminders are coming in when none are. Same distinction
   * `activeReminderCaptures` draws for the drain.
   */
  const activeCaptureCount = activeReminderCaptures(reminderCaptures).length;
  const captureSummary = reminderCaptures.length === 0
    ? 'None'
    : activeCaptureCount === reminderCaptures.length
      ? `${activeCaptureCount} on`
      : `${activeCaptureCount} of ${reminderCaptures.length} on`;

  // Turning an import on reads the lists, and picking one counts what's in it
  // before asking. The row that was tapped spins until then.
  const turningOnImport = useBusy();
  const turningOnGroceries = useBusy();
  const countingList = useBusy();
  const countingGroceryList = useBusy();

  // The list row is also shown while its picker is open with the import still
  // off — that's the first-enable sequence, where choosing a list comes
  // *before* the switch flips (nothing turns on until the confirmation is
  // accepted).
  const showListRow =
    remindersPermission === 'granted' && (remindersImportEnabled || listPickerOpen);
  const showGroceryListRow =
    remindersPermission === 'granted' && (groceryImportEnabled || groceryPickerOpen);

  /**
   * The gate in front of everything destructive. Naming the count *and* the
   * list is what makes it a real decision rather than a dialog to dismiss —
   * and it's raised here, at the tap, never from the drain, which can run on a
   * cold launch with no screen mounted to answer it.
   *
   * Keyed on the list id, so switching list asks again instead of quietly
   * swallowing whatever has piled up in the new one.
   */
  const confirmList = async (list: ReminderList) => {
    animateLayout();
    setListPickerOpen(false);
    // 'task' so the count already excludes anything the drain would skip on a
    // name it recognises — otherwise the one alert that has to be exact
    // over-promises the moment deletion is off.
    const count = await countImportableReminders(list.id, 'task');
    if (count === null) {
      Alert.alert('Couldn’t read that list', 'Try again in a moment, or pick a different list.');
      return;
    }
    const enable = () => {
      setRemindersImportListId(list.id);
      setRemindersImportConfirmedListId(list.id);
      setRemindersImportEnabled(true);
      setImportResult(null);
    };
    // Nothing is destroyed with deletion off, so the alert stops being a
    // warning and the buttons stop being destructive — dressing a copy up as a
    // deletion is how a real one stops being read.
    const body = remindersImportDelete
      ? count === 0
        ? 'Anything you add to this list will be added to your Inbox and deleted from the Reminders app. Titles and notes come across. Dates, repeats and alarms wait on the task until you accept them.'
        : `The ${count} thing${count === 1 ? '' : 's'} already in this list will be added to your Inbox and deleted from the Reminders app, along with anything you add later. Titles and notes come across. Dates, repeats and alarms wait on the task until you accept them. Completed reminders are left alone.`
      : count === 0
        ? 'Anything you add to this list will be added to your Inbox and left in the Reminders app. Anything whose name matches a task is skipped.'
        : `The ${count} thing${count === 1 ? '' : 's'} already in this list will be added to your Inbox, along with anything you add later. Nothing is removed from the Reminders app. Anything whose name matches a task is skipped. Completed reminders are left alone.`;
    Alert.alert(
      count === 0
        ? `Import from “${list.title}”?`
        : `Import ${count} reminder${count === 1 ? '' : 's'} from “${list.title}”?`,
      body,
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          text: 'Import',
          style: remindersImportDelete ? 'destructive' : 'default',
          onPress: enable,
        },
      ]
    );
  };

  /**
   * Turning it on never flips the switch by itself — permission first, then a
   * list, then the confirmation, and only its Import button enables anything.
   * Turning it off is immediate: stopping a destructive thing needs no gate.
   */
  const onToggleRemindersImport = async () => {
    if (remindersImportEnabled) {
      setRemindersImportEnabled(false);
      return;
    }
    if (remindersPermission === 'denied') {
      Linking.openSettings();
      return;
    }
    if (remindersPermission !== 'granted' && !(await requestRemindersPermission())) {
      refreshRemindersState();
      alertPermissionOff(
        'Reminders access is off',
        'Importing needs permission to read and delete reminders. Turn it on in Settings, then try again.',
      );
      return;
    }
    refreshRemindersState();
    const lists = await listReminderLists();
    setReminderLists(lists);
    if (lists.length === 0) {
      Alert.alert(
        'No lists to import from',
        'No Reminders lists on this device can be changed from here.'
      );
      return;
    }
    // No API tells us which list Siri writes to, and probing for it would mean
    // creating a reminder in someone's Reminders app just to look — so picking
    // is the first step rather than a correction to a guess.
    animateLayout();
    setListPickerOpen(true);
  };

  /**
   * Same gate as confirmList, aimed at the grocery list. Kept as its own
   * function rather than parameterised: the copy is what makes the alert a
   * real decision, and "added to your Inbox" versus "added to your grocery
   * list" is the whole difference.
   */
  const confirmGroceryList = async (list: ReminderList) => {
    animateLayout();
    setGroceryPickerOpen(false);
    const count = await countImportableReminders(list.id, 'grocery');
    if (count === null) {
      Alert.alert('Couldn’t read that list', 'Try again in a moment, or pick a different list.');
      return;
    }
    const enable = () => {
      setGroceryImportListId(list.id);
      setGroceryImportConfirmedListId(list.id);
      setGroceryImportEnabled(true);
      setImportResult(null);
    };
    const body = groceryImportDelete
      ? count === 0
        ? 'Anything you add to this list will be added to your grocery list and deleted from the Reminders app. Only the title comes across.'
        : `The ${count} thing${count === 1 ? '' : 's'} already in this list will be added to your grocery list and deleted from the Reminders app, along with anything you add later. Only the title comes across. Completed reminders are left alone.`
      : count === 0
        ? 'Anything you add to this list will be added to your grocery list and left in the Reminders app. A name your grocery list already knows is skipped.'
        : `The ${count} thing${count === 1 ? '' : 's'} already in this list will be added to your grocery list, along with anything you add later. Nothing is removed from the Reminders app. A name your grocery list already knows is skipped. Completed reminders are left alone.`;
    Alert.alert(
      count === 0
        ? `Send “${list.title}” to groceries?`
        : `Send ${count} reminder${count === 1 ? '' : 's'} from “${list.title}” to groceries?`,
      body,
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          text: 'Send',
          style: groceryImportDelete ? 'destructive' : 'default',
          onPress: enable,
        },
      ]
    );
  };

  const onToggleGroceryImport = async () => {
    if (groceryImportEnabled) {
      setGroceryImportEnabled(false);
      return;
    }
    if (remindersPermission === 'denied') {
      Linking.openSettings();
      return;
    }
    if (remindersPermission !== 'granted' && !(await requestRemindersPermission())) {
      refreshRemindersState();
      alertPermissionOff(
        'Reminders access is off',
        'Importing needs permission to read and delete reminders. Turn it on in Settings, then try again.',
      );
      return;
    }
    refreshRemindersState();
    const lists = await listReminderLists();
    setReminderLists(lists);
    if (reminderListOptions(lists, remindersImportListId).length === 0) {
      Alert.alert(
        'No lists to import from',
        remindersImportListId
          ? 'The only available list already imports into your Inbox. A list can import into only one place.'
          : 'No Reminders lists on this device can be changed from here.'
      );
      return;
    }
    animateLayout();
    setGroceryPickerOpen(true);
  };

  /**
   * Turning the mirror on is its own decision, not a detail of the list choice
   * that came before it: up to here the app only ever *read* this list, and
   * from here it writes to it and deletes from it. The alert names the list and
   * says what each of the three actions does in both directions, the same way
   * confirmGroceryList names the count before anything is imported.
   */
  const onToggleTwoWay = () => {
    if (groceryImportTwoWay) {
      setGroceryImportTwoWay(false);
      return;
    }
    const title = selectedGroceryList?.title ?? 'this list';
    // Only worth saying when it's about to change under them.
    const deleteNote = groceryImportDelete
      ? ' Reminders are no longer deleted as they come in.'
      : '';
    Alert.alert(
      `Sync “${title}” with your grocery list?`,
      `Anything on one list is added to the other. Checking off or removing an item completes or deletes its reminder, and the reverse.${deleteNote}`,
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        { text: 'Turn on', style: 'destructive', onPress: () => setGroceryImportTwoWay(true) },
      ]
    );
  };

  const onImportNow = async () => {
    if (importBusy) return;
    setImportBusy(true);
    setImportResult(null);
    try {
      const outcome = await importReminders();
      // The skipped count is worth saying out loud: with deletion off it's the
      // difference between "there was nothing new" and "there were things, and
      // you already have all of them" — which look identical otherwise.
      const skipped = outcome.skipped > 0 ? `\n${outcome.skipped} already here` : '';
      // The mirror's own half of the run: rows this app wrote *out*. Worth its
      // own number, since a pass that sent five things and imported none is not
      // the same as one that did nothing.
      const mirrored = outcome.mirrored > 0 ? `\n${outcome.mirrored} sent` : '';
      setImportResult(
        outcome.imported > 0
          ? `Imported ${outcome.imported}${skipped}${mirrored}`
          : outcome.mirrored > 0
            ? `Sent ${outcome.mirrored} to Reminders`
          : outcome.skipped > 0
            ? `Nothing new: ${outcome.skipped} already here`
            : 'Nothing new'
      );
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <>
    <SettingsSection
      label="Apple Reminders"
      footer="Set the list above as Default in Settings › Apps › Reminders, then say “Hey Siri, remind me to…” to add a task to your Inbox. Imported reminders are deleted from the list unless you turn off Delete after importing."
    >
      <SettingsRow
        entryId="remindersImport"
        icon="arrow-down-circle-outline"
        iconColor={remindersImportEnabled ? colors.accent : undefined}
        label="Import from Reminders"
        hint={remindersImportEnabled && reminderLists !== null && !selectedReminderList
          ? 'The list it was importing from is no longer available'
          : 'Adds each reminder in the list you pick to your Inbox. When off, nothing is read from the Reminders app'}
        toggle={remindersImportEnabled}
        busy={turningOnImport.busy}
        onPress={() => { void turningOnImport.run(onToggleRemindersImport); }}
        accessibilityLabel="Import from the Reminders app"
      />

      {/* Denied stays visible even with the import off — that's the
          state where the switch above looks broken. */}
      {(remindersImportEnabled || remindersPermission === 'denied') && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="remindersPermission"
            icon={remindersPermission === 'granted' ? 'lock-open-outline' : 'lock-closed-outline'}
            iconColor={
              remindersPermission === 'granted' ? colors.accent
              : remindersPermission === 'denied' ? colors.warningText
              : undefined
            }
            label="Reminders access"
            hint={
              remindersPermission === 'granted' ? 'Allowed. This app can read and remove reminders in the list below'
              : remindersPermission === 'denied' ? 'Blocked. Turn access back on in Settings to import.'
              : remindersPermission === 'undetermined' ? 'Not allowed yet. Tap Allow to start importing.'
              : remindersPermission === 'unsupported' ? 'Not available on this platform'
              : 'Checking…'
            }
            action={
              remindersPermission === 'denied' ? 'Open Settings'
              : remindersPermission === 'undetermined' ? 'Allow'
              : undefined
            }
            onPress={
              remindersPermission === 'denied' ? () => Linking.openSettings()
              : remindersPermission === 'undetermined' ? async () => {
                  await requestRemindersPermission();
                  refreshRemindersState();
                }
              : undefined
            }
            accessibilityLabel={
              remindersPermission === 'granted' ? 'Reminders access is allowed'
              : remindersPermission === 'denied' ? 'Reminders access is blocked. Opens Settings.'
              : remindersPermission === 'undetermined' ? 'Reminders access not allowed yet. Double tap to allow.'
              : 'Reminders access'
            }
          />
        </>
      )}

      {showListRow && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="remindersList"
            icon="list-outline"
            iconColor={colors.accent}
            label="List"
            hint={selectedReminderList || remindersImportListId ? undefined : 'Which Reminders list to take from'}
            value={selectedReminderList?.title ?? (!remindersImportListId ? undefined : reminderLists === null ? 'Checking…' : 'Unavailable')}
            busy={countingList.busy}
            expanded={listPickerOpen}
            onPress={() => togglePicker(setListPickerOpen, listPickerOpen)}
            accessibilityLabel="Choose the list to import from"
          />
          {listPickerOpen && (
            <SettingsChoiceTray
              caption="Import from"
              options={taskListChoices}
              selectedId={remindersImportListId}
              onSelect={list => { void countingList.run(() => confirmList(list)); }}
              emptyText={groceryImportListId
                ? 'Every available list already imports into your grocery list. A list can import into only one place.'
                : 'No Reminders lists on this device can be changed from here.'}
              accessibilityLabelFor={list => `Import from ${list.title}`}
            />
          )}
        </>
      )}

      {/* Only worth saying once they're actually biting — each of
          these is a way the import stops without any other symptom. */}
      {remindersImportEnabled && remindersPermission === 'granted' && reminderLists !== null
        && remindersImportListId !== null && !selectedReminderList && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            icon="alert-circle-outline"
            iconColor={colors.warningText}
            label="That list isn’t on this device"
            hint="Nothing is being imported. Pick another list above, or turn this off."
          />
        </>
      )}

      {remindersImportEnabled && (lastImport?.deleteFailed ?? 0) > 0 && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            icon="alert-circle-outline"
            iconColor={colors.warningText}
            label={`${lastImport!.deleteFailed} reminder${lastImport!.deleteFailed === 1 ? '' : 's'} couldn’t be removed`}
            hint={`${lastImport!.deleteFailed === 1 ? 'Its task is' : 'Their tasks are'} in your Inbox and${lastImport!.deleteFailed === 1 ? ' it is' : ' they are'} skipped for now. Delete${lastImport!.deleteFailed === 1 ? ' it' : ' them'} in the Reminders app so nothing is imported again.`}
          />
        </>
      )}

      {remindersImportEnabled && remindersPermission === 'granted' && selectedReminderList && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="remindersImportReview"
            icon="checkmark-circle-outline"
            iconColor={remindersImportReview ? colors.accent : undefined}
            label="Review before applying"
            hint="A reminder’s date, repeat and alarm wait on the task in your Inbox until you accept them. When off, they’re applied on import, so a dated reminder goes straight to Today or Later"
            toggle={remindersImportReview}
            onPress={() => setRemindersImportReview(!remindersImportReview)}
            accessibilityLabel="Review a reminder’s date and repeat before applying them"
          />
          <View style={styles.sep} />
          <SettingsRow
            entryId="remindersImportDelete"
            icon={remindersImportDelete ? 'trash-outline' : 'archive-outline'}
            iconColor={remindersImportDelete ? colors.accent : undefined}
            label="Delete after importing"
            hint="Removes each reminder from the list once its task exists. When off, reminders stay in the list, and any whose name matches a task (finished or not) is skipped."
            toggle={remindersImportDelete}
            onPress={() => setRemindersImportDelete(!remindersImportDelete)}
            accessibilityLabel="Delete each reminder from the Reminders app after importing it"
          />
        </>
      )}

      {/* The grocery leg of the import, gated as one block: without the
          groceries area there's nowhere for these reminders to land. The
          setting and the chosen list are left as they are — turning the area
          back on resumes the import that was already configured. */}
      {kitchenEnabled && (
      <>
      <View style={styles.sep} />
      <SettingsRow
        entryId="groceryImport"
        icon="cart-outline"
        iconColor={groceryImportEnabled ? colors.accent : undefined}
        label="Send a list to Groceries"
        hint="Reminders in the list you pick become grocery items instead of tasks. Point a second list at your grocery list, so “add milk to my Groceries list” lands there."
        toggle={groceryImportEnabled}
        busy={turningOnGroceries.busy}
        onPress={() => { void turningOnGroceries.run(onToggleGroceryImport); }}
      />

      {showGroceryListRow && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="groceryImportList"
            icon="list-outline"
            iconColor={colors.accent}
            label="Grocery list"
            hint={selectedGroceryList || groceryImportListId ? undefined : 'Which Reminders list becomes groceries'}
            value={selectedGroceryList?.title ?? (!groceryImportListId ? undefined : reminderLists === null ? 'Checking…' : 'Unavailable')}
            busy={countingGroceryList.busy}
            expanded={groceryPickerOpen}
            onPress={() => togglePicker(setGroceryPickerOpen, groceryPickerOpen)}
            accessibilityLabel="Choose the list to import into groceries"
          />
          {groceryPickerOpen && (
            <SettingsChoiceTray
              caption="Send to groceries"
              options={groceryListChoices}
              selectedId={groceryImportListId}
              onSelect={list => { void countingGroceryList.run(() => confirmGroceryList(list)); }}
              emptyText={remindersImportListId
                ? 'The only available list already imports into your Inbox. A list can import into only one place.'
                : 'No Reminders lists on this device can be changed from here.'}
              accessibilityLabelFor={list => `Send ${list.title} to groceries`}
            />
          )}
        </>
      )}

      {groceryImportEnabled && remindersPermission === 'granted' && selectedGroceryList && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="groceryImportTwoWay"
            icon="swap-horizontal-outline"
            iconColor={groceryImportTwoWay ? colors.accent : undefined}
            label="Two-way sync"
            hint="Keeps your grocery list and the Reminders list the same in both directions. Share the list in the Reminders app to keep one grocery list with someone else. When off, changes go from Reminders to your grocery list only."
            toggle={groceryImportTwoWay}
            onPress={onToggleTwoWay}
            accessibilityLabel="Keep the grocery list and this Reminders list the same in both directions"
          />
          {groceryImportTwoWay && (
            <>
              <View style={styles.sep} />
              <SettingsRow
                entryId="groceryImportAutoBought"
                icon="cart-outline"
                iconColor={groceryImportAutoBought ? colors.accent : undefined}
                label="Count cleared items as bought"
                hint="Records an item you checked off in Reminders and then cleared as bought, as if you had finished a trip. Items cleared without being checked are still asked about. When off, Groceries asks which ones you bought after you clear checked items."
                toggle={groceryImportAutoBought}
                onPress={() => setGroceryImportAutoBought(!groceryImportAutoBought)}
                accessibilityLabel="Record items checked off and cleared in Reminders as bought without asking"
              />
            </>
          )}
        </>
      )}

      {/* Mutually exclusive with the mirror, and hidden rather than disabled
          while it's on: the reminder *is* the mirror, so there's no version of
          this row that means anything there. The setter enforces it too — see
          groceryImportTwoWay. */}
      {groceryImportEnabled && remindersPermission === 'granted' && selectedGroceryList
        && !groceryImportTwoWay && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="groceryImportDelete"
            icon={groceryImportDelete ? 'trash-outline' : 'archive-outline'}
            iconColor={groceryImportDelete ? colors.accent : undefined}
            label="Delete after adding to Groceries"
            hint="Removes each reminder from the list once it’s on your grocery list. When off, reminders stay in the list, and a name your grocery list already knows is skipped instead."
            toggle={groceryImportDelete}
            onPress={() => setGroceryImportDelete(!groceryImportDelete)}
            accessibilityLabel="Delete each reminder from the Reminders app after adding it to groceries"
          />
        </>
      )}

      {groceryImportEnabled && remindersPermission === 'granted' && reminderLists !== null
        && groceryImportListId !== null && !selectedGroceryList && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            icon="alert-circle-outline"
            iconColor={colors.warningText}
            label="That grocery list isn’t on this device"
            hint="Nothing is being imported into groceries. Pick another list above, or turn this off."
          />
        </>
      )}
      </>
      )}

      {remindersPermission === 'granted' && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="reminderCaptures"
            icon="mic-outline"
            iconColor={colors.accent}
            label="Capture lists"
            hint="Send other Reminders lists to your food log, calendar, a project, a category or a tag."
            value={captureSummary}
            chevron
            onPress={() => { setImportResult(null); setCapturesOpen(true); }}
            accessibilityLabel="Capture lists, extra Reminders lists to import from"
          />
        </>
      )}

      <ReminderCapturesSheet
        visible={capturesOpen}
        onClose={() => setCapturesOpen(false)}
        reminderLists={reminderLists}
        // The two fixed legs' lists. A capture may never also point at one:
        // the handled record is read as one flat set across every list, so a
        // list feeding two destinations would send each reminder to whichever
        // drain reached it first.
        reservedListIds={[remindersImportListId, groceryImportListId].filter((id): id is string => !!id)}
      />

      {/* There's no change notification to subscribe to, so a reminder
          that syncs in from a Mac or Watch while the app is already
          open has nothing to wake the import. */}
      {remindersPermission === 'granted'
        && ((remindersImportEnabled && selectedReminderList)
          || (groceryImportEnabled && selectedGroceryList)
          // A capture is a leg like any other, and somebody who set one up and
          // nothing else still needs the manual pull — see the note above about
          // there being no change notification to wake a drain.
          || activeCaptureCount > 0) && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="importNow"
            icon="refresh-outline"
            label="Import now"
            action="Import"
            hint={importResult ?? undefined}
            busy={importBusy}
            onPress={onImportNow}
            disabled={importBusy}
            accessibilityLabel="Import waiting reminders now"
          />
        </>
      )}
    </SettingsSection>

    {/* The other way of talking to this app, and deliberately its own section
        rather than more of the footer above: the two share a trigger word and
        nothing else. Everything above routes through the Reminders app and
        needs a list pointed at it before it does anything, while these are the
        app's own shortcuts and work as soon as it is installed. Read as one
        section, the setup instructions for the first would look like they
        applied to the second.

        The first two rows' hint is the phrase itself and `alwaysShowHint` carries it
        past "Hide help text", which is the case that prop is for: these rows
        have no control, so the hint is not an explanation of the row, it is
        the whole row. Gated, both would read as bare labels naming a thing the
        app can do without ever saying how. What each phrase can vary is in the
        footer instead, which stays gated like every other footer.

        Everything else there is to say is behind the last row, in a sheet: one
        row each would be longer than the rest of this page (the owner's choice,
        30 December 2026, over a row for every kind). */}
    <SettingsSection
      label="Siri shortcuts"
      footer={
        'These work without any setup. '
        + (kitchenEnabled
          ? 'Replace “bananas” with any item in your groceries, and say “as gone bad” if it spoiled. '
          : '')
        + 'Change the wording or add one to the Action Button in the Shortcuts app.'
      }
    >
      <SettingsRow
        entryId="siriAddTask"
        icon="mic-outline"
        label="Add a task"
        hint="“Hey Siri, add a task in dundundun”"
        alwaysShowHint
      />
      {kitchenEnabled && (
        <>
          <View style={styles.sep} />
          <SettingsRow
            entryId="siriMarkUsedUp"
            icon="checkmark-circle-outline"
            label="Mark something used up"
            hint="“Hey Siri, mark bananas as used up”"
            alwaysShowHint
          />
        </>
      )}
      <View style={styles.sep} />
      <SettingsRow
        entryId="siriPhrases"
        icon="chatbubbles-outline"
        label="Everything you can say"
        hint={siriPhrasesSummary({ kitchenEnabled, workoutsEnabled })}
        chevron
        onPress={() => setSiriPhrasesOpen(true)}
      />
    </SettingsSection>

    <LazySheet open={siriPhrasesOpen}>
      <SiriPhrasesSheet
        visible={siriPhrasesOpen}
        onClose={() => setSiriPhrasesOpen(false)}
        kitchenEnabled={kitchenEnabled}
        workoutsEnabled={workoutsEnabled}
      />
    </LazySheet>
    </>
  );
}
