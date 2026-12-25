import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  type StyleProp,
  type TextStyle,
  type TextInputProps,
} from 'react-native';
import { useColors } from '../theme/ThemeContext';
import { radius, border, interaction, type Colors } from '../theme';
import { useRegisterPendingEdit, type PendingEdits } from '../hooks/usePendingEdits';
import { TextField } from './TextField';
import { GhostText } from './Skeleton';

// Not off `spacing`: these sit inside a line of running text rather than
// between blocks, so the box wants to be tight to its own glyphs — a chip
// padded on the 4/8 scale reads as a button in a sentence.
const CHIP_PAD_H = 6;
const CHIP_PAD_V = 2;

interface Props {
  edits: PendingEdits;
  /** Unique within the sheet — "step:3", "prep:0:title". See `PendingEdits`. */
  editKey: string;
  value: string;
  onCommit: (next: string) => void;
  /**
   * Whether committing an emptied field means anything. False (the default)
   * reverts a blank rather than saving it, which is right for a field whose
   * row can't exist without it — a step with no text, an ingredient with no
   * name. True is for a field whose blank is a real value, like an
   * ingredient's quantity ("empty when the recipe didn't say").
   */
  allowEmpty?: boolean;
  textStyle?: StyleProp<TextStyle>;
  placeholder?: string;
  accessibilityLabel: string;
  maxLength?: number;
  /** A step is a paragraph; a name is a line. Only affects the input. */
  multiline?: boolean;
  numberOfLines?: number;
  /** Left at the RN default (sentences) unless a field's content wants otherwise — a URL doesn't. */
  autoCapitalize?: TextInputProps['autoCapitalize'];
  keyboardType?: TextInputProps['keyboardType'];
  /**
   * The chip takes the whole width of its parent (a `flex: 1` item in a row)
   * instead of hugging its text. For a field that sits in a form beside a label
   * rather than inside a sentence: its box is then the same size read or
   * editing, whatever is typed, so a long value scrolls inside it rather than
   * resizing the row or being cut off by a neighbour.
   */
  fill?: boolean;
}

/**
 * Tap-to-edit text, generalised out of `ExtractedIngredientRow` (#1618) so the
 * whole import review list can be corrected in place rather than only its
 * ingredient names and amounts. Same behaviour it always had: tapping the text
 * turns it into a field, blur or return commits, and an emptied field reverts
 * unless the caller says a blank means something.
 *
 * The read state is a filled chip and the open field is that same chip with
 * its border coloured in — see the styles below for why the cue has to be a
 * fill rather than the underline it started as.
 *
 * It registers its own pending draft with the sheet's `PendingEdits` registry,
 * so an edit still being typed when Add is tapped lands rather than being
 * dropped — read that hook's note for why the resolver returns a value instead
 * of committing.
 *
 * **The input never inherits `lineHeight`.** RN maps it onto iOS's paragraph
 * style with no compensating baseline offset, so the glyphs sit low in the box
 * while the caret stays centred. The caller's `textStyle` is meant to be the
 * same style the surrounding read-only text uses, and a step's does carry a
 * `lineHeight` — so this strips it and keeps the height it implied as a
 * `minHeight` instead, which is what stops the row resizing as it flips into
 * edit mode.
 */
export function InlineEditableText({
  edits, editKey, value, onCommit, allowEmpty = false, textStyle,
  placeholder, accessibilityLabel, maxLength, multiline = false, numberOfLines,
  autoCapitalize, keyboardType, fill = false,
}: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  // Captured from the read chip's own layout, so the field opens at the
  // width its committed value already reads at instead of an unconstrained
  // native measure. Without this, a chip inside a flex-wrap row (the recipe
  // source fields) resizes on every keystroke as the input's intrinsic
  // content width changes, which reflows every sibling in the row along with
  // it — the field being typed into, and the ones next to it, visibly shift
  // with each character. Holding the width at the value the box already had
  // as a floor stops that for anything that still fits. It is a floor and not
  // a fixed width because a fixed one hid the end of a longer value being
  // typed ("Molinar" for "Molinaro"); past the floor the box grows with the
  // text, up to the row's own width (`maxWidth` in `input`).
  const [chipWidth, setChipWidth] = useState<number | undefined>(undefined);

  // Mirrors commit()'s validation exactly, so what the registry reports
  // pending is precisely what a commit would have written.
  const resolvePending = (): string | null => {
    if (!editing) return null;
    const trimmed = draft.trim();
    if (!allowEmpty && !trimmed) return null;
    return trimmed === value ? null : trimmed;
  };
  useRegisterPendingEdit(edits, editKey, resolvePending);

  const commit = () => {
    // onSubmitEditing fires onBlur behind it, and unmounting the field fires
    // onBlur again — guard so one edit writes once.
    if (!editing) return;
    setEditing(false);
    const trimmed = draft.trim();
    if (!allowEmpty && !trimmed) return;
    if (trimmed === value) return;
    onCommit(trimmed);
  };

  const inputStyle = useMemo(() => {
    const flat = StyleSheet.flatten(textStyle) ?? {};
    const { lineHeight, ...rest } = flat;
    return [rest, lineHeight ? { minHeight: lineHeight } : null];
  }, [textStyle]);

  if (editing) {
    return (
      <TextField
        style={[
          styles.input, inputStyle,
          fill ? styles.fill : chipWidth ? { minWidth: Math.max(chipWidth, 56) } : null,
        ]}
        value={draft}
        onChangeText={setDraft}
        onBlur={commit}
        onSubmitEditing={commit}
        autoFocus
        selectTextOnFocus
        maxLength={maxLength}
        multiline={multiline}
        // A multiline field keeps the return key as a newline; a single-line
        // one uses it to finish, which is the only way off a field whose row
        // sits under the keyboard.
        blurOnSubmit={!multiline}
        returnKeyType={multiline ? undefined : 'done'}
        autoCapitalize={autoCapitalize}
        keyboardType={keyboardType}
        accessibilityLabel={accessibilityLabel}
      />
    );
  }

  return (
    <TouchableOpacity
      style={fill ? styles.fill : undefined}
      activeOpacity={interaction.activeOpacity}
      onPress={() => { setDraft(value); setEditing(true); }}
      accessibilityRole="button"
      accessibilityLabel={`Edit ${accessibilityLabel}`}
    >
      <View style={[styles.readWrap, fill && styles.readWrapFill]} onLayout={e => setChipWidth(e.nativeEvent.layout.width)}>
        <Text style={[textStyle, !value && styles.placeholder]} numberOfLines={numberOfLines}>
          {value || placeholder || ''}
        </Text>
      </View>
    </TouchableOpacity>
  );
}

/** The same chip while its value is still on the way. `children` is a value about as long as the real one. */
export function InlineEditableGhost({ textStyle, fill = false, children }: {
  textStyle?: StyleProp<TextStyle>;
  fill?: boolean;
  children: string;
}) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={fill ? styles.fill : undefined}>
      <View style={[styles.readWrap, fill && styles.readWrapFill]}>
        <GhostText style={textStyle}>{children}</GhostText>
      </View>
    </View>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    // A filled chip is what says this text is tappable. It replaced a 1pt
    // dashed underline in `separator`, which measured about 1.3:1 against the
    // card it sat on and so read as no cue at all: the import review list's
    // fields were indistinguishable from the static text between them
    // ("Serves 4 Takes e.g. 45 min" is three of each), and an empty one was
    // indistinguishable from prose. Same treatment the ingredient row's
    // quantity had already hand-rolled for itself as `qtyPill`.
    //
    // It hugs its content rather than filling its parent, which only matters
    // in the column parents (an ingredient's name, a method step): a chip
    // stretched to a `flex: 1` body leaves a box wider than the words in it
    // on every short ingredient, and a ragged right edge reads as broken
    // rather than as a field.
    readWrap: {
      alignSelf: 'flex-start',
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.sm,
      // Transparent rather than absent, so edit mode below can colour the
      // same border in without the text moving a pixel either way.
      borderWidth: border.sm,
      borderColor: 'transparent',
      paddingHorizontal: CHIP_PAD_H,
      paddingVertical: CHIP_PAD_V,
    },
    readWrapFill: { alignSelf: 'stretch' },
    // A fill field's box, read or open: it claims the row's free width, with
    // `minWidth: 0` so a long value shrinks into it rather than pushing past.
    fill: { flex: 1, minWidth: 0 },
    // The same box with its border coloured in — the open field is the read
    // chip plus a focus ring, so flipping between them shifts nothing.
    // `minWidth` is what makes an emptied field typable: the inline ones sit
    // in row parents and are sized by their content, so a blank field would
    // otherwise open at zero width with nowhere to put the caret.
    input: {
      backgroundColor: colors.bgTertiary,
      borderRadius: radius.sm,
      borderWidth: border.sm,
      borderColor: colors.accent,
      paddingHorizontal: CHIP_PAD_H,
      paddingVertical: CHIP_PAD_V,
      minWidth: 56,
      maxWidth: '100%',
      margin: 0,
    },
    placeholder: { color: colors.textTertiary },
  });
}
