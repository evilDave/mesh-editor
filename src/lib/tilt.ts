/*
 * Tilts the mesh about a line on the bed, as if the bed were rotated about it. The angles involved are tiny, so each
 * point keeps its X and Y and only rises or falls in proportion to its distance from the line.
 */
import { gridX, gridY, type MeshGrid } from './interpolate';
import type { Rect } from './klipperConfig';

export type TiltPreset =
  | 'y-axis'
  | 'x-axis'
  | 'centre-front-back'
  | 'centre-left-right'
  | 'diagonal-front-left'
  | 'diagonal-front-right'
  | 'custom';
export type TiltDirection = 'anticlockwise' | 'clockwise';
export type TiltUnit = 'mm' | 'degrees';

export interface TiltLine {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface TiltSettings {
  enabled: boolean;
  preset: TiltPreset;
  /** Runs from start to end; clockwise and anticlockwise are as seen looking along it from its start */
  line: TiltLine;
  direction: TiltDirection;
  unit: TiltUnit;
  /** In the chosen unit and never negative; the direction gives the sense */
  amount: number;
  /** Distance from the line to the furthest part of the bed when last set, which is where a mm amount is the rise */
  reach: number;
}

export interface TiltHandle {
  x: number;
  y: number;
  /** Signed distance from the line, positive to its right */
  offset: number;
}

export interface Point {
  x: number;
  y: number;
}

export type TiltTarget = 'start' | 'end' | 'handle' | 'line';

// Yellow is clear of the blue–white–red height palette and of the other overlays
export const TILT_COLOUR = '#facc15';

// Shorter lines leave the direction too uncertain to tilt about
export const MIN_TILT_LINE_MM = 5;

export const TILT_LIMITS: Record<TiltUnit, { min: number; max: number; step: number }> = {
  mm: { min: 0, max: 1, step: 0.005 },
  degrees: { min: 0, max: 0.25, step: 0.0005 },
};
export const TILT_ENTRY_STEP: Record<TiltUnit, number> = { mm: 0.01, degrees: 0.001 };
export const TILT_DIGITS: Record<TiltUnit, number> = { mm: 3, degrees: 4 };

const GRAB_PX = 10;
const LINE_GRAB_PX = 6;

/** Each axis preset runs so that anticlockwise raises the bed on its far side, as gantry sag needs */
export const TILT_PRESETS: { value: TiltPreset; label: string }[] = [
  { value: 'y-axis', label: 'Y axis (X = 0), seen from the front' },
  { value: 'x-axis', label: 'X axis (Y = 0), seen from the right' },
  { value: 'centre-front-back', label: 'Centreline, seen from the front' },
  { value: 'centre-left-right', label: 'Centreline, seen from the right' },
  { value: 'diagonal-front-left', label: 'Diagonal, from front left' },
  { value: 'diagonal-front-right', label: 'Diagonal, from front right' },
  { value: 'custom', label: 'Custom line' },
];

export const DEFAULT_TILT: TiltSettings = {
  enabled: false,
  preset: 'y-axis',
  line: { x0: 0, y0: 0, x1: 0, y1: 1 },
  direction: 'anticlockwise',
  unit: 'mm',
  amount: 0.1,
  reach: 0,
};

const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
const toDegrees = (radians: number) => (radians * 180) / Math.PI;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const lineLength = (line: TiltLine) => Math.hypot(line.x1 - line.x0, line.y1 - line.y0);

export function presetLine(preset: TiltPreset, bed: Rect, current: TiltLine): TiltLine {
  const midX = (bed.minX + bed.maxX) / 2;
  const midY = (bed.minY + bed.maxY) / 2;
  const lines: Record<Exclude<TiltPreset, 'custom'>, TiltLine> = {
    'y-axis': { x0: 0, y0: bed.minY, x1: 0, y1: bed.maxY },
    'x-axis': { x0: bed.maxX, y0: 0, x1: bed.minX, y1: 0 },
    'centre-front-back': { x0: midX, y0: bed.minY, x1: midX, y1: bed.maxY },
    'centre-left-right': { x0: bed.maxX, y0: midY, x1: bed.minX, y1: midY },
    'diagonal-front-left': { x0: bed.minX, y0: bed.minY, x1: bed.maxX, y1: bed.maxY },
    'diagonal-front-right': { x0: bed.maxX, y0: bed.minY, x1: bed.minX, y1: bed.maxY },
  };
  return preset === 'custom' ? current : lines[preset];
}

/** Signed distance from the line, positive to its right looking along it from its start */
export function offsetFrom(line: TiltLine, x: number, y: number): number {
  const length = lineLength(line);
  if (length === 0) return 0;
  return ((x - line.x0) * (line.y1 - line.y0) - (y - line.y0) * (line.x1 - line.x0)) / length;
}

const corners = (bed: Rect) => [
  { x: bed.minX, y: bed.minY },
  { x: bed.maxX, y: bed.minY },
  { x: bed.maxX, y: bed.maxY },
  { x: bed.minX, y: bed.maxY },
];

/** The furthest part of the bed from the line, where a mm amount is measured; the right of the line wins a tie */
export function tiltHandle(line: TiltLine, bed: Rect): TiltHandle | null {
  if (lineLength(line) < MIN_TILT_LINE_MM) return null;
  const offsets = corners(bed).map((corner) => ({ ...corner, offset: offsetFrom(line, corner.x, corner.y) }));
  const reach = Math.max(...offsets.map((c) => Math.abs(c.offset)));
  if (reach <= 0) return null;
  const tolerance = reach * 1e-9;
  const right = offsets.filter((c) => c.offset >= reach - tolerance);
  const furthest = right.length ? right : offsets.filter((c) => -c.offset >= reach - tolerance);
  return {
    x: furthest.reduce((sum, c) => sum + c.x, 0) / furthest.length,
    y: furthest.reduce((sum, c) => sum + c.y, 0) / furthest.length,
    offset: Math.sign(furthest[0].offset) * reach,
  };
}

export const reachOf = (line: TiltLine, bed: Rect) => Math.abs(tiltHandle(line, bed)?.offset ?? 0);

/** Preset lines follow the bed, and the reach is refreshed so a mm amount stays the rise at the bed's far edge */
export function fitTilt(settings: TiltSettings, bed: Rect): TiltSettings {
  const line = presetLine(settings.preset, bed, settings.line);
  return { ...settings, line, reach: reachOf(line, bed) };
}

/** Rise per mm to the right of the line */
export function tiltSlope(settings: TiltSettings): number {
  if (!settings.enabled || lineLength(settings.line) < MIN_TILT_LINE_MM) return 0;
  const magnitude =
    settings.unit === 'degrees'
      ? Math.tan(toRadians(settings.amount))
      : settings.reach > 0
        ? settings.amount / settings.reach
        : 0;
  return settings.direction === 'anticlockwise' ? magnitude : -magnitude;
}

export function tiltAt(settings: TiltSettings, x: number, y: number): number {
  const slope = tiltSlope(settings);
  return slope === 0 ? 0 : slope * offsetFrom(settings.line, x, y);
}

/** The tilt at each point of a grid, matching its values */
export function tiltGrid(settings: TiltSettings, grid: MeshGrid): number[][] {
  return grid.values.map((row, j) => row.map((_, i) => tiltAt(settings, gridX(grid, i), gridY(grid, j))));
}

/** The amount in either unit; mm is the rise at the bed's far edge */
export function amountIn(settings: TiltSettings, unit: TiltUnit): number {
  if (unit === settings.unit) return settings.amount;
  if (settings.reach <= 0) return 0;
  return unit === 'degrees'
    ? toDegrees(Math.atan2(settings.amount, settings.reach))
    : Math.tan(toRadians(settings.amount)) * settings.reach;
}

export function withUnit(settings: TiltSettings, unit: TiltUnit): TiltSettings {
  return { ...settings, unit, amount: amountIn(settings, unit) };
}

export function withAmount(settings: TiltSettings, amount: number): TiltSettings {
  const { min, max } = TILT_LIMITS[settings.unit];
  return { ...settings, amount: Number.isFinite(amount) ? clamp(amount, min, max) : settings.amount };
}

/** Sets the tilt from how far the handle has been raised or lowered; going past level reverses the direction */
export function withRise(settings: TiltSettings, rise: number, handle: TiltHandle): TiltSettings {
  const mm = Math.abs(rise);
  const amount = settings.unit === 'mm' ? mm : settings.reach > 0 ? toDegrees(Math.atan2(mm, settings.reach)) : 0;
  const direction: TiltDirection = rise * handle.offset >= 0 ? 'anticlockwise' : 'clockwise';
  return withAmount({ ...settings, direction }, Number(amount.toFixed(TILT_DIGITS[settings.unit])));
}

/** Handle travel when dragging it can't follow the mesh's height on screen, as in 2D or looking straight down */
export const TILT_RISE_PER_PX = 0.001;
/** Holding Shift while dragging the handle moves it this much slower */
export const TILT_FINE_FACTOR = 0.1;

export const clampPoint = (point: Point, area: Rect): Point => ({
  x: clamp(point.x, area.minX, area.maxX),
  y: clamp(point.y, area.minY, area.maxY),
});

/** The line once the target is dragged between two bed points; drawing makes a new line between them instead */
export function draggedLine(
  target: Exclude<TiltTarget, 'handle'> | 'draw',
  line: TiltLine,
  from: Point,
  to: Point,
  area: Rect,
): TiltLine {
  const end = clampPoint(to, area);
  const start = clampPoint(from, area);
  const next =
    target === 'start'
      ? { ...line, x0: end.x, y0: end.y }
      : target === 'end'
        ? { ...line, x1: end.x, y1: end.y }
        : target === 'line'
          ? moveLine(line, to.x - from.x, to.y - from.y, area)
          : { x0: start.x, y0: start.y, x1: end.x, y1: end.y };
  return roundLine(next);
}

/** Which side of the bed goes up, in plain words; null when level */
export function risingSide(settings: TiltSettings): string | null {
  const slope = tiltSlope(settings);
  const length = lineLength(settings.line);
  if (slope === 0 || length === 0) return null;
  const sense = Math.sign(slope);
  const nx = (sense * (settings.line.y1 - settings.line.y0)) / length;
  const ny = (-sense * (settings.line.x1 - settings.line.x0)) / length;
  const words = [ny > 0.38 ? 'back' : ny < -0.38 ? 'front' : '', nx > 0.38 ? 'right' : nx < -0.38 ? 'left' : ''];
  return words.filter(Boolean).join(' ');
}

const mmText = (value: number) => `${Number(value.toFixed(1))}`;

export function describeTilt(settings: TiltSettings): string | null {
  if (tiltSlope(settings) === 0) return null;
  const { line, direction } = settings;
  const mm = amountIn(settings, 'mm');
  const degrees = amountIn(settings, 'degrees');
  const side = risingSide(settings);
  return (
    `Tilted ${direction} by ${mm.toFixed(TILT_DIGITS.mm)} mm (${degrees.toFixed(TILT_DIGITS.degrees)}°) about the line from ` +
    `(${mmText(line.x0)}, ${mmText(line.y0)}) to (${mmText(line.x1)}, ${mmText(line.y1)})${side ? `, raising the ${side}` : ''}.`
  );
}

/** The whole line through the segment, clipped to the area; null when it misses */
export function lineAcross(line: TiltLine, area: Rect): TiltLine | null {
  const dx = line.x1 - line.x0;
  const dy = line.y1 - line.y0;
  if (dx === 0 && dy === 0) return null;
  let from = -Infinity;
  let to = Infinity;
  const limit = (p: number, q: number) => {
    if (p === 0) return q >= 0;
    const t = q / p;
    if (p < 0) from = Math.max(from, t);
    else to = Math.min(to, t);
    return true;
  };
  const inside =
    limit(-dx, line.x0 - area.minX) &&
    limit(dx, area.maxX - line.x0) &&
    limit(-dy, line.y0 - area.minY) &&
    limit(dy, area.maxY - line.y0);
  if (!inside || from > to) return null;
  return { x0: line.x0 + from * dx, y0: line.y0 + from * dy, x1: line.x0 + to * dx, y1: line.y0 + to * dy };
}

export function clampLine(line: TiltLine, area: Rect): TiltLine {
  return {
    x0: clamp(line.x0, area.minX, area.maxX),
    y0: clamp(line.y0, area.minY, area.maxY),
    x1: clamp(line.x1, area.minX, area.maxX),
    y1: clamp(line.y1, area.minY, area.maxY),
  };
}

/** Tenths of a mm, which is as fine as a line placed by hand needs */
export const roundLine = (line: TiltLine): TiltLine => ({
  x0: Math.round(line.x0 * 10) / 10,
  y0: Math.round(line.y0 * 10) / 10,
  x1: Math.round(line.x1 * 10) / 10,
  y1: Math.round(line.y1 * 10) / 10,
});

/** Moves the whole line by the offset without letting either end leave the area */
export function moveLine(line: TiltLine, dx: number, dy: number, area: Rect): TiltLine {
  const shiftX = clamp(dx, area.minX - Math.min(line.x0, line.x1), area.maxX - Math.max(line.x0, line.x1));
  const shiftY = clamp(dy, area.minY - Math.min(line.y0, line.y1), area.maxY - Math.max(line.y0, line.y1));
  return { x0: line.x0 + shiftX, y0: line.y0 + shiftY, x1: line.x1 + shiftX, y1: line.y1 + shiftY };
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq, 0, 1);
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** What the pointer would pick up, in screen pixels; the ends win over the handle, which wins over the line */
export function tiltTargetAt(
  pointer: Point,
  start: Point,
  end: Point,
  handle: Point | null,
): TiltTarget | null {
  const near = (p: Point) => Math.hypot(p.x - pointer.x, p.y - pointer.y) <= GRAB_PX;
  if (near(end)) return 'end';
  if (near(start)) return 'start';
  if (handle && near(handle)) return 'handle';
  return distanceToSegment(pointer, start, end) <= LINE_GRAB_PX ? 'line' : null;
}

export function tiltCursor(target: TiltTarget | null, dragging: boolean, canDraw: boolean): string | undefined {
  if (dragging) return 'grabbing';
  if (target === 'handle') return 'ns-resize';
  if (target === 'line') return 'move';
  if (target) return 'grab';
  return canDraw ? 'crosshair' : undefined;
}

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** Settings saved by an older version, or hand edited, fall back to the defaults field by field */
export function sanitiseTilt(value: unknown): TiltSettings {
  const stored = (value ?? {}) as Partial<TiltSettings>;
  const line = (stored.line ?? {}) as Partial<TiltLine>;
  const unit = stored.unit === 'mm' || stored.unit === 'degrees' ? stored.unit : DEFAULT_TILT.unit;
  const { min, max } = TILT_LIMITS[unit];
  const lineFits = [line.x0, line.y0, line.x1, line.y1].every(isFiniteNumber);
  return {
    enabled: stored.enabled === true,
    preset: TILT_PRESETS.some((p) => p.value === stored.preset) ? stored.preset! : DEFAULT_TILT.preset,
    line: lineFits ? (line as TiltLine) : DEFAULT_TILT.line,
    direction: stored.direction === 'clockwise' ? 'clockwise' : 'anticlockwise',
    unit,
    amount: isFiniteNumber(stored.amount) ? clamp(stored.amount, min, max) : DEFAULT_TILT.amount,
    reach: isFiniteNumber(stored.reach) && stored.reach >= 0 ? stored.reach : 0,
  };
}
