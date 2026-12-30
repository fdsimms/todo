import { applyPanelFix, panelFix } from '../utils/panelFix';
import type { FoodNutrition } from '../types';

const NOW = new Date(2026, 11, 30, 12);

const shake = (extra: Partial<FoodNutrition> = {}): FoodNutrition => ({
  basis: 'per100ml',
  servingGrams: 414,
  servingText: null,
  amounts: { calorieKcal: 55.5556, fatG: 0.97, carbsG: 4.35, sugarG: 12, proteinG: 7.25 },
  source: 'openFoodFacts',
  sourceId: '1',
  portions: [],
  recordedAt: NOW.toISOString(),
  ...extra,
});

describe('panelFix', () => {
  it('offers both figures of a comparison, in per-serving numbers', () => {
    const fix = panelFix(shake())!;
    expect(fix.basis).toBe('perServing');
    expect(fix.keys).toEqual(['carbsG', 'sugarG']);
    expect(fix.values).toEqual({ carbsG: '18', sugarG: '49.7' });
    expect(fix.warnings[0].message).toContain('Total sugars 49.7 g');
  });

  it('stays in the panel’s basis when it cannot convert', () => {
    const fix = panelFix(shake({ servingGrams: null }))!;
    expect(fix.basis).toBe('per100ml');
    expect(fix.values.sugarG).toBe('12');
  });

  it('offers no fields when too many figures are doubted', () => {
    const fix = panelFix(shake({
      basis: 'perServing',
      amounts: { calorieKcal: 900, fatG: 1, carbsG: 1, proteinG: 1, sodiumMg: 200000 },
    }))!;
    expect(fix.keys).toEqual([]);
  });

  it('says nothing about a panel a person saved', () => {
    expect(panelFix(shake({ source: 'manual' }))).toBeNull();
  });
});

describe('applyPanelFix', () => {
  it('puts a typed per-serving figure back in the panel’s basis and leaves the rest exact', () => {
    const panel = shake();
    const result = applyPanelFix(panel, panelFix(panel)!, { sugarG: '12' }, NOW);
    expect(result.ok && result.panel.amounts).toEqual({ ...panel.amounts, sugarG: 2.8986 });
    expect(result.ok && result.panel.basis).toBe('per100ml');
    expect(result.ok && result.panel.source).toBe('manual');
  });

  it('clears an emptied figure', () => {
    const panel = shake();
    const result = applyPanelFix(panel, panelFix(panel)!, { sugarG: '' }, NOW);
    expect(result.ok && 'sugarG' in result.panel.amounts).toBe(false);
  });

  it('refuses a figure it cannot read', () => {
    const panel = shake();
    expect(applyPanelFix(panel, panelFix(panel)!, { sugarG: 'abt 3' }, NOW)).toEqual({ ok: false, bad: ['sugarG'] });
  });
});
