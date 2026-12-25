import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSubmitOnce } from '../hooks/useSubmitOnce';
import {
  Animated,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeBlurView } from './SafeBlurView';
import { CategoryMark } from './CategoryMark';
import { CategoryMarkSheet } from './CategoryMarkSheet';
import { SheetScrim } from './SheetScrim';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, animation, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { TextField } from './TextField';
import { overlayCard } from '../utils/frameWidth';
import { HoverTouchable } from './HoverTouchable';
import { landingDuration } from '../utils/linkLanding';
import { NO_MARK, categoryMarkLabel, type CategoryMarkValue } from '../utils/categoryIcons';

interface Props {
  visible: boolean;
  placeholder: string;
  /**
   * What's being created, for the confirm button's spoken label: "Create tag".
   * The placeholder is the visible answer to the same question, but it can't be
   * read as the button's name, and a bare "Create" tells a screen reader
   * nothing about which of these five sheets it landed in.
   */
  noun: string;
  /** Adds a small button ahead of the name for an emoji or an icon: a category. */
  withMark?: boolean;
  /** Label for the secondary "open the full editor" button; omit to hide it. */
  moreLabel?: string;
  autoCapitalize?: 'none' | 'words';
  /** The trimmed name, plus the emoji or icon picked when `withMark` is set. */
  onSubmit: (name: string, mark: CategoryMarkValue) => void;
  onOpenFull?: (name: string, mark: CategoryMarkValue) => void;
  onClose: () => void;
}

/**
 * The quick-add sheet behind the FAB on the name-only list screens
 * (categories, tags, templates). Same centered card, entrance spring and
 * keyboard behaviour as QuickAddModal/QuickAddProjectModal — those two carry
 * enough per-type fields to be worth their own components, while everything
 * that's just "a name, maybe an emoji or icon" shares this one.
 */
export function QuickAddNameSheet({
  visible, placeholder, noun, withMark, moreLabel, autoCapitalize = 'words',
  onSubmit, onOpenFull, onClose,
}: Props) {
  const colors = useColors();
  const { isDark, shadows } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const inputRef = useRef<TextInput>(null);
  const scaleAnim = useRef(new Animated.Value(0.95)).current;
  const translateYAnim = useRef(new Animated.Value(16)).current;
  const sheetOpacity = useRef(new Animated.Value(0)).current;
  const backdropOpacity = useRef(new Animated.Value(0)).current;
  // The sheet glides to its new centered resting spot on its own spring
  // rather than tracking the keyboard 1:1 — same as the other quick adds.
  const keyboardOffsetAnim = useRef(new Animated.Value(0)).current;

  const [name, setName] = useState('');
  const once = useSubmitOnce(visible);
  const [mark, setMark] = useState<CategoryMarkValue>(NO_MARK);
  const [markPickerOpen, setMarkPickerOpen] = useState(false);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, e => {
      const height = e.endCoordinates?.height ?? 0;
      Animated.spring(keyboardOffsetAnim, {
        toValue: -height / 2, ...animation.spring.smooth, useNativeDriver: true,
      }).start();
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      Animated.spring(keyboardOffsetAnim, {
        toValue: 0, ...animation.spring.smooth, useNativeDriver: true,
      }).start();
    });
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  useEffect(() => {
    if (!visible) return;
    setName('');
    setMark(NO_MARK);
    setMarkPickerOpen(false);
    scaleAnim.setValue(0.95);
    translateYAnim.setValue(16);
    sheetOpacity.setValue(0);
    backdropOpacity.setValue(0);
    keyboardOffsetAnim.setValue(0);
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 1, ...animation.spring.smooth, useNativeDriver: true }),
      Animated.spring(translateYAnim, { toValue: 0, ...animation.spring.smooth, useNativeDriver: true }),
      Animated.timing(sheetOpacity, { toValue: 1, duration: animation.duration.normal, useNativeDriver: true }),
      Animated.timing(backdropOpacity, { toValue: 1, duration: animation.duration.normal, useNativeDriver: true }),
    ]).start();
    // Focus (and the keyboard's own slide-up) starts alongside the sheet
    // animation rather than after it, so the keyboard is up sooner — same
    // fix as QuickAddModal's (#1210).
    inputRef.current?.focus();
  }, [visible]);

  const dismiss = (after?: () => void) => {
    Keyboard.dismiss();
    Animated.parallel([
      Animated.timing(scaleAnim, { toValue: 0.95, duration: landingDuration(animation.duration.dismiss), useNativeDriver: true }),
      Animated.timing(sheetOpacity, { toValue: 0, duration: landingDuration(animation.duration.dismiss), useNativeDriver: true }),
      Animated.timing(backdropOpacity, { toValue: 0, duration: landingDuration(animation.duration.fast), useNativeDriver: true }),
    ]).start(() => {
      scaleAnim.setValue(0.95);
      sheetOpacity.setValue(0);
      onClose();
      after?.();
    });
  };

  const trimmedName = name.trim();

  const handleAdd = () => {
    // Return on an empty name used to do nothing at all.
    if (!trimmedName) { haptics.error(); return; }
    if (!once.claim()) return;
    haptics.success();
    onSubmit(trimmedName, mark);
    dismiss();
  };

  const handleOpenFull = () => {
    if (!onOpenFull || !once.claim()) return;
    haptics.tap();
    const captured = { name: trimmedName, mark };
    dismiss(() => onOpenFull(captured.name, captured.mark));
  };

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={() => dismiss()}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={() => dismiss()} label="Close without adding" />
      <View style={styles.centeredContainer} pointerEvents="box-none">
        <Animated.View
          style={[
            styles.sheet,
            shadows.sheet,
            {
              opacity: sheetOpacity,
              transform: [{ scale: scaleAnim }, { translateY: Animated.add(translateYAnim, keyboardOffsetAnim) }],
            },
          ]}
        >
          <View style={styles.row}>
            {withMark && (
              <TouchableOpacity
                style={styles.markWell}
                onPress={() => { haptics.tap(); Keyboard.dismiss(); setMarkPickerOpen(true); }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={categoryMarkLabel(mark)}
                accessibilityHint="Opens the emoji and icon picker"
              >
                <CategoryMark
                  emoji={mark.emoji}
                  icon={mark.icon}
                  size={mark.icon ? 22 : 18}
                  color={mark.icon ? colors.text : colors.textTertiary}
                  emojiStyle={styles.emojiGlyph}
                  empty="happy-outline"
                />
              </TouchableOpacity>
            )}
            <TextField
              ref={inputRef}
              style={styles.input}
              placeholder={placeholder}
              placeholderTextColor={colors.textTertiary}
              value={name}
              onChangeText={setName}
              onSubmitEditing={handleAdd}
              returnKeyType="done"
              autoCapitalize={autoCapitalize}
              blurOnSubmit={false}
            />
            <HoverTouchable activeOpacity={interaction.activeOpacity} hitSlop={8}
              style={[styles.addBtn, !trimmedName && styles.addBtnDisabled]}
              onPress={handleAdd}
              disabled={!trimmedName}
              accessibilityRole="button"
              accessibilityLabel={`Create ${noun}`}
            >
              <Ionicons name="arrow-up" size={18} color={trimmedName ? colors.onAccent : colors.textTertiary} />
            </HoverTouchable>
          </View>

          {!!moreLabel && !!onOpenFull && (
            <HoverTouchable
              style={[styles.moreBtn, !trimmedName && styles.moreBtnDisabled]}
              onPress={handleOpenFull}
              disabled={!trimmedName}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
            >
              <Ionicons name="create-outline" size={15} color={colors.textSecondary} />
              <Text style={styles.moreBtnText}>{moreLabel}</Text>
            </HoverTouchable>
          )}
        </Animated.View>
      </View>

      {withMark && (
        <CategoryMarkSheet
          visible={markPickerOpen}
          value={mark}
          suggestFor={name}
          onSelect={setMark}
          onClose={() => { setMarkPickerOpen(false); inputRef.current?.focus(); }}
        />
      )}
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  centeredContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xl,
  },
  sheet: {
    ...overlayCard,
    backgroundColor: colors.bgSecondary,
    borderRadius: 20,
    padding: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  markWell: {
    width: 38, height: 38, borderRadius: radius.sm,
    backgroundColor: colors.bgTertiary,
    alignItems: 'center', justifyContent: 'center',
  },
  emojiGlyph: { fontSize: font.xl, lineHeight: 26, textAlign: 'center' },
  input: {
    flex: 1,
    fontSize: font.md,
    color: colors.text,
    paddingVertical: spacing.sm,
  },
  addBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: colors.accentFill,
    alignItems: 'center', justifyContent: 'center',
  },
  addBtnDisabled: {
    backgroundColor: colors.bgTertiary,
  },
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xsm,
    paddingVertical: 10,
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    marginTop: spacing.md,
  },
  moreBtnDisabled: {
    opacity: 0.5,
  },
  moreBtnText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
});
