import { create } from 'zustand';
import type { OwedMission } from '../utils/missions';

/**
 * The missions owed right now and which one is on screen. Screen state only,
 * never persisted: `AlarmMissionHost` works out `owed` (from the native
 * pending list and the alarm store) and draws the mission, and the Alarms &
 * Reminders screen reads `owed` for its banner and opens one with `show`.
 */
interface MissionState {
  owed: OwedMission[];
  activeKey: string | null;
  /**
   * True once the host has read the native pending list and nothing is owed,
   * open, or being asked about (the focus offer, a deliverable question), or
   * when there is no host to wait for (demo mode). Anything that opens on its
   * own (the morning check-in) waits for this, so it never lands in front of
   * an alarm's mission or on top of one that is about to open.
   */
  clear: boolean;
  setClear: (clear: boolean) => void;
  setOwed: (owed: OwedMission[]) => void;
  show: (key: string) => void;
  hide: () => void;
}

export const useMissionStore = create<MissionState>(set => ({
  owed: [],
  activeKey: null,
  clear: false,
  setClear: clear => set({ clear }),
  setOwed: owed => set({ owed }),
  show: key => set({ activeKey: key }),
  hide: () => set({ activeKey: null }),
}));
