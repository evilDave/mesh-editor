import type { Rect } from './klipperConfig';

/** A run of connected extruding moves of one line width, as x, y pairs in printer coordinates */
export interface PrintPath {
  width: number;
  points: number[];
}

export interface FirstLayer {
  /** Height of the first extruding move, which the layer is taken to be at */
  z: number;
  paths: PrintPath[];
  /** Extent of the paths' centre lines */
  bounds: Rect;
  /** Total length of the extruding moves in X/Y */
  length: number;
}

// Used when the file has no ;WIDTH: comments, as Cura's output doesn't
export const DEFAULT_LINE_WIDTH_MM = 0.45;
const WIDTHS_PER_MM = 100;
// Moves this much above the first layer's height start the second layer
const LAYER_STEP_MM = 0.01;
// Arcs are drawn as straight pieces no longer than this
const ARC_SEGMENT_MM = 0.5;
const MAX_ARC_SEGMENTS = 720;
const INCH_MM = 25.4;

type Axis = 'X' | 'Y' | 'Z';
const AXES: Axis[] = ['X', 'Y', 'Z'];

function parseWords(code: string): Map<string, number> {
  const words = new Map<string, number>();
  for (const match of code.matchAll(/([A-Z])\s*([-+]?(?:\d+\.?\d*|\.\d+))/gi)) {
    words.set(match[1].toUpperCase(), Number(match[2]));
  }
  return words;
}

/**
 * Follows a G-code file line by line and collects the extruding moves of the first layer. Coordinates and extrusion
 * modes follow Klipper: G90/G91 set absolute or relative X/Y/Z, and E is relative under M83 or G91. Feed lines with
 * line() until it returns false, then read result().
 */
export class FirstLayerReader {
  // Physical position; NaN until a move or G92 makes it known, as after homing or at the start of the file
  private position: Record<Axis, number> = { X: NaN, Y: NaN, Z: NaN };
  // G92 offsets, as physical minus programmed position
  private offset: Record<Axis, number> = { X: 0, Y: 0, Z: 0 };
  private absoluteCoords = true;
  private absoluteExtrude = true;
  private e = 0;
  private units = 1;
  private width = DEFAULT_LINE_WIDTH_MM;
  private layerZ: number | null = null;
  private paths: PrintPath[] = [];
  private current: PrintPath | null = null;
  private length = 0;
  private done = false;

  /** Returns false once the first layer is complete, after which further lines are ignored */
  line(raw: string): boolean {
    if (this.done) return false;
    const semicolon = raw.indexOf(';');
    // Slicers put the width on a line of its own; rounding it lets Arachne's slightly varying walls join into paths
    const width = /^\s*;\s*WIDTH:\s*([\d.]+)/i.exec(raw);
    if (width && Number(width[1]) > 0) this.width = Math.round(Number(width[1]) * WIDTHS_PER_MM) / WIDTHS_PER_MM;
    const code = (semicolon >= 0 ? raw.slice(0, semicolon) : raw).trim();
    if (!code) return true;
    const command = /^([GM])(\d+)(?!\d)/i.exec(code);
    if (!command) return true;
    const name = `${command[1].toUpperCase()}${Number(command[2])}`;
    const words = parseWords(code.slice(command[0].length));
    switch (name) {
      case 'G0':
      case 'G1':
        this.move(words, null);
        break;
      case 'G2':
      case 'G3':
        this.move(words, name === 'G2' ? 'cw' : 'ccw');
        break;
      case 'G20':
        this.units = INCH_MM;
        break;
      case 'G21':
        this.units = 1;
        break;
      case 'G28':
        for (const axis of AXES) {
          if (!AXES.some((a) => words.has(a)) || words.has(axis)) this.position[axis] = NaN;
        }
        this.endPath();
        break;
      case 'G90':
        this.absoluteCoords = true;
        break;
      case 'G91':
        this.absoluteCoords = false;
        break;
      case 'G92': {
        const all = !['X', 'Y', 'Z', 'E'].some((a) => words.has(a));
        for (const axis of AXES) {
          const value = words.get(axis);
          if (all || value !== undefined) this.offset[axis] = this.position[axis] - (value ?? 0) * this.units;
        }
        if (all || words.has('E')) this.e = (words.get('E') ?? 0) * this.units;
        break;
      }
      case 'M82':
        this.absoluteExtrude = true;
        break;
      case 'M83':
        this.absoluteExtrude = false;
        break;
    }
    return !this.done;
  }

  result(): FirstLayer | null {
    this.endPath();
    if (this.layerZ === null || !this.paths.length) return null;
    const bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
    for (const { points } of this.paths) {
      for (let k = 0; k < points.length; k += 2) {
        bounds.minX = Math.min(bounds.minX, points[k]);
        bounds.maxX = Math.max(bounds.maxX, points[k]);
        bounds.minY = Math.min(bounds.minY, points[k + 1]);
        bounds.maxY = Math.max(bounds.maxY, points[k + 1]);
      }
    }
    return { z: this.layerZ, paths: this.paths, bounds, length: this.length };
  }

  private target(words: Map<string, number>, axis: Axis): number {
    const value = words.get(axis);
    if (value === undefined) return this.position[axis];
    const mm = value * this.units;
    return this.absoluteCoords ? mm + this.offset[axis] : this.position[axis] + mm;
  }

  private move(words: Map<string, number>, arc: 'cw' | 'ccw' | null) {
    const from = { ...this.position };
    const to = { X: this.target(words, 'X'), Y: this.target(words, 'Y'), Z: this.target(words, 'Z') };
    let extruded = 0;
    const e = words.get('E');
    if (e !== undefined) {
      const mm = e * this.units;
      const relative = !this.absoluteCoords || !this.absoluteExtrude;
      extruded = relative ? mm : mm - this.e;
      this.e = relative ? this.e + mm : mm;
    }
    this.position = to;

    const moved = from.X !== to.X || from.Y !== to.Y || arc !== null;
    const known = [from.X, from.Y, to.X, to.Y, to.Z].every(Number.isFinite);
    if (extruded <= 0 || !moved || !known) {
      this.endPath();
      return;
    }
    if (this.layerZ === null) this.layerZ = to.Z;
    if (to.Z > this.layerZ + LAYER_STEP_MM) {
      this.done = true;
      this.endPath();
      return;
    }

    const points = arc ? arcPoints(from, to, words, arc, this.units) : [to.X, to.Y];
    if (!this.current || this.current.width !== this.width) {
      this.endPath();
      this.current = { width: this.width, points: [from.X, from.Y] };
    }
    let [x, y] = [from.X, from.Y];
    for (let k = 0; k < points.length; k += 2) {
      this.length += Math.hypot(points[k] - x, points[k + 1] - y);
      [x, y] = [points[k], points[k + 1]];
    }
    this.current.points.push(...points);
  }

  private endPath() {
    if (this.current && this.current.points.length >= 4) this.paths.push(this.current);
    this.current = null;
  }
}

/** Points along an arc after its start, ending at its end; I and J give the centre relative to the start, or R the radius */
function arcPoints(
  from: Record<Axis, number>,
  to: Record<Axis, number>,
  words: Map<string, number>,
  direction: 'cw' | 'ccw',
  units: number,
): number[] {
  const clockwise = direction === 'cw';
  let cx: number;
  let cy: number;
  const r = words.get('R');
  if (r !== undefined && !words.has('I') && !words.has('J')) {
    const radius = Math.abs(r * units);
    const [mx, my] = [(from.X + to.X) / 2, (from.Y + to.Y) / 2];
    const chord = Math.hypot(to.X - from.X, to.Y - from.Y);
    if (chord === 0 || chord > 2 * radius + 1e-9) return [to.X, to.Y];
    const h = Math.sqrt(Math.max(0, radius * radius - (chord / 2) ** 2));
    // A positive R takes the shorter arc, which has its centre on the right of the chord for clockwise
    const side = (clockwise ? 1 : -1) * (r > 0 ? 1 : -1);
    cx = mx + (side * h * (to.Y - from.Y)) / chord;
    cy = my - (side * h * (to.X - from.X)) / chord;
  } else {
    cx = from.X + (words.get('I') ?? 0) * units;
    cy = from.Y + (words.get('J') ?? 0) * units;
  }
  const radius = Math.hypot(from.X - cx, from.Y - cy);
  const start = Math.atan2(from.Y - cy, from.X - cx);
  let sweep = Math.atan2(to.Y - cy, to.X - cx) - start;
  if (clockwise && sweep >= 0) sweep -= 2 * Math.PI;
  if (!clockwise && sweep <= 0) sweep += 2 * Math.PI;
  const count = Math.min(MAX_ARC_SEGMENTS, Math.max(1, Math.ceil((Math.abs(sweep) * radius) / ARC_SEGMENT_MM)));
  const points: number[] = [];
  for (let k = 1; k < count; k++) {
    const angle = start + (sweep * k) / count;
    points.push(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle));
  }
  points.push(to.X, to.Y);
  return points;
}

export function parseFirstLayer(text: string): FirstLayer | null {
  const reader = new FirstLayerReader();
  for (const line of text.split(/\r?\n/)) {
    if (!reader.line(line)) break;
  }
  return reader.result();
}

// Prusa's binary G-code starts with this; it has to be converted to plain text first
const BINARY_GCODE_MAGIC = 'GCDE';

/** Reads only as much of the file as the first layer needs, since sliced files can run to hundreds of megabytes */
export async function readFirstLayer(file: Blob): Promise<FirstLayer> {
  const head = await file.slice(0, BINARY_GCODE_MAGIC.length).text();
  if (head === BINARY_GCODE_MAGIC) throw new Error('binary G-code (.bgcode) is not supported; export plain G-code');
  const reader = new FirstLayerReader();
  const stream = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  try {
    for (;;) {
      const { done, value } = await stream.read();
      const lines = (rest + (value ?? '')).split(/\r?\n/);
      rest = done ? '' : (lines.pop() ?? '');
      if (!lines.every((line) => reader.line(line)) || done) break;
    }
  } finally {
    await stream.cancel().catch(() => {});
  }
  const layer = reader.result();
  if (!layer) throw new Error('no extruding moves found');
  return layer;
}

/** Length of a segment that lies inside the rectangle, by clipping it to each edge in turn */
function lengthInside(x0: number, y0: number, x1: number, y1: number, rect: Rect): number {
  const [dx, dy] = [x1 - x0, y1 - y0];
  let t0 = 0;
  let t1 = 1;
  const edges: [number, number][] = [
    [-dx, x0 - rect.minX],
    [dx, rect.maxX - x0],
    [-dy, y0 - rect.minY],
    [dy, rect.maxY - y0],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return 0;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return 0;
  }
  return (t1 - t0) * Math.hypot(dx, dy);
}

/** Share of the layer's path length that lies outside the rectangle, from 0 to 1 */
export function fractionOutside(layer: FirstLayer, rect: Rect): number {
  if (layer.length === 0) return 0;
  let inside = 0;
  for (const { points } of layer.paths) {
    for (let k = 2; k < points.length; k += 2) {
      inside += lengthInside(points[k - 2], points[k - 1], points[k], points[k + 1], rect);
    }
  }
  return Math.max(0, 1 - inside / layer.length);
}

// An eighth of a typical line width, and half a pixel in the overlay at 10 px/mm, so simplifying doesn't show
export const SIMPLIFY_TOLERANCE_MM = 0.05;

/** Douglas–Peucker: keeps the points a line moves away from by more than the tolerance */
function simplifyPoints(points: number[], tolerance: number): number[] {
  const count = points.length / 2;
  if (count <= 2) return points;
  const keep = new Uint8Array(count);
  keep[0] = keep[count - 1] = 1;
  const stack: [number, number][] = [[0, count - 1]];
  while (stack.length) {
    const [first, last] = stack.pop()!;
    const [ax, ay, bx, by] = [points[first * 2], points[first * 2 + 1], points[last * 2], points[last * 2 + 1]];
    const [dx, dy] = [bx - ax, by - ay];
    const lengthSq = dx * dx + dy * dy;
    let worst = -1;
    let worstDistance = tolerance;
    for (let k = first + 1; k < last; k++) {
      const [px, py] = [points[k * 2] - ax, points[k * 2 + 1] - ay];
      // Distance from the segment, so a path that doubles back on itself is not cut short
      const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSq));
      const distance = Math.hypot(px - t * dx, py - t * dy);
      if (distance > worstDistance) [worst, worstDistance] = [k, distance];
    }
    if (worst < 0) continue;
    keep[worst] = 1;
    stack.push([first, worst], [worst, last]);
  }
  return points.filter((_, index) => keep[index >> 1]);
}

/** The same layer with fewer points, for keeping in storage; the length and bounds are those of the original */
export function simplifyLayer(layer: FirstLayer, tolerance = SIMPLIFY_TOLERANCE_MM): FirstLayer {
  return { ...layer, paths: layer.paths.map((path) => ({ ...path, points: simplifyPoints(path.points, tolerance) })) };
}

/**
 * The bed as the slicer has it, from the settings OrcaSlicer, PrusaSlicer and others write as comments, such as
 * `; printable_area = 0x0,232x0,232x228,0x228`. Returns the shape's bounding rectangle, or null when there is none.
 */
export function slicerBed(text: string): Rect | null {
  const match = /^;\s*(?:printable_area|bed_shape)\s*=\s*(.+)$/m.exec(text);
  if (!match) return null;
  const corners = [...match[1].matchAll(/(-?\d+(?:\.\d+)?)\s*x\s*(-?\d+(?:\.\d+)?)/g)].map((m) => [
    Number(m[1]),
    Number(m[2]),
  ]);
  if (corners.length < 3) return null;
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([, y]) => y);
  const rect = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
  return rect.maxX > rect.minX && rect.maxY > rect.minY ? rect : null;
}

// Slicers write their settings at the end of the file, and some repeat a few in the header
const SETTINGS_TAIL_BYTES = 1 << 20;
const SETTINGS_HEAD_BYTES = 1 << 16;

/** Looks for the slicer's bed in the file's settings block at the end, then in its header */
export async function readSlicerBed(file: Blob): Promise<Rect | null> {
  const tail = await file.slice(Math.max(0, file.size - SETTINGS_TAIL_BYTES)).text();
  return slicerBed(tail) ?? slicerBed(await file.slice(0, SETTINGS_HEAD_BYTES).text());
}
