import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Animated,
  ScrollView,
  StyleSheet,
  Alert,
  Keyboard,
  Platform,
  type FocusEvent,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';
import { startOfDay } from 'date-fns/startOfDay';
import { addDays } from 'date-fns/addDays';
import { addMinutes } from 'date-fns/addMinutes';
import { SheetModal } from './SheetModal';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { EditorRow } from './EditorRow';
import { Toggle } from './Toggle';
import { PressableScale } from './PressableScale';
import { HighlightedText } from './HighlightedText';
import { TitleTokenAccessory } from './TitleTokenAccessory';
import { CalendarPicker } from './CalendarPicker';
import { EventOptionSheet, type EventOption } from './EventOptionSheet';
import { CustomMinutesPrompt } from './CustomMinutesPrompt';
import { ArriveAtSheet } from './ArriveAtSheet';
import { InlineAction } from './InlineAction';
import { HelpText } from './HelpText';
import { NameSheet, type NameRequest } from './NameSheet';
import { TravelAddressSheet } from './TravelAddressSheet';
import { isPastedEdit, MAX_EVENT_TEXT_CHARS, readLabeledEvent } from '../utils/eventTextParse';
import { looksLikeEventBlock, pastedEventFill, type PastedEventFill } from '../utils/pastedEvent';
import { usePastedEventRead } from '../hooks/usePastedEventRead';
import { PastedEventStatus } from './PastedEventStatus';
import { saveOriginAsPlace } from '../utils/travelAddress';
import { useKeyboardInsetScroll } from '../hooks/useKeyboardInsetScroll';
import { useColors, useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, iconSize, interaction, animation, type Colors } from '../theme';
import { sheetHead } from '../theme/textStyles';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import { usePersonGroupStore } from '../store/usePersonGroupStore';
import { useSettingsStore } from '../store/useSettingsStore';
import {
  TRAVEL_MODE_LABELS,
  TRAVEL_SKIP_KEY,
  arriveClockFor,
  describeArrivalWithClock,
  travelArrivePickerOptions,
  travelArriveNote,
  originCandidates,
  TRAVEL_ORIGIN_CUSTOM,
  travelOriginPickerOptions,
  travelOriginPickKey,
  TRAVEL_ORIGIN_PHONE_LABEL,
  travelModePickerOptions,
  travelOriginFor,
  type TravelCustomOrigin,
  type TravelMode,
} from '../utils/travelTasks';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { useEventCreatedToastStore } from '../store/useEventCreatedToastStore';
import { useTitleSelection } from '../hooks/useTitleSelection';
import { usePlaceSuggestions } from '../hooks/usePlaceSuggestions';
import { useBusy } from '../hooks/useBusy';
import { groupMentionTokens } from '../utils/peopleRegistry';
import {
  DEFAULT_EVENT_MINUTES,
  EVENT_REPEAT_PRESETS,
  describeEventRepeatShort,
  eventRepeatPresetKey,
  parseQuickEvent,
  type EventRecurrence,
} from '../utils/quickEvent';
import { calendarCovers, firstFreeSlot, overlappingEvents } from '../utils/eventConflicts';
import { eventMemoryKey, readEventMemory, rememberEvent, writeEventMemory, type EventMemory } from '../utils/eventMemory';
import {
  describeSavedEvent,
  findSavedEvent,
  readSavedEvents,
  recordSavedEventUse,
  savedEventDiffers,
  removeSavedEvent,
  saveEventAs,
  savedEventRecall,
  sortedSavedEvents,
  suggestSavedEvents,
  writeSavedEvents,
  type SavedEvent,
  type SavedEventFields,
} from '../utils/savedEvents';
import { useCalendarStore } from '../store/useCalendarStore';
import { useOnCallStore } from '../store/useOnCallStore';
import { onCallWarningForDay, onCallWarningForTime } from '../utils/onCall';
import { OnCallWarning } from './OnCallWarning';
import { useTaskStore } from '../store/useTaskStore';
import { defaultNewEventSpan } from '../utils/eventPeople';
import {
  readQuickEventDefaults,
  writeQuickEventDefaults,
  type EventAvailability,
} from '../utils/quickEventDefaults';
import { ALERT_CHOICES, alertAfterArrival, alertMinutesFromOffset, allDayLength, describeAlert, editedAlarms, quickEventSaveFields } from '../utils/quickEventSave';
import {
  getCalendarPermission,
  listWritableCalendars,
  requestCalendarPermission,
  readEventForEdit,
  resolveEventCalendar,
  type EventForEdit,
} from '../utils/calendarSync';
import type { Calendar as DeviceCalendar } from 'expo-calendar/legacy';
import {
  addSavedPlace,
  findSavedPlace,
  readSavedPlaces,
  savedPlaceKey,
  savedPlaceWithText,
  suggestSavedPlaces,
  writeSavedPlaces,
  type SavedPlace,
} from '../utils/savedPlaces';
import {
  PLACE_QUERY_MIN_LENGTH,
  placeLocationText,
  placeSubtitle,
  placeRowTitle,
  type PlaceResult,
} from '../utils/places';
import {
  findAmbiguousMention,
  getMentionSuggestions,
  withTrailingSpace,
  type MentionSuggestionCandidate,
} from '../utils/parseTaskInput';
import { mergeRanges } from '../utils/ranges';
import { aimTooltip } from '../utils/tooltipAim';
import { formatTimeOfDay, getCurrentDayStart, getLogicalNow, getLogicalToday } from '../utils/dateUtils';
import { animateLayout } from '../utils/layoutAnimation';
import { haptics } from '../utils/haptics';
import { alertFailedWithSettings } from '../utils/permissionAlert';
import { RotatingChevron } from './RotatingChevron';
import { isDemoModeActive } from '../utils/demoState';
import { TITLE_MAX_LENGTH, type QuickEventSeed } from '../types';
import { PLACEHOLDER_MINUTES } from '../utils/dayTimeline';
import { TextField } from './TextField';
import { BUTTON_LABEL } from '../copy/shared';
import { confirmDiscard } from '../utils/confirmDiscard';
import { changedSlots } from '../utils/editorChangeSummary';
import { HoverTouchable } from './HoverTouchable';
import { BusyIcon } from './BusyIcon';

const EVENT_TOKEN_ACCESSORY_ID = 'quickEventTitleTokenAccessory';
/** Long enough that a word being typed is one request, not one per letter. */
/** "#" and "!" name a category and a priority, which an event doesn't have. */
const EVENT_TOKENS = ['@'] as const;

export type { QuickEventSeed } from '../types';

/** An existing event to open the card on, instead of a new one. */
export interface QuickEventEditTarget {
  eventId: string;
  /** The occurrence tapped, for a repeating event: the edit applies to it alone. */
  occurrenceStart?: string | null;
}

interface Props {
  visible: boolean;
  onClose: () => void;
  seed?: QuickEventSeed | null;
  /** Opens the card on an existing event: its fields filled in, Save writes them back, and Delete is offered. */
  editing?: QuickEventEditTarget | null;
  /** Called with the event's id once it is saved (a new event or an edited one). */
  onSaved?: (eventId: string) => void;
  /** Called once the user has deleted the event from the card. */
  onDeleted?: () => void;
}

/**
 * Quick add for a calendar event: one line ("lunch w/ @gideon sat 12pm") in
 * at the top of a page sheet, with the same reading aids as task quick add
 * (`QuickAddModal`): the schedule phrase and each "@name" highlighted as you type,
 * a tooltip under the phrase to set it or say "not that", the pick-one pills
 * for an "@name" that is ambiguous or still being typed, and the keyboard bar
 * cut down to the one sigil an event reads ("@"). Add saves the event
 * straight into the calendar, with no system sheet (`saveEventDirect`); the
 * people named are linked once it is (`useEventPeopleStore.saveEvent`).
 *
 * **The rows Apple's form used to ask for are rows here** (calendar, alert,
 * repeat, and All day and Busy/Free as switches) and start as the last saved event left them
 * (`quickEventDefaults.ts`), so a usual event is a title and a day. A trailing
 * "at Joe's" and "alert 30m" in the line fill the place and the alert as you
 * type, and they win over a chip's earlier pick the way a typed day wins over
 * the date chip's. The trip, calendar and Busy/Free chips read the same way
 * ("walking", "10 min early", "from home", "in Work calendar", "show as free", "note: bring a guitar"). What can't be set from here at all is invitees and travel
 * time: EventKit exposes neither to a write.
 *
 * Its own component rather than a mode of `QuickAddModal`: that one builds a
 * task, and nearly all of it (category, tags, priority, chain steps, the
 * editor hand-off) means nothing for an event. The two share the parsers and
 * the tooltip's placement (`aimTooltip`), which is the part that has to agree.
 *
 * **Unlike a task, a phrase nobody tapped still counts.** Task quick add only
 * sets a date once its tooltip is accepted; an event always has a start, and
 * this line has always been read live, so pressing the arrow with the tooltip
 * still up uses what it says. Tapping it commits the date to the chip and
 * takes the words out of the title; its ✕ keeps them as title text.
 *
 * This one closes only once the event is saved. A failed save (calendar
 * access refused, no writable calendar) says so and leaves the line intact.
 *
 * **`editing` opens it on an event already on the calendar** (Today's events
 * sheet, a task's time block): the same fields, read in by
 * `readEventForEdit`, saved by `updateEventDirect`, with a Delete. The title
 * is read plain until it changes, and a repeating event is changed one
 * occurrence at a time. `docs/arch/people.md` has the rules.
 *
 * **It is a page sheet, not a card, so every field is on one scroll.** The title
 * stays fixed above it, and the fields sit in three labeled cards (When, Where,
 * Details) of the same `EditorRow`s the task editor uses. A new event used to
 * walk three steps through a small card because it had no room; an edit and a
 * new event are now the same layout. The trip rows show greyed out until there
 * is a place. Cancel and a swipe-down both ask before dropping anything staged
 * (`handleCancel`, the pageSheet swipe rule in CLAUDE.md). The pickers it raises render inside it.
 *
 * One component; `grep -n '// ===='` is its table of contents: sheet state,
 * the draft, editing an existing event, calendars, the reset on open, parsing the line, what the event
 * resolves to (remembered values, length, the free slot, conflicts), place
 * suggestions, applying what was read, the write, the row helpers, then the JSX.
 */
export function QuickEventSheet({ visible, onClose, seed, editing, onSaved, onDeleted }: Props) {
  const colors = useColors();
  const { isDark } = useTheme();
  const insets = useSafeAreaInsets();
  // `fieldAbove`: the title field sits outside the ScrollView, and with its
  // Done-bar accessory RN reads it as a chat composer and shifts the list by the
  // keyboard's whole travel, scrolling the rows under the title out of reach.
  const keyboardScroll = useKeyboardInsetScroll<ScrollView>({ ownsSheet: true, fieldAbove: true });
  // The native handler is off in that mode, so the two fields inside the list
  // ask to be scrolled clear of the keyboard themselves.
  const scrollFieldIntoView = (e: FocusEvent) => {
    if (typeof e.nativeEvent.target === 'number') keyboardScroll.focusInput(e.nativeEvent.target);
  };
  const people = usePersonStore(useShallow(s => s.people.filter(p => !p.archived)));
  const groups = usePersonGroupStore(useShallow(s => s.groups));
  const groupTokens = useMemo(() => groupMentionTokens(), [people, groups]);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const use24Hour = useSettingsStore(s => s.use24HourTime);
  const saveEvent = useEventPeopleStore(s => s.saveEvent);
  const updateEvent = useEventPeopleStore(s => s.updateEvent);
  const deleteEvent = useEventPeopleStore(s => s.deleteEvent);
  const peopleForEvent = useEventPeopleStore(s => s.peopleFor);
  const placeSuggestionsEnabled = useSettingsStore(s => s.placeSuggestionsEnabled);
  const calendarColors = useSettingsStore(s => s.calendarColors);
  const setPlaceSuggestionsEnabled = useSettingsStore(s => s.setPlaceSuggestionsEnabled);

  // ==== sheet-level state ====
  // What the sheet held once it finished resetting (and, for an edit, loading),
  // to tell whether Cancel or a swipe-down would throw anything away.
  const baseline = useRef<string | null>(null);
  const baselineStage = useRef<'settling' | 'ready' | 'done'>('done');
  const inputRef = useRef<TextInput>(null);
  const tooltipAnim = useRef(new Animated.Value(0)).current;
  const hadMatch = useRef(false);
  const styles = useMemo(() => makeStyles(colors), [colors]);

  // The sheet's own presentation does the animating; this only closes it.
  const dismiss = () => { onClose(); };

  // ==== the draft ====
  const [text, setText] = useState('');
  // Passed to the system sheet as typed. Nothing reads or geocodes it here;
  // it only saves retyping an address into Apple's form.
  const [location, setLocation] = useState('');
  const [notesOrLink, setNotesOrLink] = useState('');
  // The chips' own picks. An alert typed in the line wins over `alertPick`,
  // which wins over the remembered default (see `effectiveAlert`).
  const [calendarId, setCalendarId] = useState<string | null>(null);
  const [namingPlace, setNamingPlace] = useState<NameRequest | null>(null);
  const [alertPick, setAlertPick] = useState<number | null | undefined>(undefined);
  const [alertDefault, setAlertDefault] = useState<number | null>(null);
  const [availability, setAvailability] = useState<EventAvailability>('busy');
  // The chips' own picks, kept apart from the defaults above so a remembered
  // event (`eventMemory.ts`) can sit between the two: a pick beats what was
  // remembered, and what was remembered beats the default.
  const [calendarPick, setCalendarPick] = useState<string | null>(null);
  const [availabilityPick, setAvailabilityPick] = useState<EventAvailability | null>(null);
  // A length read from the line and kept once its words leave it (the
  // tooltip, or a date picked by hand), the way repeatPick keeps a repeat.
  const [durationPick, setDurationPick] = useState<number | null>(null);
  // The days an all-day event covers: one, or what the edited event already has.
  const [allDayDays, setAllDayDays] = useState(1);
  const [eventMemory, setEventMemory] = useState<EventMemory>({});
  // Events kept for re-adding (`savedEvents.ts`), read on open since a sync can change them.
  const [savedEventList, setSavedEventList] = useState<SavedEvent[]>([]);
  // The Saved list starts folded: most events are typed fresh, so it shouldn't take the room by default.
  const [savedOpen, setSavedOpen] = useState(false);
  // The title whose remembered values the user waved off for this event.
  const [memoryDismissedKey, setMemoryDismissedKey] = useState<string | null>(null);
  // The overlap row shows one event and a count; a tap lists every one.
  const [conflictsOpen, setConflictsOpen] = useState(false);
  // ==== editing an existing event ====
  // The event as it was read when the card opened on it, null while it loads
  // (or for a new event). Save compares against it, and the people links move
  // from its start to the new one.
  const [original, setOriginal] = useState<EventForEdit | null>(null);
  const [originalNotesField, setOriginalNotesField] = useState('');
  const [originalPeople, setOriginalPeople] = useState<string[]>([]);
  const isEditing = !!editing;
  const [calendars, setCalendars] = useState<DeviceCalendar[]>([]);
  const [targetCalendar, setTargetCalendar] = useState<DeviceCalendar | null>(null);
  // The repeat a schedule phrase read, kept once the phrase's words leave the
  // line (tapping the tooltip, or picking the date by hand). A live phrase wins.
  const [repeatPick, setRepeatPick] = useState<EventRecurrence | null>(null);
  // Apple Maps' answers for the location being typed, and the one picked. A
  // pick holds only while the location still reads exactly as it was written,
  // so an edit afterward saves the edited text without the old coordinate.
  const [pickedPlace, setPickedPlace] = useState<(PlaceResult & { text: string }) | null>(null);
  // The user's named places ("Home"), read on open. A name typed exactly
  // resolves to its address and pin; the typed text the user waved off for
  // this event ("Use what I typed") is remembered by key so it stays off.
  const [savedPlaces, setSavedPlaces] = useState<SavedPlace[]>([]);
  const [savedConfirmedKey, setSavedConfirmedKey] = useState<string | null>(null);
  // What was typed in the location when a place was picked, to offer as the
  // name if that pick is then saved ("home" before picking an address).
  const [typedBeforePick, setTypedBeforePick] = useState('');
  const [calendarPickerVisible, setCalendarPickerVisible] = useState(false);
  const [alertPickerVisible, setAlertPickerVisible] = useState(false);
  const [alertCustomVisible, setAlertCustomVisible] = useState(false);
  const [arriveAtVisible, setArriveAtVisible] = useState(false);
  // How this event is travelled to, how early to arrive and where the trip
  // starts: app-only, written to travelEventPrefs once the event saves. A null
  // mode or origin follows Settings.
  const travelTasksOn = useSettingsStore(s => s.travelTasks);
  const travelEstimatesOn = useSettingsStore(s => s.travelEstimates);
  const defaultTravelMode = useSettingsStore(s => s.travelMode);
  const defaultArriveEarly = useSettingsStore(s => s.travelArriveEarlyMinutes);
  const walkUnderMinutes = useSettingsStore(s => s.travelWalkUnderMinutes);
  const defaultOriginPlaceId = useSettingsStore(s => s.travelOriginPlaceId);
  const setTravelEventPref = useSettingsStore(s => s.setTravelEventPref);
  const [travelModePick, setTravelModePick] = useState<TravelMode | null>(null);
  const [arriveEarlyPick, setArriveEarlyPick] = useState<number | null>(null);
  const [travelOriginPick, setTravelOriginPick] = useState<string | null>(null);
  // The address picked under "Other address" for this event alone, held while travelOriginPick is TRAVEL_ORIGIN_CUSTOM.
  const [travelOriginCustom, setTravelOriginCustom] = useState<TravelCustomOrigin | null>(null);
  const [addressPickerVisible, setAddressPickerVisible] = useState(false);
  const [travelSkipPick, setTravelSkipPick] = useState(false);
  const [originPickerVisible, setOriginPickerVisible] = useState(false);
  const [travelModePickerVisible, setTravelModePickerVisible] = useState(false);
  const [arrivePickerVisible, setArrivePickerVisible] = useState(false);
  const titleCaret = useTitleSelection(text);
  // The title a pasted listing filled in, read as plain text until changed.
  const [pastedTitle, setPastedTitle] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // A start set by hand (the chip's picker) or by tapping the tooltip. A
  // schedule phrase typed afterward wins back, so a stale pick can't stick
  // silently: see `rawStart` below.
  const [startOverride, setStartOverride] = useState<Date | null>(null);
  const [allDay, setAllDay] = useState(false);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [endPickerVisible, setEndPickerVisible] = useState(false);
  const [repeatPickerVisible, setRepeatPickerVisible] = useState(false);
  // The phrase the tooltip's ✕ was pressed on, by position and text, so a
  // different phrase brings the tooltip back. Same mechanism as quick add.
  const [dismissedSignature, setDismissedSignature] = useState<string | null>(null);
  // Picks for an "@name" several people answer to (applyMentionOverrides).
  const [personOverrides, setPersonOverrides] = useState<Record<string, string>>({});
  // Mirror-text widths that locate the phrase for the tooltip (aimTooltip).
  const [inputW, setInputW] = useState(0);
  // The title's natural single-line width, measured only while a highlight wants drawing.
  const [titleW, setTitleW] = useState(0);
  const [prefixW, setPrefixW] = useState<number | null>(null);
  const [matchW, setMatchW] = useState<number | null>(null);
  const [tooltipRowW, setTooltipRowW] = useState(0);
  const [bubbleW, setBubbleW] = useState(0);
  const [candidateLayouts, setCandidateLayouts] = useState<{ x: number; width: number }[]>([]);
  const setCandidateLayoutAt = (i: number, layout: { x: number; width: number }) => {
    setCandidateLayouts(prev => { const next = prev.slice(); next[i] = layout; return next; });
  };

  // ==== calendars: which one the event will go into ====
  // `ask` is false on open, which only reads when access is already granted: a
  // sheet opening must not raise a permission prompt. The chip's tap asks.
  const loadCalendars = async (preferredId: string | null, ask: boolean): Promise<boolean> => {
    const granted = (await getCalendarPermission()) === 'granted' || (ask && (await requestCalendarPermission()));
    if (!granted) return false;
    const writable = await listWritableCalendars();
    setCalendars(writable);
    setTargetCalendar((await resolveEventCalendar(writable, preferredId)) ?? null);
    return true;
  };

  // Fills the card from the event being edited. A read that finds nothing
  // (deleted elsewhere since the list was drawn) says so and closes.
  const loadForEdit = async (target: QuickEventEditTarget) => {
    const event = await readEventForEdit(target.eventId, target.occurrenceStart);
    if (!event) {
      Alert.alert("This event isn’t on your calendar anymore", 'It may have been deleted in another app.');
      dismiss();
      return;
    }
    if (!event.editable) {
      Alert.alert("This event can’t be changed here", "Its calendar is read-only. Edit it in the app it came from.");
      dismiss();
      return;
    }
    const notesField = event.notes ?? event.url ?? '';
    setOriginal(event);
    setOriginalNotesField(notesField);
    setText(event.title);
    titleCaret.resetCaret(event.title);
    setStartOverride(event.start);
    setAllDay(event.allDay);
    if (event.allDay) setAllDayDays(allDayLength(event.start, event.end));
    else setDurationPick(Math.max(1, Math.round((event.end.getTime() - event.start.getTime()) / 60000)));
    setLocation(event.location ?? '');
    setNotesOrLink(notesField);
    setCalendarPick(event.calendarId);
    setAlertPick(alertMinutesFromOffset(event.alertOffset, event.allDay));
    const travelPref = useSettingsStore.getState().travelEventPrefs[target.eventId];
    setTravelModePick(travelPref?.mode ?? null);
    setArriveEarlyPick(travelPref?.arriveEarlyMinutes ?? null);
    setTravelOriginPick(travelPref?.originPlaceId ?? null);
    setTravelOriginCustom(travelPref?.originCustom ?? null);
    setTravelSkipPick(travelPref?.skip ?? false);
    setAvailabilityPick(event.availability);
    const people = peopleForEvent({ id: target.eventId, start: event.start.toISOString() });
    setOriginalPeople(people);
  };

  // ==== effects: resetting on open ====
  useEffect(() => {
    if (!visible) return;
    const seededText = seed?.title ?? '';
    setText(seededText);
    setLocation(seed?.location ?? '');
    setNotesOrLink(seed?.notes ?? '');
    setRepeatPick(null);
    setPastedTitle(null);
    setPickedPlace(null);
    setSavedPlaces(readSavedPlaces());
    setSavedConfirmedKey(null);
    setTypedBeforePick('');
    const defaults = readQuickEventDefaults();
    setCalendarId(defaults.calendarId);
    setAlertDefault(defaults.alertMinutes);
    setAlertPick(seed?.alertMinutes);
    setAvailability(defaults.availability);
    setCalendarPick(null);
    setAvailabilityPick(null);
    setDurationPick(null);
    setAllDayDays(1);
    setEventMemory(readEventMemory());
    setSavedEventList(readSavedEvents());
    setSavedOpen(false);
    setMemoryDismissedKey(null);
    setCalendarPickerVisible(false);
    setAlertPickerVisible(false);
    setTravelModePick(null);
    setArriveEarlyPick(null);
    setTravelOriginPick(null);
    setTravelOriginCustom(null);
    setTravelSkipPick(false);
    setOriginPickerVisible(false);
    setAddressPickerVisible(false);
    setTravelModePickerVisible(false);
    setArrivePickerVisible(false);
    void loadCalendars(defaults.calendarId, false);
    titleCaret.resetCaret(seededText);
    baselineStage.current = 'settling';
    baseline.current = null;
    setBusy(false);
    setStartOverride(
      seed?.start ?? (seed?.day ? defaultNewEventSpan(seed.day, getCurrentDayStart(), new Date()).start : null)
    );
    // A span the size of the timeline's placeholder is what a tap or a bare hold
    // starts at, not a length chosen, so a saved or remembered event can still
    // set its own (`seedPlaceholderMinutes` stands in when none does).
    const seededMinutes = seed?.start && seed.end && seed.end > seed.start
      ? Math.round((seed.end.getTime() - seed.start.getTime()) / 60000)
      : null;
    if (seededMinutes !== null && seededMinutes !== PLACEHOLDER_MINUTES) setDurationPick(seededMinutes);
    setAllDay(seed?.allDay === true);
    setOriginal(null);
    setOriginalNotesField('');
    setOriginalPeople([]);
    if (editing) void loadForEdit(editing);
    setPickerVisible(false);
    setEndPickerVisible(false);
    setRepeatPickerVisible(false);
    setDismissedSignature(null);
    setPersonOverrides({});
    // Focus waits for SheetModal's onShow, for the reason QuickAddModal gives.
  }, [visible]);

  // ==== a pasted block ====
  // A ticket, showtime or confirmation pasted into a new event's line fills the
  // card instead of sitting in the title. A labeled one is read here; with the
  // import feature on, an unlabeled one goes to Claude (`usePastedEventRead`).
  // What a read can overwrite, as it was when the text was pasted.
  type BeforePaste = { startOverride: Date | null; allDay: boolean; durationPick: number | null; location: string };
  const fillFromPaste = (fill: PastedEventFill, before: BeforePaste) => {
    haptics.success();
    animateLayout();
    setPastedTitle(fill.title);
    setText(fill.title);
    titleCaret.moveCaret(fill.title);
    // A field changed while Claude was reading keeps what was picked.
    if (startOverride === before.startOverride && allDay === before.allDay) {
      setStartOverride(fill.start);
      setAllDay(fill.allDay);
      setAllDayDays(fill.allDayDays);
    }
    if (fill.durationMinutes !== null && durationPick === before.durationPick) setDurationPick(fill.durationMinutes);
    if (fill.location && location === before.location) {
      setLocation(fill.location);
      setSavedConfirmedKey(null);
    }
    const { notes } = fill;
    if (notes) setNotesOrLink(prev => [prev.trim(), notes].filter(Boolean).join('\n'));
  };
  const pasted = usePastedEventRead(visible, text, fillFromPaste);
  const reading = pasted.status?.phase === 'reading';
  const changeLine = (value: string) => {
    if (!isEditing && isPastedEdit(text, value)) {
      const before = { startOverride, allDay, durationPick, location };
      const event = readLabeledEvent(value, getLogicalToday(dayResetTime))?.event;
      const fill = event ? pastedEventFill(event) : null;
      if (fill) {
        fillFromPaste(fill, before);
        return;
      }
      if (pasted.available && looksLikeEventBlock(value)) {
        const held = value.slice(0, TITLE_MAX_LENGTH);
        setPastedTitle(held);
        setText(held);
        void pasted.read(value, before);
        return;
      }
    }
    setText(value);
  };

  // ==== parsing the typed line ====
  const draft = useMemo(() => {
    const byId = new Map(people.map(p => [p.id, p]));
    const base = {
      people,
      groups: groupTokens,
      nameOf: (id: string) => { const p = byId.get(id); return p ? displayNameOf(p) : null; },
      now: getLogicalNow(dayResetTime),
      today: getCurrentDayStart(),
      wallClock: new Date(),
      dayResetTime,
      chosenDay: startOverride,
      mentionOverrides: personOverrides,
      travel: travelTasksOn,
      originPlaces: originCandidates(savedPlaces).map(p => ({ id: p.id, name: p.name })),
      calendars: calendars.map(c => ({ id: c.id, title: c.title })),
      availability: true,
      notes: true,
    };
    // An edit opens on the event's own title, and a time block on its task's,
    // read as plain text until changed: a title isn't an instruction to parse.
    // So is a pasted listing's ("Friday the 13th" is a film, not a day).
    const openedTitle = pastedTitle ?? original?.title ?? (seed?.start ? seed.title : undefined);
    if (openedTitle !== undefined && text === openedTitle) return parseQuickEvent(text, { ...base, plain: true });
    const read = parseQuickEvent(text, base);
    const dismissed = read.phrase !== null && `${read.phrase.start}|${read.phrase.text}` === dismissedSignature;
    return dismissed ? parseQuickEvent(text, { ...base, ignoreSchedule: true }) : read;
  }, [text, people, groupTokens, dayResetTime, personOverrides, dismissedSignature, original, seed, travelTasksOn, savedPlaces, calendars, startOverride, pastedTitle]);

  const phrase = draft.phrase;
  // A trip clause typed in the line is live, like a typed alert: it wins over
  // the chip's pick, and a chip pick takes it out of the line (`cutFromLine`).
  const effectiveTravelMode = draft.travelMode ?? travelModePick;
  // Null follows the Settings default, so the sheet never writes the default
  // back as the event's own pick.
  const effectiveArriveEarly = draft.arriveEarlyMinutes ?? arriveEarlyPick;
  const shownArriveEarly = effectiveArriveEarly ?? defaultArriveEarly;
  const effectiveTravelOrigin = draft.travelOriginId ?? travelOriginPick;
  // "Don't add a leave-by task". Typing a trip clause means a trip is wanted
  // after all, so it wins over the pick the way it does for the other three.
  const effectiveTravelSkip = travelSkipPick
    && draft.travelMode === undefined && draft.arriveEarlyMinutes === undefined && draft.travelOriginId === undefined;
  // A typed "note: …" fills the Notes field; editing the field takes it out of the line.
  const effectiveNotes = draft.notes ?? notesOrLink;
  // The two "@name" states that need a pick, checked only when no schedule
  // phrase holds the tooltip, the same order quick add uses.
  const ambiguousMention = useMemo(
    () => (!phrase && text.trim() ? findAmbiguousMention(text, people, personOverrides) : null),
    [text, phrase, people, personOverrides]
  );
  const mentionSuggestion = useMemo(
    () => (!phrase && !ambiguousMention && text.trim() ? getMentionSuggestions(text, people, groupTokens) : null),
    [text, phrase, ambiguousMention, people, groupTokens]
  );
  const candidates = ambiguousMention?.candidates ?? mentionSuggestion?.candidates ?? null;
  const candidateRowKey = ambiguousMention
    ? `amb:${ambiguousMention.start}:${ambiguousMention.candidates.map(c => c.id).join(',')}`
    : mentionSuggestion
      ? `sug:${mentionSuggestion.start}:${mentionSuggestion.candidates.map(c => c.id).join(',')}`
      : null;
  useEffect(() => { setCandidateLayouts([]); }, [candidateRowKey]);

  const activeMatch = phrase
    ? { matchStart: phrase.start, matchEnd: phrase.start + phrase.text.length }
    : ambiguousMention
      ? { matchStart: ambiguousMention.start, matchEnd: ambiguousMention.end }
      : mentionSuggestion
        ? { matchStart: mentionSuggestion.start, matchEnd: mentionSuggestion.end }
        : null;

  const highlightRanges = useMemo(() => {
    const ranges = [...draft.clauseSpans];
    if (activeMatch) ranges.push([activeMatch.matchStart, activeMatch.matchEnd]);
    return mergeRanges(ranges);
  }, [draft.clauseSpans, activeMatch?.matchStart, activeMatch?.matchEnd]);
  // A mention that has resolved to a person is settled: it keeps its color but
  // loses the fill, which is left for what is still being typed or picked.
  const settledMentionRanges = useMemo(() => mergeRanges([...draft.mentionSpans]), [draft.mentionSpans]);
  // The input is one line and the overlay is a wrapping Text, so past the field's
  // width the overlay grows a second line the input never has, and it spills over
  // what sits below. A title that has outgrown the field shows the plain input
  // instead (highlights are lost, but what's typed stays where the caret is).
  const wantsOverlay = highlightRanges.length > 0 || settledMentionRanges.length > 0;
  const titleFits = inputW === 0 || titleW <= inputW;
  const hasOverlay = wantsOverlay && titleFits;

  // The bubble's position depends on widths that each arrive through onLayout
  // after its first render. Forget them when the phrase goes away, and hold the
  // entrance until all are in: a spring that starts on mount is already visible
  // at the unmeasured resting spot (the left edge) when the real one arrives.
  useEffect(() => {
    if (activeMatch) return;
    setPrefixW(null);
    setMatchW(null);
    setBubbleW(0);
    setTooltipRowW(0);
  }, [activeMatch]);
  const tooltipReady = activeMatch != null && prefixW != null && matchW != null && bubbleW > 0 && tooltipRowW > 0;

  // JS-driven on purpose: the render that makes the tooltip ready is also the
  // one that moves the bubble off the left edge, and a native-driven spring
  // starts on the UI thread without waiting for that render to be mounted, so
  // the bubble could show at the left edge for a frame before jumping into
  // place. A JS-driven frame is a commit of its own, after the move.
  useEffect(() => {
    if (tooltipReady && !hadMatch.current) {
      tooltipAnim.setValue(0);
      Animated.spring(tooltipAnim, { toValue: 1, ...animation.spring.bouncy, useNativeDriver: false }).start();
    } else if (!tooltipReady) {
      tooltipAnim.setValue(0);
    }
    hadMatch.current = tooltipReady;
  }, [tooltipReady]);

  const { bubbleLeft, caretLeft } = activeMatch
    ? aimTooltip({ prefixW, matchW, inputW, bubbleW, rowW: tooltipRowW, candidateLayouts })
    : { bubbleLeft: 0, caretLeft: 14 };

  // ==== what the event resolves to: memory, length, free slot, conflicts ====
  // The last event saved with this title, unless waved off for this one.
  const memoryKey = eventMemoryKey(draft.title);
  // A saved event with this title outranks the memory: it is the one the
  // person kept, and can edit. Its calendar is matched by name on this device.
  const savedEventMatch = !isEditing ? findSavedEvent(savedEventList, draft.title) : null;
  const remembered = memoryKey ? eventMemory[memoryKey] ?? null : null;
  const recalled = !isEditing && memoryKey && memoryKey !== memoryDismissedKey
    ? (savedEventMatch ? savedEventRecall(savedEventMatch, calendars, remembered?.calendarId ?? null) : remembered)
    : null;
  // Typed length, then one kept from the line, then last time's, then the
  // placeholder a tapped slot opened with, then an hour.
  const seedPlaceholderMinutes = seed?.start && seed.end && seed.end.getTime() - seed.start.getTime() === PLACEHOLDER_MINUTES * 60000
    ? PLACEHOLDER_MINUTES
    : null;
  const effectiveDuration =
    draft.durationMinutes ?? durationPick ?? recalled?.durationMinutes ?? seedPlaceholderMinutes ?? DEFAULT_EVENT_MINUTES;
  const calendarEvents = useCalendarStore(s => s.events);
  const calendarWindowStart = useCalendarStore(s => s.windowStart);
  const calendarWindowEnd = useCalendarStore(s => s.windowEnd);
  // With a day but no time ("lunch fri"), the start is the first free slot
  // that day rather than a fixed default, shown on the date chip where it can
  // be changed. Only where the calendar has actually been read.
  const freeSlot = useMemo(() => {
    if (draft.timed || allDay || (!phrase && startOverride !== null)) return null;
    const day = draft.start;
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate());
    if (!calendarCovers(calendarWindowStart, calendarWindowEnd, dayStart, addDays(dayStart, 1))) return null;
    return firstFreeSlot(day, effectiveDuration, calendarEvents, new Date());
  }, [draft.timed, draft.start, allDay, phrase, startOverride, effectiveDuration, calendarEvents, calendarWindowStart, calendarWindowEnd]);
  // A live phrase wins over an earlier pick; with none, the pick holds.
  const rawStart = phrase ? (freeSlot ?? draft.start) : (startOverride ?? freeSlot ?? draft.start);
  const effectiveStart = allDay ? startOfDay(rawStart) : rawStart;
  // A new event has no start until the line names one or the chip's picker
  // sets one (or the opener seeded a day or time). `rawStart` still resolves
  // to a default so the pickers have somewhere to open, but it never saves.
  const startChosen = isEditing || phrase !== null || startOverride !== null;
  // All-day events are exclusive on the end date in EventKit: one full day
  // is [date, date + 1), same convention as createAllDayEvent. One being
  // edited keeps the number of days it already covers.
  const effectiveEnd = allDay ? addDays(effectiveStart, allDayDays) : addMinutes(effectiveStart, effectiveDuration);
  const conflicts = useMemo(
    () => (allDay || !startChosen || !calendarCovers(calendarWindowStart, calendarWindowEnd, effectiveStart, effectiveEnd)
      ? []
      : overlappingEvents(effectiveStart, effectiveEnd, calendarEvents, editing ? { id: editing.eventId, start: editing.occurrenceStart } : undefined)),
    [allDay, startChosen, effectiveStart.getTime(),effectiveEnd.getTime(), calendarEvents, calendarWindowStart, calendarWindowEnd, editing],
  );
  // On call is read for its own, longer window (`useOnCallStore`), not the
  // fortnight above, and counts all-day events, which `conflicts` leaves out.
  const onCallSpans = useOnCallStore(s => s.spans);
  const onCallWarning = useMemo(() => {
    if (!startChosen) return null;
    return allDay
      ? onCallWarningForDay(onCallSpans, effectiveStart, dayResetTime, use24Hour)
      : onCallWarningForTime(onCallSpans, effectiveStart, effectiveEnd, use24Hour);
  }, [startChosen, allDay, effectiveStart.getTime(), effectiveEnd.getTime(), onCallSpans, dayResetTime, use24Hour]);
  const dayLabel = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const describeStart = (d: Date) => (allDay ? dayLabel(d) : `${dayLabel(d)}, ${formatTimeOfDay(d, use24Hour)}`);
  // "12:00–12:30 PM" for a conflicting event, on the card's own clock setting.
  const describeSpan = (event: { start: string; end: string }) =>
    `${formatTimeOfDay(new Date(event.start), use24Hour)}–${formatTimeOfDay(new Date(event.end), use24Hour)}`;
  // A phrase typed into an edited title moves its day but never makes the
  // event repeat: the repeat of an edit is the picker's alone.
  const effectiveRepeat = phrase && !isEditing ? draft.repeat : repeatPick;
  // The people the line names plus any the opener already knew (a person's page).
  const allPersonIds = [...new Set([...draft.personIds, ...(seed?.personIds ?? []), ...originalPeople])];
  const namedPeople = people.filter(p => allPersonIds.includes(p.id)).map(displayNameOf);
  // A place or alert typed in the line is live, the same as a typed day: it
  // wins over an earlier pick without anyone tapping it.
  // Last time's place fills an empty field; typing in it or in the line wins.
  const memoryLocation = !draft.location && !location.trim() ? recalled?.location ?? null : null;
  const typedLocation = draft.location ?? (location.trim() || memoryLocation);
  const placeQuery = typedLocation ?? '';
  const placePicked = pickedPlace !== null && pickedPlace.text === placeQuery;
  // A saved place named exactly ("home") is only offered, never applied on its
  // own: the event is saved with it once the suggestion is tapped. A place
  // picked from Apple Maps outranks it: that pick is more specific.
  const savedMatch = !placePicked ? findSavedPlace(savedPlaces, placeQuery) : null;
  const savedInUse = savedMatch !== null && savedPlaceKey(savedMatch.name) === savedConfirmedKey ? savedMatch : null;
  const effectiveLocation = savedInUse ? savedInUse.text : typedLocation;
  // A remembered place was already picked once; it isn't looked up again.
  // Neither is a saved one: it already says where it is.
  const wantsPlaces = placeQuery.length >= PLACE_QUERY_MIN_LENGTH && !placePicked && memoryLocation === null && savedInUse === null;
  const savedPin = savedInUse && savedInUse.latitude !== null && savedInUse.longitude !== null
    ? { latitude: savedInUse.latitude, longitude: savedInUse.longitude }
    : null;
  const effectivePlace = placePicked
    ? pickedPlace
    : savedInUse ? savedPin
    : memoryLocation !== null ? recalled?.place ?? null : null;
  const savedSuggestions = !placePicked && savedInUse === null
    ? suggestSavedPlaces(savedPlaces, placeQuery)
    : [];
  // Offered on any location that isn't a saved name or already saved as text.
  const canSavePlace = effectiveLocation !== null && effectiveLocation.trim().length >= PLACE_QUERY_MIN_LENGTH
    && savedInUse === null && savedMatch === null && savedPlaceWithText(savedPlaces, effectiveLocation) === null;
  const effectiveAlert =
    draft.alertMinutes !== undefined ? draft.alertMinutes
      : alertPick !== undefined ? alertPick
      : recalled ? recalled.alertMinutes
      : alertDefault;
  const effectiveAvailability = draft.availability ?? availabilityPick ?? recalled?.availability ?? availability;
  const chosenCalendarId = draft.calendarId ?? calendarPick ?? recalled?.calendarId ?? null;
  const effectiveCalendar = (chosenCalendarId ? calendars.find(c => c.id === chosenCalendarId) : undefined) ?? targetCalendar;
  // Whether last time's values are filling in anything at all, for the caption.
  const usingMemory = recalled !== null && (
    memoryLocation !== null
    || (draft.durationMinutes === null && durationPick === null && recalled.durationMinutes !== null)
    || calendarPick === null || availabilityPick === null || alertPick === undefined
  );
  const isBusy = effectiveAvailability === 'busy';
  const alertSet = effectiveAlert !== null;
  const canAdd = draft.title.trim().length > 0 && startChosen && !busy && !reading && (!isEditing || original !== null);

  // ==== place suggestions ====
  const { results: placeResults, searching: placesSearching } = usePlaceSuggestions(placeQuery, visible && wantsPlaces);

  // ==== saved events ====
  // Listed while the line is empty, so a regular is a tap and then a day.
  const savedList = useMemo(() => sortedSavedEvents(savedEventList), [savedEventList]);
  const showSaved = !isEditing && text.trim() === '' && savedList.length > 0;
  // Typing a few letters of one offers it, while the line is still only a
  // title: once a day or a person is in it, swapping the line would drop them.
  const savedEventSuggestions = useMemo(
    () => (!isEditing && text.trim() === draft.title.trim() ? suggestSavedEvents(savedEventList, draft.title) : []),
    [isEditing, text, draft.title, savedEventList],
  );

  const pickSaved = (event: SavedEvent) => {
    haptics.tap();
    animateLayout();
    const next = withTrailingSpace(event.title);
    setText(next);
    titleCaret.moveCaret(next);
    setMemoryDismissedKey(null);
  };

  // Keeps the card as typed so far as a favorite, before the event is added.
  // Adding it afterwards refreshes it (`recordSavedEventUse`), and the toast
  // no longer offers it. Read fresh, not from state, so a sync that landed
  // while the card was open isn't written back over.
  const favoriteTitle = draft.title.trim();
  const canFavorite = !isEditing && !reading && favoriteTitle !== '';
  const isFavorite = savedEventMatch !== null;
  const cardFields: SavedEventFields = {
    location: effectiveLocation,
    place: effectivePlace ? { latitude: effectivePlace.latitude, longitude: effectivePlace.longitude } : null,
    durationMinutes: allDay ? null : effectiveDuration,
    alertMinutes: effectiveAlert,
    availability: effectiveAvailability,
    calendarTitle: effectiveCalendar?.title ?? null,
  };
  // The card, as filled in now, differs from the favorite it matches.
  const favoriteChanged = savedEventMatch !== null && savedEventDiffers(savedEventMatch, cardFields);
  // Writes the card over the favorite without adding an event. `saveEventAs`
  // keeps the favorite's booking interval and last start (start is null).
  const saveFavorite = () => {
    if (!canFavorite) return;
    const next = saveEventAs(readSavedEvents(), favoriteTitle, cardFields, null, Date.now());
    writeSavedEvents(next);
    haptics.success();
    animateLayout();
    setSavedEventList(next);
  };
  const addFavorite = () => {
    if (!canFavorite || isFavorite) return;
    saveFavorite();
  };

  const confirmUnsave = (event: SavedEvent) => {
    haptics.warning();
    Alert.alert(
      `Remove “${event.title}” from saved?`,
      'It is removed on all your devices. Typing the title on this phone still fills in what it had last time.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            const next = removeSavedEvent(readSavedEvents(), event.title);
            writeSavedEvents(next);
            animateLayout();
            setSavedEventList(next);
          },
        },
      ],
    );
  };

  // Takes one typed clause out of the line, wherever it sits, when a pick
  // replaces what it said.
  const cutFromLine = ([from, to]: [number, number]) => {
    const next = withTrailingSpace((text.slice(0, from).trimEnd() + text.slice(to)).replace(/\s+/g, ' ').trim());
    setText(next);
    titleCaret.moveCaret(next);
  };

  const pickPlace = (place: PlaceResult) => {
    haptics.tap();
    animateLayout();
    const placeText = placeLocationText(place);
    setTypedBeforePick(placeQuery);
    // A place read from the line ("at joe's") comes out of the line, the way an
    // alert picked from its chip does, or the typed words would outrank it.
    if (draft.location !== null && draft.locationSpan) cutFromLine(draft.locationSpan);
    setLocation(placeText);
    setPickedPlace({ ...place, text: placeText });
  };

  // A saved name picked from the suggestions, which is what confirms it. Like a picked place it
  // comes out of the line, so the typed words don't outrank it.
  const pickSavedPlace = (saved: SavedPlace) => {
    haptics.tap();
    animateLayout();
    if (draft.location !== null && draft.locationSpan) cutFromLine(draft.locationSpan);
    setLocation(saved.name);
    setSavedConfirmedKey(savedPlaceKey(saved.name));
  };

  // Names the location this event is going to, so the name can be typed next
  // time. The prompt starts with what was typed before the pick when that was
  // a short name rather than the address itself.
  const savePlace = () => {
    if (effectiveLocation === null) return;
    const text = effectiveLocation;
    const pin = effectivePlace ? { latitude: effectivePlace.latitude, longitude: effectivePlace.longitude } : null;
    const typed = typedBeforePick.trim();
    const suggested = typed && typed.length <= 24 && typed.toLowerCase() !== text.toLowerCase() ? typed : '';
    // Past the limit addSavedPlace hands the list back without the new name,
    // so the same call is the refusal, said under the field.
    const added = (name: string) => addSavedPlace(savedPlaces, { name, text, place: pin });
    const fits = (name: string) => added(name).some(p => savedPlaceKey(p.name) === savedPlaceKey(name));
    setNamingPlace({
      title: 'Save place',
      initial: suggested,
      placeholder: 'e.g. Home',
      hint: 'A name you can type instead of the address, like “home” or “gym”.',
      saveUnchanged: true,
      refusal: name => (fits(name) ? null : 'Too many saved places. Remove one in Settings, under Calendar, to save another.'),
      onSave: trimmed => {
        if (!fits(trimmed)) return;
        const next = added(trimmed);
        haptics.success();
        animateLayout();
        writeSavedPlaces(next);
        setSavedPlaces(next);
        // The location now reads as the new name, which resolves to the
        // saved text and pin. A place typed in the line comes out of it.
        if (draft.location !== null && draft.locationSpan) cutFromLine(draft.locationSpan);
        setLocation(trimmed);
        setSavedConfirmedKey(savedPlaceKey(trimmed));
      },
    });
  };

  // ==== applying what was read ====
  // The field takes a whole listing, so the title's own limit is applied here.
  // After the render rather than in `changeLine`: trimming there would set the
  // same text again, which draws nothing and leaves the field holding more.
  useEffect(() => {
    if (text.length > TITLE_MAX_LENGTH) setText(text.slice(0, TITLE_MAX_LENGTH));
  }, [text]);

  const insertToken = (token: string) => {
    haptics.tap();
    setText(titleCaret.insertToken(token));
  };

  // Commit the phrase's start to the chip and take its words out of the line.
  const applyPhrase = () => {
    if (!phrase) return;
    haptics.success();
    animateLayout();
    const next = withTrailingSpace(phrase.lineWithout);
    setText(next);
    titleCaret.moveCaret(next);
    setStartOverride(rawStart);
    setRepeatPick(draft.repeat);
    if (draft.durationMinutes !== null) setDurationPick(draft.durationMinutes);
  };

  const dismissPhrase = () => {
    if (!phrase) return;
    haptics.tap();
    animateLayout();
    setDismissedSignature(`${phrase.start}|${phrase.text}`);
  };

  const applyAmbiguousCandidate = (personId: string) => {
    if (!ambiguousMention) return;
    haptics.success();
    animateLayout();
    setPersonOverrides(prev => ({ ...prev, [ambiguousMention.token]: personId }));
  };

  const applyMentionSuggestion = (candidate: MentionSuggestionCandidate) => {
    if (!mentionSuggestion) return;
    haptics.success();
    animateLayout();
    const next = `${text.slice(0, mentionSuggestion.start)}@${candidate.resolveKey} `;
    setText(next);
    titleCaret.moveCaret(next);
  };

  // Whichever single tooltip is up, applied: the bubble's own tap and the
  // accessory bar's checkmark both come here. An ambiguous "@name" offers a row
  // of people instead of one thing to accept, so it has no checkmark; a
  // suggestion with exactly one person is one thing to accept.
  const soleMentionCandidate = mentionSuggestion?.candidates.length === 1
    ? mentionSuggestion.candidates[0]
    : null;
  const applyActiveParse = () => {
    if (phrase) applyPhrase();
    else if (soleMentionCandidate) applyMentionSuggestion(soleMentionCandidate);
  };
  const confirmVisible = phrase !== null || soleMentionCandidate !== null;

  // A date picked by hand replaces the one the line reads, so the words that
  // read it go too rather than being left in the title saying something else.
  const pickStart = (date: Date, lengthMinutes?: number) => {
    if (phrase) {
      const next = withTrailingSpace(phrase.lineWithout);
      setText(next);
      titleCaret.moveCaret(next);
    }
    setStartOverride(date);
    if (phrase) setRepeatPick(draft.repeat);
    if (phrase && draft.durationMinutes !== null) setDurationPick(draft.durationMinutes);
    // A length chosen in the picker replaces one typed in the line, like a picked end.
    if (lengthMinutes !== undefined) {
      if (!phrase && draft.durationSpan) cutFromLine(draft.durationSpan);
      setDurationPick(lengthMinutes);
    }
    setPickerVisible(false);
  };

  // "Other…" in the start picker: keep what it holds and go straight to the end.
  const pickStartThenEnd = (date: Date, lengthMinutes: number | undefined) => {
    pickStart(date, lengthMinutes);
    setEndPickerVisible(true);
  };

  // Takes a live phrase's words out of the line and keeps what it read, for a
  // pick that replaces one part of it and mustn't leave the rest behind.
  const commitPhrase = () => {
    if (!phrase) return;
    const next = withTrailingSpace(phrase.lineWithout);
    setText(next);
    titleCaret.moveCaret(next);
    setStartOverride(rawStart);
    setRepeatPick(draft.repeat);
    if (draft.durationMinutes !== null) setDurationPick(draft.durationMinutes);
  };

  // The end is stored as a length from the start, so a picked end is one. A
  // typed "for 2h" would outrank it, so it comes out of the line like a typed alert.
  const pickEnd = (date: Date) => {
    setEndPickerVisible(false);
    const minutes = Math.round((date.getTime() - effectiveStart.getTime()) / 60000);
    if (minutes < 1) {
      Alert.alert('The end has to be after the start', 'Pick a later time.');
      return;
    }
    if (phrase) commitPhrase();
    else if (draft.durationSpan) cutFromLine(draft.durationSpan);
    setDurationPick(minutes);
  };

  const pickRepeat = (key: string) => {
    if (phrase) commitPhrase();
    setRepeatPick(EVENT_REPEAT_PRESETS.find(p => p.key === key)?.rule ?? null);
  };

  // ==== the exit: write the event ====
  const next = async () => {
    // The line is still the pasted text until the read fills the card.
    if (reading) return;
    // Return on a titled event with no start asks for the start rather than doing nothing.
    if (!startChosen && !isEditing && draft.title.trim().length > 0 && !busy) {
      haptics.tap();
      Keyboard.dismiss();
      setPickerVisible(true);
      return;
    }
    if (!canAdd) return;
    haptics.tap();
    if (editing && original) {
      await saveEdit(editing, original);
      return;
    }
    setBusy(true);
    const saved = await saveEvent(
      quickEventSaveFields({
        title: draft.title,
        start: effectiveStart,
        end: effectiveEnd,
        allDay,
        location: effectiveLocation,
        place: effectivePlace,
        notesOrLink: effectiveNotes,
        repeat: effectiveRepeat,
        alertMinutes: effectiveAlert,
        availability: effectiveAvailability,
        calendarId: effectiveCalendar?.id ?? calendarId,
      }),
      allPersonIds
    );
    setBusy(false);
    // A demo's event is refused on purpose (it would reach the real calendar),
    // which isn't a failure to explain.
    if (!saved && isDemoModeActive()) return;
    if (!saved) {
      alertFailedWithSettings(
        "Couldn’t add the event",
        'Check that calendar access is on in Settings, then try again. The event is still here.'
      );
      return;
    }
    writeQuickEventDefaults({ calendarId: saved.calendarId, alertMinutes: effectiveAlert, availability: effectiveAvailability });
    writeEventMemory(rememberEvent(eventMemory, draft.title, {
      location: effectiveLocation,
      place: effectivePlace ? { latitude: effectivePlace.latitude, longitude: effectivePlace.longitude } : null,
      durationMinutes: allDay ? null : effectiveDuration,
      calendarId: saved.calendarId,
      alertMinutes: effectiveAlert,
      availability: effectiveAvailability,
      at: Date.now(),
    }));
    // A saved event is refreshed with what this one was added with; anything
    // else is offered for saving on the toast. Read fresh, not from state, so
    // a sync that landed while the card was open isn't written back over.
    const savedFields: SavedEventFields = {
      location: effectiveLocation,
      place: effectivePlace ? { latitude: effectivePlace.latitude, longitude: effectivePlace.longitude } : null,
      durationMinutes: allDay ? null : effectiveDuration,
      alertMinutes: effectiveAlert,
      availability: effectiveAvailability,
      calendarTitle: calendars.find(c => c.id === saved.calendarId)?.title ?? effectiveCalendar?.title ?? null,
    };
    const savedBefore = readSavedEvents();
    const savedAfter = recordSavedEventUse(savedBefore, draft.title, savedFields, effectiveStart, Date.now());
    if (savedAfter !== savedBefore) {
      writeSavedEvents(savedAfter);
      // A new appointment starts a new booking cycle, so the old "Book …" goes now.
      useTaskStore.getState().checkBookEventTasks();
    }
    setTravelEventPref(saved.id, { mode: effectiveTravelMode, arriveEarlyMinutes: effectiveArriveEarly, originPlaceId: effectiveTravelOrigin, ...(effectiveTravelOrigin === TRAVEL_ORIGIN_CUSTOM && travelOriginCustom ? { originCustom: travelOriginCustom } : {}), skip: effectiveTravelSkip });
    useEventCreatedToastStore.getState().announce(
      saved.id,
      effectiveStart,
      savedAfter !== savedBefore ? undefined : { title: draft.title.trim(), fields: savedFields, start: effectiveStart },
    );
    onSaved?.(saved.id);
    dismiss();
  };

  // Writes the card back over the event it opened on. The notes field is
  // written only if it was touched, so a note and a link the card shows one of
  // aren't merged or dropped by a save that changed something else.
  const saveEdit = async (target: QuickEventEditTarget, before: EventForEdit) => {
    setBusy(true);
    const fields = quickEventSaveFields({
      title: draft.title,
      start: effectiveStart,
      end: effectiveEnd,
      allDay,
      location: effectiveLocation,
      place: effectivePlace,
      notesOrLink: effectiveNotes,
      alertMinutes: effectiveAlert,
      availability: effectiveAvailability,
      calendarId: effectiveCalendar?.id ?? before.calendarId,
      repeat: before.recurring ? null : effectiveRepeat,
    });
    const alarms = editedAlarms(before, effectiveAlert, allDay);
    if (alarms) fields.alarms = alarms;
    else delete fields.alarms;
    if (effectiveNotes.trim() === originalNotesField.trim()) {
      delete fields.notes;
      delete fields.url;
    } else {
      fields.notes = fields.notes ?? '';
      fields.url = fields.url ?? '';
    }
    const id = await updateEvent(
      target.eventId,
      { start: before.start.toISOString(), end: before.end.toISOString(), title: before.title },
      fields,
      allPersonIds,
      before.recurring ? target.occurrenceStart ?? before.start.toISOString() : null,
    );
    setBusy(false);
    if (!id) {
      if (isDemoModeActive()) return;
      alertFailedWithSettings(
        "Couldn’t save the event",
        'Check that calendar access is on in Settings, then try again. Your changes are still here.'
      );
      return;
    }
    setTravelEventPref(id, { mode: effectiveTravelMode, arriveEarlyMinutes: effectiveArriveEarly, originPlaceId: effectiveTravelOrigin, ...(effectiveTravelOrigin === TRAVEL_ORIGIN_CUSTOM && travelOriginCustom ? { originCustom: travelOriginCustom } : {}), skip: effectiveTravelSkip });
    onSaved?.(id);
    dismiss();
  };

  const confirmDelete = () => {
    if (!editing || !original) return;
    haptics.warning();
    Keyboard.dismiss();
    Alert.alert(
      'Delete this event?',
      original.recurring
        ? 'Only this occurrence is deleted. The rest of the series stays on your calendar.'
        : 'It is removed from your calendar.',
      [
        { text: BUTTON_LABEL.cancel, style: 'cancel' },
        {
          text: BUTTON_LABEL.delete,
          style: 'destructive',
          onPress: async () => {
            if (busy) return;
            setBusy(true);
            const deleted = await deleteEvent(editing.eventId, {
              start: (original.recurring && editing.occurrenceStart) || original.start.toISOString(),
              end: original.end.toISOString(),
              title: original.title,
            });
            setBusy(false);
            if (!deleted) {
              alertFailedWithSettings("Couldn’t delete the event", 'Check that calendar access is on in Settings, then try again.');
              return;
            }
            onDeleted?.();
            dismiss();
          },
        },
      ],
    );
  };

  const readingCalendars = useBusy();
  const openCalendarPicker = async () => {
    haptics.tap();
    Keyboard.dismiss();
    if (calendars.length === 0) await readingCalendars.run(async () => { await loadCalendars(calendarId, true); });
    setCalendarPickerVisible(true);
  };

  const calendarOptions: EventOption[] = calendars.map(c => ({ key: c.id, label: c.title, color: calendarColors[c.id] ?? c.color }));
  // A typed alert ("alert 45m", or one from Other…) isn't in the preset list, so it gets its own row to show as picked.
  const alertChoices = effectiveAlert !== null && !ALERT_CHOICES.includes(effectiveAlert)
    ? [...ALERT_CHOICES, effectiveAlert]
    : ALERT_CHOICES;
  const alertOptions: EventOption[] = [
    { key: 'none', label: describeAlert(null) },
    ...alertChoices.map(m => ({ key: String(m), label: describeAlert(m, allDay) })),
  ];

  const repeatOptions: EventOption[] = [
    { key: 'none', label: 'Never' },
    ...EVENT_REPEAT_PRESETS.map(p => ({ key: p.key, label: p.label })),
  ];
  const travelModeOptions: EventOption[] = travelModePickerOptions(defaultTravelMode, walkUnderMinutes);
  const travelChipLabel = effectiveTravelSkip ? 'No leave-by task' : TRAVEL_MODE_LABELS[effectiveTravelMode ?? defaultTravelMode];
  const arriveOptions: EventOption[] = travelArrivePickerOptions(defaultArriveEarly, effectiveArriveEarly, effectiveStart, d => formatTimeOfDay(d, use24Hour));
  // Only for an event with a place and a time, the only kind a "Leave for" task is written for.
  // A trip clause typed in the line shows its chip even before a place is named.
  const typedTrip = draft.travelMode !== undefined || draft.arriveEarlyMinutes !== undefined || draft.travelOriginId !== undefined;
  const showTravelChips = travelTasksOn && !allDay && (!!effectiveLocation || typedTrip);
  // Where the trip starts only matters to an Apple Maps estimate, so the chip
  // appears with that switch. A pick of a place since removed reads as the
  // Settings default, the same fallback `travelOriginForEvent` applies.
  const originOptions: EventOption[] = travelOriginPickerOptions(defaultOriginPlaceId, savedPlaces, travelOriginCustom);
  const originPickKey = travelOriginPickKey(effectiveTravelOrigin, savedPlaces, travelOriginCustom);
  const pickedOriginName = originPickKey === 'default' ? null : originOptions.find(o => o.key === originPickKey)?.label ?? null;
  const originChipLabel = pickedOriginName ?? travelOriginFor(defaultOriginPlaceId, savedPlaces)?.name ?? TRAVEL_ORIGIN_PHONE_LABEL;
  const showOriginChip = showTravelChips && travelEstimatesOn && !effectiveTravelSkip;

  // ==== layout helpers ====
  const stackRows = (rows: React.ReactNode[]) =>
    rows.filter(Boolean).map((row, i) => (
      <React.Fragment key={i}>
        {i > 0 && <View style={styles.rowSep} />}
        {row}
      </React.Fragment>
    ));
  const section = (label: string, rows: React.ReactNode[]) => (
    <>
      <Text style={styles.groupLabel}>{label}</Text>
      <View style={styles.group}>{stackRows(rows)}</View>
    </>
  );
  const toggleRow = (icon: keyof typeof Ionicons.glyphMap, label: string, on: boolean, onPress: () => void, hint?: string) => (
    <TouchableOpacity
      style={styles.toggleRow}
      onPress={() => { haptics.tap(); onPress(); }}
      activeOpacity={interaction.activeOpacity}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ checked: on }}
    >
      <Ionicons name={icon} size={18} color={on ? colors.accent : colors.textSecondary} />
      <Text style={styles.toggleLabel}>{label}</Text>
      <Toggle value={on} />
    </TouchableOpacity>
  );
  const openPicker = (open: () => void) => () => { Keyboard.dismiss(); open(); };

  // With no place yet the trip rows show but can't be used: a "Leave for" task needs one.
  const travelRowsShown = travelTasksOn && !allDay;
  const travelRowsLocked = !showTravelChips;
  const closeKeyboardOrAskStart = () => {
    // Return on a titled event with no start asks for the start rather than doing nothing.
    if (!startChosen && !isEditing && !reading && draft.title.trim().length > 0) {
      haptics.tap();
      Keyboard.dismiss();
      setPickerVisible(true);
      return;
    }
    Keyboard.dismiss();
  };

  const whenRows = [
    toggleRow('sunny-outline', 'All day', allDay, () => setAllDay(v => !v)),
    <EditorRow
      icon="time-outline"
      label={allDay ? 'Date' : 'Starts'}
      value={startChosen ? describeStart(effectiveStart) : undefined}
      hint="Choose a day and time"
      onPress={openPicker(() => setPickerVisible(true))}
    />,
    !allDay && (
      <EditorRow
        icon="flag-outline"
        label="Ends"
        value={startChosen ? describeStart(effectiveEnd) : undefined}
        // With no start yet there is nothing to measure an end from, so
        // the row asks for the start first.
        onPress={openPicker(() => (startChosen ? setEndPickerVisible(true) : setPickerVisible(true)))}
      />
    ),
    // An edit of a repeating event changes one occurrence, so there is no
    // repeat to set; a one-time event can be made to repeat.
    (!isEditing || (original !== null && !original.recurring)) && (
      <EditorRow
        icon="repeat-outline"
        label="Repeat"
        value={effectiveRepeat ? describeEventRepeatShort(effectiveRepeat) : undefined}
        onPress={openPicker(() => setRepeatPickerVisible(true))}
      />
    ),
  ];

  const locationRow = (
    <View style={styles.fieldRow}>
      <Ionicons name="location-outline" size={18} color={colors.textSecondary} />
      <TextField
        style={[styles.fieldInput, draft.location !== null && styles.fieldInputRead]}
        placeholder="Location"
        // textSecondary, not the usual textTertiary: the travel rows under this
        // one are dimmed until a place is chosen, and a tertiary placeholder
        // read as part of that disabled group instead of the field that unlocks it.
        placeholderTextColor={colors.textSecondary}
        // Read from the line ("at Joe's") the field shows it. Typing here
        // takes that clause out of the line and keeps the typed text as the
        // location, so the two can't hold different places.
        // Last time's place shows here, as an ordinary value to keep or edit.
        value={draft.location ?? (location || memoryLocation || '')}
        onChangeText={text => {
          if (draft.location !== null && draft.locationSpan) cutFromLine(draft.locationSpan);
          setLocation(text);
          setSavedConfirmedKey(null);
        }}
        onSubmitEditing={() => Keyboard.dismiss()}
        returnKeyType="done"
        blurOnSubmit
        keyboardAppearance={isDark ? 'dark' : 'light'}
        accessibilityLabel="Location"
        onFocus={scrollFieldIntoView}
      />
      {placesSearching && <BusyIcon size={iconSize.sm} color={colors.textTertiary} />}
      {placePicked && (
        <Ionicons name="checkmark-circle" size={iconSize.sm} color={colors.accent} accessibilityLabel="Place from Apple Maps" />
      )}
    </View>
  );
  const placeRows = [
    ...savedSuggestions.map(saved => (
      <TouchableOpacity
        key={saved.id}
        style={styles.placeRow}
        onPress={() => pickSavedPlace(saved)}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="button"
        accessibilityLabel={`Use saved place ${saved.name}`}
      >
        <View style={styles.savedPlaceName}>
          <Ionicons name="bookmark-outline" size={13} color={colors.textSecondary} />
          <Text style={styles.placeName} numberOfLines={1}>{saved.name}</Text>
        </View>
        <Text style={styles.placeAddress} numberOfLines={1}>{saved.text}</Text>
      </TouchableOpacity>
    )),
    ...placeResults.map((place, index) => {
      const subtitle = placeSubtitle(place);
      return (
        <TouchableOpacity
          key={`${place.latitude},${place.longitude},${index}`}
          style={styles.placeRow}
          onPress={() => pickPlace(place)}
          activeOpacity={interaction.activeOpacity}
          accessibilityRole="button"
          accessibilityLabel={`Use ${placeLocationText(place)}`}
        >
          <Text style={styles.placeName} numberOfLines={2}>{placeRowTitle(place)}</Text>
          {subtitle && <Text style={styles.placeAddress} numberOfLines={2}>{subtitle}</Text>}
        </TouchableOpacity>
      );
    }),
  ];
  const lockable = (row: React.ReactNode) => (travelRowsLocked ? <View style={styles.locked} pointerEvents="none">{row}</View> : row);
  const whereRows = [
    locationRow,
    ...placeRows,
    travelRowsShown && lockable(
      <EditorRow
        icon="navigate-outline"
        label="Getting there"
        value={travelChipLabel}
        onPress={openPicker(() => setTravelModePickerVisible(true))}
      />
    ),
    travelRowsShown && !effectiveTravelSkip && lockable(
      <EditorRow
        icon="walk-outline"
        label="Arrive"
        value={describeArrivalWithClock(shownArriveEarly, effectiveStart, d => formatTimeOfDay(d, use24Hour))}
        onPress={openPicker(() => setArrivePickerVisible(true))}
      />
    ),
    showOriginChip && (
      <EditorRow
        icon={originChipLabel === TRAVEL_ORIGIN_PHONE_LABEL ? 'locate-outline' : 'home-outline'}
        label="Start from"
        value={originChipLabel}
        onPress={openPicker(() => setOriginPickerVisible(true))}
      />
    ),
  ];

  const detailRows = [
    <EditorRow
      icon="albums-outline"
      label="Calendar"
      value={effectiveCalendar?.title}
      busy={readingCalendars.busy}
      onPress={() => { void openCalendarPicker(); }}
    />,
    <EditorRow
      icon="notifications-outline"
      label="Alert"
      value={alertSet ? describeAlert(effectiveAlert, allDay) : undefined}
      onPress={openPicker(() => setAlertPickerVisible(true))}
    />,
    toggleRow(
      isBusy ? 'eye' : 'eye-outline',
      'Busy',
      isBusy,
      () => { if (draft.availabilitySpan) cutFromLine(draft.availabilitySpan); setAvailabilityPick(isBusy ? 'free' : 'busy'); },
      'On blocks this time on your calendar. Off leaves the time free.',
    ),
    <View style={styles.fieldRow}>
      <Ionicons name="document-text-outline" size={18} color={colors.textSecondary} style={styles.notesIcon} />
      <TextField
        style={[styles.fieldInput, styles.notesInput]}
        placeholder="Notes or link"
        placeholderTextColor={colors.textSecondary}
        value={effectiveNotes}
        onChangeText={value => {
          if (draft.notesSpan) cutFromLine(draft.notesSpan);
          setNotesOrLink(value);
        }}
        multiline
        autoCapitalize="none"
        keyboardAppearance={isDark ? 'dark' : 'light'}
        accessibilityLabel="Notes or link"
        onFocus={scrollFieldIntoView}
      />
    </View>,
  ];

  // Everything this sheet stages before Add. The line, the two text fields and
  // each chip's pick all count, so a swipe can't quietly drop any of them.
  const STAGED_LABELS = [
    'event', 'location', 'notes or link', 'calendar', 'alert', 'availability', 'duration', 'repeat',
    'start time', 'all day', 'travel mode', 'arrive early', 'travel starting point', 'skip travel', 'place', 'people',
  ] as const;
  const stagedSignature = JSON.stringify([
    text, location, notesOrLink, calendarPick, alertPick, availabilityPick, durationPick,
    repeatPick, startOverride?.getTime() ?? null, allDay, travelModePick, arriveEarlyPick,
    travelOriginPick, travelSkipPick, pickedPlace?.text ?? null, personOverrides,
  ]);
  // The first pass after a reset still sees the previous state, so the baseline
  // is taken one render later, and for an edit once the event has loaded.
  useEffect(() => {
    if (!visible) return;
    if (baselineStage.current === 'settling') { baselineStage.current = 'ready'; return; }
    if (baselineStage.current === 'ready' && (!isEditing || original !== null)) {
      baseline.current = stagedSignature;
      baselineStage.current = 'done';
    }
  });
  const handleCancel = () => {
    if (baseline.current === null || baseline.current === stagedSignature) { dismiss(); return; }
    confirmDiscard(dismiss, { changed: changedSlots(STAGED_LABELS, baseline.current, stagedSignature) });
  };

  const canSubmit = draft.title.trim().length > 0 && !reading && (!isEditing || original !== null);

  // ==== render. Everything below is JSX ====
  return (
    <SheetModal
      name="QuickEventSheet"
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleCancel}
      onShow={() => inputRef.current?.focus()}
    >
      <View style={styles.root}>
        <SheetHeader
          title={isEditing ? 'Edit event' : 'New event'}
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} minWidth={72} />}
          right={
            <SheetHeaderButton
              label={isEditing ? BUTTON_LABEL.save : 'Add'}
              onPress={next}
              disabled={!canSubmit}
              // Editing starts by reading the event, before there is anything to save.
              busy={busy || (isEditing && original === null)}
              minWidth={72}
            />
          }
        />
        <View style={styles.titleCard}>
          <View style={styles.inputWrap}>
            {hasOverlay && (
              <HighlightedText
                text={text}
                ranges={highlightRanges}
                quietRanges={settledMentionRanges}
                style={[styles.input, styles.inputOverlay]}
                highlightStyle={styles.inputHighlight}
                quietStyle={styles.inputMention}
                pointerEvents="none"
              />
            )}
            <TextField
              ref={inputRef}
              style={[styles.input, hasOverlay && styles.inputHidden]}
              placeholder={isEditing ? 'Event title' : 'New event…'}
              placeholderTextColor={colors.textTertiary}
              value={text}
              onChangeText={changeLine}
              onSubmitEditing={closeKeyboardOrAskStart}
              returnKeyType="done"
              maxLength={MAX_EVENT_TEXT_CHARS}
              // iOS's inline completion draws over the overlay; see QuickAddModal.
              autoCorrect={!hasOverlay}
              spellCheck
              blurOnSubmit={false}
              onLayout={e => setInputW(e.nativeEvent.layout.width)}
              keyboardAppearance={isDark ? 'dark' : 'light'}
              selection={titleCaret.selection}
              onSelectionChange={titleCaret.onSelectionChange}
              inputAccessoryViewID={Platform.OS === 'ios' ? EVENT_TOKEN_ACCESSORY_ID : undefined}
              accessibilityLabel="Event, with an optional day, time and @people"
            />
            {wantsOverlay && (
              <View style={[styles.measureWrap, styles.measureWide]} pointerEvents="none">
                <Text style={[styles.measureText, styles.measureNatural]} onLayout={e => setTitleW(e.nativeEvent.layout.width)}>
                  {text}
                </Text>
              </View>
            )}
            {activeMatch && (
              <View style={styles.measureWrap} pointerEvents="none">
                <Text style={styles.measureText} onLayout={e => setPrefixW(e.nativeEvent.layout.width)}>
                  {text.slice(0, activeMatch.matchStart)}
                </Text>
                <Text style={styles.measureText} onLayout={e => setMatchW(e.nativeEvent.layout.width)}>
                  {text.slice(0, activeMatch.matchStart)}
                  <Text style={styles.inputHighlight}>{text.slice(activeMatch.matchStart, activeMatch.matchEnd)}</Text>
                </Text>
              </View>
            )}
          </View>
        </View>

        <PastedEventStatus status={pasted.status} onRetry={pasted.retry} />

        {activeMatch && (
          <Animated.View
            style={[styles.tooltipRow, {
              opacity: tooltipAnim,
              transform: [
                { translateY: tooltipAnim.interpolate({ inputRange: [0, 1], outputRange: [-6, 0] }) },
                { scale: tooltipAnim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) },
              ],
            }]}
            onLayout={e => setTooltipRowW(e.nativeEvent.layout.width)}
          >
            <View style={[styles.tooltipAnchor, { marginLeft: bubbleLeft }]}>
              <View style={[styles.tooltipCaret, { marginLeft: caretLeft }]} />
              {candidates ? (
                <View style={styles.tooltipCandidateRow} onLayout={e => setBubbleW(e.nativeEvent.layout.width)}>
                  {candidates.map((candidate, i) => (
                    <PressableScale
                      key={candidate.id}
                      style={styles.tooltipCandidatePill}
                      haptic
                      onPress={() => (ambiguousMention
                        ? applyAmbiguousCandidate(candidate.id)
                        : applyMentionSuggestion(candidate as MentionSuggestionCandidate))}
                      onLayout={e => setCandidateLayoutAt(i, { x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width })}
                    >
                      <Text style={styles.tooltipText} numberOfLines={1}>{candidate.name}</Text>
                    </PressableScale>
                  ))}
                </View>
              ) : (
                <View
                  style={[styles.tooltipPillRow, tooltipRowW > 0 && { maxWidth: tooltipRowW }]}
                  onLayout={e => setBubbleW(e.nativeEvent.layout.width)}
                >
                  <PressableScale style={[styles.tooltipBubble, styles.tooltipBubbleJoined]} onPress={applyPhrase}>
                    <Ionicons name="calendar-outline" size={14} color={colors.onAccent} />
                    <Text style={styles.tooltipText} numberOfLines={1} ellipsizeMode="tail">
                      {describeStart(allDay ? startOfDay(draft.start) : draft.start)}
                    </Text>
                    <View style={styles.tooltipDot} />
                    <Text style={styles.tooltipHint}>Tap to set</Text>
                  </PressableScale>
                  <View style={styles.tooltipDivider} />
                  <PressableScale style={styles.tooltipDismiss} onPress={dismissPhrase} accessibilityLabel="Not that">
                    <Ionicons name="close" size={14} color={colors.onAccent} />
                  </PressableScale>
                </View>
              )}
            </View>
          </Animated.View>
        )}

        <ScrollView
          style={styles.scroll}
          contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + spacing.xl }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          ref={keyboardScroll.ref}
          {...keyboardScroll.props}
        >
          {showSaved && (
            <View style={styles.savedBlock}>
              <View style={styles.savedList}>
                <TouchableOpacity
                  style={styles.savedRow}
                  onPress={() => { haptics.tap(); animateLayout(); setSavedOpen(o => !o); }}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityLabel="Favorite events"
                  accessibilityValue={{ text: `${savedList.length}` }}
                  accessibilityState={{ expanded: savedOpen }}
                >
                  <Ionicons name="bookmark" size={iconSize.sm} color={colors.accent} />
                  <Text style={styles.savedHeaderText}>Favorite events</Text>
                  <Text style={styles.placeAddress}>{savedList.length}</Text>
                  <RotatingChevron open={savedOpen} size={iconSize.sm} color={colors.textSecondary} />
                </TouchableOpacity>
                {savedOpen && savedList.map(event => (
                  <TouchableOpacity
                    key={eventMemoryKey(event.title)}
                    style={[styles.savedRow, styles.placeRowRuled]}
                    onPress={() => pickSaved(event)}
                    onLongPress={() => confirmUnsave(event)}
                    delayLongPress={interaction.delayLongPress}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`${event.title}, ${describeSavedEvent(event)}`}
                    accessibilityHint="Fills in the event. Long press to remove it from saved."
                    accessibilityActions={[{ name: 'longpress', label: 'Remove from saved' }]}
                    onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'longpress') confirmUnsave(event); }}
                  >
                    <Ionicons name="bookmark" size={iconSize.sm} color={colors.accent} />
                    <View style={styles.savedText}>
                      <Text style={styles.placeName} numberOfLines={1}>{event.title}</Text>
                      <Text style={styles.placeAddress} numberOfLines={1}>{describeSavedEvent(event)}</Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          )}
          {savedEventSuggestions.length > 0 && (
            <View style={[styles.savedList, styles.savedBlock]}>
              {savedEventSuggestions.map((event, i) => (
                <TouchableOpacity
                  key={eventMemoryKey(event.title)}
                  style={[styles.savedRow, i > 0 && styles.placeRowRuled]}
                  onPress={() => pickSaved(event)}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="button"
                  accessibilityLabel={`Use favorite event ${event.title}, ${describeSavedEvent(event)}`}
                >
                  <Ionicons name="bookmark" size={iconSize.sm} color={colors.accent} />
                  <View style={styles.savedText}>
                    <Text style={styles.placeName} numberOfLines={1}>{event.title}</Text>
                    <Text style={styles.placeAddress} numberOfLines={1}>{describeSavedEvent(event)}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {namedPeople.length > 0 && (
            <View style={styles.captionRow}>
              <Ionicons name="people-outline" size={13} color={colors.textSecondary} />
              <Text style={styles.captionText} numberOfLines={1}>With {namedPeople.join(', ')}</Text>
            </View>
          )}

          {section('When', whenRows)}

          {conflicts.length > 0 && (
            <View style={styles.conflictBlock}>
              <TouchableOpacity
                style={styles.captionRowTight}
                onPress={() => { haptics.tap(); animateLayout(); setConflictsOpen(v => !v); }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole="button"
                accessibilityLabel={conflictsOpen ? 'Hide overlapping events' : 'Show overlapping events'}
                accessibilityState={{ expanded: conflictsOpen }}
              >
                <Ionicons name="alert-circle-outline" size={13} color={colors.orangeText} />
                <Text style={[styles.captionText, styles.captionWarning]} numberOfLines={1}>
                  {conflictsOpen
                    ? `Overlaps ${conflicts.length} ${conflicts.length === 1 ? 'event' : 'events'}`
                    : `Overlaps ${conflicts[0].title || 'an event'}, ${describeSpan(conflicts[0])}${conflicts.length > 1 ? ` and ${conflicts.length - 1} more` : ''}`}
                </Text>
                <RotatingChevron open={conflictsOpen} size={13} color={colors.textSecondary} />
              </TouchableOpacity>
              {conflictsOpen && conflicts.map((event, i) => (
                <View key={`${event.id}-${event.start}-${i}`} style={styles.conflictItem}>
                  <Text style={styles.conflictTitle} numberOfLines={1}>{event.title || 'Untitled event'}</Text>
                  <Text style={styles.conflictSpan}>{describeSpan(event)}</Text>
                </View>
              ))}
            </View>
          )}

          <OnCallWarning text={onCallWarning} />

          {freeSlot !== null && rawStart === freeSlot && (
            <View style={styles.captionRow}>
              <Ionicons name="time-outline" size={13} color={colors.textSecondary} />
              <Text style={styles.captionText} numberOfLines={1}>The first free time that day</Text>
            </View>
          )}

          {usingMemory && (
            <View style={styles.captionRow}>
              <Ionicons name="refresh-outline" size={13} color={colors.textSecondary} />
              <Text style={styles.captionText} numberOfLines={1}>
                {savedEventMatch
                  ? `Filled in from your saved “${draft.title.trim()}”`
                  : `Filled in from your last “${draft.title.trim()}”`}
              </Text>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); animateLayout(); setMemoryDismissedKey(memoryKey); }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel="Don’t fill in from last time"
              >
                <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
              </HoverTouchable>
            </View>
          )}

          {section('Where', whereRows)}

          {travelRowsShown && travelRowsLocked && (
            <HelpText style={styles.lockedHint}>Choose a place to set how you get there.</HelpText>
          )}

          {savedInUse && (
            <View style={styles.captionRow}>
              <Ionicons name="bookmark" size={13} color={colors.textSecondary} />
              <Text style={styles.captionText} numberOfLines={1}>{savedInUse.text}</Text>
              <HoverTouchable
                activeOpacity={interaction.activeOpacity}
                onPress={() => { haptics.tap(); animateLayout(); setSavedConfirmedKey(null); }}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                accessibilityRole="button"
                accessibilityLabel={`Use “${savedInUse.name}” as typed`}
              >
                <Ionicons name="close-circle" size={16} color={colors.textTertiary} />
              </HoverTouchable>
            </View>
          )}

          {canSavePlace && (
            <View style={styles.placeOffer}>
              <InlineAction
                icon="bookmark-outline"
                label="Save place"
                variant="neutral"
                onPress={savePlace}
                accessibilityLabel="Save this location as a named place"
              />
              <Text style={styles.placeOfferText}>Type its name instead of the address next time.</Text>
            </View>
          )}

          {!placeSuggestionsEnabled && wantsPlaces && (
            <View style={styles.placeOffer}>
              <InlineAction
                icon="search-outline"
                label="Suggest places"
                variant="neutral"
                onPress={() => setPlaceSuggestionsEnabled(true)}
                accessibilityLabel="Turn on place suggestions from Apple Maps"
              />
              <Text style={styles.placeOfferText}>Looks up what you type in Apple Maps.</Text>
            </View>
          )}

          {section('Details', detailRows)}

          {travelRowsShown && !travelRowsLocked && !effectiveTravelSkip && effectiveStart
            && alertAfterArrival(effectiveAlert, shownArriveEarly, allDay) && (
            <View style={styles.placeOffer}>
              <InlineAction
                icon="notifications-outline"
                label={`Alert at ${formatTimeOfDay(arriveClockFor(effectiveStart, shownArriveEarly), use24Hour)}`}
                variant="neutral"
                onPress={() => {
                  if (draft.alertSpan) cutFromLine(draft.alertSpan);
                  setAlertPick(shownArriveEarly);
                }}
                accessibilityLabel="Move the alert to the arrival time"
              />
              <Text style={styles.placeOfferText}>
                The alert is set for {formatTimeOfDay(addMinutes(effectiveStart, -(effectiveAlert ?? 0)), use24Hour)}, after you should arrive.
              </Text>
            </View>
          )}

          {canFavorite && (
            <View style={styles.placeOffer}>
              {favoriteChanged ? (
                <InlineAction
                  icon="star"
                  label="Update favorite"
                  onPress={saveFavorite}
                  accessibilityLabel={`Save these changes to the favorite event ${favoriteTitle}`}
                />
              ) : (
                <InlineAction
                  icon={isFavorite ? 'star' : 'star-outline'}
                  label={isFavorite ? 'Favorite' : 'Add to favorites'}
                  variant="neutral"
                  disabled={isFavorite}
                  onPress={addFavorite}
                  accessibilityLabel={isFavorite
                    ? `${favoriteTitle} is a favorite event`
                    : `Add ${favoriteTitle} to favorite events so you can add it again quickly`}
                />
              )}
              <HelpText style={styles.placeOfferText}>
                {favoriteChanged
                  ? 'Saves these changes to your favorite. No event is added.'
                  : isFavorite
                    ? 'Listed under Favorite events. Adding it keeps it up to date.'
                    : 'Re-add it with one tap from Favorite events.'}
              </HelpText>
            </View>
          )}

          {isEditing && original && (
            <View style={styles.deleteRow}>
              <InlineAction
                icon="trash-outline"
                label="Delete event"
                variant="neutral"
                tint={colors.red}
                onPress={confirmDelete}
                accessibilityLabel="Delete this event"
              />
            </View>
          )}
        </ScrollView>

      </View>
      <TitleTokenAccessory
        nativeID={EVENT_TOKEN_ACCESSORY_ID}
        tokens={EVENT_TOKENS}
        onInsert={insertToken}
        onConfirm={applyActiveParse}
        confirmVisible={confirmVisible}
      />
      <CalendarPicker
        visible={pickerVisible}
        value={rawStart}
        mode={allDay ? 'date' : 'datetime'}
        title={allDay ? 'Date' : 'Starts'}
        dayShortcuts
        lengthMinutes={allDay ? undefined : effectiveDuration}
        onOtherLength={pickStartThenEnd}
        onConfirm={pickStart}
        onCancel={() => setPickerVisible(false)}
      />
      <CalendarPicker
        visible={endPickerVisible}
        value={effectiveEnd}
        startsAt={effectiveStart}
        mode="end"
        title="Ends"
        onConfirm={pickEnd}
        onCancel={() => setEndPickerVisible(false)}
      />
      <EventOptionSheet
        visible={repeatPickerVisible}
        title="Repeat"
        options={repeatOptions}
        selectedKey={eventRepeatPresetKey(effectiveRepeat) ?? 'none'}
        onSelect={pickRepeat}
        onClose={() => setRepeatPickerVisible(false)}
      />
      <EventOptionSheet
        visible={calendarPickerVisible}
        title="Calendar"
        options={calendarOptions}
        selectedKey={effectiveCalendar?.id ?? null}
        emptyText="No calendar on this device can take new events. Turn on calendar access or add an editable calendar in Settings."
        onSelect={id => {
          // A typed "in Work calendar" would outrank the pick, so it leaves the line.
          if (draft.calendarSpan) cutFromLine(draft.calendarSpan);
          setCalendarPick(id);
        }}
        onClose={() => setCalendarPickerVisible(false)}
      />
      <EventOptionSheet
        visible={alertPickerVisible}
        title="Alert"
        options={alertOptions}
        selectedKey={effectiveAlert === null ? 'none' : String(effectiveAlert)}
        onSelect={key => {
          // A typed "alert 30m" would outrank the pick, so a pick takes it out
          // of the line rather than being dropped.
          if (draft.alertSpan) cutFromLine(draft.alertSpan);
          setAlertPick(key === 'none' ? null : Number(key));
        }}
        onOther={() => setAlertCustomVisible(true)}
        onClose={() => setAlertPickerVisible(false)}
      />
      <CustomMinutesPrompt
        visible={alertCustomVisible}
        title="Alert"
        range={ALERT_RANGE}
        initialMinutes={effectiveAlert}
        onSubmit={minutes => {
          if (draft.alertSpan) cutFromLine(draft.alertSpan);
          setAlertPick(minutes);
        }}
        onClose={() => setAlertCustomVisible(false)}
      />
      <EventOptionSheet
        visible={travelModePickerVisible}
        title="Getting there"
        options={travelModeOptions}
        selectedKey={effectiveTravelSkip ? TRAVEL_SKIP_KEY : effectiveTravelMode ?? 'default'}
        onSelect={key => {
          if (draft.travelSpan) cutFromLine(draft.travelSpan);
          // The other picks stay as they were, so choosing a mode again picks up where it left off.
          setTravelSkipPick(key === TRAVEL_SKIP_KEY);
          if (key !== TRAVEL_SKIP_KEY) setTravelModePick(key === 'default' ? null : (key as TravelMode));
        }}
        onClose={() => setTravelModePickerVisible(false)}
      />
      <EventOptionSheet
        visible={arrivePickerVisible}
        title="Arrive"
        note={travelArriveNote(effectiveStart, d => formatTimeOfDay(d, use24Hour), travelEstimatesOn)}
        options={arriveOptions}
        selectedKey={effectiveArriveEarly === null ? 'default' : String(effectiveArriveEarly)}
        onSelect={key => {
          if (draft.arriveSpan) cutFromLine(draft.arriveSpan);
          setArriveEarlyPick(key === 'default' ? null : Number(key));
        }}
        onOther={() => setArriveAtVisible(true)}
        onClose={() => setArrivePickerVisible(false)}
      />
      <ArriveAtSheet
        visible={arriveAtVisible}
        start={effectiveStart}
        currentMinutes={shownArriveEarly}
        onSubmit={minutes => {
          if (draft.arriveSpan) cutFromLine(draft.arriveSpan);
          setArriveEarlyPick(minutes);
        }}
        onClose={() => setArriveAtVisible(false)}
      />
      <EventOptionSheet
        visible={originPickerVisible}
        title="Start from"
        options={originOptions}
        selectedKey={originPickKey}
        onSelect={key => {
          if (draft.originSpan) cutFromLine(draft.originSpan);
          setTravelOriginPick(key === 'default' ? null : key);
        }}
        onOther={() => setAddressPickerVisible(true)}
        otherLabel="Other address…"
        footer={travelOriginPick === TRAVEL_ORIGIN_CUSTOM && travelOriginCustom ? 'The address you picked is used for this event only.' : undefined}
        onClose={() => setOriginPickerVisible(false)}
      />
      <TravelAddressSheet
        visible={addressPickerVisible}
        places={savedPlaces}
        onUse={(address, saveAs) => {
          if (draft.originSpan) cutFromLine(draft.originSpan);
          const saved = saveAs ? saveOriginAsPlace(savedPlaces, address, saveAs) : null;
          if (saved) {
            // Kept as a place, so the pick is that place and not a one-off.
            writeSavedPlaces(saved.places);
            setSavedPlaces(saved.places);
            setTravelOriginPick(saved.id);
            setTravelOriginCustom(null);
          } else {
            setTravelOriginPick(TRAVEL_ORIGIN_CUSTOM);
            setTravelOriginCustom(address);
          }
        }}
        onClose={() => setAddressPickerVisible(false)}
      />
      <NameSheet request={namingPlace} onClose={() => setNamingPlace(null)} />
    </SheetModal>
  );
}


/** A typed alert runs from a minute to a week before the event, as in a saved event. */
const ALERT_RANGE = { min: 1, max: 7 * 24 * 60 };

// Mirrors QuickAddModal's card, input and tooltip styles; the notes on why
// each value is what it is live there.
const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  titleCard: {
    marginHorizontal: spacing.md,
    marginTop: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.bgSecondary,
  },
  inputWrap: { position: 'relative' },
  input: { fontSize: font.xl, color: colors.text, paddingVertical: spacing.smd },
  inputOverlay: { position: 'absolute', top: 0, left: 0, right: 0 },
  inputHidden: { color: 'transparent' },
  // No fontWeight on the title input or anything drawn over it. The app's fonts are
  // static faces, so a nested overlay segment doesn't pick up the input's weight:
  // the plain words rendered lighter than the real field, the caret (placed by the
  // field) drifted right of the overlay text, and a title long enough to drop the
  // overlay jumped to bold. Same as QuickAddModal.
  inputHighlight: { color: colors.accent, backgroundColor: colors.accentSubtle },
  inputMention: { color: colors.accent },
  measureWrap: { position: 'absolute', top: 0, left: 0, opacity: 0 },
  measureText: { fontSize: font.xl },
  // Wide enough that the title never wraps while it's being measured, with the
  // text shrink-wrapped so its reported width is the line's own.
  measureWide: { width: 10000 },
  measureNatural: { alignSelf: 'flex-start' },
  // Zero height with the bubble overflowing it: a popover over the fields, not a
  // row that pushes them down. Inset by the title card's padding so the bubble's
  // x positions line up with the text field's own.
  tooltipRow: { height: 0, marginHorizontal: spacing.md + spacing.md, zIndex: 2, overflow: 'visible' },
  // Absolute so the bubble sizes itself rather than being laid out inside the
  // row's zero height, which squashed its content to a sliver. Offset by `top`,
  // not a margin on the row, so the rows below never move when it appears.
  tooltipAnchor: { position: 'absolute', top: 2, left: 0 },
  tooltipCaret: {
    width: 0,
    height: 0,
    borderLeftWidth: 6,
    borderRightWidth: 6,
    borderBottomWidth: 6,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: colors.accentFill,
    marginBottom: -1,
  },
  tooltipBubble: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xsm,
    paddingHorizontal: spacing.smd,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.accentFill,
  },
  tooltipPillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: colors.accentFill,
    borderRadius: radius.md,
  },
  tooltipBubbleJoined: { flexShrink: 1, borderTopRightRadius: 0, borderBottomRightRadius: 0 },
  tooltipDismiss: {
    flexShrink: 0,
    alignSelf: 'stretch',
    justifyContent: 'center',
    paddingVertical: 7,
    paddingHorizontal: spacing.xsm,
    borderTopRightRadius: radius.md,
    borderBottomRightRadius: radius.md,
    backgroundColor: colors.accentFill,
  },
  tooltipDivider: { width: 1, alignSelf: 'stretch', marginVertical: 7, backgroundColor: colors.onAccent, opacity: 0.25 },
  tooltipCandidateRow: { flexDirection: 'row', alignSelf: 'flex-start', gap: spacing.xsm },
  tooltipCandidatePill: {
    paddingHorizontal: spacing.smd,
    paddingVertical: 7,
    borderRadius: radius.md,
    backgroundColor: colors.accentFill,
  },
  tooltipText: { color: colors.onAccent, fontSize: font.sm, fontWeight: fontWeight.semibold, flexShrink: 1 },
  tooltipDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: colors.onAccent, opacity: 0.6 },
  tooltipHint: { color: colors.onAccent, fontSize: font.xs, fontWeight: fontWeight.medium, opacity: 0.75 },

  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.md, paddingTop: spacing.xs },
  // The section headings every editor sheet uses.
  groupLabel: {
    ...sheetHead(colors),
    marginTop: spacing.md,
    marginBottom: spacing.xsm,
  },
  group: { borderRadius: radius.md, backgroundColor: colors.bgSecondary, overflow: 'hidden' },
  rowSep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: spacing.md + 18 + spacing.md },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 13,
  },
  toggleLabel: { flex: 1, color: colors.text, fontSize: font.md },
  // A text field that lives in a card row, in the place of an EditorRow.
  fieldRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.md, minHeight: 48 },
  fieldInput: { flex: 1, fontSize: font.md, color: colors.text, paddingVertical: spacing.smd },
  fieldInputRead: { color: colors.accent },
  notesInput: { minHeight: 72, textAlignVertical: 'top' },
  notesIcon: { alignSelf: 'flex-start', marginTop: spacing.smd },
  // The trip rows before a place is set: shown so they can be found, not usable yet.
  locked: { opacity: 0.4 },
  lockedHint: { color: colors.textSecondary, fontSize: font.xs, marginTop: spacing.xsm, marginLeft: spacing.xs },

  savedPlaceName: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  placeRow: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm, gap: spacing.xxs },
  // The saved list folds under its own header row; the block carries the gap below.
  savedBlock: { marginTop: spacing.xs },
  savedHeaderText: { flex: 1, color: colors.textSecondary, fontSize: font.sm, fontWeight: fontWeight.medium },
  savedList: { borderRadius: radius.md, backgroundColor: colors.bgSecondary, overflow: 'hidden' },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.smd },
  savedText: { flex: 1, gap: spacing.xxs },
  placeRowRuled: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  placeName: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
  placeAddress: { color: colors.textSecondary, fontSize: font.xs },
  placeOffer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.sm },
  placeOfferText: { flex: 1, color: colors.textSecondary, fontSize: font.xs },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginTop: spacing.sm, marginHorizontal: spacing.xs },
  captionText: { flex: 1, color: colors.textSecondary, fontSize: font.xs },
  // The icon carries the orange; orange text on a light card is too faint to read.
  captionWarning: { color: colors.text },
  captionRowTight: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  // The expanded list sits under its header row; the block carries the gap above it.
  conflictBlock: { marginTop: spacing.sm, marginHorizontal: spacing.xs },
  conflictItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: spacing.md + spacing.xs, paddingTop: spacing.xs },
  conflictTitle: { flex: 1, color: colors.text, fontSize: font.xs },
  conflictSpan: { color: colors.textSecondary, fontSize: font.xs },
  deleteRow: { flexDirection: 'row', marginTop: spacing.lg, justifyContent: 'flex-end' },
});
