import { effectiveAlgorithm } from '../lib/interpolate';
import { formatTimestamp, homeProbePoint, type MeshEntry, type ResolvedMachine } from '../lib/library';
import type { Rect } from '../lib/klipperConfig';
import type { MeshStats } from '../lib/meshStats';
import { travelKey } from '../lib/bed';
import { BedEditor } from './BedEditor';

interface Props {
  entry: MeshEntry;
  stats: MeshStats;
  machine: ResolvedMachine;
  probeArea: Rect | null;
  /** The mesh's height at the zero reference, or null when there is none or it lies outside the mesh */
  referenceZ: number | null;
  /** Sets the bed's real size for this printer, or null to go back to the travel limits */
  onSetBed?: (bed: Rect | null) => void;
  /** Within an editable mesh's workspace, which already names it, as a section that can be folded away */
  embedded?: boolean;
}

// Klipper rounds saved points to 6 decimal places, so anything larger is a real offset, not rounding
const REFERENCE_TOLERANCE_MM = 0.005;

const mm = (value: number, digits = 3) => `${value.toFixed(digits)} mm`;
const coord = (x: number, y: number) => `(${x.toFixed(1)}, ${y.toFixed(1)})`;
const rect = (r: Rect) => `${coord(r.minX, r.minY)} – ${coord(r.maxX, r.maxY)}`;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

function sourceNote(source: ResolvedMachine['bedSource'], fileName?: string) {
  if (source === 'fallback file') return <span className="note"> from {fileName}</span>;
  if (source === 'mesh bounds') return <span className="note"> (mesh bounds; no stepper limits found)</span>;
  if (source === 'set in app') return <span className="note"> (set here)</span>;
  return null;
}

export function MeshInfo({ entry, stats, machine, probeArea, referenceZ, onSetBed, embedded = false }: Props) {
  const { profile } = entry;
  const algorithm = effectiveAlgorithm(profile);

  if (embedded) {
    return (
      <details className="mesh-details">
        <summary>Details</summary>
        <MeshInfoBody
          entry={entry}
          stats={stats}
          machine={machine}
          probeArea={probeArea}
          referenceZ={referenceZ}
          onSetBed={onSetBed}
          algorithm={algorithm}
        />
      </details>
    );
  }

  return (
    <section className="panel">
      <header className="panel-header">
        <h2>{profile.name}</h2>
      </header>
      <MeshInfoBody
        entry={entry}
        stats={stats}
        machine={machine}
        probeArea={probeArea}
        referenceZ={referenceZ}
        onSetBed={onSetBed}
        algorithm={algorithm}
      />
    </section>
  );
}

function MeshInfoBody({
  entry,
  stats,
  machine,
  probeArea,
  referenceZ,
  onSetBed,
  algorithm,
}: Omit<Props, 'embedded'> & { algorithm: string }) {
  const { profile, file } = entry;
  const homeProbe = homeProbePoint(machine);
  return (
    <>
      <dl className="info">
        <Row label="File">{file.name}</Row>
        <Row label="Modified">{formatTimestamp(file.lastModified)}</Row>
        <Row label="Probe count">
          {profile.xCount} × {profile.yCount}
        </Row>
        <Row label="Interpolation">
          {algorithm}
          {algorithm !== profile.algo && <span className="note"> (configured {profile.algo})</span>}, pps {profile.xPps}
          ,{profile.yPps}, tension {profile.tension}
        </Row>
        <Row label="Mesh area">{rect(profile)}</Row>
      </dl>

      <h3>Probed heights</h3>
      <dl className="info">
        <Row label="Max">
          {mm(stats.max.z)} at {coord(stats.max.x, stats.max.y)}
        </Row>
        <Row label="Min">
          {mm(stats.min.z)} at {coord(stats.min.x, stats.min.y)}
        </Row>
        <Row label="Range">{mm(stats.range)}</Row>
        <Row label="Mean offset">{mm(stats.mean)}</Row>
        <Row label="Median offset">{mm(stats.median)}</Row>
      </dl>

      <h3>Machine</h3>
      <dl className="info">
        <Row label="Bed">
          {rect(machine.bed)}
          {machine.bedSource === 'set in app' ? (
            sourceNote(machine.bedSource)
          ) : (
            <span className="note">
              {' '}
              (travel limits{machine.travelSource === 'fallback file' && ` from ${machine.travelFrom?.name}`}
              {machine.travelSource === 'mesh bounds' && '; none found, so the mesh bounds'})
            </span>
          )}
          {onSetBed && (
            <BedEditor
              key={travelKey(machine.travel)}
              bed={machine.bed}
              isSet={machine.bedSource === 'set in app'}
              onSet={onSetBed}
            />
          )}
        </Row>
        {machine.bedSource === 'set in app' && (
          <Row label="Travel">
            {rect(machine.travel)}
            {sourceNote(machine.travelSource, machine.travelFrom?.name)}
          </Row>
        )}
        {machine.probe ? (
          <>
            <Row label="Probe offset">
              X {machine.probe.xOffset}, Y {machine.probe.yOffset}
              <span className="note"> [{machine.probe.section}]</span>
              {sourceNote(machine.probeSource, machine.probeFrom?.name)}
            </Row>
            {probeArea && <Row label="Probe reach">{rect(probeArea)}</Row>}
          </>
        ) : (
          <Row label="Probe offset">not found</Row>
        )}
        {machine.home ? (
          <Row label="Home">
            {coord(machine.home.x, machine.home.y)}
            <span className="note"> [{machine.home.section === 'safe_z_home' ? 'safe_z_home' : 'X/Y endstops'}]</span>
            {sourceNote(machine.homeSource, machine.homeFrom?.name)}
            {homeProbe && <span className="note">; probe at {coord(homeProbe.x, homeProbe.y)}</span>}
          </Row>
        ) : (
          <Row label="Home">not found</Row>
        )}
        {machine.zeroReference && (
          <Row label="Zero reference">
            {coord(machine.zeroReference.x, machine.zeroReference.y)}
            {sourceNote(machine.zeroReferenceSource, machine.zeroReferenceFrom?.name)}
            {referenceZ === null ? (
              <span className="note">; outside the mesh, so probed on its own</span>
            ) : (
              <span className="note">; mesh at {mm(referenceZ)}</span>
            )}
            {referenceZ !== null && Math.abs(referenceZ) > REFERENCE_TOLERANCE_MM && (
              <p
                className="hint has-detail"
                title="Klipper subtracts the mesh's height at the zero reference from every point when it calibrates, so a mesh made with this reference is 0 there. Comparing it with meshes made with another reference includes this offset."
              >
                Not 0 here, so this mesh was probably calibrated with a different zero reference, or none.
              </p>
            )}
          </Row>
        )}
      </dl>
    </>
  );
}
