import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, Alert, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CardSheet, useCardSheet } from './CardSheet';
import { SheetHeaderButton } from './SheetHeaderButton';
import { FieldError } from './FieldError';
import { TextField } from './TextField';
import { FieldClearButton } from './FieldClearButton';
import { CountStepper } from './CountStepper';
import { MinutesSegments } from './MinutesSegments';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { usePlaceSuggestions } from '../hooks/usePlaceSuggestions';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { fieldLabel } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { alertPermissionOff } from '../utils/permissionAlert';
import { requestLocationPermission } from '../utils/weatherLocation';
import { placeLocationText, placeRowTitle, placeSubtitle, type PlaceResult } from '../utils/places';
import { editSavedPlace, addSavedPlace, savedPlaceNameTaken, type SavedPlace } from '../utils/savedPlaces';
import { editSavedEvent, savedEventTitleTaken, type SavedEvent } from '../utils/savedEvents';
import { ALERT_CHOICES, describeAlert } from '../utils/quickEventSave';
import { HelpText } from './HelpText';
import { Toggle } from './Toggle';
import { BusyIcon } from './BusyIcon';
import { BUTTON_LABEL } from '../copy/shared';

type Pin = { latitude: number; longitude: number } | null;

interface PlaceFieldProps {
  text: string;
  onChangeText: (text: string) => void;
  /** Set when a suggestion is picked; cleared as soon as the text is typed over. */
  onPickPlace: (pin: Pin) => void;
  picked: boolean;
  placeholder: string;
  accessibilityLabel: string;
}

/**
 * An address field with Apple Maps suggestions under it. Picking one writes
 * the same text a new event's location gets (`placeLocationText`) and hands
 * back its pin. Suggestions answer to the same `placeSuggestionsEnabled`
 * switch as the new-event card, so with it off this is a plain text field.
 */
export function PlaceAddressField({ text, onChangeText, onPickPlace, picked, placeholder, accessibilityLabel }: PlaceFieldProps) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { results, searching } = usePlaceSuggestions(text, !picked);

  const pick = (place: PlaceResult) => {
    haptics.tap();
    onChangeText(placeLocationText(place));
    onPickPlace({ latitude: place.latitude, longitude: place.longitude });
  };

  return (
    <>
      <View style={styles.addressWrap}>
        <TextField
          style={[styles.input, styles.addressInput]}
          value={text}
          onChangeText={next => { onChangeText(next); onPickPlace(null); }}
          placeholder={placeholder}
          placeholderTextColor={colors.textTertiary}
          returnKeyType="done"
          accessibilityLabel={accessibilityLabel}
        />
        {searching && (
          <View style={styles.addressBusy} pointerEvents="none">
            <BusyIcon size={iconSize.sm} color={colors.textTertiary} />
          </View>
        )}
        <FieldClearButton
          query={text}
          onClear={() => { onChangeText(''); onPickPlace(null); }}
          style={styles.addressClear}
        />
      </View>
      {results.length > 0 && (
        <View style={styles.placeList}>
          {results.map((place, index) => {
            const subtitle = placeSubtitle(place);
            return (
              <TouchableOpacity
                key={`${place.latitude},${place.longitude},${index}`}
                style={[styles.placeRow, index > 0 && styles.placeRowRuled]}
                onPress={() => pick(place)}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={`Use ${placeLocationText(place)}`}
              >
                <Text style={styles.placeName} numberOfLines={2}>{placeRowTitle(place)}</Text>
                {subtitle && <Text style={styles.placeAddress} numberOfLines={2}>{subtitle}</Text>}
              </TouchableOpacity>
            );
          })}
        </View>
      )}
    </>
  );
}

interface PlaceSheetProps {
  visible: boolean;
  /** The place being edited, or `'new'`; null while the sheet is closed. */
  subject: SavedPlace | 'new' | null;
  places: readonly SavedPlace[];
  /** The list with the change made. The host writes it. */
  onSave: (next: SavedPlace[]) => void;
  onClose: () => void;
}

/** Name and address for one saved place, from Settings. The new-event card is the other way in. */
export function SavedPlaceSheet({ visible, subject: liveSubject, places, onSave, onClose }: PlaceSheetProps) {
  const subject = useSheetSubject(liveSubject);
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const card = useCardSheet();
  const finish = (after?: () => void) => card.close(() => { after?.(); onClose(); });

  const [name, setName] = useState('');
  const [text, setText] = useState('');
  const [pin, setPin] = useState<Pin>(null);
  const [moodTag, setMoodTag] = useState(false);

  // Typing over the address drops its pin, and a place with no pin has nothing
  // to be near, so the mood log switch goes off with it.
  const changePin = (next: Pin) => {
    setPin(next);
    if (!next) setMoodTag(false);
  };

  // The switch is the one place location is asked for: the mood log only ever
  // reads it when a place has this on.
  const toggleMoodTag = async (next: boolean) => {
    haptics.tap();
    if (!next) { setMoodTag(false); return; }
    const granted = await requestLocationPermission();
    if (!granted) {
      alertPermissionOff(
        'Location is off',
        'Allow Location for dundundun in Settings to suggest this place in the mood log.',
      );
      return;
    }
    setMoodTag(true);
  };

  // Reseeds on each open: the subject outlives a close, so keying on it alone
  // would hand back last time's half-typed edit.
  useEffect(() => {
    if (!visible || !subject) return;
    const existing = subject === 'new' ? null : subject;
    setName(existing?.name ?? '');
    setText(existing?.text ?? '');
    setPin(existing && existing.latitude !== null && existing.longitude !== null
      ? { latitude: existing.latitude, longitude: existing.longitude }
      : null);
    setMoodTag(existing?.moodTag ?? false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, subject === 'new' ? 'new' : subject?.id]);

  if (!subject) return null;
  const isNew = subject === 'new';
  // Said under the name as it is typed, from the rule `editSavedPlace` refuses
  // on (a loose match, so "home" is "Home"); a place keeping its own name is
  // not a clash with itself.
  const nameTaken = savedPlaceNameTaken(places, isNew ? null : subject.id, name);

  const save = () => {
    if (!name.trim() || !text.trim()) {
      Alert.alert('Name and address needed', 'Enter a name and the address it stands for.');
      return;
    }
    if (nameTaken) { haptics.error(); return; }
    const input = { name, text, place: pin, moodTag };
    const next = isNew ? addSavedPlace(places, input) : editSavedPlace(places, subject.id, input);
    haptics.success();
    finish(() => onSave(next));
  };

  return (
    <CardSheet name="SavedPlaceSheet" visible={visible} controller={card} onRequestClose={() => finish()}>
      <ScrollView keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={() => finish()} />
        <Text style={styles.headerTitle}>{isNew ? 'New place' : 'Edit place'}</Text>
        <SheetHeaderButton label={BUTTON_LABEL.save} onPress={save} disabled={nameTaken} />
      </View>
      <View style={styles.body}>
        <Text style={styles.fieldLabel}>Name</Text>
        <TextField
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="e.g. Home"
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="words"
          returnKeyType="next"
          accessibilityLabel="Place name"
        />
        {nameTaken && <FieldError>Another saved place has that name.</FieldError>}
        <Text style={[styles.fieldLabel, styles.fieldLabelSpaced]}>Address</Text>
        <PlaceAddressField
          text={text}
          onChangeText={setText}
          onPickPlace={changePin}
          picked={pin !== null}
          placeholder="Search or type an address"
          accessibilityLabel="Place address"
        />
        <HelpText style={styles.hint}>Typing the name in a new event’s location fills in this address.</HelpText>
        <TouchableOpacity
          style={styles.switchRow}
          activeOpacity={interaction.activeOpacity}
          disabled={!pin}
          onPress={() => { haptics.tap(); void toggleMoodTag(!moodTag); }}
          accessibilityRole="switch"
          accessibilityState={{ checked: moodTag, disabled: !pin }}
          accessibilityLabel="Suggest in mood log"
        >
          <View style={styles.switchText}>
            <Text style={styles.switchLabel}>Suggest in mood log</Text>
            <Text style={styles.switchHint}>
              {pin
                ? `A new mood entry made here starts with “At ${name.trim() || 'this place'}” picked. Your location is read only then and never leaves this phone.`
                : 'Pick an address from the suggestions to turn this on.'}
            </Text>
          </View>
          <Toggle value={moodTag} style={!pin && styles.switchDisabled} />
        </TouchableOpacity>
      </View>
      </ScrollView>
    </CardSheet>
  );
}

interface EventSheetProps {
  visible: boolean;
  /** The event being edited, or `'new'`; null while the sheet is closed. */
  subject: SavedEvent | 'new' | null;
  events: readonly SavedEvent[];
  onSave: (next: SavedEvent[]) => void;
  onClose: () => void;
}

const NO_ALERT = -1;

/** A typed alert runs from a minute to a week before the event. */
const ALERT_RANGE = { min: 1, max: 7 * 24 * 60 };
const DEFAULT_LENGTH_MINUTES = 60;

/**
 * Title, location, length and alert for one saved event, from Settings.
 * The calendar, availability, booking interval and last start are kept as they
 * were: the interval has its own stepper on the list, and the rest follow from
 * adding the event again.
 */
export function SavedEventSheet({ visible, subject: liveSubject, events, onSave, onClose }: EventSheetProps) {
  const subject = useSheetSubject(liveSubject);
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const card = useCardSheet();
  const finish = (after?: () => void) => card.close(() => { after?.(); onClose(); });

  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [pin, setPin] = useState<Pin>(null);
  const [length, setLength] = useState<number | null>(DEFAULT_LENGTH_MINUTES);
  const [alert, setAlert] = useState<number>(NO_ALERT);

  useEffect(() => {
    if (!visible || !subject) return;
    const existing = subject === 'new' ? null : subject;
    setTitle(existing?.title ?? '');
    setLocation(existing?.location ?? '');
    setPin(existing?.place ?? null);
    setLength(existing ? existing.durationMinutes : DEFAULT_LENGTH_MINUTES);
    setAlert(existing?.alertMinutes ?? NO_ALERT);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, subject === 'new' ? 'new' : subject?.title]);

  const alertPresets = useMemo(() => [
    { value: null, label: 'None' },
    ...ALERT_CHOICES.map(m => ({ value: m, label: describeAlert(m, length === null) })),
  ], [length]);

  if (!subject) return null;
  const isNew = subject === 'new';
  // Said under the title as it is typed, from the rule `editSavedEvent`
  // refuses on; an event keeping its own title is not a clash with itself.
  const titleTaken = savedEventTitleTaken(events, isNew ? null : subject.title, title);

  const save = () => {
    if (!title.trim()) {
      Alert.alert('Title needed', 'Enter a title to identify this event.');
      return;
    }
    if (titleTaken) { haptics.error(); return; }
    const next = editSavedEvent(events, isNew ? null : subject.title, {
      title,
      location: location.trim() || null,
      place: location.trim() ? pin : null,
      durationMinutes: length,
      alertMinutes: alert === NO_ALERT ? null : alert,
    }, Date.now());
    if (!next) { haptics.error(); return; }
    haptics.success();
    finish(() => onSave(next));
  };

  return (
    <CardSheet name="SavedEventSheet" visible={visible} controller={card} onRequestClose={() => finish()}>
      <ScrollView keyboardShouldPersistTaps="handled" bounces={false} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        <SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={() => finish()} />
        <Text style={styles.headerTitle}>{isNew ? 'New favorite event' : 'Edit favorite event'}</Text>
        <SheetHeaderButton label={BUTTON_LABEL.save} onPress={save} disabled={titleTaken} />
      </View>
      <View style={styles.body}>
        <Text style={styles.fieldLabel}>Title</Text>
        <TextField
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="e.g. Optometrist"
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="words"
          returnKeyType="next"
          accessibilityLabel="Event title"
        />
        {titleTaken && <FieldError>Another favorite event has that title.</FieldError>}
        <Text style={[styles.fieldLabel, styles.fieldLabelSpaced]}>Location</Text>
        <PlaceAddressField
          text={location}
          onChangeText={setLocation}
          onPickPlace={setPin}
          picked={pin !== null}
          placeholder="Optional"
          accessibilityLabel="Event location"
        />
        <Text style={[styles.fieldLabel, styles.fieldLabelSpaced]}>Length</Text>
        <CountStepper
          value={length}
          onChange={setLength}
          min={15}
          max={24 * 60}
          step={15}
          allowNull
          start={DEFAULT_LENGTH_MINUTES}
          emptyLabel="All day"
          format={n => (n < 60 ? `${n} min` : n % 60 === 0 ? `${n / 60} hr` : `${Math.floor(n / 60)} hr ${n % 60} min`)}
          label="Event length"
        />
        <Text style={[styles.fieldLabel, styles.fieldLabelSpaced]}>Alert</Text>
        <MinutesSegments
          presets={alertPresets}
          value={alert === NO_ALERT ? null : alert}
          onChange={minutes => setAlert(minutes ?? NO_ALERT)}
          range={ALERT_RANGE}
          describe={minutes => describeAlert(minutes, length === null)}
          columns={3}
          label="Alert"
        />
      </View>
      </ScrollView>
    </CardSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingTop: spacing.md, paddingBottom: spacing.smd,
  },
  headerTitle: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold },
  body: { padding: spacing.md },
  fieldLabel: {
    ...fieldLabel(colors),
    paddingHorizontal: spacing.xs,
    marginBottom: spacing.sm,
  },
  fieldLabelSpaced: { marginTop: spacing.lg },
  input: {
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    minHeight: 44,
    color: colors.text,
    fontSize: font.md,
  },
  addressWrap: { justifyContent: 'center' },
  // Room for the clear button and, beside it, the spinner while places are looked up.
  addressInput: { paddingRight: spacing.md + (iconSize.sm + spacing.sm) * 2 },
  addressClear: { position: 'absolute', right: spacing.md },
  addressBusy: { position: 'absolute', right: spacing.md + iconSize.sm + spacing.sm },
  hint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    paddingHorizontal: spacing.xs,
    marginTop: spacing.md,
  },
  switchRow: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginTop: spacing.lg,
  },
  switchText: { flex: 1 },
  switchDisabled: { opacity: 0.4 },
  switchLabel: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.medium },
  switchHint: { color: colors.textSecondary, fontSize: font.xs, marginTop: spacing.xxs },
  placeList: {
    backgroundColor: colors.bgTertiary,
    borderRadius: radius.md,
    marginTop: spacing.sm,
    overflow: 'hidden',
  },
  placeRow: { paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
  placeRowRuled: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  placeName: { color: colors.text, fontSize: font.md },
  placeAddress: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.xxs },
});
