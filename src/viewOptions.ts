export interface ViewOptions {
  view: '3d' | '2d';
  surface: 'mesh' | 'probed';
  showProbePoints: boolean;
  showFlat: boolean;
  flatAt: 'zero' | 'mean';
  wireframe: boolean;
  scaleGradient: boolean;
  showMeshBounds: boolean;
  showProbeArea: boolean;
  zScale: number;
}

export const DEFAULT_VIEW_OPTIONS: ViewOptions = {
  view: '3d',
  surface: 'mesh',
  showProbePoints: true,
  showFlat: true,
  flatAt: 'zero',
  wireframe: true,
  scaleGradient: true,
  showMeshBounds: true,
  showProbeArea: true,
  zScale: 150,
};
