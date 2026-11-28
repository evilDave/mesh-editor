import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { Canvas, type ThreeEvent } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { gridX, gridY, nearestGridPoint, type MeshGrid } from '../lib/interpolate';
import { colourForValue, type ColourRange } from '../lib/colourMap';
import type { Rect } from '../lib/klipperConfig';
import type { PointValue } from '../lib/meshStats';
import type { ViewOptions } from '../viewOptions';

// Bed coordinates are X/Y with Z up, matching the printer
THREE.Object3D.DEFAULT_UP.set(0, 0, 1);

export interface SceneProps {
  surface: MeshGrid;
  probed: MeshGrid;
  bed: Rect;
  probeArea: Rect | null;
  flatZ: number;
  zRange: { min: number; max: number };
  colourRange: ColourRange;
  options: ViewOptions;
  onHover: (point: PointValue | null) => void;
}

const BED_GAP_MM = 6;

function useDisposable<T extends { dispose: () => void }>(factory: () => T, deps: unknown[]): T {
  const value = useMemo(factory, deps);
  useEffect(() => () => value.dispose(), [value]);
  return value;
}

function Surface({ grid, zScale, colourRange, wireframe, onHover }: {
  grid: MeshGrid;
  zScale: number;
  colourRange: ColourRange;
  wireframe: boolean;
  onHover: SceneProps['onHover'];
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
        colour.setRGB(...colourForValue(z, colourRange), THREE.SRGBColorSpace);
        colours.set([colour.r, colour.g, colour.b], k);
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
    onHover({ x: nearest.x, y: nearest.y, z: nearest.z });
  };

  return (
    <group>
      <mesh geometry={geometry} onPointerMove={handleMove} onPointerOut={() => onHover(null)}>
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

function Axes({ bed, baseZ, zRange, zScale }: { bed: Rect; baseZ: number; zRange: SceneProps['zRange']; zScale: number }) {
  const step = Math.max(bed.maxX - bed.minX, bed.maxY - bed.minY) > 400 ? 100 : 50;
  const zTicks = [zRange.min, 0, zRange.max].filter((v, i, all) => all.indexOf(v) === i);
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

      <Line points={[[zAxisX, zAxisY, baseZ], [zAxisX, zAxisY, zRange.max * zScale]]} color="#8a919c" lineWidth={1} />
      {zTicks.map((z) => (
        <group key={`z${z}`}>
          <Line points={[[zAxisX - 3, zAxisY, z * zScale], [zAxisX, zAxisY, z * zScale]]} color="#8a919c" lineWidth={1} />
          <Label position={[zAxisX - 18, zAxisY, z * zScale]}>{z.toFixed(3)}</Label>
        </group>
      ))}
      <Label position={[zAxisX, zAxisY, zRange.max * zScale + 10]} className="axis-title">Z (mm)</Label>
    </group>
  );
}

function FlatPlane({ area, z }: { area: Rect; z: number }) {
  const width = area.maxX - area.minX;
  const depth = area.maxY - area.minY;
  return (
    <group>
      <mesh position={[area.minX + width / 2, area.minY + depth / 2, z]} renderOrder={2}>
        <planeGeometry args={[width, depth]} />
        <meshBasicMaterial color="#ffffff" transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <Line points={rectOutline(area, z)} color="#ffffff" lineWidth={1} transparent opacity={0.6} />
    </group>
  );
}

export function MeshScene({ surface, probed, bed, probeArea, flatZ, zRange, colourRange, options, onHover }: SceneProps) {
  const { zScale } = options;
  const baseZ = Math.min(zRange.min, 0) * zScale - BED_GAP_MM;
  const centre: [number, number, number] = [(bed.minX + bed.maxX) / 2, (bed.minY + bed.maxY) / 2, 0];
  const size = Math.max(bed.maxX - bed.minX, bed.maxY - bed.minY);
  const meshArea: Rect = { minX: surface.minX, maxX: surface.maxX, minY: surface.minY, maxY: surface.maxY };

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

      <Surface grid={surface} zScale={zScale} colourRange={colourRange} wireframe={options.wireframe} onHover={onHover} />
      {options.showProbePoints && <ProbePoints grid={probed} zScale={zScale} />}
      {options.showFlat && <FlatPlane area={meshArea} z={flatZ * zScale} />}

      <Axes bed={bed} baseZ={baseZ} zRange={zRange} zScale={zScale} />
      <OrbitControls makeDefault target={centre} enableDamping dampingFactor={0.15} />
    </Canvas>
  );
}
