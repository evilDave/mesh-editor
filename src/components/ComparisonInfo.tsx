import type { MeshEntry } from '../lib/library';
import type { MeshComparison } from '../lib/compare';
import type { Rect } from '../lib/klipperConfig';
import type { MeshStats } from '../lib/meshStats';
import { PlusTag, RoleTag } from './RoleTag';

interface Props {
  a: MeshEntry | null;
  b: MeshEntry | null;
  comparison: MeshComparison | null;
  stats: MeshStats | null;
}

const mm = (value: number) => `${value >= 0 ? '+' : ''}${value.toFixed(3)} mm`;
const coord = (x: number, y: number) => `(${x.toFixed(1)}, ${y.toFixed(1)})`;

function MeshLine({ entry }: { entry: MeshEntry | null }) {
  if (!entry) return <span className="note">not chosen</span>;
  return (
    <>
      {entry.profile.name} <span className="note">· {entry.file.name}</span>
    </>
  );
}

export function ComparisonInfo({ a, b, comparison, stats }: Props) {
  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Compare</h2>
      </header>
      <dl className="info">
        <dt>
          <RoleTag role="a" />
        </dt>
        <dd>
          <MeshLine entry={a} />
        </dd>
        <dt>
          <RoleTag role="b" />
        </dt>
        <dd>
          <MeshLine entry={b} />
        </dd>
      </dl>

      {a && b && !comparison && <p className="warning">These meshes don’t overlap, so there is nothing to compare.</p>}

      {comparison && stats && (
        <>
          <h3>Difference (B − A)</h3>
          <dl className="info">
            <dt>Largest rise</dt>
            <dd>
              {mm(stats.max.z)} at {coord(stats.max.x, stats.max.y)}
            </dd>
            <dt>Largest drop</dt>
            <dd>
              {mm(stats.min.z)} at {coord(stats.min.x, stats.min.y)}
            </dd>
            <dt>Mean</dt>
            <dd>{mm(stats.mean)}</dd>
            <dt>Median</dt>
            <dd>{mm(stats.median)}</dd>
            <dt>Compared area</dt>
            <dd>
              {coord(comparison.area.minX, comparison.area.minY)} – {coord(comparison.area.maxX, comparison.area.maxY)}
            </dd>
          </dl>
          {!comparison.sameLayout && (
            <p className="hint">Different mesh layouts: B is interpolated onto A’s grid over the area both cover.</p>
          )}
        </>
      )}
    </section>
  );
}

interface MultiProps {
  entries: MeshEntry[];
  /** Each entry's departure from the average, in the same order */
  deviations: MeshStats[];
  area: Rect | null;
  /** Some meshes don't cover the whole averaged area */
  partial: boolean;
}

const largest = (stats: MeshStats) => (Math.abs(stats.max.z) >= Math.abs(stats.min.z) ? stats.max.z : stats.min.z);

export function MultiComparisonInfo({ entries, deviations, area, partial }: MultiProps) {
  const latest = deviations[entries.length - 1];
  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Average of {entries.length}</h2>
      </header>
      <dl className="info">
        {entries.map((entry, index) => (
          <div key={entry.key} className="info-row">
            <dt>
              <PlusTag latest={index === entries.length - 1} />
            </dt>
            <dd>
              <MeshLine entry={entry} />
              {deviations[index] && <span className="note"> · Δ {mm(largest(deviations[index]))}</span>}
            </dd>
          </div>
        ))}
      </dl>

      {latest && area && (
        <>
          <h3>Newest − average</h3>
          <dl className="info">
            <dt>Largest rise</dt>
            <dd>
              {mm(latest.max.z)} at {coord(latest.max.x, latest.max.y)}
            </dd>
            <dt>Largest drop</dt>
            <dd>
              {mm(latest.min.z)} at {coord(latest.min.x, latest.min.y)}
            </dd>
            <dt>Mean</dt>
            <dd>{mm(latest.mean)}</dd>
            <dt>Median</dt>
            <dd>{mm(latest.median)}</dd>
            <dt>Averaged area</dt>
            <dd>
              {coord(area.minX, area.minY)} – {coord(area.maxX, area.maxY)}
            </dd>
          </dl>
          {partial && <p className="hint">Where only some meshes reach a point, the average uses just those meshes.</p>}
        </>
      )}
    </section>
  );
}
