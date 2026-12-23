import { headerBandHeight, useHeaderBandStore } from '../store/useHeaderBandStore';

const report = (...args: Parameters<ReturnType<typeof useHeaderBandStore.getState>['report']>) =>
  useHeaderBandStore.getState().report(...args);
const height = (route: string | null) => headerBandHeight(useHeaderBandStore.getState().fields, route);

describe('useHeaderBandStore', () => {
  beforeEach(() => useHeaderBandStore.setState({ fields: {} }));

  it('adds up a screen’s own fields', () => {
    report('MealPlan', 'title', 90);
    report('MealPlan', 'tabs', 45);
    report('Settings', 'title', 110);
    expect(height('MealPlan')).toBe(135);
    expect(height('Settings')).toBe(110);
  });

  it('is 0 for a screen with no field, and once its fields are gone', () => {
    report('MealPlan', 'title', 90);
    report('MealPlan', 'title', null);
    expect(height('MealPlan')).toBe(0);
    expect(height('CookMode')).toBe(0);
    expect(height(null)).toBe(0);
  });

  it('keeps the same state when nothing changed', () => {
    report('MealPlan', 'title', 90);
    const before = useHeaderBandStore.getState();
    report('MealPlan', 'title', 90);
    report('MealPlan', 'tabs', null);
    expect(useHeaderBandStore.getState()).toBe(before);
  });
});
