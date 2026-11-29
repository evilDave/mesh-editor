import { parseKlipperConfig, type BedMeshProfile, type ParsedConfig, type ProbeInfo, type Rect } from './klipperConfig';

export type FileSource = 'command line' | 'dropped' | 'opened' | 'editable';

export interface LoadedFile {
  id: string;
  name: string;
  path?: string;
  lastModified: number;
  loadedAt: number;
  source: FileSource;
  config: ParsedConfig;
}

export interface MeshEntry {
  key: string;
  file: LoadedFile;
  profile: BedMeshProfile;
}

export type SettingSource = 'own file' | 'fallback file' | 'mesh bounds' | 'none';

export interface ResolvedMachine {
  bed: Rect;
  bedSource: SettingSource;
  bedFrom?: LoadedFile;
  probe: ProbeInfo | null;
  probeSource: SettingSource;
  probeFrom?: LoadedFile;
}

let nextFileId = 1;

export function createLoadedFile(
  input: { name: string; path?: string; lastModified: number; content: string },
  source: FileSource,
): LoadedFile {
  return {
    id: `file-${nextFileId++}`,
    name: input.name,
    path: input.path,
    lastModified: input.lastModified,
    loadedAt: Date.now(),
    source,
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
  const bedFile = own.bed ? entry.file : files.find((f) => f.config.machine.bed);
  const probeFile = own.probe ? entry.file : files.find((f) => f.config.machine.probe);
  const { minX, maxX, minY, maxY } = entry.profile;

  return {
    bed: bedFile?.config.machine.bed ?? { minX, maxX, minY, maxY },
    bedSource: bedFile ? (bedFile === entry.file ? 'own file' : 'fallback file') : 'mesh bounds',
    bedFrom: bedFile,
    probe: probeFile?.config.machine.probe ?? null,
    probeSource: probeFile ? (probeFile === entry.file ? 'own file' : 'fallback file') : 'none',
    probeFrom: probeFile,
  };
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

export function formatTimestamp(ms: number): string {
  return new Date(ms).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' });
}
