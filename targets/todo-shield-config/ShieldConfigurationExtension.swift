import ManagedSettings
import ManagedSettingsUI
import UIKit

/// What somebody sees when they open an app this app has blocked.
///
/// Without this they get the system's own shield, which says nothing at all —
/// so a person who missed their morning walk taps an app at 9am and gets a
/// blank wall, with no way to tell a block they set up from a bug. This is the
/// screen that answers "why".
///
/// **The layout is not ours.** `ManagedSettingsUI` is forty-six lines and holds
/// exactly two types: this data source and the `ShieldConfiguration` struct it
/// returns. There is no view, no view controller, no SwiftUI anywhere in the
/// framework. What a caller supplies is a blur style, a background colour, one
/// image, three labels and a button colour; iOS renders a fixed arrangement of
/// them. So nothing here is a design decision about placement — every screen
/// built this way, in every app, has the shape the system gives it, and the
/// only thing worth getting right is what the words say.
///
/// Two things it cannot do, both for the same reason every other extension here
/// can't: this is a separate process with no access to the app's SQLite, its
/// stores or its JS.
///
/// - **It cannot work out why the apps are blocked.** The app decides that on
///   every reconcile and leaves the answer in the App Group; this reads it. A
///   state it cannot read falls back to naming the app rather than guessing.
///   What it does decide is *which* of the live reasons to say: the screen is
///   drawn per app, so it says every reason whose groups hold this one
///   (`ScreenTimeShared.groupsHold`), and the lead reason only when none can be
///   matched. Saying the lead for every app is how an app held by a speed bump
///   came to read "Blocked by the Work list".
/// - **It cannot format against the user's own settings.** The app's 12/24-hour
///   preference isn't reachable, so the time is formatted with the system's,
///   which is the closest thing to the same answer and is what the rest of iOS
///   shows this person anyway.
///
/// The one thing it gets for free is the blocked app's name:
/// `Application.localizedDisplayName` is populated here, where the app itself
/// only ever sees opaque tokens.
class ShieldConfigurationExtension: ShieldConfigurationDataSource {
  override func configuration(shielding application: Application) -> ShieldConfiguration {
    shield(named: application.localizedDisplayName, holding: Held(application: application.token))
  }

  override func configuration(
    shielding application: Application,
    in category: ActivityCategory
  ) -> ShieldConfiguration {
    shield(
      named: application.localizedDisplayName,
      holding: Held(application: application.token, category: category.token)
    )
  }

  override func configuration(shielding webDomain: WebDomain) -> ShieldConfiguration {
    shield(named: webDomain.domain, holding: Held(webDomain: webDomain.token))
  }

  override func configuration(
    shielding webDomain: WebDomain,
    in category: ActivityCategory
  ) -> ShieldConfiguration {
    shield(named: webDomain.domain, holding: Held(webDomain: webDomain.token, category: category.token))
  }

  /// What this screen is being drawn for, as the tokens the groups' selections
  /// hold. Each is optional because iOS documents every one of them as such.
  private struct Held {
    var application: ApplicationToken? = nil
    var webDomain: WebDomainToken? = nil
    var category: ActivityCategoryToken? = nil
  }

  // ==== the screen ====

  private func shield(named name: String?, holding held: Held) -> ShieldConfiguration {
    ShieldConfiguration(
      backgroundBlurStyle: .systemMaterial,
      icon: Self.mark,
      title: ShieldConfiguration.Label(text: Self.title(for: name), color: .label),
      subtitle: ShieldConfiguration.Label(text: Self.subtitle(holding: held), color: .secondaryLabel),
      // Says what the button does and nothing else. The action extension is
      // what makes it do it — a configuration extension never hears about a
      // tap, which is why the two are separate targets.
      //
      // Fixed colours, never dynamic ones. The configuration is handed to the
      // system to draw, and `.label` on `.systemBackground` resolved to the
      // same colour there: a white pill with no readable text. The mark's own
      // gold and ink are the same in light and dark and have a high contrast
      // ratio, so the button reads in either appearance.
      primaryButtonLabel: ShieldConfiguration.Label(text: "Close", color: Self.ink),
      primaryButtonBackgroundColor: Self.gold
    )
  }

  /// `brand` and `onBrand` from `src/theme/index.ts`.
  private static let gold = UIColor(red: 1, green: 176.0 / 255.0, blue: 32.0 / 255.0, alpha: 1)
  private static let ink = UIColor(red: 23.0 / 255.0, green: 19.0 / 255.0, blue: 28.0 / 255.0, alpha: 1)

  /// The app's mark: two dots and a check on the gold tile.
  ///
  /// Drawn here rather than loaded, because an image would have to be an
  /// asset in this target's own bundle (no plugin copies one in), and a
  /// missing or wrongly-formatted one fails silently at render rather than at
  /// build. The coordinates are the app icon's (`beatMark()` in
  /// `scripts/generate-icon.js`), as fractions of the tile, and the colours
  /// are `brand`/`onBrand` from `src/theme/index.ts`: the same in light and
  /// dark, like the icon.
  private static let mark: UIImage = {
    let side: CGFloat = 64
    let format = UIGraphicsImageRendererFormat()
    format.scale = 3
    let renderer = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format)
    return renderer.image { _ in
      // Named, not `Self`: the class isn't final, and `Self` can't be used in a
      // stored property initializer.
      let gold = ShieldConfigurationExtension.gold
      let ink = ShieldConfigurationExtension.ink

      gold.setFill()
      UIBezierPath(roundedRect: CGRect(x: 0, y: 0, width: side, height: side), cornerRadius: side * 0.224).fill()

      ink.setFill()
      let dotRadius = side * 0.0608
      for x in [0.2108, 0.3918] as [CGFloat] {
        let center = CGPoint(x: side * x, y: side * 0.5965)
        UIBezierPath(ovalIn: CGRect(
          x: center.x - dotRadius, y: center.y - dotRadius,
          width: dotRadius * 2, height: dotRadius * 2
        )).fill()
      }

      let check = UIBezierPath()
      check.move(to: CGPoint(x: side * 0.5483, y: side * 0.517))
      check.addLine(to: CGPoint(x: side * 0.6333, y: side * 0.602))
      check.addLine(to: CGPoint(x: side * 0.7948, y: side * 0.398))
      check.lineWidth = side * 0.1105
      check.lineCapStyle = .round
      check.lineJoinStyle = .round
      ink.setStroke()
      check.stroke()
    }
  }()

  private static func title(for name: String?) -> String {
    guard let name, !name.isEmpty else { return "This app is blocked" }
    return "\(name) is blocked"
  }

  /// The reasons for this app: each live reason whose groups hold it, one per
  /// line in reading order, else, when nothing identifies the app, the lead reason the app wrote for the whole shield.
  private static func subtitle(holding held: Held) -> String {
    guard let state = ScreenTimeShared.readShieldState() else {
      return "dundundun is blocking it. Open dundundun to see why."
    }
    if #available(iOS 16.0, *) {
      // Every reason that holds it, one per line. Two reasons can hold the same
      // site (a schedule and a locked unlock sharing a category), and saying
      // only the first named a reason the person had not set up for it.
      var lines: [String] = []
      for candidate in candidates(state, now: Date()) where ScreenTimeShared.groupsHold(
        candidate.groupIds, application: held.application, webDomain: held.webDomain, category: held.category
      ) {
        if let line = sentence(reason: candidate.reason, untilIso: candidate.untilIso, detail: candidate.detail, groupIds: candidate.groupIds),
           !lines.contains(line) {
          lines.append(line)
        }
      }
      if !lines.isEmpty { return lines.joined(separator: "\n") }
      // Something identifies this app or site and no live reason holds it. The
      // lead reason is about other apps, and saying it here named a reason the
      // person had not set up for this one, so say only what is known.
      if held.application != nil || held.webDomain != nil || held.category != nil {
        return "dundundun is blocking it. Open dundundun to see why."
      }
    }
    return sentence(reason: state.reason, untilIso: state.untilIso, detail: state.detail) ?? fallback(state)
  }

  /// The order `shieldReasons` in `src/utils/appShield.ts` reads them in.
  private static let readingOrder = ["focus", "manual", "speedBump", "gate", "unlock", "penalty", "schedule", "key"]

  /// Every reason that may hold an app right now, in reading order: the ones
  /// the app wrote at its last reconcile that haven't run out, and the ones the
  /// monitor extension raised since with the app closed (a speed bump, a gate
  /// whose moment came, a schedule that opened). A reason in both lists is
  /// listed twice, which is harmless only while both word it the same: the
  /// sentence is deduplicated, so a schedule is skipped below when the app's
  /// entry already names it.
  private static func candidates(_ state: ShieldStateShared, now: Date) -> [ShieldReasonShared] {
    var list = (state.groups?.reasons ?? []).filter { entry in
      guard let end = entry.untilIso.flatMap(ScreenTimeShared.parseIso) else { return true }
      return end > now
    }
    if let live = ScreenTimeShared.readLiveSpeedBump(),
       let end = ScreenTimeShared.parseIso(live.endIso), end > now {
      list.append(ShieldReasonShared(reason: "speedBump", untilIso: live.endIso, detail: nil, groupIds: live.groupIds))
    }
    if let detail = state.pendingGateDetail, !detail.isEmpty,
       let groups = state.groups?.pendingGateGroupIds, !groups.isEmpty,
       let liveAt = ScreenTimeShared.parseIso(state.groups?.pendingGateLiveAtIso), liveAt <= now {
      list.append(ShieldReasonShared(reason: "gate", untilIso: nil, detail: detail, groupIds: groups))
    }
    for window in ScreenTimeShared.activeSchedules(now: now) {
      // The app's own entry for this list already says it, with an end time the
      // monitor's copy lacks. Adding this one too printed the list twice, once
      // "until 5:00 PM" and once without.
      if list.contains(where: { $0.reason == "schedule" && $0.detail == window.name }) { continue }
      list.append(ShieldReasonShared(reason: "schedule", untilIso: nil, detail: window.name, groupIds: window.heldGroupIds))
    }
    // Stable, so the app's own entries keep their order within a kind.
    let rank = { (reason: String) in readingOrder.firstIndex(of: reason) ?? readingOrder.count }
    return list.enumerated()
      .sorted { (rank($0.element.reason), $0.offset) < (rank($1.element.reason), $1.offset) }
      .map { $0.element }
  }

  /// The sentence for one reason, or nil for "none" or a reason this build
  /// doesn't know. `groupIds` is the speed bump's, for "this app" against
  /// "these apps"; nil reads the extension's own live record.
  private static func sentence(reason: String, untilIso: String?, detail: String?, groupIds: [String]? = nil) -> String? {
    switch reason {
    case "focus":
      return "A focus session is running. It unblocks when you pause or finish it."
    case "gate":
      // The whole sentence, written by the app rather than assembled here. A
      // gate can be one task or several, and picking between "isn't done yet"
      // and "are still to do" is the kind of thing that goes quietly wrong in
      // a file no test in this repo can reach — `gateSubtitle` in appGate.ts
      // does it where it can be checked. The penalty below keeps its sentence
      // on this side only because it needs a time in the reader's own locale,
      // which is the one thing the app cannot work out for this screen.
      return detail.flatMap { $0.isEmpty ? nil : $0 }
        ?? "A task has to be done first. Open dundundun to see which."
    case "unlock":
      // A locked unlock holds these until enough of the day's work is done. The
      // app writes the whole sentence (`unlockBlockSubtitle`), as for a gate.
      return detail.flatMap { $0.isEmpty ? nil : $0 }
        ?? "Locked until enough of today’s work is done."
    case "key":
      // A tag locked these, and only the tag ends it. The app writes the whole
      // sentence, for the same reason a gate does: a fixed line here would be a
      // copy of words that belong to the app and nothing in this target can be
      // tested against them.
      return detail.flatMap { $0.isEmpty ? nil : $0 }
        ?? "Locked until you tap your key tag."
    case "schedule":
      let name = detail.flatMap { $0.isEmpty ? nil : $0 }
      let until = untilIso.flatMap(Self.timeLabel)
      switch (name, until) {
      case let (name?, until?): return "Blocked by the \(name) list until \(until)."
      case let (name?, nil): return "Blocked by the \(name) list."
      case let (nil, until?): return "Blocked by a schedule until \(until)."
      case (nil, nil): return "Blocked by a schedule."
      }
    case "manual":
      // A block the person started themselves. Only the time is on this side;
      // the app writes no detail for it.
      if let until = untilIso.flatMap(Self.timeLabel) {
        return "You started this block. It ends at \(until)."
      }
      return "You started this block."
    case "speedBump":
      // A speed bump the app has seen. Only the time is on this side.
      return Self.speedBumpSubtitle(until: untilIso.flatMap(Self.timeLabel), groupIds: groupIds)
    case "penalty":
      let cause = detail.flatMap { $0.isEmpty ? nil : $0 }
      let until = untilIso.flatMap(Self.timeLabel)
      switch (cause, until) {
      case let (cause?, until?):
        return "\(cause) wasn’t done in time. This ends at \(until)."
      case let (cause?, nil):
        return "\(cause) wasn’t done in time."
      case let (nil, until?):
        return "A task wasn’t done in time. This ends at \(until)."
      case (nil, nil):
        return "A task wasn’t done in time."
      }
    default:
      return nil
    }
  }

  /// No reason the app wrote applies: say what the extensions raised on their
  /// own, else that the app will sort it out.
  private static func fallback(_ state: ShieldStateShared) -> String {
    // A gate the monitor extension raised while the app was closed lands
    // here, and it is the common case rather than an edge: the app's last
    // reconcile wrote "none" because nothing wanted the shield *then*, and
    // armed a window for the gate that was coming. `pendingGateDetail` is the
    // sentence it wrote for exactly this screen, so prefer it over the
    // fallback below — otherwise the one block somebody can act on right now
    // is the one that refuses to say what it wants.
    if let pending = state.pendingGateDetail, !pending.isEmpty { return pending }
    // A speed bump raised by the monitor extension, which the app has not seen
    // yet: the extension writes its own record and not the shield state.
    if let live = ScreenTimeShared.readLiveSpeedBump(),
       let end = ScreenTimeShared.parseIso(live.endIso), end > Date() {
      return Self.speedBumpSubtitle(until: Self.timeLabel(live.endIso))
    }
    // A schedule that opened while the app was closed lands here too: the
    // app's last reconcile wrote "none" because the window wasn't open yet,
    // and the monitor raised the shield from the schedules file.
    if let window = ScreenTimeShared.activeSchedules(now: Date()).first {
      if let name = window.name, !name.isEmpty { return "Blocked by the \(name) list." }
      return "Blocked by a schedule."
    }
    // The shield is up but the app's last reconcile says nothing wants it —
    // a state the app's own next foreground resolves by lifting it. Saying
    // so is better than claiming a reason that isn't there.
    return "dundundun is blocking it. Open dundundun to see why."
  }

  /// The speed bump sentence, singular when the group it blocks holds exactly
  /// one thing. The group comes from the extension's own live record; when that
  /// is missing (the app wrote the state first) or unreadable, it stays plural,
  /// which is right for any group and only clumsy for a one-app one.
  private static func speedBumpSubtitle(until: String?, groupIds: [String]? = nil) -> String {
    var single = false
    if #available(iOS 16.0, *), let groups = groupIds ?? ScreenTimeShared.readLiveSpeedBump()?.groupIds {
      single = ScreenTimeShared.selectionItemCount(groupIds: groups) == 1
    }
    let used = single ? "You’ve used this app a lot today." : "You’ve used these apps a lot today."
    guard let until else { return used }
    return "\(used) \(single ? "It’s" : "They’re") blocked until \(until)."
  }

  /// The block's end as a local clock time, or nil if the stored instant can't
  /// be read. Both ISO forms are tried because the app writes whichever
  /// `Date.toISOString()` produced, and a subtitle that silently drops the time
  /// is the one part of this screen somebody actually needs.
  private static func timeLabel(_ iso: String) -> String? {
    let withFraction = ISO8601DateFormatter()
    withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let date = withFraction.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else {
      return nil
    }
    let formatter = DateFormatter()
    formatter.timeStyle = .short
    formatter.dateStyle = .none
    return formatter.string(from: date)
  }
}
