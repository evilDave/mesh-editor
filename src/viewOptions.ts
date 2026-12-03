export interface ViewOptions {
  view: '3d' | '2d';
  surface: 'mesh' | 'probed';
  showProbePoints: boolean;
  showFlat: boolean;
  /** Δ = 0 plane on the difference graph */
  showEquality: boolean;
  /**
   * reference is the mesh's height at [bed_mesh] zero_reference_position, falling back to home when there is none.
   * home is the mesh's height where the probe sits with the nozzle at the home position.
   */
  flatAt: 'reference' | 'home' | 'zero' | 'mean';
  wireframe: boolean;
  scaleGradient: boolean;
  showMeshBounds: boolean;
  showProbeArea: boolean;
  /** Physical bed edges and a 10 mm grid draped over the main mesh */
  showBedOverlay: boolean;
  /** A loaded test print's first layer, laid over the mesh */
  showTestPrint: boolean;
  zScale: number;
}

export const DEFAULT_VIEW_OPTIONS: ViewOptions = {
  view: '3d',
  surface: 'mesh',
  showProbePoints: true,
  showFlat: true,
  showEquality: true,
  flatAt: 'reference',
  wireframe: true,
  scaleGradient: true,
  showMeshBounds: true,
  showProbeArea: true,
  showBedOverlay: true,
  showTestPrint: true,
  zScale: 150,
};

/** The plane's position as it can be shown: Zero reference becomes Probe at home when the config sets no reference */
export function effectiveFlatAt(flatAt: ViewOptions['flatAt'], hasZeroReference: boolean): ViewOptions['flatAt'] {
  return flatAt === 'reference' && !hasZeroReference ? 'home' : flatAt;
}
