import { useEffect, useMemo, useRef, useState } from 'react';
import { readFirstLayer, readSlicerBed, simplifyLayer } from '../lib/gcode';
import { rasterisePrint } from '../printRaster';
import { loadPrint, savePrint, type LoadedPrint } from '../printStore';

/**
 * The first layer of a test print, kept in browser storage, simplified, so it is still there after a reload.
 * `onLoaded` hears when the user loads one, and `onError` when a file could not be read (null once one loads).
 */
export function useTestPrint(onLoaded: () => void, onError: (message: string | null) => void) {
  const [print, setPrint] = useState<LoadedPrint | null>(null);
  const [loading, setLoading] = useState(false);
  const [notKept, setNotKept] = useState(false);
  const listenersRef = useRef({ onLoaded, onError });
  useEffect(() => {
    listenersRef.current = { onLoaded, onError };
  });

  // A print loaded before storage answers wins over the stored one
  useEffect(() => {
    let current = true;
    void loadPrint().then((stored) => current && stored && setPrint((previous) => previous ?? stored));
    return () => {
      current = false;
    };
  }, []);

  const keep = (next: LoadedPrint | null) => {
    setPrint(next);
    setNotKept(false);
    void savePrint(next).then((saved) => setNotKept(!saved && Boolean(next)));
  };

  const load = (file: File) => {
    setLoading(true);
    Promise.all([readFirstLayer(file), readSlicerBed(file)])
      .then(([layer, slicerBed]) => {
        keep({ name: file.name, layer: simplifyLayer(layer), slicerBed });
        listenersRef.current.onLoaded();
        listenersRef.current.onError(null);
      })
      .catch((e: Error) => listenersRef.current.onError(`Could not read ${file.name}: ${e.message}.`))
      .finally(() => setLoading(false));
  };

  const raster = useMemo(() => (print ? rasterisePrint(print.layer) : null), [print]);

  return { print, raster, loading, notKept, load, remove: () => keep(null) };
}
