import {
  parseKlipperConfig,
  type BedMeshProfile,
  type HomeInfo,
  type ParsedConfig,
  type ProbeInfo,
  type Rect,
} from './klipperConfig';
import { sampleGrid } from './compare';
import { interpolatedGrid } from './interpolate';

export interface LoadedFile {
  id: string;
  name: string;
  path?: string;
  lastModified: number;
  loadedAt: number;
  config: ParsedConfig;
}

export interface MeshEntry {
  key: string;
  file: LoadedFile;
  profile: BedMeshProfile;
}

/** 'set in app' is the bed the user set, which takes the place of the travel limits */
export type SettingSource = 'own file' | 'fallback file' | 'mesh bounds' | 'set in app' | 'none';

export interface ResolvedMachine {
  /** How far the toolhead can travel, from the stepper limits, or the mesh bounds when there are none */
  travel: Rect;
  travelSource: SettingSource;
  /** The bed itself: as set in the app, or else the travel limits */
  bed: Rect;
  bedSource: SettingSource;
  travelFrom?: LoadedFile;
  probe: ProbeInfo | null;
  probeSource: SettingSource;
  probeFrom?: LoadedFile;
  home: HomeInfo | null;
  homeSource: SettingSource;
  homeFrom?: LoadedFile;
  zeroReference: Point | null;
  zeroReferenceSource: SettingSource;
  zeroReferenceFrom?: LoadedFile;
}

export interface Point {
  x: number;
  y: number;
}

let nextFileId = 1;

export function createLoadedFile(input: {
  name: string;
  path?: string;
  lastModified: number;
  content: string;
}): LoadedFile {
  return {
    id: `file-${nextFileId++}`,
    name: input.name,
    path: input.path,
    lastModified: input.lastModified,
    loadedAt: Date.now(),
    config: parseKlipperConfig(input.content),
  };
}

export function meshKey(fileId: string, meshName: string): string {
  return `${fileId}::${meshName}`;
}

export function listMeshes(files: LoadedFile[]): MeshEntry[] {
  return files.flatMap((file) =>
    file.config.meshes.map((profile) => ({ key: meshKey(file.id, profile.name), file, profile })),
  );
}

/** Klipper loads the "default" profile at startup, so prefer it when choosing what to show first */
export function preferredMesh(file: LoadedFile): string | null {
  const { meshes } = file.config;
  if (!meshes.length) return null;
  return meshKey(file.id, (meshes.find((m) => m.name === 'default') ?? meshes[0]).name);
}

/** Uses the mesh's own file first, then the first loaded file that has the setting, then the mesh itself */
export function resolveMachine(entry: MeshEntry, files: LoadedFile[]): ResolvedMachine {
  const own = entry.file.config.machine;
  const travelFile = own.travel ? entry.file : files.find((f) => f.config.machine.travel);
  const probeFile = own.probe ? entry.file : files.find((f) => f.config.machine.probe);
  const homeFile = own.home ? entry.file : files.find((f) => f.config.machine.home);
  const referenceFile = own.zeroReference ? entry.file : files.find((f) => f.config.machine.zeroReference);
  const { minX, maxX, minY, maxY } = entry.profile;
  const travel = travelFile?.config.machine.travel ?? { minX, maxX, minY, maxY };
  const travelSource = travelFile ? (travelFile === entry.file ? 'own file' : 'fallback file') : 'mesh bounds';

  return {
    travel,
    travelSource,
    bed: travel,
    bedSource: travelSource,
    travelFrom: travelFile,
    probe: probeFile?.config.machine.probe ?? null,
    probeSource: probeFile ? (probeFile === entry.file ? 'own file' : 'fallback file') : 'none',
    probeFrom: probeFile,
    home: homeFile?.config.machine.home ?? null,
    homeSource: homeFile ? (homeFile === entry.file ? 'own file' : 'fallback file') : 'none',
    homeFrom: homeFile,
    zeroReference: referenceFile?.config.machine.zeroReference ?? null,
    zeroReferenceSource: referenceFile ? (referenceFile === entry.file ? 'own file' : 'fallback file') : 'none',
    zeroReferenceFrom: referenceFile,
  };
}

/** The machine with the bed the user set in place of the travel limits */
export function withSetBed(machine: ResolvedMachine, bed: Rect | null | undefined): ResolvedMachine {
  return bed ? { ...machine, bed, bedSource: 'set in app' } : machine;
}

/** Where the probe sits while the nozzle is at the home position, the point the mesh's heights are taken against */
export function homeProbePoint(machine: Pick<ResolvedMachine, 'home' | 'probe'>): Point | null {
  if (!machine.home || !machine.probe) return null;
  return { x: machine.home.x + machine.probe.xOffset, y: machine.home.y + machine.probe.yOffset };
}

/** Area the probe can physically reach, given the nozzle travel limits and probe offset */
export function probeReachableArea(bed: Rect, probe: ProbeInfo): Rect {
  return {
    minX: Math.max(bed.minX, bed.minX + probe.xOffset),
    maxX: Math.min(bed.maxX, bed.maxX + probe.xOffset),
    minY: Math.max(bed.minY, bed.minY + probe.yOffset),
    maxY: Math.min(bed.maxY, bed.maxY + probe.yOffset),
  };
}

// Klipper's mesh bounds can be rounded when saved, so a reference on the edge may land a hair outside them
const EDGE_TOLERANCE_MM = 0.01;

/**
 * The mesh's height at the zero reference, as Klipper's calc_z works it out, or null when the reference lies outside
 * the mesh. Klipper subtracts this from the whole mesh when it calibrates, so it is 0 unless the mesh was calibrated
 * with a different reference or none.
 */
export function zeroReferenceHeight(profile: BedMeshProfile, reference: Point): number | null {
  const inside =
    reference.x >= profile.minX - EDGE_TOLERANCE_MM &&
    reference.x <= profile.maxX + EDGE_TOLERANCE_MM &&
    reference.y >= profile.minY - EDGE_TOLERANCE_MM &&
    reference.y <= profile.maxY + EDGE_TOLERANCE_MM;
  return inside ? sampleGrid(interpolatedGrid(profile), reference.x, reference.y) : null;
}

export function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}
