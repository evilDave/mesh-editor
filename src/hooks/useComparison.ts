import { useMemo } from 'react';
import type { MeshEntry } from '../lib/library';
import { interpolatedGrid, probedGrid, type MeshGrid } from '../lib/interpolate';
import { computeStats } from '../lib/meshStats';
import { colourRangeFor } from '../lib/colourMap';
import {
  COMPARE_ROLES,
  averageMeshes,
  compareMeshes,
  deviationFrom,
  probedAgainst,
  type CompareRole,
  type RoleKeys,
} from '../lib/compare';
import type { ViewOptions } from '../viewOptions';
import type { AverageMesh, Ghost, MultiGhost } from '../components/MeshScene';

function useMeshGrids(entry: MeshEntry | null, mode: ViewOptions['surface']) {
  const probed = useMemo(() => (entry ? probedGrid(entry.profile) : null), [entry]);
  // Interpolating is the costly part, so it is skipped when the view shows the probed grid as the surface
  const interpolated = useMemo(
    () => (entry && mode === 'mesh' ? interpolatedGrid(entry.profile) : null),
    [entry, mode],
  );
  return { probed, surface: mode === 'mesh' ? interpolated : probed };
}

export function zExtent(grids: (MeshGrid | null | undefined)[]) {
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

interface Selection {
  selectedKey: string | null;
  roles: RoleKeys;
  multi: string[];
  hoveredKey: string | null;
}

/**
 * The grids and stats for what is selected: the shown mesh, the A/B difference, and the average of the + meshes with
 * how far each departs from it. `primary` is the mesh that drives the bed, stats and colour scale.
 */
export function useComparison(
  meshes: MeshEntry[],
  { selectedKey, roles, multi, hoveredKey }: Selection,
  { surface: surfaceMode, scaleGradient }: Pick<ViewOptions, 'surface' | 'scaleGradient'>,
) {
  const entry = useMemo(() => meshes.find((m) => m.key === selectedKey) ?? null, [meshes, selectedKey]);
  const aEntry = useMemo(() => meshes.find((m) => m.key === roles.a) ?? null, [meshes, roles.a]);
  const bEntry = useMemo(() => meshes.find((m) => m.key === roles.b) ?? null, [meshes, roles.b]);
  const roleEntries: Record<CompareRole, MeshEntry | null> = { a: aEntry, b: bEntry };

  const selected = useMeshGrids(entry, surfaceMode);
  const gridsA = useMeshGrids(aEntry, surfaceMode);
  const gridsB = useMeshGrids(bEntry, surfaceMode);

  const multiEntries = useMemo(() => multi.flatMap((key) => meshes.filter((m) => m.key === key)), [meshes, multi]);
  const latestEntry = multiEntries[multiEntries.length - 1] ?? null;
  const gridsLatest = useMeshGrids(latestEntry, surfaceMode);
  const multiGrids = useMemo(
    () =>
      multiEntries.map((m) => {
        const probed = probedGrid(m.profile);
        return { probed, surface: surfaceMode === 'mesh' ? interpolatedGrid(m.profile) : probed };
      }),
    [multiEntries, surfaceMode],
  );
  const multiSurfaces = useMemo(() => multiGrids.map((g) => g.surface), [multiGrids]);
  const averaged = useMemo(() => {
    if (!multiGrids.length) return null;
    const avgProbed = averageMeshes(multiGrids.map((g) => g.probed));
    return { probed: avgProbed, surface: surfaceMode === 'mesh' ? averageMeshes(multiSurfaces) : avgProbed };
  }, [multiGrids, multiSurfaces, surfaceMode]);
  const averageStats = useMemo(() => (averaged ? computeStats(averaged.surface) : null), [averaged]);
  const average: AverageMesh | null = useMemo(
    () =>
      averaged && averageStats
        ? {
            ...averaged,
            colourRange: colourRangeFor(averageStats, scaleGradient),
            zRange: zExtent([averaged.surface]),
          }
        : null,
    [averaged, averageStats, scaleGradient],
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
  const probedStats = useMemo(() => (probed ? computeStats(probed) : null), [probed]);
  const surfaceStats = useMemo(() => (surface ? computeStats(surface) : null), [surface]);
  const colourRange = useMemo(
    () => (surfaceStats ? colourRangeFor(surfaceStats, scaleGradient) : null),
    [surfaceStats, scaleGradient],
  );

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

  return {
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
  };
}
