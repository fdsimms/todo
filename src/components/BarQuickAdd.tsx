import React from 'react';
import { createStore, useStore } from 'zustand';
import {
  EDITOR_CLOSED,
  EditorSheetHost,
  QUICK_ADD_CLOSED,
  QuickAddSheetHost,
  type EditorSheetState,
  type QuickAddSheetState,
} from './SheetHosts';
import type { TaskDraft } from './TaskEditor';
import type { Task } from '../types';
import { useAddedTaskToastStore } from '../store/useAddedTaskToastStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { runAfterTransition } from '../utils/afterPaint';
import { addedTaskDestination } from '../utils/taskHome';

const quickAddStore = createStore<QuickAddSheetState>(() => QUICK_ADD_CLOSED);
const editorStore = createStore<EditorSheetState>(() => EDITOR_CLOSED);
const mountedStore = createStore<{ mounted: boolean }>(() => ({ mounted: false }));

/** Opens quick add over whatever screen is showing, for the tab bar's own add button (`AppTabBar`). */
export function openBarQuickAdd() {
  mountedStore.setState({ mounted: true });
  quickAddStore.setState({ ...QUICK_ADD_CLOSED, visible: true });
}

/**
 * Builds the two sheets ahead of the first tap, once a screen showing the bar's
 * button has settled. Not at launch: Today is building the same pair then, and
 * someone who never visits such a screen never needs these. The wait also skips
 * the one frame in which a screen with a button of its own hasn't said so yet.
 */
export function warmBarQuickAdd(): () => void {
  return runAfterTransition(() => mountedStore.setState({ mounted: true })).cancel;
}

// Closed by flag alone, so the sheet keeps what it is drawing while it fades.
const closeQuickAdd = () => quickAddStore.setState({ visible: false });
const closeEditor = () => editorStore.setState({ visible: false });

const openFull = (draft: TaskDraft) => {
  closeQuickAdd();
  editorStore.setState({ visible: true, task: null, draft });
};

const announce = (task: Task) => {
  useAddedTaskToastStore.getState().announce(task, addedTaskDestination(task, useSettingsStore.getState().workMode));
};

/**
 * Quick add for the screens with nothing of their own to add. Mounted once
 * inside the navigation container (its sheets read a navigation object), so
 * the screen underneath stays where it is. No `context`, so a new task goes
 * where Settings says new tasks go.
 */
export function BarQuickAddHost() {
  const mounted = useStore(mountedStore, s => s.mounted);
  if (!mounted) return null;
  return (
    <>
      <QuickAddSheetHost store={quickAddStore} onClose={closeQuickAdd} onOpenFull={openFull} onCreated={announce} />
      <EditorSheetHost store={editorStore} onClose={closeEditor} />
    </>
  );
}
