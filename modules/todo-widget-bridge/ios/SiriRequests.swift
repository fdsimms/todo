import AppIntents
import Foundation
import UIKit

// How a Siri tool gets an answer out of the app.
//
// The other intents here only ever left a note: they appended to a queue file
// and opened the app, which acted on it once it was in front. That can't say
// anything back, and "What's next today?" is nothing but the answer.
//
// So a tool asks and waits. The intents compile into the app and iOS runs them
// in the app's own process, starting it in the background when it isn't
// running, so the request never has to leave memory: `ask` holds it here and
// posts `.todoSiriRequest`; the module passes that to JS as `onSiriRequest`;
// JS takes what is waiting (`take`), answers it from the real stores
// (src/utils/siriRun.ts) and hands the words back (`reply`), which resumes the
// intent. It is WatchSession.swift's wake-up with a reply on the end, and a
// cold launch works the same way: the request is still here when JS first
// listens, and the module sends the event again.
//
// **Taking a request is what commits to it.** JS that never took one can't
// have acted on it, so when the wait runs out the request is withdrawn and
// Siri can say truthfully that nothing changed. One that was taken may be half
// done, so it gets a little longer and then the honest answer is to go and look.
//
// Written without a compiler. The AppIntents calls were checked against
// Apple's documentation; a build is the first check on the rest.

extension Notification.Name {
  /// Posted when a request is waiting, so a running app can take it at once.
  static let todoSiriRequest = Notification.Name("todoSiriRequest")
}

/// One thing asked of the app: `SiriRequest` in src/utils/siriRequests.ts,
/// which says what each kind needs. A field left nil is left out of the JSON.
struct SiriRequest: Encodable {
  var id = UUID().uuidString
  let kind: String
  var queue: String? = nil
  var title: String? = nil
  var project: String? = nil
  var when: String? = nil
  var task: String? = nil
  var amount: Int? = nil
  var person: String? = nil
  var idea: String? = nil
  var medicationId: String? = nil
  var name: String? = nil
  var slot: String? = nil
  var day: String? = nil
  var nutrient: String? = nil
  var move: String? = nil
  var ingredient: String? = nil
  var item: String? = nil
  var reps: Int? = nil
  var weight: Double? = nil
  /// The option picked, when the first try had several matches.
  var chosen: String? = nil

  /// The same request again, for the option that was picked.
  func choosing(_ optionId: String) -> SiriRequest {
    var copy = self
    copy.id = UUID().uuidString
    copy.chosen = optionId
    return copy
  }
}

/// `SiriReply` in src/utils/siriRequests.ts.
struct SiriReply: Decodable {
  struct Option: Decodable {
    let id: String
    let label: String
  }

  /// Empty for a capture that was already saved when the app looked.
  let say: String
  let options: [Option]?
}

enum SiriOutcome {
  case reply(SiriReply)
  /// The app never took it, so nothing was done and nothing will be.
  case notTaken
  /// The app took it and didn't come back in time.
  case noAnswer
}

final class SiriRequests {
  static let shared = SiriRequests()

  /// How long the app has to take a request. A cold launch has to load the
  /// bundle and open the database first, which is most of this.
  private static let takeSeconds: TimeInterval = 12
  /// How much longer one it took is waited for. The two together stay inside
  /// the thirty seconds or so iOS gives an intent.
  private static let answerSeconds: TimeInterval = 6
  /// How long the app is kept awake after the last answer, for what follows
  /// one: the widget's snapshot, a Live Activity, a write to Health.
  private static let settleSeconds: TimeInterval = 5

  private struct Waiting {
    let json: String
    /// Nil when nobody is waiting for the words (`tell`).
    let continuation: CheckedContinuation<SiriOutcome, Never>?
    var taken = false
  }

  /// Everything below is read and written on this queue, and leaving `waiting`
  /// is what stops a continuation being resumed twice.
  private let queue = DispatchQueue(label: "com.fdsimms.dundundun.siri-requests")
  private var waiting: [String: Waiting] = [:]
  private var order: [String] = []

  /// Main thread only.
  private var backgroundTask: UIBackgroundTaskIdentifier = .invalid

  /// Asks the app, and waits for the answer.
  func ask(_ request: SiriRequest) async -> SiriOutcome {
    guard let json = Self.encode(request) else { return .notTaken }
    let id = request.id
    return await withCheckedContinuation { continuation in
      self.add(id, Waiting(json: json, continuation: continuation))
    }
  }

  /// Asks without waiting, for an intent that has already opened the app: with
  /// the app in front there may be no "came to the front" for it to act on.
  func tell(_ request: SiriRequest) {
    guard let json = Self.encode(request) else { return }
    add(request.id, Waiting(json: json, continuation: nil))
  }

  /// The requests nobody has taken, as a JSON array, oldest first.
  func take() -> String {
    queue.sync {
      let ids = order.filter { waiting[$0]?.taken == false }
      for id in ids { waiting[id]?.taken = true }
      return "[" + ids.compactMap { waiting[$0]?.json }.joined(separator: ",") + "]"
    }
  }

  /// Hands an answer to the intent waiting for it. False when it had given up.
  func reply(_ id: String, _ json: String) -> Bool {
    let outcome: SiriOutcome
    if let data = json.data(using: .utf8), let reply = try? JSONDecoder().decode(SiriReply.self, from: data) {
      outcome = .reply(reply)
    } else {
      outcome = .noAnswer
    }
    return queue.sync { settle(id, outcome) }
  }

  /// Whether a request is waiting that JS hasn't taken. The module asks when
  /// JS first listens, to send the event it was too late for.
  func hasUntaken() -> Bool {
    queue.sync { waiting.values.contains { !$0.taken } }
  }

  private func add(_ id: String, _ request: Waiting) {
    holdBackgroundTime()
    queue.async {
      self.waiting[id] = request
      self.order.append(id)
      // From the main thread, so an observer never runs while this queue is held.
      DispatchQueue.main.async {
        NotificationCenter.default.post(name: .todoSiriRequest, object: nil)
      }
      self.queue.asyncAfter(deadline: .now() + Self.takeSeconds) {
        guard self.waiting[id]?.taken == true else {
          _ = self.settle(id, .notTaken)
          return
        }
        self.queue.asyncAfter(deadline: .now() + Self.answerSeconds) {
          _ = self.settle(id, .noAnswer)
        }
      }
    }
  }

  /// Runs on `queue`. False when the request had already been settled.
  private func settle(_ id: String, _ outcome: SiriOutcome) -> Bool {
    guard let request = waiting.removeValue(forKey: id) else { return false }
    order.removeAll { $0 == id }
    request.continuation?.resume(returning: outcome)
    if waiting.isEmpty {
      DispatchQueue.main.asyncAfter(deadline: .now() + Self.settleSeconds) {
        // Another request may have started since, and ends the time itself.
        guard self.queue.sync(execute: { self.waiting.isEmpty }) else { return }
        self.endBackgroundTime()
      }
    }
    return true
  }

  private static func encode(_ request: SiriRequest) -> String? {
    guard let data = try? JSONEncoder().encode(request) else { return nil }
    return String(data: data, encoding: .utf8)
  }

  /// Asks iOS for time beyond the intent's own, which ends with the answer.
  private func holdBackgroundTime() {
    DispatchQueue.main.async {
      guard self.backgroundTask == .invalid,
            UIApplication.shared.applicationState != .active else { return }
      self.backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "Answer Siri") {
        self.endBackgroundTime()
      }
    }
  }

  /// Main thread only.
  private func endBackgroundTime() {
    guard backgroundTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(backgroundTask)
    backgroundTask = .invalid
  }
}

// ==== What the intents say ====

/// Words made at run time, as a dialog. Through a `LocalizedStringResource`
/// with the text as its argument, so a "%" in a task's name is only text.
func siriDialog(_ say: String) -> IntentDialog {
  let line: LocalizedStringResource = "\(say)"
  return IntentDialog(line)
}

/// Asks the app, and when several things match, has `pick` ask which one and
/// asks again. `pick` is the intent's own parameter asking
/// (`$task.requestDisambiguation`), which is why it is handed in.
func siriAnswer(
  _ request: SiriRequest,
  pick: ([String], IntentDialog) async throws -> String
) async throws -> SiriOutcome {
  let first = await SiriRequests.shared.ask(request)
  guard case .reply(let question) = first, let options = question.options, !options.isEmpty else {
    return first
  }
  // The app never gives two options the same label (`optionsFor`, siriNames.ts).
  let label = try await pick(options.map { $0.label }, siriDialog(question.say))
  guard let picked = options.first(where: { $0.label == label }) else {
    return .reply(SiriReply(say: "dundundun couldn’t tell which one you meant, so nothing changed.", options: nil))
  }
  return await SiriRequests.shared.ask(request.choosing(picked.id))
}

/// What to say for an outcome that changed something, or was only a question.
func siriWords(_ outcome: SiriOutcome) -> String {
  switch outcome {
  case .reply(let reply):
    return reply.say
  case .notTaken:
    return "dundundun didn’t answer, and nothing was changed. Try again, or open the app."
  case .noAnswer:
    return "dundundun took too long to answer. Open it to check whether this went through."
  }
}

/// For an intent that has just written to a queue file: has the app apply it
/// now, and says what it came to. `done` is what it came to when the app had
/// already applied it. Nothing here can lose the entry: with no answer at all
/// it is still in the file, and is applied when the app next opens.
func siriCapture(_ queue: String, done: String) async -> String {
  let outcome = await SiriRequests.shared.ask(SiriRequest(kind: "capture", queue: queue))
  guard case .reply(let reply) = outcome else {
    return "Saved. It’ll be in dundundun the next time you open it."
  }
  return reply.say.isEmpty ? done : reply.say
}
