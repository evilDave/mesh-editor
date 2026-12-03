import { gridX, gridY, type MeshGrid } from './interpolate';
import type { BedMeshProfile, MachineInfo, Rect } from './klipperConfig';
import type { LoadedFile, MeshEntry, ResolvedMachine } from './library';
import { expandProfile, padGrid, tidy, type MeshExpansion } from './expand';
import {
  DEFAULT_EXTENSION,
  FLAT_EXTENSION,
  extrapolateRegion,
  sanitiseExtension,
  type ExtensionSettings,
} from './extrapolate';
import { DEFAULT_TILT, sanitiseTilt, tiltGrid, type TiltSettings } from './tilt';

/** Where the probed points sit within the grid; anything outside was added by expanding the mesh */
export interface MeasuredRegion {
  column: number;
  row: number;
  xCount: number;
  yCount: number;
}

export interface EditableMesh {
  id: string;
  /** profile.name is the editable mesh's own name, used for its [bed_mesh] section */
  profile: BedMeshProfile;
  /** Where the data came from, e.g. "default · printer.cfg" */
  origin: string;
  /** Bed and probe settings carried over from the source so the mesh renders the same without it */
  machine: MachineInfo;
  measured: MeasuredRegion;
  /** Each point's value when it was measured or added; points that now differ have been edited */
  baseline: number[][];
  /** How the added points are filled, kept so changing it can fill them again */
  extension: ExtensionSettings;
  /** Applied to the measured points before they are extended, and included in the baseline */
  tilt: TiltSettings;
  createdAt: number;
  modifiedAt: number;
}

export type MeshTracking = Pick<EditableMesh, 'measured' | 'baseline' | 'extension' | 'tilt'>;
/** Everything an undo step restores; the name is left alone so undo never reverts a rename */
export type EditSnapshot = Pick<EditableMesh, 'profile' | 'measured' | 'baseline' | 'extension' | 'tilt'>;

export type EditScope = 'all' | 'extended' | 'measured';

export interface EditHistory<T = number[][]> {
  undo: T[];
  redo: T[];
}

export const EMPTY_HISTORY: EditHistory<never> = { undo: [], redo: [] };

export interface PointMark {
  added: boolean;
  edited: boolean;
  /** Value when measured or added, left as a ghost once the point has been edited */
  original: number;
}

// Shape shows measured or added; colour shows edited, in a hue the height palette never uses
export const POINT_TINT = { unedited: '#ffffff', edited: '#a3e635', ghost: '#9ca3af' };
export const MEASURED_OUTLINE = '#e8e8e8';

// Below the 6 decimal places Klipper saves, so it only ignores floating point noise
const EDIT_TOLERANCE = 1e-9;

const KEY_PREFIX = 'editable::';
const STORAGE_KEY = 'mesh-editor:editable-meshes';
const HISTORY_LIMIT = 100;

export const editableKey = (id: string) => `${KEY_PREFIX}${id}`;
export const isEditableKey = (key: string | null | undefined) => Boolean(key?.startsWith(KEY_PREFIX));
export const editableIdFromKey = (key: string) => key.slice(KEY_PREFIX.length);

export function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  let n = 2;
  while (taken.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/**
 * Keeps the travel limits, so the bed set in the app for that printer applies to the copy too. Falls back to other
 * loaded files rather than freezing travel limits guessed from the mesh bounds.
 */
export function machineFrom(resolved: ResolvedMachine): MachineInfo {
  return {
    travel: resolved.travelSource === 'mesh bounds' ? null : resolved.travel,
    probe: resolved.probe,
    home: resolved.home,
    zeroReference: resolved.zeroReference,
  };
}

const copyGrid = (grid: number[][]) => grid.map((row) => [...row]);
const fullRegion = (profile: BedMeshProfile): MeasuredRegion => ({
  column: 0,
  row: 0,
  xCount: profile.xCount,
  yCount: profile.yCount,
});

/** Tracking is carried over when duplicating an editable mesh; otherwise every point counts as measured and unedited */
export function createEditable(
  profile: BedMeshProfile,
  origin: string,
  machine: MachineInfo,
  takenNames: string[],
  tracking?: MeshTracking,
): EditableMesh {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    profile: { ...profile, name: uniqueName(profile.name, takenNames), points: copyGrid(profile.points) },
    origin,
    machine,
    measured: tracking ? { ...tracking.measured } : fullRegion(profile),
    baseline: copyGrid(tracking?.baseline ?? profile.points),
    extension: tracking?.extension ?? DEFAULT_EXTENSION,
    tilt: tracking?.tilt ?? DEFAULT_TILT,
    createdAt: now,
    modifiedAt: now,
  };
}

/** Added points start out unedited at their extended value; existing points keep their original baseline */
export function expandEditable(
  mesh: EditableMesh,
  added: MeshExpansion,
  algo?: string,
  extension: ExtensionSettings = mesh.extension,
): EditableMesh {
  const profile = expandProfile(mesh.profile, added, algo);
  const padded = padGrid(mesh.profile.points, added);
  const expanded: EditableMesh = {
    ...mesh,
    profile,
    measured: { ...mesh.measured, column: mesh.measured.column + added.left, row: mesh.measured.row + added.front },
    baseline: padded.map((row, j) => row.map((z, i) => mesh.baseline[j - added.front]?.[i - added.left] ?? z)),
    modifiedAt: Date.now(),
  };
  return reextendEditable(expanded, extension, true);
}

/** Fills the added points again from the current measured values; edited added points survive only when kept */
export function reextendEditable(mesh: EditableMesh, extension: ExtensionSettings, keepEdits: boolean): EditableMesh {
  const { profile } = mesh;
  const extended = extrapolateRegion(profile.points, mesh.measured, spacingOf(profile), extension);
  const marks = pointMarks(mesh);
  return {
    ...mesh,
    profile: {
      ...profile,
      points: profile.points.map((row, j) =>
        row.map((z, i) => (!marks[j][i].added || (keepEdits && marks[j][i].edited) ? z : extended[j][i])),
      ),
    },
    baseline: mesh.baseline.map((row, j) => row.map((z, i) => (marks[j][i].added ? extended[j][i] : z))),
    extension,
    modifiedAt: Date.now(),
  };
}

const spacingOf = (profile: BedMeshProfile) => ({
  dx: profile.xCount > 1 ? (profile.maxX - profile.minX) / (profile.xCount - 1) : 0,
  dy: profile.yCount > 1 ? (profile.maxY - profile.minY) / (profile.yCount - 1) : 0,
});

/**
 * Swaps the mesh's tilt for another. Hand edits ride along as offsets from the tilted surface, and added points are
 * filled again from the tilted measured ones, so the order is always tilt, then extend, then hand edits.
 */
export function retiltEditable(mesh: EditableMesh, tilt: TiltSettings): EditableMesh {
  const grid: MeshGrid = { ...mesh.profile, values: mesh.profile.points };
  const before = tiltGrid(mesh.tilt, grid);
  const after = tiltGrid(tilt, grid);
  const shift = (values: number[][]) => values.map((row, j) => row.map((z, i) => z - before[j][i] + after[j][i]));
  const points = shift(mesh.profile.points);
  const baseline = shift(mesh.baseline);
  const tilted: EditableMesh = {
    ...mesh,
    profile: { ...mesh.profile, points },
    baseline,
    tilt,
    modifiedAt: Date.now(),
  };
  if (!isExpanded(mesh)) return tilted;
  const marks = pointMarks(mesh);
  const extended = extrapolateRegion(points, mesh.measured, spacingOf(mesh.profile), mesh.extension);
  return {
    ...tilted,
    profile: {
      ...tilted.profile,
      points: points.map((row, j) =>
        row.map((z, i) => (marks[j][i].added ? extended[j][i] + mesh.profile.points[j][i] - mesh.baseline[j][i] : z)),
      ),
    },
    baseline: baseline.map((row, j) => row.map((z, i) => (marks[j][i].added ? extended[j][i] : z))),
  };
}

/** The mesh as it would be without its tilt, for showing where it started */
export const untiltedProfile = (mesh: EditableMesh): BedMeshProfile =>
  retiltEditable(mesh, { ...mesh.tilt, enabled: false }).profile;

/** The measured points before any tilt or hand edits, over the measured area only, for showing where the mesh started */
export function originalProfile(mesh: EditableMesh): BedMeshProfile {
  const grid: MeshGrid = { ...mesh.profile, values: mesh.profile.points };
  const tilt = tiltGrid(mesh.tilt, grid);
  const { column, row, xCount, yCount } = mesh.measured;
  return {
    ...mesh.profile,
    points: mesh.baseline
      .slice(row, row + yCount)
      .map((values, j) => values.slice(column, column + xCount).map((z, i) => z - tilt[row + j][column + i])),
    xCount,
    yCount,
    minX: tidy(gridX(grid, column)),
    maxX: tidy(gridX(grid, column + xCount - 1)),
    minY: tidy(gridY(grid, row)),
    maxY: tidy(gridY(grid, row + yCount - 1)),
  };
}

/** Drops every added point, keeping the measured ones and any edits to them; the algorithm stays as it is */
export function revertToMeasured(mesh: EditableMesh): EditableMesh {
  if (!isExpanded(mesh)) return mesh;
  const grid: MeshGrid = { ...mesh.profile, values: mesh.profile.points };
  const { column, row, xCount, yCount } = mesh.measured;
  const crop = (values: number[][]) => values.slice(row, row + yCount).map((r) => r.slice(column, column + xCount));
  return {
    ...mesh,
    profile: {
      ...mesh.profile,
      points: crop(mesh.profile.points),
      xCount,
      yCount,
      minX: tidy(gridX(grid, column)),
      maxX: tidy(gridX(grid, column + xCount - 1)),
      minY: tidy(gridY(grid, row)),
      maxY: tidy(gridY(grid, row + yCount - 1)),
    },
    measured: fullRegion({ ...mesh.profile, xCount, yCount }),
    baseline: crop(mesh.baseline),
    modifiedAt: Date.now(),
  };
}

export function editCounts(mesh: EditableMesh): Record<EditScope, number> {
  const marks = pointMarks(mesh)
    .flat()
    .filter((m) => m.edited);
  const extended = marks.filter((m) => m.added).length;
  return { all: marks.length, extended, measured: marks.length - extended };
}

/** Returns edited points within the scope to the value they were measured or added at */
export function clearEdits(mesh: EditableMesh, scope: EditScope): EditableMesh {
  const marks = pointMarks(mesh);
  const inScope = (mark: PointMark) => scope === 'all' || mark.added === (scope === 'extended');
  return {
    ...mesh,
    profile: {
      ...mesh.profile,
      points: mesh.profile.points.map((row, j) => row.map((z, i) => (inScope(marks[j][i]) ? marks[j][i].original : z))),
    },
    modifiedAt: Date.now(),
  };
}

export const snapshotOf = ({ profile, measured, baseline, extension, tilt }: EditableMesh): EditSnapshot => ({
  profile,
  measured,
  baseline,
  extension,
  tilt,
});

export function restoreSnapshot(mesh: EditableMesh, snapshot: EditSnapshot): EditableMesh {
  return { ...mesh, ...snapshot, profile: { ...snapshot.profile, name: mesh.profile.name }, modifiedAt: Date.now() };
}

export function pointMarks(mesh: EditableMesh): PointMark[][] {
  const { column, row, xCount, yCount } = mesh.measured;
  return mesh.profile.points.map((values, j) =>
    values.map((z, i) => {
      const original = mesh.baseline[j]?.[i] ?? z;
      return {
        added: i < column || i >= column + xCount || j < row || j >= row + yCount,
        edited: Math.abs(z - original) > EDIT_TOLERANCE,
        original,
      };
    }),
  );
}

export function isExpanded(mesh: EditableMesh): boolean {
  const { column, row, xCount, yCount } = mesh.measured;
  return column > 0 || row > 0 || xCount < mesh.profile.xCount || yCount < mesh.profile.yCount;
}

/** Bounds of the measured points; null while nothing has been added around them */
export function measuredArea(mesh: EditableMesh): Rect | null {
  if (!isExpanded(mesh)) return null;
  const grid: MeshGrid = { ...mesh.profile, values: mesh.profile.points };
  const { column, row, xCount, yCount } = mesh.measured;
  return {
    minX: gridX(grid, column),
    maxX: gridX(grid, column + xCount - 1),
    minY: gridY(grid, row),
    maxY: gridY(grid, row + yCount - 1),
  };
}

/** Interpolation settings come from the template, typically the first mesh that went into an average */
export function profileFromGrid(grid: MeshGrid, name: string, template: BedMeshProfile): BedMeshProfile {
  return {
    ...template,
    name,
    points: grid.values.map((row) => [...row]),
    xCount: grid.xCount,
    yCount: grid.yCount,
    minX: grid.minX,
    maxX: grid.maxX,
    minY: grid.minY,
    maxY: grid.maxY,
  };
}

const entryCache = new WeakMap<EditableMesh, MeshEntry>();

/** Cached per mesh object so unchanged meshes keep their entry and derived grids while another is edited */
export function editableEntry(mesh: EditableMesh): MeshEntry {
  const cached = entryCache.get(mesh);
  if (cached) return cached;
  const file: LoadedFile = {
    id: `editable-${mesh.id}`,
    name: `Editable (from ${mesh.origin})`,
    lastModified: mesh.modifiedAt,
    loadedAt: mesh.createdAt,
    config: { sections: {}, machine: mesh.machine, meshes: [mesh.profile], warnings: [] },
  };
  const entry: MeshEntry = { key: editableKey(mesh.id), file, profile: mesh.profile };
  entryCache.set(mesh, entry);
  return entry;
}

export function recordEdit<T>(history: EditHistory<T>, before: T): EditHistory<T> {
  return { undo: [...history.undo, before].slice(-HISTORY_LIMIT), redo: [] };
}

export function stepHistory<T>(history: EditHistory<T>, current: T, direction: 'undo' | 'redo') {
  const from = direction === 'undo' ? history.undo : history.redo;
  if (!from.length) return null;
  const points = from[from.length - 1];
  const rest = from.slice(0, -1);
  const next: EditHistory<T> =
    direction === 'undo'
      ? { undo: rest, redo: [...history.redo, current] }
      : { undo: [...history.undo, current], redo: rest };
  return { history: next, points };
}

const isGrid = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((v) => typeof v === 'number'));

type StoredMesh = Omit<EditableMesh, keyof MeshTracking> & Partial<MeshTracking>;

// A grid that doesn't match its counts, or bounds that aren't numbers, would break interpolation and rendering
function isStoredMesh(value: unknown): value is StoredMesh {
  const mesh = value as Partial<StoredMesh> | null;
  const profile = mesh?.profile;
  if (typeof mesh?.id !== 'string' || typeof profile?.name !== 'string' || !isGrid(profile.points)) return false;
  const { points, xCount, yCount } = profile;
  return (
    [profile.minX, profile.maxX, profile.minY, profile.maxY].every(Number.isFinite) &&
    Number.isInteger(xCount) &&
    Number.isInteger(yCount) &&
    points.length === yCount &&
    points.every((row) => row.length === xCount)
  );
}

/** Meshes saved before points were tracked, or with tracking that no longer fits, start again as all measured and unedited */
function withTracking(mesh: StoredMesh): EditableMesh {
  const { profile, measured, baseline } = mesh;
  const baselineFits =
    isGrid(baseline) && baseline.length === profile.yCount && baseline.every((row) => row.length === profile.xCount);
  const regionFits =
    measured !== undefined &&
    [measured.column, measured.row, measured.xCount, measured.yCount].every(Number.isInteger) &&
    measured.column >= 0 &&
    measured.row >= 0 &&
    measured.xCount > 0 &&
    measured.yCount > 0 &&
    measured.column + measured.xCount <= profile.xCount &&
    measured.row + measured.yCount <= profile.yCount;
  return {
    ...mesh,
    machine: mesh.machine ?? { travel: null, probe: null },
    measured: regionFits ? measured : fullRegion(profile),
    baseline: baselineFits ? baseline : copyGrid(profile.points),
    // Meshes saved before extensions could be chosen were filled flat
    extension: mesh.extension === undefined ? FLAT_EXTENSION : sanitiseExtension(mesh.extension),
    tilt: sanitiseTilt(mesh.tilt),
  };
}

/** The one path every stored or imported mesh goes through, so older data still loads */
function readStoredMeshes(stored: unknown): EditableMesh[] {
  return Array.isArray(stored) ? stored.filter(isStoredMesh).map(withTracking) : [];
}

export function loadEditables(): EditableMesh[] {
  try {
    return readStoredMeshes(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]'));
  } catch {
    return [];
  }
}

/** False when storage is full or unavailable, so the caller can warn that edits only live in memory */
export function saveEditables(meshes: EditableMesh[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(meshes));
    return true;
  } catch {
    return false;
  }
}

const EXPORT_FORMAT = 'mesh-editor/editable-meshes';
const EXPORT_VERSION = 1;

/** A file holding the meshes as they are stored, so importing goes through the same path as loading storage */
export function exportEditables(meshes: EditableMesh[]): string {
  return JSON.stringify({ format: EXPORT_FORMAT, version: EXPORT_VERSION, exportedAt: Date.now(), meshes });
}

/** Throws with a message for the user when the text isn't an export, or holds no usable mesh */
export function parseEditablesFile(text: string): EditableMesh[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('it is not a JSON file');
  }
  // A bare array is what browser storage holds, in case someone copies it out by hand
  const file = parsed as { format?: unknown; meshes?: unknown } | null;
  const stored = Array.isArray(parsed) ? parsed : file?.format === EXPORT_FORMAT ? file.meshes : undefined;
  if (stored === undefined) throw new Error('it is not an editable mesh export');
  const meshes = readStoredMeshes(stored);
  if (!meshes.length) throw new Error('it holds no editable meshes that could be read');
  return meshes;
}

/** Imported meshes get new ids, so importing the same file twice gives copies, and names unique among the existing ones */
export function importEditables(imported: EditableMesh[], existing: EditableMesh[]): EditableMesh[] {
  const taken = existing.map((mesh) => mesh.profile.name);
  return imported.map((mesh) => {
    const name = uniqueName(mesh.profile.name, taken);
    taken.push(name);
    return { ...mesh, id: crypto.randomUUID(), profile: { ...mesh.profile, name } };
  });
}
