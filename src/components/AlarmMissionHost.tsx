import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  completeNativeMission,
  deferNativeMission,
  pendingNativeMissions,
  type NativeMission,
  type PendingNativeMission,
} from 'todo-alarmkit-bridge';
import { useTaskStore } from '../store/useTaskStore';
import { useAlarmStore } from '../store/useAlarmStore';
import { useDemoStore } from '../store/useDemoStore';
import { useMissionStore } from '../store/useMissionStore';
import { MissionSheet } from './MissionSheet';
import { FocusAlarmSheet } from './FocusAlarmSheet';
import { useSavedFocusStore } from '../store/useSavedFocusStore';
import { DeliverablePromptSheet } from './DeliverablePromptSheet';
import { useSheetSubject } from '../hooks/useSheetSubject';
import { requestDismissAllSheets } from '../utils/sheetModal';
import { animateLayout } from '../utils/layoutAnimation';
import { asksOnCompletion } from '../utils/deliverables';
import { messageOn, missedMissionRing, previousFireAt } from '../utils/alarms';
import { armAlarmMissionBackups } from '../utils/alarmSchedule';
import { taskById as findTaskById } from '../utils/taskRows';
import {
  MISSION_IDLE_SECONDS,
  MISSION_REARM_SECONDS,
  nativeHoldForOwed,
  owedMissions,
  type OwedMission,
} from '../utils/missions';

/** How often the host re-reads the native pending list while the app is in front. */
const POLL_MS = 5_000;

/**
 * Runs the missions alarms are owed for, whatever screen is showing. Mounted
 * once beside the navigator, the way `WorkoutModeHost` is.
 *
 * - **Finds what is owed** (`owedMissions`): the native pending list, which a
 *   mission joins when its alarm is answered or its next ring comes, plus an
 *   alarm whose ring the app can see went by unfinished. Read on launch, on
 *   every return to the front, and every few seconds while in front, since a
 *   Stop pressed with the app already open changes nothing React can hear.
 * - **Lets go of the stale**: a pending mission for a task finished elsewhere
 *   (another device, the bulk bar, a miss) is completed natively, so it stops
 *   ringing.
 * - **Opens the first owed mission** over whatever is up. Opening puts the
 *   next ring `MISSION_IDLE_SECONDS` out, and so does every rep, which also
 *   silences one already sounding; nothing else pushes it, so the ring comes
 *   back that long after the last rep (missions.ts). Cancel puts the next
 *   ring `MISSION_REARM_SECONDS` out and opens it again then, without pushing
 *   it further; only done or the held Give up ends it.
 * - **Lays the next ring's backup rings** when a mission is done and each time
 *   the app comes forward (`armAlarmMissionBackups`), so the alarm comes back
 *   with nothing pressed (missions.ts).
 * - **Sends every native call through one queue**, so a rep push
 *   can't land after the `completeNativeMission` for the same mission and
 *   write it back as pending, which reopened the counter and rang the alarm
 *   again after it was done.
 *
 * Nothing runs in demo mode: the pending list is the real device's, and the
 * demo's tasks and alarms are not the ones it names.
 */
export function AlarmMissionHost() {
  const demo = useDemoStore(s => s.active);
  const tasks = useTaskStore(s => s.tasks);
  const tasksReady = useTaskStore(s => s.initialized);
  const alarms = useAlarmStore(s => s.alarms);
  const alarmsReady = useAlarmStore(s => s.initialized);
  const activeKey = useMissionStore(s => s.activeKey);
  const [pending, setPending] = useState<PendingNativeMission[]>([]);
  const [inFront, setInFront] = useState(AppState.currentState === 'active');
  const [tick, setTick] = useState(0);
  // When the open mission's next ring was last pushed to, for the counter's countdown.
  const [nextRingAt, setNextRingAt] = useState<number | null>(null);
  // Whether the native pending list has been read at least once, so "nothing
  // owed" means nothing rather than "not looked yet".
  const [firstRead, setFirstRead] = useState(false);
  // A mission cancelled a moment ago waits for its next ring before opening
  // again, and reopening then leaves that ring where Cancel put it.
  const quietUntil = useRef(new Map<string, number>());
  // Missions just done or given up, until the native pending list has been
  // read back without them (see `ending` in owedMissions).
  const ending = useRef(new Set<string>());
  // Native calls run one at a time, in the order made (see the doc comment).
  const nativeQueue = useRef<Promise<unknown>>(Promise.resolve());
  // The latest pending read; one that finishes after a newer one started is dropped.
  const refreshSeq = useRef(0);
  const [promptTaskId, setPromptTaskId] = useState<string | null>(null);
  // The saved focus session to offer, once the alarm that holds it is done with.
  const [offerSessionId, setOfferSessionId] = useState<string | null>(null);
  const savedSessions = useSavedFocusStore(s => s.sessions);

  const ready = tasksReady && alarmsReady && !demo;

  const native = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const next = nativeQueue.current.then(job, job);
    nativeQueue.current = next.catch(() => undefined);
    return next;
  }, []);

  // Pushes a mission's next ring back. Nothing is sent for one that has just
  // been done or given up.
  const defer = useCallback((hold: NativeMission, seconds: number, silenceRing: boolean) => {
    // What the counter's "sounds again in" line counts down to.
    if (!ending.current.has(hold.key)) setNextRingAt(Date.now() + seconds * 1000);
    return native(() => (ending.current.has(hold.key) ? Promise.resolve(false) : deferNativeMission(hold, seconds, silenceRing)));
  }, [native]);

  const refresh = useCallback(async () => {
    if (!ready) return;
    // A one-night alarm time whose day is over goes back to the alarm's own
    // (morningAlarm.ts), so the weekly schedule is whole again.
    useAlarmStore.getState().clearSpentOverrides();
    const seq = ++refreshSeq.current;
    const read = await pendingNativeMissions();
    // A read started before a mission was completed can finish after the
    // read that no longer names it, and would owe it again.
    if (seq !== refreshSeq.current) return;
    setPending(read);
    setFirstRead(true);
    setTick(t => t + 1);
  }, [ready]);

  // Lays the rings that follow each mission alarm's next ring (alarmSchedule.ts).
  // Launch already did, but an app left in memory across days never
  // relaunches, and the rings for tomorrow are laid only once today's are
  // over. The same ring again changes nothing, so this costs a native call
  // per mission alarm.
  const armBackups = useCallback(() => {
    if (!ready) return;
    for (const alarm of useAlarmStore.getState().alarms) {
      if (alarm.mission) void native(() => armAlarmMissionBackups(alarm));
    }
  }, [ready, native]);

  useEffect(() => {
    void refresh();
    const sub = AppState.addEventListener('change', state => {
      setInFront(state === 'active');
      if (state === 'active') {
        void refresh();
        armBackups();
      }
    });
    return () => sub.remove();
  }, [refresh, armBackups]);

  useEffect(() => {
    if (!inFront || !ready) return;
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [inFront, ready, refresh]);

  const { owed, stale } = useMemo(() => {
    if (!ready) return { owed: [] as OwedMission[], stale: [] as string[] };
    const now = new Date();
    const alarmById = new Map(alarms.map(a => [a.id, a]));
    return owedMissions({
      pending,
      // Looked up one at a time: the pending list is a few ids, and a map of
      // every task was rebuilt on each task write to answer for none of them.
      taskById: id => findTaskById(tasks, id),
      alarmById: id => alarmById.get(id),
      missedRingAlarmIds: alarms.filter(a => missedMissionRing(a, now) !== null).map(a => a.id),
      ending: ending.current,
    });
  }, [ready, pending, tasks, alarms, tick]);

  // Stale entries are completed natively, then read back so they leave `pending`.
  const staleKey = stale.join('|');
  useEffect(() => {
    if (stale.length === 0) return;
    void Promise.all(stale.map(key => native(() => completeNativeMission(key)))).then(refresh);
  }, [staleKey]);

  useEffect(() => {
    useMissionStore.getState().setOwed(owed);
  }, [owed]);

  // A quick alarm that has rung and owes nothing goes from the list. Also on
  // each refresh, not only when `owed` changes: one that rings while this
  // screen is open owes nothing, so `owed` never changes and it would stay.
  useEffect(() => {
    if (!ready) return;
    useAlarmStore.getState().pruneSpent(new Set(owed.filter(o => o.source === 'alarm').map(o => o.id)));
  }, [owed, tick, ready]);

  // Opens the first owed mission that isn't waiting out a cancel.
  useEffect(() => {
    if (!inFront || activeKey !== null || promptTaskId !== null) return;
    const now = Date.now();
    const next = owed.find(o => (quietUntil.current.get(o.key) ?? 0) <= now);
    if (!next) return;
    // An alarm held only to offer a focus session has no mission to open: the
    // offer is its answer, and the ring ends as soon as it is shown.
    if (next.mission === null) {
      finish(next, false);
      return;
    }
    requestDismissAllSheets();
    useMissionStore.getState().show(next.key);
  }, [owed, inFront, activeKey, promptTaskId, tick]);

  // Tells the rest of the app when it may open something of its own over the
  // screen (useMissionStore.clear). Demo mode has no host work, so it is clear.
  const busy = owed.length > 0 || activeKey !== null || promptTaskId !== null || offerSessionId !== null;
  useEffect(() => {
    useMissionStore.getState().setClear(demo || (ready && firstRead && !busy));
  }, [demo, ready, firstRead, busy]);

  const current = owed.find(o => o.key === activeKey) ?? null;
  // A mission finished elsewhere while its sheet is up closes it.
  useEffect(() => {
    if (activeKey !== null && current === null && ready) useMissionStore.getState().hide();
  }, [activeKey, current, ready]);
  const shown = useSheetSubject(current);
  const shownAlarm = shown?.source === 'alarm' ? alarms.find(a => a.id === shown.id) : undefined;
  const rang = shownAlarm ? previousFireAt(shownAlarm, new Date()) : null;
  const shownMessage = shownAlarm && rang ? messageOn(shownAlarm, rang) : null;

  // Opening gives the person `MISSION_IDLE_SECONDS` to get into position
  // before the next ring. A ring already sounding is left to sound (the push
  // spares it), and a reopening after Cancel leaves the ring Cancel set.
  const currentKey = current?.key ?? null;
  useEffect(() => {
    if (!current) return;
    const hold = nativeHoldForOwed(current);
    if (!hold) return;
    if (quietUntil.current.delete(current.key)) return;
    void defer(hold, MISSION_IDLE_SECONDS, false);
  }, [currentKey]);

  // A rep: the person is at it, so the next ring goes `MISSION_IDLE_SECONDS`
  // out again, and one that came back while they were getting into position
  // stops.
  const progress = (o: OwedMission) => {
    const hold = nativeHoldForOwed(o);
    if (hold) void defer(hold, MISSION_IDLE_SECONDS, true);
  };

  const finish = (o: OwedMission, gaveUp: boolean) => {
    useMissionStore.getState().hide();
    quietUntil.current.delete(o.key);
    // Held out of `owed` until the pending list is read back without it: the
    // list in hand still names it, and owing it again would reopen the
    // counter, whose opening push re-arms the alarm.
    ending.current.add(o.key);
    setTick(t => t + 1);
    void native(() => completeNativeMission(o.key))
      .then(refresh)
      .finally(() => {
        ending.current.delete(o.key);
        setTick(t => t + 1);
      });
    if (o.source === 'alarm') {
      // A focus session is offered once a done mission has ended the ring;
      // giving up skips it, and a focus-only alarm's answer is the offer itself.
      if (!gaveUp && o.savedFocusId) setOfferSessionId(o.savedFocusId);
      if (o.mission) useAlarmStore.getState().markMissionDone(o.id, gaveUp);
      // The backup rings for this ring are over, so the next ring gets its
      // own (queued behind the complete). A spent quick alarm is gone by now.
      const alarm = useAlarmStore.getState().alarms.find(a => a.id === o.id);
      if (alarm) void native(() => armAlarmMissionBackups(alarm));
      return;
    }
    // Giving up stops the alarm and leaves the task as it was.
    if (gaveUp) return;
    const task = findTaskById(useTaskStore.getState().tasks, o.id);
    if (!task || task.completed) return;
    if (asksOnCompletion(task)) {
      setPromptTaskId(task.id);
      return;
    }
    animateLayout();
    useTaskStore.getState().completeTask(task.id, { missionDone: true });
  };

  const cancel = (o: OwedMission) => {
    // Only the open mission can be cancelled. The counter's Done, tapped as
    // the sheet slides away after `finish`, lands here too, and re-arming
    // then would bring back the alarm that was just finished.
    if (useMissionStore.getState().activeKey !== o.key) return;
    useMissionStore.getState().hide();
    quietUntil.current.set(o.key, Date.now() + MISSION_REARM_SECONDS * 1000);
    const hold = nativeHoldForOwed(o);
    if (hold) void defer(hold, MISSION_REARM_SECONDS, false);
  };

  const offered = offerSessionId ? savedSessions.find(s => s.id === offerSessionId) ?? null : null;
  const shownOffer = useSheetSubject(offered);

  const promptTask = useTaskStore(s => (promptTaskId ? s.tasks.find(t => t.id === promptTaskId && !t.completed) ?? null : null));
  const shownPrompt = useSheetSubject(promptTask);

  return (
    <>
      {shown && shown.mission && (
        <MissionSheet
          visible={current !== null}
          mission={shown.mission}
          title={shown.title}
          message={shownMessage}
          subjectKey={shown.key}
          doneNote={shown.source === 'task' ? `${shown.title} is checked off.` : 'The alarm is off.'}
          onDone={() => finish(shown, false)}
          onProgress={() => progress(shown)}
          nextRingAt={nextRingAt}
          onClose={() => cancel(shown)}
          onGiveUp={() => finish(shown, true)}
        />
      )}
      {shownOffer && (
        <FocusAlarmSheet
          visible={offered !== null}
          session={shownOffer}
          onDone={() => setOfferSessionId(null)}
        />
      )}
      {shownPrompt && (
        <DeliverablePromptSheet
          visible={promptTask !== null}
          task={shownPrompt}
          onConfirm={(value, reasoning) => {
            setPromptTaskId(null);
            animateLayout();
            useTaskStore.getState().completeTask(shownPrompt.id, {
              deliverableValue: value,
              deliverableReasoning: reasoning,
              missionDone: true,
            });
          }}
          // The mission is done either way; cancelling only leaves the task
          // open, the way cancelling the question does anywhere else.
          onCancel={() => setPromptTaskId(null)}
        />
      )}
    </>
  );
}
