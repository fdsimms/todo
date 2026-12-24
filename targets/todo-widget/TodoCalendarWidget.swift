import WidgetKit
import SwiftUI
import UIKit
import EventKit

// The Calendar widget: today's (and on the large size, tomorrow's) events and
// tasks with a time, as the Calendar screen's agenda lists them
// (calendarAgenda.ts). Written to stand in for a calendar app's own widget.
//
// **The events come from EventKit when this process may read it**, so an event
// booked on a laptop shows without the app being opened. Which calendars, their
// colors, the occurrences hidden from Today, each logical day's bounds and the
// timed tasks only ever come from the snapshot (`buildWidgetCalendar` in
// widgetCalendar.ts), since only the app knows them. When EventKit refuses this
// process, the widget draws the app's own last read of each day instead, and
// both answer the same question.
//
// Written without a compiler. The EventKit calls are the ones expo-calendar's
// own CalendarModule.swift makes (`authorizationStatus(for:)`, `calendars(for:)`,
// `predicateForEvents(withStart:end:calendars:)`, `events(matching:)`), and
// `Color(uiColor:)` was checked against Apple's declaration (iOS 15).

// ==== The model ====

/// One line of the agenda: an event or a task with a time.
struct CalendarLine: Identifiable {
    enum Kind { case event, task }

    let id: String
    let kind: Kind
    let title: String
    let start: Date
    /// Nil for a task nothing gives a length to.
    let end: Date?
    let color: Color?
    /// A location, "Video call", or a task's category.
    let detail: String?
    /// An event with a video-call link; the medium card marks it with a camera glyph.
    var videoCall: Bool = false

    /// Over by `date`: its end has passed, or its start for a line with no length.
    func isOver(at date: Date) -> Bool { (end ?? start) <= date }
}

/// An all-day event, drawn as a chip above the lines.
struct CalendarAllDay: Identifiable {
    let id: String
    let title: String
    let color: Color?
}

struct CalendarDayModel {
    let key: String
    let start: Date
    let end: Date
    let allDay: [CalendarAllDay]
    let lines: [CalendarLine]
    let untimed: Int

    func remaining(at date: Date) -> [CalendarLine] { lines.filter { !$0.isOver(at: date) } }
}

struct CalendarEntry: TimelineEntry {
    let date: Date
    /// Today, then tomorrow; nil with a reason in `message`.
    let days: [CalendarDayModel]?
    let message: String?
}

// ==== Reading ====

private let videoHosts = [
    "zoom.us", "zoomgov.com", "meet.google.com", "teams.microsoft.com", "teams.live.com",
    "webex.com", "facetime.apple.com", "whereby.com", "gotomeeting.com", "bluejeans.com",
]

/// The same closed list of hosts `hasVideoCallLink` reads in calendarBusy.ts.
private func hasVideoCallLink(_ fields: [String?]) -> Bool {
    fields.contains { field in
        guard let text = field?.lowercased() else { return false }
        return videoHosts.contains { text.contains($0) }
    }
}

private func hexColor(_ raw: String?) -> Color? {
    guard var hex = raw?.trimmingCharacters(in: .whitespaces), !hex.isEmpty else { return nil }
    if hex.hasPrefix("#") { hex.removeFirst() }
    guard hex.count == 6 else { return nil }
    return Color(hex: hex)
}

/// What the agenda knows about one event, from either source.
private struct RawEvent {
    let id: String
    let title: String
    let start: Date
    let end: Date
    let allDay: Bool
    let calendarId: String
    let location: String?
    let videoCall: Bool
    /// EventKit's own color for the calendar, used when the app sent none.
    let fallbackColor: Color?
}

/// Every event over the two days, read here, or nil when this process may
/// not read the calendar (the app's copy is used instead).
private func readEventKit(calendarIds: [String], from: Date, to: Date) -> [RawEvent]? {
    guard EKEventStore.authorizationStatus(for: .event) == .fullAccess, !calendarIds.isEmpty else { return nil }
    let store = EKEventStore()
    let calendars = store.calendars(for: .event).filter { calendarIds.contains($0.calendarIdentifier) }
    // None of the app's calendars found: read nothing rather than every
    // calendar, which is what an empty list means to the predicate.
    guard !calendars.isEmpty else { return nil }
    let predicate = store.predicateForEvents(withStart: from, end: to, calendars: calendars)
    return store.events(matching: predicate).compactMap { event in
        guard event.status != .canceled,
              let start = event.startDate,
              let end = event.endDate else { return nil }
        var color: Color? = nil
        if let cgColor = event.calendar?.cgColor { color = Color(uiColor: UIColor(cgColor: cgColor)) }
        return RawEvent(
            id: event.calendarItemIdentifier,
            title: (event.title ?? "").trimmingCharacters(in: .whitespacesAndNewlines),
            start: start,
            end: end,
            allDay: event.isAllDay,
            calendarId: event.calendar?.calendarIdentifier ?? "",
            location: event.location?.trimmingCharacters(in: .whitespacesAndNewlines),
            videoCall: hasVideoCallLink([event.url?.absoluteString, event.notes, event.location]),
            fallbackColor: color
        )
    }
}

private func rawEvents(from day: WidgetCalendarDay) -> [RawEvent]? {
    guard let events = day.events else { return nil }
    return events.compactMap { e in
        guard let start = isoDate(e.start) else { return nil }
        return RawEvent(
            id: e.id,
            title: e.title,
            start: start,
            end: isoDate(e.end) ?? start,
            allDay: e.allDay,
            calendarId: e.calendarId,
            location: e.location,
            videoCall: e.videoCall,
            fallbackColor: nil
        )
    }
}

/// The local calendar date an all-day event's instant names. The app has seen
/// EventKit give these as UTC midnight of the date whatever the device's zone
/// (`allDayRangeMs` in calendarBusy.ts, #1725), so an instant that is exactly
/// midnight in UTC is read as a UTC date; anything else is read as local.
private func allDayDate(_ instant: Date) -> (date: Date, atMidnight: Bool) {
    var utc = Calendar(identifier: .gregorian)
    utc.timeZone = TimeZone(identifier: "UTC") ?? .current
    let u = utc.dateComponents([.year, .month, .day, .hour, .minute, .second], from: instant)
    if u.hour == 0 && u.minute == 0 && u.second == 0 {
        var local = DateComponents()
        local.year = u.year
        local.month = u.month
        local.day = u.day
        return (Calendar.current.date(from: local) ?? instant, true)
    }
    let start = Calendar.current.startOfDay(for: instant)
    return (start, start == instant)
}

/// Whether an EventKit event is on a logical day. An all-day event is on a
/// date rather than at a time, so it is compared by date (its first day up to
/// the day its end falls before), never against the reset-time bounds, which
/// would put it on the day before too.
private func isOnDay(_ event: RawEvent, day: WidgetCalendarDay, start: Date, end: Date) -> Bool {
    if event.allDay {
        guard let date = dayKeyDate(day.key) else { return false }
        let first = allDayDate(event.start).date
        let last = allDayDate(event.end)
        // An end at midnight is exclusive; one later in the day (23:59:59, the
        // other way EventKit writes it) still covers that day.
        let endExclusive = last.atMidnight
            ? last.date
            : (Calendar.current.date(byAdding: .day, value: 1, to: last.date) ?? last.date)
        return first <= date && date < max(endExclusive, Calendar.current.date(byAdding: .day, value: 1, to: first) ?? endExclusive)
    }
    if event.end <= event.start { return event.start >= start && event.start < end }
    return event.start < end && event.end > start
}

/// A port of `mergeDuplicateEvents` (mergeCalendarEvents.ts): one event
/// carried by several calendars is drawn once. Keep the two in step.
private let mergeStartToleranceSeconds: TimeInterval = 10 * 60
private let mergeMinContainedTitleLength = 3

private func normalizedEventTitle(_ title: String) -> String {
    let stripped = title.decomposedStringWithCompatibilityMapping.unicodeScalars
        .filter { $0.properties.generalCategory != .nonspacingMark }
    var out = ""
    var gap = false
    for scalar in String(String.UnicodeScalarView(stripped)).lowercased().unicodeScalars {
        if CharacterSet.letters.contains(scalar) || CharacterSet.decimalDigits.contains(scalar) {
            if gap && !out.isEmpty { out.append(" ") }
            gap = false
            out.unicodeScalars.append(scalar)
        } else {
            gap = true
        }
    }
    return out
}

private func titlesOverlap(_ a: String, _ b: String) -> Bool {
    if a.isEmpty || b.isEmpty { return false }
    if a == b { return true }
    let (short, long) = a.count <= b.count ? (a, b) : (b, a)
    if short.count < mergeMinContainedTitleLength { return false }
    return " \(long) ".contains(" \(short) ")
}

private func isSameEvent(_ a: RawEvent, _ b: RawEvent, _ titleA: String, _ titleB: String) -> Bool {
    if a.calendarId == b.calendarId { return false }
    if abs(a.start.timeIntervalSince(b.start)) > mergeStartToleranceSeconds { return false }
    if max(a.start, b.start) > min(a.end, b.end) { return false }
    return titlesOverlap(titleA, titleB)
}

/// One event per group, the group's longest copy (then the longer title, then
/// the smaller id), in the order each group's first copy appeared.
private func mergingDuplicates(_ events: [RawEvent]) -> [RawEvent] {
    let titles = events.map { normalizedEventTitle($0.title) }
    var parent = Array(events.indices)
    func find(_ i: Int) -> Int {
        var root = i
        while parent[root] != root { root = parent[root] }
        var node = i
        while parent[node] != root { let next = parent[node]; parent[node] = root; node = next }
        return root
    }
    for i in events.indices where !events[i].allDay {
        for j in events.indices where j > i && !events[j].allDay {
            if isSameEvent(events[i], events[j], titles[i], titles[j]) { parent[find(j)] = find(i) }
        }
    }
    var groups: [Int: [RawEvent]] = [:]
    var order: [Int] = []
    for i in events.indices {
        let root = find(i)
        if groups[root] == nil { order.append(root) }
        groups[root, default: []].append(events[i])
    }
    return order.compactMap { root in
        groups[root]?.min { a, b in
            let la = a.end.timeIntervalSince(a.start)
            let lb = b.end.timeIntervalSince(b.start)
            if la != lb { return la > lb }
            if a.title.count != b.title.count { return a.title.count > b.title.count }
            return a.id < b.id
        }
    }
}

/// A snapshot day with its bounds parsed.
private struct DayBounds {
    let day: WidgetCalendarDay
    let start: Date
    let end: Date
}

/// Builds the days, today first. Empty when the snapshot gave none to build from.
func buildCalendarDays(_ calendar: WidgetCalendar) -> [CalendarDayModel] {
    let bounds: [DayBounds] = calendar.days.compactMap { day in
        guard let start = isoDate(day.start), let end = isoDate(day.end) else { return nil }
        return DayBounds(day: day, start: start, end: end)
    }
    guard let first = bounds.first, let last = bounds.last else { return [] }
    let live = readEventKit(calendarIds: calendar.calendarIds, from: first.start, to: last.end)
    let hidden: [(String, Date)] = calendar.hidden.compactMap { h in
        isoDate(h.start).map { (h.id, $0) }
    }
    let isHidden: (RawEvent) -> Bool = { event in
        hidden.contains { $0.0 == event.id && abs($0.1.timeIntervalSince(event.start)) < 1 }
    }
    let colorFor: (RawEvent) -> Color? = { event in
        hexColor(calendar.colors[event.calendarId]) ?? event.fallbackColor
    }

    return bounds.map { bound in
        let day = bound.day
        let start = bound.start
        let end = bound.end
        let blockIds = Set(day.tasks.compactMap(\.blockEventId))
        let read: [RawEvent] = live.map { all in all.filter { isOnDay($0, day: day, start: start, end: end) } }
            ?? rawEvents(from: day)
            ?? []
        let standing = read.filter { !isHidden($0) && !blockIds.contains($0.id) }
        let events = calendar.mergeDuplicates ? mergingDuplicates(standing) : standing
        // A timed event running right through the day (a shift from Tuesday 6 PM
        // to Thursday 6 PM, on Wednesday) has no time to show for that day, so it
        // is drawn as an all-day pill, the way Google Calendar draws it.
        let coversDay: (RawEvent) -> Bool = { $0.allDay || ($0.start <= start && $0.end >= end) }
        let allDay = events.filter(coversDay).map {
            CalendarAllDay(id: "\($0.id)|\($0.start.timeIntervalSince1970)", title: $0.title, color: colorFor($0))
        }
        // A task blocked out on the calendar is drawn once, as the task (the
        // same call buildDayTimeline makes), so its event was left out above.
        // A finished task is left off: the widget is for what's still ahead,
        // and a struck-through line only took a row from one that isn't done.
        // Its block stays hidden through blockIds, so it doesn't come back as
        // a plain event.
        let taskLines: [CalendarLine] = day.tasks.filter { !$0.completed }.compactMap { task in
            guard let taskStart = isoDate(task.start) else { return nil }
            return CalendarLine(
                id: "task:\(task.id)",
                kind: .task,
                title: task.title,
                start: taskStart,
                end: task.end.flatMap(isoDate),
                color: nil,
                detail: task.category
            )
        }
        let eventLines: [CalendarLine] = events.filter { !coversDay($0) }.map { event in
            let detail = event.videoCall ? "Video call" : (event.location?.isEmpty == false ? event.location : nil)
            return CalendarLine(
                id: "event:\(event.id)|\(event.start.timeIntervalSince1970)",
                kind: .event,
                title: event.title.isEmpty ? "Event" : event.title,
                start: event.start,
                end: event.end > event.start ? event.end : nil,
                color: colorFor(event),
                detail: detail,
                videoCall: event.videoCall
            )
        }
        let lines = (eventLines + taskLines).sorted {
            if $0.start != $1.start { return $0.start < $1.start }
            return ($0.end ?? $0.start) < ($1.end ?? $1.start)
        }
        return CalendarDayModel(key: day.key, start: start, end: end, allDay: allDay, lines: lines, untimed: day.untimed)
    }
}

// ==== The gallery's sample ====

/**
 * What the widget gallery and a placeholder draw: a made-up today and
 * tomorrow, the Calendar widget's counterpart of `gallerySampleResult`. Built
 * as days directly rather than as a snapshot, since this widget reads EventKit
 * itself and a preview reading it would put somebody's real meetings in the
 * gallery. Times count from now, so the sample never looks like a day that's over.
 */
func gallerySampleCalendarDays(now: Date = Date()) -> [CalendarDayModel] {
    let calendar = Calendar.current
    let todayStart = calendar.startOfDay(for: now)
    let tomorrowStart = calendar.date(byAdding: .day, value: 1, to: todayStart) ?? todayStart
    let dayAfter = calendar.date(byAdding: .day, value: 1, to: tomorrowStart) ?? tomorrowStart
    let blue = Color(hex: "039BE5")
    let green = Color(hex: "33B679")
    let purple = Color(hex: "8E24AA")
    func key(_ date: Date) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 1970, c.month ?? 1, c.day ?? 1)
    }
    func line(_ id: String, _ title: String, start: Date, minutes: Int?, color: Color?, detail: String?, task: Bool = false, video: Bool = false) -> CalendarLine {
        CalendarLine(
            id: id,
            kind: task ? .task : .event,
            title: title,
            start: start,
            end: minutes.map { start.addingTimeInterval(TimeInterval($0 * 60)) },
            color: color,
            detail: detail,
            videoCall: video
        )
    }
    let soon = now.addingTimeInterval(30 * 60)
    let today = CalendarDayModel(
        key: key(todayStart),
        start: todayStart,
        end: tomorrowStart,
        allDay: [],
        lines: [
            line("s1", "Design review", start: soon, minutes: 60, color: blue, detail: "Video call", video: true),
            line("s2", "Call Mom", start: soon.addingTimeInterval(2 * 3600), minutes: nil, color: nil, detail: "Family", task: true),
            line("s3", "Climbing", start: soon.addingTimeInterval(3.5 * 3600), minutes: 90, color: green, detail: "Brooklyn Boulders"),
        ],
        untimed: 4
    )
    let tomorrow = CalendarDayModel(
        key: key(tomorrowStart),
        start: tomorrowStart,
        end: dayAfter,
        allDay: [CalendarAllDay(id: "s4", title: "Sam’s birthday", color: purple)],
        lines: [
            line("s5", "1:1 with Priya", start: tomorrowStart.addingTimeInterval(10 * 3600), minutes: 60, color: blue, detail: "Video call", video: true),
            line("s6", "Dinner at Lilia", start: tomorrowStart.addingTimeInterval(19.5 * 3600), minutes: 120, color: green, detail: "567 Union Ave"),
        ],
        untimed: 2
    )
    return [today, tomorrow]
}

// ==== The timeline ====

private let maxCalendarEntries = 40

struct CalendarProvider: TimelineProvider {
    func placeholder(in context: Context) -> CalendarEntry {
        CalendarEntry(date: Date(), days: gallerySampleCalendarDays(), message: nil)
    }

    func getSnapshot(in context: Context, completion: @escaping (CalendarEntry) -> Void) {
        let now = Date()
        completion(context.isPreview
            ? CalendarEntry(date: now, days: gallerySampleCalendarDays(now: now), message: nil)
            : entry(at: now))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<CalendarEntry>) -> Void) {
        let now = Date()
        let first = entry(at: now)
        guard let days = first.days else {
            let next = Calendar.current.date(byAdding: .hour, value: 1, to: now) ?? now
            completion(Timeline(entries: [first], policy: .after(next)))
            return
        }
        // A new entry wherever the list changes on its own: a line ending (it
        // drops off) and the day turning over. The days are built once, so
        // every entry draws from the same read.
        var dates = Set<Date>()
        for day in days {
            for line in day.lines { dates.insert(line.end ?? line.start) }
        }
        if days.count > 1 { dates.insert(days[1].start) }
        let later = dates.filter { $0 > now }.sorted().prefix(maxCalendarEntries - 1)
        let entries = [first] + later.map { CalendarEntry(date: $0, days: days, message: nil) }
        // Read again within half an hour, so an event booked elsewhere shows up
        // without the app. The app also reloads every widget whenever its own
        // calendar read changes.
        // Never sooner than a quarter of an hour: a snapshot whose days have
        // all ended would otherwise ask for a reload that is already due.
        let refresh = Calendar.current.date(byAdding: .minute, value: 30, to: now) ?? now
        let floor = Calendar.current.date(byAdding: .minute, value: 15, to: now) ?? now
        let lastEnd = days.last?.end ?? refresh
        completion(Timeline(entries: entries, policy: .after(max(floor, min(refresh, lastEnd)))))
    }

    private func entry(at date: Date) -> CalendarEntry {
        switch loadWidgetSnapshot() {
        case .noAppGroupAccess:
            return CalendarEntry(date: date, days: nil, message: "Can’t access shared data (App Group)")
        case .noSnapshotYet:
            return CalendarEntry(date: date, days: nil, message: "Open the app to get started")
        case .decodeFailed:
            return CalendarEntry(date: date, days: nil, message: "Couldn’t read calendar data")
        case .success(let snapshot):
            guard let calendar = snapshot.calendar else {
                return CalendarEntry(date: date, days: nil, message: "Turn on Read my calendar in the app’s Calendar settings")
            }
            let days = buildCalendarDays(calendar)
            if days.isEmpty { return CalendarEntry(date: date, days: nil, message: "Open the app to see today") }
            return CalendarEntry(date: date, days: days, message: nil)
        }
    }
}

// ==== The views ====

private func timeText(_ date: Date) -> String {
    date.formatted(date: .omitted, time: .shortened)
}

/// "3:00 – 4:00 PM", or just the start for a line with no length.
private func spanText(_ line: CalendarLine) -> String {
    guard let end = line.end else { return timeText(line.start) }
    return "\(timeText(line.start)) – \(timeText(end))"
}

struct CalendarWidgetEntryView: View {
    var entry: CalendarProvider.Entry
    @Environment(\.colorScheme) var colorScheme
    @Environment(\.widgetFamily) var family

    var body: some View {
        let palette = WidgetPalette.forScheme(colorScheme)
        // The days still running at this entry's moment: an entry past
        // midnight (the reset time) draws tomorrow as today, and a snapshot
        // the app hasn't refreshed in days asks to be opened.
        let days = (entry.days ?? []).filter { $0.end > entry.date }
        return Group {
            if family == .accessoryInline || family == .accessoryCircular || family == .accessoryRectangular {
                accessory(days: days)
            } else if let today = days.first {
                switch family {
                case .systemSmall: small(today: today, tomorrow: days.dropFirst().first, palette: palette)
                case .systemLarge: large(today: today, tomorrow: days.dropFirst().first, palette: palette)
                default: medium(today: today, tomorrow: days.dropFirst().first, palette: palette)
                }
            } else {
                WidgetEmptyState(palette: palette, message: entry.message ?? "Open the app to see today")
                    .padding(WidgetLayout.horizontalPadding)
            }
        }
        .widgetURL(calendarURL(dayKey: days.first?.key))
    }

    // ---- the Lock Screen: what's next, in the system's own single tone ----

    /// The next line still to come: today's first not yet over, else tomorrow's first.
    private func nextLine(_ days: [CalendarDayModel]) -> (line: CalendarLine, tomorrow: Bool)? {
        if let today = days.first, let line = today.remaining(at: entry.date).first { return (line, false) }
        if days.count > 1, let line = days[1].lines.first { return (line, true) }
        return nil
    }

    /// No colours: the Lock Screen draws accessories as one vibrant layer, so
    /// `.primary` and `.secondary` are all it reads (see AccessoryRing).
    @ViewBuilder
    private func accessory(days: [CalendarDayModel]) -> some View {
        let next = nextLine(days)
        switch family {
        case .accessoryInline:
            if let next {
                Text("\(next.tomorrow ? "Tomorrow " : "")\(timeText(next.line.start)) \(next.line.title)")
            } else {
                Text(entry.message == nil ? "Nothing else today" : "Calendar")
            }
        case .accessoryCircular:
            let date = days.first.flatMap { dayKeyDate($0.key) } ?? entry.date
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: -1) {
                    Text(date.formatted(.dateTime.weekday(.abbreviated)).uppercased())
                        .font(.system(size: 9, weight: .semibold))
                        .foregroundStyle(.secondary)
                    Text(date.formatted(.dateTime.day()))
                        .font(.system(size: 20, weight: .semibold))
                }
            }
        default:
            VStack(alignment: .leading, spacing: 1) {
                if let next {
                    Text(next.line.title)
                        .font(.headline)
                        .lineLimit(1)
                    Text("\(next.tomorrow ? "Tomorrow, " : "")\(spanText(next.line))")
                        .font(.caption)
                        .lineLimit(1)
                    if let detail = next.line.detail, !detail.isEmpty {
                        Text(detail)
                            .font(.caption)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                } else {
                    Text("Calendar")
                        .font(.headline)
                    Text(entry.message ?? "Nothing else today")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        }
    }

    // ---- small: the date and what's next, as cards ----

    private func small(today: CalendarDayModel, tomorrow: CalendarDayModel?, palette: WidgetPalette) -> some View {
        let remaining = today.remaining(at: entry.date)
        let shown = Array(remaining.prefix(2))
        return VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 5) {
                Text(abbreviatedWeekday(today).uppercased())
                    .font(.system(size: 12, weight: .bold))
                    .foregroundColor(palette.accent)
                Text((dayKeyDate(today.key) ?? entry.date).formatted(.dateTime.day()))
                    .font(.system(size: 22, weight: .light))
                    .foregroundColor(palette.text)
                Spacer(minLength: 2)
                if remaining.count > shown.count {
                    Text("+\(remaining.count - shown.count) more")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundColor(palette.textTertiary)
                }
            }
            if shown.isEmpty {
                nothingLeft(today: today, tomorrow: tomorrow, palette: palette)
                    .padding(.top, 6)
            } else {
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(shown) { line in
                        cardLink(line, day: today, palette: palette, showsVideo: false)
                    }
                }
                .padding(.top, 6)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, WidgetLayout.horizontalPadding)
        .padding(.vertical, WidgetLayout.topPadding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    // ---- medium: the date beside today's events as cards ----

    private func medium(today: CalendarDayModel, tomorrow: CalendarDayModel?, palette: WidgetPalette) -> some View {
        let remaining = today.remaining(at: entry.date)
        // The first all-day event is a pill and takes a row, so one fewer card fits under it.
        let pill = today.allDay.first
        let shown = Array(remaining.prefix(pill == nil ? 3 : 2))
        let hidden = (remaining.count - shown.count) + max(0, today.allDay.count - 1)
        return HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 0) {
                dateHeading(today, palette: palette, abbreviated: true)
                Spacer(minLength: 0)
            }
            .frame(width: 62, alignment: .leading)
            VStack(alignment: .leading, spacing: 5) {
                if shown.isEmpty {
                    // Nothing left today: an all-day pill still heads the column,
                    // and tomorrow follows it, as a calendar app's widget does.
                    if let pill { allDayPill(pill, palette: palette) }
                    nothingLeft(today: today, tomorrow: tomorrow, palette: palette, expanded: true, hasPill: pill != nil)
                } else {
                    if let pill { allDayPill(pill, palette: palette) }
                    ForEach(shown) { line in
                        cardLink(line, day: today, palette: palette)
                    }
                    // Room left under today's cards: start tomorrow's list there.
                    if hidden == 0, let tomorrow {
                        let used = (pill == nil ? 0 : 29) + CGFloat(shown.count) * 43
                        tomorrowPreview(tomorrow, freeHeight: 120 - used, palette: palette)
                    }
                }
                Spacer(minLength: 0)
                bottomRow(today: today, hiddenCount: shown.isEmpty ? 0 : hidden, showsUntimed: !shown.isEmpty, palette: palette)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, WidgetLayout.horizontalPadding)
        .padding(.vertical, WidgetLayout.topPadding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    // ---- large: today, then tomorrow ----

    private func large(today: CalendarDayModel, tomorrow: CalendarDayModel?, palette: WidgetPalette) -> some View {
        let remaining = today.remaining(at: entry.date)
        let todayPills = Array(today.allDay.prefix(2))
        let tomorrowPills = Array((tomorrow?.allDay ?? []).prefix(2))
        // A large widget holds about five cards; each pill costs one. Tomorrow
        // keeps up to two of them, today takes the rest.
        let budget = max(2, 5 - todayPills.count - tomorrowPills.count)
        let tomorrowLines = tomorrow?.lines ?? []
        let todayShown = Array(remaining.prefix(max(1, budget - min(tomorrowLines.count, 2))))
        let tomorrowShown = Array(tomorrowLines.prefix(max(0, budget - todayShown.count)))
        return VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(weekday(today).uppercased())
                    .font(.system(size: 13, weight: .bold))
                    .foregroundColor(palette.accent)
                Text(monthDay(today))
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(palette.textSecondary)
                Spacer(minLength: 4)
                if today.untimed > 0 {
                    Link(destination: openAppURL) {
                        Text(today.untimed == 1 ? "1 task" : "\(today.untimed) tasks")
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundColor(palette.accent)
                    }
                }
                addButton(palette: palette)
            }
            VStack(alignment: .leading, spacing: 5) {
                ForEach(todayPills) { allDayPill($0, palette: palette) }
                if todayShown.isEmpty {
                    if today.lines.isEmpty {
                        Text("Nothing scheduled today")
                            .font(.system(size: 13))
                            .foregroundColor(palette.textTertiary)
                    }
                } else {
                    ForEach(todayShown) { line in
                        cardLink(line, day: today, palette: palette)
                    }
                }
            }
            .padding(.top, 8)
            if let tomorrow {
                Link(destination: calendarURL(dayKey: tomorrow.key)) {
                    Text("TOMORROW")
                        .font(.system(size: 11, weight: .bold))
                        .tracking(0.5)
                        .foregroundColor(palette.textTertiary)
                }
                .padding(.top, 10)
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(tomorrowPills) { allDayPill($0, palette: palette) }
                    if tomorrowShown.isEmpty && tomorrowPills.isEmpty {
                        Text("Nothing scheduled")
                            .font(.system(size: 13))
                            .foregroundColor(palette.textTertiary)
                    }
                    ForEach(tomorrowShown) { line in
                        cardLink(line, day: tomorrow, palette: palette)
                    }
                }
                .padding(.top, 6)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, WidgetLayout.horizontalPadding)
        .padding(.vertical, WidgetLayout.topPadding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    // ---- pieces ----

    /// The plus that opens the add-event sheet (`addEventURL`, QuickEventSheet),
    /// drawn like the Today widget's add button. Written inline for the reason `cardLink` is (see WidgetHeaderView).
    private func addButton(palette: WidgetPalette) -> some View {
        Link(destination: addEventURL) {
            // See AddButtonShape: the plus is a hole, not a white glyph.
            AddButtonShape()
                .fill(palette.accent, style: FillStyle(eoFill: true))
                .frame(width: WidgetLayout.headerHeight, height: WidgetLayout.headerHeight)
                .contentShape(Circle())
        }
        .widgetAccentable()
        .accessibilityLabel("Add event")
    }

    private func weekday(_ day: CalendarDayModel) -> String {
        (dayKeyDate(day.key) ?? entry.date).formatted(.dateTime.weekday(.wide))
    }

    private func abbreviatedWeekday(_ day: CalendarDayModel) -> String {
        (dayKeyDate(day.key) ?? entry.date).formatted(.dateTime.weekday(.abbreviated))
    }

    private func monthDay(_ day: CalendarDayModel) -> String {
        (dayKeyDate(day.key) ?? entry.date).formatted(.dateTime.month(.wide).day())
    }

    private func dateHeading(_ day: CalendarDayModel, palette: WidgetPalette, abbreviated: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text((abbreviated ? abbreviatedWeekday(day) : weekday(day)).uppercased())
                .font(.system(size: 12, weight: .bold))
                .foregroundColor(palette.accent)
            Text((dayKeyDate(day.key) ?? entry.date).formatted(.dateTime.day()))
                .font(.system(size: 30, weight: .light))
                .foregroundColor(palette.text)
        }
    }

    /// Today has nothing left: say so, and what tomorrow holds. The small size
    /// has room for only tomorrow's first line; the medium (`expanded`) lists the
    /// next few, with the first all-day event as a chip above them.
    @ViewBuilder
    private func nothingLeft(today: CalendarDayModel, tomorrow: CalendarDayModel?, palette: WidgetPalette, expanded: Bool = false, hasPill: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            // On the medium, the TOMORROW list below says there is nothing more today,
            // so the line only appears when there is no tomorrow list to follow it.
            if !expanded || (tomorrow?.lines.isEmpty ?? true) && (tomorrow?.allDay.isEmpty ?? true) {
                Text(today.lines.isEmpty ? "Nothing scheduled today" : "Nothing else today")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundColor(palette.textSecondary)
            }
            if expanded, let tomorrow, !(tomorrow.lines.isEmpty && tomorrow.allDay.isEmpty) {
                // The chip takes a row of its own, so one fewer line fits beside it.
                let rowCap = (tomorrow.allDay.isEmpty ? 3 : 2) - (hasPill ? 1 : 0)
                let shown = Array(tomorrow.lines.prefix(rowCap))
                let more = (tomorrow.lines.count - shown.count) + max(0, tomorrow.allDay.count - 1)
                HStack {
                    Link(destination: calendarURL(dayKey: tomorrow.key)) {
                        Text("TOMORROW")
                            .font(.system(size: 11, weight: .bold))
                            .tracking(0.5)
                            .foregroundColor(palette.textTertiary)
                    }
                    Spacer(minLength: 4)
                    if more > 0 {
                        Text("+\(more) more")
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundColor(palette.textTertiary)
                    }
                }
                .padding(.top, 3)
                allDayChips(tomorrow.allDay, palette: palette, limit: 1)
                ForEach(shown) { line in
                    lineLink(line, day: tomorrow, palette: palette)
                }
            } else if let next = tomorrow?.lines.first {
                Text("Tomorrow: \(next.title) at \(timeText(next.start))")
                    .font(.system(size: 11.5))
                    .foregroundColor(palette.textTertiary)
                    .lineLimit(2)
            }
        }
    }

    /// What fits of tomorrow under today's cards on the medium: a TOMORROW label, a
    /// chip for its first all-day event, then one-row lines. Nothing when there is
    /// no room for the label and a row, or tomorrow is empty. `freeHeight` is the
    /// column's height not yet taken by today (a card is about 43pt with its gap).
    @ViewBuilder
    private func tomorrowPreview(_ tomorrow: CalendarDayModel, freeHeight: CGFloat, palette: WidgetPalette) -> some View {
        // The label and its gap take 19pt, each row (a line or the chip) 21pt.
        let rows = Int((freeHeight - 5 - 19) / 21)
        let chipRows = tomorrow.allDay.isEmpty ? 0 : 1
        if rows > chipRows, !(tomorrow.lines.isEmpty && tomorrow.allDay.isEmpty) {
            let shown = Array(tomorrow.lines.prefix(rows - chipRows))
            let more = (tomorrow.lines.count - shown.count) + max(0, tomorrow.allDay.count - 1)
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Link(destination: calendarURL(dayKey: tomorrow.key)) {
                        Text("TOMORROW")
                            .font(.system(size: 11, weight: .bold))
                            .tracking(0.5)
                            .foregroundColor(palette.textTertiary)
                    }
                    Spacer(minLength: 4)
                    if more > 0 {
                        Text("+\(more) more")
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundColor(palette.textTertiary)
                    }
                }
                allDayChips(tomorrow.allDay, palette: palette, limit: 1)
                ForEach(shown) { line in
                    lineLink(line, day: tomorrow, palette: palette)
                }
            }
            .padding(.top, 3)
        }
    }

    /// The medium's bottom row: what didn't fit, else the day's task count, at the left under the
    /// cards, and the add button at the right. The row is as tall as the text, so the 22pt
    /// button overhangs into the gap above and the padding below instead of pushing the cards up.
    private func bottomRow(today: CalendarDayModel, hiddenCount: Int, showsUntimed: Bool, palette: WidgetPalette) -> some View {
        HStack(alignment: .center, spacing: 6) {
            if hiddenCount > 0 {
                Text("+\(hiddenCount) more")
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundColor(palette.textTertiary)
            } else if showsUntimed && today.untimed > 0 {
                Link(destination: openAppURL) {
                    Text(today.untimed == 1 ? "1 task" : "\(today.untimed) tasks")
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundColor(palette.accent)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 4)
            addButton(palette: palette)
        }
        .frame(height: 14)
    }

    /// The first all-day event: a full-width gray pill with its calendar's dot.
    private func allDayPill(_ item: CalendarAllDay, palette: WidgetPalette) -> some View {
        HStack(spacing: 6) {
            Circle()
                .fill(item.color ?? palette.accent)
                .frame(width: 8, height: 8)
            Text(item.title.isEmpty ? "Event" : item.title)
                .font(.system(size: 12, weight: .semibold))
                .foregroundColor(palette.text)
                .lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 9)
        .frame(height: 24)
        .background(Capsule().fill(palette.text.opacity(0.12)))
    }

    @ViewBuilder
    private func allDayChips(_ items: [CalendarAllDay], palette: WidgetPalette, limit: Int = 3) -> some View {
        if !items.isEmpty {
            HStack(spacing: 6) {
                ForEach(items.prefix(limit)) { item in
                    HStack(spacing: 5) {
                        Circle()
                            .fill(item.color ?? palette.accent)
                            .frame(width: 7, height: 7)
                        Text(item.title.isEmpty ? "Event" : item.title)
                            .font(.system(size: 11.5, weight: .semibold))
                            .foregroundColor(palette.text)
                            .lineLimit(1)
                    }
                    .padding(.horizontal, 7)
                    .padding(.vertical, 3)
                    .background(
                        RoundedRectangle(cornerRadius: 6)
                            .fill((item.color ?? palette.accent).opacity(0.2))
                    )
                }
            }
        }
    }

    /// A card opens the calendar on its day, whether it is an event or a task.
    /// Inline rather than wrapped in a helper view: the shared header does the
    /// same, for WidgetKit's tap regions (see WidgetHeaderView).
    private func cardLink(_ line: CalendarLine, day: CalendarDayModel, palette: WidgetPalette, showsVideo: Bool = true) -> some View {
        return Link(destination: calendarURL(dayKey: day.key)) {
            CalendarCardView(line: line, palette: palette, showsVideo: showsVideo)
        }
    }

    /// The one-row line under "Nothing else today", opening the same place a card does.
    private func lineLink(_ line: CalendarLine, day: CalendarDayModel, palette: WidgetPalette) -> some View {
        return Link(destination: calendarURL(dayKey: day.key)) {
            CalendarLineView(line: line, palette: palette)
        }
    }
}

/// The one-row look at tomorrow, shown when today has nothing left: time, a
/// bar in the event's color (an empty box for a task) and the title.
struct CalendarLineView: View {
    let line: CalendarLine
    let palette: WidgetPalette

    var body: some View {
        HStack(alignment: .center, spacing: 6) {
            Text(timeText(line.start))
                .font(.system(size: 11.5, weight: .semibold))
                .monospacedDigit()
                .foregroundColor(palette.textSecondary)
                .frame(width: 54, alignment: .trailing)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            if line.kind == .task {
                RoundedRectangle(cornerRadius: 3.5)
                    .strokeBorder(palette.textTertiary, lineWidth: 1.6)
                    .frame(width: 12, height: 12)
            } else {
                RoundedRectangle(cornerRadius: 2)
                    .fill(line.color ?? palette.accent)
                    .frame(width: 3.5, height: 15)
            }
            Text(line.title)
                .font(.system(size: 13, weight: line.kind == .event ? .semibold : .medium))
                .foregroundColor(palette.text)
                .lineLimit(1)
        }
    }
}

/// One line of the widget, as a rounded card like a calendar app's: an
/// event is filled and outlined in its calendar's color, a task is a neutral
/// card with its empty box. A video-call event carries a camera glyph.
struct CalendarCardView: View {
    let line: CalendarLine
    let palette: WidgetPalette
    /// The small size has no room for the camera glyph beside a title.
    var showsVideo: Bool = true

    var body: some View {
        let tint = line.kind == .event ? (line.color ?? palette.accent) : nil
        HStack(spacing: 6) {
            if line.kind == .task {
                RoundedRectangle(cornerRadius: 3.5)
                    .strokeBorder(palette.textTertiary, lineWidth: 1.6)
                    .frame(width: 12, height: 12)
            }
            VStack(alignment: .leading, spacing: 0) {
                Text(line.title)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundColor(palette.text)
                    .lineLimit(1)
                HStack(spacing: 8) {
                    ForEach(facts, id: \.self) { Text($0) }
                }
                .font(.system(size: 11.5))
                .foregroundColor(palette.textSecondary)
                .lineLimit(1)
                .minimumScaleFactor(0.85)
            }
            Spacer(minLength: 0)
            if line.videoCall && showsVideo {
                Image(systemName: "video.fill")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundColor(palette.text)
                    .frame(width: 22, height: 22)
                    .background(Circle().fill(palette.text.opacity(0.14)))
            }
        }
        .padding(.horizontal, 9)
        .padding(.vertical, 4)
        .background(
            RoundedRectangle(cornerRadius: 9)
                .fill((tint ?? palette.text).opacity(tint == nil ? 0.06 : 0.22))
        )
        .overlay(
            RoundedRectangle(cornerRadius: 9)
                .strokeBorder(tint ?? palette.separator, lineWidth: 1.5)
        )
    }

    /// "1 – 2 PM", then the location or a task's category. A video call is the glyph, or "Video call" where there is no room for it.
    private var facts: [String] {
        let detail = line.videoCall && showsVideo ? nil : line.detail
        return [spanText(line), detail].compactMap { $0 }.filter { !$0.isEmpty }
    }
}

struct TodoCalendarWidget: Widget {
    let kind: String = "TodoCalendarWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: CalendarProvider()) { entry in
            CalendarWidgetEntryView(entry: entry)
                .containerBackground(for: .widget) {
                    WidgetCardBackground()
                }
        }
        .configurationDisplayName("Calendar")
        .description("Your events and tasks with a time, today and next.")
        .supportedFamilies([
            .systemSmall, .systemMedium, .systemLarge,
            .accessoryRectangular, .accessoryInline, .accessoryCircular,
        ])
        .contentMarginsDisabled()
    }
}
