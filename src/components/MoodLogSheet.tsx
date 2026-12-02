import React, { useState, useEffect, useMemo, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { format } from 'date-fns/format';
import { isSameDay } from 'date-fns/isSameDay';
import type { LoggedSymptom, MoodChange, MoodLevel, MoodLog } from '../types';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, type Colors } from '../theme';
import { useAfterSheetDismiss } from '../hooks/useAfterSheetDismiss';
import { haptics } from '../utils/haptics';
import { confirmDelete } from '../utils/confirmDelete';
import { animateLayout } from '../utils/layoutAnimation';
import {
  DEFAULT_CONTEXT_TAGS,
  MOOD_CHANGES,
  MOOD_LEVELS,
  asksChange,
  changeAnchorFor,
  describeChangeAnchor,
  SYMPTOM_SEVERITIES,
  contextTagVocabulary,
  cycleSymptom,
  contextTagKey,
  moodLabel,
  renamedContextTags,
  seededContextTags,
  severityLabel,
  symptomKey,
  symptomVocabulary,
  withContextTag,
  ratingOf,
  withRating,
  withSymptom,
  withoutContextTag,
  withoutSymptom,
} from '../utils/moodLog';
import { isPinnedSymptom, togglePinnedSymptom } from '../utils/pinnedSymptoms';
import { restingRatingForSeverity } from '../utils/ratingSlider';
import { useMoodStore } from '../store/useMoodStore';
import { useTaskStore } from '../store/useTaskStore';
import { dayKeyOf, getCurrentDayStart, getDayStart, getLogicalToday } from '../utils/dateUtils';
import { isAwayOn } from '../utils/awayDates';
import { moodPlaceTagNow } from '../utils/moodPlaceNow';
import { moodDayOffersFor } from '../utils/moodDayOffers';
import { useSettingsStore } from '../store/useSettingsStore';
import { EditorSheet } from './EditorSheet';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { SegmentedControl } from './SegmentedControl';
import { MoodFace } from './MoodFace';
import { PillGroup } from './PillGroup';
import { EditorRow } from './EditorRow';
import { WhenPicker } from './WhenPicker';
import { TextField } from './TextField';
import { InlineAction } from './InlineAction';
import { HelpText } from './HelpText';
import { NameSheet, type NameRequest } from './NameSheet';
import { RatingSlider } from './RatingSlider';
import { ActionMenu, type ActionMenuAction } from './ActionMenu';
import { BUTTON_LABEL } from '../copy/shared';
import { CheckInPhotoCard, type StagedPhoto } from './CheckInPhotoCard';
import { addDays } from 'date-fns/addDays';
import { useFoodLogStore } from '../store/useFoodLogStore';
import { useFastStore } from '../store/useFastStore';
import { activeFast } from '../utils/fasting';
import { isWaterEntry } from '../utils/waterLog';
import { FOOD_LOG_IN_USE_DAYS, asksAboutFood, foodReminderText, hoursSinceLastFood } from '../utils/moodFoodReminder';
import { navigateToTabWithBack } from '../navigation/navigationRef';
import { useExperimentStore } from '../store/useExperimentStore';
import { photoTargets } from '../utils/experimentPhotos';

const NOTE_MAX_LENGTH = 500;

/** Noon on a picked day — see the note at the call site. */
/**
 * Accent, orange, red for mild, moderate and severe. Mild keeps the accent every
 * picked pill has (undefined), since the theme has no neutral-warm colour and
 * green reads as "good". The `…Fill` hues keep white text readable.
 */
function severityFill(severity: number, colors: Colors): string | undefined {
  if (severity >= 3) return colors.redFill;
  if (severity === 2) return colors.orangeFill;
  return undefined;
}

function noonOn(day: Date): Date {
  const at = new Date(day);
  at.setHours(12, 0, 0, 0);
  return at;
}

/** Whether two tag lists are the same picks in the same order. */
function sameTags(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((t, i) => t === b[i]);
}

/** "Today" for the common case, an actual date once you have moved off it. */
function dayLabel(day: Date): string {
  return isSameDay(day, getLogicalToday()) ? 'Today' : format(day, 'EEE, MMM d');
}

interface Props {
  visible: boolean;
  /** The entry being edited, or null to record a new one. */
  editing?: MoodLog | null;
  /**
   * A new entry's mood or symptom, picked before the sheet opens (search's
   * "feeling tired"). Offered exactly as a tap would be, so it comes back off
   * with one more. Ignored when editing.
   */
  prefill?: MoodLogPrefill | null;
  onClose: () => void;
}

/**
 * Writing down how you're doing — the one way into the mood log.
 *
 * An `EditorSheet` rather than a page sheet of its own, which also settles the
 * unsaved-changes question CLAUDE.md raises: `EditorSheet` is `fullScreen`, so
 * there is no swipe-down gesture to bypass Save with, and Cancel is the only
 * way out that discards.
 *
 * **Everything on it is optional, and that is the design.** Mood alone is a
 * complete entry, so is a symptom on a day you have no opinion about your
 * mood, and so is a bare note. A required field on a form somebody is asked to
 * fill in daily is how a daily form stops being filled in — and a mood the app
 * insisted on would be an invented number in every average on the Mood screen.
 * The only thing refused is an entry with nothing in it at all (see
 * `useMoodStore.addLog`), which is why Save is disabled rather than failing.
 *
 * The severity control appears per symptom only once that symptom is picked.
 * Asking for a severity up front would be a second question about a thing you
 * have not yet said you have.
 */
export interface MoodLogPrefill {
  mood: MoodLevel | null;
  symptom: string | null;
}

export function MoodLogSheet({ visible, editing = null, prefill = null, onClose }: Props) {
  const { hold: holdUntilDismissed, onDismiss } = useAfterSheetDismiss();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const logs = useMoodStore(s => s.logs);
  const addLog = useMoodStore(s => s.addLog);
  const updateLog = useMoodStore(s => s.updateLog);
  const registerLogUndo = useMoodStore(s => s.registerLogUndo);
  const deleteLog = useMoodStore(s => s.deleteLog);
  const renameContextTag = useMoodStore(s => s.renameContextTag);
  // What this offers a suggestion from — see docs/arch/mood-log.md. Other data
  // the app already has (a missed-heavy day, and so on) can follow the same
  // offer-don't-decide shape later without redesigning this.
  const vacationMode = useSettingsStore(s => s.vacationMode);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);

  const [mood, setMood] = useState<MoodLevel | null>(null);
  const [change, setChange] = useState<MoodChange | null>(null);
  const [symptoms, setSymptoms] = useState<LoggedSymptom[]>([]);
  const [contextTags, setContextTags] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<NameRequest | null>(null);
  // The symptom whose long-press menu is open, and whether a slider is being
  // dragged (the sheet's scroll view is off for that).
  const [symptomMenu, setSymptomMenu] = useState<string | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const pinnedSymptoms = useSettingsStore(s => s.pinnedSymptoms);
  const setPinnedSymptoms = useSettingsStore(s => s.setPinnedSymptoms);
  const [note, setNote] = useState('');
  // Whether the note field is showing. Folded away behind "Add a note" on a new
  // entry so the sheet leads with the mood; open from the start when the entry
  // being edited already has one.
  const [noteOpen, setNoteOpen] = useState(false);
  // Photos taken here, filed under their experiments on Save.
  const [stagedPhotos, setStagedPhotos] = useState<StagedPhoto[]>([]);
  const experiments = useExperimentStore(s => s.experiments);
  // Names typed into the pill grid this session. Held apart from the derived
  // vocabulary so a symptom you have just invented shows in the grid before it
  // has ever been saved — the vocabulary is read off saved entries, and
  // without this the pill you just created would vanish on the next render.
  const [drafted, setDrafted] = useState<string[]>([]);
  const [draftedContext, setDraftedContext] = useState<string[]>([]);
  // The context tags the sheet opened with (an entry's saved ones, or the
  // seed). They lead the grid so what was already picked is on screen without
  // scrolling, and they are a snapshot rather than the live selection so a tap
  // never moves a pill.
  const [openedContext, setOpenedContext] = useState<string[]>([]);
  // Same for symptoms: the names the sheet opened with lead the grid.
  const [openedSymptoms, setOpenedSymptoms] = useState<string[]>([]);
  // Which day is being recorded. Today unless you say otherwise — the common
  // case by a mile, and the only one before this row existed.
  const [day, setDay] = useState<Date>(() => getLogicalToday());
  const [pickerOpen, setPickerOpen] = useState(false);
  // What a new entry's context tags were seeded with, or null when editing.
  const seedRef = useRef<string[] | null>(null);
  // Where the phone was when the sheet opened, once that read lands. It arrives
  // after the sheet is up, so it is kept for a Day row moved back to today, and
  // `sheetSession` is what lets a read that outlives its sheet be dropped.
  const placeTagRef = useRef<string | null>(null);
  const sheetSession = useRef(0);
  const dayRef = useRef(day);
  dayRef.current = day;
  const contextTagsRef = useRef(contextTags);
  contextTagsRef.current = contextTags;

  // Reseeds on every open, including a reopen with the same props — a sheet
  // that handed back last night's half-filled form would be recording the
  // wrong day's feelings.
  useEffect(() => {
    if (!visible) return;
    const offered = editing ? null : prefill;
    setMood(editing?.mood ?? offered?.mood ?? null);
    setChange(editing?.change ?? null);
    const openingSymptoms = editing?.symptoms ?? (offered?.symptom ? withSymptom([], offered.symptom, 1) : []);
    setSymptoms(openingSymptoms);
    setOpenedSymptoms(openingSymptoms.map(s => s.name));
    // Offered, not decided: a new entry opens with "Vacation" pre-picked
    // while vacation mode is on, exactly as if you had tapped the pill
    // yourself, and it comes right back off with one more tap. Only for a
    // fresh entry — editing an old one must not silently add a tag to it (see
    // docs/arch/mood-log.md). Same offer for whatever context you already
    // gave an earlier check-in that day: a second entry the same day is usually
    // still under the same circumstances, so those tags start picked too,
    // rather than asking you to re-tap "Sick" for the fourth entry of a day
    // you're unwell.
    //
    // The seed is kept so moving the Day row can redo it for that day (see
    // pickDay): vacation mode is a fact about today, and an earlier entry's
    // tags are a fact about its own day.
    const seed = editing
      ? null
      : seededContextTags(logs, dayKeyOf(getCurrentDayStart()), {
        isToday: true, vacationMode, away: isAwayOn(getCurrentDayStart(), dayResetTime),
        offered: moodDayOffersFor(getCurrentDayStart(), true),
      });
    seedRef.current = seed;
    placeTagRef.current = null;
    const session = ++sheetSession.current;
    const openingTags = editing?.contextTags ?? seed ?? [];
    setContextTags(openingTags);
    setOpenedContext(openingTags);
    setNote(editing?.note ?? '');
    setNoteOpen(!!editing?.note);
    setStagedPhotos([]);
    setDrafted([]);
    setDraftedContext([]);
    setDay(getLogicalToday());
    setPickerOpen(false);
    // The place is read after the sheet is up and joins the seed when it lands:
    // a fix takes a moment and the sheet must not wait on it. Only a new entry
    // for today (a Day row moved elsewhere has no use for it), and dropped if
    // the sheet closed or reopened meanwhile.
    if (!editing) {
      void moodPlaceTagNow().then(tag => {
        if (!tag || sheetSession.current !== session) return;
        placeTagRef.current = tag;
        if (!isSameDay(dayRef.current, getLogicalToday())) return;
        const untouched = seedRef.current !== null && sameTags(contextTagsRef.current, seedRef.current);
        if (untouched) seedRef.current = withContextTag(seedRef.current!, tag);
        animateLayout();
        setContextTags(current => withContextTag(current, tag));
      });
    }
    // logs is deliberately not a dependency: it's read once, at the moment
    // the sheet opens, for the seed above. Depending on it would re-run this
    // reset on every store write while the sheet is open — including the
    // one this same save produces — and wipe out whatever you were mid-way
    // through entering.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, editing, prefill, vacationMode]);

  // Picking another day re-seeds the context tags for that day, but only while
  // they are still exactly the seed: once the user has tapped a tag on or off,
  // the set is theirs and moving the day leaves it alone.
  const pickDay = (picked: Date) => {
    setDay(picked);
    const seed = seedRef.current;
    if (!seed || !sameTags(contextTags, seed)) return;
    const isToday = isSameDay(picked, getLogicalToday());
    const next = seededContextTags(logs, dayKeyOf(picked), {
      isToday,
      vacationMode,
      away: isAwayOn(picked, dayResetTime),
      placeTag: placeTagRef.current,
      offered: moodDayOffersFor(picked, isToday),
    });
    seedRef.current = next;
    setContextTags(next);
  };

  const vocabulary = useMemo(() => symptomVocabulary(logs), [logs]);
  const pillNames = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    // What the sheet opened with, then what you have logged before, then what you have just typed, then
    // anything picked that is in neither (so a one-off can still be
    // un-picked). Picking must not reorder the grid: this used to put the
    // picked names first, so every tap moved the pill out from under the
    // finger and shuffled the rest. Nothing here changes while the sheet is
    // open except by adding to the end.
    for (const source of [openedSymptoms, vocabulary, drafted, symptoms.map(s => s.name)]) {
      for (const name of source) {
        const key = symptomKey(name);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        names.push(name);
      }
    }
    return names;
  }, [symptoms, vocabulary, drafted, openedSymptoms]);

  const contextVocabulary = useMemo(() => contextTagVocabulary(logs), [logs]);
  const contextPillNames = useMemo(() => {
    const seen = new Set<string>();
    const names: string[] = [];
    // The tags the sheet opened with come first (see openedContext), then the
    // same order as pillNames above, with the starter suggestions slotted in
    // ahead of what you type this session and behind everything real: what
    // you have actually used before should always outrank a generic prompt.
    // Picked tags come last and only matter when they are in none of these,
    // for the same no-reorder reason.
    for (const source of [openedContext, contextVocabulary, DEFAULT_CONTEXT_TAGS, draftedContext, contextTags]) {
      for (const name of source) {
        const key = contextTagKey(name);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        names.push(name);
      }
    }
    return names;
  }, [contextTags, contextVocabulary, draftedContext, openedContext]);

  const toggleContextTag = (name: string) => {
    haptics.tap();
    animateLayout();
    setContextTags(current =>
      current.some(t => contextTagKey(t) === contextTagKey(name))
        ? withoutContextTag(current, name)
        : withContextTag(current, name)
    );
  };

  /**
   * Fix a tag's spelling everywhere it was logged, not just here — the
   * vocabulary is derived from every entry (see `moodLog.ts`), so a typo
   * typed once otherwise sits in this grid forever with nothing to correct
   * it. If this entry (or a draft not yet saved) had the old text selected,
   * the corrected name stays selected in its place.
   */
  const renameTag = (name: string) => {
    setRenaming({
      title: 'Rename tag',
      initial: name,
      placeholder: 'Tag name',
      hint: `Changes every entry that has “${name}”.`,
      refusal: () => null,
      onSave: trimmed => {
        if (trimmed === name) return;
        haptics.success();
        renameContextTag(name, trimmed);
        setDraftedContext(current => current.map(t => (contextTagKey(t) === contextTagKey(name) ? trimmed : t)));
        setContextTags(current => renamedContextTags(current, name, trimmed));
      },
    });
  };

  const createContextTag = (name: string): string | null | void => {
    const trimmed = name.trim();
    if (!trimmed) return 'Give it a name.';
    if (contextPillNames.some(n => contextTagKey(n) === contextTagKey(trimmed))) {
      return 'You already have that one.';
    }
    setDraftedContext(current => [...current, trimmed]);
    animateLayout();
    setContextTags(current => withContextTag(current, trimmed));
  };

  const cycleSymptomPill = (name: string) => {
    haptics.tap();
    animateLayout();
    setSymptoms(current => cycleSymptom(current, name));
  };

  const removeSymptom = (name: string) => {
    haptics.tap();
    animateLayout();
    setSymptoms(current => withoutSymptom(current, name));
  };

  const rateSymptom = (name: string, rating: number) => {
    setSymptoms(current => withRating(current, name, rating));
  };

  // Opened by holding a symptom, a chip or a slider row. The menu and its
  // actions are built from the same `pinnedSymptoms` the sheet reads, so what
  // it offers is always the opposite of what the symptom is now.
  const menuActions = (name: string): ActionMenuAction[] => {
    const pinned = isPinnedSymptom(pinnedSymptoms, name);
    const picked = symptoms.some(s => symptomKey(s.name) === symptomKey(name));
    const actions: ActionMenuAction[] = [{
      key: 'pin',
      label: pinned ? 'Rate as Mild, Moderate or Severe' : 'Rate from 0 to 10',
      icon: pinned ? 'options-outline' : 'speedometer-outline',
      onPress: () => {
        animateLayout();
        setPinnedSymptoms(togglePinnedSymptom(pinnedSymptoms, name));
      },
    }];
    if (picked) actions.push({ key: 'remove', label: 'Remove from this entry', icon: 'close-circle-outline', destructive: true, onPress: () => removeSymptom(name) });
    return actions;
  };

  const createSymptom = (name: string): string | null | void => {
    const trimmed = name.trim();
    if (!trimmed) return 'Give it a name.';
    if (pillNames.some(n => symptomKey(n) === symptomKey(trimmed))) {
      return 'You already have that one.';
    }
    setDrafted(current => [...current, trimmed]);
    animateLayout();
    setSymptoms(current => withSymptom(current, trimmed, 1));
  };

  // What "since your last entry" is measured against. A new entry is measured
  // from now and only for today (a backdated day has no "last entry" to speak
  // of); an edit is measured from its own moment, never against itself. No
  // anchor, or a mood that differs from the anchor's, no question (`asksChange`),
  // except that an entry already holding an answer keeps showing it so it can be
  // seen and cleared. See `changeAnchorFor`.
  const changeAt = useMemo(
    () => (editing ? new Date(editing.loggedAt) : new Date()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [editing, visible],
  );
  const changeAnchor = useMemo(
    () => (!editing && !isSameDay(day, getLogicalToday()) ? null : changeAnchorFor(logs, changeAt, editing?.id)),
    [logs, changeAt, editing, day],
  );
  const showChange = asksChange(changeAnchor, mood) || !!editing?.change;
  // A pick made while the row was showing is dropped if it stops showing (the
  // Day row moved to a past day), so an answer is never saved unseen.
  const savedChange = showChange ? change : null;
  const photoChoices = useMemo(() => photoTargets(experiments, dayKeyOf(getLogicalToday())), [experiments]);

  // Hours since food was last logged, asked about only while this entry records
  // a low mood or a symptom, for a new entry about today. Read from the food
  // log when the question starts to apply, not subscribed to, so the card
  // doesn't move under a half-filled form. See `moodFoodReminder.ts`.
  const asksFood = !editing && isSameDay(day, getLogicalToday()) && asksAboutFood(mood, symptoms.length);
  const foodReminderHours = useMemo(() => {
    if (!visible || !asksFood) return null;
    const now = new Date();
    const startKey = dayKeyOf(getDayStart(addDays(now, -FOOD_LOG_IN_USE_DAYS), dayResetTime));
    const endKey = dayKeyOf(getDayStart(now, dayResetTime));
    const entries = useFoodLogStore.getState().recentEntries(startKey, endKey);
    return hoursSinceLastFood(entries, now, isWaterEntry, !!activeFast(useFastStore.getState().fasts));
    // The reading is a snapshot taken when the question starts to apply.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, asksFood, dayResetTime]);

  const openFoodLog = () => {
    haptics.tap();
    onClose();
    holdUntilDismissed(() => navigateToTabWithBack('FoodLog'));
  };

  const canSave = mood !== null || savedChange !== null || symptoms.length > 0 || contextTags.length > 0
    || note.trim().length > 0;

  const save = () => {
    if (!canSave) return;
    haptics.success();
    // Filed first: the experiment's page shows it as soon as the sheet is gone.
    for (const photo of stagedPhotos) useExperimentStore.getState().addPhoto(photo.experimentId, { name: photo.name, angle: photo.angle });
    if (editing) {
      // Held until the sheet has dismissed: an edit that drops the last entry
      // carrying a symptom makes the symptom page's "no longer exists" guard
      // replace its tree under the presented sheet.
      const id = editing.id;
      holdUntilDismissed(() => updateLog(id, { mood, change: savedChange, symptoms, contextTags, note }));
    } else {
      // Today records the actual moment; a backdated day records noon on it.
      // Noon rather than midnight for the reason StuckScreen parks its dates
      // there: a date on a day boundary can be dragged across it by a timezone
      // or a DST hour, and the one thing this entry must get right is which
      // day it belongs to.
      const isToday = isSameDay(day, getLogicalToday());
      const at = isToday ? undefined : noonOn(day);
      // The history behind the sheet gains a row; let it ease in as the sheet goes.
      animateLayout();
      const saved = addLog(mood, symptoms, note, at, contextTags, savedChange);
      if (saved) registerLogUndo(saved);
      // The saved entry answers the check-in task (recordTasks.ts), so its row
      // plays the tick and leaves. A backdated entry answers nothing, and the
      // request skips any task the entry doesn't answer.
      useTaskStore.getState().autoCompleteRecordTasks('moodLog');
    }
    onClose();
  };

  const moodOptions = MOOD_LEVELS.map(level => ({
    value: level.value as MoodLevel,
    // The face alone: five words across a phone width truncates to "Very…"
    // twice over, and the faces are the half anybody actually reads. The word
    // is spoken to screen readers and printed under the track once picked, so
    // it is never the only thing carrying the meaning. Faces fade only once
    // one is picked, so an empty choice reads as five open options.
    label: level.label,
    accessibilityLabel: level.label,
    node: (selected: boolean) => (
      <MoodFace level={level.value} size={iconSize.xl + 2} dimmed={mood !== null && !selected} />
    ),
  }));

  const requestDelete = () => {
    if (!editing) return;
    const id = editing.id;
    confirmDelete({
      title: 'Delete this entry?',
      message: 'It will be removed from your history and from every number on the Mood screen.',
      onConfirm: () => {
        haptics.warning();
        onClose();
        holdUntilDismissed(() => { animateLayout(); deleteLog(id); });
      },
    });
  };

  return (
    <EditorSheet
      visible={visible}
      onRequestClose={onClose}
      onDismiss={onDismiss}
      rootStyle={styles.root}
      headerStyle={styles.header}
      scrollStyle={styles.scroll}
      scrollContentStyle={styles.scrollContent}
      scrollEnabled={!scrubbing}
      header={
        <SheetHeader
          bare
          title={editing ? 'Edit entry' : 'How are you doing?'}
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={onClose} minWidth={64} />}
          right={<SheetHeaderButton label={BUTTON_LABEL.save} onPress={save} disabled={!canSave} minWidth={64} />}
        />
      }
    >
      {/* Only for a new entry: an existing one's day is fixed by design (see
          useMoodStore.updateLog), so offering to change it here would be a
          control that silently does nothing. */}
      {!editing && (
        <View style={styles.card}>
          <EditorRow
            icon="calendar-outline"
            label="Day"
            value={dayLabel(day)}
            onPress={() => { haptics.tap(); setPickerOpen(true); }}
          />
        </View>
      )}

      {/* Mood first: this sheet is the mood log, and longer writing has its own
          place in the Journal (docs/arch/journal.md). */}
      <View style={styles.card}>
        <Text style={styles.groupLabel}>MOOD</Text>
        <SegmentedControl
          options={moodOptions}
          value={mood as MoodLevel}
          onChange={value => setMood(value)}
          onDeselect={() => { haptics.tap(); setMood(null); }}
          label="Mood"
        />
        <Text style={styles.moodCaption}>
          {mood === null ? 'Optional. Leave blank to skip.' : moodLabel(mood)}
        </Text>
        {showChange && (
          <>
            <View style={styles.divider} />
            <Text style={styles.groupLabel}>SINCE YOUR LAST ENTRY</Text>
            <SegmentedControl
              options={MOOD_CHANGES.map(c => ({ value: c.value, label: c.label }))}
              value={change as MoodChange}
              onChange={value => setChange(value)}
              onDeselect={() => { haptics.tap(); setChange(null); }}
              label="Compared with your last entry"
            />
            {changeAnchor && (
              <Text style={styles.moodCaption}>Last entry: {describeChangeAnchor(changeAnchor, changeAt)}</Text>
            )}
          </>
        )}
      </View>

      {foodReminderHours !== null && (
        <View style={[styles.card, styles.foodReminder]}>
          <Ionicons name="restaurant-outline" size={iconSize.md} color={colors.orangeText} style={styles.foodReminderIcon} />
          <View style={styles.foodReminderBody}>
            <Text style={styles.foodReminderText}>{foodReminderText(foodReminderHours)}</Text>
            <InlineAction label="Log food" onPress={openFoodLog} surface="card" />
          </View>
        </View>
      )}

      {pinnedSymptoms.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.groupLabel}>RATED 0 TO 10</Text>
          <HelpText style={styles.hint}>
            0 means you don’t have it right now, and leaves it off this entry. Hold a name to rate it as Mild, Moderate or Severe instead.
          </HelpText>
          {pinnedSymptoms.map(name => {
            const logged = symptoms.find(sy => symptomKey(sy.name) === symptomKey(name));
            const rating = logged ? ratingOf(logged) : null;
            const levelOnly = logged && rating === null ? severityLabel(logged.severity) : null;
            return (
              <RatingSlider
                key={symptomKey(name)}
                label={name}
                value={rating ?? (logged ? restingRatingForSeverity(logged.severity) : 0)}
                levelOnly={levelOnly}
                onChange={value => rateSymptom(name, value)}
                onScrubChange={setScrubbing}
                onLabelLongPress={() => { haptics.tap(); setSymptomMenu(name); }}
                accessibilityHint="Swipe up or down to change the rating."
              />
            );
          })}
        </View>
      )}

      <View style={styles.card}>
        <Text style={styles.groupLabel}>{pinnedSymptoms.length > 0 ? 'OTHER SYMPTOMS' : 'SYMPTOMS'}</Text>
        <HelpText style={styles.hint}>
          Pick any you have today. Tap again to change how bad it was. Hold a symptom to rate it from 0 to 10 instead, or to remove it. To track something that isn’t listed, type its name to add it.
        </HelpText>
        <PillGroup
          noun="symptom"
          surface="card"
          onCreate={createSymptom}
          filterPlaceholder="Find or add a symptom…"
          options={pillNames.filter(name => !isPinnedSymptom(pinnedSymptoms, name)).map(name => {
            const picked = symptoms.find(s => symptomKey(s.name) === symptomKey(name));
            return {
              key: symptomKey(name),
              label: name,
              selected: !!picked,
              level: picked ? { value: picked.severity, of: SYMPTOM_SEVERITIES.length, fill: severityFill(picked.severity, colors) } : undefined,
              accessibilityLabel: name,
              accessibilityValue: picked ? severityLabel(picked.severity) : undefined,
              accessibilityHint: 'Tap again to change how bad it was. Hold for more options.',
              accessibilityActions: [
                { name: 'options', label: 'Rate from 0 to 10' },
                ...(picked ? [{ name: 'remove', label: 'Remove' }] : []),
              ],
              onAccessibilityAction: (action: string) => (action === 'remove' ? removeSymptom(name) : setSymptomMenu(name)),
              onPress: () => cycleSymptomPill(name),
              onLongPress: () => { haptics.tap(); setSymptomMenu(name); },
            };
          })}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.groupLabel}>CONTEXT</Text>
        <HelpText style={styles.hint}>
          Anything else going on today that might explain how you feel.
        </HelpText>
        <PillGroup
          noun="tag"
          surface="card"
          onCreate={createContextTag}
          filterPlaceholder="Find or add a tag…"
          options={contextPillNames.map(name => ({
            key: contextTagKey(name),
            label: name,
            selected: contextTags.some(t => contextTagKey(t) === contextTagKey(name)),
            onPress: () => toggleContextTag(name),
            onLongPress: () => renameTag(name),
            accessibilityHint: 'Long press to rename.',
          }))}
        />
      </View>

      {/* Only while an experiment that tracks photos is running or about to. */}
      {photoChoices.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.groupLabel}>PHOTO</Text>
          <CheckInPhotoCard targets={photoChoices} staged={stagedPhotos} onChange={setStagedPhotos} />
        </View>
      )}

      {/* A short line on why, folded away until asked for. canSave accepts a
          bare note, so it is never required. */}
      <View style={styles.card}>
        {noteOpen ? (
          <>
            <Text style={styles.groupLabel}>NOTE</Text>
            <TextField
              style={styles.noteInput}
              value={note}
              onChangeText={setNote}
              placeholder="e.g. What’s behind how you feel"
              placeholderTextColor={colors.textTertiary}
              maxLength={NOTE_MAX_LENGTH}
              multiline
              autoFocus={!editing?.note}
              accessibilityLabel="Note about how you’re doing"
            />
          </>
        ) : (
          <InlineAction
            label="Add a note"
            icon="create-outline"
            style={{ alignSelf: 'flex-start' }}
            onPress={() => { haptics.tap(); animateLayout(); setNoteOpen(true); }}
          />
        )}
      </View>

      {/* Where an entry is deleted: a row you can see, in the sheet that's
          about that entry. It used to be a long press on the entry's row in
          three lists, which nothing on screen mentioned and which a held
          scroll could set off. */}
      {editing && (
        <TouchableOpacity
          style={[styles.card, styles.deleteRow]}
          onPress={requestDelete}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel="Delete entry"
        >
          <Ionicons name="trash-outline" size={iconSize.md} color={colors.red} />
          <Text style={styles.deleteText}>Delete entry</Text>
        </TouchableOpacity>
      )}

      {/* allowFuture={false}: an entry records how a day went, and Thursday
          has not gone yet. showTimeOfDay/showSuggest off because this is not a
          task's schedule — there is nothing to place and nothing to suggest. */}
      <WhenPicker
        visible={pickerOpen}
        value={day}
        title="Which day?"
        allowFuture={false}
        showTimeOfDay={false}
        showSuggest={false}
        onConfirm={picked => { if (picked) pickDay(picked); setPickerOpen(false); }}
        onCancel={() => setPickerOpen(false)}
      />
      <NameSheet request={renaming} onClose={() => setRenaming(null)} />
      {/* Inside the sheet, not beside it: a second sheet presented from the
          screen while this one is up is refused (ui-sheets-and-lists.md). */}
      <ActionMenu
        visible={symptomMenu !== null}
        title={symptomMenu ?? ''}
        actions={symptomMenu !== null ? menuActions(symptomMenu) : []}
        onClose={() => setSymptomMenu(null)}
      />
    </EditorSheet>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  scroll: { flex: 1 },
  scrollContent: { padding: spacing.md, paddingBottom: spacing.xl },
  deleteRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
  },
  deleteText: {
    color: colors.redText,
    fontSize: font.md,
  },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  foodReminder: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.smd,
  },
  foodReminderIcon: {
    marginTop: 1,
  },
  foodReminderBody: {
    flex: 1,
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  foodReminderText: {
    fontSize: font.md,
    color: colors.text,
  },
  groupLabel: {
    fontSize: font.xs,
    fontWeight: fontWeight.semibold,
    color: colors.textSecondary,
    letterSpacing: 0.8,
    marginBottom: spacing.sm,
  },
  // Between the faces and the change row inside the one Mood card: margin on
  // both sides, so neither neighbor is jammed against the line.
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.controlBorder,
    marginVertical: spacing.md,
  },
  hint: {
    fontSize: font.sm,
    color: colors.textSecondary,
    marginBottom: spacing.sm,
  },
  moodCaption: {
    fontSize: font.sm,
    color: colors.textSecondary,
    marginTop: spacing.sm,
    textAlign: 'center',
  },
  // marginTop clears the pill grid above; marginBottom is its own, so the next
  // severity row isn't jammed against it. Both sides, per the spacing note in
  // CLAUDE.md.
  noteInput: {
    fontSize: font.md,
    color: colors.text,
    minHeight: 72,
    textAlignVertical: 'top',
  },
});
