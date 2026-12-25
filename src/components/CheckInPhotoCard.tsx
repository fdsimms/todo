import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, type GestureResponderEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ActionMenu } from './ActionMenu';
import { FadeInImage } from './FadeInImage';
import { HoverTouchable } from './HoverTouchable';
import { HelpText } from './HelpText';
import { PillGroup } from './PillGroup';
import { useSheetMount } from '../hooks/useSheetMount';
import { useBusy } from '../hooks/useBusy';
import type { CardAnchor } from './CardSheet';
import { BusyIcon } from './BusyIcon';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, iconSize, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { afterMenuDismissed } from '../utils/sheetModal';
import { alertPermissionOff } from '../utils/permissionAlert';
import { pickPhotoIntoFolder, storedFileName, storedFileUri, type RecipePhotoSource } from '../utils/recipePhoto';
import { EXPERIMENT_PHOTO_FOLDER, type PhotoTarget } from '../utils/experimentPhotos';

/** A photo taken in the sheet, filed under its experiment when the check-in is saved. */
export interface StagedPhoto {
  name: string;
  experimentId: string;
  angle: string;
}

interface Props {
  targets: readonly PhotoTarget[];
  staged: readonly StagedPhoto[];
  onChange: (next: StagedPhoto[]) => void;
}

const THUMB = 62;

/**
 * The photo section of the check-in sheet (the sheet draws the card and its label): pick which experiment angle the picture is for,
 * take or choose it, and it is filed with the check-in on Save (see
 * `fileStagedPhotos`). Shown only while some experiment tracks photos and is
 * not over (`photoTargets`). A removed or abandoned photo leaves its file for
 * the launch sweep, as every other photo here does (`experimentPhotos.ts`).
 */
export function CheckInPhotoCard({ targets, staged, onChange }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [pickedKey, setPickedKey] = useState<string | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<CardAnchor | null>(null);
  const mountMenu = useSheetMount(menuAnchor !== null);
  const adding = useBusy();

  const keyOf = (t: PhotoTarget) => `${t.experimentId}:${t.angle}`;
  const target = targets.find(t => keyOf(t) === pickedKey) ?? targets[0];
  if (!target) return null;
  const several = new Set(targets.map(t => t.experimentId)).size > 1;

  const options = targets.map(t => ({
    key: keyOf(t),
    label: several ? `${t.angle} for ${t.experimentLabel}` : t.angle,
    selected: keyOf(t) === keyOf(target),
    onPress: () => { haptics.tap(); setPickedKey(keyOf(t)); },
  }));

  const pick = async (source: RecipePhotoSource) => {
    await afterMenuDismissed();
    const result = await pickPhotoIntoFolder(EXPERIMENT_PHOTO_FOLDER, source);
    if (result.status === 'canceled') return;
    if (result.status === 'denied') {
      alertPermissionOff(
        source === 'camera' ? 'Camera access is off' : 'Photo access is off',
        'Turn it on in Settings to add a photo to this check-in.',
      );
      return;
    }
    if (result.status === 'failed') {
      Alert.alert('Couldn’t add the photo', result.message);
      return;
    }
    const name = storedFileName(result.image.uri);
    if (!name) return;
    haptics.success();
    onChange([...staged, { name, experimentId: target.experimentId, angle: target.angle }]);
  };

  return (
    <View>
      {(targets.length > 1) && <PillGroup options={options} noun="angle" />}
      <HelpText style={styles.hint}>
        {`For ${target.experimentLabel}${targets.length === 1 ? `, ${target.angle}` : ''}`}
      </HelpText>
      <View style={styles.strip}>
        {staged.map(photo => (
          <View key={photo.name} style={styles.thumbWrap}>
            <FadeInImage source={{ uri: storedFileUri(EXPERIMENT_PHOTO_FOLDER, photo.name) }} style={styles.thumb} resizeMode="cover" />
            <TouchableOpacity
              style={styles.remove}
              onPress={() => { haptics.tap(); onChange(staged.filter(p => p.name !== photo.name)); }}
              hitSlop={8}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="button"
              accessibilityLabel={`Remove the ${photo.angle} photo`}
            >
              <Ionicons name="close" size={12} color={colors.onFill} />
            </TouchableOpacity>
          </View>
        ))}
        <HoverTouchable
          style={styles.add}
          onPress={(e: GestureResponderEvent) => {
            haptics.tap();
            setMenuAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
          }}
          activeOpacity={interaction.activeOpacity}
          disabled={adding.busy}
          accessibilityState={{ disabled: adding.busy, busy: adding.busy }}
          accessibilityRole="button"
          accessibilityLabel={`Add a ${target.angle} photo`}
        >
          {adding.busy
            ? <BusyIcon size={iconSize.md} color={colors.accentText} />
            : <Ionicons name="camera-outline" size={iconSize.md} color={colors.accentText} />}
        </HoverTouchable>
      </View>
      <HelpText style={styles.hint}>Filed under the experiment when you save. Stays on this phone.</HelpText>
      {mountMenu && <ActionMenu
        visible={menuAnchor !== null}
        title={`Add a ${target.angle} photo`}
        anchor={menuAnchor}
        actions={[
          { key: 'camera', label: 'Take a photo', icon: 'camera-outline', onPress: () => { void adding.run(() => pick('camera')); } },
          { key: 'library', label: 'Choose from library', icon: 'images-outline', onPress: () => { void adding.run(() => pick('library')); } },
        ]}
        onClose={() => setMenuAnchor(null)}
      />}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  hint: { fontSize: font.xs, color: colors.textTertiary, marginTop: spacing.sm },
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  thumbWrap: { width: THUMB, height: THUMB * 4 / 3 },
  thumb: { width: THUMB, height: THUMB * 4 / 3, borderRadius: radius.sm, backgroundColor: colors.bgTertiary },
  remove: {
    position: 'absolute', top: -6, right: -6, width: 20, height: 20, borderRadius: radius.full,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.backdrop,
  },
  add: {
    width: THUMB, height: THUMB * 4 / 3, borderRadius: radius.sm, backgroundColor: colors.bgTertiary,
    alignItems: 'center', justifyContent: 'center',
  },
});
