import { useCardPageStore } from '../store/useCardPageStore';

const { report } = useCardPageStore.getState();
const routes = () => [...useCardPageStore.getState().routes];

beforeEach(() => useCardPageStore.setState({ routes: new Set() }));

it('holds a route only while its view on show is a card page', () => {
  report('Calendar', true);
  expect(routes()).toEqual(['Calendar']);
  report('Calendar', false);
  expect(routes()).toEqual([]);
});

it('keeps the same set when nothing changed, so the frame is not drawn again', () => {
  report('Calendar', true);
  const before = useCardPageStore.getState().routes;
  report('Calendar', true);
  report('Today', false);
  expect(useCardPageStore.getState().routes).toBe(before);
});
