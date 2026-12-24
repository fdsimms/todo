import { STALL_HEARTBEAT_MS, STALL_LATE_MS, stallLateness } from '@/utils/timerStall';

describe('stallLateness', () => {
  it('ignores a heartbeat that ran about on time', () => {
    expect(stallLateness(1000, 1000 + STALL_HEARTBEAT_MS)).toBeNull();
    expect(stallLateness(1000, 1000 + STALL_HEARTBEAT_MS + STALL_LATE_MS - 1)).toBeNull();
  });

  it('says how late a late one was', () => {
    expect(stallLateness(1000, 1000 + STALL_HEARTBEAT_MS + 30000)).toBe(30000);
  });
});
