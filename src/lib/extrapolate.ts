/*
 * Fills the points added around the measured ones. Each measured row is extended left and right, and each measured
 * column front and back, so variation along an edge is carried outwards by its own rows or columns. Corners combine
 * the extensions of the edge row and edge column they meet at.
 */

export type ExtensionMethod = 'flat' | 'slope' | 'curvature';
export type FittedMethod = Exclude<ExtensionMethod, 'flat'>;
export type ExtensionEasing = 'none' | 'fade' | 'exponential';
export type DistanceEasing = Exclude<ExtensionEasing, 'none'>;

export interface ExtensionSettings {
  method: ExtensionMethod;
  easing: ExtensionEasing;
  /** mm from the last measured point: fade is flat beyond it, exponential halves the slope every this far */
  easeDistance: Record<DistanceEasing, number>;
  /** Measured points, counted in from the edge, that the slope or curvature is fitted to */
  fitPoints: Record<FittedMethod, number>;
  /** Neighbouring rows or columns either side whose curvature is averaged in, for curvature only */
  smoothing: number;
}

export const DEFAULT_EXTENSION: ExtensionSettings = {
  method: 'curvature',
  easing: 'exponential',
  easeDistance: { fade: 25, exponential: 5 },
  fitPoints: { slope: 3, curvature: 4 },
  smoothing: 2,
};

/** Copies the nearest measured value, as Klipper does beyond the mesh */
export const FLAT_EXTENSION: ExtensionSettings = { ...DEFAULT_EXTENSION, method: 'flat' };

export const EXTENSION_LIMITS = {
  easeDistance: { min: 1, max: 150, step: 1 },
  fitPoints: { slope: { min: 2, max: 8, step: 1 }, curvature: { min: 3, max: 8, step: 1 } },
  smoothing: { min: 0, max: 8, step: 1 },
};

export const EXTENSION_METHODS: { value: ExtensionMethod; label: string }[] = [
  { value: 'flat', label: 'Flat' },
  { value: 'slope', label: 'Slope' },
  { value: 'curvature', label: 'Curvature' },
];

export const EXTENSION_EASINGS: { value: ExtensionEasing; label: string }[] = [
  { value: 'fade', label: 'Fade to flat' },
  { value: 'exponential', label: 'Exponential' },
  { value: 'none', label: 'None' },
];

/** Where the measured points sit within the grid */
export interface GridRegion {
  column: number;
  row: number;
  xCount: number;
  yCount: number;
}

// Intervals per mesh step when integrating the eased slope; far finer than the 6 decimal places Klipper saves need
const SIMPSON_INTERVALS = 32;

const within = (value: unknown, { min, max }: { min: number; max: number }): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

/** Settings saved by an older version, or hand edited, fall back to the defaults field by field */
export function sanitiseExtension(value: unknown): ExtensionSettings {
  const stored = (value ?? {}) as Partial<ExtensionSettings>;
  const fit = (stored.fitPoints ?? {}) as Partial<Record<FittedMethod, number>>;
  const easing = EXTENSION_EASINGS.some((e) => e.value === stored.easing) ? stored.easing! : DEFAULT_EXTENSION.easing;
  // Older settings kept one distance shared by both easings; it carries over to whichever was in use
  const shared = stored.easeDistance as unknown;
  const distances = (typeof shared === 'number' ? { [easing]: shared } : (shared ?? {})) as Partial<
    Record<DistanceEasing, number>
  >;
  const distance = (key: DistanceEasing) =>
    within(distances[key], EXTENSION_LIMITS.easeDistance) ? distances[key] : DEFAULT_EXTENSION.easeDistance[key];
  return {
    method: EXTENSION_METHODS.some((m) => m.value === stored.method) ? stored.method! : DEFAULT_EXTENSION.method,
    easing,
    easeDistance: { fade: distance('fade'), exponential: distance('exponential') },
    fitPoints: {
      slope: within(fit.slope, EXTENSION_LIMITS.fitPoints.slope) ? fit.slope : DEFAULT_EXTENSION.fitPoints.slope,
      curvature: within(fit.curvature, EXTENSION_LIMITS.fitPoints.curvature)
        ? fit.curvature
        : DEFAULT_EXTENSION.fitPoints.curvature,
    },
    smoothing: within(stored.smoothing, EXTENSION_LIMITS.smoothing) ? stored.smoothing : DEFAULT_EXTENSION.smoothing,
  };
}

export function describeExtension(settings: ExtensionSettings): string {
  if (settings.method === 'flat') return 'copy the nearest measured value, as Klipper does beyond the mesh';
  const fitted = settings.method === 'slope' ? 'slope' : 'slope and curvature';
  const eased =
    settings.easing === 'fade'
      ? `, easing to flat over ${settings.easeDistance.fade} mm`
      : settings.easing === 'exponential'
        ? `, with the slope halving every ${settings.easeDistance.exponential} mm`
        : '';
  const smoothed =
    settings.method === 'curvature' && settings.smoothing > 0
      ? `, with the curvature averaged over ${settings.smoothing} ${settings.smoothing === 1 ? 'line' : 'lines'} either side`
      : '';
  return `continue the ${fitted} fitted to the last ${settings.fitPoints[settings.method]} measured points${smoothed}${eased}`;
}

/** Scales the slope down with distance; slope0 is its rate of change at the edge */
function easingOf(settings: ExtensionSettings): { weight: (u: number) => number; slope0: number } {
  if (settings.easing === 'fade') {
    const distance = settings.easeDistance.fade;
    return {
      weight: (u) => {
        const t = u / distance;
        return t >= 1 ? 0 : 1 - t * t * (3 - 2 * t);
      },
      slope0: 0,
    };
  }
  if (settings.easing === 'exponential') {
    const rate = Math.LN2 / settings.easeDistance.exponential;
    return { weight: (u) => Math.exp(-rate * u), slope0: -rate };
  }
  return { weight: () => 1, slope0: 0 };
}

/** Least-squares slope and curvature of a curve held through the edge point, so the extension starts at its value */
function fitEdge(line: number[], step: number, points: number, degree: 1 | 2) {
  let tt = 0,
    ttt = 0,
    tttt = 0,
    tr = 0,
    ttr = 0;
  for (let k = 1; k < points; k++) {
    const t = -k * step;
    const r = line[k] - line[0];
    tt += t * t;
    ttt += t * t * t;
    tttt += t * t * t * t;
    tr += t * r;
    ttr += t * t * r;
  }
  // Best slope once the curvature is settled, so a smoothed curvature gets a slope that suits it
  const slopeFor = (curvature: number) => (tr - (curvature * ttt) / 2) / tt;
  if (degree === 1) return { slope: tr / tt, curvature: 0, slopeFor };
  // Basis t and t²/2, so the second coefficient is the curvature itself
  const a = tt,
    b = ttt / 2,
    d = tttt / 4;
  const det = a * d - b * b;
  return { slope: (tr * d - (ttr / 2) * b) / det, curvature: (a * (ttr / 2) - b * tr) / det, slopeFor };
}

interface EdgeFit {
  edge: number;
  slope: number;
  curvature: number;
  /** Steepest slope between neighbouring measured points along the line */
  steepest: number;
  slopeFor: (curvature: number) => number;
}

/** line[0] is the edge point and line[k] the point k steps in */
function fitLine(line: number[], step: number, settings: ExtensionSettings): EdgeFit {
  const edge = line[0];
  const wanted = settings.method === 'flat' ? 1 : settings.method === 'slope' ? 2 : 3;
  const points = settings.method === 'flat' ? 1 : Math.min(settings.fitPoints[settings.method], line.length);
  const degree = Math.min(wanted, points) - 1;
  if (degree < 1) return { edge, slope: 0, curvature: 0, steepest: 0, slopeFor: () => 0 };
  let steepest = 0;
  for (let k = 1; k < line.length; k++) steepest = Math.max(steepest, Math.abs(line[k] - line[k - 1]) / step);
  return { edge, ...fitEdge(line, step, points, degree as 1 | 2), steepest };
}

/** Curvature from a few probe points is mostly noise, so neighbouring lines along the edge share theirs */
function smoothCurvature(fits: EdgeFit[], settings: ExtensionSettings): EdgeFit[] {
  const radius = settings.method === 'curvature' ? settings.smoothing : 0;
  if (radius === 0) return fits;
  return fits.map((fit, n) => {
    let total = 0;
    let weights = 0;
    for (let d = -radius; d <= radius; d++) {
      const other = fits[n + d];
      if (!other) continue;
      const weight = radius + 1 - Math.abs(d);
      total += other.curvature * weight;
      weights += weight;
    }
    const curvature = total / weights;
    return { ...fit, curvature, slope: fit.slopeFor(curvature) };
  });
}

/**
 * The slope is never allowed past the steepest measured one along the line, so a fit can't run away. The curvature
 * eases out faster than the slope, so the extension bends only briefly before carrying on as a slope.
 */
function extendFit(fit: EdgeFit, step: number, count: number, settings: ExtensionSettings): number[] {
  const { edge, slope, curvature, steepest } = fit;
  if ((slope === 0 && curvature === 0) || count === 0) return Array(count).fill(edge);
  const { weight, slope0 } = easingOf(settings);
  // Holds the curvature continuous over the edge despite the easing bending the slope from the start
  const bend = curvature === 0 ? 0 : curvature - slope * slope0;
  const slopeAt = (u: number) => {
    const w = weight(u);
    return Math.max(-steepest, Math.min(steepest, slope * w + bend * u * w * w));
  };

  const h = step / SIMPSON_INTERVALS;
  const values: number[] = [];
  let z = edge;
  for (let n = 0; n < count; n++) {
    const start = n * step;
    let sum = slopeAt(start) + slopeAt(start + step);
    for (let s = 1; s < SIMPSON_INTERVALS; s++) sum += (s % 2 ? 4 : 2) * slopeAt(start + s * h);
    z += (sum * h) / 3;
    values.push(z);
  }
  return values;
}

/** Values outwards from an edge: line[0] is the edge point and line[k] the point k steps in */
export function extendLine(line: number[], step: number, count: number, settings: ExtensionSettings): number[] {
  return extendFit(fitLine(line, step, settings), step, count, settings);
}

/**
 * A grid the size of points, with the measured region copied and everything around it extended from that region.
 * Corners add the rise of the nearest edge row and edge column, rather than extending one extension again, which
 * would compound the fits.
 */
export function extrapolateRegion(
  points: number[][],
  region: GridRegion,
  spacing: { dx: number; dy: number },
  settings: ExtensionSettings,
): number[][] {
  const rows = points.length;
  const columns = points[0]?.length ?? 0;
  const { column, row, xCount, yCount } = region;
  const right = columns - column - xCount;
  const back = rows - row - yCount;

  const measured = points.slice(row, row + yCount).map((values) => values.slice(column, column + xCount));
  const measuredColumns = measured[0].map((_, i) => measured.map((values) => values[i]));
  const reversed = (lines: number[][]) => lines.map((line) => [...line].reverse());
  const extend = (lines: number[][], step: number, count: number) =>
    smoothCurvature(
      lines.map((line) => fitLine(line, step, settings)),
      settings,
    ).map((fit) => extendFit(fit, step, count, settings));

  const lefts = extend(measured, spacing.dx, column).map((values) => values.reverse());
  const rights = extend(reversed(measured), spacing.dx, right);
  const fronts = extend(measuredColumns, spacing.dy, row).map((values) => values.reverse());
  const backs = extend(reversed(measuredColumns), spacing.dy, back);

  const alongRow = (mj: number, i: number) =>
    i < column ? lefts[mj][i] : i >= column + xCount ? rights[mj][i - column - xCount] : measured[mj][i - column];
  const alongColumn = (mi: number, j: number) =>
    j < row ? fronts[mi][j] : j >= row + yCount ? backs[mi][j - row - yCount] : measured[j - row][mi];
  const clamp = (index: number, count: number) => Math.min(count - 1, Math.max(0, index));

  return Array.from({ length: rows }, (_, j) =>
    Array.from({ length: columns }, (_, i) => {
      const mj = j - row;
      const mi = i - column;
      if (mj >= 0 && mj < yCount) return alongRow(mj, i);
      if (mi >= 0 && mi < xCount) return alongColumn(mi, j);
      const cj = clamp(mj, yCount);
      const ci = clamp(mi, xCount);
      return alongRow(cj, i) + alongColumn(ci, j) - measured[cj][ci];
    }),
  );
}
