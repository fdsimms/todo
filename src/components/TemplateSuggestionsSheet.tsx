import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Alert,
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { SheetModal } from './SheetModal';
import Ionicons from '@expo/vector-icons/Ionicons';
import {  } from '../types';
import { useColors } from '../theme/ThemeContext';
import { spacing, font, lineHeight, interaction, type Colors } from '../theme';
import { haptics } from '../utils/haptics';
import { confirmDiscard } from '../utils/confirmDiscard';
import { useTemplateStore } from '../store/useTemplateStore';
import { EmptyState } from './EmptyState';
import { suggestTemplateItems, describeAIError, type TemplateItemSuggestion } from '../services/aiSuggestions';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { BUTTON_LABEL } from '../copy/shared';
import { HoverTouchable } from './HoverTouchable';

interface Props {
  visible: boolean;
  templateId: string | null;
  templateName: string;
  /** Titles already in the template, so the AI doesn't suggest duplicates. */
  existingTitles: string[];
  onClose: () => void;
}

/**
 * AI-assisted task picker for a template: generates a checklist of candidate
 * tasks from the template's name, lets the user toggle each one accepted or
 * rejected, then adds the accepted ones to the template. Suggestions are
 * accepted by default so the common case is "generate → Add".
 */
export function TemplateSuggestionsSheet({ visible, templateId, templateName, existingTitles, onClose }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const addItem = useTemplateStore(s => s.addItem);

  // True until an answer is in, closed included: the sheet asks in an effect
  // as it opens, and the frame before that must not say nothing came back.
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<TemplateItemSuggestion[]>([]);
  // Indices of accepted suggestions; everything starts accepted.
  const [accepted, setAccepted] = useState<Set<number>>(new Set());

  // A suggested item arrives with no effort on it. It used to be guessed from
  // the user's own timer history, which is gone — and a guessed number sitting
  // on a row you didn't write is worse than an empty one, since it reads as
  // something the app knows.

  // Bumped by every request and by closing the sheet, so only the newest
  // request's answer is kept — the same guard ProjectTaskSuggestionsSheet
  // keeps. Regenerate tapped twice, or the sheet closed and reopened on
  // another template mid-request, otherwise let an older batch land over a
  // newer one, or fill a sheet that had already been closed.
  const requestIdRef = useRef(0);
  const templateIdRef = useRef(templateId);
  useEffect(() => { templateIdRef.current = templateId; }, [templateId]);

  const load = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    const askedFor = templateIdRef.current;
    const stillHere = () => requestId === requestIdRef.current && templateIdRef.current === askedFor;
    setLoading(true);
    setError(null);
    try {
      const result = await suggestTemplateItems(templateName, existingTitles);
      if (!stillHere()) return;
      setSuggestions(result);
      setAccepted(new Set(result.map((_, i) => i)));
    } catch (e) {
      if (!stillHere()) return;
      setSuggestions([]);
      setAccepted(new Set());
      setError(describeAIError(e));
    } finally {
      if (stillHere()) setLoading(false);
    }
    // existingTitles/templateName are read at call time; the sheet only fires
    // this when it opens or on an explicit regenerate, so they need not be deps.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateName]);

  // Generate fresh suggestions each time the sheet opens; clear on close.
  useEffect(() => {
    if (!visible) {
      requestIdRef.current++;
      setLoading(true);
      setSuggestions([]);
      setAccepted(new Set());
      setError(null);
      return;
    }
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const toggle = (i: number) => {
    haptics.tap();
    setAccepted(prev => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });
  };

  const handleAdd = () => {
    if (!templateId || accepted.size === 0) return;
    let added = 0;
    suggestions.forEach((s, i) => {
      if (!accepted.has(i)) return;
      const created = addItem(templateId, {
        title: s.title,
        notes: s.notes,
        effort: 0,
        estimatedMinutes: null,
      });
      if (created) added += 1;
    });
    // A whole generated checklist is expensive to get back, so a run that
    // stored none of it keeps the sheet open rather than closing on nothing.
    if (added === 0) {
      haptics.error();
      Alert.alert(
        'Couldn’t add these',
        'This template couldn’t be found, so nothing was saved. Reopen it from Templates and try again.',
      );
      return;
    }
    haptics.success();
    onClose();
  };

  // A generated batch is expensive to get back (a fresh AI call, and any
  // deselections are review work), so a swipe-down with a batch on screen
  // asks first rather than throwing it away the way a bare onClose would.
  const handleCancel = () => {
    if (suggestions.length === 0) { onClose(); return; }
    confirmDiscard(onClose);
  };

  const acceptedCount = accepted.size;
  const canAdd = !loading && acceptedCount > 0;

  return (
    <SheetModal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleCancel}
    >
      <View style={styles.root}>
        <SheetHeader
          title="Suggested tasks"
          icon="sparkles"
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={handleCancel} />}
          right={
            <SheetHeaderButton
              label={acceptedCount > 0 ? `Add ${acceptedCount}` : 'Add'}
              onPress={handleAdd}
              disabled={!canAdd}
            />
          }
        />

        {loading ? (
          <View style={styles.centered}>
            <ActivityIndicator size="large" color={colors.purple} />
            <Text style={styles.loadingText}>Generating tasks for “{templateName}”…</Text>
          </View>
        ) : error ? (
          <EmptyState
            icon="cloud-offline-outline"
            title="Couldn’t generate suggestions"
            subtitle={error}
            actionLabel="Try again"
            onAction={load}
          />
        ) : suggestions.length === 0 ? (
          <EmptyState
            icon="sparkles-outline"
            title="No new suggestions"
            subtitle="Nothing beyond what’s already here. Try regenerating."
            actionLabel="Regenerate"
            onAction={load}
          />
        ) : (
          <ScrollView contentContainerStyle={styles.list} keyboardShouldPersistTaps="handled">
            <Text style={styles.intro}>
              Tap to deselect any you don’t want, then add the rest to your template.
            </Text>
            {suggestions.map((s, i) => {
              const isAccepted = accepted.has(i);
              return (
                <TouchableOpacity
                  key={`${s.title}-${i}`}
                  style={[styles.row, !isAccepted && styles.rowRejected]}
                  onPress={() => toggle(i)}
                  activeOpacity={interaction.activeOpacity}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: isAccepted }}
                >
                  <Ionicons
                    name={isAccepted ? 'checkmark-circle' : 'ellipse-outline'}
                    size={24}
                    color={isAccepted ? colors.accent : colors.textTertiary}
                  />
                  <View style={styles.rowInfo}>
                    <Text style={[styles.rowTitle, !isAccepted && styles.rowTextRejected]} numberOfLines={2}>
                      {s.title}
                    </Text>
                    {!!s.notes && (
                      <Text style={[styles.rowNotes, !isAccepted && styles.rowTextRejected]} numberOfLines={2}>
                        {s.notes}
                      </Text>
                    )}
                  </View>
                </TouchableOpacity>
              );
            })}

            <HoverTouchable style={styles.regenerateBtn} onPress={() => { haptics.tap(); load(); }} activeOpacity={interaction.activeOpacity}>
              <Ionicons name="refresh" size={16} color={colors.purple} />
              <Text style={styles.regenerateText}>Regenerate</Text>
            </HoverTouchable>
          </ScrollView>
        )}
      </View>
    </SheetModal>
  );
}

const makeStyles = (colors: Colors) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: spacing.md, paddingVertical: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.separator,
  },
  disabled: { opacity: 0.4 },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.md },
  loadingText: { color: colors.textSecondary, fontSize: font.md, textAlign: 'center' },
  list: { paddingTop: spacing.md, paddingBottom: 120 },
  intro: {
    color: colors.textTertiary, fontSize: font.sm,
    paddingHorizontal: spacing.md, paddingBottom: spacing.sm, lineHeight: lineHeight.sm,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.bg,
    paddingHorizontal: spacing.md, paddingVertical: spacing.md,
  },
  rowRejected: { opacity: 0.55 },
  rowInfo: { flex: 1, gap: spacing.xxs },
  rowTitle: { color: colors.text, fontSize: font.md },
  rowNotes: { color: colors.textTertiary, fontSize: font.sm },
  rowTextRejected: { textDecorationLine: 'line-through' },
  regenerateBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs,
    marginTop: spacing.lg, paddingVertical: spacing.md,
  },
  regenerateText: { color: colors.purpleText, fontSize: font.md, fontWeight: '500' },
});
