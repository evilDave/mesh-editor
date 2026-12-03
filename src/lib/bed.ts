import type { Rect } from './klipperConfig';

/**
 * The bed's real size is set in the app, since Klipper only knows how far the toolhead travels and refuses to start
 * with sections it doesn't know. Settings are keyed by the travel limits, which are the same for a printer's own
 * meshes and the editable meshes copied from them, and need no name for the printer.
 */
export interface BedSetting {
  /** The bed as the user set it, or took it from a test print's G-code */
  bed?: Rect;
  /** A slicer's bed the user chose not to use, so the offer isn't made again for it */
  declined?: Rect;
}

export type BedSettings = Record<string, BedSetting>;

const STORAGE_KEY = 'mesh-editor:beds';

// Slicer settings and stepper limits are written to 0.1 mm or so; anything closer than this is the same bed
const SAME_BED_MM = 0.05;

export const travelKey = (travel: Rect) => [travel.minX, travel.maxX, travel.minY, travel.maxY].join(',');

export function sameRect(a: Rect | null | undefined, b: Rect | null | undefined): boolean {
  if (!a || !b) return false;
  return (
    Math.abs(a.minX - b.minX) <= SAME_BED_MM &&
    Math.abs(a.maxX - b.maxX) <= SAME_BED_MM &&
    Math.abs(a.minY - b.minY) <= SAME_BED_MM &&
    Math.abs(a.maxY - b.maxY) <= SAME_BED_MM
  );
}

export const isValidBed = (rect: Rect) =>
  [rect.minX, rect.maxX, rect.minY, rect.maxY].every(Number.isFinite) && rect.maxX > rect.minX && rect.maxY > rect.minY;

/** What to offer once a test print's G-code names a bed: nothing when it is already in use or was turned down */
export function shouldOfferSlicerBed(slicer: Rect | null, inUse: Rect, setting: BedSetting | undefined): boolean {
  return Boolean(slicer && !sameRect(slicer, inUse) && !sameRect(slicer, setting?.declined));
}

/** Sets or clears the bed for one printer; clearing goes back to the travel limits */
export function withBed(settings: BedSettings, key: string, bed: Rect | null): BedSettings {
  const declined = settings[key]?.declined;
  return { ...settings, [key]: { ...(bed && { bed }), ...(declined && { declined }) } };
}

export function withDeclined(settings: BedSettings, key: string, declined: Rect): BedSettings {
  return { ...settings, [key]: { ...settings[key], declined } };
}

function readRect(value: unknown): Rect | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { minX, maxX, minY, maxY } = value as Record<string, unknown>;
  const rect = { minX, maxX, minY, maxY } as Rect;
  return [minX, maxX, minY, maxY].every((v) => typeof v === 'number') && isValidBed(rect) ? rect : undefined;
}

export function loadBedSettings(): BedSettings {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    if (!stored || typeof stored !== 'object') return {};
    const settings: BedSettings = {};
    for (const [key, value] of Object.entries(stored as Record<string, { bed?: unknown; declined?: unknown }>)) {
      const bed = readRect(value?.bed);
      const declined = readRect(value?.declined);
      if (bed || declined) settings[key] = { ...(bed && { bed }), ...(declined && { declined }) };
    }
    return settings;
  } catch {
    return {};
  }
}

/** False when storage is full or unavailable */
export function saveBedSettings(settings: BedSettings): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}
