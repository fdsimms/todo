import WidgetKit
import SwiftUI
import AppIntents

/// Today's list on the left, a 3×3 grid of links on the right, one medium
/// widget. It is the Today widget's rows (`TaskRowView`, `EventRowView`,
/// `MoreRowView`) and the Links widget's tiles (`linksGrid`) side by side, with
/// a hairline between them. Medium only: a small widget has no room for both,
/// and a large one is better served by the two widgets it already has.

struct TodayLinksEntry: TimelineEntry {
    let date: Date
    let result: WidgetLoadResult
    /// As on `TodoEntry`: taps queued and not yet applied by the app.
    let pendingCompletionIds: Set<String>
    let queuedUnits: [String: Int]
    let configuration: TodayLinksWidgetIntent
}

/// How many entries one timeline holds at most; the Today widget's own cap.
private let maxTodayLinksEntries = 40

struct TodayLinksProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> TodayLinksEntry {
        TodayLinksEntry(
            date: Date(), result: gallerySampleResult(),
            pendingCompletionIds: [], queuedUnits: [:], configuration: TodayLinksWidgetIntent()
        )
    }

    func snapshot(for configuration: TodayLinksWidgetIntent, in context: Context) async -> TodayLinksEntry {
        if context.isPreview {
            return TodayLinksEntry(
                date: Date(), result: gallerySampleResult(),
                pendingCompletionIds: [], queuedUnits: [:], configuration: configuration
            )
        }
        let quiet = QueuedQuietTaps.load()
        return TodayLinksEntry(
            date: Date(),
            result: loadWidgetSnapshot(),
            pendingCompletionIds: loadPendingCompletionIds().union(quiet.completed),
            queuedUnits: quiet.units,
            configuration: configuration
        )
    }

    /// The Today widget's timeline, for the same reasons (see
    /// `TodoTodayProvider.timeline`): one entry now and one at every moment the
    /// snapshot already knows the list will change.
    func timeline(for configuration: TodayLinksWidgetIntent, in context: Context) async -> Timeline<TodayLinksEntry> {
        let now = Date()
        let result = loadWidgetSnapshot()
        let quiet = QueuedQuietTaps.load()
        let pending = loadPendingCompletionIds().union(quiet.completed)
        let dates = [now] + (result.snapshot?.changeDates(after: now) ?? [])
        let entries = dates.prefix(maxTodayLinksEntries).map {
            TodayLinksEntry(
                date: $0, result: result,
                pendingCompletionIds: pending, queuedUnits: quiet.units, configuration: configuration
            )
        }
        var nextRefresh = Calendar.current.date(byAdding: .minute, value: 15, to: now) ?? now
        if let last = entries.last?.date, last > now, last < nextRefresh { nextRefresh = last }
        return Timeline(entries: Array(entries), policy: .after(nextRefresh))
    }
}

struct TodayLinksWidgetEntryView: View {
    var entry: TodayLinksProvider.Entry
    @Environment(\.colorScheme) var colorScheme
    @Environment(\.widgetRenderingMode) var renderingMode

    /// Task rows the left half holds, the next meeting included.
    private let slots = 4
    private let linksWidth: CGFloat = 152

    private var isStale: Bool {
        guard !entry.configuration.pinnedOnly else { return false }
        return entry.result.snapshot?.isStale(at: entry.date) ?? false
    }

    /// As `TodoTodayWidgetEntryView.tasks`: filtered here, not in the snapshot,
    /// because one snapshot on disk feeds any number of placed widgets.
    private var tasks: [WidgetTask] {
        guard let snapshot = entry.result.snapshot, !isStale else { return [] }
        let base = entry.configuration.pinnedOnly
            ? snapshot.pinnedTasks
            : snapshot.visibleTasks(at: entry.date)
        guard let category = entry.configuration.categoryFilter else { return base }
        return base.filter { $0.category == category }
    }

    private var nextEvent: WidgetEvent? {
        guard entry.configuration.categoryFilter == nil, !entry.configuration.pinnedOnly else { return nil }
        return entry.result.snapshot?.nextEvent(after: entry.date)
    }

    private var emptyStateMessage: String {
        switch entry.result {
        case .noAppGroupAccess: return "Can’t access shared data (App Group)"
        case .noSnapshotYet: return "Open the app to get started"
        case .decodeFailed: return "Couldn’t read task data"
        case .success:
            if isStale { return "Open the app to update" }
            return entry.configuration.categoryFilter == nil ? "All clear" : "Nothing in this list"
        }
    }

    private var header: WidgetHeaderView {
        let palette = WidgetPalette.forScheme(colorScheme)
        return WidgetHeaderView(
            palette: palette,
            symbolName: entry.configuration.pinnedOnly ? "pin.fill" : "sun.max.fill",
            symbolColor: palette.orange,
            title: entry.configuration.categoryFilter ?? (entry.configuration.pinnedOnly ? "Pinned" : "Today"),
            countLabel: nil,
            actionURL: quickAddURL,
            actionLabel: "Add task"
        )
    }

    var body: some View {
        let palette = WidgetPalette.forScheme(colorScheme)
        HStack(spacing: 0) {
            todayHalf(palette: palette)
                .padding(.leading, WidgetLayout.horizontalPadding)
                .padding(.trailing, 12)
                .padding(.top, WidgetLayout.topPadding)
                .padding(.bottom, WidgetLayout.bottomPadding)
            Rectangle()
                .fill(palette.separator)
                .frame(width: 1)
                .padding(.vertical, 14)
            linksGrid(
                linkScreens,
                columns: 3,
                showLabels: entry.configuration.showLabels,
                firstAccented: false,
                palette: palette,
                colorScheme: colorScheme,
                renderingMode: renderingMode
            )
            .padding(10)
            .frame(width: linksWidth)
        }
        .widgetURL(openAppURL)
    }

    private var linkScreens: [LinksWidgetScreen] { entry.configuration.screens(capacity: 9) }

    private func todayHalf(palette: WidgetPalette) -> some View {
        let event = nextEvent
        let available = slots - (event == nil ? 0 : 1)
        // What doesn't fit is counted rather than cut off silently: this half
        // is narrower than the Today widget's medium, which says "12 tasks" up
        // top, and its header has no room for a count.
        let overflows = tasks.count > available
        let shown = Array(tasks.prefix(max(0, overflows ? available - 1 : available)))
        let moreCount = overflows ? tasks.count - shown.count : 0

        return GeometryReader { geo in
            let rowHeight = WidgetLayout.rowHeight(
                forWidgetHeight: geo.size.height + WidgetLayout.topPadding + WidgetLayout.bottomPadding,
                rows: slots
            )
            VStack(alignment: .leading, spacing: 0) {
                header
                    .frame(height: WidgetLayout.headerHeight)
                    .padding(.bottom, WidgetLayout.headerGap)
                if shown.isEmpty {
                    WidgetEmptyState(palette: palette, message: emptyStateMessage)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    ForEach(shown) { task in
                        TaskRowView(
                            task: task,
                            palette: palette,
                            queuedUnits: widgetQueuedUnits(task, pending: entry.pendingCompletionIds, units: entry.queuedUnits),
                            isDone: widgetRowDone(task, pending: entry.pendingCompletionIds, units: entry.queuedUnits),
                            height: rowHeight
                        )
                    }
                    if moreCount > 0 {
                        MoreRowView(count: moreCount, palette: palette, height: rowHeight)
                    }
                    Spacer(minLength: 0)
                    if let event {
                        EventRowView(event: event, palette: palette, height: rowHeight)
                    }
                }
            }
        }
    }
}

struct TodoTodayLinksWidget: Widget {
    let kind: String = "TodoTodayLinksWidget"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: TodayLinksWidgetIntent.self, provider: TodayLinksProvider()) { entry in
            TodayLinksWidgetEntryView(entry: entry)
                .containerBackground(for: .widget) {
                    WidgetCardBackground()
                }
        }
        .configurationDisplayName("Today and links")
        .description("Your tasks for today, with buttons for the screens you pick.")
        .supportedFamilies([.systemMedium])
        .contentMarginsDisabled()
    }
}
