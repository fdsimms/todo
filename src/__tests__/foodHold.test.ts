import { holdOnLog } from '../utils/foodHold';

describe('holdOnLog', () => {
  it('holds a log while writing to Health is on', () => {
    expect(holdOnLog(true, true)).toEqual({ holdFromHealth: true });
  });

  it('adds nothing when the switch was turned off', () => {
    expect(holdOnLog(false, true)).toEqual({});
  });

  it('adds nothing while writing to Health is off', () => {
    expect(holdOnLog(true, false)).toEqual({});
  });
});
