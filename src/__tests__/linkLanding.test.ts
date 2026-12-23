import { createLaunchSplashGate, isInstantLanding, landingDuration, landInstantly, subscribeInstantLanding } from '../utils/linkLanding';
import type { DeferredHandle } from '../utils/afterPaint';

// A hand-cranked stand-in for runAfterPaint: tasks wait until `flush` runs
// them, so each test says exactly which frames have passed.
function manualDefer() {
  let queue: { task: () => void; delayMs: number; cancelled: boolean }[] = [];
  const defer = (task: () => void, delayMs = 0): DeferredHandle => {
    const entry = { task, delayMs, cancelled: false };
    queue.push(entry);
    return { cancel() { entry.cancelled = true; } };
  };
  /** Runs what is queued now (not what those tasks queue), optionally only the short waits. */
  const flush = (only?: (delayMs: number) => boolean) => {
    const now = queue;
    queue = [];
    for (const entry of now) {
      if (only && !only(entry.delayMs)) { queue.push(entry); continue; }
      if (!entry.cancelled) entry.task();
    }
  };
  return { defer, flush, pending: () => queue.filter(e => !e.cancelled).length };
}

describe('landInstantly', () => {
  it('turns animations off before navigating, and back on once the transition is over', () => {
    const { defer, flush } = manualDefer();
    const seen: boolean[] = [];
    const off = subscribeInstantLanding(() => seen.push(isInstantLanding()));
    let navigatedWhileInstant: boolean | null = null;

    landInstantly(() => { navigatedWhileInstant = isInstantLanding(); }, defer);
    expect(isInstantLanding()).toBe(true);
    // Not in the same tick: the option has to reach the screens first.
    expect(navigatedWhileInstant).toBeNull();

    flush();
    expect(navigatedWhileInstant).toBe(true);
    expect(isInstantLanding()).toBe(true);

    flush();
    expect(isInstantLanding()).toBe(false);
    expect(seen).toEqual([true, false]);
    off();
  });

  it('holds animations off until the last of overlapping links has landed', () => {
    const { defer, flush } = manualDefer();
    landInstantly(() => {}, defer);
    flush();
    landInstantly(() => {}, defer);
    // The first link's restore and the second's navigation.
    flush();
    expect(isInstantLanding()).toBe(true);
    flush();
    expect(isInstantLanding()).toBe(false);
  });

  it('shortens a hand-animated exit to nothing only while a link is landing', () => {
    const { defer, flush } = manualDefer();
    expect(landingDuration(250)).toBe(250);
    landInstantly(() => {}, defer);
    expect(landingDuration(250)).toBe(0);
    flush();
    flush();
    expect(landingDuration(250)).toBe(250);
  });

  it('turns animations back on even when the navigation throws', () => {
    const { defer, flush } = manualDefer();
    landInstantly(() => { throw new Error('gone'); }, defer);
    expect(() => flush()).toThrow('gone');
    flush();
    expect(isInstantLanding()).toBe(false);
  });
});

describe('createLaunchSplashGate', () => {
  it('marks each thing the splash waits on, once, and the request to hide it', () => {
    const { defer, flush } = manualDefer();
    const marks: string[] = [];
    const gate = createLaunchSplashGate(defer, 1500, name => marks.push(name));
    gate.storesReady(() => {});
    gate.navigatorReady();
    gate.navigatorReady();
    gate.sourceHandled('link');
    gate.sourceHandled('link');
    gate.sourceHandled('notification');
    flush(ms => ms === 0);
    flush();
    expect(marks).toEqual([
      'splash: navigator ready',
      'splash: link handled',
      'splash: notification handled',
      'splash: asked to hide',
    ]);
  });

  it('says when it was the backstop that asked', () => {
    const { defer, flush } = manualDefer();
    const marks: string[] = [];
    const gate = createLaunchSplashGate(defer, 1500, name => marks.push(name));
    gate.storesReady(() => {});
    flush();
    expect(marks).toEqual(['splash: asked to hide by the backstop']);
  });

  it('hides a frame after the stores, the navigator and every launch source have reported in', () => {
    const { defer, flush } = manualDefer();
    const gate = createLaunchSplashGate(defer, 1500);
    const hide = jest.fn();
    gate.storesReady(hide);
    gate.navigatorReady();
    gate.sourceHandled('notification');
    flush(ms => ms === 0);
    expect(hide).not.toHaveBeenCalled();

    gate.sourceHandled('link');
    expect(hide).not.toHaveBeenCalled();
    flush(ms => ms === 0);
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('waits for the stores even when the sources and navigator are first', () => {
    const { defer, flush } = manualDefer();
    const gate = createLaunchSplashGate(defer, 1500);
    const hide = jest.fn();
    gate.sourceHandled('link');
    gate.sourceHandled('notification');
    gate.navigatorReady();
    flush();
    expect(hide).not.toHaveBeenCalled();
    gate.storesReady(hide);
    flush(ms => ms === 0);
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it('hides on the backstop when something never reports in, and only once', () => {
    const { defer, flush, pending } = manualDefer();
    const gate = createLaunchSplashGate(defer, 1500);
    const hide = jest.fn();
    gate.storesReady(hide);
    gate.navigatorReady();
    flush();
    expect(hide).toHaveBeenCalledTimes(1);

    gate.sourceHandled('link');
    gate.sourceHandled('notification');
    flush();
    expect(hide).toHaveBeenCalledTimes(1);
    expect(pending()).toBe(0);
  });

  it('cancels the backstop once it has hidden', () => {
    const { defer, flush } = manualDefer();
    const gate = createLaunchSplashGate(defer, 1500);
    const hide = jest.fn();
    gate.storesReady(hide);
    gate.navigatorReady();
    gate.sourceHandled('link');
    gate.sourceHandled('notification');
    flush(ms => ms === 0);
    flush();
    expect(hide).toHaveBeenCalledTimes(1);
  });
});
