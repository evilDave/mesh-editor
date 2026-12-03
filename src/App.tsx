import { useCallback, useMemo, useState } from 'react';
import {
  homeProbePoint,
  zeroReferenceHeight,
  listMeshes,
  preferredMesh,
  probeReachableArea,
  resolveMachine,
} from './lib/library';
import { interpolatedGrid, probedGrid } from './lib/interpolate';
import type { PointValue } from './lib/meshStats';
import { sampleGrid } from './lib/compare';
import { DEFAULT_VIEW_OPTIONS, effectiveFlatAt, type ViewOptions } from './viewOptions';
import { DEFAULT_BRUSH, type BrushSettings } from './lib/brush';
import {
  editableEntry,
  editableKey,
  isEditableKey,
  machineFrom,
  measuredArea,
  originalProfile,
  pointMarks,
  profileFromGrid,
  untiltedProfile,
} from './lib/editable';
import { fractionOutside } from './lib/gcode';
import { describeExtension } from './lib/extrapolate';
import { describeTilt, tiltHandle, withRise, type TiltSettings } from './lib/tilt';
import { useAirbrush, usePullModifier } from './hooks/useAirbrush';
import { useSelection, hasRoles } from './hooks/useSelection';
import { useMeshFiles } from './hooks/useMeshFiles';
import { useEditableMeshes } from './hooks/useEditableMeshes';
import { useComparison, zExtent } from './hooks/useComparison';
import { useTestPrint } from './hooks/useTestPrint';
import { useMachine } from './hooks/useMachine';
import { useUndoShortcut } from './hooks/useUndoShortcut';
import { MeshLibrary } from './components/MeshLibrary';
import { EditableMeshes } from './components/EditableMeshes';
import type { EditSectionId } from './components/EditSection';
import { EditSteps } from './components/EditSteps';
import type { BrushPause } from './components/BrushPanel';
import { DataTable } from './components/DataTable';
import { DisplayOptions } from './components/DisplayOptions';
import { MeshInfo } from './components/MeshInfo';
import { ComparisonInfo, MultiComparisonInfo } from './components/ComparisonInfo';
import { MeshScene, type SceneBrush, type SceneTilt } from './components/MeshScene';
import { Heatmap2D } from './components/Heatmap2D';
import { ColourLegend } from './components/ColourLegend';
import { PointKey } from './components/PointKey';
import { TestPrint } from './components/TestPrint';
import { Toolbar, type MakeEditable } from './components/Toolbar';
import { CompareKeys } from './components/CompareKeys';
import { HoverReadout } from './components/HoverReadout';

export function App() {
  const [options, setOptions] = useState<ViewOptions>(DEFAULT_VIEW_OPTIONS);
  const [hover, setHover] = useState<PointValue | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [viewResets, setViewResets] = useState(0);
  const [brushSettings, setBrushSettings] = useState<BrushSettings>(DEFAULT_BRUSH);
  const [showDataTable, setShowDataTable] = useState(false);
  // The open editing step decides what the view does; kept across meshes, starting where editing usually starts
  const [editSection, setEditSection] = useState<EditSectionId | null>('tilt');
  const toggleSection = (id: EditSectionId) => setEditSection((open) => (open === id ? null : id));
  const pullModifier = usePullModifier();

  const selection = useSelection();
  const { selectedKey, roles, multi, averaging, comparing } = selection;
  // New files never steal the current selection or interrupt a comparison; their meshes are just added to the list
  const { files, openFiles, removeFiles } = useMeshFiles(
    (loaded) => selection.offer(loaded.map(preferredMesh).find(Boolean) ?? null),
    setError,
  );
  const editable = useEditableMeshes();
  const { editables } = editable;
  const hasMeshes = files.length > 0 || editables.length > 0;

  const removeFileMeshes = (fileIds: string[]) => {
    const remaining = removeFiles(fileIds);
    selection.forget(
      (key) => fileIds.some((fileId) => key.startsWith(`${fileId}::`)),
      remaining.map(preferredMesh).find(Boolean) ?? null,
    );
  };

  const fileMeshes = useMemo(() => listMeshes(files), [files]);
  const editableMeshEntries = useMemo(() => editables.map(editableEntry), [editables]);
  const meshes = useMemo(() => [...fileMeshes, ...editableMeshEntries], [fileMeshes, editableMeshEntries]);
  const {
    entry,
    selected,
    roleEntries,
    gridsA,
    gridsB,
    multiEntries,
    multiSurfaces,
    gridsLatest,
    averaged,
    average,
    deviations,
    pull,
    partial,
    multiGhosts,
    primary,
    probed,
    surface,
    probedStats,
    surfaceStats,
    colourRange,
    comparison,
    diffStats,
    diffRange,
    ghosts,
  } = useComparison(meshes, selection, options);

  const testPrint = useTestPrint(() => setOptions((previous) => ({ ...previous, showTestPrint: true })), setError);
  const { machine, setBed, offeredBed, declineOfferedBed } = useMachine(
    primary,
    files,
    testPrint.print?.slicerBed ?? null,
  );
  // Where the probe can go depends on how far the toolhead travels, not on where the bed is
  const probeArea = machine?.probe ? probeReachableArea(machine.travel, machine.probe) : null;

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

  const shownEditable =
    entry && isEditableKey(entry.key) ? (editables.find((m) => editableKey(m.id) === entry.key) ?? null) : null;
  // Brushing needs the editable mesh on its own, with nothing compared against it
  const editingMesh = comparing ? null : shownEditable;
  const editingHistory = editingMesh ? editable.historyOf(editingMesh.id) : null;
  const stepEdit = (direction: 'undo' | 'redo') => {
    if (editingMesh) editable.stepEdit(editingMesh, direction);
  };
  useUndoShortcut(stepEdit);

  // While held, the spot shows the stroke's own direction, which a right-button stroke inverts
  const [strokePull, setStrokePull] = useState<boolean | null>(null);
  const airbrush = useAirbrush(
    brushSettings.strength,
    editable.startStroke,
    (x, y, amount) => {
      if (editingMesh) editable.dab(editingMesh, x, y, amount, brushSettings);
    },
    setStrokePull,
  );
  const isEditing = Boolean(editingMesh);
  const tiltActive = Boolean(editingMesh?.tilt.enabled && editSection === 'tilt');
  const brushing = isEditing && editSection === 'modify';
  const brushPause: BrushPause | null = shownEditable && !editingMesh ? 'comparing' : null;
  const spotPull = strokePull ?? pullModifier;
  const sceneBrush: SceneBrush | null = useMemo(
    () => (brushing ? { settings: brushSettings, pull: spotPull, airbrush } : null),
    [brushing, brushSettings, spotPull, airbrush],
  );

  const { showOnly } = selection;
  const makeEntryEditable = () => {
    if (!entry) return;
    if (shownEditable) {
      showOnly(
        editable.add(
          shownEditable.profile,
          `editable mesh “${shownEditable.profile.name}”`,
          shownEditable.machine,
          shownEditable,
        ),
      );
      return;
    }
    showOnly(
      editable.add(
        entry.profile,
        `${entry.profile.name} · ${entry.file.name}`,
        machineFrom(resolveMachine(entry, files)),
      ),
    );
  };
  const makeAverageEditable = () => {
    const [first] = multiEntries;
    if (!averaged || !first) return;
    showOnly(
      editable.add(
        profileFromGrid(averaged.probed, 'average', first.profile),
        `average of ${multiEntries.map((m) => `${m.profile.name} (${m.file.name})`).join(', ')}`,
        machineFrom(resolveMachine(first, files)),
      ),
    );
  };
  const importEditableFile = (file: File) => {
    editable
      .importFile(file)
      .then((key) => {
        showOnly(key);
        setError(null);
      })
      .catch((e: Error) => setError(`Could not import ${file.name}: ${e.message}.`));
  };
  const removeEditable = (id: string) => {
    const key = editableKey(id);
    editable.remove(id);
    selection.forget((k) => k === key, null);
  };
  const makeEditable: MakeEditable = average
    ? { kind: 'average', onClick: makeAverageEditable }
    : comparing
      ? null
      : { kind: 'mesh', duplicate: Boolean(shownEditable), onClick: entry ? makeEntryEditable : null };

  // A bed guessed from the mesh's own bounds would make expansion a no-op
  const expansionBed = shownEditable && machine && machine.bedSource !== 'mesh bounds' ? machine.bed : null;
  // Tilting needs a bed to measure a mm amount at; failing a printer config, the mesh's own bounds stand in
  const changeTilt = (id: string, settings: TiltSettings) => {
    if (machine) editable.changeTilt(id, settings, machine.bed);
  };

  const shownMarks = useMemo(() => (shownEditable ? pointMarks(shownEditable) : null), [shownEditable]);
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

  const shownPrint = options.showTestPrint ? testPrint.raster : null;
  const printOutside = useMemo(
    () => (testPrint.print && surface ? fractionOutside(testPrint.print.layer, surface) : null),
    [testPrint.print, surface],
  );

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
          onSelect={selection.select}
          onHoverMesh={selection.setHoveredKey}
          onToggleRole={selection.assignRole}
          onToggleMulti={selection.toggleMulti}
          onSetAveraging={selection.switchAveraging}
          onOpenFiles={openFiles}
          onRemoveFile={(fileId) => removeFileMeshes([fileId])}
          onClearFiles={() => removeFileMeshes(files.map((f) => f.id))}
          hasSelection={Boolean(selectedKey) || comparing}
          onClearSelection={selection.clear}
        />
        <EditableMeshes
          meshes={editables}
          selectedKey={selectedKey}
          roles={roles}
          multi={multi}
          averaging={averaging}
          onSelect={selection.select}
          onHoverMesh={selection.setHoveredKey}
          onToggleRole={selection.assignRole}
          onToggleMulti={selection.toggleMulti}
          onRename={editable.rename}
          onRemove={removeEditable}
          onImport={importEditableFile}
          canUndo={Boolean(editingHistory?.undo.length)}
          canRedo={Boolean(editingHistory?.redo.length)}
          onUndo={() => stepEdit('undo')}
          onRedo={() => stepEdit('redo')}
        >
          {shownEditable && (
            <>
              <EditSteps
                mesh={shownEditable}
                bed={machine?.bed ?? null}
                expansionBed={expansionBed}
                canAdjust={isEditing}
                pendingExtension={editable.pendingExtension}
                brush={brushSettings}
                brushPause={brushPause}
                openSection={editSection}
                onToggleSection={toggleSection}
                onChangeTilt={(settings) => changeTilt(shownEditable.id, settings)}
                onExpand={(switchToBicubic) => {
                  if (expansionBed) editable.expand(shownEditable.id, expansionBed, switchToBicubic);
                }}
                onChangeExtension={(settings) => editable.changeExtension(shownEditable.id, settings)}
                onResolveExtension={editable.resolveExtension}
                onRevertToMeasured={() => editable.revertToMeasured(shownEditable.id)}
                onChangeBrush={setBrushSettings}
                onClearEdits={(scope) => editable.clearEdits(shownEditable.id, scope)}
              />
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
          print={testPrint.print}
          loading={testPrint.loading}
          meshArea={surface}
          outside={printOutside}
          bedOffer={offeredBed}
          bedInUse={machine?.bed ?? null}
          bedIsTravel={machine?.bedSource !== 'set in app'}
          onUseSlicerBed={() => offeredBed && setBed(offeredBed)}
          onDeclineSlicerBed={declineOfferedBed}
          notKept={testPrint.notKept}
          onLoad={testPrint.load}
          onRemove={testPrint.remove}
        />
        <DisplayOptions
          options={options}
          onChange={setOptions}
          hasProbeArea={Boolean(probeArea)}
          hasComparison={Boolean(comparison)}
          hasAverage={Boolean(average)}
          isEditing={isEditing}
          hasTestPrint={Boolean(testPrint.print)}
          homeProbe={homeProbe}
          zeroReference={zeroReference}
        />
        {hasRoles(roles) && (
          <ComparisonInfo a={roleEntries.a} b={roleEntries.b} comparison={comparison} stats={diffStats} />
        )}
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
        <Toolbar
          view={options.view}
          onView={(view) => setOptions({ ...options, view })}
          onResetView={() => setViewResets((n) => n + 1)}
          makeEditable={makeEditable}
          onShowDataTable={editingMesh ? () => setShowDataTable(true) : null}
          entry={entry}
        />

        {editable.saveFailed && editables.length > 0 && (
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
            <CompareKeys roleEntries={roleEntries} multiEntries={multiEntries} />
            {shownEditable && options.showProbePoints && !showDiffMap && !showAverageMap && (
              <PointKey expanded={Boolean(shownMeasuredArea)} ghosts={options.view === '3d'} />
            )}
            {hover && (
              <HoverReadout
                hover={hover}
                heightSurface={heightSurface}
                comparison={comparison}
                average={average?.surface ?? null}
                latest={gridsLatest.surface}
              />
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
