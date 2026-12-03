import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';

import { viewCubeFacets, type Facet, type Vec3 } from '../lib/viewCube';

// A CAD-style view cube with its edges and corners cut off. Clicking a face turns the camera to look at it, an edge to
// look along the edge, and a corner to an isometric view of that corner. The cube is plain DOM with CSS 3D transforms,
// kept in step with the camera by CameraRig, which runs inside the canvas.

type Vec = Vec3;

const CUBE_SIZE_PX = 76;
const EDGE_CUT_PX = 15;
const FACETS = viewCubeFacets(CUBE_SIZE_PX, EDGE_CUT_PX, 2 * EDGE_CUT_PX);
const FACE_LABELS: Record<string, string> = {
  '0,0,1': 'Top',
  '0,0,-1': 'Bottom',
  '0,-1,0': 'Front',
  '0,1,0': 'Back',
  '1,0,0': 'Right',
  '-1,0,0': 'Left',
};
const ANIMATION_MS = 450;
// Keeps the camera just off straight up or down, where the orbit controls can't tell which way it faces
const MIN_POLAR = 1e-4;

// CSS has Y pointing down the screen, three.js has it pointing up
const FLIP_Y = new THREE.Matrix4().makeScale(1, -1, 1);

function directionName([x, y, z]: Vec) {
  const parts = [
    z > 0 ? 'Top' : z < 0 ? 'Bottom' : '',
    y < 0 ? 'front' : y > 0 ? 'back' : '',
    x < 0 ? 'left' : x > 0 ? 'right' : '',
  ];
  const name = parts.filter(Boolean).join(' ');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function facetTransform({ centre, right, up, direction }: Facet) {
  const normal = new THREE.Vector3(...direction).normalize();
  // Columns: the flat's right, its down (CSS), its normal, then its offset from the cube's centre
  const placement = new THREE.Matrix4().set(
    right[0], -up[0], normal.x, centre[0],
    right[1], -up[1], normal.y, centre[1],
    right[2], -up[2], normal.z, centre[2],
    0, 0, 0, 1,
  ); // prettier-ignore
  return `matrix3d(${FLIP_Y.clone().multiply(placement).elements.join(',')})`;
}

/** Where the camera sits relative to what it looks at: angle round Z from +X, angle down from +Z, and distance */
export interface ViewAngle {
  azimuth: number;
  polar: number;
  distance: number;
}

export function viewAngleOf(offset: THREE.Vector3): ViewAngle {
  const distance = offset.length();
  const flat = Math.hypot(offset.x, offset.y);
  return {
    // Straight up or down has no azimuth of its own, so look from the front, which puts X across the screen
    azimuth: flat < 1e-9 ? -Math.PI / 2 : Math.atan2(offset.y, offset.x),
    polar: THREE.MathUtils.clamp(Math.acos(offset.z / distance), MIN_POLAR, Math.PI - MIN_POLAR),
    distance,
  };
}

function offsetOf({ azimuth, polar, distance }: ViewAngle, out: THREE.Vector3) {
  const flat = Math.sin(polar) * distance;
  return out.set(Math.cos(azimuth) * flat, Math.sin(azimuth) * flat, Math.cos(polar) * distance);
}

/**
 * Turns the camera to a direction from the orbit target, keeping its distance unless one is given. A target moves the
 * orbit target there too, undoing any panning.
 */
export type ViewChanger = (direction: Vec, distance?: number, target?: Vec) => void;

interface Turn {
  from: ViewAngle;
  to: ViewAngle;
  /** Where the orbit target moves from and to, when it moves */
  move: { from: THREE.Vector3; to: THREE.Vector3 } | null;
  start: number;
}

interface OrbitTarget {
  target: THREE.Vector3;
  addEventListener: (type: 'start', listener: () => void) => void;
  removeEventListener: (type: 'start', listener: () => void) => void;
}

/** Inside the canvas: turns the cube to match the camera, and animates the camera when a view is picked */
export function CameraRig({
  cubeRef,
  changeViewRef,
}: {
  cubeRef: React.RefObject<HTMLDivElement | null>;
  changeViewRef: React.RefObject<ViewChanger | null>;
}) {
  const camera = useThree((state) => state.camera);
  const controls = useThree((state) => state.controls) as unknown as OrbitTarget | null;
  const turnRef = useRef<Turn | null>(null);
  const scratchRef = useRef({ rotation: new THREE.Matrix4(), offset: new THREE.Vector3(), lastTransform: '' });

  useEffect(() => {
    changeViewRef.current = (direction, distance, target) => {
      if (!controls) return;
      const from = viewAngleOf(camera.position.clone().sub(controls.target));
      const to = viewAngleOf(new THREE.Vector3(...direction));
      to.distance = distance ?? from.distance;
      // Go the short way round
      to.azimuth =
        from.azimuth + THREE.MathUtils.euclideanModulo(to.azimuth - from.azimuth + Math.PI, 2 * Math.PI) - Math.PI;
      const move = target ? { from: controls.target.clone(), to: new THREE.Vector3(...target) } : null;
      turnRef.current = { from, to, move, start: performance.now() };
    };
    return () => {
      changeViewRef.current = null;
    };
  }, [camera, controls, changeViewRef]);

  // Dragging the view takes over from a turn that is still running
  useEffect(() => {
    if (!controls) return;
    const cancel = () => {
      turnRef.current = null;
    };
    controls.addEventListener('start', cancel);
    return () => controls.removeEventListener('start', cancel);
  }, [controls]);

  useFrame(() => {
    const { rotation, offset } = scratchRef.current;
    const running = turnRef.current;
    if (running && controls) {
      const t = Math.min(1, (performance.now() - running.start) / ANIMATION_MS);
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const lerp = (key: keyof ViewAngle) => THREE.MathUtils.lerp(running.from[key], running.to[key], eased);
      offsetOf({ azimuth: lerp('azimuth'), polar: lerp('polar'), distance: lerp('distance') }, offset);
      if (running.move) controls.target.lerpVectors(running.move.from, running.move.to, eased);
      camera.position.copy(controls.target).add(offset);
      camera.lookAt(controls.target);
      if (t >= 1) turnRef.current = null;
    }

    const cube = cubeRef.current;
    if (!cube) return;
    camera.updateMatrixWorld();
    // The cube is turned the opposite way to the camera, converting between three.js and CSS axes either side
    rotation.extractRotation(camera.matrixWorld).transpose().premultiply(FLIP_Y).multiply(FLIP_Y);
    const transform = `matrix3d(${rotation.elements.map((n) => n.toFixed(5)).join(',')})`;
    if (transform !== scratchRef.current.lastTransform) {
      scratchRef.current.lastTransform = transform;
      cube.style.transform = transform;
    }
  });

  return null;
}

const HALF = CUBE_SIZE_PX / 2;

/** The cube itself, outside the canvas. onPick gets the direction to look from, and onHome returns to the start view */
export function ViewCube({
  cubeRef,
  onPick,
  onHome,
}: {
  cubeRef: React.RefObject<HTMLDivElement | null>;
  onPick: (direction: Vec) => void;
  onHome: () => void;
}) {
  return (
    <div className="view-cube">
      <div className="view-cube-body" ref={cubeRef}>
        {FACETS.map((facet) => {
          const key = facet.direction.join();
          const label = FACE_LABELS[key];
          const name = directionName(facet.direction);
          return (
            <svg
              key={key}
              className="view-cube-facet"
              width={CUBE_SIZE_PX}
              height={CUBE_SIZE_PX}
              viewBox={`${-HALF} ${-HALF} ${CUBE_SIZE_PX} ${CUBE_SIZE_PX}`}
              style={{ transform: facetTransform(facet) }}
            >
              <polygon
                className={facet.kind}
                points={facet.outline.map(([x, y]) => `${x},${-y}`).join(' ')}
                role="button"
                aria-label={`${name} view`}
                onClick={() => onPick(facet.direction)}
              >
                <title>{name}</title>
              </polygon>
              {label && (
                <text className="view-cube-label" textAnchor="middle" dominantBaseline="central">
                  {label}
                </text>
              )}
            </svg>
          );
        })}
      </div>
      <HomeButton onClick={onHome} />
    </div>
  );
}

/** Returns to the default view. The 2D view puts it where the 3D view has it, at the view cube's top-left corner */
export function HomeButton({ onClick, disabled = false }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="view-cube-home"
      title="Default view"
      aria-label="Default view"
      disabled={disabled}
      onClick={onClick}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        {/* A house: pitched roof with eaves, walls, and a door */}
        <path
          d="M1.5 8 8 2l6.5 6M3.5 6.5V14h3.5v-4h2v4h3.5V6.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
