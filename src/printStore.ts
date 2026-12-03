import type { FirstLayer } from './lib/gcode';
import type { Rect } from './lib/klipperConfig';

export interface LoadedPrint {
  name: string;
  layer: FirstLayer;
  /** The bed as the slicer had it, when the G-code says */
  slicerBed: Rect | null;
}

// IndexedDB rather than localStorage, so a large print doesn't use up the space the editable meshes are kept in
const DB_NAME = 'mesh-editor';
const DB_VERSION = 1;
const STORE = 'test-print';
const KEY = 'current';

interface StoredPrint {
  name: string;
  z: number;
  bounds: Rect;
  length: number;
  slicerBed: Rect | null;
  paths: { width: number; points: Float32Array }[];
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('could not open browser storage'));
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error ?? new Error('browser storage failed'));
      transaction.onabort = () => reject(transaction.error ?? new Error('browser storage failed'));
    });
  } finally {
    db.close();
  }
}

/** False when storage is full or unavailable, so the caller can say the print won't survive a reload */
export async function savePrint(print: LoadedPrint | null): Promise<boolean> {
  try {
    if (!print) {
      await run('readwrite', (store) => store.delete(KEY));
      return true;
    }
    const { layer } = print;
    const stored: StoredPrint = {
      name: print.name,
      z: layer.z,
      bounds: layer.bounds,
      length: layer.length,
      slicerBed: print.slicerBed,
      paths: layer.paths.map((path) => ({ width: path.width, points: Float32Array.from(path.points) })),
    };
    await run('readwrite', (store) => store.put(stored, KEY));
    return true;
  } catch {
    return false;
  }
}

export async function loadPrint(): Promise<LoadedPrint | null> {
  try {
    const stored = (await run('readonly', (store) => store.get(KEY))) as StoredPrint | undefined;
    if (!stored?.paths?.length || typeof stored.name !== 'string') return null;
    return {
      name: stored.name,
      slicerBed: stored.slicerBed ?? null,
      layer: {
        z: stored.z,
        bounds: stored.bounds,
        length: stored.length,
        paths: stored.paths.map((path) => ({ width: path.width, points: Array.from(path.points) })),
      },
    };
  } catch {
    return null;
  }
}
