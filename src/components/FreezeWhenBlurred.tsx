import React, { Activity, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { useNavigation, useNavigationState, useRoute } from '@react-navigation/native';
import { useColors } from '../theme/ThemeContext';
import { font, radius, spacing } from '../theme';
import { dbGetSetting, dbSetSetting } from '../db/database';
import { PresentationLevelContext, subscribePresentation } from '../utils/sheetModal';
import { isTabFocused, shouldFreezeTab, TAB_FREEZE_DELAY_MS } from '../utils/tabFreeze';
import { currentTabName, navigationRef } from '../navigation/navigationRef';

/**
 * Stops a blurred tab from rendering, which `freezeOnBlur` cannot do here.
 *
 * `enableScreens(false)` (App.tsx, a workaround for an iOS 26 crash) sends
 * `@react-navigation/bottom-tabs` down its plain-View branch, which forwards
 * nothing to react-native-screens. Every tab the user has visited therefore
 * stayed mounted and re-rendered on each store write: completing a task on
 * Today re-rendered Stats, Projects, Calendar, Search and the rest, none of
 * them on screen. Turning native screens back on is not the fix, because it
 * makes each tab a view controller and sheets would present from it rather
 * than from the root (docs/arch/app-lock.md, `sheetModal.ts`). This is the
 * JS half of what `freezeOnBlur` does, with no native change.
 *
 * It hides the tab in React's `<Activity mode="hidden">`. A hidden subtree is
 * not unmounted, so state and refs survive, but its effects are torn down
 * (which also drops its store subscriptions) and nothing re-renders it until
 * it is shown again, when it catches up on whatever changed. This replaced a
 * `react-freeze` style Suspense boundary whose child threw a thenable that
 * never resolves: that one could fail to reveal when the thaw landed in the
 * same batch as the navigation that focused the tab (a widget or link tap),
 * leaving the focused tab blank until another tab switch. A retry nudge after
 * the thaw did not cure it. Showing an Activity is an ordinary update with no
 * suspended state to get stuck in.
 *
 * The rule for when to freeze is `shouldFreezeTab`, and how long it waits is
 * `TAB_FREEZE_DELAY_MS`.
 *
 * **A frozen tab runs no effects**, so work the app needs while another tab is
 * focused cannot live in a screen. Everything audited when this was added
 * already sits in an app-level hook, or is reached by a navigation that focuses
 * the screen first (every widget, deep-link and notification handoff ends in a
 * `resetTo*`). The one that did not was the focus session's reconcile, now
 * `useFocusPlanReconcile` in App.tsx.
 */
function subscribeContainerState(onChange: () => void): () => void {
  return navigationRef.addListener('state', onChange);
}

// One wrapper per screen for the life of the app. The navigator takes a screen's
// identity as its component, so a wrapper built on each render would remount it.
const wrapped = new WeakMap<React.ComponentType<any>, React.ComponentType<any>>();

/** Wraps a tab screen so it stops rendering while another tab is focused. */
export function freezeWhenBlurred<P extends object>(Screen: React.ComponentType<P>): React.ComponentType<P> {
  const existing = wrapped.get(Screen);
  if (existing) return existing as React.ComponentType<P>;

  // The navigator renders every tab's screen element afresh each time it
  // renders (any navigation, every tab switch), with a new props object
  // holding the same `navigation` and `route`. Memoized on those, a tab's
  // screen re-renders when what it was given changes rather than whenever
  // the navigator does: on a switch that was the tab being left, re-rendering
  // in full while the destination was trying to draw, and every frozen tab
  // queued for a hidden re-render behind it.
  const MemoScreen = React.memo(Screen) as unknown as React.ComponentType<P>;

  function FreezeWhenBlurred(props: P) {
    const route = useRoute();
    // The tab navigator's own state, not `useIsFocused`: that one is false for
    // a tab while a detail screen is pushed over it, and the native push needs
    // the tab underneath to stay drawn.
    const navigatorFocused = useNavigationState(state => state.routes[state.index]?.key === route.key);
    // The container's answer, which a jump from outside the tab bar can't leave
    // stale (see `isTabFocused`).
    const containerTab = useSyncExternalStore(subscribeContainerState, currentTabName);
    const focused = isTabFocused({ routeName: route.name, containerTab, navigatorFocused });
    // A tab can come back from the background still holding the answer it had
    // before (a 'state' event missed while suspended), which reads as blurred and
    // freezes the tab on screen until another tab switch re-reads it. Rendering
    // again on foreground re-reads both answers; the screen itself is memoized.
    const [, refocus] = useState(0);
    useEffect(() => {
      const sub = AppState.addEventListener('change', next => {
        if (next === 'active') refocus(n => n + 1);
      });
      return () => sub.remove();
    }, []);
    const level = useContext(PresentationLevelContext);
    const sheetPresented = useSyncExternalStore(
      useCallback((onChange: () => void) => subscribePresentation(level, onChange), [level]),
      () => level.presented.size > 0,
    );
    // Freezing waits out `TAB_FREEZE_DELAY_MS`; thawing does not, because
    // `wantFrozen && settled` is false in the very render that focused the tab.
    // `settled` is also what tells the rule the tab is already frozen, so a
    // sheet opening elsewhere (the side menu) leaves it frozen.
    const [settled, setSettled] = useState(false);
    const wantFrozen = shouldFreezeTab({ focused, sheetPresented, frozen: settled });
    useEffect(() => {
      if (!wantFrozen) {
        setSettled(false);
        return;
      }
      if (settled) return;
      const timer = setTimeout(() => setSettled(true), TAB_FREEZE_DELAY_MS);
      return () => clearTimeout(timer);
    }, [wantFrozen, settled]);
    // A screen that ignores this wrapper re-rendering (a sheet opening
    // somewhere flips `sheetPresented`), since its props haven't changed.
    const screen = <MemoScreen {...props} />;
    const mode = wantFrozen && settled ? 'hidden' : 'visible';

    // ==== TEMPORARY blank-tab diagnostic ====
    // A focused tab sometimes comes up blank (only the tab bar drawn) until
    // another tab switch, under both the Suspense freeze and this Activity one,
    // and a readout drawn inside the tab didn't show either. So each wrapper
    // reports what it last rendered to `tabDiag`, and `BlankTabDiagnostic`
    // draws it from the app root, outside every tab. Two boxes are measured:
    // `outer` is the wrapper's own container (outside the Activity), `inner`
    // the screen inside it. Remove all of it once the cause is known.
    const navigation = useNavigation();
    const [outer, setOuter] = useState('?');
    const [inner, setInner] = useState('?');
    // Everything below is a no-op unless the readout is on (Settings › About):
    // every tab's wrapper renders on each tab switch, and reporting from all of
    // them cost a state write per wrapper at the moment the destination draws.
    // Subscribed rather than read once: a wrapper that rendered before the
    // switch went on otherwise never reports, and the readout then says
    // NO REPORT for a tab that is fine.
    const diagOn = useTabDiagEnabled();
    const onOuterLayout = useCallback((e: LayoutChangeEvent) => {
      if (diagOn) setOuter(sizeOf(e));
    }, [diagOn]);
    const onInnerLayout = useCallback((e: LayoutChangeEvent) => {
      if (diagOn) setInner(sizeOf(e));
    }, [diagOn]);
    // How long the render that focused this tab took to commit: the cost of a
    // switch to it (a thaw, or the first mount). Started in the render that
    // first sees `focused`, read in the effect after that commit.
    const wasFocused = useRef(false);
    const thawStart = useRef<number | null>(null);
    const lastThawMs = useRef<number | null>(null);
    if (diagOn && focused && !wasFocused.current) thawStart.current = performance.now();
    wasFocused.current = focused;
    const modeSince = useRef({ mode, at: Date.now() });
    if (modeSince.current.mode !== mode) modeSince.current = { mode, at: Date.now() };
    const renders = useRef(0);
    renders.current += 1;
    useEffect(() => {
      if (!diagOn) return;
      if (thawStart.current !== null) {
        lastThawMs.current = Math.round(performance.now() - thawStart.current);
        thawStart.current = null;
      }
      reportTabDiag(route.name, {
        focused,
        container: containerTab ?? '?',
        navFocused: navigation.isFocused(),
        sheet: sheetPresented,
        want: wantFrozen,
        settled,
        mode,
        modeAt: modeSince.current.at,
        outer,
        inner,
        renders: renders.current,
        committedAt: Date.now(),
        thawMs: lastThawMs.current,
      });
    });
    useEffect(() => {
      tabDiagMounts.set(route.name, (tabDiagMounts.get(route.name) ?? 0) + 1);
      return () => {
        tabDiag.delete(route.name);
      };
    }, [route.name]);

    return (
      <View style={diagStyles.box} collapsable={false} onLayout={onOuterLayout}>
        <Activity mode={mode}>
          <View style={diagStyles.box} collapsable={false} onLayout={onInnerLayout}>
            {screen}
          </View>
        </Activity>
      </View>
    );
  }
  FreezeWhenBlurred.displayName = `FreezeWhenBlurred(${Screen.displayName ?? Screen.name ?? 'Screen'})`;

  wrapped.set(Screen, FreezeWhenBlurred);
  return FreezeWhenBlurred;
}

// ==== TEMPORARY blank-tab diagnostic: the shared record and its readout ====

type TabDiagEntry = {
  focused: boolean;
  /** The container's focused tab, which wins over the navigator's when it has one. */
  container: string;
  navFocused: boolean;
  sheet: boolean;
  want: boolean;
  settled: boolean;
  mode: string;
  modeAt: number;
  outer: string;
  inner: string;
  renders: number;
  committedAt: number;
  /** Focus render to commit, last time this tab was switched to. */
  thawMs: number | null;
};

const tabDiag = new Map<string, TabDiagEntry>();
const tabDiagMounts = new Map<string, number>();
const tabDiagListeners = new Set<() => void>();

// Off unless switched on in Settings › About. Device-local: the key is not on
// the sync allowlist, so turning it on for one phone doesn't turn it on for both.
const TAB_DIAG_KEY = 'tabDiagEnabled';
let tabDiagEnabled: boolean | null = null;

export function isTabDiagEnabled(): boolean {
  if (tabDiagEnabled === null) tabDiagEnabled = dbGetSetting(TAB_DIAG_KEY) === 'true';
  return tabDiagEnabled;
}

export function setTabDiagEnabled(on: boolean) {
  dbSetSetting(TAB_DIAG_KEY, on ? 'true' : 'false');
  tabDiagEnabled = on;
  notifyTabDiag();
}

/**
 * Re-renders the caller when the switch changes, and only then. Every tab's
 * wrapper calls this and reports after each of its own renders, so a report that
 * re-rendered subscribers would loop without end. The readout picks up new
 * reports on its own one-second tick.
 */
export function useTabDiagEnabled(): boolean {
  const [, tick] = useState(0);
  useEffect(() => {
    const listener = () => tick(n => n + 1);
    tabDiagListeners.add(listener);
    return () => {
      tabDiagListeners.delete(listener);
    };
  }, []);
  return isTabDiagEnabled();
}

function notifyTabDiag() {
  tabDiagListeners.forEach(l => l());
}

// The morning check-in's last two effect runs, for working out why it opened
// when it did. Held in memory only, so a restart clears it.
let morningCheckInDiag: { lastRun: string; lastOpen: string | null } = { lastRun: 'none yet', lastOpen: null };

/** Records one run of Today's morning check-in effect. A no-op unless the readout is on. */
export function reportMorningCheckIn(run: { opened: boolean; storedKey: string | null; todayKey: string; titles: string[] }) {
  if (!isTabDiagEnabled()) return;
  const at = new Date().toTimeString().slice(0, 5);
  const text =
    `${at} ${run.opened ? 'OPENED' : 'skipped'} stored=${run.storedKey ?? 'null'} today=${run.todayKey} ` +
    `cands=${run.titles.length}${run.titles.length ? ` (${run.titles.slice(0, 5).join(', ')})` : ''}`;
  morningCheckInDiag = { lastRun: text, lastOpen: run.opened ? text : morningCheckInDiag.lastOpen };
}

function reportTabDiag(name: string, entry: TabDiagEntry) {
  tabDiag.set(name, entry);
}

function sizeOf(e: LayoutChangeEvent): string {
  const { width, height } = e.nativeEvent.layout;
  return `${Math.round(width)}x${Math.round(height)}`;
}

const flag = (b: boolean) => (b ? 1 : 0);
const ago = (at: number) => `${Math.round((Date.now() - at) / 1000)}s`;

/**
 * TEMPORARY. Draws the focused tab's last report from the app root, outside
 * every tab, so it shows even when the tab itself draws nothing. `tab` is the
 * tab navigator's focused route read off the navigation ref, independent of
 * what the wrapper thinks.
 */
export function BlankTabDiagnostic({ currentTab }: { currentTab: () => string | undefined }) {
  const enabled = useTabDiagEnabled();
  if (!enabled) return null;
  return <BlankTabReadout currentTab={currentTab} />;
}

function BlankTabReadout({ currentTab }: { currentTab: () => string | undefined }) {
  const colors = useColors();
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick(n => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  const tab = currentTab();
  const entry = tab ? tabDiag.get(tab) : undefined;
  const others = [...tabDiag.entries()]
    .filter(([name, e]) => name !== tab && (e.focused || e.mode === 'visible'))
    .map(([name, e]) => `${name}(f=${flag(e.focused)} ${e.mode})`)
    .join(' ');
  const text = !tab
    ? 'tab=?'
    : !entry
      ? `tab=${tab} NO REPORT mounts=${tabDiagMounts.get(tab) ?? 0}`
      : `tab=${tab} focused=${flag(entry.focused)} container=${entry.container} nav=${flag(entry.navFocused)} sheet=${flag(entry.sheet)} ` +
        `want=${flag(entry.want)} settled=${flag(entry.settled)} mode=${entry.mode} ${ago(entry.modeAt)} ` +
        `outer=${entry.outer} inner=${entry.inner} renders=${entry.renders} ` +
        `mounts=${tabDiagMounts.get(tab) ?? 0} commit=${ago(entry.committedAt)} thaw=${entry.thawMs ?? '?'}ms` +
        (others ? ` | also ${others}` : '');
  return (
    <View pointerEvents="none" style={diagStyles.readoutWrap}>
      <Text style={[diagStyles.readout, { color: colors.textSecondary, backgroundColor: colors.bgSecondary }]}>
        {text}
      </Text>
      <Text style={[diagStyles.readout, { color: colors.textSecondary, backgroundColor: colors.bgSecondary }]}>
        {`check-in last run: ${morningCheckInDiag.lastRun}\ncheck-in last opened: ${morningCheckInDiag.lastOpen ?? 'never this session'}`}
      </Text>
    </View>
  );
}

const diagStyles = StyleSheet.create({
  box: { flex: 1 },
  readoutWrap: { position: 'absolute', top: '45%', left: spacing.md, right: spacing.md, alignItems: 'center' },
  readout: {
    fontSize: font.xxs,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    borderRadius: radius.sm,
    overflow: 'hidden',
    opacity: 0.85,
  },
});
