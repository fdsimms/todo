import { beginWandermentSignIn } from '../services/wanderment';

let demo = true;
jest.mock('../utils/demoState', () => ({ isDemoModeActive: () => demo }));

it('sends nothing in demo mode', async () => {
  const spy = jest.spyOn(global, 'fetch');
  await expect(beginWandermentSignIn('https://trips.example.com')).rejects.toThrow('unavailable');
  expect(spy).not.toHaveBeenCalled();
});
