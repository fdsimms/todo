import WidgetKit
import SwiftUI
import AppIntents

/// A grid of buttons, each opening one screen of the app. It shows nothing from
/// the snapshot, so there is no data to go stale and nothing to refresh: it is
/// redrawn only when its configuration changes.
///
/// **Medium and large only.** A small widget has one tap target (`widgetURL`)
/// and ignores `Link`, so a small grid would open one screen whichever tile was
/// touched. `Button(intent: OpenURLIntent(_:))` was tried there and the tiles
/// did not work on a device.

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

// ==== One tile ====

/// One link tile, shared by the Links widget and the Today and links widget.
///
/// A function returning a view rather than a `View` type, for the reason
/// `WidgetHeaderView` writes its `Link`s in place: WidgetKit's tap-region pass
/// can fail to see a `Link` nested in a separate view type.
///
/// **Tinted and clear Home Screens flatten colour to alpha**, so a tile drawn
/// as an opaque fill with a coloured glyph comes out as a white block with
/// nothing on it (the same failure `AddButtonShape` explains). In those modes
/// the tile is a translucent fill with `.primary` content, and the glyph is
/// accentable so the system tints it.
///
/// In full color a tile takes its area's section color, the one its part of the
/// app reads as, so a tile is found by color before its label is read.
@ViewBuilder
func linkTile(
    _ screen: LinksWidgetScreen,
    accented: Bool,
    showLabels: Bool,
    colorScheme: ColorScheme,
    renderingMode: WidgetRenderingMode
) -> some View {
    let palette = WidgetPalette.forScheme(colorScheme)
    let tones = screen.area.tones(for: colorScheme)
    let fullColor = renderingMode == .fullColor
    let ink: Color = fullColor ? (accented ? palette.onAccent : tones.ink) : .primary
    let fill: Color = fullColor
        ? (accented ? palette.accent : tones.tint)
        : Color.primary.opacity(accented ? 0.3 : 0.14)
    Link(destination: screen.url) {
        VStack(spacing: 1) {
            BeatIconShape(icon: screen.icon)
                .fill(ink)
                .frame(width: showLabels ? 22 : 29, height: showLabels ? 22 : 29)
                .widgetAccentable()
            if showLabels {
                Text(screen.label)
                    .font(.system(size: 8.5, weight: .semibold))
                    .foregroundStyle(ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: 64)
        .frame(maxHeight: .infinity)
        .background(RoundedRectangle(cornerRadius: 9).fill(fill))
    }
    .accessibilityLabel(Text(screen.label))
}

/// The grid itself: `columns` wide, as many rows as the screens need. A short
/// last row is padded, so every tile is the same width.
@ViewBuilder
func linksGrid(
    _ screens: [LinksWidgetScreen],
    columns: Int,
    showLabels: Bool,
    firstAccented: Bool,
    colorScheme: ColorScheme,
    renderingMode: WidgetRenderingMode
) -> some View {
    let rows = stride(from: 0, to: screens.count, by: columns).map {
        Array(screens[$0..<min($0 + columns, screens.count)])
    }
    Grid(horizontalSpacing: 4, verticalSpacing: 4) {
        ForEach(rows.indices, id: \.self) { r in
            GridRow {
                ForEach(0..<columns, id: \.self) { c in
                    if c < rows[r].count {
                        linkTile(
                            rows[r][c],
                            accented: firstAccented && r == 0 && c == 0,
                            showLabels: showLabels,
                            colorScheme: colorScheme,
                            renderingMode: renderingMode
                        )
                    } else {
                        Color.clear
                    }
                }
            }
        }
    }
}

struct LinksWidgetEntryView: View {
    var entry: LinksProvider.Entry
    @Environment(\.colorScheme) var colorScheme
    @Environment(\.widgetFamily) var family
    @Environment(\.widgetRenderingMode) var renderingMode

    private var capacity: Int { family == .systemLarge ? 36 : 18 }

    var body: some View {
        linksGrid(
            entry.configuration.screens(capacity: capacity),
            columns: 6,
            showLabels: entry.configuration.showLabels,
            firstAccented: true,
            colorScheme: colorScheme,
            renderingMode: renderingMode
        )
        .padding(10)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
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
