import React, { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { format } from 'date-fns/format';
import { useSettingsStore } from '../store/useSettingsStore';
import { EditorSheet } from './EditorSheet';
import { EditorRow } from './EditorRow';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { WhenPicker } from './WhenPicker';
import { TextField } from './TextField';
import { HelpText } from './HelpText';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { dayKeyOf, dayKeyToDate } from '../utils/dateUtils';
import { symptomDetailFor } from '../utils/symptomDetails';
import { BUTTON_LABEL } from '../copy/shared';

const NOTE_MAX_LENGTH = 500;

interface Props {
  visible: boolean;
  /** The symptom's display name; its record is matched through `symptomKey`. */
  name: string;
  onClose: () => void;
}

/**
 * The day a symptom started, the day the person wants it looked at by, and a note on it — see `docs/arch/mood-log.md`,
 * "A symptom's start date, note and see-a-doctor-by day".
 *
 * Both are optional and both can be cleared; a symptom with neither has no
 * record at all (`withSymptomDetail`). Saved by Done or by closing the sheet,
 * the way `MilestoneSheet` is, so there is no separate discard path to get wrong.
 */
export function SymptomDetailsSheet({ visible, name, onClose }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const details = useSettingsStore(s => s.symptomDetails);
  const setSymptomDetail = useSettingsStore(s => s.setSymptomDetail);

  const [startedOn, setStartedOn] = useState<string | null>(null);
  const [seeDoctorBy, setSeeDoctorBy] = useState<string | null>(null);
  const [resolvedOn, setResolvedOn] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // Which date the one picker is choosing, or null while it is closed.
  const [picking, setPicking] = useState<'startedOn' | 'seeDoctorBy' | 'resolvedOn' | null>(null);

  // Read the stored record when the sheet opens, not on every settings change,
  // so a sync arriving while it is open can't overwrite what is being typed.
  useEffect(() => {
    if (!visible) return;
    const current = symptomDetailFor(useSettingsStore.getState().symptomDetails, name);
    setStartedOn(current?.startedOn ?? null);
    setSeeDoctorBy(current?.seeDoctorBy ?? null);
    setResolvedOn(current?.resolvedOn ?? null);
    setNote(current?.note ?? '');
    setPicking(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, name]);

  const saveAndClose = () => {
    const current = symptomDetailFor(details, name);
    const nextNote = note.trim();
    // Only what changed is written, so opening the sheet and closing it leaves
    // the setting (and its sync stamp) alone.
    const changed = (current?.startedOn ?? null) !== startedOn
      || (current?.seeDoctorBy ?? null) !== seeDoctorBy
      || (current?.resolvedOn ?? null) !== resolvedOn
      || (current?.note ?? '') !== nextNote;
    if (changed) setSymptomDetail(name, { startedOn, seeDoctorBy, resolvedOn, note: nextNote || null });
    onClose();
  };

  const setters = { startedOn: setStartedOn, seeDoctorBy: setSeeDoctorBy, resolvedOn: setResolvedOn } as const;
  const pickingValue = picking === 'seeDoctorBy' ? seeDoctorBy : picking === 'resolvedOn' ? resolvedOn : startedOn;
  const pickingTitle = picking === 'seeDoctorBy' ? 'See a doctor by' : picking === 'resolvedOn' ? 'Went away' : 'Started';

  return (
    <EditorSheet
      visible={visible}
      onRequestClose={saveAndClose}
      rootStyle={styles.root}
      headerStyle={styles.header}
      scrollStyle={styles.scroll}
      scrollContentStyle={styles.scrollContent}
      header={
        <SheetHeader
          bare
          title={name}
          left={<SheetHeaderButton label={BUTTON_LABEL.done} onPress={saveAndClose} />}
        />
      }
      footer={
        <WhenPicker
          visible={picking !== null}
          value={pickingValue ? noonOf(pickingValue) : null}
          title={pickingTitle}
          showTimeOfDay={false}
          showSuggest={false}
          onConfirm={picked => {
            if (picked && picking) setters[picking](dayKeyOf(picked));
            setPicking(null);
          }}
          onClear={() => {
            if (picking) setters[picking](null);
            setPicking(null);
          }}
          onCancel={() => setPicking(null)}
        />
      }
    >
      <EditorRow
        icon="calendar-outline"
        label="Started"
        hint="The day it began, if you know"
        value={startedOn ? format(dayKeyToDate(startedOn), 'EEE, MMM d, yyyy') : undefined}
        onPress={() => { haptics.tap(); setPicking('startedOn'); }}
        onClear={startedOn ? () => setStartedOn(null) : undefined}
      />
      <EditorRow
        icon="medkit-outline"
        label="See a doctor by"
        hint="The day you want it looked at if it hasn’t gone away"
        value={seeDoctorBy ? format(dayKeyToDate(seeDoctorBy), 'EEE, MMM d, yyyy') : undefined}
        onPress={() => { haptics.tap(); setPicking('seeDoctorBy'); }}
        onClear={seeDoctorBy ? () => setSeeDoctorBy(null) : undefined}
      />
      <EditorRow
        icon="checkmark-circle-outline"
        label="Went away"
        hint="Stops the reminders for this symptom"
        value={resolvedOn ? format(dayKeyToDate(resolvedOn), 'EEE, MMM d, yyyy') : undefined}
        onPress={() => { haptics.tap(); setPicking('resolvedOn'); }}
        onClear={resolvedOn ? () => setResolvedOn(null) : undefined}
      />
      <TextField
        style={styles.textInput}
        value={note}
        onChangeText={setNote}
        placeholder="Where it is, what sets it off, what you’ve tried"
        placeholderTextColor={colors.textTertiary}
        maxLength={NOTE_MAX_LENGTH}
        multiline
        accessibilityLabel="Note"
      />
      <HelpText style={styles.hint}>
        Shown on this symptom’s page. Your check-ins keep their own notes.
      </HelpText>
    </EditorSheet>
  );
}

/** Noon on the day, the anchor `WhenPicker` gives a picked date, so a DST or zone edge can't move it a day. */
function noonOf(dayKey: string): Date {
  const d = dayKeyToDate(dayKey);
  d.setHours(12, 0, 0, 0);
  return d;
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
  },
  scroll: { flex: 1 },
  scrollContent: { padding: spacing.md, paddingBottom: 120 },
  textInput: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
    color: colors.text,
    fontSize: font.md,
    minHeight: 100,
    textAlignVertical: 'top',
    marginTop: spacing.md,
  },
  hint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    lineHeight: 17,
    paddingHorizontal: spacing.sm,
    marginTop: spacing.sm,
    marginBottom: spacing.md,
  },
});
