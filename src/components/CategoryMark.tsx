import React from 'react';
import { Text, type StyleProp, type TextStyle } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BeatGlyph, BeatIcon } from './BeatIcon';
import { iconSize, textScale } from '../theme';
import { useCategoryStore } from '../store/useCategoryStore';
import type { BeatIconName } from '../utils/beatIcon';

// A category is marked with an emoji, one of the app's icons, or neither (the
// folder). These are the three shapes that takes: a tile's contents, the front of
// its name in a line of text, and the small icon in a row of facts. Text built as
// one string (a sentence, a field's summary) uses `categoryLabel`, which can carry
// an emoji but not an icon, so a category with an icon is just its name there.

/** What goes in a category's tile, or the leading slot of its row. */
export function CategoryMark({ emoji, icon, size, color, emojiStyle, empty = 'folder' }: {
  emoji: string | null | undefined;
  icon: BeatIconName | null | undefined;
  size: number;
  color: string;
  emojiStyle: StyleProp<TextStyle>;
  /** What stands in when it has neither. */
  empty?: keyof typeof Ionicons.glyphMap;
}) {
  if (emoji) return <Text maxFontSizeMultiplier={textScale.badge} style={emojiStyle}>{emoji}</Text>;
  if (icon) return <BeatIcon name={icon} size={size} color={color} solid />;
  return <Ionicons name={empty} size={size} color={color} />;
}

/** A category's name with its emoji or icon in front, for the inside of a `Text`. */
export function CategoryName({ name }: { name: string }) {
  const emoji = useCategoryStore(s => s.getCategoryByName(name)?.emoji ?? null);
  const icon = useCategoryStore(s => s.getCategoryByName(name)?.icon ?? null);
  if (icon) return <><BeatGlyph name={icon} solid />{` ${name}`}</>;
  return <>{emoji ? `${emoji} ${name}` : name}</>;
}

/** The icon of a category in a row of facts: its own, or the folder every other one has. */
export function CategoryFactIcon({ category, color }: { category: string | null; color: string }) {
  const icon = useCategoryStore(s => (category ? s.getCategoryByName(category)?.icon ?? null : null));
  return icon
    ? <BeatIcon name={icon} size={iconSize.xs} color={color} solid />
    : <Ionicons name="folder-outline" size={iconSize.xs} color={color} />;
}
