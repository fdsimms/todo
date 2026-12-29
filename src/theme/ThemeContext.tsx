import React, { createContext, useContext, useDeferredValue, useEffect, useMemo } from 'react';
import { Appearance, useColorScheme } from 'react-native';
import { darkColors, nightColors, lightColors, getShadows, cardColors, headerColors, liftedColors, pageColors, sectionCard, spacing, type Colors, type ThemeMode } from './index';
import { useSettingsStore } from '../store/useSettingsStore';
import { AppFontProvider } from './AppFont';

type Shadows = ReturnType<typeof getShadows>;

interface ThemeContextValue {
  colors: Colors;
  /** The theme's own palette, whatever surface `colors` has been mapped onto. */
  root: Colors;
  isDark: boolean;
  shadows: Shadows;
}

const ThemeContext = createContext<ThemeContextValue>({
  colors: darkColors,
  root: darkColors,
  isDark: true,
  shadows: getShadows(true),
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Deferred so a switch is two renders: the picker's own highlight commits
  // at once (it reads the store directly), and the app-wide re-render that
  // rebuilds every `makeStyles(colors)` follows at low priority instead of
  // holding the tap until it finishes. Only the resolved colors lag behind.
  const themeMode = useDeferredValue(useSettingsStore(s => s.themeMode));
  const systemScheme = useDeferredValue(useColorScheme());

  // The parts of the screen UIKit draws (scrollbars, context menus, tooltips, alerts, the
  // title bar on a Mac) follow the system's appearance, not this setting, so a Dark app on a
  // Light Mac had light scrollbars and menus around it. Told what the app chose; 'system'
  // hands the choice back to the device.
  useEffect(() => {
    Appearance.setColorScheme(themeMode === 'system' ? 'unspecified' : themeMode === 'light' ? 'light' : 'dark');
  }, [themeMode]);

  const isDark =
    themeMode === 'dark' ||
    themeMode === 'darkPurple' ||
    (themeMode === 'system' && systemScheme !== 'light');

  // 'dark' is the Black theme (the stored name predates it, see `ThemeMode`);
  // every other dark resolution, the system's included, is the brand's Dark.
  const resolvedColors =
    !isDark ? lightColors : themeMode === 'dark' ? darkColors : nightColors;

  const value = useMemo<ThemeContextValue>(
    () => ({ colors: resolvedColors, root: resolvedColors, isDark, shadows: getShadows(isDark) }),
    [resolvedColors, isDark]
  );

  return (
    <ThemeContext.Provider value={value}>
      {/* Sits here rather than in App.tsx so anything under the theme is also
          under the font — the two are one "appearance" layer. */}
      <AppFontProvider>{children}</AppFontProvider>
    </ThemeContext.Provider>
  );
}

/**
 * Hands everything under it the header field's colors (`headerColors`), so what a
 * screen puts in its header needs no styling of its own. Styles a screen makes
 * from its own `useColors()` don't pass through here: use `useHeaderColors` for those.
 */
export function HeaderColors({ children }: { children: React.ReactNode }) {
  const theme = useContext(ThemeContext);
  const value = useMemo(() => ({ ...theme, colors: headerColors(theme.colors) }), [theme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

// One palette per theme, so every row on a card shares one `colors` and the styles
// each has memoized on it.
const surfaces = new WeakMap<Colors, { card: Colors; page: Colors }>();
function surfacesOf(root: Colors) {
  let found = surfaces.get(root);
  if (!found) surfaces.set(root, found = { card: cardColors(root), page: pageColors(root) });
  return found;
}

function SurfaceColors({ colors, children }: { colors: Colors; children: React.ReactNode }) {
  const theme = useContext(ThemeContext);
  const value = useMemo(() => ({ ...theme, colors }), [theme, colors]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

/** Hands everything under it the section card's colors (`cardColors`). `SectionCardRow` is what renders it. */
export function CardColors({ children }: { children: React.ReactNode }) {
  return <SurfaceColors colors={surfacesOf(useContext(ThemeContext).root).card}>{children}</SurfaceColors>;
}

// Kept per palette for the same reason as `surfaces`.
const lifted = new WeakMap<Colors, Colors>();

/**
 * The palette for a row that is lifted while its task is open (`liftedColors`), and
 * its own palette otherwise. `LiftedColors` hands the same one to what is under it.
 */
export function useLiftedColors(on: boolean): Colors {
  const { colors, isDark } = useContext(ThemeContext);
  if (!on) return colors;
  let found = lifted.get(colors);
  if (!found) lifted.set(colors, found = liftedColors(colors, isDark));
  return found;
}

/** Stays mounted with `on` false, so opening a row doesn't remount it. */
export function LiftedColors({ on, children }: { on: boolean; children: React.ReactNode }) {
  return <SurfaceColors colors={useLiftedColors(on)}>{children}</SurfaceColors>;
}

/**
 * `cardColors` for a screen or component that styles what it puts inside a
 * `SectionCardRow` itself. Its own `useColors()` is read outside the card, so styles
 * made from it are the page's in the dark themes.
 */
export function useCardColors(): Colors {
  return surfacesOf(useContext(ThemeContext).root).card;
}

/**
 * For what sits on the page between section cards: a chip, a banner (`pageColors`).
 * `on={false}` is the theme's own colors, for a screen that is a card page in only some
 * of its views and whose children shouldn't mount again when that changes.
 */
export function PageColors({ on = true, children }: { on?: boolean; children: React.ReactNode }) {
  const { root } = useContext(ThemeContext);
  return <SurfaceColors colors={on ? surfacesOf(root).page : root}>{children}</SurfaceColors>;
}

/**
 * The side margin of a banner between a screen's header and its list: the section
 * cards' own on a page that has them (`PageColors`), so the edges line up, and the
 * rows' on one that doesn't.
 */
export function useBannerInset(): number {
  const { colors, root } = useContext(ThemeContext);
  return colors === surfacesOf(root).page ? sectionCard.inset : spacing.md;
}

/** Back to the theme's own colors, for a sheet a row on a card raises: it isn't on the card. */
export function RootColors({ children }: { children: React.ReactNode }) {
  return <SurfaceColors colors={useContext(ThemeContext).root}>{children}</SurfaceColors>;
}

/**
 * Hands everything under it a palette of its own, for a screen that is a picture
 * rather than a page and so looks the same in every theme (`PushupCounterSheet`).
 */
export function SceneColors({ colors, children }: { colors: Colors; children: React.ReactNode }) {
  return <SurfaceColors colors={colors}>{children}</SurfaceColors>;
}

/**
 * The header field's palette, for elements a screen makes itself and hands to its
 * header (`DetailHeader`'s `actions` and `leading`), which are built outside
 * `HeaderColors`.
 */
export function useHeaderColors(): Colors {
  const { colors } = useContext(ThemeContext);
  return useMemo(() => headerColors(colors), [colors]);
}

export function useColors(): Colors {
  return useContext(ThemeContext).colors;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
