import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { gridX, gridY, nearestGridPoint, type MeshGrid } from '../lib/interpolate';
import { colourForValue, type ColourRange } from '../lib/colourMap';
import type { Rect } from '../lib/klipperConfig';
import type { PointValue } from '../lib/meshStats';
import { MULTI_TINT, ROLE_TINT, type CompareRole, type GridSet, type MeshComparison } from '../lib/compare';
import type { ViewOptions } from '../viewOptions';
import { PlusTag, RoleTag } from './RoleTag';

// Bed coordinates are X/Y with Z up, matching the printer
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

export interface Ghost {
  role: CompareRole;
  grid: MeshGrid;
}

export interface MultiGhost {
  key: string;
  grid: MeshGrid;
  latest: boolean;
}

export interface AverageMesh {
  surface: MeshGrid;
  probed: MeshGrid;
  colourRange: ColourRange;
  zRange: { min: number; max: number };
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
  /** Extent of everything plotted against height: the shown mesh and the ghosts */
  zRange: { min: number; max: number };
  diffZRange: { min: number; max: number } | null;
  /** Meshes being averaged, drawn as ghosts with the most recently added one highlighted */
  multiGhosts?: MultiGhost[];
  /** Stacked above the height graph in place of a difference graph */
  average?: AverageMesh | null;
  /** Newest averaged mesh against the average of the others, showing which way it pulls the average */
  pull?: { probed: GridSet; range: ColourRange } | null;
  options: ViewOptions;
  onHover: (point: PointValue | null) => void;
}

const BED_GAP_MM = 6;
const GHOST_OPACITY = 0.3;
const TAG_LIFT_MM = 6;
const AXIS_TITLE_LIFT_MM = 10;
// Leaves room for the lower axis title between the two stacked graphs
const STACK_GAP_MM = 22;
const EQUALITY_COLOUR = '#7ee787';

function useDisposable<T extends { dispose: () => void }>(factory: () => T, deps: unknown[]): T {
  const value = useMemo(factory, deps);
  useEffect(() => () => value.dispose(), [value]);
  return value;
}

/** Without a tint the surface is coloured by height; with one it is drawn as a translucent ghost that ignores the pointer */
function Surface({ grid, zScale, colourRange, wireframe, onHover, tint }: {
  grid: MeshGrid;
  zScale: number;
  colourRange?: ColourRange;
  wireframe: boolean;
  onHover?: SceneProps['onHover'];
  tint?: string;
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
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    g.setIndex(indices);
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

  if (tint) {
    return (
      <group>
        <mesh geometry={geometry} renderOrder={1}>
          <meshLambertMaterial color={tint} transparent opacity={GHOST_OPACITY} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
        {wireframe && (
          <lineSegments geometry={gridLines} renderOrder={1}>
            <lineBasicMaterial color={tint} transparent opacity={0.45} depthWrite={false} />
          </lineSegments>
        )}
      </group>
    );
  }

  return (
    <group>
      <mesh geometry={geometry} onPointerMove={handleMove} onPointerOut={() => onHover?.(null)}>
        <meshLambertMaterial vertexColors side={THREE.DoubleSide} />
      </mesh>
      {wireframe && (
        <lineSegments geometry={gridLines}>
          <lineBasicMaterial color="#000000" transparent opacity={0.35} />
        </lineSegments>
      )}
    </group>
  );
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
        const colour = new THREE.Color().setRGB(...colourForValue(probed.diff.values[j][i], range), THREE.SRGBColorSpace);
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
    <Html position={[gridX(grid, column), grid.minY, z]} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <RoleTag role={role} />
    </Html>
  );
}

function LatestTag({ grid, zScale }: { grid: MeshGrid; zScale: number }) {
  return (
    <Html position={[grid.minX, grid.minY, grid.values[0][0] * zScale + TAG_LIFT_MM]} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <PlusTag latest />
    </Html>
  );
}

function ProbePoints({ grid, zScale }: { grid: MeshGrid; zScale: number }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const count = grid.xCount * grid.yCount;

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const matrix = new THREE.Matrix4();
    for (let j = 0; j < grid.yCount; j++) {
      for (let i = 0; i < grid.xCount; i++) {
        matrix.makeTranslation(gridX(grid, i), gridY(grid, j), grid.values[j][i] * zScale);
        mesh.setMatrixAt(j * grid.xCount + i, matrix);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [grid, zScale]);

  return (
    <instancedMesh key={count} ref={ref} args={[undefined, undefined, count]}>
      <sphereGeometry args={[1.1, 12, 8]} />
      <meshBasicMaterial color="#ffffff" />
    </instancedMesh>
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

function Label({ position, children, className = '' }: {
  position: [number, number, number];
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Html position={position} center zIndexRange={[10, 0]} style={{ pointerEvents: 'none' }}>
      <div className={`scene-label ${className}`}>{children}</div>
    </Html>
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
        <Label key={`x${x}`} position={[x, bed.minY - 8, baseZ]}>{x}</Label>
      ))}
      {niceTicks(bed.minY, bed.maxY, step).map((y) => (
        <Label key={`y${y}`} position={[bed.minX - 10, y, baseZ]}>{y}</Label>
      ))}
      <Label position={[(bed.minX + bed.maxX) / 2, bed.minY - 20, baseZ]} className="axis-title">X (mm)</Label>
      <Label position={[bed.minX - 24, (bed.minY + bed.maxY) / 2, baseZ]} className="axis-title">Y (mm)</Label>

      {zAxes.map(({ range, shift, title }, index) => {
        const zTicks = [range.min, 0, range.max].filter((v, i, all) => all.indexOf(v) === i);
        const bottom = index === 0 ? baseZ : range.min * zScale + shift;
        return (
          <group key={title}>
            <Line points={[[zAxisX, zAxisY, bottom], [zAxisX, zAxisY, range.max * zScale + shift]]} color="#8a919c" lineWidth={1} />
            {zTicks.map((z) => (
              <group key={`z${z}`}>
                <Line points={[[zAxisX - 3, zAxisY, z * zScale + shift], [zAxisX, zAxisY, z * zScale + shift]]} color="#8a919c" lineWidth={1} />
                <Label position={[zAxisX - 18, zAxisY, z * zScale + shift]}>{z.toFixed(3)}</Label>
              </group>
            ))}
            <Label position={[zAxisX, zAxisY, range.max * zScale + shift + AXIS_TITLE_LIFT_MM]} className="axis-title">{title}</Label>
          </group>
        );
      })}
    </group>
  );
}

function FlatPlane({ area, z, colour = '#ffffff' }: { area: Rect; z: number; colour?: string }) {
  const width = area.maxX - area.minX;
  const depth = area.maxY - area.minY;
  return (
    <group>
      <mesh position={[area.minX + width / 2, area.minY + depth / 2, z]} renderOrder={2}>
        <planeGeometry args={[width, depth]} />
        <meshBasicMaterial color={colour} transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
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
  zRange,
  diffZRange,
  multiGhosts = [],
  average = null,
  pull = null,
  options,
  onHover,
}: SceneProps) {
  const { zScale } = options;
  const stacked = Boolean(comparison && diffRange && diffZRange);
  const topZRange = stacked ? diffZRange : average ? average.zRange : null;
  // When stacked, the height graph drops to sit just below the difference or average graph, which keeps its own zero
  const heightShift = topZRange ? Math.min(0, (topZRange.min - zRange.max) * zScale - STACK_GAP_MM) : 0;
  const baseZ = Math.min(zRange.min, 0) * zScale + heightShift - BED_GAP_MM;
  const zAxes: ZAxis[] = [{ range: zRange, shift: heightShift, title: 'Z (mm)' }];
  if (stacked && diffZRange) zAxes.push({ range: diffZRange, shift: 0, title: 'Δ B − A (mm)' });
  if (!stacked && average) zAxes.push({ range: average.zRange, shift: 0, title: 'Average (mm)' });
  const centre: [number, number, number] = [(bed.minX + bed.maxX) / 2, (bed.minY + bed.maxY) / 2, 0];
  const size = Math.max(bed.maxX - bed.minX, bed.maxY - bed.minY);

  return (
    <Canvas
      camera={{ position: [centre[0] - size * 0.45, centre[1] - size * 1.75, size * 1.3], fov: 40, near: 1, far: size * 20 }}
      onPointerMissed={() => onHover(null)}
    >
      <color attach="background" args={['#1e2126']} />
      <ambientLight intensity={1.6} />
      <directionalLight position={[centre[0] - size, centre[1] - size, size * 2]} intensity={1.6} />

      <Bed bed={bed} z={baseZ} />
      {options.showProbeArea && probeArea && (
        <Line points={rectOutline(probeArea, baseZ + 0.1)} color="#f0a030" lineWidth={1.5} dashed dashSize={4} gapSize={3} />
      )}
      {options.showMeshBounds && <Line points={rectOutline(meshArea, baseZ + 0.15)} color="#e8e8e8" lineWidth={1.5} />}

      <group position={[0, 0, heightShift]}>
        {surface && colourRange && (
          <Surface grid={surface} zScale={zScale} colourRange={colourRange} wireframe={options.wireframe} onHover={onHover} />
        )}
        {options.showProbePoints && probed && <ProbePoints grid={probed} zScale={zScale} />}
        {options.showFlat && <FlatPlane area={meshArea} z={flatZ * zScale} />}
        {comparison && diffRange && <DiffLinks probed={comparison.probed} zScale={zScale} range={diffRange} />}
        {ghosts.map((ghost) => (
          <group key={ghost.role}>
            <Surface grid={ghost.grid} zScale={zScale} wireframe={options.wireframe} tint={ROLE_TINT[ghost.role]} />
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
            />
            {ghost.latest && <LatestTag grid={ghost.grid} zScale={zScale} />}
          </group>
        ))}
        {pull && <DiffLinks probed={pull.probed} zScale={zScale} range={pull.range} />}
      </group>

      {comparison && diffRange && (
        <Surface grid={comparison.surface.diff} zScale={zScale} colourRange={diffRange} wireframe={options.wireframe} onHover={onHover} />
      )}
      {!stacked && average && (
        <>
          <Surface grid={average.surface} zScale={zScale} colourRange={average.colourRange} wireframe={options.wireframe} onHover={onHover} />
          {options.showProbePoints && <ProbePoints grid={average.probed} zScale={zScale} />}
          {options.showEquality && <FlatPlane area={average.surface} z={0} colour={EQUALITY_COLOUR} />}
        </>
      )}
      {options.showEquality && stacked && comparison && <FlatPlane area={comparison.area} z={0} colour={EQUALITY_COLOUR} />}

      <Axes bed={bed} baseZ={baseZ} zAxes={zAxes} zScale={zScale} />
      <OrbitControls makeDefault target={centre} enableDamping dampingFactor={0.15} />
    </Canvas>
  );
}
