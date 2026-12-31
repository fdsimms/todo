---
paths:
  - "modules/**"
  - "targets/**"
  - "plugins/**"
  - "patches/**"
  - "app.json"
  - "eas.json"
  - "App.tsx"
  - "package.json"
---

# iOS native targets, patches, and APIs you can't compile here

Moved out of `CLAUDE.md`, verbatim, so it loads only with the code it governs (see "Rules that load by path" there).
Read `docs/native-targets.md` before adding or changing a native target.

## iOS native extension targets

The Today widget (`targets/todo-widget/`) is injected at prebuild time by custom config plugins rather than a checked-in `ios/` folder — `plugins/withAppGroup.js` (App Group entitlement on the main app) and `plugins/withWidgetExtension.js` (the WidgetKit extension as a whole new Xcode target, built via the raw `xcode` npm package).

**Before adding or changing a native target — Watch app, Live Activity, share extension — read `docs/native-targets.md`.** It lists the non-obvious requirements that each cost a build cycle to discover (the EAS `appExtensions` declaration, `TargetAttributes` signing, two outright bugs in the `xcode` package, Info.plist placeholder keys, the bridge module's podspec, intent target membership, and more). Nothing else in the repo will tell you about them, and each one fails late — at archive or at submission, not at build.

Three things that look unrelated to the widget but are load-bearing for *any* second native target existing at all — don't revert them as dead code:
- `enableScreens(false)` near the top of `App.tsx` — works around a `react-native-screens` crash (`RNSTabBarController`) that only reproduces in production builds once the app has more than one native target to build/sign.
- `ios.buildReactNativeFromSource: true` in the `expo-build-properties` plugin config (`app.json`), plus `patches/react-native+0.86.3.patch` (applied by `scripts/apply-patches.cjs` on `postinstall`, which puts back a clean copy of a package whose patch has changed before it runs `patch-package`) — RN downloads a prebuilt Core binary by default, which bypasses the patch entirely; the patch itself fixes an RN bug where an `NSException` thrown inside a native module call escapes across a dispatch-queue boundary instead of being converted to a JS error, crashing the app. It also fixes `RCTTextInputComponentView.mm` restoring `inputAccessoryViewID` on a recycled text input: Fabric reuses a closed sheet's field without resetting its stored props, so a field with the same ID as the one it replaced compared unchanged and lost its keyboard accessory bar. Both were required together — the patch alone has zero effect without also forcing a from-source build. It also carries a workaround in `React/CoreModules/RCTTiming.mm`. JS timers have been seen to stop with the app open (finished rows and toasts stayed, a menu pick never opened its screen), and restarting React Native's display link did not bring them back: only the display link's frames run a timer due within a second, so a link iOS has stopped calling holds all of them. While the app is in front, an overdue timer is now run directly, and a plain timer on the JS thread stands in for the link until it calls again. The app going to the background and back is handled on the JS thread too (react/react-native#58976). Why the link stops isn't known; `useTimerStallLog` logs what it noted as `timer-stall`. **Don't let something a person is waiting on hang on a JS timer alone** when a native callback says the same thing (`SideMenuDrawer`'s close). And in `React/Fabric/Mounting/ComponentViews/View/RCTViewComponentView.mm` it rounds some of a view's corners with Core Animation's own `cornerRadius` and `maskedCorners`. React Native drew any view whose corners aren't all the same through a mask, one for its background and another when it clips, and iOS renders a masked layer off screen on every frame, which a section card's first and last rows paid for while a list scrolled. It holds only while the rounded corners share one radius (the others square), so a new style in a scrolling list keeps to that, and a `boxShadow` there still costs a mask for each shadow. **The patch is named for the exact RN version and has to be re-cut on every RN bump**, because `patch-package` matches on that filename and the diff context moves between versions even when the bug and the fix don't. Re-cut it by editing each patched file (the patch's `diff` lines name them; e.g. `ReactCommon/react/nativemodule/core/platform/ios/ReactCommon/RCTTurboModule.mm` and `React/Fabric/Mounting/ComponentViews/TextInput/RCTTextInputComponentView.mm` under `node_modules/react-native/`) and running `npx patch-package react-native`, then delete the old patch file.
- `patches/react-native-gesture-handler+2.32.0.patch` is JS rather than native, so it needs no build setting to take effect. RNGH's legacy `Swipeable` (what `SwipeableRow` wraps) calls `setState` from its row's `onLayout` and its `shouldComponentUpdate` returns `true` unconditionally, so any row whose *height* animates inside one — a stack header folding its summary line — re-rendered the whole swipeable on every frame of the animation. The patch makes `onRowLayout` bail when the width hasn't changed, which is the only thing that handler reads. It touches the TS source (what Metro compiles, via the package's `react-native` field) and both compiled copies under `lib/`, so the diff has three hunks saying the same thing. Same rule as the RN patch: named for the exact version, re-cut on every RNGH bump.

## Starting the app under the iOS 27 SDK

An app built with Xcode 27 has to use iOS's scene life cycle, or it opens to a black screen on iOS 27. On SDK 57 that is
`ios.enableSceneSupport` (`expo-build-properties`, `app.json`), which SDK 58 has built in. With it, Expo starts React Native
when a window connects instead of at launch, which breaks two things here with no error. Both are patched, and
`sceneLaunch.test.ts` fails if a piece goes missing:

- **A background launch connects no window, so no JS ran** (expo/expo#52878, open, on SDK 58 too). Background refresh, iCloud's
  silent pushes, watch taps and Siri all need it. `patches/expo+57.0.34.patch` is the fix proposed in expo/expo#56088: with
  no window a second after launch, React Native starts in one of its own, which the first real window takes over. It mounts the
  whole app rather than only loading the bundle, because the iCloud listener is a hook (`useSyncOnForeground`). When Expo
  ships a fix, drop that half of the patch.
- **A quick action that starts the app was sent before JS was listening.** `patches/expo-quick-actions+6.0.2.patch` keeps it for
  `QuickActions.initial`, and the Expo patch sends it before React Native starts, so it's there in time.

An SDK upgrade needs both checked again: SDK 58 moves the scene files, so the Expo patch won't apply as it is.

## Verify an unfamiliar API

**Verify an unfamiliar API instead of guessing it, when verification is possible.** Native code
under `modules/` can't be compiled or type-checked from this sandbox, so a wrong signature against
a framework like FoundationModels or AlarmKit doesn't fail fast — it ships and only surfaces days
later as a red EAS build, with a log that names the broken member but not the fix, and a
re-guessed fix to a guessed call costs another build. There usually **is** a way to check before
writing the call: Apple's developer docs serve a JSON form of any framework page at
`https://developer.apple.com/tutorials/data/documentation/<framework>/<symbol>.json` (fetch it
with WebFetch) with real declaration fragments, argument labels and default values. Reach for that
before trusting WWDC session notes, a blog post's paraphrase, or memory of an older SDK version.
If a symbol genuinely isn't documented yet (a fresh beta, an internal API), say so at the call site
and again in the PR description as an open risk, rather than presenting an unverified signature as
a confirmed fix.

**A fetched doc page can still be misread, so don't stop checking once you have one.** The tool
that fetches and paraphrases a page can blur "throws, returns `T`" into "doesn't throw, returns
`T?`" (that cost a build in `TodoFoundationModelsModule.swift`). Two things help: ask for the raw
`declarationFragments`/`fragments` array rather than a plain-English restatement when a call's
exact throws/optional shape matters; and where a value is genuinely best-effort (a field that's
fine to skip if absent), write the read as `try?
expr` rather than `if let expr` — `try? T` and `try? T?` both flatten to the same `T?`, so that
form tolerates a throws/optional guess being wrong in either direction, where a bare `if let`
only compiles for one specific combination.
