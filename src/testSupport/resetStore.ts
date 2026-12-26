/**
 * Puts a Zustand store back to how it was made, for a store test's `beforeEach`.
 *
 * Naming the fields by hand misses the next one added: it carries over from one
 * test to the next, and CI's shuffled order turns that into a failure that comes
 * and goes. `storeResets.test.ts` fails on a hand-written reset that has fallen
 * behind its store.
 */
import type { StoreApi } from 'zustand';

export function resetStore<S>(store: Pick<StoreApi<S>, 'getInitialState' | 'setState'>): void {
  store.setState(store.getInitialState(), true);
}
