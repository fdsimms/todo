import React, { useEffect } from 'react';
import { CREATED_TOAST_VISIBLE_MS, CreatedTaskToast } from './CreatedTaskToast';
import { useFloatBottom } from './Fab';
import { useLingering } from '../hooks/useLingering';
import { resetToLocateTask, resetToProject } from '../navigation/navigationRef';
import { useAddedTaskToastStore } from '../store/useAddedTaskToastStore';
import { useProjectStore } from '../store/useProjectStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useTaskStore } from '../store/useTaskStore';
import { haptics } from '../utils/haptics';
import { explainLockedDelete } from '../utils/lockedDelete';

/**
 * Says where a task went after the tab bar's own add button made it
 * (`BarQuickAddHost`). The screen it was added from has nowhere to show the
 * row, so without this the sheet would close on a page that looks the same.
 * Mounted once at the navigator root, so it outlives a switch of tab.
 */
export function AddedTaskToast() {
  const bottom = useFloatBottom();
  const live = useAddedTaskToastStore(s => s.added);
  const clear = useAddedTaskToastStore(s => s.clear);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  // Still drawn while it drops away after the store clears (useLingering).
  const { value: added, leaving, onLeft } = useLingering(live);
  const projectId = added?.task.projectId ?? null;
  const projectName = useProjectStore(s => s.projects.find(p => p.id === projectId)?.title);

  useEffect(() => {
    if (!live) return;
    const timer = setTimeout(clear, CREATED_TOAST_VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [live, clear]);

  if (!added) return null;
  const { task, destination } = added;

  const goTo = () => {
    clear();
    // Work mode is what is hiding it, so showing it means switching Work mode off.
    if (destination === 'workHidden') useSettingsStore.getState().setWorkMode({ enabled: false });
    if (destination === 'project' && task.projectId) resetToProject(task.projectId, true);
    else resetToLocateTask(task.id);
  };

  const undo = () => {
    clear();
    haptics.tap();
    if (!useTaskStore.getState().deleteTask(task.id)) explainLockedDelete();
  };

  return (
    <CreatedTaskToast
      task={task}
      destination={destination}
      dayResetTime={dayResetTime}
      projectName={projectName}
      bottom={bottom}
      onGoToTask={goTo}
      onUndo={undo}
      onDismiss={clear}
      leaving={leaving}
      onLeft={onLeft}
    />
  );
}
