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
// whole design). iOS gives no app a way to hide an alarm's Stop button, so the
// loop is built on it: Stop runs `MissionAlarmIntent`, which records the
// mission as pending and schedules the next ring MISSION_REARM_SECONDS out,
// with the same two intents on it. Nothing here ends the loop; only the app
// does, through `completeMission` once the mission is done or given up.
//
// Main app only (the podspec's glob): an intent that schedules alarms and
// opens the app runs in the app's process, and no widget renders
// AlarmAttributes (see docs/native-targets.md). Not verified on a device:
// whether AlarmKit runs a LiveActivityIntent's perform() on Stop with the app
// closed, and whether it honours openAppWhenRun from an alarm's alert.

/// What an alarm's mission is, as JS hands it over (JSON) and as the pending
/// store keeps it. `key` is the opaque mission key (`task:<id>`,
/// `alarm:<id>`); the rest is what the re-armed ring has to show. `sound` is
/// the alarm's sound file (nil for the system's), set by the schedule call
/// rather than by JS's mission object, so a re-arm rings with it too.
struct MissionPayload: Codable {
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

/// A mission whose alarm has rung and been stopped, waiting on the app.
/// `rearmId` is the ring scheduled to come back if nothing finishes it.
struct PendingMission: Codable {
  let mission: MissionPayload
  let since: Double
  var rearmId: String?
}

/// The pending missions, in the App Group like every other queue the app's
/// intents write, so one recorded by a Stop that cold-launched the app is
/// still there once JS is up. Keyed by mission key.
enum MissionStore {
  // Must match the App Group the other bridges use.
  static let appGroupID = "group.com.fdsimms.dundundun"
  static let fileName = "alarm_missions.json"

  static func fileURL() -> URL? {
    guard let containerURL = FileManager.default.containerURL(
      forSecurityApplicationGroupIdentifier: appGroupID
    ) else {
      return nil
    }
    return containerURL
      .appendingPathComponent("Library/Application Support", isDirectory: true)
      .appendingPathComponent(fileName)
  }

  static func read() -> [String: PendingMission] {
    guard let url = fileURL(),
          let data = try? Data(contentsOf: url),
          let decoded = try? JSONDecoder().decode([String: PendingMission].self, from: data) else {
      return [:]
    }
    return decoded
  }

  static func write(_ missions: [String: PendingMission]) {
    guard let url = fileURL(), let data = try? JSONEncoder().encode(missions) else { return }
    try? FileManager.default.createDirectory(
      at: url.deletingLastPathComponent(),
      withIntermediateDirectories: true
    )
    try? data.write(to: url, options: .atomic)
  }

  /// The pending missions as a JSON array, for JS. Read only, never cleared:
  /// a mission stays pending until `MissionLoop.complete`.
  static func pendingJSON() -> String {
    let list = read().values.map { pending -> [String: Any] in
      [
        "key": pending.mission.key,
        "kind": pending.mission.kind,
        "count": pending.mission.count,
        "title": pending.mission.title,
        "buttonLabel": pending.mission.buttonLabel,
        "since": pending.since,
      ]
    }
    guard let data = try? JSONSerialization.data(withJSONObject: list),
          let json = String(data: data, encoding: .utf8) else {
      return "[]"
    }
    return json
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
  // MISSION_REARM_SECONDS in missions.ts. The mission button's minute is only
  // until the counter opens, which puts the ring MISSION_IDLE_SECONDS out.
  static let stopRearmSeconds = 15
  static let openRearmSeconds = 60

  static let ends = MissionEnds()

  /// Records the mission as pending and puts its next ring `seconds` out,
  /// replacing the one already waiting, so there is only ever one.
  ///
  /// `sparingRing` is the app's own push (the counter opening, or its
  /// Cancel), which nobody pressed on the alarm: if the waiting ring is
  /// already sounding, it is left to sound and nothing changes. Replacing it
  /// cancels it, and an app that came back to the front mid-ring (the
  /// counter reopening as the ring came due) cut every ring
  /// after the first off within a second or so. Stop and the mission button
  /// replace it, since pressing one is what ends that ring. The counter's own
  /// pushes while the person is doing the mission (opening, a rep) are not
  /// sparing: a sounding ring is replaced, which stops it.
  ///
  /// The ring is scheduled first and the store is changed after, under the
  /// lock `complete` takes, so the two can't interleave. A mission ended
  /// while the schedule was awaited stays ended: the ring just made is
  /// cancelled and nothing is written. Before this, a heartbeat re-arm that
  /// was mid-flight when the person gave up wrote the mission back as
  /// pending, and the alarm kept coming back.
  static func rearm(_ incoming: MissionPayload, after seconds: Double, sparingRing: Bool = false) async {
    if sparingRing, let waiting = MissionStore.read()[incoming.key]?.rearmId,
       let waitingId = UUID(uuidString: waiting), isAlerting(waitingId) {
      return
    }
    let started = Date()
    // JS defers a mission without knowing its sound; the one the alarm rang
    // with is kept.
    let knownSound = MissionStore.read()[incoming.key]?.mission.sound
    let mission = incoming.sound == nil ? incoming.withSound(knownSound) : incoming
    let id = UUID()
    let configuration = AlarmBuilder.configuration(
      id: id,
      schedule: .fixed(Date().addingTimeInterval(seconds)),
      title: mission.title,
      mission: mission,
      sound: mission.sound
    )
    var scheduled = true
    do {
      _ = try await AlarmManager.shared.schedule(id: id, configuration: configuration)
    } catch {
      NSLog("[TodoAlarmKitBridge] mission rearm failed: %@", String(describing: error))
      scheduled = false
    }
    ends.locked { (endedAt: inout [String: Date]) -> Void in
      if let ended = endedAt[mission.key], ended >= started {
        if scheduled { try? AlarmManager.shared.cancel(id: id) }
        return
      }
      var missions = MissionStore.read()
      let existing = missions[mission.key]
      if let old = existing?.rearmId, let oldId = UUID(uuidString: old) {
        try? AlarmManager.shared.cancel(id: oldId)
      }
      missions[mission.key] = PendingMission(
        mission: mission,
        since: existing?.since ?? started.timeIntervalSince1970 * 1000,
        rearmId: scheduled ? id.uuidString : nil
      )
      MissionStore.write(missions)
    }
  }

  /// Whether this alarm is sounding right now. A read that fails says no,
  /// which is the push going ahead as it did before this check existed.
  static func isAlerting(_ id: UUID) -> Bool {
    guard let alarms = try? AlarmManager.shared.alarms else { return false }
    return alarms.contains { $0.id == id && $0.state == .alerting }
  }

  /// The mission is over, done or given up: its waiting ring is cancelled
  /// and it stops being pending.
  static func complete(key: String) {
    ends.locked { (endedAt: inout [String: Date]) -> Void in
      endedAt[key] = Date()
      var missions = MissionStore.read()
      if let rearm = missions[key]?.rearmId, let id = UUID(uuidString: rearm) {
        try? AlarmManager.shared.stop(id: id)
        try? AlarmManager.shared.cancel(id: id)
      }
      missions.removeValue(forKey: key)
      MissionStore.write(missions)
    }
  }
}

/// Run by an alarm with a mission: by Stop (back in 15 seconds) and by its
/// mission button (back in a minute). Either way the mission is now pending
/// and the app is opened to do it.
@available(iOS 26.0, *)
struct MissionAlarmIntent: LiveActivityIntent {
  static var title: LocalizedStringResource = "Alarm Mission"
  static var description = IntentDescription("Keeps an alarm with a mission coming back until the mission is done.")

  // Only an alarm can say which mission it is ringing for.
  static var isDiscoverable: Bool = false

  // The same pair the app's other foreground intents carry.
  static var openAppWhenRun: Bool = true
  static var supportedModes: IntentModes { .foreground(.immediate) }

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
    return .result()
  }
}
