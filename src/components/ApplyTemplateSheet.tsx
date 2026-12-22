// The sheet that runs a template. One component holding most of the file, so
// grep a landmark rather than reading it start to finish:
//
//   ==== <name> ====        the section banners through the logic half
//   QuestionRow, AnchorRow  the two row components after it
//   makeStyles              styles, at the bottom
import React, { useRef, useEffect, useMemo, useState } from 'react';
import { useSubmitOnce } from '../hooks/useSubmitOnce';
import {
  Keyboard,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  Animated,
  useWindowDimensions,
  PanResponder,
  StyleSheet,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SheetModal } from './SheetModal';
import { Toggle } from './Toggle';
import { SafeBlurView } from './SafeBlurView';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '../theme/ThemeContext';
import { useTheme } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, lineHeight, border, animation, interaction, sheetBottomInset, type Colors } from '../theme';
import { useTextScale } from '../hooks/useTextScale';
import { haptics } from '../utils/haptics';
import { useShallow } from 'zustand/react/shallow';
import { addDays } from 'date-fns/addDays';
import { differenceInCalendarDays } from 'date-fns/differenceInCalendarDays';
import { useTemplateStore } from '../store/useTemplateStore';
import { useProjectStore } from '../store/useProjectStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useOnCallStore } from '../store/useOnCallStore';
import { useCalendarStore } from '../store/useCalendarStore';
import { useEventTaskLinkStore } from '../store/useEventTaskLinkStore';
import { useEventPeopleStore } from '../store/useEventPeopleStore';
import { useStoreWhileOpen } from '../hooks/useStoreWhileOpen';
import type { BusyEvent } from '../utils/calendarBusy';
import { anchorsForEvent, eventPickerSections, eventTaskKey } from '../utils/eventTaskLinks';
import { peopleForEvent } from '../utils/eventPeople';
import { EventPickerSheet } from './EventPickerSheet';
import { weatherGearVerdict, type WeatherGearVerdict } from '../utils/tripForecast';
import { awaySpanOf, awayNights } from '../utils/awayDates';
import { useDestinationForecast, type DestinationForecastLines } from '../hooks/useDestinationForecast';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import {
  resolveOffsetDate,
  formatOffsetLabel,
  anchorLabel,
  buildApplyTree,
  flattenApplyTree,
  leafIdsUnder,
  expandSelectionWithAncestors,
  extractPlaceholders,
  substitutePlaceholders,
  declaresRunPlaceholder,
  resolveApplyContainer,
  runContainerName,
  RUN_PLACEHOLDER,
  placeholderKey,
  type TemplateAnchors,
  type ApplyTreeNode,
  sectionApplyTree,
} from '../utils/templateUtils';
import { formatScheduledDate, dayKeyOf, getCurrentDayStart } from '../utils/dateUtils';
import { TITLE_MAX_LENGTH } from '../types';
import {
  questionsForTree,
  resolveAnswers,
  type WeatherGearTicks,
  placeholderValuesFor,
  initialLeafSelection,
  sortCheckedFirst,
  reselectForAnswers,
  onCallNote,
  questionLabel,
  displayOptions,
  toggleAnswer,
  answerValues as answerValuesOf,
  applyItemVariant,
  personIdsFromAnswer,
  personIdsToAnswer,
  personIdsForAnswers,
} from '../utils/templateQuestions';
import { confirmDiscard } from '../utils/confirmDiscard';
import { WhenPicker } from './WhenPicker';
import { EditorRow } from './EditorRow';
import { PillGroup } from './PillGroup';
import { InlineAction } from './InlineAction';
import { useNavigation, useRoute } from '@react-navigation/native';
import { SheetScrim } from './SheetScrim';
import { usePersonStore, displayNameOf } from '../store/usePersonStore';
import type { Task, TaskTemplate, TemplateContainer, TemplateItem, TemplateQuestion, Person, WeatherCondition } from '../types';
import { useSheetMotion } from '../hooks/useSheetMotion';
import { useKeyboardLift } from '../hooks/useKeyboardLift';
import { TextField } from './TextField';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { BUTTON_LABEL } from '../copy/shared';
import { RotatingChevron } from './RotatingChevron';
import { overlayDock } from '../utils/frameWidth';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  visible: boolean;
  template: TaskTemplate | null;
  onClose: () => void;
  /** Land every created task in this existing project instead of the template's own container — see ApplyTemplateOptions.targetProjectId. */
  projectId?: string;
  /** Make the run a new project whatever the template's container — see ApplyTemplateOptions.asProject. */
  asProject?: boolean;
  /** Fires once the sheet has finished dismissing, with every task the apply created (empty if the run had nothing selected). Lets a caller jump straight to the first one rather than leaving it to be found. */
  onApplied?: (tasks: Task[]) => void;
  /**
   * Anchor dates to open with, ahead of a target project's away span. A
   * calendar event's first and last day, when a template is planned around one.
   */
  initialAnchors?: TemplateAnchors;
  /** What to name the run to begin with (the event's title). */
  initialRunName?: string;
  /**
   * People every created task is with, on top of any a 'people' question
   * names: whoever the event is linked to.
   */
  extraPersonIds?: readonly string[];
  /**
   * The calendar event this run is planned around from the start: its dates,
   * title and people fill the sheet in, and the tasks are recorded against it.
   * The "For an event" row picks one, or changes this one.
   */
  event?: BusyEvent | null;
}

const NO_EVENTS: BusyEvent[] = [];

/** Sub-label for a checklist row: live dates when its anchor is set, offset labels otherwise. */
function itemSublabel(item: TemplateItem, anchors: TemplateAnchors, away = false, onlyDate = false): string | null {
  const parts: string[] = [];
  const anchor = item.anchor === 'end' ? anchors.end : anchors.start;
  const due = resolveOffsetDate(anchor, item.dueOffsetDays);
  const defer = resolveOffsetDate(anchor, item.deferOffsetDays);
  if (due) {
    parts.push(`Due ${formatScheduledDate(due)}`);
  } else if (item.dueOffsetDays !== null) {
    parts.push(`Due ${formatOffsetLabel(item.dueOffsetDays).toLowerCase()}`);
  }
  if (defer) {
    parts.push(`Hidden until ${formatScheduledDate(defer)}`);
  } else if (item.deferOffsetDays !== null) {
    parts.push(`Hidden until ${formatOffsetLabel(item.deferOffsetDays).toLowerCase()}`);
  }
  if (item.timeSegments.length > 0) {
    parts.push(item.timeSegments.join(', '));
  }
  // With a single date on the sheet there is nothing to tell it apart from.
  if ((item.dueOffsetDays !== null || item.deferOffsetDays !== null) && !anchor && !onlyDate) {
    parts.push(`from ${anchorLabel(item.anchor, away).toLowerCase()}`);
  }
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** What the run name will do, given the container this apply resolves to. Doubles as the field's only in-app documentation. */
function runNameHint(container: TemplateContainer, upgraded: boolean, hasPlaceholders: boolean, blankName: string): string {
  const fills = hasPlaceholders ? ' The name also fills in the blanks below.' : '';
  // runContainerName: a grouped run left blank still makes its project.
  const blank = blankName ? ` Left blank, the project is named “${blankName}”.` : '';
  if (container === 'project') {
    return upgraded
      ? `Optional. Names the project these tasks land in. This template’s groups become stacks inside it.${blank}${fills}`
      : `Optional. Names the project these tasks land in, dated by the start and end dates above.${blank}${fills}`;
  }
  if (container === 'stack') return `Optional. Names the stack these tasks land in.${fills}`;
  if (container === 'task') return `Optional. Names the task these become subtasks of.${fills}`;
  return `Optional. Fills in the blanks below.`;
}

/** The glyph beside a weather gear row's reason, by the weather it is for. */
const GEAR_ICONS: Record<WeatherCondition, React.ComponentProps<typeof Ionicons>['name']> = {
  rainy: 'rainy-outline',
  snowy: 'snow-outline',
  sunny: 'sunny-outline',
  cold: 'thermometer-outline',
  hot: 'thermometer-outline',
};

/**
 * Bottom sheet for applying a template, in two screens. First what the run is
 * about: answer whatever it asks, pick the anchor dates. Then which items to
 * include (optional items start unchecked, including whole nested-template
 * blocks; a conditioned one starts on what the answers say), then create them
 * all as real tasks. A template with nothing to ask opens on the items.
 */
export function ApplyTemplateSheet({ visible, template: liveTemplate, onClose, projectId, asProject = false, onApplied, initialAnchors, initialRunName, extraPersonIds, event = null }: Props) {
  // ==== store bindings and the template tree ====
  // Held past the host clearing it, so the `return null` below can't tear the
  // presented sheet out of the tree while it is still closing: every host
  // clears the template in the same commit that lowers `visible`, and that
  // unmount is the freeze CLAUDE.md's SheetModal notes describe.
  const template = useSheetSubject(liveTemplate);
  const navigation = useNavigation<any>();
  const route = useRoute();
  const colors = useColors();
  const { isDark } = useTheme();
  const textScaleFactor = useTextScale();
  const styles = useMemo(() => makeStyles(colors, textScaleFactor), [colors, textScaleFactor]);
  const templates = useTemplateStore(useShallow(s => s.templates));
  const applyTemplate = useTemplateStore(s => s.applyTemplate);

  const templatesById = useMemo(() => new Map(templates.map(t => [t.id, t])), [templates]);
  const tree = useMemo(
    () => (template ? buildApplyTree(template.items, template.id, templatesById) : []),
    [template, templatesById]
  );

  /**
   * Whether this run's two dates are days away from home.
   *
   * Read off the template's own nomination, or off the project being applied
   * into when that already holds a trip — the second needs no flag, since a
   * project with a span has said so by having one.
   */
  const targetProject = useProjectStore(
    s => (projectId ? s.projects.find(p => p.id === projectId) ?? null : null),
  );
  const away = (template?.anchorsAreAway ?? false) || (targetProject ? awaySpanOf(targetProject) !== null : false);

  // ==== local state: the selection, anchors, run name and answers ====
  // Leaf item ids the user has checked — the only ids the checklist UI
  // itself needs to track; ref-item ids are derived at apply time.
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  // Bumped whenever the selection is decided by the template or its answers (not by a tap), which re-sorts the list.
  const [sortStamp, setSortStamp] = useState(0);
  const [collapsedRefIds, setCollapsedRefIds] = useState<Set<string>>(new Set());
  const [startAnchor, setStartAnchor] = useState<Date | null>(null);
  const [endAnchor, setEndAnchor] = useState<Date | null>(null);
  const [calendarTarget, setCalendarTarget] = useState<'start' | 'end' | null>(null);
  // What this run of the template is about ("Camping w/ Dan"), and values for
  // any `{name}` blanks its items declare. Both empty = the original behavior.
  const [runName, setRunName] = useState('');
  // Create the run's project in Draft. See TemplateRunOptions.draft.
  const [draft, setDraft] = useState(false);
  const [placeholderValues, setPlaceholderValues] = useState<Record<string, string>>({});
  // Only what's been answered by hand, keyed by question id — an untouched
  // number question keeps following the anchor dates as they're picked, which
  // is the whole point of asking a trip's length by asking its dates.
  const [typedAnswers, setTypedAnswers] = useState<Record<string, string>>({});
  // Which screen of the run is showing: what it's about (name, questions,
  // blanks, dates), then which items to create. A template with nothing to ask
  // skips the first (`onItems` below).
  const [step, setStep] = useState<'details' | 'items'>('details');
  const anchors: TemplateAnchors = { start: startAnchor, end: endAnchor };
  // The calendar event the run is planned around, and whether its picker is up.
  const [linkedEvent, setLinkedEvent] = useState<BusyEvent | null>(null);
  const [eventPickerOpen, setEventPickerOpen] = useState(false);
  const eventPeopleLinks = useEventPeopleStore(s => s.links);
  const addEventTasks = useEventTaskLinkStore(s => s.addTasks);
  // Read only while open (a sheet on a busy screen stays mounted once seen).
  const calendarEvents = useStoreWhileOpen(useCalendarStore, visible, s => s.events, NO_EVENTS);
  const aheadEvents = useStoreWhileOpen(useCalendarStore, visible, s => s.aheadEvents, NO_EVENTS);
  const hasUpcomingEvents = useMemo(
    () => visible && eventPickerSections([calendarEvents, aheadEvents], new Date(), getCurrentDayStart()).length > 0,
    [visible, calendarEvents, aheadEvents],
  );
  const startingRunName = initialRunName ?? event?.title ?? '';

  const questions = useMemo(() => questionsForTree(tree, templatesById), [tree, templatesById]);
  // The on-call shifts, for a question that starts from them. Null until the
  // phone has read them (nothing marks an event as on call, or demo mode).
  const onCallSpans = useOnCallStore(s => s.spans);
  const onCallLoaded = useOnCallStore(s => s.loaded);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);
  const onCall = useMemo(
    () => (onCallLoaded ? { spans: onCallSpans, dayResetTime } : null),
    [onCallLoaded, onCallSpans, dayResetTime],
  );
  const answers = resolveAnswers(questions, typedAnswers, anchors, onCall);
  const people = usePersonStore(useShallow(s => s.people.filter(p => !p.archived)));
  // A 'people' question with nobody on the People screen yet would render an
  // empty picker — exactly the "prompt to start filing your friends" rule 3
  // (docs/arch/people.md) rules out — so it doesn't render at all, the same
  // way MealEntrySheet's guest picker omits itself rather than showing empty.
  const visibleQuestions = questions.filter(q => q.kind !== 'people' || people.length > 0);

  // The forecast line under a question that asks for it ("What's the weather
  // like?"). Where: the project this lands in, else a `{destination}` blank
  // the run answers. When: the two dates picked above, else that project's
  // away span. The line only states the forecast, and answers nothing (see
  // TemplateQuestion.showForecast). Nothing is fetched unless a question asks
  // or an item is weather gear, which decides its own tick from it below.
  const gearConditions = useMemo(
    () => [...new Set(flattenApplyTree(tree).flatMap(l => (l.item.weatherGear ? [l.item.weatherGear] : [])))],
    [tree],
  );
  const wantsForecast = visibleQuestions.some(q => q.showForecast) || gearConditions.length > 0;
  const forecastEnabled = useSettingsStore(s => s.destinationForecastEnabled);
  const metric = useSettingsStore(s => s.unitSystem === 'metric');
  const destinationBlank = placeholderKey('destination');
  const typedDestination = (
    placeholderValuesFor(questions, answers)[destinationBlank] ?? placeholderValues[destinationBlank] ?? ''
  ).trim();
  const placeNow = wantsForecast ? (targetProject?.destination?.trim() || typedDestination || null) : null;
  const forecastPlace = useDebouncedValue(placeNow, 600);
  const targetSpan = targetProject ? awaySpanOf(targetProject) : null;
  const forecastStart = startAnchor ?? targetSpan?.start ?? null;
  const forecastEnd = endAnchor ?? (startAnchor ? null : targetSpan?.end ? addDays(targetSpan.end, -1) : null);
  // Days the run covers with both ends counted (the 3rd to the 10th is 8), which
  // is what the forecast's "reaches the first N of M days" compares against.
  const forecastSpanDays = forecastStart
    ? differenceInCalendarDays(forecastEnd ?? forecastStart, forecastStart) + 1
    : null;
  const forecast = useDestinationForecast(
    forecastPlace,
    forecastStart ? dayKeyOf(forecastStart) : null,
    forecastStart ? dayKeyOf(forecastEnd ?? forecastStart) : null,
    forecastSpanDays,
  );
  // Whether each kind of weather gear starts ticked, and the line its rows show
  // saying why. A place still being typed counts as loading, so the row doesn't
  // flash "no forecast was found" for a destination that hasn't been asked about yet.
  const gearVerdicts: Partial<Record<WeatherCondition, WeatherGearVerdict>> = {};
  for (const condition of gearConditions) {
    gearVerdicts[condition] = weatherGearVerdict(condition, {
      enabled: forecastEnabled,
      hasPlace: placeNow !== null,
      hasDates: forecastStart !== null,
      loading: forecast.loading || placeNow !== forecastPlace,
      forecast: forecast.summary,
      spanDays: forecastSpanDays,
      metric,
    });
  }
  const gearTicks: WeatherGearTicks = {};
  for (const condition of gearConditions) gearTicks[condition] = gearVerdicts[condition]!.tick;
  const gearTicksKey = JSON.stringify(gearTicks);

  const sheet = useSheetMotion(visible);
  const { translateY, backdropOpacity } = sheet;
  // The run name, the questions and the blanks all sit above the item list,
  // in a card anchored to the bottom of the screen, so the keyboard covered
  // the very field it opened for. The card rides up with it instead, and the
  // body (questions through checklist) scrolls (`flexShrink` below) to keep it on screen.
  const keyboard = useKeyboardLift(visible);
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  // ==== effects: loading a template into the sheet, and re-selecting on answers ====
  useEffect(() => {
    if (visible && template) {
      // Non-optional leaves start checked; optional ones (and everything under
      // an optional nested-template block) start unchecked — and a conditioned
      // one starts on whatever its question's default answer says.
      const freshTree = buildApplyTree(template.items, template.id, templatesById);
      const freshQuestions = questionsForTree(freshTree, templatesById);
      setSelectedIds(initialLeafSelection(
        freshTree,
        freshQuestions,
        resolveAnswers(freshQuestions, {}, { start: null, end: null }, null),
      ));
      setSortStamp(n => n + 1);
      setCollapsedRefIds(new Set());
      // Applying into a project that already holds a trip: its dates are the
      // anchors, so `{nights}` and every offset come out right without them
      // being typed twice. This direction needs no nomination on the template —
      // the project declared itself by having a span.
      const span = targetProject ? awaySpanOf(targetProject) : null;
      const eventAnchors = event ? anchorsForEvent(event) : null;
      setStartAnchor(initialAnchors?.start ?? eventAnchors?.start ?? span?.start ?? null);
      // Short of a trip, a project's deadline is its end date: a party's
      // "N days before" items count back from the party, which the project
      // already knows. It used to be typed in a second time here.
      setEndAnchor(
        initialAnchors?.end
          ?? eventAnchors?.end
          ?? span?.end
          ?? (!template.anchorsAreAway && targetProject?.deadline ? new Date(targetProject.deadline) : null),
      );
      setCalendarTarget(null);
      setRunName(startingRunName);
      setLinkedEvent(event);
      setEventPickerOpen(false);
      setDraft(false);
      setPlaceholderValues({});
      setTypedAnswers({});
      setStep('details');
      sheet.show();
      // The trip read is otherwise taken only on the Calendar screen, and a
      // trip a month out is what this list is most often opened for.
      if (useSettingsStore.getState().calendarReadEnabled) void useCalendarStore.getState().refreshAhead();
    }
  }, [visible, template]);

  // Re-decide the conditioned items whenever an answer moves — including when
  // it moves because the dates did. Items with no conditions are left exactly
  // as ticked (see reselectForAnswers), so answering a question late never
  // undoes the extra thing you added by hand. Weather gear items are re-decided
  // when the forecast settles them, by the same rule.
  const answersKey = JSON.stringify(answers);
  useEffect(() => {
    if (!visible || !template) return;
    // Keyed on the serialization rather than on `answers` itself, which is a
    // fresh object every render and would re-run this on every keystroke.
    setSelectedIds(prev => reselectForAnswers(tree, questions, answers, prev, gearTicks));
    setSortStamp(n => n + 1);
  }, [answersKey, visible, tree, gearTicksKey]);

  // Picking or clearing a date hands a date-driven number back to the dates,
  // so a length typed before the dates were picked (the form is filled top to
  // bottom) can't outlive them. Typing after the dates still wins.
  const anchorsKey = `${startAnchor?.getTime() ?? ''}|${endAnchor?.getTime() ?? ''}`;
  useEffect(() => {
    setTypedAnswers(prev => {
      const stale = questions.filter(q => q.kind === 'number' && q.fromDates !== 'none' && q.id in prev);
      if (stale.length === 0) return prev;
      const next = { ...prev };
      for (const q of stale) delete next[q.id];
      return next;
    });
  }, [anchorsKey]);

  // ==== exits and gestures: dismiss, open the template, the calendar, swipe-down ====
  const once = useSubmitOnce(visible);
  const dismiss = (onDismissed?: () => void) => {
    Keyboard.dismiss();
    sheet.hide(() => {
      // No re-arming setValue here — see useSheetMotion.
      onClose();
      onDismissed?.();
    });
  };

  // The template's own screen already has this sheet's host behind it, so the
  // link only appears everywhere else.
  const onTemplateScreen = route.name === 'TemplateDetail';
  const answeredAnything =
    runName !== startingRunName
    || (linkedEvent ? eventTaskKey(linkedEvent) : null) !== (event ? eventTaskKey(event) : null)
    || draft
    || Object.keys(typedAnswers).length > 0
    || Object.values(placeholderValues).some(v => v !== '');

  const openTemplate = () => {
    if (!template) return;
    const go = () => dismiss(() => navigation.navigate('TemplateDetail', { templateId: template.id }));
    if (!answeredAnything) { go(); return; }
    // Leaving drops the run name, answers and blanks typed so far.
    confirmDiscard(go);
  };

  // Slide the sheet away before showing the calendar — rendering both at once
  // causes touch conflicts.
  const openCalendar = (target: 'start' | 'end') => {
    sheet.slideOut(() => {
      setCalendarTarget(target);
    });
  };

  const restoreSheet = () => {
    setCalendarTarget(null);
    sheet.slideIn();
  };

  // Same hand-off as the calendar: this sheet slides away, the picker takes the
  // screen, and it slides back whichever way the picker closes.
  const openEventPicker = () => {
    sheet.slideOut(() => setEventPickerOpen(true));
  };
  const closeEventPicker = () => {
    setEventPickerOpen(false);
    sheet.slideIn();
  };
  // Choosing an event is a deliberate act, so its dates replace any already
  // set. The name is only filled when it's blank or is still the previous
  // event's title, so a name typed by hand is kept.
  const chooseEvent = (picked: BusyEvent) => {
    const eventAnchors = anchorsForEvent(picked);
    setStartAnchor(eventAnchors.start);
    setEndAnchor(eventAnchors.end);
    if (runName.trim() === '' || runName === (linkedEvent?.title ?? '')) setRunName(picked.title);
    setLinkedEvent(picked);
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

  // Pre-checked items first. Deliberately read only when `sortStamp` moves, so ticking a row doesn't move it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const displayTree = useMemo(() => sortCheckedFirst(tree, selectedIds), [tree, sortStamp]);

  if (!template) return null;

  // ==== the checklist: ticking items, and what the selection decides (container, blanks, apply) ====
  const toggleItem = (id: string) => {
    haptics.tap();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  /** Toggle every leaf under a ref node together: all-select if any are unchecked, else deselect all. */
  const toggleNode = (node: ApplyTreeNode) => {
    haptics.tap();
    const leafIds = leafIdsUnder(node);
    setSelectedIds(prev => {
      const allChecked = leafIds.every(id => prev.has(id));
      const next = new Set(prev);
      leafIds.forEach(id => (allChecked ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  const toggleCollapsed = (id: string) => {
    haptics.tap();
    setCollapsedRefIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const flatLeaves = flattenApplyTree(tree);
  const selectedCount = flatLeaves.filter(l => selectedIds.has(l.item.id)).length;
  // A selected item that counts days from a date nobody has set would be
  // created with no date at all, silently landing in Unscheduled. Adding is
  // blocked until that date is picked, and the hint names which one.
  const missingAnchors = (['start', 'end'] as const).filter(which =>
    (which === 'end' ? endAnchor === null : startAnchor === null)
    && flatLeaves.some(({ item: i }) =>
      selectedIds.has(i.id)
      && i.anchor === which
      && (i.dueOffsetDays !== null || i.deferOffsetDays !== null)));
  const anchorless = missingAnchors.length > 0;
  const canApply = selectedCount > 0 && !anchorless;
  const allSelected = flatLeaves.length > 0 && selectedCount === flatLeaves.length;
  const toggleAll = () => {
    haptics.tap();
    setSelectedIds(allSelected ? new Set() : new Set(flatLeaves.map(l => l.item.id)));
  };

  // A date row is asked for only when something reads it: an item counting days
  // from that anchor, a number question worked out from the two dates, or the
  // forecast line (which spans both). Judged over the whole tree rather than
  // the selection, so rows don't appear and vanish as items are ticked.
  const datesAreRead = visibleQuestions.some(q => q.kind === 'number' && q.fromDates !== 'none') || wantsForecast;
  const anchorUsedByItems = (which: 'start' | 'end') => flatLeaves.some(({ item: i }) =>
    i.anchor === which && (i.dueOffsetDays !== null || i.deferOffsetDays !== null));
  const showStartRow = datesAreRead || anchorUsedByItems('start');
  const showEndRow = datesAreRead || anchorUsedByItems('end');
  // One date alone isn't a "start" or an "end" of anything, so a trip-less
  // template calls it just "Date". A trip's Leaving / Coming back stay named.
  const onlyDate = !away && showStartRow !== showEndRow;
  const anchorName = (which: 'start' | 'end') => (onlyDate ? 'date' : anchorLabel(which, away).toLowerCase());

  // Derived off the whole tree rather than the current selection, so the field
  // and its hint don't appear and disappear as items are ticked.
  const selectedLeafItems = flatLeaves.map(l => l.item);
  // Answers fill the blanks of their own name, so a declared one is asked for
  // once — up in Questions, where it comes with the prompt its author wrote —
  // rather than a second time as an unlabelled box.
  const answerValues = placeholderValuesFor(questions, answers);
  const placeholderNames = extractPlaceholders(selectedLeafItems).filter(name => !(name in answerValues));
  const resolvedContainer = asProject ? 'project' : resolveApplyContainer(template.applyContainer, flatLeaves, templatesById);
  // Mirrors useTemplateStore.applyTemplate's downgrade: a project already
  // exists here, so a resolved 'project' container becomes a stack inside it
  // instead of a second project.
  const container = projectId && resolvedContainer === 'project' ? 'stack' : resolvedContainer;
  // Forced by the new project sheet rather than upgraded by the template's own
  // groups, so the groups-become-stacks hint doesn't apply.
  const containerUpgraded = !asProject && container !== template.applyContainer;
  // Nothing to name when the run has no container and no `{run}` to fill.
  const showRunField = container !== 'none' || declaresRunPlaceholder(selectedLeafItems);
  // Everything judged over the whole tree, so a template either has a details
  // screen or doesn't, and ticking items can't add or remove it.
  const hasDetails = showRunField || placeholderNames.length > 0 || visibleQuestions.length > 0 || showStartRow || showEndRow;
  const onItems = !hasDetails || step === 'items';
  const showEventRow = !projectId && hasDetails && (hasUpcomingEvents || linkedEvent !== null);
  // On the items screen an unset date sends the button back to the details
  // (`handleApply`), so it stays live there instead of reading as dead.
  const applyDisabled = onItems && !canApply && !(anchorless && hasDetails);

  const values = { ...placeholderValues, ...answerValues, [RUN_PLACEHOLDER]: runName.trim() };
  // A project is created only for a named run whose container is a project,
  // or an unnamed one whose groups would otherwise scatter (runContainerName).
  const blankRunName = runContainerName('', template, flatLeaves, templatesById, projectId);
  const createsProject = container === 'project' && (runName.trim() !== '' || blankRunName !== '');

  const handleApply = () => {
    // A date an item needs is set on the details screen, so the button
    // goes back there rather than sitting dead.
    if (anchorless && hasDetails) { haptics.tap(); setStep('details'); return; }
    if (!canApply || !once.claim()) return;
    haptics.success();
    const flatSelection = expandSelectionWithAncestors(tree, selectedIds);
    const created = applyTemplate(template.id, flatSelection, anchors, {
      runName,
      placeholders: { ...placeholderValues, ...answerValues },
      answers,
      targetProjectId: projectId,
      asProject,
      draft: createsProject && draft,
      personIds: [...new Set([
        ...(extraPersonIds ?? []),
        ...(linkedEvent ? peopleForEvent(eventPeopleLinks, linkedEvent) : []),
        ...personIdsForAnswers(questions, answers),
      ])],
      registerUndo: true,
    });
    if (linkedEvent && created.length > 0) addEventTasks(linkedEvent, created.map(t => t.id));
    // Waits for the sheet to be fully gone — a caller opening the task editor
    // straight off this callback would stack two Modals mid-animation, the
    // same touch-conflict openCalendar above avoids by sliding away first.
    dismiss(() => onApplied?.(created));
  };

  // ==== the checklist rows ====
  const renderApplyTreeNodes = (nodes: ApplyTreeNode[], depth: number) =>
    nodes.map((node, idx) => {
      const isLast = idx === nodes.length - 1;
      const row = renderApplyTreeNode(node, depth);
      return (
        <React.Fragment key={node.item.id}>
          {row}
          {!isLast && <View style={styles.inlineSep} />}
        </React.Fragment>
      );
    });

  const renderApplyTreeNode = (node: ApplyTreeNode, depth: number) => {
    const indent = { paddingLeft: spacing.md + depth * spacing.lg };

    if (node.broken) {
      return (
        <View style={[styles.itemRow, indent]}>
          <Ionicons name="alert-circle" size={20} color={colors.warningText} />
          <View style={styles.itemContent}>
            <Text style={[styles.itemTitle, { color: colors.warningText }]} numberOfLines={1}>
              {node.item.refTemplateName || 'Nested template'} was deleted, so it was skipped
            </Text>
          </View>
        </View>
      );
    }

    if (node.item.refTemplateId !== null) {
      const resolved = templatesById.get(node.item.refTemplateId);
      const name = resolved?.name ?? node.item.refTemplateName;
      const leafIds = leafIdsUnder(node);
      const allChecked = leafIds.length > 0 && leafIds.every(id => selectedIds.has(id));
      const collapsed = collapsedRefIds.has(node.item.id);
      return (
        <View>
          <View style={[styles.itemRow, indent]}>
            <HoverTouchable hitSlop={11}
              onPress={() => toggleNode(node)}
              activeOpacity={interaction.activeOpacity}
              accessibilityRole="checkbox"
              accessibilityLabel={name}
              accessibilityState={{ checked: allChecked }}
            >
              <Ionicons
                name={allChecked ? 'checkmark-circle' : 'ellipse-outline'}
                size={22}
                color={allChecked ? colors.accent : colors.textTertiary}
              />
            </HoverTouchable>
            <TouchableOpacity
              style={styles.itemContent}
              onPress={() => toggleCollapsed(node.item.id)}
              activeOpacity={interaction.activeOpacity}
            >
              <View style={styles.nestedTitleRow}>
                <Ionicons name="git-branch-outline" size={13} color={colors.textSecondary} />
                <Text style={[styles.itemTitle, !allChecked && styles.itemTitleUnchecked]} numberOfLines={1}>
                  {name}
                </Text>
              </View>
              <Text style={styles.itemSub} numberOfLines={1}>
                {leafIds.length} item{leafIds.length === 1 ? '' : 's'}
              </Text>
            </TouchableOpacity>
            <RotatingChevron open={!collapsed} closed="forward" size={14} color={colors.textTertiary} />
          </View>
          {!collapsed && renderApplyTreeNodes(node.children, depth + 1)}
        </View>
      );
    }

    const checked = selectedIds.has(node.item.id);
    const sublabel = itemSublabel(node.item, anchors, template?.anchorsAreAway ?? false, onlyDate);
    // Shown substituted so the checklist is a live preview of the titles that
    // will actually be created, blanks and all.
    const title = substitutePlaceholders(applyItemVariant(node.item, answers).title, values);
    // Why a weather gear item started the way it did. Only while the row is
    // still on that default: once it's been changed by hand (or held off by a
    // condition), "ticked because rain is forecast" would describe a row that
    // isn't ticked.
    const gear = node.item.weatherGear ? gearVerdicts[node.item.weatherGear] : undefined;
    const whyGear = gear && node.item.weatherGear && checked === gear.tick
      ? { note: gear.note, icon: GEAR_ICONS[node.item.weatherGear] }
      : null;
    return (
      <TouchableOpacity
        style={[styles.itemRow, indent]}
        onPress={() => toggleItem(node.item.id)}
        activeOpacity={interaction.activeOpacity}
        accessibilityRole="checkbox"
        accessibilityLabel={title}
        accessibilityHint={whyGear?.note}
        accessibilityState={{ checked }}
      >
        <Ionicons
          name={checked ? 'checkmark-circle' : 'ellipse-outline'}
          size={22}
          color={checked ? colors.accent : colors.textTertiary}
        />
        <View style={styles.itemContent}>
          <Text style={[styles.itemTitle, !checked && styles.itemTitleUnchecked]} numberOfLines={1}>
            {title}
          </Text>
          {sublabel && <Text style={styles.itemSub} numberOfLines={1}>{sublabel}</Text>}
          {whyGear && (
            <View style={styles.itemWhy}>
              <Ionicons name={whyGear.icon} size={13} color={colors.textSecondary} style={styles.itemWhyIcon} />
              <Text style={styles.itemWhyText}>{whyGear.note}</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  // ==== render. Everything below is JSX; landmarks are the `{/* … */}` block comments ====
  return (
    <SheetModal
      visible={visible}
      animationType="none"
      transparent
      onRequestClose={() => dismiss()}
    >
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdropOpacity }]} pointerEvents="none">
        <SafeBlurView
          intensity={isDark ? 20 : 15}
          tint="dark"
          style={StyleSheet.absoluteFill}
        />
        <View style={[StyleSheet.absoluteFill, styles.backdropDim]} />
      </Animated.View>
      <SheetScrim onPress={() => dismiss()} />

      <Animated.View
        onLayout={sheet.onCardLayout}
        style={[
          styles.sheetOuter,
          // Capped at the screen so a long run of questions can't push the
          // title off the top; the body scrolls instead (see `body` below).
          { maxHeight: windowHeight - insets.top - spacing.sm },
          keyboard.height > 0 && { maxHeight: windowHeight - keyboard.height - KEYBOARD_TOP_INSET },
          { transform: [{ translateY: Animated.add(translateY, keyboard.offset) }] },
        ]}
      >
        <View style={styles.handleArea} {...panResponder.panHandlers}>
          <View style={styles.handle} />
        </View>

        <View style={styles.card}>
          <View style={styles.titleRow}>
            {onItems && hasDetails && (
              <InlineAction
                label="Back"
                icon="chevron-back"
                variant="neutral"
                surface="card"
                onPress={() => setStep('details')}
                accessibilityLabel="Back to details"
              />
            )}
            <Text style={styles.sheetTitle} numberOfLines={2}>{onItems && hasDetails ? 'Choose items' : template.name}</Text>
            {!onItems && !onTemplateScreen && (
              <InlineAction
                label="Edit template"
                icon="create-outline"
                variant="neutral"
                surface="card"
                onPress={openTemplate}
                accessibilityLabel={`Edit template ${template.name}`}
              />
            )}
          </View>

          {/* The count and select-all stay put above the list, so they're
              reachable from any row of a long checklist. */}
          {onItems && (
            <>
              <View style={styles.selectRow}>
                <Text style={styles.selectCount}>{selectedCount} of {flatLeaves.length} selected</Text>
                <InlineAction
                  label={allSelected ? 'Deselect all' : 'Select all'}
                  variant="neutral"
                  surface="card"
                  onPress={toggleAll}
                />
              </View>
              <View style={styles.inlineSep} />
            </>
          )}

          {/* Title and the Add button stay put; everything between scrolls, so
              a template with many questions can still reach its checklist. */}
          <ScrollView style={styles.body} bounces={false} keyboardShouldPersistTaps="handled">
          {!onItems && (<>
          {/* Plan the run around a calendar event: its dates, title and people
              fill the sheet in below, and the tasks are recorded against it.
              Only where there's a details screen already (an applied-into
              project owns its own dates), and only when there's an event to pick. */}
          {showEventRow && (
            <>
              <EditorRow
                icon="calendar-outline"
                label="For an event"
                hint="Uses the event’s dates, name and people. If it moves, you can move these tasks too."
                value={linkedEvent ? linkedEvent.title || 'Event' : undefined}
                onPress={openEventPicker}
                onClear={() => setLinkedEvent(null)}
              />
              <View style={styles.inlineSep} />
            </>
          )}
          {/* What this run is about — the one field that carries the context
              the item titles leave out. Optional: blank means loose, unnamed
              tasks, exactly as before it existed. */}
          {showRunField && (
            <View style={styles.runBlock}>
              <TextField
                style={styles.runInput}
                value={runName}
                onChangeText={setRunName}
                placeholder={`Name for “${template.name}”`}
                placeholderTextColor={colors.textTertiary}
                maxLength={TITLE_MAX_LENGTH}
                returnKeyType="done"
              />
              <Text style={styles.runHint}>
                {runNameHint(container, containerUpgraded, placeholderNames.length > 0, blankRunName)}
              </Text>
              {createsProject && (
                <TouchableOpacity
                  style={styles.draftRow}
                  activeOpacity={interaction.activeOpacity}
                  onPress={() => { haptics.tap(); setDraft(v => !v); }}
                  accessibilityRole="switch"
                  accessibilityState={{ checked: draft }}
                  accessibilityLabel="Start as a draft"
                >
                  <View style={styles.draftText}>
                    <Text style={styles.draftLabel}>Start as a draft</Text>
                    <Text style={styles.runHint}>
                      Hides the project’s tasks, dated ones too, until you mark it ready.
                    </Text>
                  </View>
                  <Toggle value={draft} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {/* What the template asks about this run. Above the blanks and above
              the checklist both: the answers decide what's ticked below, so a
              question sitting under the list it changes would read as an
              afterthought. */}
          {visibleQuestions.length > 0 && (
            <View style={styles.runBlock}>
              <Text style={styles.blanksLabel}>Questions</Text>
              {visibleQuestions.map(question => (
                <QuestionRow
                  key={question.id}
                  question={question}
                  value={answers[question.id] ?? ''}
                  onChange={value => setTypedAnswers(prev => ({ ...prev, [question.id]: value }))}
                  forecast={question.showForecast ? forecast : null}
                  note={onCallNote(question, anchors, onCall)}
                  people={people}
                  colors={colors}
                  styles={styles}
                />
              ))}
            </View>
          )}

          {/* The name stays visible beside the field rather than living in its
              placeholder text — with two or three blanks, a filled-in box with
              no label is unidentifiable. */}
          {placeholderNames.length > 0 && (
            <View style={styles.runBlock}>
              {/* Named, because "blanks" is what the item editor calls them —
                  a labelled group is also what tells someone who has never
                  written one where these boxes came from. */}
              <Text style={styles.blanksLabel}>Blanks</Text>
              {placeholderNames.map(name => (
                <View key={name} style={styles.blankRow}>
                  <Text style={styles.blankLabel} numberOfLines={1}>{name}</Text>
                  <TextField
                    style={styles.blankInput}
                    value={placeholderValues[name] ?? ''}
                    onChangeText={text => setPlaceholderValues(prev => ({ ...prev, [name]: text }))}
                    maxLength={TITLE_MAX_LENGTH}
                    returnKeyType="done"
                    accessibilityLabel={`Value for ${name}`}
                  />
                </View>
              ))}
            </View>
          )}

          {(showRunField || placeholderNames.length > 0 || visibleQuestions.length > 0) && <View style={styles.inlineSep} />}

          {/* Anchor dates */}
          {/* Named for what the dates *are* when the template says they are
              days away, rather than for the anchor they feed. Two rows either
              way, so the relabel costs nothing and "Leaving" answers the
              question "start of what?" that "Start date" leaves open. */}
          {showStartRow && (
            <AnchorRow
              icon={away ? 'airplane-outline' : 'play-outline'}
              label={away ? 'Leaving' : onlyDate ? 'Date' : 'Start date'}
              hint={onlyDate ? 'Tasks are dated from this day.' : 'Items that count days from the start are dated from this day.'}
              value={startAnchor}
              onPress={() => openCalendar('start')}
              onClear={() => setStartAnchor(null)}
            />
          )}
          {showStartRow && showEndRow && <View style={styles.inlineSep} />}
          {showEndRow && (
            <AnchorRow
              icon={away ? 'home-outline' : 'flag-outline'}
              label={away ? 'Coming back' : onlyDate ? 'Date' : 'End date'}
              hint={onlyDate ? 'Tasks are dated from this day.' : 'Items that count days from the end are dated from this day.'}
              value={endAnchor}
              onPress={() => openCalendar('end')}
              onClear={() => setEndAnchor(null)}
            />
          )}

          </>)}

          {/* Item checklist, including any nested templates' items indented beneath their ref row */}
          {onItems && (
            <View>
              {sectionApplyTree(displayTree, template?.itemGroups ?? []).map(section => (
                <View key={section.group?.id ?? 'no-section'}>
                  {section.group && (
                    <Text style={styles.sectionLabel} accessibilityRole="header">{section.group.title}</Text>
                  )}
                  {renderApplyTreeNodes(section.nodes, 0)}
                </View>
              ))}
            </View>
          )}

          {onItems && anchorless && (
            <Text style={styles.anchorlessHint}>
              Some tasks count days from {missingAnchors.map(anchorName).join(' and ')}, which isn’t set yet.
            </Text>
          )}
          </ScrollView>

          <HoverTouchable
            style={[styles.applyBtn, applyDisabled && styles.applyBtnDisabled]}
            onPress={onItems ? handleApply : () => { haptics.tap(); Keyboard.dismiss(); setStep('items'); }}
            disabled={applyDisabled}
            activeOpacity={interaction.activeOpacity}
            accessibilityRole="button"
            accessibilityState={{ disabled: applyDisabled }}
          >
            <Text style={[styles.applyBtnText, applyDisabled && styles.applyBtnTextDisabled]}>
              {!onItems
                ? 'Next: choose items'
                : selectedCount === 0
                  ? 'No tasks selected'
                  : anchorless
                    ? `Set ${missingAnchors.map(anchorName).join(' and ')} first`
                    : `Add ${selectedCount} task${selectedCount === 1 ? '' : 's'}`}
            </Text>
          </HoverTouchable>
        </View>

        <TouchableOpacity style={styles.cancelCard} onPress={() => dismiss()} activeOpacity={interaction.activeOpacity} accessibilityRole="button">
          <Text style={styles.cancelLabel}>{BUTTON_LABEL.cancel}</Text>
        </TouchableOpacity>
      </Animated.View>

      <EventPickerSheet
        visible={eventPickerOpen}
        onClose={closeEventPicker}
        value={linkedEvent}
        onSelect={chooseEvent}
      />

      <WhenPicker
        visible={calendarTarget !== null}
        value={calendarTarget === 'end' ? endAnchor : startAnchor}
        title={calendarTarget === 'end' ? 'End date' : 'Start date'}
        showTimeOfDay={false}
        showSuggest={false}
        onConfirm={date => {
          if (calendarTarget === 'end') setEndAnchor(date);
          else setStartAnchor(date);
          restoreSheet();
        }}
        onClear={() => {
          if (calendarTarget === 'end') setEndAnchor(null);
          else setStartAnchor(null);
          restoreSheet();
        }}
        onCancel={restoreSheet}
      />
    </SheetModal>
  );
}

/**
 * One of the two anchor date pickers (start / end) shown atop the sheet.
 * A thin wrapper over `EditorRow` — the row this sheet needs is the same
 * "icon — label — value ›" one every editor uses; it only has to format the
 * Date into the value string first.
 */
/**
 * One question, asked. A choice is pills rather than a `SegmentedControl`
 * because the answers are the author's own words and there's no ceiling on how
 * many or how long they are — a track would either squeeze five answers into
 * one line or wrap ragged, which is a row of pills again inside a box.
 */
function QuestionRow({
  question, value, onChange, forecast, note, people, colors, styles,
}: {
  question: TemplateQuestion;
  value: string;
  onChange: (value: string) => void;
  /** The destination forecast to state under the prompt, when this question asks for it. Null draws nothing. */
  forecast: DestinationForecastLines | null;
  /** What an on-call question found, or why it found nothing (`onCallNote`). Null draws nothing. */
  note: string | null;
  /** Only read for a `'people'` question — guaranteed non-empty when one reaches this row, see visibleQuestions above. */
  people: Person[];
  colors: Colors;
  styles: ReturnType<typeof makeStyles>;
}) {
  const picked = answerValuesOf(value);
  return (
    <View style={styles.questionBlock}>
      <Text style={styles.questionPrompt} numberOfLines={2}>{questionLabel(question)}</Text>
      {forecast?.line && (
        <View>
          <Text style={styles.forecastLine}>{forecast.line}</Text>
          {forecast.gap && <Text style={styles.forecastGap}>{forecast.gap}</Text>}
        </View>
      )}
      {note && <Text style={styles.forecastLine}>{note}</Text>}
      {question.kind === 'choice' ? (
        <View style={styles.answerRow}>
          {displayOptions(question).map(option => {
            const on = picked.includes(option);
            return (
              <HoverTouchable
                key={option}
                style={[styles.answerPill, on && styles.answerPillOn]}
                onPress={() => { haptics.tap(); onChange(toggleAnswer(question, value, option)); }}
                activeOpacity={interaction.activeOpacity}
                accessibilityRole={question.multiple ? 'checkbox' : 'radio'}
                accessibilityState={question.multiple ? { checked: on } : { selected: on }}
                accessibilityLabel={option}
              >
                <Text style={[styles.answerPillText, on && styles.answerPillTextOn]}>{option}</Text>
              </HoverTouchable>
            );
          })}
        </View>
      ) : question.kind === 'people' ? (
        // No onCreate: someone can be picked here but never invented here,
        // same as MealEntrySheet's guest picker.
        <PillGroup
          noun="person"
          pluralNoun="people"
          surface="card"
          options={people.map(p => {
            const picked = personIdsFromAnswer(value).includes(p.id);
            return {
              key: p.id,
              label: displayNameOf(p),
              selected: picked,
              onPress: () => {
                haptics.tap();
                const ids = personIdsFromAnswer(value);
                onChange(personIdsToAnswer(
                  picked ? ids.filter(id => id !== p.id) : [...ids, p.id]
                ));
              },
            };
          })}
        />
      ) : (
        <TextField
          style={styles.blankInput}
          value={value}
          onChangeText={onChange}
          placeholder="Answer"
          placeholderTextColor={colors.textTertiary}
          keyboardType={question.kind === 'number' ? 'number-pad' : 'default'}
          maxLength={TITLE_MAX_LENGTH}
          returnKeyType="done"
          accessibilityLabel={questionLabel(question)}
          selectTextOnFocus
        />
      )}
    </View>
  );
}

function AnchorRow({
  icon, label, hint, value, onPress, onClear,
}: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  hint: string;
  value: Date | null;
  onPress: () => void;
  onClear: () => void;
}) {
  return (
    <EditorRow
      icon={icon}
      label={label}
      hint={hint}
      value={value
        ? value.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
        : undefined}
      onPress={onPress}
      onClear={onClear}
    />
  );
}

/** Room kept above the card while the keyboard has lifted it, same as `RecipePickerSheet`'s. */
const KEYBOARD_TOP_INSET = 72;

const makeStyles = (colors: Colors, textScaleFactor = 1) => StyleSheet.create({
  backdropDim: {
    backgroundColor: colors.backdrop,
  },
  sheetOuter: {
    position: 'absolute',
    ...overlayDock,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingBottom: sheetBottomInset,
  },
  handleArea: {
    alignItems: 'center',
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.bgQuaternary,
  },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    overflow: 'hidden',
    marginBottom: spacing.sm,
    flexShrink: 1,
  },
  // The title takes the row and the action keeps its own width, so a long
  // template name wraps rather than pushing the button off the card.
  selectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.sm,
  },
  selectCount: {
    color: colors.textSecondary,
    fontSize: font.md,
  },
  sectionLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    paddingTop: spacing.md,
    paddingBottom: spacing.xsm,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
  },
  sheetTitle: {
    flex: 1,
    color: colors.text,
    fontSize: font.lg,
    fontWeight: fontWeight.semibold,
  },
  runBlock: {
    paddingHorizontal: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
  },
  // No lineHeight on either input — RN maps it onto the iOS paragraph style
  // with no baseline compensation, dropping the glyphs low in the box. Height
  // does the sizing instead.
  runInput: {
    color: colors.text,
    fontSize: font.md,
    minHeight: 42,
    paddingHorizontal: 11,
    borderRadius: radius.sm,
    borderWidth: border.sm,
    borderColor: colors.controlBorder,
    backgroundColor: colors.bgTertiary,
  },
  runHint: {
    color: colors.textTertiary,
    fontSize: font.xs,
  },
  draftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    marginTop: spacing.xs,
  },
  draftText: {
    flex: 1,
    gap: spacing.xxs,
  },
  draftLabel: {
    color: colors.text,
    fontSize: font.sm,
  },
  blanksLabel: {
    color: colors.textSecondary,
    fontSize: font.xs,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  blankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  questionBlock: {
    gap: spacing.xs,
  },
  questionPrompt: {
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  forecastLine: {
    color: colors.text,
    fontSize: font.sm,
  },
  forecastGap: {
    color: colors.textSecondary,
    fontSize: font.xs,
    marginTop: spacing.xxs,
  },
  answerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  answerPill: {
    paddingHorizontal: spacing.smd,
    paddingVertical: 7,
    borderRadius: radius.full,
    backgroundColor: colors.bgTertiary,
  },
  answerPillOn: {
    backgroundColor: colors.accentFill,
  },
  answerPillText: {
    color: colors.textSecondary,
    fontSize: font.sm,
    fontWeight: fontWeight.medium,
  },
  answerPillTextOn: {
    color: colors.onAccent,
    fontWeight: fontWeight.semibold,
  },
  blankLabel: {
    width: Math.round(76 * textScaleFactor),
    color: colors.textSecondary,
    fontSize: font.sm,
  },
  blankInput: {
    flex: 1,
    color: colors.text,
    fontSize: font.md,
    minHeight: 38,
    paddingHorizontal: 11,
    borderRadius: radius.sm,
    backgroundColor: colors.bgTertiary,
  },
  body: {
    flexShrink: 1,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
  },
  itemContent: { flex: 1, gap: 1 },
  nestedTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  itemTitle: {
    color: colors.text,
    fontSize: font.md,
    lineHeight: lineHeight.md,
  },
  itemTitleUnchecked: {
    color: colors.textSecondary,
  },
  itemSub: {
    color: colors.textTertiary,
    fontSize: font.xs,
  },
  // The reason a weather gear item started ticked or unticked. textSecondary, not
  // the sublabel's tertiary: it says why the row is the way it is.
  itemWhy: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginTop: 1 },
  itemWhyIcon: { marginTop: 2 },
  itemWhyText: {
    flex: 1,
    color: colors.textSecondary,
    fontSize: font.xs,
    lineHeight: lineHeight.xs,
  },
  inlineSep: {
    height: border.hairline,
    backgroundColor: colors.separator,
    marginLeft: spacing.md,
  },
  anchorlessHint: {
    color: colors.textTertiary,
    fontSize: font.xs,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    textAlign: 'center',
  },
  applyBtn: {
    backgroundColor: colors.accentFill,
    borderRadius: radius.md,
    margin: spacing.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  applyBtnDisabled: {
    backgroundColor: colors.bgTertiary,
  },
  applyBtnText: {
    color: colors.onAccent,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
  applyBtnTextDisabled: {
    color: colors.textTertiary,
  },
  cancelCard: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.lg,
    paddingVertical: 18,
    alignItems: 'center',
  },
  cancelLabel: {
    color: colors.text,
    fontSize: font.md,
    fontWeight: fontWeight.semibold,
  },
});
