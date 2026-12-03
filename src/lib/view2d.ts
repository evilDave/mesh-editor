import type { Rect } from './klipperConfig';

/** How far the 2D view is zoomed in, and the bed point (mm) at the middle of the plot area */
export interface View2D {
  x: number;
  y: number;
  zoom: number;
}

/** The part of the canvas the map is fitted into, in CSS pixels */
export interface PlotBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A bed point (x, y) is drawn at (left + (x - extent.minX) * scale, top + (extent.maxY - y) * scale) */
export interface Layout2D {
  scale: number;
  left: number;
  top: number;
}

export interface Point {
  x: number;
  y: number;
}

export const MAX_ZOOM = 20;

/** The whole extent, fitted to the plot area. The centre is filled in by clampView */
export const FITTED_VIEW: View2D = { x: 0, y: 0, zoom: 1 };

/** Finer tick steps to move to as the view zooms in */
const TICK_STEPS = [1, 2, 5, 10, 20, 50, 100];

function fitScale(extent: Rect, plot: PlotBox): number {
  return Math.min(plot.width / (extent.maxX - extent.minX), plot.height / (extent.maxY - extent.minY));
}

function clampAxis(centre: number, min: number, max: number, halfVisible: number): number {
  const low = min + halfVisible;
  const high = max - halfVisible;
  return low >= high ? (min + max) / 2 : Math.min(high, Math.max(low, centre));
}

/**
 * Keeps the zoom between fitted and MAX_ZOOM, and the view over the extent: centred along an axis where the whole
 * extent fits, and otherwise not showing anything past its edges.
 */
export function clampView(extent: Rect, plot: PlotBox, view: View2D): View2D {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, view.zoom));
  const scale = fitScale(extent, plot) * zoom;
  return {
    x: clampAxis(view.x, extent.minX, extent.maxX, plot.width / 2 / scale),
    y: clampAxis(view.y, extent.minY, extent.maxY, plot.height / 2 / scale),
    zoom,
  };
}

export function isFitted(extent: Rect, plot: PlotBox, view: View2D): boolean {
  return clampView(extent, plot, view).zoom === 1;
}

export function layoutFor(extent: Rect, plot: PlotBox, view: View2D): Layout2D {
  const { x, y, zoom } = clampView(extent, plot, view);
  const scale = fitScale(extent, plot) * zoom;
  return {
    scale,
    left: plot.left + plot.width / 2 - (x - extent.minX) * scale,
    top: plot.top + plot.height / 2 - (extent.maxY - y) * scale,
  };
}

/** The bed point under a canvas point */
export function toBed(extent: Rect, layout: Layout2D, point: Point): Point {
  return {
    x: extent.minX + (point.x - layout.left) / layout.scale,
    y: extent.maxY - (point.y - layout.top) / layout.scale,
  };
}

/** Zooms by factor, keeping the bed point under the canvas point where it is unless that would show past the edges */
export function zoomAt(extent: Rect, plot: PlotBox, view: View2D, point: Point, factor: number): View2D {
  const current = clampView(extent, plot, view);
  const under = toBed(extent, layoutFor(extent, plot, current), point);
  const zoom = Math.min(MAX_ZOOM, Math.max(1, current.zoom * factor));
  const scale = fitScale(extent, plot) * zoom;
  return clampView(extent, plot, {
    x: under.x - (point.x - (plot.left + plot.width / 2)) / scale,
    y: under.y + (point.y - (plot.top + plot.height / 2)) / scale,
    zoom,
  });
}

/** Moves the view so the map follows a drag of (dx, dy) canvas pixels */
export function panBy(extent: Rect, plot: PlotBox, view: View2D, dx: number, dy: number): View2D {
  const current = clampView(extent, plot, view);
  const scale = fitScale(extent, plot) * current.zoom;
  return clampView(extent, plot, { x: current.x - dx / scale, y: current.y + dy / scale, zoom: current.zoom });
}

/** The bed area the plot area shows */
export function visibleArea(extent: Rect, plot: PlotBox, view: View2D): Rect {
  const layout = layoutFor(extent, plot, view);
  const topLeft = toBed(extent, layout, { x: plot.left, y: plot.top });
  const bottomRight = toBed(extent, layout, { x: plot.left + plot.width, y: plot.top + plot.height });
  return { minX: topLeft.x, maxX: bottomRight.x, minY: bottomRight.y, maxY: topLeft.y };
}

/**
 * The fitted view's tick step, or once zoomed in the finest step that keeps ticks more than half as far apart on
 * screen as the fitted step does
 */
export function tickStep(fittedStep: number, zoom: number): number {
  return TICK_STEPS.find((step) => step * zoom > fittedStep / 2) ?? fittedStep;
}

/** Multiples of step from min to max */
export function ticks(min: number, max: number, step: number): number[] {
  const result: number[] = [];
  for (let k = Math.ceil(min / step); k * step <= max; k++) result.push(k * step);
  return result;
}
