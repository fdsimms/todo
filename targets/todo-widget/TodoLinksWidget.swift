import WidgetKit
import SwiftUI
import AppIntents

/// A grid of buttons, each opening one screen of the app. It shows nothing from
/// the snapshot, so there is no data to go stale and nothing to refresh: it is
/// redrawn only when its configuration changes.
///
/// **Medium and large only.** A small widget has one tap target (`widgetURL`);
/// `Link` is ignored in it, so a small grid of links would open one screen
/// whichever tile was touched.

struct LinksEntry: TimelineEntry {
    let date: Date
    let configuration: LinksWidgetIntent
}

struct LinksProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> LinksEntry {
        LinksEntry(date: Date(), configuration: LinksWidgetIntent())
    }

    func snapshot(for configuration: LinksWidgetIntent, in context: Context) async -> LinksEntry {
        LinksEntry(date: Date(), configuration: configuration)
    }

    func timeline(for configuration: LinksWidgetIntent, in context: Context) async -> Timeline<LinksEntry> {
        Timeline(entries: [LinksEntry(date: Date(), configuration: configuration)], policy: .never)
    }
}

struct LinksWidgetEntryView: View {
    var entry: LinksProvider.Entry
    @Environment(\.colorScheme) var colorScheme
    @Environment(\.widgetFamily) var family

    private let columns = 6
    private let gap: CGFloat = 4

    private var capacity: Int { family == .systemLarge ? 36 : 18 }

    var body: some View {
        let palette = WidgetPalette.forScheme(colorScheme)
        let screens = entry.configuration.screens(capacity: capacity)
        let rows = stride(from: 0, to: screens.count, by: columns).map {
            Array(screens[$0..<min($0 + columns, screens.count)])
        }

        Grid(horizontalSpacing: gap, verticalSpacing: gap) {
            ForEach(rows.indices, id: \.self) { r in
                GridRow {
                    ForEach(0..<columns, id: \.self) { c in
                        if c < rows[r].count {
                            tile(rows[r][c], accented: r == 0 && c == 0, palette: palette)
                        } else {
                            Color.clear
                        }
                    }
                }
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    private func tile(_ screen: LinksWidgetScreen, accented: Bool, palette: WidgetPalette) -> some View {
        let showLabels = entry.configuration.showLabels
        // Ink on the dark theme's pale accent, white on the light theme's deep
        // one, the same pairing as `onAccent` in src/theme/index.ts.
        let onAccent: Color = colorScheme == .dark ? palette.onDone : .white
        return Link(destination: screen.url) {
            VStack(spacing: 3) {
                Image(systemName: screen.symbolName)
                    .font(.system(size: showLabels ? 16 : 22, weight: .medium))
                    .foregroundStyle(accented ? onAccent : palette.accent)
                if showLabels {
                    Text(screen.label)
                        .font(.system(size: 8.5, weight: .semibold))
                        .foregroundStyle(accented ? onAccent : palette.text)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: 64)
            .frame(maxHeight: .infinity)
            .background(RoundedRectangle(cornerRadius: 9).fill(accented ? palette.accent : palette.bg))
        }
        .accessibilityLabel(Text(screen.label))
    }
}

struct TodoLinksWidget: Widget {
    let kind: String = "TodoLinksWidget"

    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: kind, intent: LinksWidgetIntent.self, provider: LinksProvider()) { entry in
            LinksWidgetEntryView(entry: entry)
                .containerBackground(for: .widget) {
                    WidgetCardBackground()
                }
        }
        .configurationDisplayName("Links")
        .description("Buttons that open the screens you pick.")
        .supportedFamilies([.systemMedium, .systemLarge])
        .contentMarginsDisabled()
    }
}
