import { requireNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

interface TodoLinkCoverNativeModule {
  setColor(hex: string): void;
  release(): void;
}

// Same lazy resolve the other bridges here use: requireNativeModule throws when
// the module isn't linked (Android, web, a build from before this module), so
// the exports below stay plain functions that do nothing rather than throwing
// into a caller with no branch for it.
let nativeModule: TodoLinkCoverNativeModule | null = null;
if (Platform.OS === 'ios') {
  try {
    nativeModule = requireNativeModule<TodoLinkCoverNativeModule>('TodoLinkCover');
  } catch {
    nativeModule = null;
  }
}

/**
 * The color of the cover the native side puts over the window when a
 * `dundundun://` link opens the running app (see `TodoLinkCover.swift`): the
 * screen background of the current theme, so the cover reads as the app's own
 * page rather than a flash of white. Until it is called the cover follows the
 * system light or dark appearance.
 */
export function setLinkCoverColor(hex: string): void {
  if (!nativeModule) return;
  try {
    nativeModule.setColor(hex);
  } catch (error) {
    console.warn('[todo-link-cover] native call failed; the link cover keeps its default color', error);
  }
}

/**
 * Takes the cover off once the link's screen is showing. Safe to call with no
 * cover up. The native side also removes it by itself after a backstop, so a
 * link that never reaches this can't leave the app stuck behind it.
 *
 * **No demo-mode gate:** like the privacy shield this shows nothing of its own
 * and writes nothing, it only covers and uncovers the app's own window.
 */
export function releaseLinkCover(): void {
  if (!nativeModule) return;
  try {
    nativeModule.release();
  } catch (error) {
    console.warn('[todo-link-cover] native call failed; the backstop will remove the cover', error);
  }
}
