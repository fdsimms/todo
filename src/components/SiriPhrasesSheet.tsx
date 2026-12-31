import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SheetModal } from './SheetModal';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { useColors } from '../theme/ThemeContext';
import { font, lineHeight, spacing, type Colors } from '../theme';
import { sheetHead } from '../theme/textStyles';
import { siriPhraseSections, type SiriAreas } from '../utils/siriPhrases';

interface Props extends SiriAreas {
  visible: boolean;
  onClose: () => void;
}

/**
 * Everything Siri understands, each as an example to say. Opened from "Everything
 * you can say" in Settings. The list is `siriPhraseSections`, whose test checks it
 * against the Swift intents, so nothing here is a phrase the app has no answer to.
 */
export function SiriPhrasesSheet({ visible, onClose, kitchenEnabled, workoutsEnabled }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const sections = useMemo(
    () => siriPhraseSections({ kitchenEnabled, workoutsEnabled }),
    [kitchenEnabled, workoutsEnabled],
  );

  return (
    <SheetModal
      name="SiriPhrasesSheet"
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <SheetHeader
          title="What you can say"
          left={<SheetHeaderButton label="Close" role="cancel" onPress={onClose} minWidth={60} />}
          right={<View style={styles.headerSpacer} />}
        />
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.intro}>
            Add “in dundundun” unless the app is open or has a Live Activity running. Needs iOS 27.3 and Apple Intelligence.
          </Text>
          {sections.map(section => (
            <View key={section.title} style={styles.section}>
              <Text style={styles.sectionTitle} accessibilityRole="header">{section.title}</Text>
              {section.phrases.map((phrase, i) => (
                <View key={phrase.say} style={[styles.row, i > 0 && styles.rowDivider]}>
                  <Text style={styles.phrase}>“{phrase.say}”</Text>
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  headerSpacer: { minWidth: 60 },
  content: { paddingHorizontal: spacing.md, paddingBottom: spacing.xl },
  intro: { fontSize: font.sm, lineHeight: lineHeight.sm, color: colors.textSecondary, marginTop: spacing.xs },
  section: { marginTop: spacing.lg },
  sectionTitle: { ...sheetHead(colors), marginBottom: spacing.xxs },
  row: { paddingVertical: spacing.smd },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.separator },
  phrase: { fontSize: font.md, color: colors.text },
});
