import ActivityKit
import ExpoModulesCore
import WidgetKit

private let appGroupID = "group.com.fdsimms.dundundun"
private let snapshotFileName = "widget_data.json"
// Must match the same literal in TodoWidgetData.swift — a separate Xcode
// target/compilation unit, so the string can't be shared directly.
private let pendingCompletionsFileName = "widget_pending_completions.json"
// Must match CompleteTaskIntent.swift's PendingCompletionQueue.timesFileName.
private let pendingCompletionTimesFileName = "widget_pending_completion_times.json"
// Must match the same literal in AddTaskIntent.swift — same target, but
// Swift top-level `private` is file-scoped, so the two files each keep
// their own copy.
private let pendingAddTasksFileName = "widget_pending_add_tasks.json"
// Likewise, matching SharedRecipeQueue.swift in the share extension target.
//
// This module is the app's only App Group accessor, which is why a queue
// written by the *share* extension is drained through something called
// TodoWidgetBridge. The alternative was a fourth local expo module carrying one
// function, its own podspec and its own autolinking — see docs/native-targets.md
// on what a podspec costs a second target. The name is the widget's by history;
// the job is the container's.
private let sharedLinksFileName = "shared_recipe_links.json"
// Likewise, the folder SharedTaskImageQueue.swift in the share extension saves
// screenshots into. Files here are listed, read and deleted one at a time rather
// than drained, since the file is the only copy until a person has acted on it.
private let sharedTaskImagesDirectoryName = "shared_task_images"
// The folder SharedCalendarQueue.swift saves shared calendar (.ics) files into.
// Drained (read, then deleted), like the link queue: the app queues the events in
// memory and opens the first at once, so the file isn't the only copy for long.
private let sharedCalendarDirectoryName = "shared_calendar_files"
// Both matching MarkDisposedIntent.swift — same target, file-scoped `private`,
// same split-copy convention as the two above.
//
// The index is the one file here written *for* an extension to read rather
// than to hand it work: MarkDisposedIntent's entity query resolves a spoken
// item name against it, in a process with no way to open the app's SQLite.
// See src/utils/pantryIndex.ts for what goes in it and why.
private let pantryIndexFileName = "siri_pantry_index.json"
private let pendingDisposalsFileName = "pending_disposals.json"
// Both matching LogMedicationIntent.swift, the same way the pair above
// matches MarkDisposedIntent.swift. See src/utils/medicationIndex.ts.
private let medicationIndexFileName = "siri_medication_index.json"
private let pendingDosesFileName = "pending_doses.json"
// Matching LogDreamIntent.swift. The dream log's own queue, drained by
// processPendingDreams in src/utils/widgetSync.ts.
private let pendingDreamsFileName = "pending_dreams.json"
// Matching LogFoodIntent.swift. Meals described to Siri, drained by
// processPendingFoods in src/utils/widgetSync.ts.
private let pendingFoodsFileName = "pending_foods.json"
// Matching ShortcutActionIntents.swift. Log Water, Log Mood, Add to Grocery
// List and Open Screen, drained by processPendingShortcutActions in
// src/utils/widgetSync.ts.
private let pendingShortcutActionsFileName = "pending_shortcut_actions.json"
// Matching ToggleKeyLockIntent.swift. The key lock's own queue, drained by
// processPendingKeyScans in src/utils/widgetSync.ts.
private let pendingKeyScansFileName = "pending_key_scans.json"
// Both matching StartWorkoutIntent.swift, the way the medication pair matches
// LogMedicationIntent.swift. See src/utils/workoutSiri.ts.
private let workoutRoutineIndexFileName = "siri_workout_routines.json"
private let pendingWorkoutStartsFileName = "pending_workout_starts.json"
// Must match QuietTapQueue.fileName in targets/todo-widget/WidgetQuietIntents.swift
// (a separate target, so the literal can't be shared).
private let quietTapsFileName = "widget_quiet_taps.json"

// Mirrors what MarkDisposedIntent queues and what processPendingDisposals()
// in widgetSync.ts expects back. `id` is optional because the entity query can
// come up empty on a name the index didn't have — the name is queued either
// way, and the JS side resolves it a second time against the live catalog.
private struct PendingDisposalPayload: Codable {
  let id: String?
  let name: String
  let outcome: String
}

// Mirrors what LogMedicationIntent queues and what processPendingDoses() in
// widgetSync.ts expects back. `at` is the ISO 8601 moment Siri was asked.
private struct PendingDosePayload: Codable {
  let id: String?
  let name: String
  let at: String
}

// Mirrors what LogDreamIntent and LogJournalIntent queue and what
// processPendingDreams() in widgetSync.ts expects back. `at` is the ISO 8601
// moment Siri was asked. `kind` is "journal" for a journal entry and absent for
// a dream; it has to survive the decode and re-encode in drainPendingDreams or
// every journal entry would be filed as a dream.
private struct PendingDreamPayload: Codable {
  let text: String
  let at: String
  let kind: String?
}

// Mirrors what LogFoodIntent queues and what processPendingFoods() in
// widgetSync.ts expects back. `at` is the ISO 8601 moment Siri was asked.
private struct PendingFoodPayload: Codable {
  let text: String
  let at: String
}

// Mirrors what ShortcutActionIntents.swift queues and what
// parseShortcutActions in src/utils/shortcutQueue.ts expects back.
private struct PendingShortcutActionPayload: Codable {
  let kind: String
  let value: String?
  let count: Int?
  let at: String
}

// Mirrors what ToggleKeyLockIntent queues and what processPendingKeyScans() in
// widgetSync.ts expects back. `code` is the key code the person typed into the
// Shortcuts action; it is checked against the key list in the app, never here.
private struct PendingKeyScanPayload: Codable {
  let code: String
  let at: String
}

// Mirrors what StartWorkoutIntent and StartRoutineIntent queue and what
// processPendingWorkoutStarts() in widgetSync.ts expects back. Both optional:
// "start my workout" names no routine. `at` is the ISO 8601 moment Siri was
// asked.
private struct PendingWorkoutStartPayload: Codable {
  let routineId: String?
  let name: String?
  let at: String
}

// Mirrors the TimerRun shape written by src/utils/liveActivity.ts —
// JSONDecoder maps camelCase keys onto these properties automatically.
private struct TimerRunPayload: Codable {
  let key: String
  let kind: String
  let itemId: String
  let title: String
  let subtitle: String
  let symbolName: String
  let startedAtMs: Double
  let targetEndMs: Double?
}

// Mirrors the TripRun shape written by src/utils/tripLiveActivity.ts.
// `staleAtMs` is optional so a payload without it (an older JS bundle) still
// decodes and starts an activity, just one that never goes stale — the
// synthesized decoder reads an Optional with decodeIfPresent.
private struct TripRunPayload: Codable {
  let shopName: String
  let startedAtMs: Double
  let staleAtMs: Double?
}

// Mirrors the LeaveRun shape written by src/utils/leaveLiveActivity.ts.
private struct LeaveRunPayload: Codable {
  let taskId: String
  let eventTitle: String
  let location: String?
  let leaveAtMs: Double
  let startMs: Double
  let staleAtMs: Double?
}

// Mirrors the AlarmCountdownRun shape written by src/utils/alarmLiveActivity.ts.
private struct AlarmRunPayload: Codable {
  let alarmId: String
  let title: String
  let ringAtMs: Double
  let startAtMs: Double
  let staleAtMs: Double?
}

// Mirrors the FocusRun shape written by src/utils/focusLiveActivity.ts.
private struct FocusRunPayload: Codable {
  let key: String
  let title: String
  let subtitle: String
  let symbolName: String
  let startedAtMs: Double
  let targetEndMs: Double
  let paused: Bool
  let pausedRemaining: String
  let primaryLabel: String
  let primaryUrl: String
  let advanceLabel: String
  let advanceUrl: String
  let hideTimers: Bool
}

// Mirrors the WorkoutRun shape written by src/utils/workoutLiveActivity.ts.
private struct WorkoutRunPayload: Codable {
  let key: String
  let sessionId: String
  let startedAtMs: Double
  let phase: String
  let title: String
  let subtitle: String
  let compact: String
  let restStartedAtMs: Double?
  let restEndsAtMs: Double?
  let primaryLabel: String
  let primaryUrl: String
  let primarySymbol: String
  let secondaryLabel: String
  let secondaryUrl: String
  let overTitle: String
  let overLabel: String
  let overUrl: String
  let overSymbol: String
}

// Whether a stored date is the instant a JS payload names in milliseconds.
// Within a millisecond rather than ==, since the date has been through
// ActivityKit's own encoding and the JS side only ever speaks in whole ms.
private func sameInstant(_ date: Date, ms: Double) -> Bool {
  abs(date.timeIntervalSince1970 * 1000 - ms) < 1
}

// An activity that has ended can still be listed in `activities` for a moment,
// and the system ignores updates to it, so it is never the one kept. Only
// `.ended`: this module's own ends use `.immediate`, which leaves `.dismissed`,
// and so does a card the person swiped away, which must not be put straight
// back. See docs/native-targets.md. A switch rather than `==`, which would
// lean on ActivityState's conformances.
@available(iOS 16.1, *)
private func hasEnded(_ state: ActivityState) -> Bool {
  if case .ended = state { return true }
  return false
}

// Whether a running-timer activity still draws exactly the run it was started
// for. The key alone said "same timer", which is not "same countdown": "+1 min"
// or a restart on a recipe step timer, and −15 s, +30 s or a restart on a rest,
// keep the key and move the end, and an activity kept on its key alone went on
// counting down to the old end on the Lock Screen.
@available(iOS 16.1, *)
private func timerActivityMatches(_ attributes: TimerActivityAttributes, _ run: TimerRunPayload) -> Bool {
  guard attributes.key == run.key,
        attributes.kind == run.kind,
        attributes.itemId == run.itemId,
        attributes.title == run.title,
        attributes.subtitle == run.subtitle,
        attributes.symbolName == run.symbolName,
        attributes.hasTarget == (run.targetEndMs != nil),
        sameInstant(attributes.startedAt, ms: run.startedAtMs) else {
    return false
  }
  if let targetEndMs = run.targetEndMs {
    return sameInstant(attributes.targetEndAt, ms: targetEndMs)
  }
  return true
}

// The folder of shared screenshots in the App Group container, or nil when the
// group isn't reachable.
private func sharedTaskImagesDirectoryURL() -> URL? {
  FileManager.default
    .containerURL(forSecurityApplicationGroupIdentifier: appGroupID)?
    .appendingPathComponent("Library/Application Support", isDirectory: true)
    .appendingPathComponent(sharedTaskImagesDirectoryName, isDirectory: true)
}

// One file in that folder, by name. A name that isn't a bare file name is
// refused: the name comes from JS, and "../" must not be able to reach past the
// folder.
private func sharedTaskImageURL(named name: String) -> URL? {
  guard !name.isEmpty, name == (name as NSString).lastPathComponent, !name.hasPrefix(".")
  else { return nil }
  return sharedTaskImagesDirectoryURL()?.appendingPathComponent(name)
}

public class TodoWidgetBridgeModule: Module {
  private var watchWorkObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("TodoWidgetBridge")

    // Fired when a tap or a dictated task from the Apple Watch has just been
    // queued (WatchSession.swift), so a running app drains it at once instead
    // of at its next foreground. Carries nothing: the queue is the payload.
    Events("onWatchQueuedWork")

    OnStartObserving("onWatchQueuedWork") {
      guard self.watchWorkObserver == nil else { return }
      self.watchWorkObserver = NotificationCenter.default.addObserver(
        forName: .todoWatchQueuedWork,
        object: nil,
        queue: nil
      ) { [weak self] _ in
        WatchSession.shared.markAnnounced()
        self?.sendEvent("onWatchQueuedWork", [:])
      }
      // A tap that arrived before anything listened: a cold launch woken by
      // the watch, where the message lands while the bundle is still loading.
      if WatchSession.shared.takeUnannouncedWork() {
        DispatchQueue.main.async { [weak self] in
          self?.sendEvent("onWatchQueuedWork", [:])
        }
      }
    }

    OnStopObserving("onWatchQueuedWork") {
      if let observer = self.watchWorkObserver {
        NotificationCenter.default.removeObserver(observer)
        self.watchWorkObserver = nil
      }
    }

    // The watch's copy of the snapshot: the widget's shape with larger caps
    // (widgetSync.ts). Handed straight to WatchSession, which keeps it and
    // sends it on. Returns Bool for the same reason writeSnapshot below does.
    AsyncFunction("writeWatchSnapshot") { (jsonString: String) -> Bool in
      WatchSession.shared.writeSnapshot(jsonString)
      return true
    }

    // Puts quiet taps back at the front of their queue, for a drain that ran
    // with nobody there to hand a tap to (tapsToRequeue in widgetQuietTaps.ts).
    // Through WatchSession because it's the other writer of that file in this
    // process, and the watch's pending list changes with it.
    AsyncFunction("requeueQuietTaps") { (jsonString: String) -> Bool in
      guard let data = jsonString.data(using: .utf8) else { return false }
      WatchSession.shared.requeue(data)
      return true
    }

    // Returns a Bool rather than Void deliberately. Per
    // facebook/react-native#54859: an earlier RN fix (PR #50193) patched the
    // exception-to-JSError conversion for performMethodInvocation (methods
    // that return a value) but never extended it to
    // performVoidMethodInvocation (methods that return nothing) — that
    // second, unpatched path is exactly what two crash reports on this
    // device traced back to, byte-identical down to the instruction offset,
    // across both the plain Function and the later AsyncFunction version of
    // this method. Neither of those changed the fact that it returned Void.
    // Returning a value routes through the already-fixed path instead.
    //
    // The whole body is still wrapped in TodoWidgetExceptionCatcher because
    // Swift's throws/try?/guard only catch Swift `Error` — never a raw
    // Objective-C NSException, which WidgetKit/FileManager can still raise
    // synchronously.
    AsyncFunction("writeSnapshot") { (jsonString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let directoryURL = containerURL.appendingPathComponent("Library/Application Support", isDirectory: true)
        let fileURL = directoryURL.appendingPathComponent(snapshotFileName)

        try? FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)

        guard let data = jsonString.data(using: .utf8) else { return }
        try? data.write(to: fileURL, options: .atomic)

        WidgetCenter.shared.reloadAllTimelines()
        succeeded = true
      }
      return succeeded
    }

    // Writes the list of catalog rows MarkDisposedIntent's entity query matches
    // a spoken name against (see pantryIndex.ts). Deliberately not folded into
    // the widget snapshot above, which this otherwise resembles: that file is
    // shaped by what the widget draws — `buildKitchen` keeps the few most
    // urgent rows and carries no ids at all — and widening it to serve a
    // different reader would make every widget timeline reload parse a payload
    // it has no use for. No reloadAllTimelines() for the same reason; nothing
    // on a home screen changes when this does.
    AsyncFunction("writePantryIndex") { (jsonString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let directoryURL = containerURL.appendingPathComponent("Library/Application Support", isDirectory: true)
        let fileURL = directoryURL.appendingPathComponent(pantryIndexFileName)

        try? FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)

        guard let data = jsonString.data(using: .utf8) else { return }
        try? data.write(to: fileURL, options: .atomic)
        succeeded = true

        // Its names are what a "\(entity)" phrase can hear, so Siri is asked
        // to read them again, as the routine index does. The JS side writes
        // only when the list changed.
        refreshAppShortcutParameters()
      }
      return succeeded
    }

    // The medications LogMedicationIntent's entity query matches a spoken name
    // against (see medicationIndex.ts). Its own file for the reason the pantry
    // index is one: a different reader with a different shape.
    AsyncFunction("writeMedicationIndex") { (jsonString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let directoryURL = containerURL.appendingPathComponent("Library/Application Support", isDirectory: true)
        let fileURL = directoryURL.appendingPathComponent(medicationIndexFileName)

        try? FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)

        guard let data = jsonString.data(using: .utf8) else { return }
        try? data.write(to: fileURL, options: .atomic)
        succeeded = true

        // Its names are what a "\(entity)" phrase can hear, so Siri is asked
        // to read them again, as the routine index does. The JS side writes
        // only when the list changed.
        refreshAppShortcutParameters()
      }
      return succeeded
    }

    // The routines StartRoutineIntent's entity query matches a spoken name
    // against (see workoutSiri.ts). Its own file for the reason the medication
    // index is one. Each write also asks the system to read the shortcuts'
    // parameters again: "Start \(routine)" is a phrase with an entity in it,
    // and Siri learns the names it can hear from the query's suggestions,
    // which it otherwise has no reason to ask for again. The JS side writes
    // only when the list changed.
    AsyncFunction("writeWorkoutRoutineIndex") { (jsonString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let directoryURL = containerURL.appendingPathComponent("Library/Application Support", isDirectory: true)
        let fileURL = directoryURL.appendingPathComponent(workoutRoutineIndexFileName)

        try? FileManager.default.createDirectory(at: directoryURL, withIntermediateDirectories: true)

        guard let data = jsonString.data(using: .utf8) else { return }
        try? data.write(to: fileURL, options: .atomic)
        succeeded = true

        refreshAppShortcutParameters()
      }
      return succeeded
    }

    // Reads and clears the queue of task ids the widget's checkbox
    // (CompleteTaskIntent, in this module) has optimistically marked
    // complete. The intent can't reach the app's
    // SQLite database or the JS logic for recurrence/streaks/chains, so it
    // only queues an id; this is where that queue actually gets applied via
    // the real completeTask() — see useWidgetSync() in widgetSync.ts, which
    // drains this on every app launch before writing a fresh snapshot.
    AsyncFunction("drainPendingCompletions") { () -> [String] in
      var ids: [String] = []
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingCompletionsFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        guard let decoded = try? JSONDecoder().decode([String].self, from: data) else { return }
        ids = decoded
        try? FileManager.default.removeItem(at: fileURL)
      }
      return ids
    }

    // Reads and clears when each queued completion was tapped (id -> ISO 8601),
    // written by CompleteTaskIntent beside the id queue above. Drained before
    // that queue by widgetSync.ts, so every id it hands over has its time
    // already. An empty map is the answer for a queue written by a build that
    // predates this file.
    AsyncFunction("drainPendingCompletionTimes") { () -> [String: String] in
      var times: [String: String] = [:]
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingCompletionTimesFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        if let decoded = try? JSONDecoder().decode([String: String].self, from: data) {
          times = decoded
        }
        try? FileManager.default.removeItem(at: fileURL)
      }
      return times
    }

    // Reads and clears the queue of task titles AddTaskIntent (this target,
    // AddTaskIntent.swift — the Action Button / Siri / Shortcuts entry point)
    // has queued. Same read-and-delete shape as drainPendingCompletions above
    // and for the same reason: the intent runs before the RN JS environment
    // is guaranteed to be up, so it can only stash the dictated title; this is
    // where addTask() actually runs — see processPendingAddTasks() in
    // widgetSync.ts, which drains this on every app launch/foreground.
    AsyncFunction("drainPendingAddTasks") { () -> [String] in
      var titles: [String] = []
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingAddTasksFileName)

        // The read and the delete are one coordinated write, as every append
        // to this file is (AddTaskIntent.swift, WatchSession's appendToQueue),
        // so a title appended in between can't be deleted unread.
        coordinatedQueueWrite(fileURL) { url in
          guard let data = try? Data(contentsOf: url) else { return }
          guard let decoded = try? JSONDecoder().decode([String].self, from: data) else { return }
          titles = decoded
          try? FileManager.default.removeItem(at: url)
        }
      }
      return titles
    }

    // Reads and clears the queue MarkDisposedIntent writes — "mark bananas as
    // used up", spoken to Siri. Same read-and-delete shape as the two drains
    // above and for the same reason: `markOutOfMany` clears the row's
    // expiry/frozen/opened state, drops its live "Use up X" task and registers
    // an undo entry, none of which this process can reach.
    //
    // Returns a JSON string rather than the `[String]` its neighbours return
    // because each entry is a record, not a scalar. It is re-encoded from the
    // decoded payloads rather than handed back verbatim so the JS side is
    // guaranteed something parseable, and so a file corrupt enough to fail
    // decoding is still deleted — left in place it would fail the same way on
    // every launch, and the drain would never come back.
    AsyncFunction("drainPendingDisposals") { () -> String in
      var json = "[]"
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingDisposalsFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        defer { try? FileManager.default.removeItem(at: fileURL) }
        guard let decoded = try? JSONDecoder().decode([PendingDisposalPayload].self, from: data) else {
          return
        }
        guard let reencoded = try? JSONEncoder().encode(decoded) else { return }
        json = String(data: reencoded, encoding: .utf8) ?? "[]"
      }
      return json
    }

    // Reads and clears the queue LogMedicationIntent writes ("log ibuprofen").
    // The same read-and-delete shape as drainPendingDisposals, for the same
    // reasons: recording a dose runs the limit and supply checks in JS, and a
    // corrupt file is deleted rather than failing on every launch.
    AsyncFunction("drainPendingDoses") { () -> String in
      var json = "[]"
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingDosesFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        defer { try? FileManager.default.removeItem(at: fileURL) }
        guard let decoded = try? JSONDecoder().decode([PendingDosePayload].self, from: data) else {
          return
        }
        guard let reencoded = try? JSONEncoder().encode(decoded) else { return }
        json = String(data: reencoded, encoding: .utf8) ?? "[]"
      }
      return json
    }

    // Reads and clears the queue LogDreamIntent and LogJournalIntent write ("log a
    // dream", "write in my journal"). The
    // same read-and-delete shape as drainPendingDoses: a corrupt file is
    // deleted rather than failing on every launch.
    AsyncFunction("drainPendingDreams") { () -> String in
      var json = "[]"
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingDreamsFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        defer { try? FileManager.default.removeItem(at: fileURL) }
        guard let decoded = try? JSONDecoder().decode([PendingDreamPayload].self, from: data) else {
          return
        }
        guard let reencoded = try? JSONEncoder().encode(decoded) else { return }
        json = String(data: reencoded, encoding: .utf8) ?? "[]"
      }
      return json
    }

    // Reads and clears the queue LogFoodIntent writes ("log food"). The same
    // read-and-delete shape as drainPendingDreams: a corrupt file is deleted
    // rather than failing on every launch.
    AsyncFunction("drainPendingFoods") { () -> String in
      var json = "[]"
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingFoodsFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        defer { try? FileManager.default.removeItem(at: fileURL) }
        guard let decoded = try? JSONDecoder().decode([PendingFoodPayload].self, from: data) else {
          return
        }
        guard let reencoded = try? JSONEncoder().encode(decoded) else { return }
        json = String(data: reencoded, encoding: .utf8) ?? "[]"
      }
      return json
    }

    // Reads and clears the queue the four Shortcuts actions in
    // ShortcutActionIntents.swift write. The same read-and-delete shape as
    // drainPendingFoods.
    AsyncFunction("drainPendingShortcutActions") { () -> String in
      var json = "[]"
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingShortcutActionsFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        defer { try? FileManager.default.removeItem(at: fileURL) }
        guard let decoded = try? JSONDecoder().decode([PendingShortcutActionPayload].self, from: data) else {
          return
        }
        guard let reencoded = try? JSONEncoder().encode(decoded) else { return }
        json = String(data: reencoded, encoding: .utf8) ?? "[]"
      }
      return json
    }

    // Reads and clears the queue ToggleKeyLockIntent writes (the Shortcuts
    // action a tag automation runs). The same read-and-delete shape as
    // drainPendingDreams: a corrupt file is deleted rather than failing on
    // every launch.
    AsyncFunction("drainPendingKeyScans") { () -> String in
      var json = "[]"
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingKeyScansFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        defer { try? FileManager.default.removeItem(at: fileURL) }
        guard let decoded = try? JSONDecoder().decode([PendingKeyScanPayload].self, from: data) else {
          return
        }
        guard let reencoded = try? JSONEncoder().encode(decoded) else { return }
        json = String(data: reencoded, encoding: .utf8) ?? "[]"
      }
      return json
    }

    // Reads and clears the queue StartWorkoutIntent and StartRoutineIntent
    // write ("start my workout", "start Push A"). The same read-and-delete
    // shape as drainPendingDoses: a corrupt file is deleted rather than failing
    // on every launch. Which entry acts, and what it starts, is decided in JS
    // (resolveQueuedWorkoutStart in src/utils/workoutSiri.ts).
    AsyncFunction("drainPendingWorkoutStarts") { () -> String in
      var json = "[]"
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(pendingWorkoutStartsFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        defer { try? FileManager.default.removeItem(at: fileURL) }
        guard let decoded = try? JSONDecoder().decode([PendingWorkoutStartPayload].self, from: data) else {
          return
        }
        guard let reencoded = try? JSONEncoder().encode(decoded) else { return }
        json = String(data: reencoded, encoding: .utf8) ?? "[]"
      }
      return json
    }

    // Reads and clears the taps the widget applied without opening the app
    // (CompleteTaskQuietlyIntent and CheckGroceryItemIntent). Handed back as
    // the file's own text rather than decoded here: parseQuietTaps in
    // src/utils/widgetQuietTaps.ts already drops anything malformed, and the
    // file is deleted whether or not it parses, so a corrupt one can't wedge
    // the drain on every launch.
    AsyncFunction("drainQuietTaps") { () -> String in
      var json = "[]"
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(quietTapsFileName)

        // The read and the delete are one coordinated write, so an append
        // (the widget's, or a watch tap queued by WatchSession) waits for the
        // delete and starts a fresh file, rather than landing between the two
        // and being deleted unread (coordinatedQueueWrite, WatchSession.swift).
        coordinatedQueueWrite(fileURL) { url in
          guard let data = try? Data(contentsOf: url) else { return }
          defer { try? FileManager.default.removeItem(at: url) }
          json = String(data: data, encoding: .utf8) ?? "[]"
          // Watch taps in what was just read stay "waiting" for the watch
          // until the snapshot that includes them is written.
          WatchSession.shared.noteDrained(data)
        }
      }
      return json
    }

    // Reads and clears the queue of recipe page URLs the share extension
    // (ShareViewController, in the TodoShareExtension process) captured from
    // another app's share sheet. Same read-and-delete shape as
    // drainPendingCompletions above and for the same reason: the extension can
    // only say "this page", since fetching it, extracting it and writing a
    // recipe row all need the app's database, its API key and the JS store
    // actions. See src/utils/sharedRecipeLinks.ts for what happens next.
    AsyncFunction("drainSharedLinks") { () -> [String] in
      var urls: [String] = []
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let containerURL = FileManager.default.containerURL(
          forSecurityApplicationGroupIdentifier: appGroupID
        ) else {
          return
        }

        let fileURL = containerURL
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(sharedLinksFileName)

        guard let data = try? Data(contentsOf: fileURL) else { return }
        guard let decoded = try? JSONDecoder().decode([String].self, from: data) else { return }
        urls = decoded
        try? FileManager.default.removeItem(at: fileURL)
      }
      return urls
    }

    // The screenshots and photos the share extension saved to be read for tasks,
    // oldest first. Unlike drainSharedLinks this leaves the files in place: the
    // app has to keep them until a person taps to read one (the read is an
    // Anthropic call billed to them) or discards it, so deleting on read would
    // lose a share made before the app next opened. See
    // src/hooks/useSharedTaskImages.ts.
    AsyncFunction("listSharedImages") { () -> [String] in
      var names: [String] = []
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let directoryURL = sharedTaskImagesDirectoryURL() else { return }
        let keys: [URLResourceKey] = [.creationDateKey]
        guard let files = try? FileManager.default.contentsOfDirectory(
          at: directoryURL, includingPropertiesForKeys: keys
        ) else { return }
        names = files
          .filter { $0.pathExtension.lowercased() == "jpg" }
          .sorted { a, b in
            let da = (try? a.resourceValues(forKeys: Set(keys)).creationDate) ?? .distantPast
            let db = (try? b.resourceValues(forKeys: Set(keys)).creationDate) ?? .distantPast
            return da < db
          }
          .map { $0.lastPathComponent }
      }
      return names
    }

    // One saved image as base64, or nil when it is gone (already discarded, or
    // pruned by the extension to make room for a newer one).
    AsyncFunction("readSharedImage") { (name: String) -> String? in
      var encoded: String?
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let fileURL = sharedTaskImageURL(named: name),
              let data = try? Data(contentsOf: fileURL)
        else { return }
        encoded = data.base64EncodedString()
      }
      return encoded
    }

    // The text of each calendar file the share extension saved, oldest first,
    // deleted as it is read. See src/utils/sharedCalendarFiles.ts.
    AsyncFunction("drainSharedCalendarFiles") { () -> [String] in
      var texts: [String] = []
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let directoryURL = FileManager.default
          .containerURL(forSecurityApplicationGroupIdentifier: appGroupID)?
          .appendingPathComponent("Library/Application Support", isDirectory: true)
          .appendingPathComponent(sharedCalendarDirectoryName, isDirectory: true),
          let files = try? FileManager.default.contentsOfDirectory(
            at: directoryURL, includingPropertiesForKeys: [.creationDateKey]
          )
        else { return }
        let ordered = files
          .filter { $0.pathExtension.lowercased() == "ics" }
          .sorted { a, b in
            let da = (try? a.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
            let db = (try? b.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
            return da < db
          }
        for fileURL in ordered {
          if let text = try? String(contentsOf: fileURL, encoding: .utf8) { texts.append(text) }
          try? FileManager.default.removeItem(at: fileURL)
        }
      }
      return texts
    }

    AsyncFunction("deleteSharedImage") { (name: String) -> Bool in
      var removed = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard let fileURL = sharedTaskImageURL(named: name) else { return }
        removed = (try? FileManager.default.removeItem(at: fileURL)) != nil
      }
      return removed
    }

    // ─── Live Activities (running timers) ─────────────────────────────────
    // Gated at iOS 17.0, not ActivityKit's own 16.1 floor: the widget
    // extension that renders TimerActivityAttributes is built at
    // IPHONEOS_DEPLOYMENT_TARGET 17.0 (plugins/withWidgetExtension.js), and
    // its Done button is a Button(intent:), which is 17.0-only. Starting an
    // activity on an older device would produce one the extension cannot
    // render at all — an invisible failure — so this refuses at the same
    // version the extension already requires.

    // Reconciles the native set of running-timer activities against the JS
    // side's desired set (see src/utils/liveActivity.ts) in one call, rather
    // than exposing separate start/end functions the JS side would have to
    // track native state to drive correctly — Activity<T>.activities is
    // already the source of truth for what's live, so the native side is
    // what reconciles against it. Bool means "the reconcile ran", not that
    // every requested activity actually started (Activity.request can fail
    // silently, same as the old link-tap activity).
    AsyncFunction("syncTimerLiveActivities") { (jsonRunsString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard #available(iOS 17.0, *) else { return }
        guard let data = jsonRunsString.data(using: .utf8) else { return }
        guard let runs = try? JSONDecoder().decode([TimerRunPayload].self, from: data) else { return }

        let existing = Activity<TimerActivityAttributes>.activities

        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
          // Can't start anything new, but still end whatever's left — a
          // setting flipped off (or Live Activities revoked in iOS Settings)
          // must not leave a stale one glued to the Lock Screen.
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        let runsByKey = Dictionary(runs.map { ($0.key, $0) }, uniquingKeysWith: { first, _ in first })

        // Keep an activity only while it still draws exactly its run
        // (`timerActivityMatches`), one per key. Everything else ends: a run
        // that stopped, one left behind by a previous app process, and one
        // whose run changed under the same key — "+1 min" or a restart on a
        // step timer, −15 s, +30 s or a restart on a rest — which used to be
        // kept on its key and went on counting down to the old end. A changed
        // run is still never updated in place (see TimerActivityAttributes'
        // header): it shows up as the old activity ending and a new one
        // starting below.
        var kept = Set<String>()
        for activity in existing {
          if let run = runsByKey[activity.attributes.key],
             !kept.contains(run.key),
             !hasEnded(activity.activityState),
             timerActivityMatches(activity.attributes, run) {
            kept.insert(run.key)
          } else {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
        }

        // Start every run that has no matching activity.
        for run in runs where !kept.contains(run.key) {
          kept.insert(run.key)
          let attributes = TimerActivityAttributes(
            key: run.key,
            kind: run.kind,
            itemId: run.itemId,
            title: run.title,
            subtitle: run.subtitle,
            symbolName: run.symbolName,
            startedAt: Date(timeIntervalSince1970: run.startedAtMs / 1000),
            hasTarget: run.targetEndMs != nil,
            targetEndAt: Date(timeIntervalSince1970: (run.targetEndMs ?? run.startedAtMs) / 1000)
          )
          let content = ActivityContent(state: TimerActivityAttributes.ContentState(), staleDate: nil)
          _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)
        }

        succeeded = true
      }
      return succeeded
    }
    .runOnQueue(.main)

    // ─── Live Activity (shopping trip) ────────────────────────────────────
    // Same iOS 17.0 gate as syncTimerLiveActivities, same reason: the widget
    // extension rendering TripActivityAttributes is built at
    // IPHONEOS_DEPLOYMENT_TARGET 17.0.

    // Reconciles the single "shopping trip" Live Activity against the JS
    // side's desired state (see src/utils/tripLiveActivity.ts) — same idea as
    // syncTimerLiveActivities, simplified for zero-or-one activity rather
    // than a keyed set, since at most one trip is ever active
    // (src/utils/activeTrip.ts). An empty string means "no trip wanted";
    // anything else decodes as a TripRunPayload.
    AsyncFunction("syncTripLiveActivity") { (jsonString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard #available(iOS 17.0, *) else { return }

        let existing = Activity<TripActivityAttributes>.activities

        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        guard
          !jsonString.isEmpty,
          let data = jsonString.data(using: .utf8),
          let run = try? JSONDecoder().decode(TripRunPayload.self, from: data)
        else {
          // No trip wanted — end whatever's left, same as a revoked
          // authorization above.
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        let startedAt = Date(timeIntervalSince1970: run.startedAtMs / 1000)

        // Already live for this exact trip — see TripActivityAttributes'
        // header for why nothing about an in-flight trip is ever pushed as
        // an update; a changed trip only ever shows up as the old activity
        // ending and a new one starting.
        if let current = existing.first, current.attributes.startedAt == startedAt {
          for stale in existing.dropFirst() {
            Task { await stale.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        for activity in existing {
          Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }
        let attributes = TripActivityAttributes(shopName: run.shopName, startedAt: startedAt)
        // The moment the app stops counting the trip as live (TRIP_MAX_MS
        // after it started), so the Lock Screen stops claiming it with nobody
        // having opened the app (#2937): `context.isStale` flips then, and
        // TripLiveActivity.swift draws the ended state off it. A second out at
        // the least, same as the focus activity's, so the flip is one
        // ActivityKit is still going to make rather than one it may have
        // missed. ActivityContent(state:staleDate:relevanceScore:) is iOS
        // 16.2+, inside the 17.0 gate above.
        let staleDate: Date? = run.staleAtMs.map {
          max(Date(timeIntervalSince1970: $0 / 1000), Date().addingTimeInterval(1))
        }
        let content = ActivityContent(state: TripActivityAttributes.ContentState(), staleDate: staleDate)
        _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)

        succeeded = true
      }
      return succeeded
    }
    .runOnQueue(.main)

    // ─── Live Activity (time to leave) ────────────────────────────────────
    // syncTripLiveActivity's shape again: zero-or-one activity, an empty
    // string meaning "none wanted", and a changed run showing up as the old
    // activity ending and a new one starting rather than an update. The stale
    // date is the leave-by time, so LeaveLiveActivity.swift flips to its
    // "Time to leave" state on its own with nothing pushed. See
    // src/utils/leaveLiveActivity.ts for when one is wanted.
    AsyncFunction("syncLeaveLiveActivity") { (jsonString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard #available(iOS 17.0, *) else { return }

        let existing = Activity<LeaveActivityAttributes>.activities

        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        guard
          !jsonString.isEmpty,
          let data = jsonString.data(using: .utf8),
          let run = try? JSONDecoder().decode(LeaveRunPayload.self, from: data)
        else {
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        let leaveAt = Date(timeIntervalSince1970: run.leaveAtMs / 1000)
        let startAt = Date(timeIntervalSince1970: run.startMs / 1000)

        // Already live for this exact event and time: keep it. A different
        // lead (an estimate arriving) changes `leaveAt` and so restarts it.
        if let current = existing.first,
           current.attributes.taskId == run.taskId,
           current.attributes.eventTitle == run.eventTitle,
           current.attributes.location == run.location,
           current.attributes.leaveAt == leaveAt,
           current.attributes.startAt == startAt {
          for stale in existing.dropFirst() {
            Task { await stale.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        for activity in existing {
          Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }
        let attributes = LeaveActivityAttributes(
          taskId: run.taskId,
          eventTitle: run.eventTitle,
          location: run.location,
          leaveAt: leaveAt,
          startAt: startAt
        )
        // A leave-by time already past gets a stale date a second out rather
        // than one in the past, the focus activity's reasoning: the flip is
        // then one ActivityKit is still going to make.
        let staleDate: Date? = run.staleAtMs.map {
          max(Date(timeIntervalSince1970: $0 / 1000), Date().addingTimeInterval(1))
        }
        let content = ActivityContent(state: LeaveActivityAttributes.ContentState(), staleDate: staleDate)
        _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)

        succeeded = true
      }
      return succeeded
    }
    .runOnQueue(.main)

    // ─── Live Activity (alarm coming up) ──────────────────────────────────
    // syncLeaveLiveActivity's shape: zero-or-one activity, an empty string
    // meaning "none wanted", a changed run being the old activity ending and a
    // new one starting. The start is the difference. A repeating alarm rings
    // while the app is closed, and ActivityKit refuses a start from the
    // background, so on iOS 26+ the activity is requested ahead of time with a
    // start date and the system starts it then (`Activity.request(...start:)`,
    // declared `static func request(attributes:content:pushType:style:
    // alertConfiguration:start:) throws`, iOS 26.0; the discussion says the
    // system starts it at that date even with the app in the background and
    // that an AlertConfiguration is required). Before iOS 26 it can only start
    // now, so it starts only once the app is open inside the lead window. A
    // pending activity is listed in `Activity.activities` like a live one
    // (`ActivityState.pending`), so it is matched and ended the same way.
    // The stale date is the ring time, which flips AlarmLiveActivity.swift to
    // its rang state with nothing pushed. See src/utils/alarmLiveActivity.ts.
    AsyncFunction("syncAlarmLiveActivity") { (jsonString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard #available(iOS 17.0, *) else { return }

        let existing = Activity<AlarmActivityAttributes>.activities.filter { !hasEnded($0.activityState) }

        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        guard
          !jsonString.isEmpty,
          let data = jsonString.data(using: .utf8),
          let run = try? JSONDecoder().decode(AlarmRunPayload.self, from: data)
        else {
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        let ringAt = Date(timeIntervalSince1970: run.ringAtMs / 1000)
        let startAt = Date(timeIntervalSince1970: run.startAtMs / 1000)

        // Already live or waiting for this exact ring: keep it.
        if let current = existing.first,
           current.attributes.alarmId == run.alarmId,
           current.attributes.title == run.title,
           sameInstant(current.attributes.ringAt, ms: run.ringAtMs),
           sameInstant(current.attributes.startAt, ms: run.startAtMs) {
          for stale in existing.dropFirst() {
            Task { await stale.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        for activity in existing {
          Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }
        // A ring already behind us has nothing to count down to.
        guard ringAt > Date() else {
          succeeded = true
          return
        }
        let attributes = AlarmActivityAttributes(
          alarmId: run.alarmId,
          title: run.title,
          ringAt: ringAt,
          startAt: startAt
        )
        let staleDate: Date? = run.staleAtMs.map {
          max(Date(timeIntervalSince1970: $0 / 1000), Date().addingTimeInterval(1))
        }
        let content = ActivityContent(state: AlarmActivityAttributes.ContentState(), staleDate: staleDate)

        if startAt > Date().addingTimeInterval(5) {
          // The window hasn't opened. Only iOS 26+ can be asked to start later.
          if #available(iOS 26.0, *) {
            let alert = AlertConfiguration(
              title: "Alarm in 10 minutes",
              body: "You can skip it today from the Lock Screen.",
              sound: .default
            )
            _ = try? Activity.request(
              attributes: attributes,
              content: content,
              pushType: nil,
              style: .standard,
              alertConfiguration: alert,
              start: startAt
            )
          }
        } else {
          _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)
        }

        succeeded = true
      }
      return succeeded
    }
    .runOnQueue(.main)

    // ─── Live Activity (focus session) ────────────────────────────────────
    // Same iOS 17.0 gate and same zero-or-one reconciliation as
    // syncTripLiveActivity above; an empty string means "no session wanted".
    // What differs is the comparison and the stale date:
    //
    //  • The existing activity is kept when its `key` matches, and `key` is
    //    the whole payload JSON-encoded (see src/utils/focusLiveActivity.ts),
    //    so any change at all — the step, the clock, the paused state, the
    //    task's title — restarts it. Nothing about a focus step is ever
    //    pushed as an update, same rule the other two activities keep.
    //  • `staleDate` is the step's own end, which is what makes
    //    `context.isStale` flip at the moment the step runs out with nothing
    //    pushed to it. FocusLiveActivity.swift draws its two states off that
    //    flag. A step that has already run out gets a stale date a second out
    //    rather than one in the past, so the flip is something ActivityKit is
    //    still going to do rather than something it may have missed; a paused
    //    step has no end to go stale at.
    AsyncFunction("syncFocusLiveActivity") { (jsonString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard #available(iOS 17.0, *) else { return }

        let existing = Activity<FocusActivityAttributes>.activities

        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        guard
          !jsonString.isEmpty,
          let data = jsonString.data(using: .utf8),
          let run = try? JSONDecoder().decode(FocusRunPayload.self, from: data)
        else {
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        if let current = existing.first, current.attributes.key == run.key {
          for stale in existing.dropFirst() {
            Task { await stale.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        for activity in existing {
          Task { await activity.end(nil, dismissalPolicy: .immediate) }
        }

        let startedAt = Date(timeIntervalSince1970: run.startedAtMs / 1000)
        let targetEndAt = Date(timeIntervalSince1970: run.targetEndMs / 1000)
        let attributes = FocusActivityAttributes(
          key: run.key,
          title: run.title,
          subtitle: run.subtitle,
          symbolName: run.symbolName,
          startedAt: startedAt,
          targetEndAt: targetEndAt,
          paused: run.paused,
          pausedRemaining: run.pausedRemaining,
          primaryLabel: run.primaryLabel,
          primaryUrl: run.primaryUrl,
          advanceLabel: run.advanceLabel,
          advanceUrl: run.advanceUrl,
          hideTimers: run.hideTimers
        )
        let staleDate: Date? = run.paused ? nil : max(targetEndAt, Date().addingTimeInterval(1))
        let content = ActivityContent(state: FocusActivityAttributes.ContentState(), staleDate: staleDate)
        _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)

        succeeded = true
      }
      return succeeded
    }
    .runOnQueue(.main)

    // ─── Live Activity (workout) ──────────────────────────────────────────
    // The same iOS 17.0 gate and zero-or-one shape as the three above, and an
    // empty string still means "none wanted". What differs is that an activity
    // already showing this session is **updated in place**: the first use of
    // `Activity.update` in the app. A workout's state changes on every set and
    // every weight stepped, and ending and requesting an activity that often
    // flickers and reorders the Lock Screen. See WorkoutActivityAttributes'
    // header and src/utils/workoutLiveActivity.ts.
    //
    //  • Kept: the one activity for this session (its id and start), not
    //    ended. Every other one ends: another session's, a duplicate, one left
    //    behind by a previous app process.
    //  • Updated only when what it draws changed: the payload's `key`, or
    //    whether the rest has run out. An unchanged sync sends nothing.
    //  • The stale date is the rest's end, so the card turns to "Rest is over"
    //    on its own at that moment, with the app closed, as the focus activity
    //    does. A state sent after the end says so itself (`restOver`) and takes
    //    no stale date, so the update can't turn the card back to a countdown.
    AsyncFunction("syncWorkoutLiveActivity") { (jsonString: String) -> Bool in
      var succeeded = false
      TodoWidgetExceptionCatcher.runCatchingExceptions {
        guard #available(iOS 17.0, *) else { return }

        let existing = Activity<WorkoutActivityAttributes>.activities

        guard ActivityAuthorizationInfo().areActivitiesEnabled else {
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        guard
          !jsonString.isEmpty,
          let data = jsonString.data(using: .utf8),
          let run = try? JSONDecoder().decode(WorkoutRunPayload.self, from: data)
        else {
          for activity in existing {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
          succeeded = true
          return
        }

        let now = Date()
        let restStartedAt = run.restStartedAtMs.map { Date(timeIntervalSince1970: $0 / 1000) }
        let restEndsAt = run.restEndsAtMs.map { Date(timeIntervalSince1970: $0 / 1000) }
        var restOver = false
        var staleDate: Date? = nil
        if run.phase == "rest", let end = restEndsAt {
          if end <= now {
            restOver = true
          } else {
            staleDate = max(end, now.addingTimeInterval(1))
          }
        }

        let state = WorkoutActivityAttributes.ContentState(
          key: run.key,
          phase: run.phase,
          title: run.title,
          subtitle: run.subtitle,
          compact: run.compact,
          restStartedAt: restStartedAt,
          restEndsAt: restEndsAt,
          restOver: restOver,
          primaryLabel: run.primaryLabel,
          primaryUrl: run.primaryUrl,
          primarySymbol: run.primarySymbol,
          secondaryLabel: run.secondaryLabel,
          secondaryUrl: run.secondaryUrl,
          overTitle: run.overTitle,
          overLabel: run.overLabel,
          overUrl: run.overUrl,
          overSymbol: run.overSymbol
        )
        let content = ActivityContent(state: state, staleDate: staleDate)

        var current: Activity<WorkoutActivityAttributes>? = nil
        for activity in existing {
          if current == nil,
             !hasEnded(activity.activityState),
             activity.attributes.sessionId == run.sessionId,
             sameInstant(activity.attributes.startedAt, ms: run.startedAtMs) {
            current = activity
          } else {
            Task { await activity.end(nil, dismissalPolicy: .immediate) }
          }
        }

        if let current = current {
          let shown = current.content.state
          if shown.key != state.key || shown.restOver != state.restOver {
            Task { await current.update(content) }
          }
        } else {
          let attributes = WorkoutActivityAttributes(
            sessionId: run.sessionId,
            startedAt: Date(timeIntervalSince1970: run.startedAtMs / 1000)
          )
          _ = try? Activity.request(attributes: attributes, content: content, pushType: nil)
        }

        succeeded = true
      }
      return succeeded
    }
    .runOnQueue(.main)
  }
}
