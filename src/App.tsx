import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createLoadedFile,
  listMeshes,
  preferredMesh,
  probeReachableArea,
  resolveMachine,
  type FileSource,
  type LoadedFile,
  type MeshEntry,
} from './lib/library';
import { interpolatedGrid, nearestGridPoint, probedGrid, type MeshGrid } from './lib/interpolate';
import { computeStats, type PointValue } from './lib/meshStats';
import { colourRangeFor } from './lib/colourMap';
import { COMPARE_ROLES, compareMeshes, comparisonAt, toggleRole, type CompareRole, type RoleKeys } from './lib/compare';
import { DEFAULT_VIEW_OPTIONS, type ViewOptions } from './viewOptions';
import { MeshLibrary } from './components/MeshLibrary';
import { DisplayOptions } from './components/DisplayOptions';
import { MeshInfo } from './components/MeshInfo';
import { ComparisonInfo } from './components/ComparisonInfo';
import { MeshScene, type Ghost } from './components/MeshScene';
import { Heatmap2D } from './components/Heatmap2D';
import { ColourLegend } from './components/ColourLegend';
import { RoleTag } from './components/RoleTag';

interface ServedFile {
  name: string;
  path: string;
  lastModified: number;
  content: string;
}

async function readBrowserFiles(list: File[], source: FileSource): Promise<LoadedFile[]> {
  return Promise.all(
    list.map(async (file) =>
      createLoadedFile({ name: file.name, lastModified: file.lastModified, content: await file.text() }, source),
    ),
  );
}

function useWindowFileDrop(onDrop: (files: File[]) => void) {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (event.relatedTarget === null) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      onDrop(Array.from(event.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragenter', over);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', over);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [onDrop]);

  return dragging;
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
const signed = (value: number, digits: number) => `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;

export function App() {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [options, setOptions] = useState<ViewOptions>(DEFAULT_VIEW_OPTIONS);
  const [hover, setHover] = useState<PointValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewResets, setViewResets] = useState(0);
  const [roles, setRoles] = useState<RoleKeys>({ a: null, b: null });
  const rolesRef = useRef(roles);
  useEffect(() => {
    rolesRef.current = roles;
  }, [roles]);

  // New files never steal the current selection or interrupt a comparison; their meshes are just added to the list
  const addFiles = useCallback((loaded: LoadedFile[]) => {
    setFiles((previous) => [...previous, ...loaded]);
    setSelectedKey(
      (previous) => previous ?? (hasRoles(rolesRef.current) ? null : loaded.map(preferredMesh).find(Boolean) ?? null),
    );
  }, []);

  // Clicking the shown mesh again only hides it while A or B remain to look at; A and B only ever appear as ghosts
  const selectMesh = (key: string) => {
    if (key === roles.a || key === roles.b) return;
    setSelectedKey((previous) => (previous === key && hasRoles(roles) ? null : key));
  };

  const assignRole = (role: CompareRole, key: string) => {
    const next = toggleRole(roles, role, key);
    setRoles(next);
    if (selectedKey === key && next[role] === key) setSelectedKey(null);
  };

  const openFiles = useCallback(
    (list: File[], source: FileSource) => {
      if (!list.length) return;
      readBrowserFiles(list, source)
        .then(addFiles)
        .catch((e: Error) => setError(`Could not read file: ${e.message}`));
    },
    [addFiles],
  );

  const handleDrop = useCallback((list: File[]) => openFiles(list, 'dropped'), [openFiles]);
  const dragging = useWindowFileDrop(handleDrop);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/files')
      .then((response) => (response.ok ? response.json() : { files: [] }))
      .then((body: { files?: ServedFile[] }) => {
        if (cancelled || !body.files?.length) return;
        addFiles(body.files.map((file) => createLoadedFile(file, 'command line')));
      })
      .catch(() => { });
    return () => {
      cancelled = true;
    };
  }, [addFiles]);

  const removeFile = (fileId: string) => {
    const remaining = files.filter((f) => f.id !== fileId);
    const ownedByFile = (key: string | null) => Boolean(key?.startsWith(`${fileId}::`));
    const remainingRoles: RoleKeys = { a: ownedByFile(roles.a) ? null : roles.a, b: ownedByFile(roles.b) ? null : roles.b };
    setFiles(remaining);
    setRoles(remainingRoles);
    if (ownedByFile(selectedKey)) {
      setSelectedKey(hasRoles(remainingRoles) ? null : remaining.map(preferredMesh).find(Boolean) ?? null);
    }
  };

  const meshes = useMemo(() => listMeshes(files), [files]);
  const entry = useMemo(() => meshes.find((m) => m.key === selectedKey) ?? null, [meshes, selectedKey]);
  const aEntry = useMemo(() => meshes.find((m) => m.key === roles.a) ?? null, [meshes, roles.a]);
  const bEntry = useMemo(() => meshes.find((m) => m.key === roles.b) ?? null, [meshes, roles.b]);
  const roleEntries: Record<CompareRole, MeshEntry | null> = { a: aEntry, b: bEntry };

  const selected = useMeshGrids(entry, options.surface);
  const gridsA = useMeshGrids(aEntry, options.surface);
  const gridsB = useMeshGrids(bEntry, options.surface);

  // The shown mesh drives the bed, stats and colour scale; failing that, whichever comparison mesh is present
  const primary = entry ?? aEntry ?? bEntry;
  const { probed, surface } = entry ? selected : aEntry ? gridsA : gridsB;

  const machine = useMemo(() => (primary ? resolveMachine(primary, files) : null), [primary, files]);
  const probedStats = useMemo(() => (probed ? computeStats(probed) : null), [probed]);
  const surfaceStats = useMemo(() => (surface ? computeStats(surface) : null), [surface]);
  const colourRange = useMemo(
    () => (surfaceStats ? colourRangeFor(surfaceStats, options.scaleGradient) : null),
    [surfaceStats, options.scaleGradient],
  );
  const probeArea = machine?.probe ? probeReachableArea(machine.bed, machine.probe) : null;

  const comparison = useMemo(
    () => (gridsA.surface && gridsB.surface && gridsA.probed ? compareMeshes(gridsA.surface, gridsB.surface, gridsA.probed) : null),
    [gridsA.surface, gridsB.surface, gridsA.probed],
  );
  const diffStats = useMemo(() => (comparison ? computeStats(comparison.surface.diff) : null), [comparison]);
  // Always symmetric about zero so the colour shows which way B departs from A
  const diffRange = useMemo(() => (diffStats ? colourRangeFor(diffStats, false) : null), [diffStats]);

  const ghosts: Ghost[] = COMPARE_ROLES.flatMap((role) => {
    const grid = (role === 'a' ? gridsA : gridsB).surface;
    return grid ? [{ role, grid }] : [];
  });

  const ready = primary && machine && probed && surface && probedStats && surfaceStats && colourRange;
  const flatZ = options.flatAt === 'mean' && probedStats ? probedStats.mean : 0;
  const bedKey = machine ? `${machine.bed.minX},${machine.bed.maxX},${machine.bed.minY},${machine.bed.maxY}` : '';

  // In 2D a comparison replaces the height map with the difference map
  const showDiffMap = options.view === '2d' && Boolean(comparison && diffRange);
  const heightSurface = options.view === '3d' ? (entry ? selected.surface : null) : showDiffMap ? null : surface;
  const readout = hover && {
    z: heightSurface ? nearestPointZ(heightSurface, hover.x, hover.y) : null,
    compared: comparison ? comparisonAt(comparison, hover.x, hover.y) : null,
  };

  return (
    <div className="app">
      <aside className="sidebar">
        <h1>Mesh Editor</h1>
        <MeshLibrary
          files={files}
          selectedKey={selectedKey}
          roles={roles}
          onSelect={selectMesh}
          onToggleRole={assignRole}
          onOpenFiles={(list) => openFiles(list, 'opened')}
          onRemoveFile={removeFile}
        />
        <DisplayOptions
          options={options}
          onChange={setOptions}
          hasProbeArea={Boolean(probeArea)}
          hasComparison={Boolean(comparison)}
        />
        {hasRoles(roles) && <ComparisonInfo a={aEntry} b={bEntry} comparison={comparison} stats={diffStats} />}
        {ready && <MeshInfo entry={primary} stats={probedStats} machine={machine} probeArea={probeArea} />}
      </aside>

      <main className="viewport">
        <div className="toolbar">
          <div className="segmented">
            <button type="button" className={options.view === '3d' ? 'active' : ''} onClick={() => setOptions({ ...options, view: '3d' })}>
              3D
            </button>
            <button type="button" className={options.view === '2d' ? 'active' : ''} onClick={() => setOptions({ ...options, view: '2d' })}>
              2D
            </button>
          </div>
          {options.view === '3d' && (
            <button type="button" onClick={() => setViewResets((n) => n + 1)}>Reset view</button>
          )}
          {entry && (
            <span className="toolbar-title">
              {entry.profile.name} <span className="note">· {entry.file.name}</span>
            </span>
          )}
        </div>

        {error && (
          <div className="error" role="alert">
            {error}
            <button type="button" className="icon-button" onClick={() => setError(null)}>×</button>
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
                zRange={zExtent([entry ? selected.surface : null, gridsA.surface, gridsB.surface])}
                diffZRange={comparison ? zExtent([comparison.surface.diff]) : null}
                options={options}
                onHover={setHover}
              />
            ) : (
              <Heatmap2D
                surface={showDiffMap && comparison ? comparison.surface.diff : surface}
                probed={showDiffMap && comparison ? comparison.probed.diff : probed}
                bed={machine.bed}
                probeArea={probeArea}
                colourRange={showDiffMap && diffRange ? diffRange : colourRange}
                options={options}
                outlines={ghosts.map(({ role, grid }) => ({ role, rect: grid }))}
                onHover={setHover}
              />
            )}
            <div className="legends">
              {heightSurface && <ColourLegend range={colourRange} title={comparison ? 'Height' : undefined} />}
              {comparison && diffRange && (options.view === '3d' || showDiffMap) && (
                <ColourLegend range={diffRange} title="Δ B − A" />
              )}
            </div>
            {hasRoles(roles) && (
              <div className="compare-key">
                {COMPARE_ROLES.map((role) => {
                  const roleEntry = roleEntries[role];
                  return (
                    roleEntry && (
                      <div key={role}>
                        <RoleTag role={role} /> {roleEntry.profile.name} <span className="note">· {roleEntry.file.name}</span>
                      </div>
                    )
                  );
                })}
              </div>
            )}
            {hover && readout && (readout.z !== null || readout.compared) && (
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
              </div>
            )}
          </div>
        ) : (
          <div className="empty">
            <p>
              {files.length
                ? 'Select a mesh from the list, or use A and B to compare two.'
                : 'Drop a Klipper printer.cfg here to visualise its bed meshes.'}
            </p>
          </div>
        )}

        {dragging && <div className="drop-overlay">Drop config file(s) to load their meshes</div>}
      </main>
    </div>
  );
}
