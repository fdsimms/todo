import ExpoModulesCore
import UIKit

// Covers the app's window the moment a `dundundun://` link opens it while it is
// already running (a widget tile, a Live Activity button, a Shortcut), so the
// screen the app was left on is never shown while JS wakes up and navigates.
//
// On a warm launch iOS brings the app forward with its live view hierarchy
// as it was left, and nothing runs in JS until the thread resumes, receives the
// `url` event and the navigation commits (src/utils/linkLanding.ts, "Warm
// launch"). That gap is the old screen followed by the destination. A view
// added to the window from the app delegate's openURL callback is on the main
// thread before any of that and is on screen before the old screen is
// presented, the same reasoning as todo-privacy-shield.
//
// **The cover is taken off by JS** (`release`, after the link's navigation has
// painted) **and by a backstop** here, so a link that JS never answers (a
// demo hold, a JS thread that is stuck) cannot leave the app behind it.
//
// Only while JS is alive. On a cold launch the module doesn't exist yet when
// the URL arrives, so there is nothing to cover and `launchSplash` already
// holds the splash up (linkLanding.ts). `jsAlive` is that check.
//
// Written without a compiler, like the other bridges here. Every call is plain
// UIKit; the subscriber callback is the one ExpoAppDelegateSubscriberManager
// forwards (`application(_:open:options:)`).
enum LinkCover {
  /// The scheme this app's links use (app.json `scheme`).
  static let scheme = "dundundun"
  /// How long the cover may stay up with no word from JS.
  static let backstop: TimeInterval = 1.5
  static let fadeOut: TimeInterval = 0.18

  /// Set by the module once JS is running. A URL that arrives before it is a
  /// cold launch.
  static var jsAlive = false
  /// The theme's page color, handed over from JS. Nil follows the system.
  static var color: UIColor?

  private static var view: UIView?
  private static var backstopWork: DispatchWorkItem?

  static func cover() {
    guard jsAlive, view == nil, let window = hostWindow() else { return }
    let cover = UIView(frame: window.bounds)
    cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    cover.backgroundColor = color ?? .systemBackground
    // Nothing to tap, and nothing that swallows a tap if it is still up.
    cover.isUserInteractionEnabled = false
    // Above every presented view controller's container, whatever presents later.
    cover.layer.zPosition = .greatestFiniteMagnitude
    window.addSubview(cover)
    view = cover

    let work = DispatchWorkItem { release() }
    backstopWork = work
    DispatchQueue.main.asyncAfter(deadline: .now() + backstop, execute: work)
  }

  static func release() {
    backstopWork?.cancel()
    backstopWork = nil
    guard let cover = view else { return }
    view = nil
    UIView.animate(withDuration: fadeOut, animations: { cover.alpha = 0 }, completion: { _ in
      cover.removeFromSuperview()
    })
  }

  /// The window showing something. Not filtered on the scene being
  /// foreground-active: this runs as the app comes forward.
  private static func hostWindow() -> UIWindow? {
    return UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .compactMap { $0.keyWindow }
      .first
  }

  static func parse(_ hex: String) -> UIColor? {
    var s = hex.trimmingCharacters(in: .whitespaces)
    if s.hasPrefix("#") { s.removeFirst() }
    guard s.count == 6, let value = UInt32(s, radix: 16) else { return nil }
    return UIColor(
      red: CGFloat((value >> 16) & 0xFF) / 255,
      green: CGFloat((value >> 8) & 0xFF) / 255,
      blue: CGFloat(value & 0xFF) / 255,
      alpha: 1
    )
  }
}

public class TodoLinkCoverModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TodoLinkCover")

    OnCreate {
      DispatchQueue.main.async { LinkCover.jsAlive = true }
    }

    // UIKit, so hopped to the main queue like the privacy shield's setEnabled.
    // The queue is FIFO, so a release right after a color still lands in order.
    Function("setColor") { (hex: String) in
      DispatchQueue.main.async { LinkCover.color = LinkCover.parse(hex) }
    }

    Function("release") { () in
      DispatchQueue.main.async { LinkCover.release() }
    }
  }
}

public class TodoLinkCoverAppDelegate: ExpoAppDelegateSubscriber {
  // Returns false: the cover handles nothing, so React Native's Linking and the
  // other subscribers still get the URL. The manager ORs the answers.
  public func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    if url.scheme?.lowercased() == LinkCover.scheme {
      LinkCover.cover()
    }
    return false
  }
}
