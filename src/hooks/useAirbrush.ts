import { useEffect, useMemo, useRef, useState } from 'react';

export interface BrushPoint {
  x: number;
  y: number;
}

export interface Airbrush {
  /** Where the brush sits in bed coordinates, on or off the mesh; null pauses a held stroke */
  hover: (point: BrushPoint | null) => void;
  /**
   * Starts a stroke that keeps applying every frame until the pointer is released. The left button pushes down and the
   * right pulls up; Ctrl/Cmd swaps them, and can be pressed and released mid-stroke to flip back and forth
   */
  press: (rightButton: boolean, modifier: boolean) => void;
  /** A stroke is held; it keeps going wherever the pointer goes until released */
  active: () => boolean;
}

// Caps a single frame's contribution after the tab stalls
const MAX_FRAME_SECONDS = 0.1;

export function useAirbrush(
  strength: number,
  onStrokeStart: () => void,
  onDab: (x: number, y: number, amount: number) => void,
  /** Whether the held stroke is pulling up; null once it is released */
  onDirection?: (pull: boolean | null) => void,
): Airbrush {
  const pointRef = useRef<BrushPoint | null>(null);
  const frameRef = useRef(0);
  const strokingRef = useRef(false);
  const stopRef = useRef<() => void>(() => {});
  const latestRef = useRef({ strength, onStrokeStart, onDab, onDirection });
  useEffect(() => {
    latestRef.current = { strength, onStrokeStart, onDab, onDirection };
  });
  useEffect(() => () => stopRef.current(), []);

  return useMemo(
    () => ({
      hover: (next) => {
        pointRef.current = next;
      },
      active: () => strokingRef.current,
      press: (rightButton, modifier) => {
        stopRef.current();
        strokingRef.current = true;
        latestRef.current.onStrokeStart();
        let pullUp = rightButton !== modifier;
        latestRef.current.onDirection?.(pullUp);
        const follow = (event: KeyboardEvent | PointerEvent) => {
          const next = rightButton !== (event.ctrlKey || event.metaKey);
          if (next === pullUp) return;
          pullUp = next;
          latestRef.current.onDirection?.(next);
        };
        let last = performance.now();
        const tick = (now: number) => {
          const seconds = Math.min(MAX_FRAME_SECONDS, (now - last) / 1000);
          last = now;
          const at = pointRef.current;
          if (at) latestRef.current.onDab(at.x, at.y, (pullUp ? 1 : -1) * latestRef.current.strength * seconds);
          frameRef.current = requestAnimationFrame(tick);
        };
        frameRef.current = requestAnimationFrame(tick);
        const release = () => {
          strokingRef.current = false;
          cancelAnimationFrame(frameRef.current);
          window.removeEventListener('pointerup', release);
          window.removeEventListener('blur', release);
          window.removeEventListener('keydown', follow);
          window.removeEventListener('keyup', follow);
          window.removeEventListener('pointermove', follow);
          stopRef.current = () => {};
          latestRef.current.onDirection?.(null);
        };
        window.addEventListener('pointerup', release);
        window.addEventListener('blur', release);
        window.addEventListener('keydown', follow);
        window.addEventListener('keyup', follow);
        window.addEventListener('pointermove', follow);
        stopRef.current = release;
      },
    }),
    [],
  );
}

/** Ctrl, or Cmd on macOS, switches the brush from pushing down to pulling up */
export function usePullModifier(): boolean {
  const [pull, setPull] = useState(false);
  useEffect(() => {
    const update = (event: KeyboardEvent) => setPull(event.ctrlKey || event.metaKey);
    const reset = () => setPull(false);
    window.addEventListener('keydown', update);
    window.addEventListener('keyup', update);
    window.addEventListener('blur', reset);
    return () => {
      window.removeEventListener('keydown', update);
      window.removeEventListener('keyup', update);
      window.removeEventListener('blur', reset);
    };
  }, []);
  return pull;
}
