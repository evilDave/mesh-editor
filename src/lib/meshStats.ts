import { gridX, gridY, type MeshGrid } from './interpolate';

export interface PointValue {
  x: number;
  y: number;
  z: number;
}

export interface MeshStats {
  min: PointValue;
  max: PointValue;
  range: number;
  mean: number;
  median: number;
}

export function computeStats(grid: MeshGrid): MeshStats {
  let min: PointValue = { x: 0, y: 0, z: Infinity };
  let max: PointValue = { x: 0, y: 0, z: -Infinity };
  const all: number[] = [];

  grid.values.forEach((row, j) =>
    row.forEach((z, i) => {
      all.push(z);
      if (z < min.z) min = { x: gridX(grid, i), y: gridY(grid, j), z };
      if (z > max.z) max = { x: gridX(grid, i), y: gridY(grid, j), z };
    }),
  );

  all.sort((a, b) => a - b);
  const mid = Math.floor(all.length / 2);
  const median = all.length % 2 ? all[mid] : (all[mid - 1] + all[mid]) / 2;
  const mean = all.reduce((sum, z) => sum + z, 0) / all.length;

  return { min, max, range: max.z - min.z, mean, median };
}
