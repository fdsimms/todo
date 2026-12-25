import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { NavigationContext, NavigationRouteContext } from '@react-navigation/native';
import { BottomTabBarHeightContext } from '@react-navigation/bottom-tabs';
import { Animated, PanResponder, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { PressableScale } from './PressableScale';
import { SheetScrim } from './SheetScrim';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, animation, border, interaction, floatingEdge, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { fabHomeState, type FabHomeState } from '../utils/fabDrop';
import { useSettingsStore, type FabHand } from '../store/useSettingsStore';
import { useFabPresenceStore } from '../store/useFabPresenceStore';
import { useFabDockStore } from '../store/useFabDockStore';
import { useFrameWidth } from '../hooks/useFrameWidth';
import { useBottomBarHeight } from '../hooks/useBottomBarHeight';
import { TAB_BAR_HEIGHT, tabBarInsetFor } from '../utils/frameWidth';
import { PresentationLevelContext, ROOT_PRESENTATION_LEVEL } from '../utils/sheetModal';
import { fabMenuAnchorFor, type FabMenuAnchor } from '../utils/fabAnchor';

export type { FabMenuAnchor };

/** Side of the standard list-screen add button. */
export const FAB_SIZE = 54;

/** How far the button hangs below the tab bar's own band, into the home indicator's inset. */
export const FAB_BAR_DROP = 7;

/** The end of the tab bar the button sits in: the button, the page margin outside it and a gap before the tabs. */
export const FAB_DOCK_WIDTH = spacing.md + FAB_SIZE + spacing.sm;

/** Where the button rests above the bottom edge while the sidebar replaces the tab bar. */
export const FAB_SIDEBAR_OFFSET = spacing.lg;

/** How far above the tab bar's band a floating thing rests. */
const FLOAT_GAP = 10;

/**
 * Distance from the bottom of the screen to the add button.
 *
 * On a phone it sits in the end of the tab bar, and in the same place on a
 * pushed page that has no bar, so it is under the thumb in one place app-wide.
 * With the sidebar there is no bar and no thumb, and it floats in the corner.
 *
 * `Fab` and `FabMenu` read this themselves and take no `bottom` prop, so a
 * screen can't place its button anywhere else. The padding that clears a list's
 * last row on a page with no bar reads it too. Anything that floats beside or
 * above the button is `useFloatBottom`.
 */
export function useFabBottom(): number {
  const inset = useSafeAreaInsets().bottom;
  const { sidebar } = useFrameWidth();
  return sidebar > 0 ? inset + FAB_SIDEBAR_OFFSET : tabBarInsetFor(inset) - FAB_BAR_DROP;
}

/**
 * Where something that floats over a list rests (a scroll-to-top button, a
 * toast, the undo bar): above the tab bar, and so above the add button in it. The
 * same figure on a pushed page with no bar, where the button is just as tall.
 * With the sidebar it is level with the button's bottom edge.
 */
export function useFloatBottom(): number {
  const inset = useSafeAreaInsets().bottom;
  const barHeight = useBottomBarHeight();
  return inset + (barHeight > 0 ? barHeight + FLOAT_GAP : FAB_SIDEBAR_OFFSET);
}

/**
 * What a tab screen's list leaves under its last row, on top of the tab bar's
 * height: room for the button where it floats over the list, and just a gap
 * where it is in the bar.
 */
export function useFabClearance(): number {
  const { sidebar } = useFrameWidth();
  return sidebar > 0 ? FAB_SIZE + spacing.xl : spacing.xl;
}

/**
 * Whether the app-wide floating bars share the add button's row, and so have to
 * stop short of its corner: only where it floats. In the tab bar it is below them.
 */
export function useFabBesideBars(): boolean {
  const { sidebar } = useFrameWidth();
  const shown = useFabPresenceStore(s => s.count > 0);
  return sidebar > 0 && shown;
}

const FAB_BAR_GAP = 9;

/** The widest the label naming a drag's drop target gets. */
const DRAG_LABEL_MAX_WIDTH = 220;

/**
 * Where a short-lived bar (undo, a toast) rests, as `BannerBar`'s `bottom` and
 * `edges`: above the tab bar and across the screen on a phone. With the sidebar,
 * level with the floating button and `FAB_BAR_GAP` short of it, on the side of it
 * that faces into the screen.
 */
export function useBesideFab(): { bottom: number; edges: { left: number; right: number; alignItems: 'flex-start' | 'flex-end' } } {
  const bottom = useFloatBottom();
  const { sidebar } = useFrameWidth();
  const hand = useSettingsStore(s => s.fabHand);
  const clear = sidebar > 0 ? spacing.lg + FAB_SIZE + FAB_BAR_GAP : spacing.md;
  return {
    bottom,
    edges: hand === 'left'
      ? { left: clear, right: spacing.md, alignItems: 'flex-start' }
      : { left: spacing.md, right: clear, alignItems: 'flex-end' },
  };
}

/**
 * Turns the button into a thing you can also pull into the list behind it,
 * rather than only tap. The button reports where it is and where it was let
 * go; what a given position *means* is entirely the screen's business.
 */
export interface FabDragHandlers {
  onStart: () => void;
  /**
   * `home` — where the button is relative to the corner it started in, so a
   * release back on that corner can mean "forget it". Reported alongside the
   * position rather than instead of it so the caller keeps one code path: it
   * still resolves a drop, it just resolves that one to a cancel.
   */
  /** `pageX` is for a list with columns (Today's board), where the row meant is the one under the button. */
  onMove: (pageY: number, home: FabHomeState, pageX: number) => void;
  onEnd: (pageY: number, home: FabHomeState, pageX: number) => void;
  /** Touch lost, app switched — the drag never happened. */
  onCancel: () => void;
}

/** How far the well behind the dragged button extends past the button itself. */
export const WELL_PADDING = 8;

/** The button's corner, in proportion at any size: 18 at the standard one. */
const fabRadius = (size: number) => Math.round(size / 3);

/**
 * The button's face, as one definition, so its two call sites can't drift. It is
 * a rounded square, like the checkbox it adds one of.
 */
export function fabFace(colors: Colors, size: number) {
  return {
    width: size,
    height: size,
    borderRadius: fabRadius(size),
    borderCurve: 'continuous' as const,
    backgroundColor: colors.accentFill,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
}

/** Recolors the button for the moment a release would cancel. */
export function fabCancelFace(colors: Colors) {
  return { backgroundColor: colors.redFill };
}

/** Glyph size for a given button size: 54 and 48 are the screen tiers, 36 the in-card one. */
export function fabGlyphSize(size: number): number {
  if (size >= FAB_SIZE) return 30;
  return size >= 48 ? 24 : 20;
}

/**
 * The corner the button rests in, read from settings here so no caller has to
 * know about it — by the resting button, by the menu that opens off it, and by
 * FabMenu to place that menu's anchor. Everything handed lives in
 * `makeStyles` — mirroring the button is four declarations, because the drag it
 * supports is measured vertically and radially and so is already hand-blind:
 * `zoneAtY` compares a pageY against bands, `resolveFabDrop` splits a row at
 * its vertical midpoint, and `isOverFabHome` is a radius around wherever the
 * gesture began. None of fabDrop.ts knows which side it started from.
 */
function useFabHand(): FabHand {
  return useSettingsStore(s => s.fabHand);
}

/**
 * Tells `useFabPresenceStore` this button is on the focused screen. Tab screens
 * stay mounted while blurred, so mount alone isn't enough: it follows the
 * screen's own focus. `NavigationContext` is read directly because, unlike
 * `useIsFocused`, it doesn't throw where there is no navigator.
 */
function useReportFabPresence() {
  const navigation = useContext(NavigationContext);
  const [focused, setFocused] = useState(() => navigation?.isFocused() ?? true);
  useEffect(() => {
    if (!navigation) return;
    setFocused(navigation.isFocused());
    const offFocus = navigation.addListener('focus', () => setFocused(true));
    const offBlur = navigation.addListener('blur', () => setFocused(false));
    return () => { offFocus(); offBlur(); };
  }, [navigation]);
  useEffect(() => {
    if (!focused) return;
    const { enter, leave } = useFabPresenceStore.getState();
    enter();
    return leave;
  }, [focused]);
}

/**
 * Whether this button is drawn in the tab bar's end slot: it is on a tab screen
 * (the only place the bar's height is provided), a bar is showing, and it isn't
 * inside a sheet over that screen. Tells the bar so, which leaves the slot open.
 */
function useDocked(): boolean {
  const barHeight = useContext(BottomTabBarHeightContext);
  const inSheet = useContext(PresentationLevelContext) !== ROOT_PRESENTATION_LEVEL;
  const route = useContext(NavigationRouteContext)?.name;
  const { sidebar } = useFrameWidth();
  const docked = barHeight !== undefined && sidebar === 0 && !inSheet && route !== undefined;
  useEffect(() => {
    if (!docked) return;
    const { enter, leave } = useFabDockStore.getState();
    enter(route);
    return () => leave(route);
  }, [docked, route]);
  return docked;
}

interface FabButtonProps {
  onPress: () => void;
  accessibilityLabel: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  size: number;
  disabled?: boolean;
  /** Greys the circle out while disabled; the menu variant fades via `opacity` instead. */
  dimWhenDisabled?: boolean;
  opacity?: Animated.AnimatedInterpolation<number> | Animated.Value;
  drag?: FabDragHandlers;
  dragHint?: string;
  dragLabel?: string | null;
  /** Drawn by the tab bar itself rather than by a screen under it (`AppTabBar`). */
  inBar?: boolean;
  /** A hold, for the menu behind a button whose tap adds straight away (`FabMenu`'s `tapKey`). */
  onLongPress?: () => void;
  /** Spoken name of what the hold does, offered to VoiceOver as an action too. */
  longPressLabel?: string;
  /**
   * The button's own container, for a caller that has to know where it is drawn:
   * the menu measures it so it opens beside the button. The button sits in a
   * corner of whatever pane holds it, and the menu is drawn over the whole window.
   */
  containerRef?: React.Ref<View>;
}

/**
 * The button itself: the circle, the corner it sits in, and — when `drag` is
 * supplied — the responder that lets it be pulled off that corner.
 *
 * Shared by both exports below so the resting look, the press feedback and the
 * drag gesture can't drift between the single-action and the menu variants.
 */
function FabButton({
  onPress, accessibilityLabel, icon, size, disabled, dimWhenDisabled, opacity,
  drag, dragHint, dragLabel, inBar = false, onLongPress, longPressLabel, containerRef,
}: FabButtonProps) {
  useReportFabPresence();
  // Only a screen's own button is reported as docked: the bar draws its own
  // because none was, and counting that one would take it straight off again.
  const docked = useDocked() || inBar;
  const insetBottom = useSafeAreaInsets().bottom;
  const bottom = useFabBottom();
  const colors = useColors();
  const { shadows } = useTheme();
  const hand = useFabHand();
  const styles = useMemo(() => makeStyles(colors, hand), [colors, hand]);

  const dragX = useRef(new Animated.Value(0)).current;
  const dragY = useRef(new Animated.Value(0)).current;
  // The well behind the button, faded in for the length of the drag.
  const wellOpacity = useRef(new Animated.Value(0)).current;
  // Whether a release right now would cancel. Unlike the position (Animated,
  // untouched by React) and unlike the drop target (a channel, see
  // FabDropZones), this is state: it flips at most a couple of times in a drag
  // — you have to leave a 44pt circle and come back — and it recolours a
  // shadow, which no animated driver can do. Nothing outside this leaf
  // re-renders for it.
  const [cancelArmed, setCancelArmed] = useState(false);
  // The button starts *on* its resting spot, so "back home" can't be armed
  // until the finger has taken it somewhere else first — otherwise every drag
  // opens armed for cancel, flashing the button red as it's picked up.
  const leftHomeRef = useRef(false);
  // Read from inside the responder, which is created once.
  const dragRef = useRef(drag);
  dragRef.current = drag;
  // Where the finger already was, in dx/dy, the moment the capture handler
  // decided to claim the gesture. RN's PanResponder zeroes `gestureState.dx/dy`
  // at grant (`onResponderGrant` re-centres `x0`/`y0` on the grant point), so
  // without this the button starts tracking from its own position rather than
  // the finger's: the delay-plus-threshold gate below means the finger is
  // already off the button by the time grant fires on a fast drag, and the
  // button trails behind it for the rest of the gesture instead of catching
  // up. Stashed here — the last place the pre-grant accumulated distance is
  // still visible — and added back on top of every post-grant dx/dy so the
  // button starts exactly under the finger.
  const grantOffsetRef = useRef({ x: 0, y: 0 });
  // A hold opens the menu on release rather than the moment it registers, so
  // "hold the + and drag it" (the tips' own wording) still drags: a hold that
  // turns into a drag is a drag, and only one let go where it started opens
  // the menu. `draggedRef` is set at grant, which RN delivers before it ends
  // the press, so the release can tell the two apart.
  const heldRef = useRef(false);
  const draggedRef = useRef(false);

  const panResponder = useMemo(() => {
    /**
     * Where the gesture stands relative to home, latching `leftHomeRef` on the
     * way. Takes the already offset-adjusted dx/dy (see `grantOffsetRef`) so
     * this agrees with where the button is actually drawn, not just the
     * post-grant delta.
     */
    const readHome = (dx: number, dy: number): FabHomeState => {
      const state = fabHomeState(dx, dy, leftHomeRef.current);
      if (state === 'outside') leftHomeRef.current = true;
      setCancelArmed(state === 'returned');
      return state;
    };
    const settle = () => {
      setCancelArmed(false);
      Animated.parallel([
        Animated.spring(dragX, { toValue: 0, ...animation.spring.snappy, useNativeDriver: true }),
        Animated.spring(dragY, { toValue: 0, ...animation.spring.snappy, useNativeDriver: true }),
        Animated.timing(wellOpacity, {
          toValue: 0, duration: animation.duration.fast, useNativeDriver: true,
        }),
      ]).start();
    };
    return PanResponder.create({
      // Never claim the touch down — that's the tap's, and the menu's.
      onStartShouldSetPanResponder: () => false,
      onStartShouldSetPanResponderCapture: () => false,
      // Capture rather than bubble, for the same reason ReorderableList does:
      // once the finger has committed to a drag the press underneath has to be
      // taken from it cleanly, not negotiated with. Gated on distance alone —
      // `interaction.tapMoveThreshold`, the same token drag handles use
      // elsewhere — so ordinary taps stay taps.
      onMoveShouldSetPanResponderCapture: (_e, g) => {
        const claim = !!dragRef.current && Math.hypot(g.dx, g.dy) > interaction.tapMoveThreshold;
        // Last chance to read the pre-grant dx/dy before RN zeroes it.
        if (claim) grantOffsetRef.current = { x: g.dx, y: g.dy };
        return claim;
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        draggedRef.current = true;
        leftHomeRef.current = false;
        setCancelArmed(false);
        // Jump the button under the finger immediately, rather than at 0 and
        // catching up over the next move events.
        dragX.setValue(grantOffsetRef.current.x);
        dragY.setValue(grantOffsetRef.current.y);
        Animated.timing(wellOpacity, {
          toValue: 1, duration: animation.duration.fast, useNativeDriver: true,
        }).start();
        haptics.impactLight();
        dragRef.current?.onStart();
      },
      onPanResponderMove: (e, g) => {
        const x = grantOffsetRef.current.x + g.dx;
        const y = grantOffsetRef.current.y + g.dy;
        dragX.setValue(x);
        dragY.setValue(y);
        dragRef.current?.onMove(e.nativeEvent.pageY, readHome(x, y), e.nativeEvent.pageX);
      },
      onPanResponderRelease: (e, g) => {
        const x = grantOffsetRef.current.x + g.dx;
        const y = grantOffsetRef.current.y + g.dy;
        const home = readHome(x, y);
        // Settle — and so start the well's fade-out — before handing off to the
        // caller's onEnd, whose side effects (closing a menu, opening a sheet,
        // disabling the button) can re-render this component. Once the fade is
        // already running on the native driver a JS re-render can't interrupt
        // it; starting it *after* onEnd risked the re-render landing between
        // the animation being requested and it actually kicking off, which
        // left the well's ring stuck at whatever opacity it had.
        settle();
        dragRef.current?.onEnd(e.nativeEvent.pageY, home, e.nativeEvent.pageX);
      },
      onPanResponderTerminate: () => {
        settle();
        dragRef.current?.onCancel();
      },
    });
  }, [dragX, dragY, wellOpacity]);

  const iconSize = fabGlyphSize(size);

  const label = dragLabel ? (
    <View style={[styles.dragLabel, cancelArmed && styles.dragLabelCancel, shadows.fab]}>
      <Text style={[styles.dragLabelText, cancelArmed && styles.dragLabelTextCancel]} numberOfLines={1}>{dragLabel}</Text>
    </View>
  ) : null;

  return (
    <>
    {/* The bar's own surface behind the button: the bar leaves this slot open
        and is drawn over the screen, so the list would show through. Apart from
        the button, which fades out and is dragged away while this stays. The
        bar's own takes the touches around its button, and all of them while it
        is grayed out, which would otherwise land on the list underneath. */}
    {docked && (
      <View pointerEvents={inBar ? 'auto' : 'none'} style={[styles.dock, { height: TAB_BAR_HEIGHT + tabBarInsetFor(insetBottom) }]} />
    )}
    <Animated.View
      ref={containerRef as React.Ref<never>}
      style={[styles.container, { bottom, opacity }]}
      pointerEvents={disabled ? 'none' : 'box-none'}
    >
      {/*
        The spot the button left, offered back as the way out of the drag.
        Rendered before the button so it sits under it — which is what makes
        bringing the button home cover it again, and why the button rather than
        the well is what turns red at that moment.
      */}
      {drag ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.well,
            cancelArmed && styles.wellArmed,
            {
              width: size + WELL_PADDING * 2,
              height: size + WELL_PADDING * 2,
              borderRadius: fabRadius(size) + WELL_PADDING,
              bottom: -WELL_PADDING,
              opacity: wellOpacity,
            },
          ]}
        >
          <Ionicons
            name="close"
            size={iconSize}
            color={cancelArmed ? colors.red : colors.textTertiary}
          />
        </Animated.View>
      ) : null}
      <Animated.View
        style={[styles.dragRow, { transform: [{ translateX: dragX }, { translateY: dragY }] }]}
        {...(drag ? panResponder.panHandlers : {})}
      >
        {/* The tab bar is drawn over the screen, so in its slot anything beside
            the button is hidden under the tabs: the label goes above instead. */}
        {docked && label ? (
          <View pointerEvents="none" style={[styles.dragLabelAbove, { bottom: size + FAB_BAR_DROP + spacing.sm }]}>
            {label}
          </View>
        ) : label}
        <PressableScale
          style={[
            fabFace(colors, size),
            // In the bar it is part of the bar. Floating, it needs to be cut out
            // of the rows it is over, unless it is grayed out.
            !docked && !(disabled && dimWhenDisabled) && [shadows.fab, floatingEdge(colors)],
            // Over the well the button becomes the cancel button, so what's
            // under the finger says what the release does — the well itself is
            // hidden beneath it at exactly that moment.
            cancelArmed && fabCancelFace(colors),
            disabled && dimWhenDisabled && styles.fabDisabled,
          ]}
          pressScale={0.9}
          disabled={disabled}
          onPress={onPress}
          onPressIn={() => { heldRef.current = false; draggedRef.current = false; }}
          onLongPress={onLongPress ? () => { heldRef.current = true; haptics.impactMedium(); } : undefined}
          onPressOut={onLongPress ? () => {
            if (heldRef.current && !draggedRef.current) onLongPress();
            heldRef.current = false;
          } : undefined}
          delayLongPress={interaction.delayLongPress}
          accessibilityLabel={accessibilityLabel}
          accessibilityHint={[onLongPress && longPressLabel ? `Hold to ${longPressLabel.toLowerCase()}.` : null, drag ? dragHint : null].filter(Boolean).join(' ') || undefined}
          accessibilityActions={onLongPress && longPressLabel ? [{ name: 'longpress', label: longPressLabel }] : undefined}
          onAccessibilityAction={onLongPress ? e => { if (e.nativeEvent.actionName === 'longpress') onLongPress(); } : undefined}
        >
          <Ionicons
            name={cancelArmed ? 'close' : icon}
            size={iconSize}
            color={
              cancelArmed ? colors.onFill
                : disabled && dimWhenDisabled ? colors.textTertiary
                : colors.fabGlyph
            }
          />
        </PressableScale>
      </Animated.View>
    </Animated.View>
    </>
  );
}

interface FabProps {
  onPress: () => void;
  /** Spoken label — these buttons are icon-only. */
  accessibilityLabel: string;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  size?: number;
  disabled?: boolean;
  /** Lets the button be dragged into the list behind it. Omit for tap-only. */
  drag?: FabDragHandlers;
  /** Spoken explanation of what dragging does, e.g. "Drag onto the list to add a project there". */
  dragHint?: string;
  /** Names the drop target beside the button while dragging. */
  dragLabel?: string | null;
  /** The tab bar's own button, on a screen with none (`AppTabBar`). A screen never passes this. */
  inBar?: boolean;
}

/**
 * The single-action floating button every list screen adds from.
 *
 * Adding lives in the same corner app-wide — Today, Projects, Templates,
 * Categories, Tags — rather than being a header "+" on some screens and a FAB
 * on others. The position, face, press scale and impact haptic all live here
 * so the copies can't drift. Screens with more than one thing to add use
 * FabMenu below, which accordions the same button open.
 */
export function Fab({
  onPress, accessibilityLabel, icon = 'add', size = FAB_SIZE, disabled,
  drag, dragHint, dragLabel, inBar,
}: FabProps) {
  return (
    <FabButton
      onPress={() => { haptics.impactLight(); onPress(); }}
      accessibilityLabel={accessibilityLabel}
      icon={icon}
      size={size}
      disabled={disabled}
      dimWhenDisabled
      drag={drag}
      dragHint={dragHint}
      dragLabel={dragLabel}
      inBar={inBar}
    />
  );
}

export interface FabMenuItem {
  key: string;
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
}

interface FabMenuOverlayProps {
  items: FabMenuItem[];
  visible: boolean;
  /** 0 closed, 1 open. Owned by the caller so it can drive the resting button too. */
  anim: Animated.Value;
  onSelect: (key: string) => void;
  onDismiss: () => void;
  anchor: FabMenuAnchor;
  size: number;
}

/**
 * The opened menu — backdrop, staggered pills, and the close button the resting
 * FAB turns into.
 *
 * Split out of `FabMenu` so the overlay's own anchoring, stagger and
 * dismiss-then-select ordering can be reasoned about apart from the button
 * that opens it (that ordering matters: `onSelect` runs in the close
 * animation's completion callback, so a sheet the selection opens isn't
 * racing this Modal's dismissal).
 */
export function FabMenuOverlay({
  items, visible, anim, onSelect, onDismiss, anchor, size,
}: FabMenuOverlayProps) {
  const colors = useColors();
  const { shadows } = useTheme();
  const hand = useFabHand();
  const styles = useMemo(() => makeStyles(colors, hand), [colors, hand]);

  return (
    <SheetModal visible={visible} transparent animationType="none" onRequestClose={onDismiss}>
      <SheetScrim onPress={onDismiss}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: anim }]} />
      </SheetScrim>
      <View
        style={[
          styles.menuContainer,
          { bottom: anchor.bottom, left: anchor.left, right: anchor.right, alignItems: anchor.alignItems },
        ]}
        pointerEvents="box-none"
      >
        {items.map((item, i) => {
          const translateY = anim.interpolate({
            inputRange: [0, 1],
            outputRange: [16 + (items.length - i) * 4, 0],
          });
          return (
            <Animated.View
              key={item.key}
              style={{
                opacity: anim,
                transform: [{ translateY }, { scale: anim.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1] }) }],
                marginBottom: spacing.md,
              }}
            >
              <PressableScale
                style={[styles.menuItem, shadows.fab]}
                pressScale={0.95}
                onPress={() => onSelect(item.key)}
                accessibilityRole="button"
                accessibilityLabel={item.label}
              >
                <Ionicons name={item.icon} size={20} color={colors.fabGlyph} />
                <Text style={styles.menuItemText}>{item.label}</Text>
              </PressableScale>
            </Animated.View>
          );
        })}
        <PressableScale
          style={fabFace(colors, size)}
          pressScale={0.9}
          onPress={onDismiss}
          accessibilityLabel="Close"
        >
          <Ionicons name="close" size={fabGlyphSize(size)} color={colors.fabGlyph} />
        </PressableScale>
      </View>
    </SheetModal>
  );
}

interface FabMenuProps {
  /** Rendered bottom-up: the last item ends up closest to the button, so put the most-used one there. */
  items: FabMenuItem[];
  onSelect: (key: string) => void;
  accessibilityLabel?: string;
  size?: number;
  disabled?: boolean;
  /** Fades the resting button (e.g. while a task is spotlighted). Ignored while the menu is open. */
  opacity?: Animated.AnimatedInterpolation<number> | Animated.Value;
  /** Omit to leave the button tap-only. */
  drag?: FabDragHandlers;
  /** Spoken explanation of what dragging does. */
  dragHint?: string;
  /** Names the current drop target beside the button while dragging, e.g. "New task in Work". */
  dragLabel?: string | null;
  /**
   * The item a tap performs straight away, with the rest of the menu behind a
   * hold. For a screen where one entry is what nearly every press is for
   * (Today's Task, the grocery list's Add an item), so the common case is one
   * tap rather than two. Ignored when it names no item on the menu.
   */
  tapKey?: string;
}

/**
 * A FAB that accordions out into labelled shortcuts — for screens with more
 * than one thing to add, where a single "+" would have to guess which one you
 * meant. Same resting button as `Fab`, so the corner behaves identically until
 * you tap it.
 *
 * With `drag` supplied it can also be pulled off its corner and dropped
 * somewhere. Tapping is unaffected: the responder is never claimed on
 * touch-down, only once the finger has travelled far enough to rule a tap out,
 * so a press still opens the menu exactly as before.
 *
 * **A menu with one item is not a menu**, so a single item is performed on the
 * tap rather than accordioned out to be chosen from — an extra tap to pick the
 * only thing on offer. Callers whose list is conditional (simplified mode drops
 * Chain, Stack and Template from Today's; an Anthropic key is what puts the two
 * import entries in Recipes') therefore don't each need their own "or a plain
 * `Fab` if it came out at one" branch.
 *
 * **`tapKey` goes one further**: the tap performs that item even with others
 * on the menu, and a hold opens the menu once it's let go without moving. A
 * hold that moves is still a drag (see `heldRef` in FabButton).
 */
export function FabMenu({
  items, onSelect, accessibilityLabel = 'Add', size = FAB_SIZE, disabled, opacity,
  drag, dragHint = 'Drop on the list to add a task there. Drop on the button to cancel.',
  dragLabel, tapKey,
}: FabMenuProps) {
  const bottom = useFabBottom();
  const hand = useFabHand();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const buttonRef = useRef<View>(null);
  // Where the menu hangs from. The menu is drawn in a Modal over the whole
  // window, and the button rests in a corner of its own pane, so on a window
  // wider than the column the two were hundreds of points apart. Measured as
  // the menu opens; the corner it would sit in on a phone is the fallback.
  const [measured, setMeasured] = useState<FabMenuAnchor | null>(null);
  const [menuVisible, setMenuVisible] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  const only = items.length === 1 ? items[0] : null;
  const tapItem = !only && tapKey ? items.find(i => i.key === tapKey) ?? null : null;

  const showMenu = () => {
    const reveal = () => {
      setMenuVisible(true);
      anim.setValue(0);
      Animated.spring(anim, { toValue: 1, ...animation.spring.bouncy, useNativeDriver: true }).start();
    };
    const node = buttonRef.current;
    if (!node) {
      setMeasured(null);
      reveal();
      return;
    }
    node.measureInWindow((x, y, w, h) => {
      setMeasured(fabMenuAnchorFor({ x, y, width: w, height: h }, { width: windowWidth, height: windowHeight }, hand));
      reveal();
    });
  };

  const open = () => {
    // One haptic for a lone item, not the open's plus the selection's: this is
    // `Fab`'s single press, and this is the impact that button gives.
    haptics.impactLight();
    const direct = only ?? tapItem;
    if (direct) {
      onSelect(direct.key);
      return;
    }
    showMenu();
  };

  // The hold's own haptic is FabButton's, at the moment it registers.
  const holdOpen = () => showMenu();

  // The key a menu item was tapped for, held until `menuVisible` has actually
  // reached `false` before firing `onSelect`. Calling it in the same commit
  // that closes the menu raced FabMenuOverlay's SheetModal (which holds its
  // own closing edge one extra commit to dismiss the keyboard first) against
  // whatever sheet `onSelect` opens next: both Modals ended up visible: true
  // in the same commit, and iOS silently refuses the second one — see the
  // sibling-Modal note on SheetModal.tsx. Waiting for the effect below keeps
  // the close and the open in separate commits.
  const pendingSelectRef = useRef<string | null>(null);

  const close = () => {
    Animated.timing(anim, { toValue: 0, duration: animation.duration.fast, useNativeDriver: true })
      .start(() => setMenuVisible(false));
  };

  useEffect(() => {
    if (menuVisible || !pendingSelectRef.current) return;
    const key = pendingSelectRef.current;
    pendingSelectRef.current = null;
    onSelect(key);
  }, [menuVisible, onSelect]);

  const handleSelect = (key: string) => {
    haptics.tap();
    pendingSelectRef.current = key;
    close();
  };

  return (
    <>
      <FabButton
        onPress={open}
        onLongPress={tapItem ? holdOpen : undefined}
        longPressLabel={tapItem ? 'Show more ways to add' : undefined}
        accessibilityLabel={accessibilityLabel}
        icon="add"
        size={size}
        disabled={disabled}
        opacity={opacity}
        drag={drag}
        dragHint={dragHint}
        dragLabel={dragLabel}
        containerRef={buttonRef}
      />

      {only ? null : (
        <FabMenuOverlay
          items={items}
          visible={menuVisible}
          anim={anim}
          onSelect={handleSelect}
          onDismiss={() => close()}
          size={size}
          anchor={measured ?? {
            bottom,
            left: hand === 'left' ? EDGE_LEFT : undefined,
            right: hand === 'left' ? undefined : EDGE_RIGHT,
            alignItems: hand === 'left' ? 'flex-start' : 'flex-end',
          }}
        />
      )}
    </>
  );
}

// The page margin on the right. On the left 24, which is load-bearing:
// AppNavigator's drawer edge-swipe strip is a 20pt-wide view at left: 0, drawn
// over the whole navigator, so it wins any touch it receives, and at the page
// margin the button's left sliver would open the side menu instead of starting
// a drag.
const EDGE_RIGHT = spacing.md;
const EDGE_LEFT = spacing.lg;

const makeStyles = (colors: Colors, hand: FabHand) => StyleSheet.create({
  container: {
    position: 'absolute',
    left: hand === 'left' ? EDGE_LEFT : undefined,
    right: hand === 'left' ? undefined : EDGE_RIGHT,
    zIndex: 20,
  },
  // Under the button and over the screen's list. The hairline continues the bar's.
  dock: {
    position: 'absolute',
    bottom: 0,
    left: hand === 'left' ? 0 : undefined,
    right: hand === 'left' ? undefined : 0,
    width: FAB_DOCK_WIDTH,
    zIndex: 19,
    backgroundColor: colors.bg,
    borderTopWidth: border.hairline,
    borderTopColor: colors.separator,
  },
  fabDisabled: {
    backgroundColor: colors.bgQuaternary,
    // A greyed-out button has nothing to stand apart from, and a bright ring would read as live.
    borderColor: colors.bgQuaternary,
  },
  backdrop: {
    backgroundColor: colors.backdrop,
  },
  // left/right/alignItems come from the caller's anchor — the pills are wider
  // than the button and grow away from whichever corner it sits in, and the
  // in-card button's corner is measured rather than known.
  menuContainer: {
    position: 'absolute',
  },
  menuItem: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    paddingHorizontal: spacing.lg, height: 52,
    borderRadius: radius.full,
    backgroundColor: colors.accentFill,
    ...floatingEdge(colors),
  },
  menuItemText: {
    color: colors.onAccent, fontSize: font.md, fontWeight: fontWeight.semibold,
  },
  dragRow: {
    // Reversed on the left so the drop label still trails *into* the screen
    // rather than off the edge it's parked against — the label is wide and the
    // button is close to the frame.
    flexDirection: hand === 'left' ? 'row-reverse' : 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  // A width of its own: an absolute child is otherwise measured against the
  // button, which would cut the label short.
  dragLabelAbove: {
    position: 'absolute',
    width: DRAG_LABEL_MAX_WIDTH,
    left: hand === 'left' ? 0 : undefined,
    right: hand === 'left' ? undefined : 0,
    alignItems: hand === 'left' ? 'flex-start' : 'flex-end',
  },
  dragLabel: {
    maxWidth: DRAG_LABEL_MAX_WIDTH,
    paddingHorizontal: spacing.md,
    height: 32,
    justifyContent: 'center',
    borderRadius: radius.full,
    backgroundColor: colors.accentFill,
    ...floatingEdge(colors),
  },
  dragLabelText: {
    color: colors.onAccent, fontSize: font.sm, fontWeight: fontWeight.semibold,
  },
  dragLabelCancel: {
    backgroundColor: colors.redFill,
  },
  // The cancel label sits on redFill, a status colour, so it is onFill.
  dragLabelTextCancel: { color: colors.onFill },
  well: {
    position: 'absolute',
    // Pinned to the same edge as the button, so the spot it left behind stays
    // under it — which is what makes bringing it home cover the well again.
    left: hand === 'left' ? -WELL_PADDING : undefined,
    right: hand === 'left' ? undefined : -WELL_PADDING,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: border.md,
    borderColor: colors.separator,
    backgroundColor: colors.bgSecondary,
  },
  wellArmed: {
    borderColor: colors.red,
    // Tinted rather than filled: the button lands on top of this, and a solid
    // red disc under a solid red button reads as one shape twice the size.
    backgroundColor: colors.red + '26',
  },
});
