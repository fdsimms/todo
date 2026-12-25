import { create } from 'zustand';
import type { Task } from '../types';
import type { AddedTaskDestination } from '../utils/createdTaskPlacement';

/** The task just added from a screen that isn't Today, for `AddedTaskToast`. */
export interface AddedTask {
  task: Task;
  destination: AddedTaskDestination;
}

interface AddedTaskToastState {
  added: AddedTask | null;
  announce: (task: Task, destination: AddedTaskDestination) => void;
  clear: () => void;
}

/**
 * A fresh object on each announce, so two tasks in a row restart the toast's
 * timer. Today has its own toast (`CreatedTaskToast`), since it can show the
 * new row instead of naming where it went.
 */
export const useAddedTaskToastStore = create<AddedTaskToastState>(set => ({
  added: null,
  announce: (task, destination) => set({ added: { task, destination } }),
  clear: () => set({ added: null }),
}));
