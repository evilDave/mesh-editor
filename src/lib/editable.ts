import type { MeshGrid } from './interpolate';
import type { BedMeshProfile, MachineInfo } from './klipperConfig';
import type { LoadedFile, MeshEntry, ResolvedMachine } from './library';

export interface EditableMesh {
  id: string;
  /** profile.name is the editable mesh's own name, used for its [bed_mesh] section */
  profile: BedMeshProfile;
  /** Where the data came from, e.g. "default · printer.cfg" */
  origin: string;
  /** Bed and probe settings carried over from the source so the mesh renders the same without it */
  machine: MachineInfo;
  createdAt: number;
  modifiedAt: number;
}

export interface EditHistory {
  undo: number[][][];
  redo: number[][][];
}

export const EMPTY_HISTORY: EditHistory = { undo: [], redo: [] };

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

/** Falls back to other loaded files rather than freezing a bed guessed from the mesh bounds */
export function machineFrom(resolved: ResolvedMachine): MachineInfo {
  return { bed: resolved.bedSource === 'mesh bounds' ? null : resolved.bed, probe: resolved.probe };
}

export function createEditable(profile: BedMeshProfile, origin: string, machine: MachineInfo, takenNames: string[]): EditableMesh {
  const now = Date.now();
  return {
    id: crypto.randomUUID(),
    profile: { ...profile, name: uniqueName(profile.name, takenNames), points: profile.points.map((row) => [...row]) },
    origin,
    machine,
    createdAt: now,
    modifiedAt: now,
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
    source: 'editable',
    config: { sections: {}, machine: mesh.machine, meshes: [mesh.profile], warnings: [] },
  };
  const entry: MeshEntry = { key: editableKey(mesh.id), file, profile: mesh.profile };
  entryCache.set(mesh, entry);
  return entry;
}

export function recordEdit(history: EditHistory, before: number[][]): EditHistory {
  return { undo: [...history.undo, before].slice(-HISTORY_LIMIT), redo: [] };
}

export function stepHistory(history: EditHistory, current: number[][], direction: 'undo' | 'redo') {
  const from = direction === 'undo' ? history.undo : history.redo;
  if (!from.length) return null;
  const points = from[from.length - 1];
  const rest = from.slice(0, -1);
  const next: EditHistory =
    direction === 'undo' ? { undo: rest, redo: [...history.redo, current] } : { undo: [...history.undo, current], redo: rest };
  return { history: next, points };
}

const isGrid = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((row) => Array.isArray(row) && row.every((v) => typeof v === 'number'));

export function loadEditables(): EditableMesh[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (mesh): mesh is EditableMesh =>
        typeof mesh?.id === 'string' && typeof mesh?.profile?.name === 'string' && isGrid(mesh.profile.points),
    );
  } catch {
    return [];
  }
}

export function saveEditables(meshes: EditableMesh[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(meshes));
  } catch {
    // Storage full or unavailable; edits stay in memory for this session
  }
}
