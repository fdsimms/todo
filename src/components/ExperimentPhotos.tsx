import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert, type GestureResponderEvent } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns/format';
import type { Experiment, ExperimentPhoto } from '../types';
import { useExperimentStore } from '../store/useExperimentStore';
import { ActionMenu } from './ActionMenu';
import { FadeInImage } from './FadeInImage';
import { PhotoViewer } from './PhotoViewer';
import { PillGroup } from './PillGroup';
import { HoverTouchable } from './HoverTouchable';
import { HelpText } from './HelpText';
import { useSheetMount } from '../hooks/useSheetMount';
import { useBusy } from '../hooks/useBusy';
import type { CardAnchor } from './CardSheet';
import { BusyIcon } from './BusyIcon';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, iconSize, interaction, type Colors } from '../theme';
import { sheetHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { afterMenuDismissed } from '../utils/sheetModal';
import { alertPermissionOff } from '../utils/permissionAlert';
import { confirmDelete } from '../utils/confirmDelete';
import { dayKeyToDate } from '../utils/dateUtils';
import { pickPhotoIntoFolder, storedFileName, type RecipePhotoSource } from '../utils/recipePhoto';
import {
  EXPERIMENT_PHOTO_FOLDER,
  comparePhotos,
  experimentPhotosOnDevice,
  photoRefusal,
  photosForAngle,
  trackedAngles,
} from '../utils/experimentPhotos';

const THUMB = 62;

interface Props {
  experiment: Experiment;
  todayKey: string;
}

type Shown = ExperimentPhoto & { uri: string };

const dayLabel = (photo: ExperimentPhoto) => format(dayKeyToDate(photo.dayKey), 'MMM d');

/**
 * An experiment's photo series on its page: one pill per angle, a before and
 * after for the chosen angle, and every photo of it in a strip that also adds
 * one. See `src/utils/experimentPhotos.ts` for where the files live and which
 * two photos are compared.
 *
 * Only for an experiment that tracks photos (`tracksPhotos`); the page decides.
 * A photo can be added before the experiment starts, which is how a baseline
 * is taken.
 */
export function ExperimentPhotos({ experiment, todayKey }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const addPhoto = useExperimentStore(s => s.addPhoto);
  const removePhoto = useExperimentStore(s => s.removePhoto);
  const angles = useMemo(() => trackedAngles(experiment), [experiment]);
  const [picked, setPicked] = useState(angles[0] ?? '');
  // The angle may have been removed in the sheet since this was chosen.
  const angle = angles.includes(picked) ? picked : (angles[0] ?? '');
  const [viewing, setViewing] = useState<number | null>(null);
  const [menuAnchor, setMenuAnchor] = useState<CardAnchor | null>(null);
  const mountViewer = useSheetMount(viewing !== null);
  const adding = useBusy();
  const mountMenu = useSheetMount(menuAnchor !== null);

  const onDevice: Shown[] = useMemo(() => experimentPhotosOnDevice(experiment.photos ?? []), [experiment.photos]);
  const series = useMemo(() => photosForAngle(onDevice, angle) as Shown[], [onDevice, angle]);
  const comparison = useMemo(
    () => comparePhotos(experiment, onDevice, angle, todayKey),
    [experiment, onDevice, angle, todayKey],
  );
  const uriOf = (photo: ExperimentPhoto) => series.find(p => p.name === photo.name)?.uri ?? '';

  const options = angles.map(name => ({
    key: name,
    label: name,
    selected: name === angle,
    onPress: () => { haptics.tap(); setPicked(name); },
  }));

  const pick = async (source: RecipePhotoSource) => {
    await afterMenuDismissed();
    const result = await pickPhotoIntoFolder(EXPERIMENT_PHOTO_FOLDER, source);
    if (result.status === 'canceled') return;
    if (result.status === 'denied') {
      alertPermissionOff(
        source === 'camera' ? 'Camera access is off' : 'Photo access is off',
        'Turn it on in Settings to add a photo to this experiment.',
      );
      return;
    }
    if (result.status === 'failed') {
      Alert.alert('Couldn’t add the photo', result.message);
      return;
    }
    const name = storedFileName(result.image.uri);
    if (!name) return;
    const refusal = photoRefusal(experiment, angle);
    if (refusal) { Alert.alert('Couldn’t add the photo', refusal); return; }
    haptics.success();
    addPhoto(experiment.id, { name, angle });
  };

  const confirmRemove = (photo: Shown) => {
    confirmDelete({
      title: 'Remove this photo?',
      message: `The ${angle} photo from ${dayLabel(photo)} is taken out of this experiment.`,
      onConfirm: () => removePhoto(experiment.id, photo.name),
    });
  };

  const compareShots = comparison
    ? [comparison.before, comparison.after].map((photo, i) => ({
      key: photo.name,
      uri: uriOf(photo),
      label: `${i === 0 ? 'Before' : 'Latest'} photo, ${dayLabel(photo)}. Tap to close.`,
      caption: `${i === 0 ? (comparison.beforeIs === 'baseline' ? 'Before' : 'First') : 'Latest'}, ${dayLabel(photo)}`,
    }))
    : [];

  return (
    <View>
      <Text style={styles.sectionTitle}>Photos</Text>
      {angles.length > 1 && (
        <View style={styles.angles}>
          <PillGroup options={options} noun="angle" />
        </View>
      )}
      <View style={styles.card}>
        {comparison ? (
          <>
            <View style={styles.compare}>
              {[comparison.before, comparison.after].map((photo, i) => (
                <TouchableOpacity
                  key={photo.name}
                  style={styles.compareCell}
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => { haptics.tap(); setViewing(i); }}
                  accessibilityRole="button"
                  accessibilityLabel={`${i === 0 ? (comparison.beforeIs === 'baseline' ? 'Before' : 'First') : 'Latest'} ${angle} photo, ${dayLabel(photo)}. Opens full size.`}
                >
                  <FadeInImage source={{ uri: uriOf(photo) }} style={styles.compareImage} resizeMode="cover" />
                  <View style={styles.caption}>
                    <Text style={styles.captionText}>
                      {i === 0 ? (comparison.beforeIs === 'baseline' ? 'Before' : 'First') : 'Latest'}, {dayLabel(photo)}
                    </Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
            <HelpText style={styles.hint}>
              {comparison.beforeIs === 'baseline'
                ? 'The last photo from before it started, next to the latest one.'
                : 'No photo from before it started, so this is the first one taken during it.'}
            </HelpText>
          </>
        ) : (
          <HelpText style={styles.hint}>
            {series.length === 0
              ? `No ${angle} photos yet. Take one now, ideally before it starts, to have something to compare with.`
              : 'Add another photo from after it starts to compare.'}
          </HelpText>
        )}
        <View style={styles.strip}>
          {series.map(photo => (
            <View key={photo.name} style={styles.thumbWrap}>
              <TouchableOpacity
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); setViewing(compareShots.length > 0 ? compareShots.length + series.indexOf(photo) : series.indexOf(photo)); }}
                onLongPress={() => { haptics.tap(); confirmRemove(photo); }}
                delayLongPress={interaction.delayLongPress}
                accessibilityRole="button"
                accessibilityLabel={`${angle} photo, ${dayLabel(photo)}. Opens full size. Hold to remove.`}
              >
                <FadeInImage source={{ uri: photo.uri }} style={styles.thumb} resizeMode="cover" />
                <Text style={styles.thumbDate}>{dayLabel(photo)}</Text>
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
            accessibilityLabel={`Add a ${angle} photo`}
          >
            {adding.busy
              ? <BusyIcon size={iconSize.md} color={colors.accentText} />
              : <Ionicons name="camera-outline" size={iconSize.md} color={colors.accentText} />}
          </HoverTouchable>
        </View>
        {series.length > 0 && <HelpText style={styles.hint}>Hold a photo to remove it. Photos stay on this phone and are included in backups.</HelpText>}
      </View>
      {mountMenu && <ActionMenu
        visible={menuAnchor !== null}
        title={`Add a ${angle} photo`}
        anchor={menuAnchor}
        actions={[
          { key: 'camera', label: 'Take a photo', icon: 'camera-outline', onPress: () => { void adding.run(() => pick('camera')); } },
          { key: 'library', label: 'Choose from library', icon: 'images-outline', onPress: () => { void adding.run(() => pick('library')); } },
        ]}
        onClose={() => setMenuAnchor(null)}
      />}
      {mountViewer && <PhotoViewer
        visible={viewing !== null}
        initialIndex={viewing ?? 0}
        title={`${experiment.label}, ${angle}`}
        shots={[
          ...compareShots,
          ...series.map(photo => ({
            key: `all-${photo.name}`,
            uri: photo.uri,
            label: `${angle} photo, ${dayLabel(photo)}. Tap to close.`,
            caption: dayLabel(photo),
          })),
        ]}
        sheetName="ExperimentPhotoViewer"
        onClose={() => setViewing(null)}
      />}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  sectionTitle: { ...sheetHead(colors), marginBottom: spacing.sm },
  angles: { marginBottom: spacing.sm },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  compare: { flexDirection: 'row', gap: spacing.sm },
  compareCell: { flex: 1 },
  compareImage: { width: '100%', aspectRatio: 3 / 4, borderRadius: radius.sm, backgroundColor: colors.bgTertiary },
  caption: {
    position: 'absolute', left: spacing.sm, bottom: spacing.sm,
    backgroundColor: colors.backdrop, borderRadius: radius.full,
    paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs,
  },
  captionText: { fontSize: font.xxs, color: colors.onFill },
  hint: { fontSize: font.xs, color: colors.textTertiary, marginTop: spacing.sm },
  strip: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.md },
  thumbWrap: { width: THUMB },
  thumb: { width: THUMB, height: THUMB * 4 / 3, borderRadius: radius.sm, backgroundColor: colors.bgTertiary },
  thumbDate: { fontSize: font.xxs, color: colors.textSecondary, textAlign: 'center', marginTop: spacing.xxs },
  add: {
    width: THUMB, height: THUMB * 4 / 3, borderRadius: radius.sm, backgroundColor: colors.bgTertiary,
    alignItems: 'center', justifyContent: 'center',
  },
});
