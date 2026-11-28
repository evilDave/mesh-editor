import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  createLoadedFile,
  listMeshes,
  preferredMesh,
  probeReachableArea,
  resolveMachine,
  type FileSource,
  type LoadedFile,
} from './lib/library';
import { interpolatedGrid, probedGrid } from './lib/interpolate';
import { computeStats, type PointValue } from './lib/meshStats';
import { colourRangeFor } from './lib/colourMap';
import { DEFAULT_VIEW_OPTIONS, type ViewOptions } from './viewOptions';
import { MeshLibrary } from './components/MeshLibrary';
import { DisplayOptions } from './components/DisplayOptions';
import { MeshInfo } from './components/MeshInfo';
import { MeshScene } from './components/MeshScene';
import { Heatmap2D } from './components/Heatmap2D';
import { ColourLegend } from './components/ColourLegend';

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

export function App() {
  const [files, setFiles] = useState<LoadedFile[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [options, setOptions] = useState<ViewOptions>(DEFAULT_VIEW_OPTIONS);
  const [hover, setHover] = useState<PointValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewResets, setViewResets] = useState(0);

  // New files never steal the current selection; their meshes are just added to the list
  const addFiles = useCallback((loaded: LoadedFile[]) => {
    setFiles((previous) => [...previous, ...loaded]);
    setSelectedKey((previous) => previous ?? loaded.map(preferredMesh).find(Boolean) ?? null);
  }, []);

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
    setFiles(remaining);
    if (selectedKey?.startsWith(`${fileId}::`)) {
      setSelectedKey(remaining.map(preferredMesh).find(Boolean) ?? null);
    }
  };

  const entry = useMemo(() => listMeshes(files).find((m) => m.key === selectedKey) ?? null, [files, selectedKey]);
  const machine = useMemo(() => (entry ? resolveMachine(entry, files) : null), [entry, files]);
  const probed = useMemo(() => (entry ? probedGrid(entry.profile) : null), [entry]);
  const interpolated = useMemo(() => (entry ? interpolatedGrid(entry.profile) : null), [entry]);
  const surface = options.surface === 'mesh' ? interpolated : probed;
  const probedStats = useMemo(() => (probed ? computeStats(probed) : null), [probed]);
  const surfaceStats = useMemo(() => (surface ? computeStats(surface) : null), [surface]);
  const colourRange = useMemo(
    () => (surfaceStats ? colourRangeFor(surfaceStats, options.scaleGradient) : null),
    [surfaceStats, options.scaleGradient],
  );
  const probeArea = machine?.probe ? probeReachableArea(machine.bed, machine.probe) : null;

  const ready = entry && machine && probed && surface && probedStats && surfaceStats && colourRange;
  const flatZ = options.flatAt === 'mean' && probedStats ? probedStats.mean : 0;
  const bedKey = machine ? `${machine.bed.minX},${machine.bed.maxX},${machine.bed.minY},${machine.bed.maxY}` : '';

  return (
    <div className="app">
      <aside className="sidebar">
        <h1>Mesh Editor</h1>
        <MeshLibrary
          files={files}
          selectedKey={selectedKey}
          onSelect={setSelectedKey}
          onOpenFiles={(list) => openFiles(list, 'opened')}
          onRemoveFile={removeFile}
        />
        <DisplayOptions options={options} onChange={setOptions} hasProbeArea={Boolean(probeArea)} />
        {ready && <MeshInfo entry={entry} stats={probedStats} machine={machine} probeArea={probeArea} />}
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
                surface={surface}
                probed={probed}
                bed={machine.bed}
                probeArea={probeArea}
                flatZ={flatZ}
                zRange={{ min: Math.min(surfaceStats.min.z, 0), max: Math.max(surfaceStats.max.z, 0) }}
                colourRange={colourRange}
                options={options}
                onHover={setHover}
              />
            ) : (
              <Heatmap2D
                surface={surface}
                probed={probed}
                bed={machine.bed}
                probeArea={probeArea}
                colourRange={colourRange}
                options={options}
                onHover={setHover}
              />
            )}
            <ColourLegend range={colourRange} />
            {hover && (
              <div className="readout">
                X {hover.x.toFixed(1)} · Y {hover.y.toFixed(1)} · <strong>Z {hover.z.toFixed(4)} mm</strong>
              </div>
            )}
          </div>
        ) : (
          <div className="empty">
            <p>{files.length ? 'Select a mesh from the list.' : 'Drop a Klipper printer.cfg here to visualise its bed meshes.'}</p>
          </div>
        )}

        {dragging && <div className="drop-overlay">Drop config file(s) to load their meshes</div>}
      </main>
    </div>
  );
}
