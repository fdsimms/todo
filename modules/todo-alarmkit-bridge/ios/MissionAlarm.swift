import AppIntents
import Foundation
import SwiftUI
#if canImport(ActivityKit)
import ActivityKit
#endif
#if canImport(AlarmKit)
import AlarmKit
#endif

// The native half of an alarm with a mission (src/utils/missions.ts has the
// whole design). Nothing in AlarmKit tells the app an alarm went off, and the
// two things that do run code (Stop's intent, the mission button's) can't be
// relied on: a custom sound plays once and leaves the alert up and silent, so
// nobody presses anything, and a tap or swipe that dismisses the alert on an
// unlocked phone ends it without running Stop's intent. So the rings that
// keep a mission alarm coming back are scheduled ahead of time, a ladder of
// one-off rings `MissionLoop.rungSpacingSeconds` apart:
//
// - Before the alarm rings, `armBackups` lays a ladder after its next ring
//   (`ArmedBackups`). It needs nothing to run once the alarm goes off.
// - Stop, the mission button and the counter's pushes (`rearm`) replace the
//   ladder with one starting a few seconds out, and stop every ring of it
//   still up, so answering one ring quiets them all.
// - Only the app ends it, through `complete`, once the mission is done or
//   given up.
//
// Main app only (the podspec's glob): an intent that schedules alarms and
// opens the app runs in the app's process, and no widget renders
// AlarmAttributes (see docs/native-targets.md).
//
// Not verified on a device: how iOS shows a ring that comes due while an
// earlier one is still up and silent (each is its own alert; answering any
// of them ends the rest here), and whether `continueInForeground` from an
// alarm's button brings the app forward on a locked phone or only asks for
// an unlock. Neither decides whether the alarm rings again.

/// What an alarm's mission is, as JS hands it over (JSON) and as the pending
/// store keeps it. `key` is the opaque mission key (`task:<id>`,
/// `alarm:<id>`); the rest is what the re-armed ring has to show. `sound` is
/// the alarm's sound file (nil for the system's), set by the schedule call
/// rather than by JS's mission object, so a re-arm rings with it too.
struct MissionPayload: Codable, Equatable {
  let key: String
  let kind: String
  let count: Int
  let title: String
  let buttonLabel: String
  var sound: String? = nil

  func withSound(_ sound: String?) -> MissionPayload {
    var copy = self
    copy.sound = sound
    return copy
  }

  static func decode(_ json: String?) -> MissionPayload? {
    guard let json, let data = json.data(using: .utf8) else { return nil }
    return try? JSONDecoder().decode(MissionPayload.self, from: data)
  }
}

/// A mission whose alarm has rung and been answered, waiting on the app.
/// `rungIds` is the ladder of rings coming back if nothing finishes it, the
/// first at `firstRungAt` (seconds since 1970). `rearmId` is the single ring
/// an older build kept instead, still cancelled with the rest. `sourceId` is
/// the alarm that first rang, if its ladder was armed ahead.
struct PendingMission: Codable {
  let mission: MissionPayload
  let since: Double
  var rearmId: String?
  var rungIds: [String]? = nil
  var firstRungAt: Double? = nil
  var sourceId: String? = nil

  var ringIds: [String] { (rungIds ?? []) + (rearmId.map { [$0] } ?? []) }
}

/// A ladder laid ahead of a mission alarm's ring (`MissionLoop.armBackups`).
/// `ringAt` is the ring it follows (seconds since 1970) and `sourceId` that
/// ring's own alarm. Once `ringAt` has passed, the mission is owed: the ladder
/// is ringing, and the app opens the mission as it would for a Stop.
struct ArmedBackups: Codable {
  let mission: MissionPayload
  let ringAt: Double
  let sourceId: String?
  let rungIds: [String]
}

/// A JSON file in the App Group, like every other queue the app's intents
/// write, so what a Stop that cold-launched the app recorded is still there
/// once JS is up.
enum GroupFile {
  // Must match the App Group the other bridges use.
  static let appGroupID = "group.com.fdsimms.dundundun"

  static func url(_ fileName: String) -> URL? {
    guard let containerURL = FileManager.default.containerURL(
      forSecurityApplicationGroupIdentifier: appGroupID
    ) else {
      return nil
    }
    return containerURL
      .appendingPathComponent("Library/Application Support", isDirectory: true)
      .appendingPathComponent(fileName)
  }

  static func read<T: Decodable>(_ fileName: String, as type: T.Type) -> T? {
    guard let url = url(fileName), let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(type, from: data)
  }

  static func write<T: Encodable>(_ value: T, to fileName: String) {
    guard let url = url(fileName), let data = try? JSONEncoder().encode(value) else { return }
    try? FileManager.default.createDirectory(
      at: url.deletingLastPathComponent(),
      withIntermediateDirectories: true
    )
    try? data.write(to: url, options: .atomic)
  }
}

/// The pending missions, keyed by mission key.
enum MissionStore {
  static let fileName = "alarm_missions.json"

  static func read() -> [String: PendingMission] {
    GroupFile.read(fileName, as: [String: PendingMission].self) ?? [:]
  }

  static func write(_ missions: [String: PendingMission]) {
    GroupFile.write(missions, to: fileName)
  }

  /// How long after its ring an armed ladder that nothing answered still
  /// makes the mission owed. MISSED_MISSION_WINDOW_MS in alarms.ts.
  static let missedWindowSeconds: Double = 12 * 60 * 60

  /// The missions owed, as a JSON array for JS: the pending ones, and any
  /// whose armed ladder's ring has come with nothing answered (the alert
  /// went silent, or was swiped away without Stop's intent running). Read
  /// only, never cleared: a mission stays owed until `MissionLoop.complete`.
  static func pendingJSON() -> String {
    let now = Date().timeIntervalSince1970
    var owed: [String: (mission: MissionPayload, since: Double)] = [:]
    for (key, ladders) in BackupStore.read() {
      for ladder in ladders where ladder.ringAt <= now && now - ladder.ringAt <= missedWindowSeconds {
        if let known = owed[key], known.since <= ladder.ringAt * 1000 { continue }
        owed[key] = (mission: ladder.mission, since: ladder.ringAt * 1000)
      }
    }
    for (key, pending) in read() {
      owed[key] = (mission: pending.mission, since: pending.since)
    }
    let list = owed.values.map { entry -> [String: Any] in
      [
        "key": entry.mission.key,
        "kind": entry.mission.kind,
        "count": entry.mission.count,
        "title": entry.mission.title,
        "buttonLabel": entry.mission.buttonLabel,
        "since": entry.since,
      ]
    }
    guard let data = try? JSONSerialization.data(withJSONObject: list),
          let json = String(data: data, encoding: .utf8) else {
      return "[]"
    }
    return json
  }
}

/// The ladders armed ahead of mission alarms, keyed by mission key. A key can
/// hold one whose ring has passed (ringing, owed) and one for its next ring.
enum BackupStore {
  static let fileName = "alarm_mission_backups.json"

  static func read() -> [String: [ArmedBackups]] {
    GroupFile.read(fileName, as: [String: [ArmedBackups]].self) ?? [:]
  }

  static func write(_ backups: [String: [ArmedBackups]]) {
    GroupFile.write(backups.filter { !$0.value.isEmpty }, to: fileName)
  }
}

@available(iOS 26, *)
enum AlarmBuilder {
  /// The mark's gold (colors.brand). It colors the title, countdown and
  /// Dynamic Island; the system fills only a secondary button with it, which
  /// only a mission's alarm has (its text is ink for that reason), so the Stop
  /// button's white text never sits on gold. Written as `.init` because this
  /// file doesn't import SwiftUI by name.
  static let tint: Color = .init(red: 1.0, green: 176.0 / 255.0, blue: 32.0 / 255.0)

  /// Every alarm the app schedules, with or without a mission. A mission adds
  /// the button that opens it and the intents that keep the alarm coming back.
  /// `id` is the alarm's own id, which its intents stop: whether iOS ends the
  /// ringing alarm itself when its mission button is pressed is untried, and
  /// stopping an alarm that has already stopped does nothing.
  static func configuration(
    id: UUID,
    schedule: Alarm.Schedule,
    title: String,
    mission: MissionPayload?,
    sound: String?
  ) -> AlarmManager.AlarmConfiguration<TodoAlarmMetadata> {
    let stopButton = AlarmButton(text: "Stop", textColor: .white, systemImageName: "stop.circle")
    // `.custom` is AlarmKit's "this button runs secondaryIntent" behaviour; the
    // other one, `.countdown`, is a snooze.
    let missionButton: AlarmButton? = mission.map {
      AlarmButton(text: LocalizedStringResource(stringLiteral: $0.buttonLabel), textColor: .black, systemImageName: "figure.strengthtraining.functional")
    }
    // The stopButton initializer is deprecated in iOS 26.1, where the system
    // draws Stop itself, but it is the one available on 26.0 and still
    // compiles and runs on 26.1+.
    let alert = AlarmPresentation.Alert(
      title: LocalizedStringResource(stringLiteral: title),
      stopButton: stopButton,
      secondaryButton: missionButton,
      secondaryButtonBehavior: missionButton == nil ? nil : .custom
    )
    let attributes = AlarmAttributes<TodoAlarmMetadata>(
      presentation: AlarmPresentation(alert: alert),
      tintColor: tint
    )
    // Stop comes back after the short wait; the mission button gives a minute,
    // which the app replaces with its own wait once the counter opens.
    let stopIntent: (any LiveActivityIntent)? = mission.map {
      MissionAlarmIntent(mission: $0, rearmSeconds: MissionLoop.stopRearmSeconds, alarmID: id) as any LiveActivityIntent
    }
    let secondaryIntent: (any LiveActivityIntent)? = mission.map {
      MissionAlarmIntent(mission: $0, rearmSeconds: MissionLoop.openRearmSeconds, alarmID: id) as any LiveActivityIntent
    }
    // A name the system can't find or play rings with its default sound.
    let alertSound: AlertConfiguration.AlertSound = sound.map { .named($0) } ?? .default
    return AlarmManager.AlarmConfiguration(
      schedule: schedule,
      attributes: attributes,
      stopIntent: stopIntent,
      secondaryIntent: secondaryIntent,
      sound: alertSound
    )
  }
}

/// When each mission was last ended, so a re-arm that was already in flight
/// can tell it lost the race. A class behind a lock, because the re-arm runs
/// in a Task while `completeMission` runs on the module's queue.
final class MissionEnds: @unchecked Sendable {
  private let lock = NSLock()
  private var endedAt: [String: Date] = [:]

  func locked<T>(_ body: (inout [String: Date]) -> T) -> T {
    lock.lock()
    defer { lock.unlock() }
    return body(&endedAt)
  }
}

@available(iOS 26, *)
enum MissionLoop {
  // MISSION_REARM_SECONDS in missions.ts: from Stop to the next ring. The
  // mission button's minute is only until the counter opens, which puts the
  // ring MISSION_IDLE_SECONDS out.
  static let stopRearmSeconds = 15
  static let openRearmSeconds = 60

  // The ladder (missions.ts, "How a mission alarm keeps ringing"). The
  // spacing is MISSION_RING_SPACING_SECONDS there, which the editors' hints
  // quote. 60 rings is half an hour with nothing pressed; anything answered
  // starts the ladder again.
  static let rungSpacingSeconds: Double = 30
  static let rungCount = 60

  static let ends = MissionEnds()

  /// Schedules a ladder of rings, the first at `first`. Returns the ids that
  /// were scheduled; one AlarmKit refuses is logged and left out.
  static func scheduleLadder(_ mission: MissionPayload, first: Date) async -> [String] {
    var ids: [String] = []
    for step in 0..<rungCount {
      let id = UUID()
      let configuration = AlarmBuilder.configuration(
        id: id,
        schedule: .fixed(first.addingTimeInterval(Double(step) * rungSpacingSeconds)),
        title: mission.title,
        mission: mission,
        sound: mission.sound
      )
      do {
        _ = try await AlarmManager.shared.schedule(id: id, configuration: configuration)
        ids.append(id.uuidString)
      } catch {
        NSLog("[TodoAlarmKitBridge] mission ring failed: %@", String(describing: error))
      }
    }
    return ids
  }

  /// Ends rings for good: one up now is stopped, one still waiting is
  /// removed. `stop` deletes a one-off; `cancel` covers one that never rang.
  static func endRings(_ ids: [String]) {
    for raw in ids {
      guard let id = UUID(uuidString: raw) else { continue }
      try? AlarmManager.shared.stop(id: id)
      try? AlarmManager.shared.cancel(id: id)
    }
  }

  /// Quiets an alarm that may be a weekly one (the ring a ladder was armed
  /// after): stopped only while it is up, since `stop` on a weekly alarm
  /// moves it to its next ring and `cancel` would delete the whole week.
  static func quietSource(_ raw: String?) {
    guard let raw, let id = UUID(uuidString: raw), isAlerting(id) else { return }
    try? AlarmManager.shared.stop(id: id)
  }

  /// The ladders for `key` whose ring has come, and those still ahead.
  static func splitBackups(_ ladders: [ArmedBackups], now: Date) -> (rang: [ArmedBackups], ahead: [ArmedBackups]) {
    let t = now.timeIntervalSince1970
    return (ladders.filter { $0.ringAt <= t }, ladders.filter { $0.ringAt > t })
  }

  /// Lays the ladder that follows a mission alarm's next ring, replacing any
  /// laid for a ring still ahead (the alarm moved). One already in place for
  /// the same ring and mission is kept, so the app can call this every time
  /// it comes forward. A ladder whose ring has passed is the mission being
  /// owed, and only `rearm` or `complete` takes it away.
  static func armBackups(_ mission: MissionPayload, ringAt: Date, sourceId: String?) async {
    let now = Date()
    guard ringAt > now else { return }
    let existing = splitBackups(BackupStore.read()[mission.key] ?? [], now: now).ahead
    if existing.count == 1, let only = existing.first, only.mission == mission,
       abs(only.ringAt - ringAt.timeIntervalSince1970) < 1, only.sourceId == sourceId,
       only.rungIds.count == rungCount {
      return
    }
    let ids = await scheduleLadder(mission, first: ringAt.addingTimeInterval(rungSpacingSeconds))
    ends.locked { (_: inout [String: Date]) -> Void in
      var all = BackupStore.read()
      let split = splitBackups(all[mission.key] ?? [], now: Date())
      endRings(split.ahead.flatMap { $0.rungIds })
      all[mission.key] = split.rang + [ArmedBackups(
        mission: mission,
        ringAt: ringAt.timeIntervalSince1970,
        sourceId: sourceId,
        rungIds: ids
      )]
      BackupStore.write(all)
    }
  }

  /// Takes away the ladder laid for a ring still ahead: the alarm was turned
  /// off, lost its mission or was deleted. One already ringing stays owed.
  static func disarmBackups(key: String) {
    ends.locked { (_: inout [String: Date]) -> Void in
      var all = BackupStore.read()
      let split = splitBackups(all[key] ?? [], now: Date())
      guard !split.ahead.isEmpty else { return }
      endRings(split.ahead.flatMap { $0.rungIds })
      all[key] = split.rang
      BackupStore.write(all)
    }
  }

  /// Records the mission as pending and starts its ladder `seconds` out,
  /// replacing whatever was coming back for it (the pending ladder, and one
  /// armed ahead whose ring has come), so there is only ever one.
  ///
  /// `sparingRing` is the app's own push with nobody doing the mission (the
  /// counter opening, or its Cancel): if a ring is up, it is left up and
  /// nothing changes. Replacing it would stop it, and an app that came back
  /// to the front mid-ring cut every ring after the first off within a second
  /// or so. Stop and the mission button (`fromApp` false) always replace it,
  /// since pressing one is what answers it. The counter's pushes while the
  /// person is doing the mission (opening, a rep) stop a ring that is up, and
  /// otherwise keep a ladder whose next ring is still most of `seconds` away,
  /// rather than rescheduling the whole ladder on every rep.
  ///
  /// The rings are scheduled first and the store is changed after, under the
  /// lock `complete` takes, so the two can't interleave. A mission ended
  /// while the schedule was awaited stays ended: the rings just made are
  /// removed and nothing is written. Before this, a re-arm that was
  /// mid-flight when the person gave up wrote the mission back as pending,
  /// and the alarm kept coming back.
  static func rearm(_ incoming: MissionPayload, after seconds: Double, sparingRing: Bool = false, fromApp: Bool = false) async {
    let started = Date()
    let pending = MissionStore.read()[incoming.key]
    let rang = splitBackups(BackupStore.read()[incoming.key] ?? [], now: started).rang
    var watched: [String] = pending?.ringIds ?? []
    watched += rang.flatMap { $0.rungIds }
    if let source = pending?.sourceId { watched.append(source) }
    watched += rang.compactMap { $0.sourceId }
    let ringing = anyAlerting(watched)
    if sparingRing && ringing { return }
    if fromApp && !sparingRing && !ringing, let pending, let next = nextRung(of: pending, after: started),
       next.timeIntervalSince(started) >= seconds / 2 {
      return
    }
    // JS defers a mission without knowing its sound; the one the alarm rang
    // with is kept.
    let knownSound = pending?.mission.sound ?? rang.last?.mission.sound
    let mission = incoming.sound == nil ? incoming.withSound(knownSound) : incoming
    let first = Date().addingTimeInterval(seconds)
    let ids = await scheduleLadder(mission, first: first)
    ends.locked { (endedAt: inout [String: Date]) -> Void in
      if let ended = endedAt[mission.key], ended >= started {
        endRings(ids)
        return
      }
      var missions = MissionStore.read()
      let existing = missions[mission.key]
      var backups = BackupStore.read()
      let split = splitBackups(backups[mission.key] ?? [], now: Date())
      endRings((existing?.ringIds ?? []) + split.rang.flatMap { $0.rungIds })
      quietSource(existing?.sourceId)
      split.rang.forEach { quietSource($0.sourceId) }
      backups[mission.key] = split.ahead
      BackupStore.write(backups)
      let firstRang: Double? = split.rang.map { $0.ringAt * 1000 }.min()
      missions[mission.key] = PendingMission(
        mission: mission,
        since: existing?.since ?? firstRang ?? started.timeIntervalSince1970 * 1000,
        rearmId: nil,
        rungIds: ids,
        firstRungAt: first.timeIntervalSince1970,
        sourceId: existing?.sourceId ?? split.rang.last?.sourceId
      )
      MissionStore.write(missions)
    }
  }

  /// When the pending ladder next rings after `now`, or nil if it has run
  /// out (or is an older build's single ring, which is always replaced).
  static func nextRung(of pending: PendingMission, after now: Date) -> Date? {
    guard let first = pending.firstRungAt, let count = pending.rungIds?.count, count > 0 else { return nil }
    let elapsed = now.timeIntervalSince1970 - first
    let step = elapsed < 0 ? 0 : Int((elapsed / rungSpacingSeconds).rounded(.down)) + 1
    guard step < count else { return nil }
    return Date(timeIntervalSince1970: first + Double(step) * rungSpacingSeconds)
  }

  /// Whether any of these alarms is up right now. A read that fails says no,
  /// which is the push going ahead as it did before this check existed.
  static func anyAlerting(_ raw: [String]) -> Bool {
    let ids = Set(raw.compactMap { UUID(uuidString: $0) })
    guard !ids.isEmpty, let alarms = try? AlarmManager.shared.alarms else { return false }
    return alarms.contains { ids.contains($0.id) && $0.state == .alerting }
  }

  static func isAlerting(_ id: UUID) -> Bool {
    anyAlerting([id.uuidString])
  }

  /// The mission is over, done or given up: every ring coming back for it is
  /// removed, one up now is stopped, and it stops being owed. A ladder armed
  /// for the alarm's next ring stays.
  static func complete(key: String) {
    ends.locked { (endedAt: inout [String: Date]) -> Void in
      endedAt[key] = Date()
      var missions = MissionStore.read()
      var backups = BackupStore.read()
      let split = splitBackups(backups[key] ?? [], now: Date())
      if let pending = missions[key] {
        endRings(pending.ringIds)
        quietSource(pending.sourceId)
      }
      endRings(split.rang.flatMap { $0.rungIds })
      split.rang.forEach { quietSource($0.sourceId) }
      backups[key] = split.ahead
      BackupStore.write(backups)
      missions.removeValue(forKey: key)
      MissionStore.write(missions)
    }
  }
}

/// Run by an alarm with a mission: by Stop (back in 15 seconds) and by its
/// mission button (back in a minute). Either way the mission is now pending,
/// and then the app is brought forward to do it.
@available(iOS 26.0, *)
struct MissionAlarmIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Alarm Mission"
  static var description = IntentDescription("Keeps an alarm with a mission coming back until the mission is done.")

  // Only an alarm can say which mission it is ringing for.
  static var isDiscoverable: Bool = false

  // Background first, so the rings are put back whatever happens next, then
  // the app if it can come forward. Foreground-only (`.immediate`) made the
  // re-arm wait on the app opening: on a locked phone that waits on an
  // unlock, and an unlock that never comes left nothing to ring again.
  static var supportedModes: IntentModes { [.background, .foreground(.dynamic)] }

  @Parameter(title: "Key") var key: String
  @Parameter(title: "Kind") var kind: String
  @Parameter(title: "Count") var count: Int
  @Parameter(title: "Title") var alarmTitle: String
  @Parameter(title: "Button") var buttonLabel: String
  @Parameter(title: "Rearm Seconds") var rearmSeconds: Int
  @Parameter(title: "Sound") var soundName: String?
  // The alarm that is ringing, so its own button can stop it. Optional: a
  // weekly alarm scheduled by an older build carries intents without it.
  @Parameter(title: "Alarm") var alarmID: String?

  init() {}

  init(mission: MissionPayload, rearmSeconds: Int, alarmID: UUID) {
    self.alarmID = alarmID.uuidString
    self.key = mission.key
    self.kind = mission.kind
    self.count = mission.count
    self.alarmTitle = mission.title
    self.buttonLabel = mission.buttonLabel
    self.rearmSeconds = rearmSeconds
    self.soundName = mission.sound
  }

  func perform() async throws -> some IntentResult {
    let mission = MissionPayload(key: key, kind: kind, count: count, title: alarmTitle, buttonLabel: buttonLabel, sound: soundName)
    // The ring that was just answered is ended here, not left to iOS: a
    // mission button that didn't stop it left the music sounding under the
    // counter. Nothing to stop once it already has.
    if let raw = alarmID, let id = UUID(uuidString: raw) { try? AlarmManager.shared.stop(id: id) }
    await MissionLoop.rearm(mission, after: Double(rearmSeconds))
    // Then the app, where the mission is done. It throws when the app can't
    // come forward (a locked phone nobody unlocks); the rings just scheduled
    // keep coming either way, so that is not a failure of this intent.
    try? await continueInForeground(alwaysConfirm: false)
    return .result()
  }
}
