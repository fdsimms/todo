import React, { useRef, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Animated,
  PanResponder,
  Keyboard,
  Platform,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BeatIcon } from './BeatIcon';
import { SegmentedControl, type SegmentOption } from './SegmentedControl';
import { SafeBlurView } from './SafeBlurView';
import { SheetScrim } from './SheetScrim';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, border, animation, interaction, sheetBottomInset, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { EMOJI_GROUPS, searchEmoji, suggestEmoji } from '../utils/emojiCatalog';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import {
  CATEGORY_ICON_GROUPS, NO_MARK, searchCategoryIcons, suggestCategoryIcons,
  type CategoryIconEntry, type CategoryMarkValue,
} from '../utils/categoryIcons';
import { firstEmoji } from '../utils/emojiInput';
import { useSheetMotion } from '../hooks/useSheetMotion';
import { useFilterField } from '../hooks/useFilterField';
import { TextField } from './TextField';
import { BUTTON_LABEL } from '../copy/shared';
import { overlayDock } from '../utils/frameWidth';
import { HoverTouchable } from './HoverTouchable';

type Tab = 'emoji' | 'icons';

const TABS: SegmentOption<Tab>[] = [
  { value: 'emoji', label: 'Emoji' },
  { value: 'icons', label: 'Icons' },
];

interface Props {
  visible: boolean;
  /** What the category is marked with now, so it can be shown as selected and cleared. */
  value: CategoryMarkValue;
  /** The category's name; matching emoji and icons are offered in a Suggested row. */
  suggestFor?: string;
  /** Fires with the one thing chosen, or `NO_MARK` when the user removes it. */
  onSelect: (mark: CategoryMarkValue) => void;
  onClose: () => void;
}

/**
 * Picks the one emoji, or the one of the app's own icons, that marks a category.
 *
 * It opens on the kind the category already has, and on Emoji for one with neither.
 * What was typed in the search field carries across the two tabs.
 *
 * The emoji grid replaces focusing a hidden `TextInput` and hoping the system keyboard
 * comes up on its emoji page. It can't be made to: iOS exposes no keyboard type
 * for emoji and `UITextInputMode` is read-only, so a raw field opens on
 * whichever page the keyboard was last left on — usually letters, which is how
 * a category ends up named with two emoji and a stray space.
 *
 * A grid sidesteps all of that: one tap is one emoji, the result is guaranteed
 * to be a single cluster without any parsing, and the emoji you'd actually name
 * a category with are on the first screen instead of eight swipes into a
 * keyboard. The keyboard is still reachable from the footer for anything the
 * curated catalog doesn't carry, and `firstEmoji` clamps whatever comes back.
 */
export function CategoryMarkSheet({ visible, value, suggestFor, onSelect, onClose }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const { query, clear: clearQuery, props: filterField } = useFilterField();
  const [tab, setTab] = useState<Tab>('emoji');
  const [groupIndex, setGroupIndex] = useState(0);
  const keyboardInputRef = useRef<TextInput>(null);

  const onIcons = tab === 'icons';
  const searching = query.trim() !== '';
  const emojiShown = useMemo(
    () => (searching ? searchEmoji(query) : EMOJI_GROUPS[groupIndex].entries),
    [searching, query, groupIndex],
  );
  const iconResults = useMemo(() => (searching ? searchCategoryIcons(query) : null), [searching, query]);
  // One grid row, and gone while searching: the results already answer the query.
  const suggestions = useMemo(() => (suggestFor ? suggestEmoji(suggestFor, 8) : []), [suggestFor]);
  const iconSuggestions = useMemo(() => (suggestFor ? suggestCategoryIcons(suggestFor, 8) : []), [suggestFor]);

  const sheet = useSheetMotion(visible);
  const { translateY, backdropOpacity } = sheet;
  // The sheet lifts as a whole so the grid stays visible while the search field
  // (or the keyboard fallback) has focus, and its grid gives up height so the field
  // isn't lifted off the top of the screen.
  const { height: windowHeight } = useWindowDimensions();
  const keyboardHeight = useKeyboardHeight(visible);
  const keyboardOffset = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, e => {
      Animated.spring(keyboardOffset, {
        toValue: -(e.endCoordinates?.height ?? 0), ...animation.spring.smooth, useNativeDriver: true,
      }).start();
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      Animated.spring(keyboardOffset, {
        toValue: 0, ...animation.spring.smooth, useNativeDriver: true,
      }).start();
    });
    return () => { showSub.remove(); hideSub.remove(); };
  }, []);

  useEffect(() => {
    if (!visible) return;
    clearQuery();
    setGroupIndex(0);
    setTab(value.icon ? 'icons' : 'emoji');
    keyboardOffset.setValue(0);
    sheet.show();
  }, [visible]);

  const dismiss = (after?: () => void) => {
    Keyboard.dismiss();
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
          sheet.restore();
        }
      },
    })
  ).current;

  const choose = (mark: CategoryMarkValue) => {
    haptics.tap();
    dismiss(() => onSelect(mark));
  };

  const switchGroup = (index: number) => {
    haptics.tap();
    setGroupIndex(index);
  };

  const iconCell = (entry: CategoryIconEntry, suggested = false) => {
    const selected = entry.icon === value.icon;
    const word = entry.keywords.split(' ')[0];
    return (
      <TouchableOpacity
        key={entry.icon}
        style={[styles.cell, selected && styles.cellSelected]}
        onPress={() => choose({ emoji: null, icon: entry.icon })}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityState={{ selected }}
        accessibilityLabel={suggested ? `Suggested: ${word}` : word}
      >
        <BeatIcon name={entry.icon} size={ICON_SIZE} color={colors.text} solid />
      </TouchableOpacity>
    );
  };

  const nothingFound = (
    <View style={styles.emptyWrap}>
      <Text style={styles.emptyTitle}>No matches</Text>
      <Text style={styles.emptySub}>
        {onIcons ? 'Try another word, or look under Emoji.' : 'Try another word, or use the keyboard below.'}
      </Text>
    </View>
  );

  return (
    <SheetModal visible={visible} animationType="none" transparent onRequestClose={() => dismiss()}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView intensity={isDark ? 20 : 15} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={() => dismiss()} />

      <Animated.View
        onLayout={sheet.onCardLayout}
        style={[
          styles.sheetOuter,
          { maxHeight: windowHeight - keyboardHeight - TOP_INSET },
          { transform: [{ translateY: Animated.add(translateY, keyboardOffset) }] },
        ]}
      >
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>

        <View style={styles.card}>
          <View style={styles.titleRow}>
            <View style={styles.titleText}>
              <Text style={styles.sheetTitle}>Emoji or icon</Text>
            </View>
            {(!!value.emoji || !!value.icon) && (
              <TouchableOpacity
                onPress={() => choose(NO_MARK)}
                activeOpacity={interaction.activeOpacity}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel={value.icon ? 'Remove icon' : 'Remove emoji'}
              >
                <Text style={styles.removeLabel}>Remove</Text>
              </TouchableOpacity>
            )}
          </View>

          <View style={styles.kindRow}>
            <SegmentedControl options={TABS} value={tab} onChange={setTab} label="Emoji or icons" surface="card" />
          </View>

          <View style={styles.searchWrap}>
            <Ionicons name="search" size={15} color={colors.textTertiary} />
            <TextField
              style={styles.searchInput}
              {...filterField}
              placeholder={onIcons ? 'Search icons' : 'Search emoji'}
              placeholderTextColor={colors.textTertiary}
              autoCorrect={false}
              spellCheck={false}
              autoCapitalize="none"
              returnKeyType="search"
              accessibilityLabel={onIcons ? 'Search icons' : 'Search emoji'}
            />
            {!!query && (
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => clearQuery()}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
              </HoverTouchable>
            )}
          </View>

          {onIcons && (
            iconResults && iconResults.length === 0 ? nothingFound : (
              <ScrollView
                style={iconResults ? styles.grid : [styles.iconList, suggestions.length > 0 && styles.iconListTall]}
                contentContainerStyle={styles.iconListContent}
                keyboardShouldPersistTaps="handled"
              >
                {iconResults ? (
                  <View style={styles.iconGroup}>{iconResults.map(entry => iconCell(entry))}</View>
                ) : (
                  <>
                    {iconSuggestions.length > 0 && (
                      <>
                        <Text style={styles.groupName}>Suggested</Text>
                        <View style={styles.iconGroup}>{iconSuggestions.map(entry => iconCell(entry, true))}</View>
                      </>
                    )}
                    {CATEGORY_ICON_GROUPS.map(group => (
                      <React.Fragment key={group.name}>
                        <Text style={styles.groupName}>{group.name}</Text>
                        <View style={styles.iconGroup}>{group.entries.map(entry => iconCell(entry))}</View>
                      </React.Fragment>
                    ))}
                  </>
                )}
              </ScrollView>
            )
          )}

          {!onIcons && !searching && suggestions.length > 0 && (
            <>
              <Text style={styles.groupName}>Suggested</Text>
              <View style={styles.suggestRow}>
                {suggestions.map(entry => {
                  const selected = entry.char === value.emoji;
                  return (
                    <TouchableOpacity
                      key={entry.char}
                      style={[styles.cell, selected && styles.cellSelected]}
                      onPress={() => choose({ emoji: entry.char, icon: null })}
                      activeOpacity={interaction.activeOpacity}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={`Suggested: ${entry.keywords.split(' ')[0]}`}
                    >
                      <Text style={styles.cellEmoji}>{entry.char}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          )}

          {/* Icon-only, and all of them on screen at once: labelled tabs ran off
              the right edge, which buried Objects and Symbols — the two groups a
              category is most often named from. */}
          {!onIcons && !searching && (
            <View style={styles.tabRow}>
              {EMOJI_GROUPS.map((group, index) => {
                const active = index === groupIndex;
                return (
                  <HoverTouchable
                    key={group.name}
                    style={[styles.tab, active && styles.tabActive]}
                    onPress={() => switchGroup(index)}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={group.name}
                  >
                    <Ionicons
                      name={group.icon as any}
                      size={17}
                      color={active ? colors.accent : colors.textTertiary}
                    />
                  </HoverTouchable>
                );
              })}
            </View>
          )}
          {!onIcons && !searching && (
            <Text style={styles.groupName}>{EMOJI_GROUPS[groupIndex].name}</Text>
          )}

          {onIcons ? null : emojiShown.length === 0 ? nothingFound : (
            <ScrollView
              style={styles.grid}
              contentContainerStyle={styles.gridContent}
              keyboardShouldPersistTaps="handled"
            >
              {emojiShown.map(entry => {
                const selected = entry.char === value.emoji;
                return (
                  <TouchableOpacity
                    key={entry.char}
                    style={[styles.cell, selected && styles.cellSelected]}
                    onPress={() => choose({ emoji: entry.char, icon: null })}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    accessibilityLabel={entry.keywords.split(' ')[0]}
                  >
                    <Text style={styles.cellEmoji}>{entry.char}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          )}

          {!onIcons && (
            <>
              <View style={styles.sep} />
              <TouchableOpacity
                style={styles.keyboardRow}
                onPress={() => { haptics.tap(); keyboardInputRef.current?.focus(); }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel="Type an emoji using the keyboard"
              >
                <Ionicons name="create-outline" size={15} color={colors.textSecondary} />
                <Text style={styles.keyboardLabel}>Type one instead</Text>
                <Text style={styles.keyboardSub}>anything not listed</Text>
              </TouchableOpacity>
            </>
          )}
          {/* Invisible: the row above owns the tap and only raises the keyboard.
              Value stays empty so every keystroke arrives on its own, and
              anything that isn't an emoji is dropped rather than stored. */}
          <TextField
            ref={keyboardInputRef}
            style={styles.hiddenInput}
            value=""
            onChangeText={text => {
              const picked = firstEmoji(text);
              if (picked) choose({ emoji: picked, icon: null });
            }}
            caretHidden
            autoCorrect={false}
            spellCheck={false}
            importantForAccessibility="no-hide-descendants"
          />
        </View>

        <TouchableOpacity style={styles.cancelCard} onPress={() => dismiss()} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
          <Text style={styles.cancelLabel}>{BUTTON_LABEL.cancel}</Text>
        </TouchableOpacity>
      </Animated.View>
    </SheetModal>
  );
}

const ICON_SIZE = 25;
/** Room kept above the sheet, for the status bar and a strip of the page. */
const TOP_INSET = 72;

const makeStyles = (colors: Colors) => StyleSheet.create({
  backdropDim: { backgroundColor: colors.backdrop },
  sheetOuter: {
    position: 'absolute', ...overlayDock, bottom: 0,
    paddingHorizontal: spacing.md, paddingBottom: sheetBottomInset,
  },
  handleArea: { alignItems: 'center', paddingTop: spacing.sm, paddingBottom: spacing.sm },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: colors.bgQuaternary },
  card: {
    backgroundColor: colors.bgSecondary, borderRadius: radius.lg,
    overflow: 'hidden', marginBottom: spacing.sm, flexShrink: 1,
  },
  titleRow: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingTop: spacing.md,
  },
  titleText: { flex: 1 },
  sheetTitle: { color: colors.text, fontSize: font.lg, fontWeight: fontWeight.semibold },
  removeLabel: { color: colors.redText, fontSize: font.sm, fontWeight: fontWeight.medium, paddingTop: 3 },
  kindRow: { paddingHorizontal: spacing.md, paddingTop: spacing.smd, paddingBottom: spacing.xs },
  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    backgroundColor: colors.bgTertiary, borderRadius: radius.md,
    paddingHorizontal: spacing.sm, marginHorizontal: spacing.md,
    marginTop: spacing.sm, marginBottom: spacing.sm,
  },
  // No lineHeight on a TextInput — it sinks the glyphs below the caret on iOS.
  searchInput: { flex: 1, color: colors.text, fontSize: font.md, paddingVertical: 8 },
  tabRow: {
    flexDirection: 'row', gap: spacing.xs,
    paddingHorizontal: spacing.md, paddingBottom: spacing.xs,
  },
  tab: {
    flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 7,
    borderRadius: radius.full, backgroundColor: colors.bgTertiary,
    borderWidth: border.sm, borderColor: 'transparent',
  },
  // The border is what still reads once grayscale accessibility mode flattens
  // accentSubtle and bgTertiary to nearly the same shade — these tabs are
  // icon-only, so there's no text/weight cue to fall back on.
  tabActive: { backgroundColor: colors.accentSubtle, borderColor: colors.accent },
  groupName: {
    ...fieldLabel(colors),
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.xs,
  },
  suggestRow: {
    flexDirection: 'row', flexWrap: 'wrap',
    paddingHorizontal: spacing.sm, paddingBottom: spacing.sm,
  },
  grid: { maxHeight: 232 },
  gridContent: {
    flexDirection: 'row', flexWrap: 'wrap',
    paddingHorizontal: spacing.sm, paddingBottom: spacing.sm,
  },
  // As tall as the emoji tab's group buttons, heading, grid and keyboard row, so the
  // sheet stays put when the tab changes.
  iconList: { height: 338 },
  // With the emoji tab's Suggested row, which is outside its grid.
  iconListTall: { height: 412 },
  iconListContent: { paddingBottom: spacing.sm },
  iconGroup: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: spacing.sm, paddingBottom: spacing.xs },
  cell: {
    width: '12.5%', aspectRatio: 1,
    alignItems: 'center', justifyContent: 'center', borderRadius: radius.sm,
    borderWidth: border.sm, borderColor: 'transparent',
  },
  // An emoji glyph can't be recolored or reweighted to show state, so the
  // border is the only cue available that isn't hue alone. An icon matches it.
  cellSelected: { backgroundColor: colors.accentSubtle, borderColor: colors.accent },
  // Emoji sit high in their line box; a little extra height keeps the descender
  // of the glyph from clipping the way it did on task rows.
  cellEmoji: { fontSize: 26, lineHeight: 34, textAlign: 'center' },
  emptyWrap: { alignItems: 'center', gap: spacing.xxs, paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  emptyTitle: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  emptySub: { color: colors.textTertiary, fontSize: font.sm, textAlign: 'center' },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator },
  keyboardRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.xs,
    paddingHorizontal: spacing.md, paddingVertical: spacing.smd,
  },
  keyboardLabel: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
  keyboardSub: { color: colors.textTertiary, fontSize: font.xs, flex: 1 },
  hiddenInput: { position: 'absolute', width: 1, height: 1, opacity: 0 },
  cancelCard: {
    backgroundColor: colors.bgSecondary, borderRadius: radius.lg,
    paddingVertical: 18, alignItems: 'center',
  },
  cancelLabel: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
});
