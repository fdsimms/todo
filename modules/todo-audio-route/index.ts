import { requireNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

interface TodoAudioRouteNativeModule {
  headphonesConnected(): boolean;
}

// Same lazy resolve the other bridges here use: requireNativeModule throws
// outright when the module isn't linked (Android, web, Expo Go, or a build
// from before this module existed).
let nativeModule: TodoAudioRouteNativeModule | null = null;
if (Platform.OS === 'ios') {
  try {
    nativeModule = requireNativeModule<TodoAudioRouteNativeModule>('TodoAudioRoute');
  } catch {
    nativeModule = null;
  }
}

/**
 * Whether sound is going to headphones right now: wired, Bluetooth (AirPods
 * included) or USB, and not the phone's speaker or earpiece. False wherever the
 * module isn't linked, so a build without it treats everyone as on the speaker,
 * which is the silent-switch-respecting answer. Reads the route and changes
 * nothing, so it needs no demo-mode gate.
 */
export function headphonesConnected(): boolean {
  if (!nativeModule) return false;
  try {
    return nativeModule.headphonesConnected() === true;
  } catch {
    return false;
  }
}
