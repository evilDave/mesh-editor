import { describe, expect, it } from 'vitest';
import type { Rect } from './klipperConfig';
import {
  FITTED_VIEW,
  MAX_ZOOM,
  clampView,
  isFitted,
  layoutFor,
  panBy,
  tickStep,
  ticks,
  toBed,
  visibleArea,
  zoomAt,
  type Layout2D,
  type Point,
} from './view2d';

// A 200 × 100 mm extent in a 400 × 400 px plot area: 2 px/mm when fitted, with the height not filling the plot
const extent: Rect = { minX: 0, maxX: 200, minY: 0, maxY: 100 };
const plot = { left: 50, top: 20, width: 400, height: 400 };

const toScreen = (layout: Layout2D, point: Point): Point => ({
  x: layout.left + (point.x - extent.minX) * layout.scale,
  y: layout.top + (extent.maxY - point.y) * layout.scale,
});

describe('layoutFor', () => {
  it('centres the fitted extent in the plot area', () => {
    expect(layoutFor(extent, plot, FITTED_VIEW)).toEqual({ scale: 2, left: 50, top: 120 });
  });

  it('puts the view centre in the middle of the plot area', () => {
    const layout = layoutFor(extent, plot, { x: 150, y: 60, zoom: 4 });
    expect(layout.scale).toBe(8);
    expect(toScreen(layout, { x: 150, y: 60 })).toEqual({ x: 250, y: 220 });
  });

  it('round-trips through toBed', () => {
    const layout = layoutFor(extent, plot, { x: 120, y: 40, zoom: 3 });
    const point = toBed(extent, layout, { x: 300, y: 100 });
    expect(toScreen(layout, point).x).toBeCloseTo(300, 9);
    expect(toScreen(layout, point).y).toBeCloseTo(100, 9);
  });
});

describe('clampView', () => {
  it('keeps the zoom between fitted and the maximum', () => {
    expect(clampView(extent, plot, { x: 100, y: 50, zoom: 0.5 }).zoom).toBe(1);
    expect(clampView(extent, plot, { x: 100, y: 50, zoom: 100 }).zoom).toBe(MAX_ZOOM);
  });

  it('centres an axis on which the whole extent fits', () => {
    // At 2× (4 px/mm) the 100 mm height takes 400 px, exactly filling the plot area
    expect(clampView(extent, plot, { x: 100, y: 10, zoom: 2 }).y).toBe(50);
    expect(clampView(extent, plot, FITTED_VIEW)).toEqual({ x: 100, y: 50, zoom: 1 });
  });

  it('stops the view showing past the edges of the extent', () => {
    // At 4× (8 px/mm) the plot area shows 50 × 50 mm
    expect(clampView(extent, plot, { x: 0, y: 200, zoom: 4 })).toEqual({ x: 25, y: 75, zoom: 4 });
    expect(clampView(extent, plot, { x: 500, y: -10, zoom: 4 })).toEqual({ x: 175, y: 25, zoom: 4 });
  });
});

describe('zoomAt', () => {
  it('keeps the bed point under the cursor in place', () => {
    const view = { x: 100, y: 50, zoom: 2 };
    const cursor = { x: 180, y: 150 };
    const before = toBed(extent, layoutFor(extent, plot, view), cursor);
    const zoomed = zoomAt(extent, plot, view, cursor, 1.5);
    expect(zoomed.zoom).toBe(3);
    const after = toScreen(layoutFor(extent, plot, zoomed), before);
    expect(after.x).toBeCloseTo(cursor.x, 9);
    expect(after.y).toBeCloseTo(cursor.y, 9);
  });

  it('goes back to the fitted view when zooming out past it', () => {
    const zoomed = zoomAt(extent, plot, { x: 30, y: 20, zoom: 4 }, { x: 60, y: 30 }, 0.1);
    expect(zoomed).toEqual(clampView(extent, plot, FITTED_VIEW));
  });

  it('gives way to the edges near a corner', () => {
    const zoomed = zoomAt(extent, plot, FITTED_VIEW, { x: 50, y: 120 }, 4);
    expect(zoomed).toEqual({ x: 25, y: 75, zoom: 4 });
  });
});

describe('panBy', () => {
  it('moves the map with the drag', () => {
    const view = { x: 100, y: 50, zoom: 4 };
    const panned = panBy(extent, plot, view, 16, -8);
    // 8 px/mm: dragging right shows more to the left, and dragging up shows more below
    expect(panned).toEqual({ x: 98, y: 49, zoom: 4 });
  });

  it('does nothing when fitted', () => {
    expect(panBy(extent, plot, FITTED_VIEW, 100, 100)).toEqual(clampView(extent, plot, FITTED_VIEW));
  });
});

describe('isFitted', () => {
  it('is true only at the fitted zoom', () => {
    expect(isFitted(extent, plot, FITTED_VIEW)).toBe(true);
    expect(isFitted(extent, plot, { x: 100, y: 50, zoom: 0.5 })).toBe(true);
    expect(isFitted(extent, plot, { x: 100, y: 50, zoom: 1.1 })).toBe(false);
  });
});

describe('visibleArea', () => {
  it('is the bed area under the plot area', () => {
    expect(visibleArea(extent, plot, { x: 100, y: 50, zoom: 4 })).toEqual({ minX: 75, maxX: 125, minY: 25, maxY: 75 });
  });
});

describe('tickStep', () => {
  it('keeps the fitted step when fitted, and moves to finer steps when zoomed in', () => {
    expect(tickStep(50, 1)).toBe(50);
    expect(tickStep(100, 1)).toBe(100);
    expect(tickStep(50, 1.5)).toBe(20);
    expect(tickStep(50, 4)).toBe(10);
    expect(tickStep(50, 6)).toBe(5);
    expect(tickStep(50, MAX_ZOOM)).toBe(2);
  });
});

describe('ticks', () => {
  it('lists the multiples of the step in the range', () => {
    expect(ticks(12.5, 41, 10)).toEqual([20, 30, 40]);
    expect(ticks(0, 100, 50)).toEqual([0, 50, 100]);
  });
});
