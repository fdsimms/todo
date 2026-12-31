/**
 * The pieces that let the app start under the iOS 27 SDK, read as text because nothing here compiles
 * the Swift. Each one fails with no error if it's lost: the app opens to a black screen, or background
 * refresh, iCloud pushes, watch taps and Siri stop working while it's closed, or New Task on the app's
 * icon opens the app and does nothing. See "Starting the app under the iOS 27 SDK" in
 * .claude/rules/native.md.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ROOT = join(__dirname, '..', '..');
const read = (...parts: string[]) => readFileSync(join(ROOT, ...parts), 'utf8');

const EXPO = ['node_modules', 'expo', 'ios', 'AppDelegates'];
const QUICK_ACTIONS = ['node_modules', 'expo-quick-actions', 'ios'];

it('opts in to scenes, in a build that compiles the patched packages', () => {
  const { expo } = JSON.parse(read('app.json')) as { expo: { plugins: unknown[] } };
  const plugin = expo.plugins.find(
    (p): p is [string, { ios: Record<string, unknown> }] => Array.isArray(p) && p[0] === 'expo-build-properties'
  );
  // Without a from-source build, Expo's own prebuilt copies are used and the patches do nothing.
  expect(plugin?.[1].ios).toMatchObject({ enableSceneSupport: true, buildReactNativeFromSource: true });
});

it('starts React Native when iOS launches the app with no window', () => {
  expect(read(...EXPO, 'ExpoAppDelegate.swift')).toMatch(
    /asyncAfter\(deadline: \.now\(\) \+ 1\) \{\s*self\.startReactNativeWithoutScene\(/
  );
});

it('keeps that copy of the app when a window connects, rather than starting a second', () => {
  const scene = read(...EXPO, 'ExpoAppSceneDelegate.swift');
  const reuse = scene.indexOf('if let window = provider.window, window.windowScene == nil');
  expect(reuse).toBeGreaterThan(-1);
  expect(reuse).toBeLessThan(scene.indexOf('factory.startReactNative('));
  expect(scene).toContain('window?.windowScene = nil');
});

it('keeps a quick action that starts the app until JS reads it', () => {
  const scene = read(...EXPO, 'ExpoAppSceneDelegate.swift');
  const start = scene.indexOf('factory.startReactNative(');
  expect(scene.lastIndexOf('connectionOptions.shortcutItem')).toBeLessThan(start);
  expect(read(...QUICK_ACTIONS, 'AppDelegate.swift')).toMatch(
    /if !isObservingQuickActions \{\s*initialAction = shortcutItem/
  );
  expect(read(...QUICK_ACTIONS, 'ExpoQuickActionsModule.swift')).toContain('isObservingQuickActions = true');
});
