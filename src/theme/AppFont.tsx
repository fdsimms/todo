import React, { createContext, useContext, useEffect, useReducer, useState, useSyncExternalStore } from 'react';
import { Animated, StyleSheet, Text, useWindowDimensions, type TextStyle } from 'react-native';
import * as Font from 'expo-font';
import { useSettingsStore } from '../store/useSettingsStore';
import { BRAND_HEAVY_FAMILY, resolveFontFace, type AppFont } from './fonts';
import { textScale } from './index';
import {
  flaggableText,
  getFlagModeVersion,
  isFlagMode,
  isTextFlagged,
  requestCapture,
  subscribeFlagMode,
} from '../utils/copyFlagMode';
import { scaleTextStyle, sizeForCap } from '../utils/textSize';
import { BRAND_FONT_ASSETS, FONT_ASSETS, ICON_FONT_ASSETS, PREVIEW_FONT_ASSETS } from './fontAssets';

/**
 * The font every `Text` should render in, or `'system'` for the platform font.
 *
 * A context rather than a module variable because it has to re-render the app
 * when it changes: a module variable would change nothing until each component
 * happened to re-render, and re-mounting the tree to pick it up would drop
 * navigation state — you'd get bounced out of Settings the moment you tapped a
 * font.
 */
const AppFontContext = createContext<AppFont>('system');

/**
 * The app's own text size (`textSize.ts`), a context for the reason the font is:
 * every `Text` has to re-render when it changes. 1 is the default and costs a
 * `Text` nothing; any other value makes each one flatten its style once.
 */
const TextSizeContext = createContext<number>(1);

/**
 * Faces registered with `Font.loadAsync` so far. Module scope, not state,
 * because font registration is global to the process: once a face is loaded it
 * stays loaded for every provider and every screen, and re-loading it on a
 * remount would flash the app back to the system font for no reason.
 */
const loadedFonts = new Set<AppFont>(['system']);

type AppFontProps = { style?: unknown; [key: string]: unknown };

const PATCHED_COMPONENTS = ['Text', 'TextInput'] as const;

let patched = false;

/**
 * TEMPORARY dev tooling (see `CopyFlag`, `src/utils/copyFlagMode.ts`). While
 * flag mode is on, a `Text` gets a long-press that captures its string, and one
 * whose string already has an open flag is underlined. Off, it returns the
 * props untouched and attaches no responder, so taps and parent long-presses
 * behave exactly as before.
 */
function withCopyFlagging(props: AppFontProps): AppFontProps {
  useSyncExternalStore(subscribeFlagMode, getFlagModeVersion);
  if (!isFlagMode()) return props;
  const text = flaggableText(props.children);
  if (!text) return props;
  const theirs = props.onLongPress as ((e: unknown) => void) | undefined;
  return {
    ...props,
    onLongPress: (e: unknown) => {
      theirs?.(e);
      requestCapture(text);
    },
    style: isTextFlagged(text) ? [props.style, { textDecorationLine: 'underline' }] : props.style,
  };
}

/**
 * `props` drawn at the app's text size (`sizeForCap` has the arithmetic): its
 * `fontSize` and `lineHeight` scaled, and the cap it already carries adjusted so
 * the system's size and the app's stay under it together. A text that names no
 * `fontSize` is left alone, since a nested `Text` inherits its parent's size and
 * giving it one would break that; one with `allowFontScaling={false}` is a size
 * somebody pinned on purpose.
 */
function withAppTextSize(props: AppFontProps, appTextSize: number): AppFontProps {
  if (props.allowFontScaling === false) return props;
  const flat = StyleSheet.flatten(props.style as TextStyle) ?? {};
  if (typeof flat.fontSize !== 'number') return props;
  const cap = typeof props.maxFontSizeMultiplier === 'number' ? props.maxFontSizeMultiplier : textScale.max;
  const { fontSizeScale, maxFontSizeMultiplier } = sizeForCap(appTextSize, cap);
  if (fontSizeScale === 1) return props;
  return {
    ...props,
    maxFontSizeMultiplier,
    style: [props.style, scaleTextStyle(flat, fontSizeScale)],
  };
}

/**
 * Replace `Text` and `TextInput` on the `react-native` module object with
 * wrappers that render in the selected font.
 *
 * Patching the module is what makes this setting a self-contained change rather
 * than a diff across all 82 files that import from `react-native`, and it keeps
 * working for files added later — nothing has to remember to use an `AppText`.
 * It works because Babel compiles `import { Text } from 'react-native'` to a
 * *member access* (`_reactNative.Text`) evaluated at render time, not to a
 * binding captured at import: redefining the property here reaches every call
 * site, including ones inside `@react-navigation`, whatever order the modules
 * loaded in. The one thing that would break it is code doing
 * `const { Text } = require('react-native')` at module scope, which captures the
 * value early — the app has none, and ESM imports can't do it.
 */
function applyFontPatch() {
  if (patched) return;
  patched = true;

  // Deliberately `require`, not `import * as RN`: Babel's namespace interop
  // copies a CommonJS module's properties into a fresh object, so we'd patch a
  // copy nothing renders from (and touching every getter would eagerly load all
  // of React Native on the way).
  const RN = require('react-native') as Record<string, React.ComponentType<AppFontProps>>;

  for (const name of PATCHED_COMPONENTS) {
    const Base = RN[name];
    if (!Base) continue;

    const isText = name === 'Text';
    const WithAppFont = (rendered: AppFontProps) => {
      const fontId = useContext(AppFontContext);
      // TEMPORARY dev tooling (see CopyFlag): flag copy mode. `isText` is fixed
      // per wrapper, so the hook order never changes.
      const incoming = isText ? withCopyFlagging(rendered) : rendered;
      // The Dynamic Type cap (see textScale), set here so every Text and
      // TextInput in the app gets it, react-navigation's included. Ahead of the
      // spread, so a call site that names its own cap (a badge) keeps it.
      let props: AppFontProps = { maxFontSizeMultiplier: textScale.max, ...incoming };
      const appTextSize = useContext(TextSizeContext);
      if (appTextSize !== 1) props = withAppTextSize(props, appTextSize);
      // Nobody picked a font (or it hasn't loaded yet): pass straight through,
      // so the default costs no flatten and no extra style array per text node.
      if (fontId === 'system') return <Base {...props} />;

      const flat = StyleSheet.flatten(props.style as TextStyle) ?? {};

      // Any opinion about the family wins and is left completely alone.
      // Load-bearing for @expo/vector-icons, which draws its glyphs through this
      // same `Text` with the icon font named in `style` — override that and
      // every icon in the app turns into a letter.
      //
      // `in` rather than a truthiness check because `fontFamily: undefined` is
      // itself an opinion — it means "the platform font", the only way to say
      // that, and it's how the picker's System row previews the real default
      // instead of whichever font is currently selected. Style flattening keeps
      // the key when the value is undefined, which is what makes it expressible.
      // The brand face is the one that gives way: a stylesheet that names it
      // (`sectionHead`) means "the display face", and a picked font is that.
      const brand = flat.fontFamily === BRAND_HEAVY_FAMILY;
      if ('fontFamily' in flat && !brand) return <Base {...props} />;

      const fontFamily = resolveFontFace(fontId, brand ? '700' : flat.fontWeight);
      if (!fontFamily) return <Base {...props} />;

      // fontWeight is cleared because the face already *is* the weight. Left in,
      // iOS would look for a heavier member of a one-face family and synthesise
      // a smeared fake-bold on top of an already-semibold face.
      return <Base {...props} style={[props.style, { fontFamily, fontWeight: undefined }]} />;
    };

    // Statics live on these exports and callers read them off the module —
    // `TextInput.State` is the one that exists today.
    Object.assign(WithAppFont, Base);
    WithAppFont.displayName = `AppFont(${name})`;

    Object.defineProperty(RN, name, {
      configurable: true,
      enumerable: true,
      get: () => WithAppFont,
    });
  }
}

// Runs on import — ThemeContext imports this module, and App.tsx imports
// ThemeContext, so the swap is in place well before the first render.
applyFontPatch();

/**
 * `Animated.Text`, in the selected font. Use this, never `Animated.Text`.
 *
 * `Animated.Text` is built from the original `Text` when `react-native` first
 * loads, so the swap above never reaches it: it renders in the system font
 * while a plain `Text` beside it renders in the chosen one. A rolling digit
 * showed that as a different typeface until the roll ended and the plain
 * `Text` took over. Wrapping `Text` here, after the patch, picks up the font
 * and the Dynamic Type cap. `noRawAnimatedText.test.ts` fails the build on the
 * raw one.
 */
export const AnimatedText = Animated.createAnimatedComponent(Text);

/**
 * Loads a font's faces before the app renders its first frame, so the tree
 * mounts already knowing the right family instead of painting the system
 * font and swapping to it a few frames later. Meant to be awaited before
 * `AppFontProvider` mounts (see `App.tsx`); it shares `loadedFonts` with the
 * provider's own effect, so a font loaded here is simply already-loaded by
 * the time that effect runs and never re-fetches it.
 */
export async function preloadAppFont(id: AppFont): Promise<void> {
  if (id === 'system' || loadedFonts.has(id)) return;

  try {
    await Font.loadAsync(FONT_ASSETS[id]);
    loadedFonts.add(id);
  } catch (e) {
    // Stay on the system font — AppFontProvider's own effect will retry and
    // hit the same warning path if this also fails there.
    console.warn(`Could not preload the ${id} font`, e);
  }
}

/** Whether `BRAND_FONT_ASSETS` registered. Module scope for the reason `loadedFonts` is. */
let brandFontsLoaded = false;

/**
 * Loads the brand's display faces before the first frame, alongside
 * `preloadAppFont` in `App.tsx`. A failure leaves titles on the system font,
 * which is what `useBrandFace` returns until this has succeeded.
 */
export async function preloadBrandFonts(): Promise<void> {
  if (brandFontsLoaded) return;
  try {
    await Font.loadAsync(BRAND_FONT_ASSETS);
    brandFontsLoaded = true;
  } catch (e) {
    console.warn('Could not preload the brand font', e);
  }
}

/** Loads the app's own icons (`BeatIcon`) before the first frame, beside the fonts above. */
export async function preloadIconFont(): Promise<void> {
  try {
    await Font.loadAsync(ICON_FONT_ASSETS);
  } catch (e) {
    console.warn('Could not preload the icon font', e);
  }
}

// `fontWeight: undefined` for the reason the patched Text clears it: the face
// already is the weight, and naming one makes iOS look for a heavier member of
// a one-face family and synthesise it.
const BRAND_FACES = {
  bold: { fontFamily: 'BricolageGrotesque_700Bold', fontWeight: undefined },
  heavy: { fontFamily: BRAND_HEAVY_FAMILY, fontWeight: undefined },
} satisfies Record<string, TextStyle>;

/**
 * The brand's display face for a title, to put after the title's own style:
 * `heavy` for a screen's large title, `bold` for an empty state's.
 *
 * Only while the font picker is on its default. Someone who picked a typeface
 * gets it on titles too, because the brand face over their pick reads as two
 * fonts fighting; and with the picker on a font the patched Text would let this
 * family win anyway, since "any opinion about the family" does. Null until the
 * faces have loaded, so a failed load is the system font rather than a family
 * that doesn't exist.
 */
export function useBrandFace(weight: keyof typeof BRAND_FACES): TextStyle | null {
  const appFont = useContext(AppFontContext);
  return appFont === 'system' && brandFontsLoaded ? BRAND_FACES[weight] : null;
}

/**
 * The typeface and text size app text is drawn at, as one string: what a cached
 * text measurement has to be filed under, since a change to either one wraps
 * the same words differently.
 */
export function useTextFace(): string {
  const appFont = useContext(AppFontContext);
  const appTextSize = useContext(TextSizeContext);
  const { fontScale } = useWindowDimensions();
  return `${appFont}:${appTextSize}:${fontScale}`;
}

export function AppFontProvider({ children }: { children: React.ReactNode }) {
  const appFont = useSettingsStore(s => s.appFont);
  const [, onFontLoaded] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (appFont === 'system' || loadedFonts.has(appFont)) return;

    let cancelled = false;
    Font.loadAsync(FONT_ASSETS[appFont])
      .then(() => {
        loadedFonts.add(appFont);
        if (!cancelled) onFontLoaded();
      })
      .catch((e: unknown) => {
        // Stay on the system font rather than naming a family that never
        // registered, which renders as the platform font anyway but logs on
        // every single text node.
        console.warn(`Could not load the ${appFont} font`, e);
      });

    return () => { cancelled = true; };
  }, [appFont]);

  // Until the faces are registered, `fontFamily: 'Nunito_400Regular'` names
  // nothing — so hold on the system font for the frame or two it takes rather
  // than rendering against a family that doesn't exist yet.
  const active = loadedFonts.has(appFont) ? appFont : 'system';

  const textSize = useSettingsStore(s => s.textSize);

  return (
    <AppFontContext.Provider value={active}>
      <TextSizeContext.Provider value={textSize}>{children}</TextSizeContext.Provider>
    </AppFontContext.Provider>
  );
}

/**
 * Loads the regular face of every bundled font, so the picker can show each
 * option in its own typeface instead of previewing four of them in SF Pro.
 * Only the weight the preview needs — picking a font still loads its other three.
 */
export function useFontPreviewsLoaded(): boolean {
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Font.loadAsync(PREVIEW_FONT_ASSETS)
      .then(() => { if (!cancelled) setLoaded(true); })
      .catch(() => { /* previews fall back to the system font; the setting still works */ });

    return () => { cancelled = true; };
  }, []);

  return loaded;
}
