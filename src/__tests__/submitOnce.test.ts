import { createSubmitOnce } from '../utils/submitOnce';

describe('createSubmitOnce', () => {
  it('gives the claim to the first tap only, until it is released', () => {
    const once = createSubmitOnce();
    expect([once.claim(), once.claim()]).toEqual([true, false]);
    once.release();
    expect(once.claim()).toBe(true);
  });

  it('ignores a second tap while the first is still writing, and after it has written', async () => {
    const once = createSubmitOnce();
    const work = jest.fn().mockResolvedValue(true);
    await Promise.all([once.during(work), once.during(work)]);
    await once.during(work);
    expect(work).toHaveBeenCalledTimes(1);
  });

  it('allows another try after work that wrote nothing or threw', async () => {
    const once = createSubmitOnce();
    await once.during(async () => false);
    await expect(once.during(async () => { throw new Error('no'); })).rejects.toThrow('no');
    expect(once.claim()).toBe(true);
  });
});
