import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { CardSheet, useCardSheet } from './CardSheet';
import { SheetHeader } from './SheetHeader';
import { SheetHeaderButton } from './SheetHeaderButton';
import { HelpText } from './HelpText';
import { FieldError } from './FieldError';
import { TextField } from './TextField';
import { InlineAction } from './InlineAction';
import { Toggle } from './Toggle';
import { useResetOnOpen } from '../hooks/useResetOnOpen';
import { useFilterField } from '../hooks/useFilterField';
import { useSettingsStore } from '../store/useSettingsStore';
import { useColors } from '../theme/ThemeContext';
import { font, interaction, radius, spacing, type Colors } from '../theme';
import { BUTTON_LABEL } from '../copy/shared';
import { haptics } from '../utils/haptics';
import { searchPlaces } from '../services/placeSearch';
import {
  PLACE_QUERY_MIN_LENGTH,
  PLACE_SUGGESTION_LIMIT,
  placeLocationText,
  placeRowTitle,
  placeSubtitle,
  type PlaceResult,
} from '../utils/places';
import type { SavedPlace } from '../utils/savedPlaces';
import { customOriginFromPlace, originPlaceNameRefusal } from '../utils/travelAddress';
import type { TravelCustomOrigin } from '../utils/travelTasks';

interface Props {
  visible: boolean;
  /** The saved places, for the name check when the address is saved as one. */
  places: readonly SavedPlace[];
  /**
   * The address picked, and the name to save it under as a place (null to use it
   * for this event only). Called after the card has closed.
   */
  onUse: (address: TravelCustomOrigin, saveAs: string | null) => void;
  onClose: () => void;
}

const SEARCH_DEBOUNCE_MS = 350;

/**
 * "Other address" under an event's Start from: search Apple Maps for an
 * address, pick one, and either use it for this event alone or save it as a
 * place so it is in the list for every event.
 *
 * **The search is the location field's, behind the same switch.** It sends what
 * is typed to Apple, so with `placeSuggestionsEnabled` off the sheet asks to turn
 * it on instead of searching (`searchPlaces` returns nothing until then). A trip
 * can only start from a pin, so there is no way to type an address that wasn't
 * picked from a result.
 */
export function TravelAddressSheet({ visible, places, onUse, onClose }: Props) {
  const colors = useColors();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const card = useCardSheet();
  const dismiss = () => card.close(onClose);
  const suggestionsOn = useSettingsStore(s => s.placeSuggestionsEnabled);
  const setSuggestionsOn = useSettingsStore(s => s.setPlaceSuggestionsEnabled);

  // The address field is a filter field: uncontrolled, so a slow commit can't
  // move the caret mid-word (`noControlledFilterField.test.ts`).
  const filter = useFilterField();
  const query = filter.query;
  const [results, setResults] = useState<PlaceResult[]>([]);
  const [picked, setPicked] = useState<PlaceResult | null>(null);
  const [saveOn, setSaveOn] = useState(false);
  const [name, setName] = useState('');
  const queryRef = useRef('');

  useResetOnOpen(visible, () => {
    filter.setQuery('');
    setResults([]);
    setPicked(null);
    setSaveOn(false);
    setName('');
  });

  // Debounced, and checked against the query once the answer is back: a slow
  // answer for an older query must not replace the list for the current one.
  // Nothing searches once a result is picked, since the field then holds its address.
  useEffect(() => {
    queryRef.current = query;
    if (!visible || !suggestionsOn || picked || query.trim().length < PLACE_QUERY_MIN_LENGTH) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      void searchPlaces(query).then(found => {
        if (queryRef.current === query) setResults(found.slice(0, PLACE_SUGGESTION_LIMIT));
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [visible, suggestionsOn, query, picked]);

  const address = picked ? customOriginFromPlace(picked) : null;
  const typedName = name.trim();
  const refusal = address && saveOn ? originPlaceNameRefusal(places, address, typedName) : null;
  const canUse = !!address && (!saveOn || (!!typedName && !refusal));

  const pick = (place: PlaceResult) => {
    haptics.tap();
    setPicked(place);
    filter.seed(placeLocationText(place));
    setResults([]);
  };
  const use = () => {
    if (!address || !canUse) return;
    card.close(() => { onUse(address, saveOn ? typedName : null); onClose(); });
  };

  return (
    <CardSheet name="TravelAddressSheet" visible={visible} controller={card} onRequestClose={dismiss}>
      <View style={styles.root}>
        <SheetHeader
          title="Other address"
          left={<SheetHeaderButton label={BUTTON_LABEL.cancel} role="cancel" onPress={dismiss} />}
          right={<SheetHeaderButton label="Use" disabled={!canUse} onPress={use} />}
        />
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          {!suggestionsOn ? (
            <View>
              <InlineAction
                style={styles.suggestAction}
                icon="search-outline"
                label="Suggest places"
                variant="neutral"
                onPress={() => setSuggestionsOn(true)}
                accessibilityLabel="Turn on place suggestions from Apple Maps"
              />
              <Text style={styles.offText}>Looks up what you type in Apple Maps. Turn it on to search for an address.</Text>
            </View>
          ) : (
            <>
              <TextField
                {...filter.props}
                key={filter.fieldKey}
                style={styles.input}
                onChangeText={text => { filter.props.onChangeText(text); if (picked) setPicked(null); }}
                placeholder="e.g. 120 Cedar St"
                placeholderTextColor={colors.textTertiary}
                autoFocus
                autoCorrect={false}
                returnKeyType="search"
                accessibilityLabel="Address to start from"
              />
              {results.length > 0 && (
                <View style={styles.list}>
                  {results.map((place, index) => {
                    const subtitle = placeSubtitle(place);
                    return (
                      <TouchableOpacity
                        key={`${place.latitude},${place.longitude},${index}`}
                        style={[styles.row, index > 0 && styles.rowRuled]}
                        onPress={() => pick(place)}
                        activeOpacity={interaction.activeOpacity}
                        accessibilityRole="button"
                        accessibilityLabel={`Use ${placeLocationText(place)}`}
                      >
                        <Text style={styles.rowTitle} numberOfLines={2}>{placeRowTitle(place)}</Text>
                        {subtitle && <Text style={styles.rowSub} numberOfLines={2}>{subtitle}</Text>}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
              {picked && (
                <View style={styles.list}>
                  <TouchableOpacity
                    style={styles.toggleRow}
                    activeOpacity={interaction.activeOpacity}
                    onPress={() => { haptics.tap(); setSaveOn(on => !on); }}
                    accessibilityRole="switch"
                    accessibilityLabel="Save as a place"
                    accessibilityState={{ checked: saveOn }}
                  >
                    <Text style={styles.rowTitle}>Save as a place</Text>
                    <Toggle value={saveOn} />
                  </TouchableOpacity>
                  {saveOn && (
                    <View style={[styles.nameRow, styles.rowRuled]}>
                      <Text style={styles.nameLabel}>Name</Text>
                      <TextField
                        style={styles.nameInput}
                        value={name}
                        onChangeText={setName}
                        placeholder="e.g. Mom’s apartment"
                        placeholderTextColor={colors.textTertiary}
                        maxLength={40}
                        autoFocus
                        returnKeyType="done"
                        onSubmitEditing={use}
                        accessibilityLabel="Place name"
                      />
                    </View>
                  )}
                </View>
              )}
              <FieldError>{refusal}</FieldError>
              {picked && (
                <HelpText style={styles.hint}>
                  {saveOn
                    ? 'Saved places show up in Start from for every event and in Settings.'
                    : 'Used for this event only.'}
                </HelpText>
              )}
            </>
          )}
        </ScrollView>
      </View>
    </CardSheet>
  );
}

function makeStyles(colors: Colors) {
  return StyleSheet.create({
    suggestAction: { alignSelf: 'flex-end' },
    root: { flexShrink: 1 },
    scroll: { flexGrow: 0, flexShrink: 1 },
    body: { padding: spacing.md, gap: spacing.smd },
    input: {
      color: colors.text, fontSize: font.md, backgroundColor: colors.bgTertiary,
      borderRadius: radius.md, paddingHorizontal: spacing.md, minHeight: 44,
    },
    list: { backgroundColor: colors.bgTertiary, borderRadius: radius.md, overflow: 'hidden' },
    row: { paddingHorizontal: spacing.md, paddingVertical: spacing.smd, gap: spacing.xxs },
    rowRuled: { borderTopWidth: 1, borderTopColor: colors.separator },
    rowTitle: { flex: 1, color: colors.text, fontSize: font.md },
    rowSub: { color: colors.textSecondary, fontSize: font.sm },
    toggleRow: {
      flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
      paddingHorizontal: spacing.md, paddingVertical: spacing.smd, minHeight: 44,
    },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, minHeight: 44 },
    nameLabel: { color: colors.textSecondary, fontSize: font.sm },
    nameInput: { flex: 1, color: colors.accentText, fontSize: font.md, textAlign: 'right', paddingVertical: spacing.smd },
    hint: { color: colors.textSecondary, fontSize: font.sm, paddingHorizontal: spacing.xs },
    offText: { color: colors.textSecondary, fontSize: font.sm, marginTop: spacing.sm, paddingHorizontal: spacing.xs },
  });
}
