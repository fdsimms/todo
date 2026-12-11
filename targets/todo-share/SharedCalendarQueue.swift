import Foundation

// The extension's half of the hand-off for a calendar (.ics) file shared in from
// a download, Files, Mail or Messages: the file's bytes go into a folder in the
// App Group container, and the app reads and clears the folder on its next
// launch or foreground (drainSharedCalendarFiles in TodoWidgetBridgeModule.swift
// -> src/utils/sharedCalendarFiles.ts).
//
// Like the other queues, this saves and does nothing else. Reading the events
// and opening the event card are the app's job; nothing reaches the calendar
// until the person saves that card.
enum SharedCalendarQueue {
  // Must match the same literal in TodoWidgetBridgeModule.swift: a separate
  // Xcode target/compilation unit, so the string can't be shared directly.
  private static let directoryName = "shared_calendar_files"
  private static let appGroupID = "group.com.fdsimms.dundundun"
  // A calendar file is a few kilobytes; anything near this is not one, and an
  // extension has a hard memory cap.
  private static let maxBytes = 1_000_000
  private static let maxQueued = 10

  private static var directoryURL: URL? {
    FileManager.default
      .containerURL(forSecurityApplicationGroupIdentifier: appGroupID)?
      .appendingPathComponent("Library/Application Support", isDirectory: true)
      .appendingPathComponent(directoryName, isDirectory: true)
  }

  /// Saves `data` if it is a calendar file. Returns whether it is now queued.
  static func save(_ data: Data) -> Bool {
    guard data.count <= maxBytes, let directoryURL,
          let text = String(data: data, encoding: .utf8),
          text.range(of: "BEGIN:VCALENDAR", options: .caseInsensitive) != nil
    else { return false }
    try? FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)
    let fileURL = directoryURL.appendingPathComponent("\(UUID().uuidString).ics")
    guard (try? data.write(to: fileURL, options: .atomic)) != nil else { return false }
    prune(in: directoryURL)
    return true
  }

  /// Drops everything past the newest `maxQueued`, oldest first.
  private static func prune(in directoryURL: URL) {
    let keys: [URLResourceKey] = [.creationDateKey]
    guard let files = try? FileManager.default.contentsOfDirectory(
      at: directoryURL, includingPropertiesForKeys: keys
    ) else { return }
    let sorted = files.sorted { a, b in
      let da = (try? a.resourceValues(forKeys: Set(keys)).creationDate) ?? .distantPast
      let db = (try? b.resourceValues(forKeys: Set(keys)).creationDate) ?? .distantPast
      return da < db
    }
    if sorted.count > maxQueued {
      for url in sorted.prefix(sorted.count - maxQueued) {
        try? FileManager.default.removeItem(at: url)
      }
    }
  }
}
