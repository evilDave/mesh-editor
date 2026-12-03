import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createLoadedFile,
  homeProbePoint,
  zeroReferenceHeight,
  listMeshes,
  preferredMesh,
  probeReachableArea,
  resolveMachine,
  withSetBed,
  type LoadedFile,
  type MeshEntry,
} from './lib/library';
import { interpolatedGrid, nearestGridPoint, probedGrid, type MeshGrid } from './lib/interpolate';
import { computeStats, type PointValue } from './lib/meshStats';
import { colourRangeFor } from './lib/colourMap';
import {
  COMPARE_ROLES,
  averageAt,
  averageMeshes,
  compareMeshes,
  comparisonAt,
  deviationFrom,
  makeLatest,
  probedAgainst,
  sampleGrid,
  toggleMulti,
  withAveraging,
  toggleRole,
  type CompareRole,
  type CompareSelection,
  type RoleKeys,
} from './lib/compare';
import { DEFAULT_VIEW_OPTIONS, effectiveFlatAt, type ViewOptions } from './viewOptions';
import type { BedMeshProfile, MachineInfo } from './lib/klipperConfig';
import { DEFAULT_BRUSH, applyBrush, brushTouches, type BrushSettings } from './lib/brush';
import {
  EMPTY_HISTORY,
  clearEdits,
  createEditable,
  editCounts,
  editableEntry,
  editableKey,
  expandEditable,
  isEditableKey,
  isExpanded,
  reextendEditable,
  revertToMeasured,
  importEditables,
  loadEditables,
  parseEditablesFile,
  machineFrom,
  measuredArea,
  pointMarks,
  profileFromGrid,
  recordEdit,
  restoreSnapshot,
  retiltEditable,
  saveEditables,
  snapshotOf,
  stepHistory,
  untiltedProfile,
  originalProfile,
  type EditHistory,
  type EditScope,
  type EditSnapshot,
  type EditableMesh,
  type MeshTracking,
} from './lib/editable';
import { planExpansion } from './lib/expand';
import { fractionOutside, readFirstLayer, readSlicerBed, simplifyLayer } from './lib/gcode';
import {
  loadBedSettings,
  saveBedSettings,
  shouldOfferSlicerBed,
  travelKey,
  withBed,
  withDeclined,
  type BedSettings,
} from './lib/bed';
import type { Rect } from './lib/klipperConfig';
import { rasterisePrint } from './printRaster';
import { loadPrint, savePrint, type LoadedPrint } from './printStore';
import { describeExtension, type ExtensionSettings } from './lib/extrapolate';
import {
  TILT_DIGITS,
  amountIn,
  describeTilt,
  fitTilt,
  tiltHandle,
  tiltSlope,
  withRise,
  type TiltSettings,
} from './lib/tilt';
import type { ExtensionChoice } from './components/ExtensionControls';
import { useAirbrush, usePullModifier } from './useAirbrush';
import { MeshLibrary } from './components/MeshLibrary';
import { EditableMeshes } from './components/EditableMeshes';
import { EditSection, type EditSectionId } from './components/EditSection';
import { TiltPanel } from './components/TiltPanel';
import { ExtendPanel } from './components/ExtendPanel';
import { BrushPanel, type BrushPause } from './components/BrushPanel';
import { DataTable } from './components/DataTable';
import { DisplayOptions } from './components/DisplayOptions';
import { MeshInfo } from './components/MeshInfo';
import { ComparisonInfo, MultiComparisonInfo } from './components/ComparisonInfo';
import {
  MeshScene,
  type AverageMesh,
  type Ghost,
  type MultiGhost,
  type SceneBrush,
  type SceneTilt,
} from './components/MeshScene';
import { Heatmap2D } from './components/Heatmap2D';
import { ColourLegend } from './components/ColourLegend';
import { PlusTag, RoleTag } from './components/RoleTag';
import { PointKey } from './components/PointKey';
import { TestPrint } from './components/TestPrint';

interface ServedFile {
  name: string;
  path: string;
  lastModified: number;
  content: string;
}

async function readBrowserFiles(list: File[]): Promise<LoadedFile[]> {
  return Promise.all(
    list.map(async (file) =>
      createLoadedFile({ name: file.name, lastModified: file.lastModified, content: await file.text() }),
    ),
  );
}

// Files dropped outside the meshes panel would otherwise be opened by the browser, losing the session
function useStrayDropGuard() {
  useEffect(() => {
    const refuse = (event: DragEvent) => {
      if (event.defaultPrevented || !Array.from(event.dataTransfer?.types ?? []).includes('Files')) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'none';
    };
    window.addEventListener('dragover', refuse);
    window.addEventListener('drop', refuse);
    return () => {
      window.removeEventListener('dragover', refuse);
      window.removeEventListener('drop', refuse);
    };
  }, []);
}

function useMeshGrids(entry: MeshEntry | null, mode: ViewOptions['surface']) {
  const probed = useMemo(() => (entry ? probedGrid(entry.profile) : null), [entry]);
  const interpolated = useMemo(() => (entry ? interpolatedGrid(entry.profile) : null), [entry]);
  return { probed, surface: mode === 'mesh' ? interpolated : probed };
}

function zExtent(grids: (MeshGrid | null | undefined)[]) {
  let min = 0;
  let max = 0;
  for (const grid of grids) {
    for (const row of grid?.values ?? []) {
      for (const z of row) {
        min = Math.min(min, z);
        max = Math.max(max, z);
      }
    }
  }
  return { min, max };
}

function nearestPointZ(grid: MeshGrid, x: number, y: number): number | null {
  const inside = x >= grid.minX && x <= grid.maxX && y >= grid.minY && y <= grid.maxY;
  return inside ? nearestGridPoint(grid, x, y).z : null;
}

const hasRoles = (roles: RoleKeys) => Boolean(roles.a || roles.b);
const NO_ROLES: RoleKeys = { a: null, b: null };
// Editable meshes are left behind when A and B carry over into an average
const averageableRoles = (roles: RoleKeys): RoleKeys => ({
  a: roles.a && !isEditableKey(roles.a) ? roles.a : null,
  b: roles.b && !isEditableKey(roles.b) ? roles.b : null,
});
const tiltSummary = (tilt: TiltSettings) =>
  tiltSlope(tilt) === 0
    ? 'off'
    : `${amountIn(tilt, 'mm').toFixed(TILT_DIGITS.mm)} mm ${tilt.direction === 'anticlockwise' ? '↺' : '↻'}`;
const signed = (value: number, digits: number) => `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;
// Extension or tilt changes this close together, such as one slider or handle drag, undo as a single step
const SETTINGS_UNDO_GAP_MS = 1000;

export function App() {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [options, setOptions] = useState<ViewOptions>(DEFAULT_VIEW_OPTIONS);
  const [hover, setHover] = useState<PointValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Set while the last save to browser storage failed; cleared by the next one that works
  const [saveFailed, setSaveFailed] = useState(false);
  const [viewResets, setViewResets] = useState(0);
  const [roles, setRoles] = useState<RoleKeys>({ a: null, b: null });
  const [multi, setMulti] = useState<string[]>([]);
  const [averaging, setAveraging] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [editables, setEditables] = useState<EditableMesh[]>(loadEditables);
  const [histories, setHistories] = useState<Record<string, EditHistory<EditSnapshot>>>({});
  const [brushSettings, setBrushSettings] = useState<BrushSettings>(DEFAULT_BRUSH);
  const [showDataTable, setShowDataTable] = useState(false);
  // Kept in browser storage, simplified, so it is still there after a reload
  const [testPrint, setTestPrint] = useState<LoadedPrint | null>(null);
  const [loadingPrint, setLoadingPrint] = useState(false);
  const [printNotKept, setPrintNotKept] = useState(false);
  const [bedSettings, setBedSettings] = useState<BedSettings>(loadBedSettings);
  const [pendingExtension, setPendingExtension] = useState<{ id: string; settings: ExtensionSettings } | null>(null);
  // Mesh whose edited added points the user chose to keep, so further changes stop asking until it is edited again
  const [keepExtendedEditsFor, setKeepExtendedEditsFor] = useState<string | null>(null);
  const settingsEditRef = useRef<{ id: string; kind: 'extension' | 'tilt'; at: number } | null>(null);
  // The open editing step decides what the view does; kept across meshes, starting where editing usually starts
  const [editSection, setEditSection] = useState<EditSectionId | null>('tilt');
  const toggleSection = (id: EditSectionId) => setEditSection((open) => (open === id ? null : id));
  const pullModifier = usePullModifier();
  const rolesRef = useRef(roles);
  const multiRef = useRef(multi);
  useEffect(() => {
    rolesRef.current = roles;
    multiRef.current = multi;
  }, [roles, multi]);
  const comparing = hasRoles(roles) || multi.length > 0;
  const hasMeshes = files.length > 0 || editables.length > 0;

  // Strokes change the mesh every frame, so storage is written once things settle and again as the page closes
  const editablesRef = useRef(editables);
  useEffect(() => {
    editablesRef.current = editables;
    const timer = setTimeout(() => setSaveFailed(!saveEditables(editables)), 300);
    return () => clearTimeout(timer);
  }, [editables]);
  useEffect(() => {
    saveBedSettings(bedSettings);
  }, [bedSettings]);
  // A print loaded before storage answers wins over the stored one
  useEffect(() => {
    let current = true;
    void loadPrint().then((stored) => current && stored && setTestPrint((previous) => previous ?? stored));
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    const flush = () => saveEditables(editablesRef.current);
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  // New files never steal the current selection or interrupt a comparison; their meshes are just added to the list
  const addFiles = useCallback((loaded: LoadedFile[]) => {
    setFiles((previous) => [...previous, ...loaded]);
    setSelectedKey(
      (previous) =>
        previous ??
        (hasRoles(rolesRef.current) || multiRef.current.length
          ? null
          : (loaded.map(preferredMesh).find(Boolean) ?? null)),
    );
  }, []);

  // Clicking the shown mesh again only hides it while A or B remain to look at; A and B only ever appear as ghosts
  const selectMesh = (key: string) => {
    if (isEditableKey(key)) {
      applySelection({ roles: NO_ROLES, multi: [], averaging });
      setSelectedKey(key);
      return;
    }
    if (multi.includes(key)) {
      setMulti(makeLatest(multi, key));
      return;
    }
    if (key === roles.a || key === roles.b) return;
    setSelectedKey((previous) => (previous === key && comparing ? null : key));
  };

  const assignRole = (role: CompareRole, key: string) => {
    const next = toggleRole(roles, role, key);
    setRoles(next);
    if (selectedKey === key && next[role] === key) setSelectedKey(null);
  };

  const applySelection = (next: CompareSelection) => {
    setRoles(next.roles);
    setMulti(next.multi);
    setAveraging(next.averaging);
  };

  const toggleMultiMesh = (key: string) => {
    const next = toggleMulti({ roles: averageableRoles(roles), multi, averaging }, key);
    applySelection(next);
    if (selectedKey === key && [next.roles.a, next.roles.b, ...next.multi].includes(key)) setSelectedKey(null);
  };

  const switchAveraging = (on: boolean) =>
    applySelection(withAveraging({ roles: on ? averageableRoles(roles) : roles, multi, averaging }, on));

  const clearSelection = () => {
    applySelection({ roles: NO_ROLES, multi: [], averaging });
    setSelectedKey(null);
  };

  const openFiles = useCallback(
    (list: File[]) => {
      if (!list.length) return;
      readBrowserFiles(list)
        .then(addFiles)
        .catch((e: Error) => setError(`Could not read file: ${e.message}`));
    },
    [addFiles],
  );

  useStrayDropGuard();

  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/files', { signal: controller.signal })
      .then((response) => (response.ok ? response.json() : { files: [] }))
      .then((body: { files?: ServedFile[] }) => {
        if (controller.signal.aborted || !body.files?.length) return;
        addFiles(body.files.map((file) => createLoadedFile(file)));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [addFiles]);

  const removeFiles = (fileIds: string[]) => {
    const remaining = files.filter((f) => !fileIds.includes(f.id));
    const ownedByFile = (key: string | null) => fileIds.some((fileId) => Boolean(key?.startsWith(`${fileId}::`)));
    const remainingRoles: RoleKeys = {
      a: ownedByFile(roles.a) ? null : roles.a,
      b: ownedByFile(roles.b) ? null : roles.b,
    };
    const remainingMulti = multi.filter((key) => !ownedByFile(key));
    setFiles(remaining);
    applySelection({ roles: remainingRoles, multi: remainingMulti, averaging });
    if (ownedByFile(selectedKey)) {
      setSelectedKey(
        hasRoles(remainingRoles) || remainingMulti.length ? null : (remaining.map(preferredMesh).find(Boolean) ?? null),
      );
    }
  };
  const removeFile = (fileId: string) => removeFiles([fileId]);
  const clearFiles = () => removeFiles(files.map((f) => f.id));

  const fileMeshes = useMemo(() => listMeshes(files), [files]);
  const editableMeshEntries = useMemo(() => editables.map(editableEntry), [editables]);
  const meshes = useMemo(() => [...fileMeshes, ...editableMeshEntries], [fileMeshes, editableMeshEntries]);
  const entry = useMemo(() => meshes.find((m) => m.key === selectedKey) ?? null, [meshes, selectedKey]);
  const aEntry = useMemo(() => meshes.find((m) => m.key === roles.a) ?? null, [meshes, roles.a]);
  const bEntry = useMemo(() => meshes.find((m) => m.key === roles.b) ?? null, [meshes, roles.b]);
  const roleEntries: Record<CompareRole, MeshEntry | null> = { a: aEntry, b: bEntry };

  const selected = useMeshGrids(entry, options.surface);
  const gridsA = useMeshGrids(aEntry, options.surface);
  const gridsB = useMeshGrids(bEntry, options.surface);

  const multiEntries = useMemo(() => multi.flatMap((key) => meshes.filter((m) => m.key === key)), [meshes, multi]);
  const latestEntry = multiEntries[multiEntries.length - 1] ?? null;
  const gridsLatest = useMeshGrids(latestEntry, options.surface);
  const multiGrids = useMemo(
    () => multiEntries.map((m) => ({ probed: probedGrid(m.profile), interpolated: interpolatedGrid(m.profile) })),
    [multiEntries],
  );
  const multiSurfaces = useMemo(
    () => multiGrids.map((g) => (options.surface === 'mesh' ? g.interpolated : g.probed)),
    [multiGrids, options.surface],
  );
  const averaged = useMemo(() => {
    if (!multiGrids.length) return null;
    const avgProbed = averageMeshes(multiGrids.map((g) => g.probed));
    return { probed: avgProbed, surface: options.surface === 'mesh' ? averageMeshes(multiSurfaces) : avgProbed };
  }, [multiGrids, multiSurfaces, options.surface]);
  const averageStats = useMemo(() => (averaged ? computeStats(averaged.surface) : null), [averaged]);
  const average: AverageMesh | null = useMemo(
    () =>
      averaged && averageStats
        ? {
            ...averaged,
            colourRange: colourRangeFor(averageStats, options.scaleGradient),
            zRange: zExtent([averaged.surface]),
          }
        : null,
    [averaged, averageStats, options.scaleGradient],
  );
  const deviations = useMemo(
    () => (averaged ? multiSurfaces.map((grid) => computeStats(deviationFrom(grid, averaged.surface))) : []),
    [averaged, multiSurfaces],
  );
  const pull = useMemo(() => {
    if (multiSurfaces.length < 2 || !gridsLatest.probed) return null;
    const probedPull = probedAgainst(gridsLatest.probed, averageMeshes(multiSurfaces.slice(0, -1)));
    return { probed: probedPull, range: colourRangeFor(computeStats(probedPull.diff), false) };
  }, [multiSurfaces, gridsLatest.probed]);
  const partial = Boolean(
    averaged &&
    multiSurfaces.some(
      (g) =>
        g.minX !== averaged.surface.minX ||
        g.maxX !== averaged.surface.maxX ||
        g.minY !== averaged.surface.minY ||
        g.maxY !== averaged.surface.maxY,
    ),
  );
  const multiGhosts: MultiGhost[] = multiEntries.map((m, index) => ({
    key: m.key,
    grid: multiSurfaces[index],
    latest: index === multiEntries.length - 1,
    highlighted: m.key === hoveredKey,
  }));

  // The shown mesh drives the bed, stats and colour scale; failing that, whichever comparison mesh is present
  const primary = entry ?? aEntry ?? bEntry ?? latestEntry;
  const { probed, surface } = entry ? selected : aEntry ? gridsA : bEntry ? gridsB : gridsLatest;

  const machine = useMemo(() => {
    if (!primary) return null;
    const resolved = resolveMachine(primary, files);
    return withSetBed(resolved, bedSettings[travelKey(resolved.travel)]?.bed);
  }, [primary, files, bedSettings]);
  const bedSettingKey = machine ? travelKey(machine.travel) : null;
  const probedStats = useMemo(() => (probed ? computeStats(probed) : null), [probed]);
  const surfaceStats = useMemo(() => (surface ? computeStats(surface) : null), [surface]);
  const colourRange = useMemo(
    () => (surfaceStats ? colourRangeFor(surfaceStats, options.scaleGradient) : null),
    [surfaceStats, options.scaleGradient],
  );
  // Where the probe can go depends on how far the toolhead travels, not on where the bed is
  const probeArea = machine?.probe ? probeReachableArea(machine.travel, machine.probe) : null;

  const comparison = useMemo(
    () =>
      gridsA.surface && gridsB.surface && gridsA.probed
        ? compareMeshes(gridsA.surface, gridsB.surface, gridsA.probed)
        : null,
    [gridsA.surface, gridsB.surface, gridsA.probed],
  );
  const diffStats = useMemo(() => (comparison ? computeStats(comparison.surface.diff) : null), [comparison]);
  // Always symmetric about zero so the colour shows which way B departs from A
  const diffRange = useMemo(() => (diffStats ? colourRangeFor(diffStats, false) : null), [diffStats]);

  const ghosts: Ghost[] = COMPARE_ROLES.flatMap((role) => {
    const grid = (role === 'a' ? gridsA : gridsB).surface;
    return grid ? [{ role, grid, highlighted: roleEntries[role]?.key === hoveredKey }] : [];
  });

  const ready = primary && machine && probed && surface && probedStats && surfaceStats && colourRange;
  const homeProbe = machine ? homeProbePoint(machine) : null;
  const zeroReference = machine?.zeroReference ?? null;
  const referenceZ = useMemo(
    () => (primary && zeroReference ? zeroReferenceHeight(primary.profile, zeroReference) : null),
    [primary, zeroReference],
  );
  const flatAt = effectiveFlatAt(options.flatAt, Boolean(zeroReference));
  const flatMark = flatAt === 'reference' ? zeroReference : flatAt === 'home' ? homeProbe : null;
  // A reference outside the mesh was probed on its own, so Klipper puts the mesh's Z 0 there
  const flatZ =
    flatAt === 'mean' && probedStats
      ? probedStats.mean
      : flatAt === 'reference' && referenceZ === null
        ? 0
        : flatMark && surface
          ? sampleGrid(surface, flatMark.x, flatMark.y)
          : 0;
  const bedKey = machine ? `${machine.bed.minX},${machine.bed.maxX},${machine.bed.minY},${machine.bed.maxY}` : '';

  // In 2D a comparison replaces the height map with the difference map, and averaging with the average's height map
  const showDiffMap = options.view === '2d' && Boolean(comparison && diffRange);
  const showAverageMap = options.view === '2d' && Boolean(average);
  const heightSurface =
    options.view === '3d' ? (entry ? selected.surface : null) : showDiffMap || showAverageMap ? null : surface;
  const readout = hover && {
    z: heightSurface ? nearestPointZ(heightSurface, hover.x, hover.y) : null,
    compared: comparison ? comparisonAt(comparison, hover.x, hover.y) : null,
    averaged: average ? averageAt(average.surface, gridsLatest.surface, hover.x, hover.y) : null,
  };

  const shownEditable =
    entry && isEditableKey(entry.key) ? (editables.find((m) => editableKey(m.id) === entry.key) ?? null) : null;
  // Brushing needs the editable mesh on its own, with nothing compared against it
  const editingMesh = comparing ? null : shownEditable;
  const editingHistory = (editingMesh && histories[editingMesh.id]) || EMPTY_HISTORY;
  const strokeRef = useRef<{ recorded: boolean } | null>(null);

  const updateEditable = (id: string, change: (mesh: EditableMesh) => EditableMesh) =>
    setEditables((previous) => previous.map((mesh) => (mesh.id === id ? change(mesh) : mesh)));

  const setPoints = (id: string, points: (mesh: EditableMesh) => number[][]) =>
    updateEditable(id, (mesh) => ({
      ...mesh,
      profile: { ...mesh.profile, points: points(mesh) },
      modifiedAt: Date.now(),
    }));

  const startStroke = () => {
    strokeRef.current = { recorded: false };
    settingsEditRef.current = null;
    setKeepExtendedEditsFor(null);
  };

  // Undo is recorded at the first dab that reaches a probe point, so strokes between points leave no empty steps
  const dab = (x: number, y: number, amount: number) => {
    const target = editingMesh;
    if (!target || !brushTouches(target.profile, x, y, brushSettings)) return;
    const stroke = strokeRef.current;
    if (stroke && !stroke.recorded) {
      stroke.recorded = true;
      const before = snapshotOf(target);
      setHistories((previous) => ({
        ...previous,
        [target.id]: recordEdit(previous[target.id] ?? EMPTY_HISTORY, before),
      }));
    }
    setPoints(target.id, (mesh) => applyBrush(mesh.profile, x, y, amount, brushSettings));
  };

  // While held, the spot shows the stroke's own direction, which a right-button stroke inverts
  const [strokePull, setStrokePull] = useState<boolean | null>(null);
  const airbrush = useAirbrush(brushSettings.strength, startStroke, dab, setStrokePull);
  const isEditing = Boolean(editingMesh);
  const tiltActive = Boolean(editingMesh?.tilt.enabled && editSection === 'tilt');
  const brushing = isEditing && editSection === 'modify';
  const brushPause: BrushPause | null = shownEditable && !editingMesh ? 'comparing' : null;
  const spotPull = strokePull ?? pullModifier;
  const sceneBrush: SceneBrush | null = useMemo(
    () => (brushing ? { settings: brushSettings, pull: spotPull, airbrush } : null),
    [brushing, brushSettings, spotPull, airbrush],
  );

  const stepEdit = (direction: 'undo' | 'redo') => {
    if (!editingMesh) return;
    const step = stepHistory(editingHistory, snapshotOf(editingMesh), direction);
    if (!step) return;
    settingsEditRef.current = null;
    setHistories((previous) => ({ ...previous, [editingMesh.id]: step.history }));
    updateEditable(editingMesh.id, (mesh) => restoreSnapshot(mesh, step.points));
  };
  const stepEditRef = useRef(stepEdit);
  useEffect(() => {
    stepEditRef.current = stepEdit;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if ((event.target as HTMLElement | null)?.closest('input[type="text"], input[type="number"], textarea')) return;
      const key = event.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        event.preventDefault();
        stepEditRef.current(key === 'y' || event.shiftKey ? 'redo' : 'undo');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const addEditable = (profile: BedMeshProfile, origin: string, machineInfo: MachineInfo, tracking?: MeshTracking) => {
    const mesh = createEditable(
      profile,
      origin,
      machineInfo,
      editables.map((m) => m.profile.name),
      tracking,
    );
    setEditables((previous) => [...previous, mesh]);
    applySelection({ roles: { a: null, b: null }, multi: [], averaging });
    setSelectedKey(editableKey(mesh.id));
  };

  const makeEntryEditable = () => {
    if (!entry) return;
    if (shownEditable) {
      addEditable(
        shownEditable.profile,
        `editable mesh “${shownEditable.profile.name}”`,
        shownEditable.machine,
        shownEditable,
      );
      return;
    }
    addEditable(entry.profile, `${entry.profile.name} · ${entry.file.name}`, machineFrom(resolveMachine(entry, files)));
  };

  const makeAverageEditable = () => {
    const [first] = multiEntries;
    if (!averaged || !first) return;
    addEditable(
      profileFromGrid(averaged.probed, 'average', first.profile),
      `average of ${multiEntries.map((m) => `${m.profile.name} (${m.file.name})`).join(', ')}`,
      machineFrom(resolveMachine(first, files)),
    );
  };

  // A bed guessed from the mesh's own bounds would make expansion a no-op
  const expansionBed = shownEditable && machine && machine.bedSource !== 'mesh bounds' ? machine.bed : null;
  const expansion = shownEditable
    ? {
        added: expansionBed ? planExpansion(shownEditable.profile, expansionBed) : null,
        bedKnown: Boolean(expansionBed),
      }
    : null;

  const expandShown = (id: string, switchToBicubic: boolean) => {
    const target = editables.find((mesh) => mesh.id === id);
    const added = target && expansionBed ? planExpansion(target.profile, expansionBed) : null;
    if (!target || !added) return;
    settingsEditRef.current = null;
    setHistories((previous) => ({ ...previous, [id]: recordEdit(previous[id] ?? EMPTY_HISTORY, snapshotOf(target)) }));
    updateEditable(id, (mesh) => expandEditable(mesh, added, switchToBicubic ? 'bicubic' : undefined));
  };

  const recordSettingsEdit = (target: EditableMesh, kind: 'extension' | 'tilt') => {
    const now = Date.now();
    const last = settingsEditRef.current;
    if (!last || last.id !== target.id || last.kind !== kind || now - last.at > SETTINGS_UNDO_GAP_MS) {
      setHistories((previous) => ({
        ...previous,
        [target.id]: recordEdit(previous[target.id] ?? EMPTY_HISTORY, snapshotOf(target)),
      }));
    }
    settingsEditRef.current = { id: target.id, kind, at: now };
  };

  const applyExtension = (target: EditableMesh, settings: ExtensionSettings, keepEdits: boolean) => {
    recordSettingsEdit(target, 'extension');
    updateEditable(target.id, (mesh) => reextendEditable(mesh, settings, keepEdits));
  };

  // Tilting needs a bed to measure a mm amount at; failing a printer config, the mesh's own bounds stand in
  const changeTilt = (id: string, settings: TiltSettings) => {
    const target = editables.find((mesh) => mesh.id === id);
    if (!target || !machine) return;
    const next = fitTilt(settings, machine.bed);
    recordSettingsEdit(target, 'tilt');
    updateEditable(id, (mesh) => retiltEditable(mesh, next));
  };

  // Before expanding there is nothing to fill, so the settings are simply kept for when it happens
  const changeExtension = (id: string, settings: ExtensionSettings) => {
    const target = editables.find((mesh) => mesh.id === id);
    if (!target) return;
    if (!isExpanded(target)) {
      updateEditable(id, (mesh) => ({ ...mesh, extension: settings }));
      return;
    }
    const keep = keepExtendedEditsFor === id;
    if (pendingExtension?.id === id || (!keep && editCounts(target).extended > 0)) {
      setPendingExtension({ id, settings });
      return;
    }
    applyExtension(target, settings, keep);
  };

  const resolveExtension = (choice: ExtensionChoice) => {
    const pending = pendingExtension;
    const target = pending && editables.find((mesh) => mesh.id === pending.id);
    setPendingExtension(null);
    if (!pending || !target || choice === 'cancel') return;
    if (choice === 'keep') setKeepExtendedEditsFor(target.id);
    applyExtension(target, pending.settings, choice === 'keep');
  };

  const clearShownEdits = (id: string, scope: EditScope) => {
    const target = editables.find((mesh) => mesh.id === id);
    if (!target) return;
    settingsEditRef.current = null;
    setKeepExtendedEditsFor(null);
    setHistories((previous) => ({ ...previous, [id]: recordEdit(previous[id] ?? EMPTY_HISTORY, snapshotOf(target)) }));
    updateEditable(id, (mesh) => clearEdits(mesh, scope));
  };

  const revertShownToMeasured = (id: string) => {
    const target = editables.find((mesh) => mesh.id === id);
    if (!target || !isExpanded(target)) return;
    settingsEditRef.current = null;
    setKeepExtendedEditsFor(null);
    setPendingExtension((pending) => (pending?.id === id ? null : pending));
    setHistories((previous) => ({ ...previous, [id]: recordEdit(previous[id] ?? EMPTY_HISTORY, snapshotOf(target)) }));
    updateEditable(id, revertToMeasured);
  };

  const shownPending = shownEditable && pendingExtension?.id === shownEditable.id ? pendingExtension : null;
  const shownExtension = shownPending?.settings ?? shownEditable?.extension ?? null;
  const shownPendingEdits = shownPending && shownEditable ? editCounts(shownEditable).extended : null;

  const shownMarks = useMemo(() => (shownEditable ? pointMarks(shownEditable) : null), [shownEditable]);
  const shownEditCounts = useMemo(() => (shownEditable ? editCounts(shownEditable) : null), [shownEditable]);
  const shownMeasuredArea = useMemo(() => (shownEditable ? measuredArea(shownEditable) : null), [shownEditable]);
  const expansionNote =
    shownEditable && shownMeasuredArea
      ? `Expanded from ${shownEditable.measured.xCount}×${shownEditable.measured.yCount} measured points to ${shownEditable.profile.xCount}×${shownEditable.profile.yCount}; the added points ${describeExtension(shownEditable.extension)}.`
      : null;
  const tiltNote = shownEditable ? describeTilt(shownEditable.tilt) : null;
  const editNote = [tiltNote, expansionNote].filter(Boolean).join(' ') || null;

  const tiltGhost = useMemo(() => {
    if (!tiltActive || !editingMesh) return null;
    const untilted = untiltedProfile(editingMesh);
    return options.surface === 'mesh' ? interpolatedGrid(untilted) : probedGrid(untilted);
  }, [tiltActive, editingMesh, options.surface]);

  // Every editing step shows where the mesh started, so tilting, extending and hand edits read against the same thing
  const originalGhost = useMemo(() => {
    if (!editingMesh) return null;
    const original = originalProfile(editingMesh);
    return options.surface === 'mesh' ? interpolatedGrid(original) : probedGrid(original);
  }, [editingMesh, options.surface]);

  const sceneTilt: SceneTilt | null =
    tiltActive && editingMesh && machine && tiltGhost && surface
      ? {
          settings: editingMesh.tilt,
          bed: machine.bed,
          area: {
            minX: Math.min(machine.bed.minX, surface.minX),
            maxX: Math.max(machine.bed.maxX, surface.maxX),
            minY: Math.min(machine.bed.minY, surface.minY),
            maxY: Math.max(machine.bed.maxY, surface.maxY),
          },
          ghost: tiltGhost,
          onLine: (line) => changeTilt(editingMesh.id, { ...editingMesh.tilt, preset: 'custom', line }),
          onRise: (rise) => {
            const handle = tiltHandle(editingMesh.tilt.line, machine.bed);
            if (handle) changeTilt(editingMesh.id, withRise(editingMesh.tilt, rise, handle));
          },
        }
      : null;

  const importEditableFile = (file: File) => {
    file
      .text()
      .then((text) => {
        const imported = importEditables(parseEditablesFile(text), editablesRef.current);
        setEditables((previous) => [...previous, ...imported]);
        applySelection({ roles: { a: null, b: null }, multi: [], averaging });
        setSelectedKey(editableKey(imported[0].id));
        setError(null);
      })
      .catch((e: Error) => setError(`Could not import ${file.name}: ${e.message}.`));
  };

  const keepTestPrint = (print: LoadedPrint | null) => {
    setTestPrint(print);
    setPrintNotKept(false);
    void savePrint(print).then((saved) => setPrintNotKept(!saved && Boolean(print)));
  };
  const loadTestPrint = (file: File) => {
    setLoadingPrint(true);
    Promise.all([readFirstLayer(file), readSlicerBed(file)])
      .then(([layer, slicerBed]) => {
        keepTestPrint({ name: file.name, layer: simplifyLayer(layer), slicerBed });
        setOptions((previous) => ({ ...previous, showTestPrint: true }));
        setError(null);
      })
      .catch((e: Error) => setError(`Could not read ${file.name}: ${e.message}.`))
      .finally(() => setLoadingPrint(false));
  };
  const changeBedSetting = (change: (settings: BedSettings, key: string) => BedSettings) => {
    if (bedSettingKey) setBedSettings((previous) => change(previous, bedSettingKey));
  };
  const setBed = (bed: Rect | null) => changeBedSetting((settings, key) => withBed(settings, key, bed));
  const bedOffer =
    testPrint?.slicerBed &&
    machine &&
    bedSettingKey &&
    shouldOfferSlicerBed(testPrint.slicerBed, machine.bed, bedSettings[bedSettingKey])
      ? testPrint.slicerBed
      : null;
  const printRaster = useMemo(() => (testPrint ? rasterisePrint(testPrint.layer) : null), [testPrint]);
  const shownPrint = options.showTestPrint ? printRaster : null;
  const printOutside = useMemo(
    () => (testPrint && surface ? fractionOutside(testPrint.layer, surface) : null),
    [testPrint, surface],
  );

  const renameEditable = (id: string, name: string) =>
    updateEditable(id, (mesh) => ({ ...mesh, profile: { ...mesh.profile, name }, modifiedAt: Date.now() }));

  const removeEditable = (id: string) => {
    const key = editableKey(id);
    const remainingMulti = multi.filter((k) => k !== key);
    setEditables((previous) => previous.filter((mesh) => mesh.id !== id));
    setHistories((previous) => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    applySelection({
      roles: { a: roles.a === key ? null : roles.a, b: roles.b === key ? null : roles.b },
      multi: remainingMulti,
      averaging,
    });
    if (selectedKey === key) setSelectedKey(null);
  };

  const closeDataTable = useCallback(() => setShowDataTable(false), []);

  return (
    <div className="app">
      <aside className="sidebar">
        <h1>Mesh Editor</h1>
        <MeshLibrary
          files={files}
          selectedKey={selectedKey}
          roles={roles}
          multi={multi}
          averaging={averaging}
          onSelect={selectMesh}
          onHoverMesh={setHoveredKey}
          onToggleRole={assignRole}
          onToggleMulti={toggleMultiMesh}
          onSetAveraging={switchAveraging}
          onOpenFiles={openFiles}
          onRemoveFile={removeFile}
          onClearFiles={clearFiles}
          hasSelection={Boolean(selectedKey) || comparing}
          onClearSelection={clearSelection}
        />
        <EditableMeshes
          meshes={editables}
          selectedKey={selectedKey}
          roles={roles}
          multi={multi}
          averaging={averaging}
          onSelect={selectMesh}
          onHoverMesh={setHoveredKey}
          onToggleRole={assignRole}
          onToggleMulti={toggleMultiMesh}
          onRename={renameEditable}
          onRemove={removeEditable}
          onImport={importEditableFile}
          canUndo={editingHistory.undo.length > 0}
          canRedo={editingHistory.redo.length > 0}
          onUndo={() => stepEdit('undo')}
          onRedo={() => stepEdit('redo')}
        >
          {shownEditable && (
            <>
              <div className="edit-sections">
                <EditSection
                  step={1}
                  title="Tilt"
                  summary={tiltSummary(shownEditable.tilt)}
                  open={editSection === 'tilt'}
                  onToggle={() => toggleSection('tilt')}
                >
                  <TiltPanel
                    settings={
                      !shownEditable.tilt.enabled && machine
                        ? fitTilt(shownEditable.tilt, machine.bed)
                        : shownEditable.tilt
                    }
                    onChange={(settings) => changeTilt(shownEditable.id, settings)}
                    canAdjust={isEditing}
                  />
                </EditSection>
                <EditSection
                  step={2}
                  title="Extend"
                  summary={
                    isExpanded(shownEditable)
                      ? `${shownEditable.profile.xCount}×${shownEditable.profile.yCount}`
                      : 'not expanded'
                  }
                  open={editSection === 'extend'}
                  onToggle={() => toggleSection('extend')}
                >
                  {expansion && shownExtension && (
                    <ExtendPanel
                      mesh={shownEditable}
                      expansion={expansion}
                      onExpand={(switchToBicubic) => expandShown(shownEditable.id, switchToBicubic)}
                      extension={shownExtension}
                      onChangeExtension={(settings) => changeExtension(shownEditable.id, settings)}
                      pendingExtensionEdits={shownPendingEdits}
                      onResolveExtension={resolveExtension}
                      onRevertToMeasured={() => revertShownToMeasured(shownEditable.id)}
                    />
                  )}
                </EditSection>
                <EditSection
                  step={3}
                  title="Modify"
                  summary={shownEditCounts && shownEditCounts.all > 0 ? `${shownEditCounts.all} edited` : 'no edits'}
                  open={editSection === 'modify'}
                  onToggle={() => toggleSection('modify')}
                >
                  <BrushPanel
                    brush={brushSettings}
                    onChange={setBrushSettings}
                    counts={shownEditCounts ?? editCounts(shownEditable)}
                    onClearEdits={(scope) => clearShownEdits(shownEditable.id, scope)}
                    paused={brushPause}
                  />
                </EditSection>
              </div>
              {ready && (
                <MeshInfo
                  entry={primary}
                  stats={probedStats}
                  machine={machine}
                  probeArea={probeArea}
                  referenceZ={referenceZ}
                  onSetBed={setBed}
                  embedded
                />
              )}
            </>
          )}
        </EditableMeshes>
        <TestPrint
          print={testPrint}
          loading={loadingPrint}
          meshArea={surface}
          outside={printOutside}
          bedOffer={bedOffer}
          bedInUse={machine?.bed ?? null}
          bedIsTravel={machine?.bedSource !== 'set in app'}
          onUseSlicerBed={() => bedOffer && setBed(bedOffer)}
          onDeclineSlicerBed={() =>
            bedOffer && changeBedSetting((settings, key) => withDeclined(settings, key, bedOffer))
          }
          notKept={printNotKept}
          onLoad={loadTestPrint}
          onRemove={() => keepTestPrint(null)}
        />
        <DisplayOptions
          options={options}
          onChange={setOptions}
          hasProbeArea={Boolean(probeArea)}
          hasComparison={Boolean(comparison)}
          hasAverage={Boolean(average)}
          isEditing={isEditing}
          hasTestPrint={Boolean(testPrint)}
          homeProbe={homeProbe}
          zeroReference={zeroReference}
        />
        {hasRoles(roles) && <ComparisonInfo a={aEntry} b={bEntry} comparison={comparison} stats={diffStats} />}
        {multi.length > 0 && (
          <MultiComparisonInfo
            entries={multiEntries}
            deviations={deviations}
            area={averaged?.surface ?? null}
            partial={partial}
          />
        )}
        {ready && !shownEditable && (
          <MeshInfo
            entry={primary}
            stats={probedStats}
            machine={machine}
            probeArea={probeArea}
            referenceZ={referenceZ}
            onSetBed={setBed}
          />
        )}
      </aside>

      <main className="viewport">
        <div className="toolbar">
          <div className="segmented">
            <button
              type="button"
              className={options.view === '3d' ? 'active' : ''}
              onClick={() => setOptions({ ...options, view: '3d' })}
            >
              3D
            </button>
            <button
              type="button"
              className={options.view === '2d' ? 'active' : ''}
              onClick={() => setOptions({ ...options, view: '2d' })}
            >
              2D
            </button>
          </div>
          <button type="button" disabled={options.view !== '3d'} onClick={() => setViewResets((n) => n + 1)}>
            Reset view
          </button>
          {/* Only the button that can act in the current view is shown: averaging offers the average, a single mesh
              offers itself, and a difference offers neither */}
          {average ? (
            <button type="button" onClick={makeAverageEditable}>
              Make average editable
            </button>
          ) : (
            !comparing && (
              <button type="button" disabled={!entry} onClick={makeEntryEditable}>
                {shownEditable ? 'Duplicate' : 'Make editable'}
              </button>
            )
          )}
          {editingMesh && (
            <button type="button" onClick={() => setShowDataTable(true)}>
              Data table
            </button>
          )}
          {entry && (
            <span className="toolbar-title">
              {entry.profile.name} <span className="note">· {entry.file.name}</span>
            </span>
          )}
        </div>

        {saveFailed && editables.length > 0 && (
          <div className="error" role="alert">
            Editable meshes could not be saved in this browser&apos;s storage (it may be full or turned off), so changes
            will be lost when this page closes. Use Export on each mesh you want to keep. This notice goes away once a
            save works.
          </div>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
            <button type="button" className="icon-button" onClick={() => setError(null)}>
              ×
            </button>
          </div>
        )}

        {ready ? (
          <div className="stage">
            {options.view === '3d' ? (
              <MeshScene
                key={`${viewResets}-${bedKey}`}
                surface={entry ? selected.surface : null}
                probed={entry ? selected.probed : null}
                colourRange={entry ? colourRange : null}
                meshArea={{ minX: surface.minX, maxX: surface.maxX, minY: surface.minY, maxY: surface.maxY }}
                ghosts={ghosts}
                comparison={comparison}
                diffRange={diffRange}
                bed={machine.bed}
                probeArea={probeArea}
                flatZ={flatZ}
                flatMark={flatMark}
                zRange={zExtent([entry ? selected.surface : null, gridsA.surface, gridsB.surface, ...multiSurfaces])}
                diffZRange={comparison ? zExtent([comparison.surface.diff]) : null}
                multiGhosts={multiGhosts}
                average={average}
                pull={pull}
                brush={sceneBrush}
                tilt={sceneTilt}
                editing={isEditing}
                original={originalGhost}
                pointMarks={shownMarks}
                measuredArea={shownMeasuredArea}
                print={shownPrint}
                options={options}
                onHover={setHover}
              />
            ) : (
              <Heatmap2D
                surface={
                  showDiffMap && comparison
                    ? comparison.surface.diff
                    : showAverageMap && average
                      ? average.surface
                      : surface
                }
                probed={
                  showDiffMap && comparison
                    ? comparison.probed.diff
                    : showAverageMap && average
                      ? average.probed
                      : probed
                }
                bed={machine.bed}
                probeArea={probeArea}
                colourRange={
                  showDiffMap && diffRange ? diffRange : showAverageMap && average ? average.colourRange : colourRange
                }
                options={options}
                outlines={ghosts.map(({ role, grid }) => ({ role, rect: grid }))}
                multiOutlines={multiGhosts.map(({ grid, latest }) => ({ rect: grid, latest }))}
                brush={showDiffMap || showAverageMap ? null : sceneBrush}
                tilt={showDiffMap || showAverageMap ? null : sceneTilt}
                editing={isEditing && !showDiffMap && !showAverageMap}
                pointMarks={showDiffMap || showAverageMap ? null : shownMarks}
                measuredArea={showDiffMap || showAverageMap ? null : shownMeasuredArea}
                print={shownPrint}
                onHover={setHover}
              />
            )}
            <div className={options.view === '3d' ? 'legends below-view-cube' : 'legends'}>
              {heightSurface && (
                <ColourLegend range={colourRange} title={comparison || average ? 'Height' : undefined} />
              )}
              {comparison && diffRange && (options.view === '3d' || showDiffMap) && (
                <ColourLegend range={diffRange} title="Δ B − A" />
              )}
              {average && <ColourLegend range={average.colourRange} title="Average" />}
              {pull && options.view === '3d' && <ColourLegend range={pull.range} title="Δ newest − others" />}
            </div>
            {hasRoles(roles) && (
              <div className="compare-key">
                {COMPARE_ROLES.map((role) => {
                  const roleEntry = roleEntries[role];
                  return (
                    roleEntry && (
                      <div key={role}>
                        <RoleTag role={role} /> {roleEntry.profile.name}{' '}
                        <span className="note">· {roleEntry.file.name}</span>
                      </div>
                    )
                  );
                })}
              </div>
            )}
            {multi.length > 0 && (
              <div className="compare-key">
                {multiEntries.map((m, index) => (
                  <div key={m.key}>
                    <PlusTag latest={index === multiEntries.length - 1} /> {m.profile.name}{' '}
                    <span className="note">· {m.file.name}</span>
                  </div>
                ))}
              </div>
            )}
            {shownEditable && options.showProbePoints && !showDiffMap && !showAverageMap && (
              <PointKey expanded={Boolean(shownMeasuredArea)} ghosts={options.view === '3d'} />
            )}
            {hover && readout && (readout.z !== null || readout.compared || readout.averaged) && (
              <div className="readout">
                X {hover.x.toFixed(1)} · Y {hover.y.toFixed(1)}
                {readout.z !== null && (
                  <>
                    {' · '}
                    <strong>Z {readout.z.toFixed(4)} mm</strong>
                  </>
                )}
                {readout.compared && (
                  <>
                    {' · '}
                    <RoleTag role="a" /> {readout.compared.a.toFixed(4)}
                    {' · '}
                    <RoleTag role="b" /> {readout.compared.b.toFixed(4)}
                    {' · '}
                    <strong>Δ {signed(readout.compared.diff, 4)} mm</strong>
                  </>
                )}
                {readout.averaged && (
                  <>
                    {' · '}
                    <strong>Avg {readout.averaged.average.toFixed(4)} mm</strong>
                    {readout.averaged.latest !== null && readout.averaged.diff !== null && (
                      <>
                        {' · '}
                        <PlusTag latest /> {readout.averaged.latest.toFixed(4)}
                        {' · '}
                        <strong>Δ {signed(readout.averaged.diff, 4)} mm</strong>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="empty">
            <p>
              {hasMeshes && averaging
                ? 'Use + to add meshes to the average.'
                : hasMeshes
                  ? 'Select a mesh from the list, or use A and B to compare two, then + to average more.'
                  : 'Drop a Klipper printer.cfg on the Meshes panel to visualise its bed meshes.'}
            </p>
          </div>
        )}

        {showDataTable && shownEditable && (
          <DataTable profile={shownEditable.profile} expansionNote={editNote} onClose={closeDataTable} />
        )}
      </main>
    </div>
  );
}
