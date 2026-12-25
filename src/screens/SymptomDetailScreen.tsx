import React, { useCallback, useMemo, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation, useRoute, type RouteProp } from '@react-navigation/native';
import { addDays } from 'date-fns/addDays';
import { format } from 'date-fns/format';
import type { MoodLog, SymptomSeverity } from '../types';
import { useMoodStore } from '../store/useMoodStore';
import { useTaskStore } from '../store/useTaskStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { useColors } from '../theme/ThemeContext';
import { spacing, radius, font, fontWeight, interaction, type Colors } from '../theme';
import { sectionHead } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { dayKeyOf, dayKeyToDate, getCurrentDayStart } from '../utils/dateUtils';
import { severityLabel } from '../utils/moodLog';
import {
  logsWithSymptom, symptomRatingOnDay, symptomSeverityOnDay, symptomStatFor,
} from '../utils/moodHistory';
import {
  MIN_PAIRED_DAYS, buildMoodDays, symptomFoodContrasts, symptomMoodContrasts,
} from '../utils/moodInsights';
import { foodDayInputs, foodKeyNames } from '../utils/nutritionStats';
import { useGroceryStore } from '../store/useGroceryStore';
import { useRecipeStore } from '../store/useRecipeStore';
import { useFoodLogStore, FOOD_INSIGHT_DAYS } from '../store/useFoodLogStore';
import { DetailHeader } from '../components/DetailHeader';
import { EmptyState } from '../components/EmptyState';
import { MoodEntryRow } from '../components/MoodEntryRow';
import { MoodLogSheet } from '../components/MoodLogSheet';
import { ContrastBars } from '../components/ContrastBars';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { ChartGuides, BAR_GUIDE_GAP, useGuideGutter } from '../components/ChartGuides';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { HelpText } from '../components/HelpText';
import { InlineAction } from '../components/InlineAction';
import { SymptomDetailsSheet } from '../components/SymptomDetailsSheet';
import { seeDoctorByCountdown, symptomDetailFor } from '../utils/symptomDetails';

type RootStackParamList = {
  SymptomDetail: {
    /** The match key (see `symptomKey`), not the display name. */
    symptomKey: string;
  };
};

/** How many days the severity strip covers. A fortnight, like the mood chart. */
const CHART_DAYS = 14;

const BAR_HEIGHT = 60;

/**
 * The lines behind the strip, one per severity and one for none at the baseline,
 * so the bars read against a scale without a numeric axis. A bar stops
 * `BAR_GUIDE_GAP` short of its line rather than ending on it.
 */
const GUIDE_LEVELS = [3, 2, 1, 0] as const;
/** The rated chart's guides: the ends and the middle of the 0 to 10 scale, labeled with the numbers. */
const RATING_GUIDES = [10, 5, 0] as const;
/** Width of the label column at the default text size; scaled with the text. */
const GUIDE_LABEL_WIDTH = 54;

/**
 * One symptom: how often, how bad, when it last happened, and every entry
 * carrying it.
 *
 * The symptom half of the feature had no page of its own. A symptom appeared in
 * the log sheet's pill grid, and — only past `MIN_PAIRED_DAYS` and only if it
 * made the top four by gap size — as one row of a mood contrast. So the
 * ordinary question a person tracking a symptom has ("how often is this
 * happening, and is it getting worse?") had no answer anywhere in the app,
 * while the much stronger claim about its relationship to their mood did.
 *
 * **Everything above the contrast card is a tally, and tallies have no
 * threshold.** `moodInsights.ts`'s rules govern comparisons between two
 * variables; counting one variable is not a comparison, so a symptom logged
 * twice shows both of those days here rather than being withheld until ten of
 * them exist. The one card that *is* a comparison is the mood contrast, and it
 * comes straight from `symptomMoodContrasts` with its own gates intact rather
 * than being recomputed loosely for a page about one symptom.
 */
export function SymptomDetailScreen() {
  const navigation = useNavigation<{ goBack: () => void }>();
  const route = useRoute<RouteProp<RootStackParamList, 'SymptomDetail'>>();
  const key = route.params.symptomKey;
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const guideGutter = useGuideGutter(GUIDE_LABEL_WIDTH);

  const logs = useMoodStore(s => s.logs);
  const tasks = useTaskStore(s => s.tasks);
  const dayResetTime = useSettingsStore(s => s.dayResetTime);

  const [editing, setEditing] = useState<MoodLog | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const symptomDetails = useSettingsStore(s => s.symptomDetails);

  const stat = useMemo(() => symptomStatFor(logs, key), [logs, key]);
  const entries = useMemo(() => logsWithSymptom(logs, key), [logs, key]);

  // The last fortnight, whether or not each day carried it — the gaps are the
  // picture. Same walk the Mood screen's chart makes, for the same reason: only
  // drawing the days it appeared on would compress a month of headaches into a
  // solid fortnight of them.
  const strip = useMemo(() => {
    const out: { key: string; label: string; a11y: string; severity: SymptomSeverity | null; rating: number | null }[] = [];
    const cursor = getCurrentDayStart();
    for (let i = CHART_DAYS - 1; i >= 0; i--) {
      const date = new Date(cursor);
      date.setDate(date.getDate() - i);
      const dayKey = dayKeyOf(date);
      const severity = symptomSeverityOnDay(logs, key, dayKey);
      const rating = symptomRatingOnDay(logs, key, dayKey);
      out.push({
        key: dayKey,
        label: format(date, 'EEEEE'),
        a11y: `${format(date, 'EEEE, MMMM d')}: ${severity === null ? 'not logged' : severityLabel(severity)}${rating === null ? '' : `, rated ${rating} out of 10`}`,
        severity,
        rating,
      });
    }
    return out;
  }, [logs, key]);

  // The food log's own window, on the same terms the Mood screen reads it —
  // see `loadInsightWindow`, and `kitchenEnabled` gating it for the reason the
  // readings card is gated on `healthReadEnabled`.
  const kitchenEnabled = useSettingsStore(s => s.kitchenEnabled);
  const foodEntries = useFoodLogStore(s => s.insightEntries);
  const unloggedDays = useFoodLogStore(s => s.unloggedDays);
  const loadFoodInsightWindow = useFoodLogStore(s => s.loadInsightWindow);
  useFocusEffect(
    useCallback(() => {
      if (!kitchenEnabled) return;
      const today = getCurrentDayStart();
      loadFoodInsightWindow(
        dayKeyOf(addDays(today, -(FOOD_INSIGHT_DAYS - 1))),
        dayKeyOf(today),
      );
    }, [kitchenEnabled, loadFoodInsightWindow]),
  );

  const days = useMemo(() => buildMoodDays(
    logs, tasks, dayResetTime, [], null,
    kitchenEnabled ? foodDayInputs(foodEntries, unloggedDays) : [],
  ), [logs, tasks, dayResetTime, kitchenEnabled, foodEntries, unloggedDays]);

  // The contrast, with `moodInsights`' own gates rather than a looser read for
  // one symptom: below MIN_PAIRED_DAYS, or with too few days on either side,
  // there is simply no row and the card does not render.
  const contrast = useMemo(
    () => symptomMoodContrasts(days).find(row => row.label === key) ?? null,
    [days, key],
  );

  // How often it turned up on the days a food was logged. The most loaded read
  // in the app, which is why it is scoped to the one symptom this page is
  // about rather than searching every symptom against every food — see
  // `symptomFoodContrasts`. Four rows, like every other contrast list.
  const foodRows = useMemo(
    () => (kitchenEnabled ? symptomFoodContrasts(days, key).slice(0, 4) : []),
    [days, key, kitchenEnabled],
  );
  // What to call each row: the catalog row or recipe by its current name, and
  // an unlinked food as it was typed, never the match key. See `foodKeyNames`.
  const groceryItems = useGroceryStore(s => s.items);
  const recipes = useRecipeStore(s => s.recipes);
  const foodNames = useMemo(() => foodKeyNames(foodEntries, {
    items: new Map(groceryItems.map(item => [item.id, item.name])),
    recipes: new Map(recipes.map(recipe => [recipe.id, recipe.name])),
  }), [foodEntries, groceryItems, recipes]);


  if (!stat) {
    // Every entry carrying it was deleted while this page was open. The
    // vocabulary is derived from the entries (see `symptomVocabulary`), so the
    // symptom stops existing the moment its last entry does.
    return (
      <View style={[styles.container, { paddingTop: insets.top }]}>
        <DetailHeader title="" onBack={() => navigation.goBack()} />
        <EmptyState
          icon="pulse-outline"
          title="This symptom is gone"
          subtitle="Every entry that mentioned it has been deleted."
        />
      </View>
    );
  }

  const detail = symptomDetailFor(symptomDetails, stat.name);
  const startedLabel = detail?.startedOn ? format(dayKeyToDate(detail.startedOn), 'MMM d, yyyy') : '';
  const todayKey = dayKeyOf(getCurrentDayStart());
  const seeDoctorByLabel = detail?.seeDoctorBy ? format(dayKeyToDate(detail.seeDoctorBy), 'MMM d, yyyy') : '';
  const resolvedLabel = detail?.resolvedOn ? format(dayKeyToDate(detail.resolvedOn), 'MMM d, yyyy') : '';
  const seeDoctorByWhen = detail?.seeDoctorBy ? seeDoctorByCountdown(todayKey, detail.seeDoctorBy) : '';
  const lastLabel = stat.lastDayKey === todayKey
    ? 'Today'
    : format(dayKeyToDate(stat.lastDayKey), 'MMM d');

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <DetailHeader title={stat.name} onBack={() => navigation.goBack()} />

      <ScrollView
        ref={scrollTop.ref}
        {...scrollTop.listProps}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: Math.max(insets.bottom + spacing.xl, scrollTop.clearance) }]}
      >
        <Text style={styles.sectionTitle}>About this symptom</Text>
        <View style={styles.card}>
          {detail?.startedOn ? (
            <View accessible accessibilityLabel={`Started ${startedLabel}`}>
              <Text style={styles.detailLabel}>Started</Text>
              <Text style={styles.detailValue}>{startedLabel}</Text>
            </View>
          ) : null}
          {detail?.seeDoctorBy ? (
            <View
              style={detail.startedOn ? styles.detailNote : undefined}
              accessible
              accessibilityLabel={`See a doctor by ${seeDoctorByLabel}, ${seeDoctorByWhen.toLowerCase()}`}
            >
              <Text style={styles.detailLabel}>See a doctor by</Text>
              <Text style={styles.detailValue}>{seeDoctorByLabel}</Text>
              <Text style={styles.detailLabel}>{seeDoctorByWhen}</Text>
            </View>
          ) : null}
          {detail?.resolvedOn ? (
            <View
              style={detail.startedOn || detail.seeDoctorBy ? styles.detailNote : undefined}
              accessible
              accessibilityLabel={`Went away ${resolvedLabel}`}
            >
              <Text style={styles.detailLabel}>Went away</Text>
              <Text style={styles.detailValue}>{resolvedLabel}</Text>
            </View>
          ) : null}
          {detail?.note ? (
            <View style={detail.startedOn || detail.seeDoctorBy || detail.resolvedOn ? styles.detailNote : undefined} accessible accessibilityLabel={`Note: ${detail.note}`}>
              <Text style={styles.detailLabel}>Note</Text>
              <Text style={styles.detailValue}>{detail.note}</Text>
            </View>
          ) : null}
          {!detail && (
            <HelpText style={styles.detailEmpty}>
              Add the day it started and a note, like where it is or what sets it off.
            </HelpText>
          )}
          <InlineAction
            label={detail ? 'Edit details' : 'Add details'}
            icon={detail ? 'create-outline' : 'add'}
            surface="card"
            variant="neutral"
            onPress={() => setDetailsOpen(true)}
            style={styles.detailAction}
          />
        </View>

        <View style={styles.statRow}>
          <View
            style={styles.statCell}
            accessible
            accessibilityLabel={`Logged on ${stat.dayCount} ${stat.dayCount === 1 ? 'day' : 'days'}`}
          >
            <Text style={styles.statValue}>{stat.dayCount}</Text>
            <Text style={styles.statLabel}>{stat.dayCount === 1 ? 'Day' : 'Days'}</Text>
          </View>
          <View style={styles.statCell} accessible accessibilityLabel={`Last logged ${lastLabel}`}>
            <Text style={styles.statValue}>{lastLabel}</Text>
            <Text style={styles.statLabel}>Last logged</Text>
          </View>
          <View
            style={styles.statCell}
            accessible
            accessibilityLabel={`Worst it got, ${severityLabel(worstSeverity(stat.daysBySeverity))}`}
          >
            <Text style={styles.statValue}>
              {severityLabel(worstSeverity(stat.daysBySeverity))}
            </Text>
            <Text style={styles.statLabel}>At worst</Text>
          </View>
        </View>

        <Text style={styles.sectionTitle}>The last two weeks</Text>
        <View style={styles.card}>
          <View>
            {/* Drawn before the bars so each bar sits on top of its line. */}
            <ChartGuides
              height={BAR_HEIGHT}
              gutter={guideGutter}
              guides={GUIDE_LEVELS.map(level => ({
                fraction: level / 3,
                label: level === 0 ? 'None' : severityLabel(level),
              }))}
            />
            <View style={[styles.stripInner, { paddingLeft: guideGutter }]}>
              {strip.map(day => (
                <View key={day.key} style={styles.stripCol} accessible accessibilityLabel={day.a11y}>
                  <View style={styles.barTrack}>
                    {day.severity !== null && (
                      <View
                        style={[
                          styles.bar,
                          {
                            height: (day.severity / 3) * BAR_HEIGHT - BAR_GUIDE_GAP,
                            backgroundColor: severityColor(day.severity, colors),
                          },
                        ]}
                      />
                    )}
                  </View>
                  <Text style={styles.barLabel}>{day.label}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* A symptom rated on the check-in's slider gets its own chart on the
            0 to 10 scale. Never drawn into the level chart above: they are
            different scales, and a day with only a level is a gap here. */}
        {strip.some(day => day.rating !== null) && (
          <>
            <Text style={styles.sectionTitle}>Rated 0 to 10</Text>
            <View style={styles.card}>
              <View>
                <ChartGuides
                  height={BAR_HEIGHT}
                  gutter={guideGutter}
                  guides={RATING_GUIDES.map(level => ({ fraction: level / 10, label: String(level) }))}
                />
                <View style={[styles.stripInner, { paddingLeft: guideGutter }]}>
                  {strip.map(day => (
                    <View key={day.key} style={styles.stripCol} accessible accessibilityLabel={day.a11y}>
                      <View style={styles.barTrack}>
                        {day.rating !== null && (
                          <View style={[styles.bar, { height: (day.rating / 10) * BAR_HEIGHT - BAR_GUIDE_GAP, backgroundColor: colors.accent }]} />
                        )}
                      </View>
                      <Text style={styles.barLabel}>{day.label}</Text>
                    </View>
                  ))}
                </View>
              </View>
              <HelpText style={styles.caption}>
                The highest rating each day. A day logged only as Mild, Moderate or Severe has no bar here.
              </HelpText>
            </View>
          </>
        )}

        <Text style={styles.sectionTitle}>How bad it gets</Text>
        <View style={styles.card}>
          {([3, 2, 1] as SymptomSeverity[]).map(severity => (
            <View
              key={severity}
              style={styles.severityRow}
              accessible
              accessibilityLabel={`${severityLabel(severity)}: ${stat.daysBySeverity[severity]} ${stat.daysBySeverity[severity] === 1 ? 'day' : 'days'}`}
            >
              <View style={[styles.severityDot, { backgroundColor: severityColor(severity, colors) }]} />
              <Text style={styles.severityLabel}>{severityLabel(severity)}</Text>
              <Text style={styles.severityCount}>
                {stat.daysBySeverity[severity]} {stat.daysBySeverity[severity] === 1 ? 'day' : 'days'}
              </Text>
            </View>
          ))}
          <HelpText style={styles.caption}>
            Counted at the worst it reached each day.
          </HelpText>
        </View>

        {contrast && (
          <>
            <Text style={styles.sectionTitle}>Mood on those days</Text>
            <View style={styles.card}>
              <View style={styles.splitRow}>
                <View
                  style={styles.splitCell}
                  accessible
                  accessibilityLabel={`Average mood ${contrast.moodWith.toFixed(1)} across ${contrast.withDays} ${contrast.withDays === 1 ? 'day' : 'days'} with it`}
                >
                  <Text style={styles.splitValue}>{contrast.moodWith.toFixed(1)}</Text>
                  <Text style={styles.splitLabel}>With it ({contrast.withDays})</Text>
                </View>
                <View
                  style={styles.splitCell}
                  accessible
                  accessibilityLabel={`Average mood ${contrast.moodWithout.toFixed(1)} across ${contrast.withoutDays} ${contrast.withoutDays === 1 ? 'day' : 'days'} without it`}
                >
                  <Text style={styles.splitValue}>{contrast.moodWithout.toFixed(1)}</Text>
                  <Text style={styles.splitLabel}>Without it ({contrast.withoutDays})</Text>
                </View>
              </View>
              <Text style={styles.caption}>
                Your average mood on days you logged it and on days you didn’t. This compares two
                averages and doesn’t show a cause.
              </Text>
            </View>
          </>
        )}

        {foodRows.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>By what you ate</Text>
            <View style={styles.card}>
              {foodRows.map((row, i) => {
                const name = foodNames.get(row.label) ?? row.label;
                const spoken = `${name}: logged on ${row.withHits} of the ${row.withDays} days you had it, and ${row.withoutHits} of the ${row.withoutDays} days you didn’t`;
                const bars = (
                  <ContrastBars
                    first={i === 0}
                    wide
                    label={name}
                    withLabel="Had it"
                    withoutLabel="Didn’t"
                    withFraction={row.rateWith}
                    withoutFraction={row.rateWithout}
                    withText={`${row.withHits} of ${row.withDays} ${row.withDays === 1 ? 'day' : 'days'}`}
                    withoutText={`${row.withoutHits} of ${row.withoutDays} ${row.withoutDays === 1 ? 'day' : 'days'}`}
                    accessibilityLabel={spoken}
                  />
                );
                // A food that's one of your recipes opens it. The others are a
                // catalog item or a name typed into the log, neither of which
                // has a page of its own to open.
                const recipeId = row.label.startsWith('recipe:') ? row.label.slice('recipe:'.length) : null;
                return recipeId ? (
                  <TouchableOpacity
                    key={row.label}
                    onPress={() => { haptics.tap(); (navigation as never as { navigate: (name: string, params: object) => void }).navigate('RecipeDetail', { recipeId }); }}
                    activeOpacity={interaction.activeOpacity}
                    accessibilityRole="button"
                    accessibilityLabel={`${spoken}. Opens the recipe.`}
                  >
                    {bars}
                  </TouchableOpacity>
                ) : (
                  <React.Fragment key={row.label}>{bars}</React.Fragment>
                );
              })}
              <Text style={styles.caption}>
                How often you logged {stat.name.toLowerCase()} on days you had that food, and on
                days you logged food without it. This counts days, so it can’t tell a food apart
                from everything else about those days.
              </Text>
            </View>
          </>
        )}

        <Text style={styles.sectionTitle}>
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
        </Text>
        {entries.map((log, i) => (
          <MoodEntryRow
            key={log.id}
            log={log}
            first={i === 0}
            highlightSymptomKey={key}
            onPress={() => { haptics.tap(); setEditing(log); setSheetOpen(true); }}
          />
        ))}
      </ScrollView>

      <MoodLogSheet
        visible={sheetOpen}
        editing={editing}
        onClose={() => { setSheetOpen(false); setEditing(null); }}
      />
      <SymptomDetailsSheet
        visible={detailsOpen}
        name={stat.name}
        onClose={() => setDetailsOpen(false)}
      />
      <ScrollToTopButton {...scrollTop.buttonProps} />
    </View>
  );
}

/** The worst severity this symptom has ever reached. Falls back to mild. */
function worstSeverity(daysBySeverity: Record<SymptomSeverity, number>): SymptomSeverity {
  if (daysBySeverity[3] > 0) return 3;
  if (daysBySeverity[2] > 0) return 2;
  return 1;
}

/**
 * Mild, moderate, severe as three steps of warning rather than three arbitrary
 * hues — the scale is ordered, so the colours have to be too, and the app
 * already reads yellow-through-red that way everywhere else.
 */
function severityColor(severity: SymptomSeverity, colors: Colors): string {
  if (severity === 3) return colors.red;
  if (severity === 2) return colors.orange;
  return colors.warning;
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { flex: 1 },
  scrollContent: { paddingHorizontal: spacing.md, paddingTop: spacing.md },
  detailLabel: { fontSize: font.xs, color: colors.textSecondary },
  detailValue: { fontSize: font.md, color: colors.text, marginTop: spacing.xxs },
  detailNote: { marginTop: spacing.md },
  detailEmpty: { color: colors.textTertiary, fontSize: font.sm },
  detailAction: { alignSelf: 'flex-start', marginTop: spacing.md },
  statRow: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.lg },
  statCell: {
    flex: 1,
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.xs,
    alignItems: 'center',
  },
  statValue: { fontSize: font.lg, fontWeight: fontWeight.bold, color: colors.text },
  statLabel: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs, textAlign: 'center' },
  sectionTitle: { ...sectionHead(colors), marginBottom: spacing.sm },
  card: {
    backgroundColor: colors.bgSecondary,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.lg,
  },
  stripInner: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  stripCol: { flex: 1, alignItems: 'center' },
  barTrack: { width: 12, height: BAR_HEIGHT, justifyContent: 'flex-end' },
  bar: { width: 12, borderRadius: 4 },
  barLabel: { marginTop: 4, color: colors.textTertiary, fontSize: font.xxs, fontWeight: '500' },
  caption: { fontSize: font.xs, color: colors.textTertiary, marginTop: spacing.sm },
  severityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  severityDot: { width: 8, height: 8, borderRadius: radius.full },
  severityLabel: { flex: 1, fontSize: font.sm, color: colors.text },
  severityCount: { fontSize: font.sm, color: colors.textSecondary, fontWeight: fontWeight.medium },
  splitRow: { flexDirection: 'row' },
  splitCell: { flex: 1, alignItems: 'center' },
  splitValue: { fontSize: font.lg, fontWeight: fontWeight.bold, color: colors.text },
  splitLabel: { fontSize: font.xs, color: colors.textSecondary, marginTop: spacing.xxs },
});
