export interface ViewOptions {
  view: '3d' | '2d';
  surface: 'mesh' | 'probed';
  showProbePoints: boolean;
  showFlat: boolean;
  /** Δ = 0 plane on the difference graph */
  showEquality: boolean;
  /** home is the mesh's height where the probe sits with the nozzle at the home position */
  flatAt: 'home' | 'zero' | 'mean';
  wireframe: boolean;
  scaleGradient: boolean;
  showMeshBounds: boolean;
  showProbeArea: boolean;
  /** Physical bed edges and a 10 mm grid draped over the main mesh */
  showBedOverlay: boolean;
  zScale: number;
}

export const DEFAULT_VIEW_OPTIONS: ViewOptions = {
  view: '3d',
  surface: 'mesh',
  showProbePoints: true,
  showFlat: true,
  showEquality: true,
  flatAt: 'home',
  wireframe: true,
  scaleGradient: true,
  showMeshBounds: true,
  showProbeArea: true,
  showBedOverlay: true,
  zScale: 150,
};
