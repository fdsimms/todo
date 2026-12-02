import React, { useRef, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Animated,
  PanResponder,
  StyleSheet,
} from 'react-native';
import { SheetModal } from './SheetModal';
import { SafeBlurView } from './SafeBlurView';
import { SheetScrim } from './SheetScrim';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, border, animation, interaction, sheetBottomInset, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { useShallow } from 'zustand/react/shallow';
import { useCalendarStore } from '../store/useCalendarStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { getCurrentDayStart } from '../utils/dateUtils';
import type { BusyEvent } from '../utils/calendarBusy';
import { eventPickerSections, eventPickerWhen, eventTaskKey } from '../utils/eventTaskLinks';
import { useSheetMotion } from '../hooks/useSheetMotion';
import { BUTTON_LABEL } from '../copy/shared';
import { overlayDock } from '../utils/frameWidth';

interface Props {
  visible: boolean;
  onClose: () => void;
  /** The event the run is already planned around, ticked in the list. */
  value: BusyEvent | null;
  /** Called with the picked event after the sheet has slid away, so the apply sheet can come back. */
  onSelect: (event: BusyEvent) => void;
}

/**
 * Upcoming calendar events, to plan a template run around one: the apply
 * sheet's "For an event" row opens it. The fortnight read and the trip read
 * are merged (`eventPickerSections`), so a trip a month out is on the list
 * even though Today never reads that far.
 */
export function EventPickerSheet({ visible, onClose, value, onSelect }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const events = useCalendarStore(useShallow(s => s.events));
  const aheadEvents = useCalendarStore(useShallow(s => s.aheadEvents));
  const use24Hour = useSettingsStore(s => s.use24HourTime);
  const sections = useMemo(
    () => (visible ? eventPickerSections([events, aheadEvents], new Date(), getCurrentDayStart()) : []),
    [visible, events, aheadEvents]
  );
  const valueKey = value ? eventTaskKey(value) : null;

  const sheet = useSheetMotion(visible);
  const { translateY, backdropOpacity } = sheet;

  useEffect(() => {
    if (visible) sheet.show();
  }, [visible]);

  const dismiss = (after?: () => void) => {
    sheet.hide(() => {
      // No re-arming setValue here — see useSheetMotion.
      onClose();
      after?.();
    });
  };

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, { dy }) => dy > 4,
      onPanResponderMove: (_, { dy }) => {
        if (dy > 0) translateY.setValue(dy);
      },
      onPanResponderRelease: (_, { dy, vy }) => {
        if (dy > 80 || vy > 1.2) {
          dismiss();
        } else {
          Animated.spring(translateY, {
            toValue: 0,
            ...animation.spring.snappy,
            useNativeDriver: true,
          }).start();
        }
      },
    })
  ).current;

  const handleSelect = (event: BusyEvent) => {
    haptics.tap();
    dismiss(() => onSelect(event));
  };

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={() => dismiss()}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={() => dismiss()} />

      <Animated.View onLayout={sheet.onCardLayout} style={[styles.sheetOuter, { transform: [{ translateY }] }]}>
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>

        <View style={styles.card}>
          <Text style={styles.sheetTitle}>Choose an event</Text>
          <ScrollView style={styles.list} bounces={false}>
            {sections.map(section => (
              <React.Fragment key={section.key}>
                <Text style={styles.sectionHeader}>{section.label}</Text>
                {section.events.map((event, idx) => {
                  const picked = eventTaskKey(event) === valueKey;
                  return (
                    <React.Fragment key={eventTaskKey(event)}>
                      {idx > 0 && <View style={styles.inlineSep} />}
                      <TouchableOpacity
                        style={styles.row}
                        onPress={() => handleSelect(event)}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityState={{ selected: picked }}
                        accessibilityLabel={`${event.title || 'Event'}, ${eventPickerWhen(event, use24Hour)}`}
                      >
                        <View style={styles.rowInfo}>
                          <Text style={styles.rowName} numberOfLines={1}>{event.title || 'Event'}</Text>
                          <Text style={styles.rowHint}>{eventPickerWhen(event, use24Hour)}</Text>
                        </View>
                        {picked && <Ionicons name="checkmark" size={18} color={colors.accent} />}
                      </TouchableOpacity>
                    </React.Fragment>
                  );
                })}
              </React.Fragment>
            ))}
          </ScrollView>
        </View>

        <TouchableOpacity style={styles.cancelCard} onPress={() => dismiss()} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
          <Text style={styles.cancelLabel}>{BUTTON_LABEL.cancel}</Text>
        </TouchableOpacity>
      </Animated.View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  backdropDim: {
    backgroundColor: colors.backdrop,
  },
  sheetOuter: {
    position: 'absolute',
    ...overlayDock,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: sheetBottomInset,
  },
  handleArea: {
    alignItems: 'center',
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.bgQuaternary,
  },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.sm,
  },
  sheetTitle: {
    color: colors.text,
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  list: {
    maxHeight: 420,
  },
  sectionHeader: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
  },
  rowInfo: { flex: 1, gap: spacing.xxs },
  rowName: { color: colors.text, fontSize: font.md, fontWeight: '500' },
  rowHint: { color: colors.textSecondary, fontSize: font.xs },
  inlineSep: {
    height: border.hairline,
    backgroundColor: colors.separator,
    marginLeft: spacing.md,
  },
  cancelCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    paddingVertical: 18,
    alignItems: 'center',
  },
  cancelLabel: {
    color: colors.text,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
});
