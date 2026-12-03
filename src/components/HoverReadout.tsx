import { nearestGridPoint, type MeshGrid } from '../lib/interpolate';
import { averageAt, comparisonAt, type MeshComparison } from '../lib/compare';
import type { PointValue } from '../lib/meshStats';
import { PlusTag, RoleTag } from './RoleTag';

function nearestPointZ(grid: MeshGrid, x: number, y: number): number | null {
  const inside = x >= grid.minX && x <= grid.maxX && y >= grid.minY && y <= grid.maxY;
  return inside ? nearestGridPoint(grid, x, y).z : null;
}

const signed = (value: number, digits: number) => `${value >= 0 ? '+' : ''}${value.toFixed(digits)}`;

interface Props {
  hover: PointValue;
  /** The height map on show, if any, whose nearest probe point is read */
  heightSurface: MeshGrid | null;
  comparison: MeshComparison | null;
  /** The average of the + meshes and the newest of them */
  average: MeshGrid | null;
  latest: MeshGrid | null;
}

/** What lies under the pointer: the height, the A/B difference and the average, whichever are shown */
export function HoverReadout({ hover, heightSurface, comparison, average, latest }: Props) {
  const z = heightSurface ? nearestPointZ(heightSurface, hover.x, hover.y) : null;
  const compared = comparison ? comparisonAt(comparison, hover.x, hover.y) : null;
  const averaged = average ? averageAt(average, latest, hover.x, hover.y) : null;
  if (z === null && !compared && !averaged) return null;

  return (
    <div className="readout">
      X {hover.x.toFixed(1)} · Y {hover.y.toFixed(1)}
      {z !== null && (
        <>
          {' · '}
          <strong>Z {z.toFixed(4)} mm</strong>
        </>
      )}
      {compared && (
        <>
          {' · '}
          <RoleTag role="a" /> {compared.a.toFixed(4)}
          {' · '}
          <RoleTag role="b" /> {compared.b.toFixed(4)}
          {' · '}
          <strong>Δ {signed(compared.diff, 4)} mm</strong>
        </>
      )}
      {averaged && (
        <>
          {' · '}
          <strong>Avg {averaged.average.toFixed(4)} mm</strong>
          {averaged.latest !== null && averaged.diff !== null && (
            <>
              {' · '}
              <PlusTag latest /> {averaged.latest.toFixed(4)}
              {' · '}
              <strong>Δ {signed(averaged.diff, 4)} mm</strong>
            </>
          )}
        </>
      )}
    </div>
  );
}
