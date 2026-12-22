import { useMedicationStore } from '../store/useMedicationStore';
import { medicationKey } from './medicationLog';
import { limitStatus, prefsFor } from './medicationSettings';
import { cancelMedicationOkAgain, cancelMedicationOkAgainExcept, scheduleMedicationOkAgain } from './notifications';

/**
 * Move a medication's "OK again" notification to match its doses now.
 *
 * Its own module, not part of `doseRecording.ts`, because the task store has to
 * call it and `doseRecording.ts` imports the task store. A dose recorded by
 * ticking a task, or taken back by unticking one, moves the next-allowed time
 * exactly as one recorded by hand does; without this the old notice kept firing
 * for a time the new dose had pushed back, and a limit with no hand-recorded
 * dose never got one.
 */
export function syncOkAgainNotification(name: string, now: Date = new Date()): void {
  const { logs, settings } = useMedicationStore.getState();
  const key = medicationKey(name);
  const { limit } = prefsFor(settings, name);
  if (!key) return;
  // Caught rather than left floating: a schedule refused for want of
  // permission is the person's setting, not an error to surface here.
  if (!limit?.notify) {
    cancelMedicationOkAgain(key).catch(() => {});
    return;
  }
  const status = limitStatus(logs, name, limit, now);
  if (status.nextOkAt) scheduleMedicationOkAgain(key, name, status.nextOkAt).catch(() => {});
  else cancelMedicationOkAgain(key).catch(() => {});
}

/**
 * The same for every medication, after a sync: a dose recorded, changed or
 * deleted on another device (or by an agent) moves the time too, and this
 * device's notification would otherwise fire for the old one.
 */
export function syncAllOkAgainNotifications(now: Date = new Date()): void {
  const { initialized, logs, registered, settings } = useMedicationStore.getState();
  // Nothing loaded reads as nothing to notify about, which would cancel them all.
  if (!initialized) return;
  const keys = Object.keys(settings).filter(key => settings[key].limit?.notify);
  for (const key of keys) {
    const name = logs.find(l => medicationKey(l.name) === key)?.name
      ?? registered.find(r => medicationKey(r) === key)
      ?? key;
    syncOkAgainNotification(name, now);
  }
  cancelMedicationOkAgainExcept(new Set(keys)).catch(() => {});
}
