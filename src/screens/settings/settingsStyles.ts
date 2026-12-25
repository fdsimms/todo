import { StyleSheet } from 'react-native';
import { spacing, radius, font, fontWeight, border, type Colors } from '../../theme';
import { disclosureValue, fieldLabel, rowRun, sectionHead } from '../../theme/textStyles';

/** Where a `SettingsRow`'s label starts: its side padding, its 18pt icon and the gap after it. */
export const SETTINGS_ROW_TEXT = spacing.md + 18 + spacing.md;

/**
 * One stylesheet for every settings group, so eight files can't drift apart on
 * row padding or pill tint the way eighteen inline sections were starting to.
 */
export const makeSettingsStyles = (colors: Colors) => StyleSheet.create({
  section: { paddingHorizontal: spacing.md, marginTop: spacing.xl },
  sectionLabel: {
    ...sectionHead(colors),
    marginBottom: spacing.sm,
  },
  // The label with a help button at its end (`SettingsSection`'s `explain`).
  // Same type as `sectionLabel`; the row takes over its bottom margin.
  sectionLabelRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  sectionLabelInRow: { ...sectionHead(colors) },
  explainCard: { padding: spacing.md },
  explainTitle: { color: colors.text, fontSize: font.md, fontWeight: fontWeight.semibold, marginBottom: spacing.sm },
  explainBody: { color: colors.textSecondary, fontSize: font.sm, lineHeight: 19 },
  explainBodyNext: { marginTop: spacing.sm },
  card: { ...rowRun(spacing.md) },
  sectionFooter: {
    color: colors.textSecondary, fontSize: font.sm,
    marginTop: spacing.sm, lineHeight: 19,
    marginBottom: spacing.sm,
  },
  /** The same paragraph inside a `SettingsCard`, under its last row. */
  cardFooter: {
    color: colors.textSecondary, fontSize: font.sm, lineHeight: 19,
    paddingHorizontal: spacing.md, paddingBottom: spacing.sm,
  },

  row: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    paddingHorizontal: spacing.md, paddingVertical: 14,
  },
  // A row sitting directly on top of its own pill row: the pills carry the
  // bottom padding, so the label mustn't double it.
  rowTight: { paddingBottom: spacing.sm },
  /** …unless it also carries a hint — see SettingsRow. */
  rowTightHinted: { paddingBottom: spacing.smd },
  rowStacked: { alignItems: 'flex-start', paddingVertical: spacing.md },
  rowContent: { flex: 1 },
  rowLabel: { color: colors.text, fontSize: font.md },
  rowLabelLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rowLabelFlex: { flexShrink: 1 },
  /** "Blocking now" and the like: a status colour as text on its own tint. */
  rowBadge: { backgroundColor: colors.red + '26', borderRadius: radius.full, paddingHorizontal: spacing.sm, paddingVertical: spacing.xxs },
  rowBadgeText: { color: colors.redText, fontSize: font.xxs, fontWeight: fontWeight.semibold },
  rowHint: { color: colors.textSecondary, fontSize: font.xs, marginTop: 2 },
  /** Only when the row has its own control under the hint rather than beside it. */
  rowHintSpaced: { marginBottom: spacing.sm },
  rowValue: disclosureValue(colors),
  /** The spinner over a row's button (`action`), which keeps its place while it is hidden. */
  rowActionBusy: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  rowActionHidden: { opacity: 0 },
  /** A value stacked under the hint (`stackValue`), left-aligned with the label. */
  rowValueBelow: { textAlign: 'left', marginTop: spacing.xsm },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator },

  // The unfolded "what simplified mode hides" list. Reads as prose per area
  // rather than as 34 rows: it is something to skim before flipping a switch,
  // not a set of controls.
  simpleList: { paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  simpleArea: { marginTop: spacing.md },
  simpleAreaLabel: { ...sectionHead(colors) },
  simpleAreaFeatures: {
    color: colors.textSecondary, fontSize: font.sm, lineHeight: 19, marginTop: spacing.xs,
  },

  // A `SegmentedControl` in the padding a settings card expects — see
  // SettingsSegments, the only thing that uses these.
  segmentRow: { paddingHorizontal: spacing.md, paddingVertical: spacing.sm },
  segmentRowAttached: { paddingTop: 0 },
  // The open-set case (the user's own categories), which is a `PillGroup` and
  // not a segmented control at all — this is only its padding.
  pillGroupRow: { paddingHorizontal: spacing.md, paddingBottom: spacing.sm },
  // A small heading over one of several pill groups in the same row.
  pillGroupHeading: {
    ...fieldLabel(colors),
    marginTop: spacing.md,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
  },
  // The pills under one of those headings: inset to the heading's own edge so
  // the two line up, with room below before the next group or row.
  pillGroupRowUnderHeading: { paddingHorizontal: spacing.md, paddingBottom: spacing.xs },
  // Wraps the whole run of headed pill groups, so the last one clears whatever
  // follows it (the next row's divider) by as much as the groups clear each other.
  pillGroupStack: { paddingBottom: spacing.md },
  // A stepper paired with its own unit pills, sitting under a `tight` row —
  // the unit pills stay one group and wrap together rather than splitting off
  // on their own at a narrow width (same idiom as ProjectEditor's cadenceRow).
  cadenceRow: {
    flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap',
    gap: spacing.sm, paddingHorizontal: spacing.md, paddingBottom: spacing.md,
  },
  /** The add buttons under a list of rows, see `SettingsAddRow`. */
  addRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingVertical: spacing.smd,
  },
  cadenceUnitRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  // The one pill left in Settings: the unit beside a `CountStepper`, which is
  // deliberately not a segmented control — it has a fourth state (no unit at
  // all, when the count is "Never") that a track with one raised segment can't
  // show, and it sits inline next to the stepper rather than owning a row.
  pill: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    gap: 6, paddingVertical: 10, paddingHorizontal: spacing.md, borderRadius: radius.sm,
    backgroundColor: colors.bgTertiary,
    borderWidth: border.sm, borderColor: 'transparent',
  },
  // Border is the cue that survives grayscale accessibility mode — the tinted
  // background alone is barely distinguishable from bgTertiary once hue drops out.
  pillActive: { backgroundColor: colors.accentTint + '22', borderColor: colors.accent },
  pillText: { color: colors.text, fontSize: font.sm, fontWeight: fontWeight.medium },
  pillTextActive: { color: colors.accent, fontWeight: fontWeight.semibold },

  picker: { height: 180 },
  pickerButtons: {
    flexDirection: 'row', gap: spacing.sm,
    paddingHorizontal: spacing.md, paddingBottom: spacing.md,
  },
  pickerBtn: {
    flex: 1, paddingVertical: 11, borderRadius: radius.md,
    alignItems: 'center', backgroundColor: colors.bgTertiary,
  },
  pickerBtnPrimary: { backgroundColor: colors.accentFill },
  pickerBtnText: { fontSize: font.md, fontWeight: fontWeight.semibold },

  // Fixed width so the "Aa" specimens line up down the column even though the
  // faces are different widths — a condensed sample is much narrower than a mono one.
  fontSample: { width: 34, color: colors.textSecondary, fontSize: font.xl, textAlign: 'center' },
  fontSampleActive: { color: colors.accent },
  fontName: { color: colors.text, fontSize: font.md },
  fontNameActive: { color: colors.accent, fontWeight: fontWeight.semibold },

  apiKeyInput: {
    fontSize: font.sm, marginTop: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    paddingBottom: 6, paddingTop: 2,
  },
});

export type SettingsStyles = ReturnType<typeof makeSettingsStyles>;
