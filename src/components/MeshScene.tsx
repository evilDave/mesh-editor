import { createContext, use, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { gridX, gridY, nearestGridPoint, type MeshGrid } from '../lib/interpolate';
import { colourForValue, type ColourRange } from '../lib/colourMap';
import type { Rect } from '../lib/klipperConfig';
import type { PointValue } from '../lib/meshStats';
import { MULTI_TINT, ROLE_TINT, sampleGrid, type CompareRole, type GridSet, type MeshComparison } from '../lib/compare';
import {
  BRUSH_TINT,
  RIM_DASH_PERIOD_MM,
  RIM_OPACITY,
  SPOT_OPACITY,
  brushExponent,
  brushReaches,
  type BrushSettings,
} from '../lib/brush';
import { MEASURED_OUTLINE, POINT_TINT, type PointMark } from '../lib/editable';
import { BED_OVERLAY_COLOUR, BED_OVERLAY_OPACITY, bedOverlayLines, drapeLine } from '../lib/bedOverlay';
import { PRINT_OPACITY, PRINT_TINT, type PrintRaster } from '../printRaster';
import {
  MIN_TILT_LINE_MM,
  TILT_COLOUR,
  TILT_DIGITS,
  TILT_FINE_FACTOR,
  TILT_RISE_PER_PX,
  draggedLine,
  lineAcross,
  lineLength,
  tiltAt,
  tiltCursor,
  tiltHandle,
  tiltTargetAt,
  type Point,
  type TiltLine,
  type TiltSettings,
  type TiltTarget,
} from '../lib/tilt';
import type { Airbrush, BrushPoint } from '../hooks/useAirbrush';
import type { ViewOptions } from '../viewOptions';
import { PlusTag, RoleTag } from './RoleTag';
import { CameraRig, ViewCube, type ViewChanger } from './ViewCube';

// Bed coordinates are X/Y with Z up, matching the printer
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

export interface Ghost {
  role: CompareRole;
  grid: MeshGrid;
  /** Brightened while its mesh is hovered in the list */
  highlighted?: boolean;
}

export interface MultiGhost {
  key: string;
  grid: MeshGrid;
  latest: boolean;
  highlighted?: boolean;
}

export interface AverageMesh {
  surface: MeshGrid;
  probed: MeshGrid;
  colourRange: ColourRange;
  zRange: { min: number; max: number };
}

export interface SceneBrush {
  settings: BrushSettings;
  pull: boolean;
  airbrush: Airbrush;
}

export interface SceneTilt {
  settings: TiltSettings;
  bed: Rect;
  /** Where the line's ends can go: the bed and the mesh together */
  area: Rect;
  /** The mesh without its tilt, matching the shown surface, which the handle rises from */
  ghost: MeshGrid;
  onLine: (line: TiltLine) => void;
  /** Signed rise at the handle, in mm */
  onRise: (rise: number) => void;
}

export interface SceneProps {
  /** Mesh shown opaque in the height palette; null when only comparison meshes are visible */
  surface: MeshGrid | null;
  probed: MeshGrid | null;
  colourRange: ColourRange | null;
  meshArea: Rect;
  ghosts: Ghost[];
  comparison: MeshComparison | null;
  diffRange: ColourRange | null;
  bed: Rect;
  probeArea: Rect | null;
  flatZ: number;
  /** Where the flat plane's height was taken from, when it is the probe's position with the nozzle at home */
  flatMark?: { x: number; y: number } | null;
  /** Extent of everything plotted against height: the shown mesh and the ghosts */
  zRange: { min: number; max: number };
  diffZRange: { min: number; max: number } | null;
  /** Meshes being averaged, drawn as ghosts with the most recently added one highlighted */
  multiGhosts?: MultiGhost[];
  /** Stacked above the height graph in place of a difference graph */
  average?: AverageMesh | null;
  /** Newest averaged mesh against the average of the others, showing which way it pulls the average */
  pull?: { probed: GridSet; range: ColourRange } | null;
  /** Present when the shown mesh is editable; left button paints instead of orbiting while any of the brush is over the mesh */
  brush?: SceneBrush | null;
  /** Present while adjusting the tilt, in place of the brush */
  tilt?: SceneTilt | null;
  /** An editable mesh is shown on its own, whichever editing step is open */
  editing?: boolean;
  /** The editable mesh as measured, before tilting, extending or hand edits, drawn as a ghost while editing */
  original?: MeshGrid | null;
  /** Measured, added and edited state of the shown mesh's probe points, matching probed */
  pointMarks?: PointMark[][] | null;
  /** Where the shown mesh was actually measured, once points have been added around it */
  measuredArea?: Rect | null;
  /** A test print's first layer, laid over the main mesh and, outside it, over the bed */
  print?: PrintRaster | null;
  options: ViewOptions;
  onHover: (point: PointValue | null) => void;
}

const BED_GAP_MM = 6;
const GHOST_OPACITY = 0.3;
const HIGHLIGHT_OPACITY = 0.5;
const HIGHLIGHT_LIGHTEN = 0.2;
// Pulls a ghost slightly towards the camera, so where it nearly matches the surface under it, such as the fringe of a
// brush stroke, it wins the depth test everywhere instead of pixel by pixel (z-fighting). Where it is clearly below, it
// stays hidden.
const GHOST_POLYGON_OFFSET = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 };
const TAG_LIFT_MM = 6;
const AXIS_TITLE_LIFT_MM = 10;
// Leaves room for the lower axis title between the two stacked graphs
const STACK_GAP_MM = 22;
const EQUALITY_COLOUR = '#7ee787';
// A paler green than the equality plane, so it shows over the white middle of the height palette
const FLAT_PLANE_COLOUR = '#9be8ab';
// Enough to tint the mesh where the plane lies above it, while the mesh still reads through
const FLAT_PLANE_OPACITY = 0.3;
// Marks the probe's position with the nozzle at home, which the plane's height is taken from
const FLAT_MARK_RADIUS_MM = 2.5;

const NO_MOUSE_ACTION = -1 as THREE.MOUSE;
// A narrow field of view from further back keeps the bed's edges close to parallel, near an orthographic view, while
// still showing depth. The start view looks down at about 50° from in front and a little to the left, in bed sizes.
const DEFAULT_FOV = 20;
const DEFAULT_VIEW_OFFSET = [-0.8, -2.8, 3.3];

// drei's <Html> chooses the element to attach each label to when it first renders. Left to itself it starts with one
// element and moves to another in the same render, which leaves two React roots on one label: the label's content can
// be wiped and React throws when the scene unmounts (pmndrs/drei#2867). Giving every label the same fixed container
// avoids that.
const LabelLayerContext = createContext<React.RefObject<HTMLDivElement | null> | null>(null);

function SceneHtml(props: React.ComponentProps<typeof Html>) {
  const layer = use(LabelLayerContext);
  return <Html {...props} portal={(layer ?? undefined) as React.ComponentProps<typeof Html>['portal']} />;
}

/**
 * Builds a three.js object during render and disposes it once it is replaced or the component unmounts. R3F only
 * disposes objects it created from JSX, not ones passed in as props, so these are ours to dispose.
 *
 * Disposing in an effect cleanup is not enough on its own: React may run an effect's cleanup and then the same effect
 * again with the same value, as StrictMode does in development (https://react.dev/reference/react/StrictMode), and
 * the object would then be rendered after it was disposed (https://github.com/facebook/react/issues/34259). React's
 * rule is that setup, cleanup, setup must behave like a single setup
 * (https://react.dev/learn/synchronizing-with-effects#how-to-handle-the-effect-firing-twice-in-development), so when
 * the effect runs again for an object that was disposed, it builds a new one. R3F may draw one frame with the
 * disposed object before the new one replaces it, which three.js handles by uploading it again.
 */
function useDisposable<T extends { dispose: () => void }>(factory: () => T, deps: unknown[]): T {
  const [generation, setGeneration] = useState(0);
  const disposedRef = useRef<T | null>(null);
  // The dependency list comes from the caller, where exhaustive-deps checks it (see additionalHooks in eslint.config.js)
  // eslint-disable-next-line react-hooks/use-memo, react-hooks/exhaustive-deps
  const value = useMemo(factory, [...deps, generation]);
  useEffect(() => {
    if (disposedRef.current === value) {
      // Only reached when React re-runs the effect for an object it has disposed, so this can't loop
      setGeneration((g) => g + 1);
      return;
    }
    return () => {
      value.dispose();
      disposedRef.current = value;
    };
  }, [value]);
  return value;
}

// Weight is worked out per fragment so the spot stays round however coarse the mesh is
function createSpotMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCentre: { value: new THREE.Vector2() },
      uRadius: { value: 1 },
      uExponent: { value: 1 },
      uColour: { value: new THREE.Color() },
      uVisible: { value: 0 },
    },
    vertexShader: `
      varying vec2 vBed;
      void main() {
        vBed = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec2 uCentre;
      uniform float uRadius;
      uniform float uExponent;
      uniform vec3 uColour;
      uniform float uVisible;
      varying vec2 vBed;
      void main() {
        if (uVisible <= 0.0) discard;
        vec2 offset = vBed - uCentre;
        float reach = length(offset) / uRadius;
        float weight = reach < 1.0 ? 1.0 - smoothstep(0.0, 1.0, pow(reach, uExponent)) : 0.0;
        // The rim stays about 1.5 px wide at any zoom, sitting just inside the edge, with a whole number of dashes
        float pixel = fwidth(reach);
        float rim = 1.0 - smoothstep(0.5, 1.0, abs(reach - (1.0 - pixel)) / pixel);
        float dashes = max(8.0, floor(6.2831853 * uRadius / ${RIM_DASH_PERIOD_MM.toFixed(1)}));
        float dash = step(fract((atan(offset.y, offset.x) / 6.2831853 + 0.5) * dashes), 0.5);
        float alpha = max(weight * ${SPOT_OPACITY.toFixed(3)}, rim * dash * ${RIM_OPACITY.toFixed(3)});
        if (alpha <= 0.0) discard;
        gl_FragColor = vec4(uColour, alpha);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
}

/** Two triangles per cell, split along the diagonal from the cell's min corner, matching surfaceZ in bedOverlay.ts */
function surfaceIndices({ xCount, yCount }: MeshGrid): number[] {
  const indices: number[] = [];
  for (let j = 0; j < yCount - 1; j++) {
    for (let i = 0; i < xCount - 1; i++) {
      const a = j * xCount + i;
      const b = a + 1;
      const c = a + xCount;
      const d = c + 1;
      indices.push(a, b, d, a, d, c);
    }
  }
  return indices;
}

/** Without a tint the surface is coloured by height; with one it is drawn as a translucent ghost that ignores the pointer */
function Surface({
  grid,
  zScale,
  colourRange,
  wireframe,
  onHover,
  tint,
  highlighted = false,
  meshRef,
  spot,
}: {
  grid: MeshGrid;
  zScale: number;
  colourRange?: ColourRange;
  wireframe: boolean;
  onHover?: SceneProps['onHover'];
  tint?: string;
  highlighted?: boolean;
  meshRef?: React.Ref<THREE.Mesh>;
  /** Brush spot drawn over the surface while editing */
  spot?: THREE.ShaderMaterial | null;
}) {
  const geometry = useDisposable(() => {
    const { xCount, yCount } = grid;
    const positions = new Float32Array(xCount * yCount * 3);
    const colours = new Float32Array(xCount * yCount * 3);
    const colour = new THREE.Color();
    for (let j = 0; j < yCount; j++) {
      for (let i = 0; i < xCount; i++) {
        const k = (j * xCount + i) * 3;
        const z = grid.values[j][i];
        positions.set([gridX(grid, i), gridY(grid, j), z * zScale], k);
        if (colourRange) {
          colour.setRGB(...colourForValue(z, colourRange), THREE.SRGBColorSpace);
          colours.set([colour.r, colour.g, colour.b], k);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    g.setIndex(surfaceIndices(grid));
    g.computeVertexNormals();
    return g;
  }, [grid, zScale, colourRange]);

  const gridLines = useDisposable(() => {
    const { xCount, yCount } = grid;
    const lift = 0.05;
    const points: number[] = [];
    const vertex = (i: number, j: number) => [gridX(grid, i), gridY(grid, j), grid.values[j][i] * zScale + lift];
    for (let j = 0; j < yCount; j++) {
      for (let i = 0; i < xCount - 1; i++) points.push(...vertex(i, j), ...vertex(i + 1, j));
    }
    for (let i = 0; i < xCount; i++) {
      for (let j = 0; j < yCount - 1; j++) points.push(...vertex(i, j), ...vertex(i, j + 1));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return g;
  }, [grid, zScale]);

  const handleMove = (event: ThreeEvent<PointerEvent>) => {
    event.stopPropagation();
    const nearest = nearestGridPoint(grid, event.point.x, event.point.y);
    onHover?.({ x: nearest.x, y: nearest.y, z: nearest.z });
  };

  const shownTint = useMemo(
    () => (tint && highlighted ? `#${new THREE.Color(tint).offsetHSL(0, 0, HIGHLIGHT_LIGHTEN).getHexString()}` : tint),
    [tint, highlighted],
  );

  if (tint) {
    return (
      <group>
        <mesh geometry={geometry} renderOrder={1}>
          <meshLambertMaterial
            color={shownTint}
            transparent
            opacity={highlighted ? HIGHLIGHT_OPACITY : GHOST_OPACITY}
            side={THREE.DoubleSide}
            depthWrite={false}
            {...GHOST_POLYGON_OFFSET}
          />
        </mesh>
        {wireframe && (
          <lineSegments geometry={gridLines} renderOrder={1}>
            <lineBasicMaterial color={shownTint} transparent opacity={highlighted ? 0.7 : 0.45} depthWrite={false} />
          </lineSegments>
        )}
      </group>
    );
  }

  return (
    <group>
      <mesh ref={meshRef} geometry={geometry} onPointerMove={handleMove} onPointerOut={() => onHover?.(null)}>
        <meshLambertMaterial vertexColors side={THREE.DoubleSide} />
      </mesh>
      {spot && <mesh geometry={geometry} material={spot} renderOrder={3} raycast={() => null} />}
      {wireframe && (
        <lineSegments geometry={gridLines}>
          <lineBasicMaterial color="#000000" transparent opacity={0.35} />
        </lineSegments>
      )}
    </group>
  );
}

const PLANE_REFINEMENTS = 3;

/** Finds the bed point under the pointer; off the surface, the ray meets a level plane at the height of the nearest part of the mesh */
function bedLocator(canvas: HTMLCanvasElement, camera: THREE.Camera) {
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const target = new THREE.Vector3();
  return (
    clientX: number,
    clientY: number,
    surface: THREE.Mesh | null,
    grid: MeshGrid,
    zScale: number,
    shift: number,
  ): BrushPoint | null => {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hit = surface ? raycaster.intersectObject(surface, false)[0] : undefined;
    if (hit) return { x: hit.point.x, y: hit.point.y };
    let z = shift;
    for (let i = 0; i < PLANE_REFINEMENTS; i++) {
      plane.constant = -z;
      if (!raycaster.ray.intersectPlane(plane, target)) return null;
      z = sampleGrid(grid, target.x, target.y) * zScale + shift;
    }
    return { x: target.x, y: target.y };
  };
}

/**
 * Follows the pointer over the whole canvas rather than just the surface, so the brush engages with only its edge over
 * the mesh, and a held stroke keeps tracking off the mesh and outside the canvas until the button is released
 */
function BrushController({
  grid,
  zScale,
  heightShift,
  brush,
  spot,
  surfaceRef,
  onEngagedChange,
}: {
  grid: MeshGrid;
  zScale: number;
  heightShift: number;
  brush: SceneBrush;
  spot: THREE.ShaderMaterial;
  surfaceRef: React.RefObject<THREE.Mesh | null>;
  onEngagedChange: (engaged: boolean) => void;
}) {
  const { camera, gl } = useThree();
  const latestRef = useRef({ grid, zScale, heightShift, brush, onEngagedChange });
  useEffect(() => {
    latestRef.current = { grid, zScale, heightShift, brush, onEngagedChange };
  });

  useEffect(() => {
    const canvas = gl.domElement;
    const locator = bedLocator(canvas, camera);
    let engaged = false;

    const locate = (clientX: number, clientY: number): BrushPoint | null => {
      const { grid: area, zScale: scale, heightShift: shift } = latestRef.current;
      return locator(clientX, clientY, surfaceRef.current, area, scale, shift);
    };

    /** Returns whether the brush reaches the mesh, which is what allows a stroke to start */
    const show = (point: BrushPoint | null, overCanvas: boolean) => {
      const { grid: area, brush: current } = latestRef.current;
      const reaches = Boolean(point && overCanvas && brushReaches(point.x, point.y, area, current.settings));
      const next = reaches || current.airbrush.active();
      if (point) (spot.uniforms.uCentre.value as THREE.Vector2).set(point.x, point.y);
      spot.uniforms.uVisible.value = point && next ? 1 : 0;
      current.airbrush.hover(point);
      if (next !== engaged) {
        engaged = next;
        latestRef.current.onEngagedChange(next);
      }
      return reaches;
    };

    const track = (event: PointerEvent) => {
      const over = event.target === canvas;
      show(over || latestRef.current.brush.airbrush.active() ? locate(event.clientX, event.clientY) : null, over);
    };

    // The orbit controls listen further up the tree, so stopping the press here keeps a stroke from moving the camera
    const press = (event: PointerEvent) => {
      if (event.button !== 0 && event.button !== 2) return;
      if (!show(locate(event.clientX, event.clientY), true)) return;
      event.stopPropagation();
      event.preventDefault();
      latestRef.current.brush.airbrush.press(event.button === 2, event.ctrlKey || event.metaKey);
    };

    // The airbrush ends the stroke in its own pointerup handler, so re-check once that has run
    let recheck: ReturnType<typeof setTimeout> | undefined;
    const release = (event: PointerEvent) => {
      clearTimeout(recheck);
      recheck = setTimeout(() => track(event), 0);
    };

    const leave = () => {
      if (!latestRef.current.brush.airbrush.active()) show(null, false);
    };

    window.addEventListener('pointermove', track);
    window.addEventListener('pointerup', release);
    canvas.addEventListener('pointerdown', press);
    canvas.addEventListener('pointerleave', leave);
    return () => {
      window.removeEventListener('pointermove', track);
      window.removeEventListener('pointerup', release);
      canvas.removeEventListener('pointerdown', press);
      canvas.removeEventListener('pointerleave', leave);
      clearTimeout(recheck);
      spot.uniforms.uVisible.value = 0;
      latestRef.current.brush.airbrush.hover(null);
      latestRef.current.onEngagedChange(false);
    };
  }, [camera, gl, spot, surfaceRef]);

  return null;
}

// Keeps the tilt line just clear of the surface it follows
const TILT_LIFT_MM = 0.3;
const TILT_SAMPLE_MM = 2;
const TILT_ARROW_MM = 8;
const TILT_END_RADIUS_MM = 3;
const TILT_RENDER_ORDER = 6;
// Below this the handle barely moves on screen, as when looking straight down, so it is dragged at a fixed rate instead
const MIN_HANDLE_PX_PER_MM = 100;

/** Follows the surface along the line, holding the nearest edge's height beyond the mesh */
function tiltPath(grid: MeshGrid, line: TiltLine, zScale: number): [number, number, number][] {
  const steps = Math.max(1, Math.ceil(lineLength(line) / TILT_SAMPLE_MM));
  return Array.from({ length: steps + 1 }, (_, k) => {
    const x = line.x0 + ((line.x1 - line.x0) * k) / steps;
    const y = line.y0 + ((line.y1 - line.y0) * k) / steps;
    return [x, y, sampleGrid(grid, x, y) * zScale + TILT_LIFT_MM];
  });
}

/** The handle stands at the bed's far edge, rising from the untilted mesh by the tilt there */
function tiltLever(tilt: SceneTilt) {
  const handle = tiltHandle(tilt.settings.line, tilt.bed);
  if (!handle) return null;
  const base = sampleGrid(tilt.ghost, handle.x, handle.y);
  return { x: handle.x, y: handle.y, base, rise: tiltAt(tilt.settings, handle.x, handle.y) };
}

/** Drawn over everything so the line and handles stay reachable wherever the mesh would hide them */
function TiltOverlay({ tilt, grid, zScale }: { tilt: SceneTilt; grid: MeshGrid; zScale: number }) {
  const { line } = tilt.settings;
  const shape = useMemo(() => {
    const across = lineAcross(line, tilt.area);
    const path = tiltPath(grid, line, zScale);
    const end = path[path.length - 1];
    const angle = Math.atan2(line.y1 - line.y0, line.x1 - line.x0);
    const wing = (turn: number): [number, number, number] => [
      end[0] - TILT_ARROW_MM * Math.cos(angle + turn),
      end[1] - TILT_ARROW_MM * Math.sin(angle + turn),
      end[2],
    ];
    return {
      across: across && tiltPath(grid, across, zScale),
      path,
      arrow: [wing(0.45), end, wing(-0.45)],
      start: path[0],
      end,
    };
  }, [line, tilt.area, grid, zScale]);
  const lever = tiltLever(tilt);
  // A label mounted before the canvas connects its events is moved to a new root and loses its contents
  const connected = useThree((state) => Boolean(state.events.connected));

  return (
    <group>
      {shape.across && (
        <Line
          points={shape.across}
          color={TILT_COLOUR}
          lineWidth={1.5}
          dashed
          dashSize={4}
          gapSize={3}
          transparent
          opacity={0.8}
          depthTest={false}
          renderOrder={TILT_RENDER_ORDER}
        />
      )}
      <Line points={shape.path} color={TILT_COLOUR} lineWidth={3} depthTest={false} renderOrder={TILT_RENDER_ORDER} />
      <Line points={shape.arrow} color={TILT_COLOUR} lineWidth={3} depthTest={false} renderOrder={TILT_RENDER_ORDER} />
      <mesh position={shape.start} renderOrder={TILT_RENDER_ORDER + 1}>
        <sphereGeometry args={[TILT_END_RADIUS_MM, 16, 12]} />
        <meshBasicMaterial color="#ffffff" depthTest={false} />
      </mesh>
      <mesh position={shape.end} renderOrder={TILT_RENDER_ORDER + 1}>
        <sphereGeometry args={[TILT_END_RADIUS_MM, 16, 12]} />
        <meshBasicMaterial color={TILT_COLOUR} depthTest={false} />
      </mesh>
      {lever && (
        <>
          <Line
            points={[
              [lever.x, lever.y, lever.base * zScale],
              [lever.x, lever.y, (lever.base + lever.rise) * zScale],
            ]}
            color={TILT_COLOUR}
            lineWidth={2}
            depthTest={false}
            renderOrder={TILT_RENDER_ORDER}
          />
          <mesh position={[lever.x, lever.y, lever.base * zScale]} renderOrder={TILT_RENDER_ORDER + 1}>
            <sphereGeometry args={[1.4, 12, 8]} />
            <meshBasicMaterial color={POINT_TINT.ghost} depthTest={false} />
          </mesh>
          <mesh position={[lever.x, lever.y, (lever.base + lever.rise) * zScale]} renderOrder={TILT_RENDER_ORDER + 1}>
            <boxGeometry args={[4, 4, 4]} />
            <meshBasicMaterial color={TILT_COLOUR} depthTest={false} />
          </mesh>
          {connected && (
            <SceneHtml
              position={[lever.x, lever.y, (lever.base + lever.rise) * zScale + TAG_LIFT_MM]}
              center
              zIndexRange={[10, 0]}
              style={{ pointerEvents: 'none' }}
            >
              <div className="scene-label tilt-label">
                {lever.rise >= 0 ? '+' : ''}
                {lever.rise.toFixed(TILT_DIGITS.mm)} mm
              </div>
            </SceneHtml>
          )}
        </>
      )}
    </group>
  );
}

/** Drags the line's ends, the line itself or the handle; Shift-dragging anywhere else draws a new line, and plain dragging orbits */
function TiltController({
  tilt,
  grid,
  zScale,
  heightShift,
  surfaceRef,
  onDraggingChange,
  onCursorChange,
}: {
  tilt: SceneTilt;
  grid: MeshGrid;
  zScale: number;
  heightShift: number;
  surfaceRef: React.RefObject<THREE.Mesh | null>;
  onDraggingChange: (dragging: boolean) => void;
  onCursorChange: (cursor: string | undefined) => void;
}) {
  const { camera, gl } = useThree();
  const latestRef = useRef({ tilt, grid, zScale, heightShift, onDraggingChange, onCursorChange });
  useEffect(() => {
    latestRef.current = { tilt, grid, zScale, heightShift, onDraggingChange, onCursorChange };
  });

  useEffect(() => {
    const canvas = gl.domElement;
    const locator = bedLocator(canvas, camera);
    const projected = new THREE.Vector3();
    let drag: {
      target: TiltTarget | 'draw';
      from: Point;
      line: TiltLine;
      rise: number;
      clientY: number;
      mmPerPx: number;
    } | null = null;

    const locate = (event: PointerEvent) => {
      const { grid: area, zScale: scale, heightShift: shift } = latestRef.current;
      return locator(event.clientX, event.clientY, surfaceRef.current, area, scale, shift);
    };
    const toScreen = (x: number, y: number, z: number, rect: DOMRect): Point => {
      projected.set(x, y, z).project(camera);
      return { x: ((projected.x + 1) / 2) * rect.width, y: ((1 - projected.y) / 2) * rect.height };
    };
    // Where TiltOverlay draws each part, in canvas pixels
    const parts = (rect: DOMRect) => {
      const { tilt: current, grid: area, zScale: scale, heightShift: shift } = latestRef.current;
      const { line } = current.settings;
      const onSurface = (x: number, y: number) =>
        toScreen(x, y, sampleGrid(area, x, y) * scale + shift + TILT_LIFT_MM, rect);
      const lever = tiltLever(current);
      const top = lever && toScreen(lever.x, lever.y, (lever.base + lever.rise) * scale + shift, rect);
      const above = lever && toScreen(lever.x, lever.y, (lever.base + lever.rise + 0.1) * scale + shift, rect);
      const pxPerMm = top && above ? (top.y - above.y) / 0.1 : 0;
      return {
        start: onSurface(line.x0, line.y0),
        end: onSurface(line.x1, line.y1),
        handle: top,
        rise: lever?.rise ?? 0,
        mmPerPx: pxPerMm >= MIN_HANDLE_PX_PER_MM ? 1 / pxPerMm : TILT_RISE_PER_PX,
      };
    };
    const targetAt = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const at = parts(rect);
      return {
        at,
        target: tiltTargetAt(
          { x: event.clientX - rect.left, y: event.clientY - rect.top },
          at.start,
          at.end,
          at.handle,
        ),
      };
    };

    // The orbit controls listen further up the tree, so stopping the press here keeps a drag from moving the camera
    const press = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const { at, target } = targetAt(event);
      const from = locate(event);
      if (!target && !event.shiftKey) return;
      if (!from && target !== 'handle') return;
      event.stopPropagation();
      event.preventDefault();
      drag = {
        target: target ?? 'draw',
        from: from ?? { x: 0, y: 0 },
        line: latestRef.current.tilt.settings.line,
        rise: at.rise,
        clientY: event.clientY,
        mmPerPx: at.mmPerPx,
      };
      latestRef.current.onDraggingChange(true);
      latestRef.current.onCursorChange(tiltCursor(target, true, true));
    };

    const move = (event: PointerEvent) => {
      const current = latestRef.current.tilt;
      if (!drag) {
        if (event.target === canvas)
          latestRef.current.onCursorChange(tiltCursor(targetAt(event).target, false, event.shiftKey));
        return;
      }
      if (drag.target === 'handle') {
        drag.rise += (drag.clientY - event.clientY) * drag.mmPerPx * (event.shiftKey ? TILT_FINE_FACTOR : 1);
        drag.clientY = event.clientY;
        current.onRise(drag.rise);
        return;
      }
      const point = locate(event);
      if (!point) return;
      const line = draggedLine(drag.target, drag.line, drag.from, point, current.area);
      if (lineLength(line) >= MIN_TILT_LINE_MM) current.onLine(line);
    };

    const release = () => {
      if (!drag) return;
      drag = null;
      latestRef.current.onDraggingChange(false);
      latestRef.current.onCursorChange(undefined);
    };

    canvas.addEventListener('pointerdown', press);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', release);
    window.addEventListener('blur', release);
    return () => {
      canvas.removeEventListener('pointerdown', press);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('blur', release);
      latestRef.current.onDraggingChange(false);
      latestRef.current.onCursorChange(undefined);
    };
  }, [camera, gl, surfaceRef]);

  return null;
}

/** Vertical links from A to B at each of A's probe points, coloured by the signed difference */
function DiffLinks({ probed, zScale, range }: { probed: GridSet; zScale: number; range: ColourRange }) {
  const { points, colours } = useMemo(() => {
    const points: [number, number, number][] = [];
    const colours: THREE.Color[] = [];
    for (let j = 0; j < probed.diff.yCount; j++) {
      for (let i = 0; i < probed.diff.xCount; i++) {
        const x = gridX(probed.diff, i);
        const y = gridY(probed.diff, j);
        points.push([x, y, probed.a.values[j][i] * zScale], [x, y, probed.b.values[j][i] * zScale]);
        const colour = new THREE.Color().setRGB(
          ...colourForValue(probed.diff.values[j][i], range),
          THREE.SRGBColorSpace,
        );
        colours.push(colour, colour);
      }
    }
    return { points, colours };
  }, [probed, zScale, range]);

  return <Line points={points} vertexColors={colours} segments lineWidth={2.5} />;
}

function GhostTag({ ghost, zScale }: { ghost: Ghost; zScale: number }) {
  const { grid, role } = ghost;
  // Front corners stay visible below a stacked difference graph; A left and B right so the tags never collide
  const column = role === 'a' ? 0 : grid.xCount - 1;
  const z = grid.values[0][column] * zScale + TAG_LIFT_MM;
  return (
    <SceneHtml
      position={[gridX(grid, column), grid.minY, z]}
      center
      zIndexRange={[10, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <RoleTag role={role} />
    </SceneHtml>
  );
}

function LatestTag({ grid, zScale }: { grid: MeshGrid; zScale: number }) {
  return (
    <SceneHtml
      position={[grid.minX, grid.minY, grid.values[0][0] * zScale + TAG_LIFT_MM]}
      center
      zIndexRange={[10, 0]}
      style={{ pointerEvents: 'none' }}
    >
      <PlusTag latest />
    </SceneHtml>
  );
}

const GHOST_POINT_OPACITY = 0.55;

/** Measured points are spheres and added points diamonds, each tinted when edited, with a grey ghost where it started */
function ProbePoints({ grid, zScale, marks = null }: { grid: MeshGrid; zScale: number; marks?: PointMark[][] | null }) {
  const measuredRef = useRef<THREE.InstancedMesh>(null);
  const addedRef = useRef<THREE.InstancedMesh>(null);
  const measuredGhostRef = useRef<THREE.InstancedMesh>(null);
  const addedGhostRef = useRef<THREE.InstancedMesh>(null);
  const count = grid.xCount * grid.yCount;
  const addedCount = useMemo(() => {
    let n = 0;
    for (let j = 0; j < grid.yCount; j++) for (let i = 0; i < grid.xCount; i++) if (marks?.[j]?.[i]?.added) n++;
    return n;
  }, [grid, marks]);
  const measuredCount = count - addedCount;
  const stems = useMemo(() => {
    const points: [number, number, number][] = [];
    for (let j = 0; j < grid.yCount; j++) {
      for (let i = 0; i < grid.xCount; i++) {
        const mark = marks?.[j]?.[i];
        if (!mark?.edited) continue;
        const [x, y] = [gridX(grid, i), gridY(grid, j)];
        points.push([x, y, mark.original * zScale], [x, y, grid.values[j][i] * zScale]);
      }
    }
    return points;
  }, [grid, zScale, marks]);

  useLayoutEffect(() => {
    const matrix = new THREE.Matrix4();
    const colour = new THREE.Color();
    const next = { measured: 0, added: 0 };
    const ghosts = { measured: 0, added: 0 };
    for (let j = 0; j < grid.yCount; j++) {
      for (let i = 0; i < grid.xCount; i++) {
        const mark = marks?.[j]?.[i];
        const kind = mark?.added ? 'added' : 'measured';
        const mesh = (kind === 'added' ? addedRef : measuredRef).current;
        const index = next[kind]++;
        if (mark?.edited) {
          const ghost = (kind === 'added' ? addedGhostRef : measuredGhostRef).current;
          matrix.makeTranslation(gridX(grid, i), gridY(grid, j), mark.original * zScale);
          ghost?.setMatrixAt(ghosts[kind]++, matrix);
        }
        if (!mesh) continue;
        matrix.makeTranslation(gridX(grid, i), gridY(grid, j), grid.values[j][i] * zScale);
        mesh.setMatrixAt(index, matrix);
        mesh.setColorAt(index, colour.set(mark?.edited ? POINT_TINT.edited : POINT_TINT.unedited));
      }
    }
    for (const mesh of [measuredRef.current, addedRef.current]) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    for (const [mesh, used] of [
      [measuredGhostRef.current, ghosts.measured],
      [addedGhostRef.current, ghosts.added],
    ] as const) {
      if (!mesh) continue;
      mesh.count = used;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }, [grid, zScale, marks, measuredCount, addedCount]);

  return (
    <group>
      {measuredCount > 0 && (
        <instancedMesh key={`measured-${measuredCount}`} ref={measuredRef} args={[undefined, undefined, measuredCount]}>
          <sphereGeometry args={[1.1, 12, 8]} />
          <meshBasicMaterial color="#ffffff" />
        </instancedMesh>
      )}
      {addedCount > 0 && (
        <instancedMesh key={`added-${addedCount}`} ref={addedRef} args={[undefined, undefined, addedCount]}>
          <octahedronGeometry args={[1.7]} />
          <meshBasicMaterial color="#ffffff" />
        </instancedMesh>
      )}
      {/* Ghosts show through the surface so a point pulled up still shows where it started; culling is off because
          the number of ghosts changes as points are edited, which would leave a stale bounding sphere */}
      {measuredCount > 0 && (
        <instancedMesh
          key={`measured-ghost-${measuredCount}`}
          ref={measuredGhostRef}
          args={[undefined, undefined, measuredCount]}
          frustumCulled={false}
          renderOrder={5}
        >
          <sphereGeometry args={[1.1, 12, 8]} />
          <meshBasicMaterial
            color={POINT_TINT.ghost}
            transparent
            opacity={GHOST_POINT_OPACITY}
            depthTest={false}
            depthWrite={false}
          />
        </instancedMesh>
      )}
      {addedCount > 0 && (
        <instancedMesh
          key={`added-ghost-${addedCount}`}
          ref={addedGhostRef}
          args={[undefined, undefined, addedCount]}
          frustumCulled={false}
          renderOrder={5}
        >
          <octahedronGeometry args={[1.7]} />
          <meshBasicMaterial
            color={POINT_TINT.ghost}
            transparent
            opacity={GHOST_POINT_OPACITY}
            depthTest={false}
            depthWrite={false}
          />
        </instancedMesh>
      )}
      {stems.length > 0 && (
        <Line
          points={stems}
          segments
          color={POINT_TINT.ghost}
          lineWidth={1}
          transparent
          opacity={GHOST_POINT_OPACITY}
          depthTest={false}
          renderOrder={5}
        />
      )}
    </group>
  );
}

// Just above the surface so the lines win the depth test without visibly floating
const BED_OVERLAY_LIFT_MM = 0.1;

/** Physical bed edges and grid draped over a surface, so the bed's position reads directly on the mesh */
function BedOverlay({ grid, bed, zScale }: { grid: MeshGrid; bed: Rect; zScale: number }) {
  const { lines, edges } = useMemo(() => {
    const lines: [number, number, number][] = [];
    const edges: [number, number, number][] = [];
    for (const line of bedOverlayLines(bed, grid)) {
      const path = drapeLine(grid, line).map(([x, y, z]): [number, number, number] => [
        x,
        y,
        z * zScale + BED_OVERLAY_LIFT_MM,
      ]);
      const target = line.edge ? edges : lines;
      for (let k = 1; k < path.length; k++) target.push(path[k - 1], path[k]);
    }
    return { lines, edges };
  }, [grid, bed, zScale]);

  return (
    <group>
      {lines.length > 0 && (
        <Line
          points={lines}
          segments
          color={BED_OVERLAY_COLOUR}
          lineWidth={1}
          transparent
          opacity={BED_OVERLAY_OPACITY.grid}
        />
      )}
      {edges.length > 0 && (
        <Line
          points={edges}
          segments
          color={BED_OVERLAY_COLOUR}
          lineWidth={2.5}
          transparent
          opacity={BED_OVERLAY_OPACITY.edge}
        />
      )}
    </group>
  );
}

// Like the brush spot, the print is looked up per fragment from bed X/Y, so it lies exactly on whatever it is drawn on.
// The bed X/Y is taken after the mesh is placed, since the bed plane is a centred plane moved into position.
function createPrintMaterial(
  raster: PrintRaster,
  texture: THREE.Texture,
  colour: string,
  opacity: number,
  hole: Rect | null = null,
) {
  const { rect } = raster;
  return new THREE.ShaderMaterial({
    uniforms: {
      uMask: { value: texture },
      uRect: { value: new THREE.Vector4(rect.minX, rect.minY, rect.maxX - rect.minX, rect.maxY - rect.minY) },
      uColour: { value: new THREE.Color(colour) },
      uOpacity: { value: opacity },
      // Left out of the print, as minX, minY, maxX, maxY; an empty rectangle when there is none
      uHole: {
        value: hole ? new THREE.Vector4(hole.minX, hole.minY, hole.maxX, hole.maxY) : new THREE.Vector4(0, 0, -1, -1),
      },
    },
    vertexShader: `
      varying vec2 vBed;
      void main() {
        vBed = (modelMatrix * vec4(position, 1.0)).xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D uMask;
      uniform vec4 uRect;
      uniform vec3 uColour;
      uniform float uOpacity;
      uniform vec4 uHole;
      varying vec2 vBed;
      void main() {
        if (all(greaterThanEqual(vBed, uHole.xy)) && all(lessThanEqual(vBed, uHole.zw))) discard;
        vec2 uv = (vBed - uRect.xy) / uRect.zw;
        if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
        float alpha = texture2D(uMask, uv).a * uOpacity;
        if (alpha <= 0.004) discard;
        gl_FragColor = vec4(uColour, alpha);
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
}

/** Lifts the bed's copy of the print just clear of the bed's grid lines */
const PRINT_BED_LIFT_MM = 0.1;

/**
 * A test print laid over a surface, and over the bed where it reaches past the surface. The bed's copy leaves out the
 * surface's area, since at a large Z scale the bed lies far enough below the surface for both copies to show.
 */
function PrintOverlay({
  raster,
  grid,
  gridShift,
  bedZ,
  zScale,
}: {
  raster: PrintRaster;
  grid: MeshGrid | null;
  gridShift: number;
  bedZ: number;
  zScale: number;
}) {
  const gl = useThree((state) => state.gl);
  const texture = useDisposable(() => {
    const t = new THREE.CanvasTexture(raster.canvas);
    t.anisotropy = gl.capabilities.getMaxAnisotropy();
    return t;
  }, [raster, gl]);
  const onMesh = useDisposable(
    () => createPrintMaterial(raster, texture, PRINT_TINT.mesh, PRINT_OPACITY.mesh),
    [raster, texture],
  );
  const onBed = useDisposable(
    () => createPrintMaterial(raster, texture, PRINT_TINT.bed, PRINT_OPACITY.bed, grid),
    [raster, texture, grid],
  );
  const geometry = useDisposable(() => {
    const g = new THREE.BufferGeometry();
    if (!grid) return g;
    const positions = new Float32Array(grid.xCount * grid.yCount * 3);
    for (let j = 0; j < grid.yCount; j++) {
      for (let i = 0; i < grid.xCount; i++) {
        positions.set([gridX(grid, i), gridY(grid, j), grid.values[j][i] * zScale], (j * grid.xCount + i) * 3);
      }
    }
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setIndex(surfaceIndices(grid));
    return g;
  }, [grid, zScale]);
  const { rect } = raster;

  return (
    <group>
      {grid && (
        <mesh geometry={geometry} material={onMesh} position={[0, 0, gridShift]} renderOrder={2} raycast={() => null} />
      )}
      <mesh
        position={[(rect.minX + rect.maxX) / 2, (rect.minY + rect.maxY) / 2, bedZ + PRINT_BED_LIFT_MM]}
        material={onBed}
        renderOrder={2}
        raycast={() => null}
      >
        <planeGeometry args={[rect.maxX - rect.minX, rect.maxY - rect.minY]} />
      </mesh>
    </group>
  );
}

function rectOutline(rect: Rect, z: number): [number, number, number][] {
  return [
    [rect.minX, rect.minY, z],
    [rect.maxX, rect.minY, z],
    [rect.maxX, rect.maxY, z],
    [rect.minX, rect.maxY, z],
    [rect.minX, rect.minY, z],
  ];
}

function niceTicks(min: number, max: number, step: number): number[] {
  const ticks: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) ticks.push(v);
  return ticks;
}

function Bed({ bed, z }: { bed: Rect; z: number }) {
  const width = bed.maxX - bed.minX;
  const depth = bed.maxY - bed.minY;

  const gridLines = useDisposable(() => {
    const points: number[] = [];
    for (const x of niceTicks(bed.minX, bed.maxX, 10)) points.push(x, bed.minY, z + 0.02, x, bed.maxY, z + 0.02);
    for (const y of niceTicks(bed.minY, bed.maxY, 10)) points.push(bed.minX, y, z + 0.02, bed.maxX, y, z + 0.02);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    return g;
  }, [bed, z]);

  return (
    <group>
      <mesh position={[bed.minX + width / 2, bed.minY + depth / 2, z]}>
        <planeGeometry args={[width, depth]} />
        <meshLambertMaterial color="#2b2f36" />
      </mesh>
      <lineSegments geometry={gridLines}>
        <lineBasicMaterial color="#454b55" />
      </lineSegments>
      <Line points={rectOutline(bed, z + 0.05)} color="#8a919c" lineWidth={1.5} />
    </group>
  );
}

function Label({
  position,
  children,
  className = '',
}: {
  position: [number, number, number];
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <SceneHtml position={position} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <div className={`scene-label ${className}`}>{children}</div>
    </SceneHtml>
  );
}

interface ZAxis {
  range: SceneProps['zRange'];
  /** Scene-space offset of this axis's zero */
  shift: number;
  title: string;
}

function Axes({ bed, baseZ, zAxes, zScale }: { bed: Rect; baseZ: number; zAxes: ZAxis[]; zScale: number }) {
  const step = Math.max(bed.maxX - bed.minX, bed.maxY - bed.minY) > 400 ? 100 : 50;
  const zAxisX = bed.minX;
  const zAxisY = bed.maxY;

  return (
    <group>
      {niceTicks(bed.minX, bed.maxX, step).map((x) => (
        <Label key={`x${x}`} position={[x, bed.minY - 8, baseZ]}>
          {x}
        </Label>
      ))}
      {niceTicks(bed.minY, bed.maxY, step).map((y) => (
        <Label key={`y${y}`} position={[bed.minX - 10, y, baseZ]}>
          {y}
        </Label>
      ))}
      <Label position={[(bed.minX + bed.maxX) / 2, bed.minY - 20, baseZ]} className="axis-title">
        X (mm)
      </Label>
      <Label position={[bed.minX - 24, (bed.minY + bed.maxY) / 2, baseZ]} className="axis-title">
        Y (mm)
      </Label>

      {zAxes.map(({ range, shift, title }, index) => {
        const zTicks = [range.min, 0, range.max].filter((v, i, all) => all.indexOf(v) === i);
        const bottom = index === 0 ? baseZ : range.min * zScale + shift;
        return (
          <group key={title}>
            <Line
              points={[
                [zAxisX, zAxisY, bottom],
                [zAxisX, zAxisY, range.max * zScale + shift],
              ]}
              color="#8a919c"
              lineWidth={1}
            />
            {zTicks.map((z) => (
              <group key={`z${z}`}>
                <Line
                  points={[
                    [zAxisX - 3, zAxisY, z * zScale + shift],
                    [zAxisX, zAxisY, z * zScale + shift],
                  ]}
                  color="#8a919c"
                  lineWidth={1}
                />
                <Label position={[zAxisX - 18, zAxisY, z * zScale + shift]}>{z.toFixed(3)}</Label>
              </group>
            ))}
            <Label position={[zAxisX, zAxisY, range.max * zScale + shift + AXIS_TITLE_LIFT_MM]} className="axis-title">
              {title}
            </Label>
          </group>
        );
      })}
    </group>
  );
}

function FlatPlane({
  area,
  z,
  colour = '#ffffff',
  opacity = 0.18,
}: {
  area: Rect;
  z: number;
  colour?: string;
  opacity?: number;
}) {
  const width = area.maxX - area.minX;
  const depth = area.maxY - area.minY;
  return (
    <group>
      <mesh position={[area.minX + width / 2, area.minY + depth / 2, z]} renderOrder={2}>
        <planeGeometry args={[width, depth]} />
        <meshBasicMaterial color={colour} transparent opacity={opacity} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <Line points={rectOutline(area, z)} color={colour} lineWidth={1} transparent opacity={0.6} />
    </group>
  );
}

export function MeshScene({
  surface,
  probed,
  colourRange,
  meshArea,
  ghosts,
  comparison,
  diffRange,
  bed,
  probeArea,
  flatZ,
  flatMark = null,
  zRange,
  diffZRange,
  multiGhosts = [],
  average = null,
  pull = null,
  brush = null,
  tilt = null,
  editing = false,
  original = null,
  pointMarks = null,
  measuredArea = null,
  print = null,
  options,
  onHover,
}: SceneProps) {
  const { zScale } = options;
  const [brushEngaged, setBrushEngaged] = useState(false);
  const painting = Boolean(brush && brushEngaged);
  const [tiltDragging, setTiltDragging] = useState(false);
  const [tiltCursorStyle, setTiltCursorStyle] = useState<string | undefined>(undefined);
  const holdOrbit = painting || Boolean(tilt && tiltDragging);
  const surfaceRef = useRef<THREE.Mesh>(null);
  const labelLayerRef = useRef<HTMLDivElement>(null);
  const viewCubeRef = useRef<HTMLDivElement>(null);
  const changeViewRef = useRef<ViewChanger | null>(null);
  const spot = useDisposable(createSpotMaterial, []);
  const settings = brush?.settings;
  const pullUp = Boolean(brush?.pull);
  // three.js reads uniforms from the material on every frame, so they are meant to be updated in place, and React
  // never renders from them
  /* eslint-disable react-hooks/immutability */
  useEffect(() => {
    if (!settings) {
      spot.uniforms.uVisible.value = 0;
      return;
    }
    spot.uniforms.uRadius.value = settings.radius;
    spot.uniforms.uExponent.value = brushExponent(settings);
  }, [spot, settings]);
  useEffect(() => {
    (spot.uniforms.uColour.value as THREE.Color).setRGB(...BRUSH_TINT[pullUp ? 'pull' : 'push'], THREE.SRGBColorSpace);
  }, [spot, pullUp]);
  /* eslint-enable react-hooks/immutability */
  const stacked = Boolean(comparison && diffRange && diffZRange);
  const topZRange = stacked ? diffZRange : average ? average.zRange : null;
  // When stacked, the height graph drops to sit just below the difference or average graph, which keeps its own zero
  const heightShift = topZRange ? Math.min(0, (topZRange.min - zRange.max) * zScale - STACK_GAP_MM) : 0;
  const baseZ = Math.min(zRange.min, 0) * zScale + heightShift - BED_GAP_MM;
  const zAxes: ZAxis[] = [{ range: zRange, shift: heightShift, title: 'Z (mm)' }];
  if (stacked && diffZRange) zAxes.push({ range: diffZRange, shift: 0, title: 'Δ B − A (mm)' });
  if (!stacked && average) zAxes.push({ range: average.zRange, shift: 0, title: 'Average (mm)' });
  // The main mesh is the difference or average graph when shown, which sit at their own zero above the height graph
  const overlayGrid = stacked && comparison ? comparison.surface.diff : average ? average.surface : surface;
  const overlayShift = stacked || average ? 0 : heightShift;
  const centre: [number, number, number] = [(bed.minX + bed.maxX) / 2, (bed.minY + bed.maxY) / 2, 0];
  const size = Math.max(bed.maxX - bed.minX, bed.maxY - bed.minY);
  const startOffset = DEFAULT_VIEW_OFFSET.map((n) => n * size) as [number, number, number];

  return (
    <LabelLayerContext value={labelLayerRef}>
      {/* Before the canvas, so its ref is set by the time the scene's labels first render */}
      <div ref={labelLayerRef} className="scene-labels" />
      <ViewCube
        cubeRef={viewCubeRef}
        onPick={(direction) => changeViewRef.current?.(direction)}
        onHome={() => changeViewRef.current?.(startOffset, Math.hypot(...startOffset), centre)}
      />
      <Canvas
        camera={{
          position: [centre[0] + startOffset[0], centre[1] + startOffset[1], startOffset[2]],
          fov: DEFAULT_FOV,
          near: 1,
          far: size * 20,
        }}
        onPointerMissed={() => onHover(null)}
        onContextMenu={(event) => brush && event.preventDefault()}
        style={painting ? { cursor: 'crosshair' } : tilt && tiltCursorStyle ? { cursor: tiltCursorStyle } : undefined}
      >
        <color attach="background" args={['#1e2126']} />
        <ambientLight intensity={1.6} />
        <directionalLight position={[centre[0] - size, centre[1] - size, size * 2]} intensity={1.6} />

        <Bed bed={bed} z={baseZ} />
        {options.showProbeArea && probeArea && (
          <Line
            points={rectOutline(probeArea, baseZ + 0.1)}
            color="#f0a030"
            lineWidth={1.5}
            dashed
            dashSize={4}
            gapSize={3}
          />
        )}
        {options.showMeshBounds && (
          <Line points={rectOutline(meshArea, baseZ + 0.15)} color="#e8e8e8" lineWidth={1.5} />
        )}
        {measuredArea && (
          <Line
            points={rectOutline(measuredArea, baseZ + 0.2)}
            color={MEASURED_OUTLINE}
            lineWidth={1.5}
            dashed
            dashSize={3}
            gapSize={3}
          />
        )}

        <group position={[0, 0, heightShift]}>
          {surface && colourRange && (
            <Surface
              grid={surface}
              zScale={zScale}
              colourRange={colourRange}
              wireframe={options.wireframe}
              onHover={onHover}
              meshRef={surfaceRef}
              spot={brush ? spot : null}
            />
          )}
          {options.showProbePoints && probed && <ProbePoints grid={probed} zScale={zScale} marks={pointMarks} />}
          {original && (
            <Surface grid={original} zScale={zScale} wireframe={options.wireframe} tint={POINT_TINT.ghost} />
          )}
          {tilt && surface && <TiltOverlay tilt={tilt} grid={surface} zScale={zScale} />}
          {options.showFlat && (
            <FlatPlane area={meshArea} z={flatZ * zScale} colour={FLAT_PLANE_COLOUR} opacity={FLAT_PLANE_OPACITY} />
          )}
          {options.showFlat && flatMark && (
            <mesh position={[flatMark.x, flatMark.y, flatZ * zScale]} renderOrder={TILT_RENDER_ORDER}>
              <sphereGeometry args={[FLAT_MARK_RADIUS_MM, 16, 12]} />
              <meshBasicMaterial color={EQUALITY_COLOUR} depthTest={false} transparent opacity={0.9} />
            </mesh>
          )}
          {comparison && diffRange && <DiffLinks probed={comparison.probed} zScale={zScale} range={diffRange} />}
          {ghosts.map((ghost) => (
            <group key={ghost.role}>
              <Surface
                grid={ghost.grid}
                zScale={zScale}
                wireframe={options.wireframe}
                tint={ROLE_TINT[ghost.role]}
                highlighted={ghost.highlighted}
              />
              <GhostTag ghost={ghost} zScale={zScale} />
            </group>
          ))}
          {multiGhosts.map((ghost) => (
            <group key={ghost.key}>
              <Surface
                grid={ghost.grid}
                zScale={zScale}
                wireframe={options.wireframe}
                tint={ghost.latest ? MULTI_TINT.latest : MULTI_TINT.other}
                highlighted={ghost.highlighted}
              />
              {ghost.latest && <LatestTag grid={ghost.grid} zScale={zScale} />}
            </group>
          ))}
          {pull && <DiffLinks probed={pull.probed} zScale={zScale} range={pull.range} />}
        </group>

        {comparison && diffRange && (
          <Surface
            grid={comparison.surface.diff}
            zScale={zScale}
            colourRange={diffRange}
            wireframe={options.wireframe}
            onHover={onHover}
          />
        )}
        {!stacked && average && (
          <>
            <Surface
              grid={average.surface}
              zScale={zScale}
              colourRange={average.colourRange}
              wireframe={options.wireframe}
              onHover={onHover}
            />
            {options.showProbePoints && <ProbePoints grid={average.probed} zScale={zScale} />}
            {options.showEquality && <FlatPlane area={average.surface} z={0} colour={EQUALITY_COLOUR} />}
          </>
        )}
        {options.showEquality && stacked && comparison && (
          <FlatPlane area={comparison.area} z={0} colour={EQUALITY_COLOUR} />
        )}

        {options.showBedOverlay && editing && overlayGrid && (
          <group position={[0, 0, overlayShift]}>
            <BedOverlay grid={overlayGrid} bed={bed} zScale={zScale} />
          </group>
        )}

        {print && (
          <PrintOverlay raster={print} grid={overlayGrid} gridShift={overlayShift} bedZ={baseZ} zScale={zScale} />
        )}

        <Axes bed={bed} baseZ={baseZ} zAxes={zAxes} zScale={zScale} />
        {brush && surface && (
          <BrushController
            grid={surface}
            zScale={zScale}
            heightShift={heightShift}
            brush={brush}
            spot={spot}
            surfaceRef={surfaceRef}
            onEngagedChange={setBrushEngaged}
          />
        )}
        {tilt && surface && (
          <TiltController
            tilt={tilt}
            grid={surface}
            zScale={zScale}
            heightShift={heightShift}
            surfaceRef={surfaceRef}
            onDraggingChange={setTiltDragging}
            onCursorChange={setTiltCursorStyle}
          />
        )}
        <CameraRig cubeRef={viewCubeRef} changeViewRef={changeViewRef} />
        <OrbitControls
          makeDefault
          target={centre}
          enableDamping
          dampingFactor={0.15}
          zoomToCursor
          mouseButtons={{
            LEFT: holdOrbit ? NO_MOUSE_ACTION : THREE.MOUSE.ROTATE,
            MIDDLE: THREE.MOUSE.DOLLY,
            RIGHT: holdOrbit ? NO_MOUSE_ACTION : THREE.MOUSE.PAN,
          }}
        />
      </Canvas>
    </LabelLayerContext>
  );
}
