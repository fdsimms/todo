import { segmentLayout } from '../utils/segmentLayout';

const GAP = 2;
const rowsOf = (widths: number[], inner: number, columns?: number) =>
  segmentLayout(widths, inner, GAP, columns)?.map(row => row.indexes) ?? null;

describe('segmentLayout', () => {
  it('leaves equal segments alone while every label fits one', () => {
    expect(segmentLayout([40, 60, 50], 200, GAP)).toBeNull();
    // Exactly full counts as fitting: three of 60 and two gaps.
    expect(segmentLayout([60, 60, 60], 184, GAP)).toBeNull();
  });

  it('shares one row out by label when a long one needs more than its equal share', () => {
    expect(segmentLayout([30, 60, 70, 90, 50], 330, GAP)).toEqual([
      { indexes: [0, 1, 2, 3, 4], basis: [30, 60, 70, 90, 50] },
    ]);
  });

  it('goes to two rows, the short one last, when one row can’t hold the labels', () => {
    expect(rowsOf([40, 80, 90, 110, 60], 330)).toEqual([[0, 1, 2], [3, 4]]);
    expect(rowsOf([90, 80, 100, 100], 330)).toEqual([[0, 1], [2, 3]]);
  });

  it('draws a row equal when its own labels allow it, and by label when they don’t', () => {
    const rows = segmentLayout([60, 220, 170], 300, GAP);
    expect(rows).toEqual([
      { indexes: [0, 1], basis: [60, 220] },
      { indexes: [2], basis: null },
    ]);
  });

  it('moves the split when an even one doesn’t fit', () => {
    // Two and one would need 302 on the first row; one and two fits.
    expect(rowsOf([150, 150, 60], 260)).toEqual([[0], [1, 2]]);
  });

  it('puts one on each row when nothing else holds them, even one that is too wide itself', () => {
    expect(segmentLayout([200, 210, 400], 300, GAP)).toEqual([
      { indexes: [0], basis: null },
      { indexes: [1], basis: null },
      { indexes: [2], basis: null },
    ]);
  });

  it('keeps every option once and in order', () => {
    for (let inner = 60; inner <= 700; inner += 7) {
      const widths = [70, 40, 95, 55, 120, 64, 88];
      const rows = rowsOf(widths, inner);
      if (rows) expect(rows.flat()).toEqual([0, 1, 2, 3, 4, 5, 6]);
    }
  });

  it('holds every label whole on any row of more than one', () => {
    const widths = [70, 40, 95, 55, 120, 64, 88];
    for (let inner = 60; inner <= 700; inner += 7) {
      for (const row of segmentLayout(widths, inner, GAP) ?? []) {
        if (row.indexes.length === 1) continue;
        const spare = inner - GAP * (row.indexes.length - 1);
        const share = row.basis
          ? row.basis.reduce((a, b) => a + b, 0) <= spare
          : row.indexes.every(i => widths[i] <= spare / row.indexes.length);
        expect(share).toBe(true);
      }
    }
  });

  describe('a grid', () => {
    it('is left alone while its cells hold their labels', () => {
      expect(segmentLayout([90, 80, 100, 100], 330, GAP, 2)).toBeNull();
      expect(segmentLayout([50, 60, 70, 50, 60], 330, GAP, 3)).toBeNull();
    });

    it('keeps its rows and shares them by label when a cell is too narrow', () => {
      expect(segmentLayout([130, 80, 70, 60, 60, 100], 300, GAP, 3)).toEqual([
        { indexes: [0, 1, 2], basis: [130, 80, 70] },
        { indexes: [3, 4, 5], basis: [60, 60, 100] },
      ]);
    });

    it('takes another row before it cuts a label', () => {
      expect(rowsOf([140, 130, 120, 100, 100, 140], 300, 3)).toEqual([[0, 1], [2, 3], [4, 5]]);
    });
  });

  it('waits for a measured track', () => {
    expect(segmentLayout([50, 60], 0, GAP)).toBeNull();
    expect(segmentLayout([], 300, GAP)).toBeNull();
    expect(segmentLayout([50, 60], NaN, GAP)).toBeNull();
  });
});
