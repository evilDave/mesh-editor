export type SectionMap = Record<string, Record<string, string>>;

export interface Rect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface BedMeshProfile extends Rect {
  name: string;
  version: number;
  /** points[row][column]; row 0 is min_y, column 0 is min_x */
  points: number[][];
  xCount: number;
  yCount: number;
  xPps: number;
  yPps: number;
  algo: string;
  tension: number;
}

export interface ProbeInfo {
  section: string;
  xOffset: number;
  yOffset: number;
  zOffset: number | null;
}

export interface HomeInfo {
  /** Nozzle position when Z is homed */
  x: number;
  y: number;
  /** safe_z_home's home_xy_position, or failing that where X and Y stop after homing */
  section: 'safe_z_home' | 'endstops';
}

export interface MachineInfo {
  /** The toolhead's travel limits from [stepper_x] and [stepper_y]; the bed itself is set in the app (see bed.ts) */
  travel: Rect | null;
  probe: ProbeInfo | null;
  /** Absent from editable meshes saved before the home position was read */
  home?: HomeInfo | null;
  /** [bed_mesh] zero_reference_position; absent from editable meshes saved before it was read */
  zeroReference?: { x: number; y: number } | null;
}

export interface ParsedConfig {
  sections: SectionMap;
  machine: MachineInfo;
  meshes: BedMeshProfile[];
  warnings: string[];
}

// Sections that take probe x_offset/y_offset: Klipper's own, then Beacon, Cartographer (scanner is its old name) and IDM
const PROBE_SECTIONS = [
  'probe',
  'bltouch',
  'smart_effector',
  'dockable_probe',
  'load_cell_probe',
  'beacon',
  'cartographer',
  'scanner',
  'idm',
];
// Named probe sections, such as [probe_eddy_current btt_eddy]; probe_eddy_ng is the eddy-ng plugin
const NAMED_PROBE_SECTIONS = ['probe_eddy_current', 'probe_eddy_ng'];

function isProbeSection(name: string): boolean {
  return PROBE_SECTIONS.includes(name) || NAMED_PROBE_SECTIONS.includes(name.split(' ')[0]);
}

function isSaveConfigMarker(line: string): boolean {
  return line.startsWith('#*# <') && line.includes('SAVE_CONFIG');
}

// Mirrors Klipper's configparser setup: full-line and whitespace-prefixed inline comments
function stripComment(line: string): string {
  const trimmed = line.trimStart();
  if (trimmed.startsWith('#') || trimmed.startsWith(';')) return '';
  return line.replace(/\s[#;].*$/, '').trimEnd();
}

function parseSections(lines: string[]): SectionMap {
  const sections: SectionMap = {};
  let current: Record<string, string> | null = null;
  let lastKey: string | null = null;

  for (const raw of lines) {
    const line = stripComment(raw);
    if (!line.trim()) continue;

    if (/^\s/.test(line)) {
      if (current && lastKey !== null) current[lastKey] += `\n${line.trim()}`;
      continue;
    }

    const header = /^\[([^\]]+)\]/.exec(line);
    if (header) {
      const name = header[1].trim().replace(/\s+/g, ' ');
      current = sections[name] ??= {};
      lastKey = null;
      continue;
    }

    const option = /^([^:=]+?)\s*[:=]\s*(.*)$/.exec(line);
    if (option && current) {
      lastKey = option[1].trim().toLowerCase();
      current[lastKey] = option[2].trim();
    }
  }
  return sections;
}

function mergeSections(base: SectionMap, overrides: SectionMap): SectionMap {
  const merged: SectionMap = {};
  for (const [name, options] of Object.entries(base)) merged[name] = { ...options };
  for (const [name, options] of Object.entries(overrides)) merged[name] = { ...merged[name], ...options };
  return merged;
}

function readNumber(options: Record<string, string>, key: string): number | null {
  const raw = options[key];
  if (raw === undefined || raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function requireNumber(options: Record<string, string>, key: string): number {
  const value = readNumber(options, key);
  if (value === null) throw new Error(`missing or invalid "${key}"`);
  return value;
}

function parsePoints(raw: string): number[][] {
  return raw
    .split('\n')
    .map((row) => row.trim())
    .filter(Boolean)
    .map((row) =>
      row
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean)
        .map(Number),
    );
}

function parseMeshProfile(name: string, options: Record<string, string>): BedMeshProfile {
  if (options.points === undefined) throw new Error('missing "points"');
  const points = parsePoints(options.points);
  const xCount = requireNumber(options, 'x_count');
  const yCount = requireNumber(options, 'y_count');

  if (points.length !== yCount) throw new Error(`expected ${yCount} rows of points, found ${points.length}`);
  points.forEach((row, index) => {
    if (row.length !== xCount) throw new Error(`row ${index + 1} has ${row.length} points, expected ${xCount}`);
    if (row.some((v) => !Number.isFinite(v))) throw new Error(`row ${index + 1} contains an invalid number`);
  });

  return {
    name,
    version: readNumber(options, 'version') ?? 1,
    points,
    minX: requireNumber(options, 'min_x'),
    maxX: requireNumber(options, 'max_x'),
    minY: requireNumber(options, 'min_y'),
    maxY: requireNumber(options, 'max_y'),
    xCount,
    yCount,
    xPps: readNumber(options, 'mesh_x_pps') ?? 2,
    yPps: readNumber(options, 'mesh_y_pps') ?? 2,
    algo: options.algo ?? 'lagrange',
    tension: readNumber(options, 'tension') ?? 0.2,
  };
}

function extractMeshes(sections: SectionMap, warnings: string[]): BedMeshProfile[] {
  const meshes: BedMeshProfile[] = [];
  for (const [sectionName, options] of Object.entries(sections)) {
    const match = /^bed_mesh\s+(.+)$/.exec(sectionName);
    if (!match) continue;
    try {
      meshes.push(parseMeshProfile(match[1], options));
    } catch (error) {
      warnings.push(`Mesh "${match[1]}": ${(error as Error).message}`);
    }
  }
  return meshes;
}

function extractTravel(sections: SectionMap): Rect | null {
  const x = sections.stepper_x;
  const y = sections.stepper_y;
  if (!x || !y) return null;
  const maxX = readNumber(x, 'position_max');
  const maxY = readNumber(y, 'position_max');
  if (maxX === null || maxY === null) return null;
  return {
    minX: readNumber(x, 'position_min') ?? 0,
    maxX,
    minY: readNumber(y, 'position_min') ?? 0,
    maxY,
  };
}

function extractProbe(sections: SectionMap): ProbeInfo | null {
  const section = Object.keys(sections).find(isProbeSection);
  if (!section) return null;
  const options = sections[section];
  return {
    section,
    xOffset: readNumber(options, 'x_offset') ?? 0,
    yOffset: readNumber(options, 'y_offset') ?? 0,
    zOffset: readNumber(options, 'z_offset'),
  };
}

function extractHome(sections: SectionMap): HomeInfo | null {
  const safe = sections.safe_z_home?.home_xy_position;
  if (safe !== undefined) {
    const [x, y] = safe.split(',').map((v) => Number(v.trim()));
    if (Number.isFinite(x) && Number.isFinite(y)) return { x, y, section: 'safe_z_home' };
  }
  const x = sections.stepper_x ? readNumber(sections.stepper_x, 'position_endstop') : null;
  const y = sections.stepper_y ? readNumber(sections.stepper_y, 'position_endstop') : null;
  return x !== null && y !== null ? { x, y, section: 'endstops' } : null;
}

// Klipper subtracts the mesh's height here from every point when it calibrates, so saved meshes are already 0 here
function extractZeroReference(sections: SectionMap): { x: number; y: number } | null {
  const raw = sections.bed_mesh?.zero_reference_position;
  if (raw === undefined) return null;
  const values = raw.split(',').map((v) => Number(v.trim()));
  if (values.length !== 2 || !values.every(Number.isFinite)) return null;
  return { x: values[0], y: values[1] };
}

// Klipper writes these through Python's str(), so whole floats keep a trailing ".0"
const pyFloat = (value: number) => (Number.isInteger(value) ? value.toFixed(1) : String(value));

/** The profile as Klipper's SAVE_CONFIG writes it, ready to paste into the auto-saved block of printer.cfg */
export function formatMeshProfile(profile: BedMeshProfile): string {
  const lines = [
    `[bed_mesh ${profile.name}]`,
    `version = ${profile.version}`,
    'points =',
    ...profile.points.map((row) => `\t${row.map((z) => z.toFixed(6)).join(', ')}`),
    `min_x = ${pyFloat(profile.minX)}`,
    `max_x = ${pyFloat(profile.maxX)}`,
    `min_y = ${pyFloat(profile.minY)}`,
    `max_y = ${pyFloat(profile.maxY)}`,
    `x_count = ${profile.xCount}`,
    `y_count = ${profile.yCount}`,
    `mesh_x_pps = ${profile.xPps}`,
    `mesh_y_pps = ${profile.yPps}`,
    `algo = ${profile.algo}`,
    `tension = ${profile.tension}`,
  ];
  return lines.map((line) => `#*# ${line}`).join('\n');
}

export function parseKlipperConfig(text: string): ParsedConfig {
  const lines = text.split(/\r?\n/);
  const markerIndex = lines.findIndex(isSaveConfigMarker);
  const mainLines = markerIndex < 0 ? lines : lines.slice(0, markerIndex);
  const autosaveLines =
    markerIndex < 0
      ? []
      : lines
          .slice(markerIndex + 1)
          .filter((line) => line.startsWith('#*#'))
          .map((line) => line.replace(/^#\*# ?/, ''));

  const sections = mergeSections(parseSections(mainLines), parseSections(autosaveLines));
  const warnings: string[] = [];
  const meshes = extractMeshes(sections, warnings);
  return {
    sections,
    machine: {
      travel: extractTravel(sections),
      probe: extractProbe(sections),
      home: extractHome(sections),
      zeroReference: extractZeroReference(sections),
    },
    meshes,
    warnings,
  };
}
