import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  loadBedSettings,
  sameRect,
  saveBedSettings,
  shouldOfferSlicerBed,
  travelKey,
  withBed,
  withDeclined,
} from './bed';

const travel = { minX: 0, maxX: 248, minY: 0, maxY: 228 };
const slicer = { minX: 0, maxX: 232, minY: 0, maxY: 228 };
const key = travelKey(travel);

describe('shouldOfferSlicerBed', () => {
  it('offers a slicer bed that differs from the bed in use', () => {
    expect(shouldOfferSlicerBed(slicer, travel, undefined)).toBe(true);
  });

  it('does not offer it when it is already in use, was declined, or there is none', () => {
    expect(shouldOfferSlicerBed(slicer, { ...slicer, maxX: 232.01 }, undefined)).toBe(false);
    expect(shouldOfferSlicerBed(slicer, travel, { declined: slicer })).toBe(false);
    expect(shouldOfferSlicerBed(null, travel, undefined)).toBe(false);
  });

  it('offers a different slicer bed after another one was declined', () => {
    expect(shouldOfferSlicerBed(slicer, travel, { declined: { ...slicer, maxX: 220 } })).toBe(true);
  });
});

describe('withBed and withDeclined', () => {
  it('sets and clears the bed for one printer, keeping what was declined', () => {
    const declined = withDeclined({}, key, slicer);
    const set = withBed(declined, key, slicer);
    expect(set[key]).toEqual({ bed: slicer, declined: slicer });
    expect(withBed(set, key, null)[key]).toEqual({ declined: slicer });
    expect(withBed(set, 'other', travel)).toMatchObject({ [key]: { bed: slicer }, other: { bed: travel } });
  });

  it('treats rectangles within 0.05 mm as the same', () => {
    expect(sameRect(slicer, { ...slicer, minY: 0.04 })).toBe(true);
    expect(sameRect(slicer, { ...slicer, minY: 0.1 })).toBe(false);
    expect(sameRect(slicer, undefined)).toBe(false);
  });
});

describe('bed settings in storage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('round-trips, dropping entries that are not valid beds', () => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      setItem: (k: string, v: string) => stored.set(k, v),
      getItem: (k: string) => stored.get(k) ?? null,
    });
    expect(saveBedSettings({ [key]: { bed: slicer }, broken: { bed: { ...slicer, maxX: -1 } } })).toBe(true);
    expect(loadBedSettings()).toEqual({ [key]: { bed: slicer } });
  });

  it('reports a failed save and loads nothing without storage', () => {
    vi.stubGlobal('localStorage', undefined);
    expect(saveBedSettings({})).toBe(false);
    expect(loadBedSettings()).toEqual({});
  });
});
