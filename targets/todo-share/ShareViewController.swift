import UIKit
import ImageIO

// The share-sheet entry point: "dundundun" in any app's Share menu, for a
// recipe page the user is looking at (NYT Cooking, Serious Eats, a blog), or for
// a screenshot or photo to read tasks from.
//
// All this target does is capture the URL and hand it to the app through the
// App Group — it deliberately does no fetching, no extraction and no writing to
// the recipe database. Everything downstream of "which page" needs things this
// process doesn't have: the SQLite file lives in the app container, the
// extraction is an Anthropic call keyed on a token in the app's keychain, and
// the recipe row has to go through the normal store action so it can't drift
// from the type. A share extension is also memory-capped hard enough that a
// 2MB recipe page read into one string is a real risk of being killed mid-write.
//
// So: append to a queue, say so, get out of the way. The app drains the queue on
// its next launch or foreground (see src/utils/sharedRecipeLinks.ts) and runs the
// same import a pasted link already gets.
class ShareViewController: UIViewController {
  // How long the confirmation card stays up before the sheet dismisses itself.
  // Long enough to read four words, short enough that nobody reaches for a
  // Close button that isn't there.
  private static let dismissDelay: TimeInterval = 1.2

  override func viewDidLoad() {
    super.viewDidLoad()
    // Nothing dims the host app behind a custom share extension the way it does
    // behind a compose sheet, so the card would otherwise float over a fully lit
    // recipe page and read as part of it. `colors.backdrop`'s job, at its value.
    view.backgroundColor = UIColor.black.withAlphaComponent(0.4)

    // A calendar file is tried first: a file attachment also reads as a `public.url`
    // (a file:// one, which `isWebURL` refuses), and it must not fall through to
    // the image check as "neither".
    saveSharedCalendarFile { [weak self] sawCalendar, savedCalendar in
      guard let self else { return }
      if sawCalendar {
        self.finish(
          title: savedCalendar ? "Saved to dundundun" : "Couldn’t save that",
          detail: savedCalendar
            ? "Open dundundun to add the event to your calendar."
            : "That file isn’t a calendar event."
        )
        return
      }
      self.handleLinkOrImage()
    }
  }

  private func handleLinkOrImage() {
    extractSharedURL { [weak self] url in
      guard let self else { return }
      if let url {
        let saved = SharedRecipeQueue.append(url)
        self.finish(
          title: saved ? "Saved to dundundun" : "Couldn’t save that",
          detail: saved ? "Open dundundun to import the recipe." : "Couldn’t save that web address."
        )
        return
      }
      // No address in the share: a screenshot or photo, to be read for tasks.
      // Tried second so a page shared with a preview image keeps going to the
      // recipe queue it always has.
      self.saveSharedImage { sawImage, saved in
        if sawImage {
          self.finish(
            title: saved ? "Saved to dundundun" : "Couldn’t save that",
            detail: saved
              ? "Open dundundun to read the tasks in it."
              : "That image couldn’t be saved."
          )
        } else {
          self.finish(
            title: "Couldn’t save that",
            detail: "That share didn’t include a web address, an image or a calendar event."
          )
        }
      }
    }
  }

  private func finish(title: String, detail: String) {
    showCard(title: title, detail: detail)
    DispatchQueue.main.asyncAfter(deadline: .now() + Self.dismissDelay) {
      self.extensionContext?.completeRequest(returningItems: nil)
    }
  }

  // MARK: - Reading the share

  /// The first web address in the share, from either a `public.url` attachment
  /// or a `public.plain-text` one that happens to contain a link.
  ///
  /// Both are needed. Apps that share a page properly attach a URL, but plenty
  /// share a string like "Sheet-Pan Chicken https://cooking.nytimes.com/…"
  /// instead, and the extension's activation rule accepts text for exactly that
  /// case — matching on `public.url` alone would put dundundun in those apps'
  /// share sheets and then fail on every tap.
  ///
  /// `completion` is always called, on the main queue, exactly once.
  private func extractSharedURL(completion: @escaping (URL?) -> Void) {
    let attachments = (extensionContext?.inputItems as? [NSExtensionItem] ?? [])
      .flatMap { $0.attachments ?? [] }

    func finish(_ url: URL?) {
      DispatchQueue.main.async { completion(url) }
    }

    // Walks the attachments in order, taking the first that yields a usable
    // address. Recursive rather than a loop because loadItem is asynchronous —
    // a share carrying a URL *and* a text blurb hands back two providers and
    // there's no telling which resolves first.
    func tryAttachment(at index: Int) {
      guard index < attachments.count else { return finish(nil) }
      let provider = attachments[index]

      if provider.hasItemConformingToTypeIdentifier(Self.urlType) {
        provider.loadItem(forTypeIdentifier: Self.urlType, options: nil) { item, _ in
          if let url = item as? URL, Self.isWebURL(url) {
            finish(url)
          } else {
            tryAttachment(at: index + 1)
          }
        }
        return
      }

      if provider.hasItemConformingToTypeIdentifier(Self.textType) {
        provider.loadItem(forTypeIdentifier: Self.textType, options: nil) { item, _ in
          if let text = item as? String, let url = Self.firstWebURL(in: text) {
            finish(url)
          } else {
            tryAttachment(at: index + 1)
          }
        }
        return
      }

      tryAttachment(at: index + 1)
    }

    tryAttachment(at: 0)
  }

  // Literal UTI strings rather than `UTType.url.identifier` so this target needs
  // no UniformTypeIdentifiers import (iOS 14+) and no MobileCoreServices
  // deprecation dance. The strings are the stable public identifiers either
  // spelling resolves to.
  private static let urlType = "public.url"
  private static let textType = "public.plain-text"
  private static let imageType = "public.image"
  // How many images one share may carry. Matches the activation rule's MaxCount in
  // plugins/withShareExtension.js, and MAX_SHARED_IMAGES_PER_READ in the app.
  private static let maxImages = 5

  /// Rejects the `file://` URLs a share of a downloaded page or a photo carries.
  /// Only something fetchable over the network is worth queueing — the app has
  /// no way to read a file in this extension's sandbox once it's gone.
  private static func isWebURL(_ url: URL) -> Bool {
    guard let scheme = url.scheme?.lowercased() else { return false }
    return scheme == "http" || scheme == "https"
  }

  private static func firstWebURL(in text: String) -> URL? {
    guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
    else { return nil }
    let range = NSRange(text.startIndex..., in: text)
    for match in detector.matches(in: text, options: [], range: range) {
      if let url = match.url, isWebURL(url) { return url }
    }
    return nil
  }

  /// Saves every image attachment, up to `maxImages`. `completion(sawImage, saved)`
  /// is always called, on the main queue, exactly once: `sawImage` is whether the
  /// share had an image at all, so a share of neither kind can say so, and
  /// `saved` is whether every one of them was saved.
  ///
  /// A share can hand an image over as a file URL, as raw data or as a
  /// `UIImage`, depending on the app, so all three are read. Each goes through
  /// ImageIO's thumbnailer (see SharedTaskImageQueue) rather than being decoded
  /// whole. They load one after another, not at once, so at most one image is in
  /// memory in an extension with a hard cap.
  private func saveSharedImage(completion: @escaping (Bool, Bool) -> Void) {
    let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? [])
      .flatMap { $0.attachments ?? [] }
      .filter { $0.hasItemConformingToTypeIdentifier(Self.imageType) }
      .prefix(Self.maxImages)

    func finish(_ sawImage: Bool, _ saved: Bool) {
      DispatchQueue.main.async { completion(sawImage, saved) }
    }

    guard !providers.isEmpty else { return finish(false, false) }

    let queue = Array(providers)
    var allSaved = true

    // Recursive rather than a loop because loadItem is asynchronous.
    func saveImage(at index: Int) {
      guard index < queue.count else { return finish(true, allSaved) }
      queue[index].loadItem(forTypeIdentifier: Self.imageType, options: nil) { item, _ in
        var saved = false
        if let url = item as? URL, let source = CGImageSourceCreateWithURL(url as CFURL, nil) {
          saved = SharedTaskImageQueue.save(source)
        } else if let data = item as? Data, let source = CGImageSourceCreateWithData(data as CFData, nil) {
          saved = SharedTaskImageQueue.save(source)
        } else if let image = item as? UIImage {
          saved = SharedTaskImageQueue.save(image)
        }
        if !saved { allSaved = false }
        saveImage(at: index + 1)
      }
    }

    saveImage(at: 0)
  }

  private static let calendarType = "public.calendar-event"

  /// Saves the first calendar (.ics) file in the share. `completion(sawCalendar,
  /// saved)` is always called, on the main queue, exactly once. A file arrives as a
  /// file URL or as raw data, depending on the app, so both are read.
  private func saveSharedCalendarFile(completion: @escaping (Bool, Bool) -> Void) {
    let provider = (extensionContext?.inputItems as? [NSExtensionItem] ?? [])
      .flatMap { $0.attachments ?? [] }
      .first { $0.hasItemConformingToTypeIdentifier(Self.calendarType) }

    func finish(_ sawCalendar: Bool, _ saved: Bool) {
      DispatchQueue.main.async { completion(sawCalendar, saved) }
    }

    guard let provider else { return finish(false, false) }
    provider.loadItem(forTypeIdentifier: Self.calendarType, options: nil) { item, _ in
      if let url = item as? URL, let data = try? Data(contentsOf: url) {
        finish(true, SharedCalendarQueue.save(data))
      } else if let data = item as? Data {
        finish(true, SharedCalendarQueue.save(data))
      } else {
        finish(true, false)
      }
    }
  }

  // MARK: - Confirmation card

  /// A color that follows the system appearance the way every other surface does.
  private static func themed(light: Int, dark: Int) -> UIColor {
    UIColor { traits in
      let hex = traits.userInterfaceStyle == .dark ? dark : light
      return UIColor(
        red: CGFloat((hex >> 16) & 0xFF) / 255,
        green: CGFloat((hex >> 8) & 0xFF) / 255,
        blue: CGFloat(hex & 0xFF) / 255,
        alpha: 1
      )
    }
  }

  // `bgSecondary`, `text` and `textSecondary` from src/theme/index.ts, hardcoded
  // because a separate Xcode target can't reach the JS theme.
  // `widgetPalette.test.ts` fails when one stops matching.
  private static let bgSecondary = themed(light: 0xF6F4F7, dark: 0x221C29)
  private static let text = themed(light: 0x17131C, dark: 0xF7F3EE)
  private static let textSecondary = themed(light: 0x564F5F, dark: 0xB8B0BF)

  /// A card matching the app's own `CardSheet` closely enough not to look like a
  /// different product: its colors above, `radius.lg`, `font.md`/`font.sm`.
  /// Named `showCard` rather than `present` so it can't be confused at a glance
  /// with `UIViewController.present(_:animated:completion:)`, which it is not.
  private func showCard(title: String, detail: String) {
    let card = UIView()
    card.translatesAutoresizingMaskIntoConstraints = false
    card.backgroundColor = Self.bgSecondary
    card.layer.cornerRadius = 16

    let titleLabel = UILabel()
    titleLabel.text = title
    titleLabel.font = .systemFont(ofSize: 17, weight: .semibold)
    titleLabel.textColor = Self.text
    titleLabel.textAlignment = .center
    titleLabel.numberOfLines = 0

    let detailLabel = UILabel()
    detailLabel.text = detail
    detailLabel.font = .systemFont(ofSize: 15, weight: .regular)
    detailLabel.textColor = Self.textSecondary
    detailLabel.textAlignment = .center
    detailLabel.numberOfLines = 0

    let stack = UIStackView(arrangedSubviews: [titleLabel, detailLabel])
    stack.axis = .vertical
    stack.spacing = 4
    stack.translatesAutoresizingMaskIntoConstraints = false

    card.addSubview(stack)
    view.addSubview(card)

    NSLayoutConstraint.activate([
      card.centerXAnchor.constraint(equalTo: view.centerXAnchor),
      card.centerYAnchor.constraint(equalTo: view.centerYAnchor),
      card.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 32),
      stack.topAnchor.constraint(equalTo: card.topAnchor, constant: 20),
      stack.bottomAnchor.constraint(equalTo: card.bottomAnchor, constant: -20),
      stack.leadingAnchor.constraint(equalTo: card.leadingAnchor, constant: 24),
      stack.trailingAnchor.constraint(equalTo: card.trailingAnchor, constant: -24),
    ])
  }
}
