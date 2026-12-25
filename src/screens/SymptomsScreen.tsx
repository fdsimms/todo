// Every symptom the mood log holds, most days first, each opening its own page
// (SymptomDetailScreen). A Health hub pill, split out of MoodScreen so that screen stays
// short; see docs/arch/mood-log.md.
import { useMemo } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { format } from 'date-fns/format';
import Ionicons from '@expo/vector-icons/Ionicons';
import { resetToMood } from '../navigation/navigationRef';
import { useMoodStore } from '../store/useMoodStore';
import { PageColors, useCardColors } from '../theme/ThemeContext';
import { spacing, iconSize, interaction, type Colors } from '../theme';
import { rowMeta, rowTitle } from '../theme/textStyles';
import { haptics } from '../utils/haptics';
import { dayKeyToDate } from '../utils/dateUtils';
import { symptomStats } from '../utils/moodHistory';
import { ScreenHeader } from '../components/ScreenHeader';
import { HubPills } from '../components/HubPills';
import { CardSection } from '../components/CardSection';
import { EmptyState } from '../components/EmptyState';
import { usePullToSearch } from '../hooks/usePullToSearch';
import { useListScrollToTop } from '../hooks/useListScrollToTop';
import { Fab, useFabClearance } from '../components/Fab';
import { ScrollToTopButton } from '../components/ScrollToTopButton';
import { FactRow } from '../components/FactLines';

/** The Mood log, which comes back here once it closes. */
const openMoodLog = () => resetToMood(true);

/**
 * Every symptom the log holds, most days first.
 *
 * The directory the contrast rows on the Insights screen cannot be: those need ten paired days
 * and show the top four by gap size, so without this a symptom logged three times has no page
 * reachable from anywhere. A symptom is added to a mood entry, not here, so the add button opens
 * the Mood log.
 */
export function SymptomsScreen() {
  const pullSearch = usePullToSearch();
  const navigation = useNavigation<{ navigate: (screen: string, params?: object) => void }>();
  // Everything this screen styles itself is on a card.
  const colors = useCardColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const scrollTop = useListScrollToTop();
  const tabBarHeight = useBottomTabBarHeight();
  const fabClearance = useFabClearance();
  const logs = useMoodStore(s => s.logs);
  const symptomList = useMemo(() => symptomStats(logs), [logs]);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <ScreenHeader title="Symptoms" />
      <PageColors>
      <HubPills hub="health" active="Symptoms" />

      {symptomList.length === 0 ? (
        <EmptyState
          icon="pulse-outline"
          title="No symptoms yet"
          subtitle="Add a symptom to a mood entry and it gets its own page here, with how often it happens and how bad it gets."
          actionLabel="Log how you’re doing"
          onAction={() => { haptics.tap(); openMoodLog(); }}
        />
      ) : (
        <ScrollView
          ref={scrollTop.ref}
          {...scrollTop.listProps}
          refreshControl={pullSearch.refreshControl}
          style={styles.scroll}
          contentContainerStyle={{ paddingBottom: Math.max(tabBarHeight + fabClearance, scrollTop.clearance) }}
        >
          <CardSection>
          {symptomList.map(stat => (
            <TouchableOpacity
              key={stat.key}
              style={styles.row}
              activeOpacity={interaction.activeOpacity}
              onPress={() => {
                haptics.tap();
                navigation.navigate('SymptomDetail', { symptomKey: stat.key });
              }}
              accessibilityRole="button"
              accessibilityLabel={`${stat.name}, ${stat.dayCount} ${stat.dayCount === 1 ? 'day' : 'days'}, last logged ${format(dayKeyToDate(stat.lastDayKey), 'MMMM d')}`}
            >
              <View style={styles.rowText}>
                <Text style={styles.name} numberOfLines={1}>{stat.name}</Text>
                <FactRow
                  style={styles.meta}
                  facts={[`${stat.dayCount} ${stat.dayCount === 1 ? 'day' : 'days'}`, `Last on ${format(dayKeyToDate(stat.lastDayKey), 'MMM d')}`]}
                />
              </View>
              <Ionicons name="chevron-forward" size={iconSize.sm} color={colors.textTertiary} />
            </TouchableOpacity>
          ))}
          </CardSection>
        </ScrollView>
      )}
      </PageColors>
      <Fab onPress={openMoodLog} accessibilityLabel="Log how you’re feeling" />
      <ScrollToTopButton {...scrollTop.buttonProps} />
      {pullSearch.sheet}
    </View>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.page },
  scroll: { flex: 1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.smd,
    minHeight: 56,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.smd,
  },
  rowText: { flex: 1, minWidth: 0 },
  name: { ...rowTitle(colors) },
  meta: { ...rowMeta(colors) },
});
