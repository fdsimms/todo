import { useEffect } from 'react';
import { useMedicationStore } from '../store/useMedicationStore';
import { useTaskStore } from '../store/useTaskStore';
import { medicationChecklistPlan } from '../utils/medicationChecklistSync';
import { medicationKey, medicationVocabulary } from '../utils/medicationLog';
import { derivedId, spawnSeed } from '../utils/syncIds';
import { taskById } from '../utils/taskRows';
import { openTasksOf } from '../utils/openTasks';

/**
 * Brings every open medicines checklist (a task with `medicationChecklistSeen`,
 * made from a template item with `medicationChecklist`) in step with the
 * medicines you take now. `medicationChecklistPlan` decides what changes.
 *
 * The lines added get a derived id (`spawnSeed.medicationLine`): every device
 * runs this, and a random id would give each one its own copy of the line.
 * Nothing here registers an undo, because nobody tapped anything.
 */
export function syncMedicationChecklists(): void {
  const meds = useMedicationStore.getState();
  // Until the log has loaded nothing looks current, and every line would be removed.
  if (!meds.initialized) return;
  const current = medicationVocabulary(meds.logs, meds.archived, meds.registered);

  const tasks = useTaskStore.getState();
  openTasksOf(tasks.tasks).forEach(task => {
    if (task.parentId || !task.medicationChecklistSeen) return;
    const lines = tasks.subtasksOf(task.id);
    const plan = medicationChecklistPlan(task.medicationChecklistSeen, lines, current);
    if (!plan.changed) return;
    if (plan.removeIds.length > 0) {
      useTaskStore.getState().bulkDeleteTasks(plan.removeIds, { skipGeneratedOptOut: true, registerUndo: false, ignoreUnlockLock: true });
    }
    plan.add.forEach(name => {
      const id = derivedId(spawnSeed.medicationLine(task.id, medicationKey(name)));
      if (!taskById(useTaskStore.getState().tasks, id)) useTaskStore.getState().addSubtask(task.id, name, id);
    });
    useTaskStore.getState().updateTask(task.id, { medicationChecklistSeen: plan.seen }, { skipPostponeCount: true });
  });
}

/**
 * Runs `syncMedicationChecklists` when the app opens and whenever the medicine
 * list changes (a first dose, a medicine added, archived or restored). Call
 * once from the root component.
 */
export function useMedicationChecklistSync(): void {
  useEffect(() => {
    syncMedicationChecklists();
    const unsubscribeMedications = useMedicationStore.subscribe((state, prev) => {
      if (
        state.initialized !== prev.initialized
        || state.logs !== prev.logs
        || state.archived !== prev.archived
        || state.registered !== prev.registered
      ) {
        syncMedicationChecklists();
      }
    });
    // A task synced in from another device, or the store finishing its load.
    const unsubscribeTasks = useTaskStore.subscribe((state, prev) => {
      if (state.initialized && !prev.initialized) syncMedicationChecklists();
    });
    return () => {
      unsubscribeMedications();
      unsubscribeTasks();
    };
  }, []);
}
