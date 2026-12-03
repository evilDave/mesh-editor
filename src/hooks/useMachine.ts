import { useEffect, useMemo, useState } from 'react';
import { resolveMachine, withSetBed, type LoadedFile, type MeshEntry } from '../lib/library';
import {
  loadBedSettings,
  saveBedSettings,
  shouldOfferSlicerBed,
  travelKey,
  withBed,
  withDeclined,
  type BedSettings,
} from '../lib/bed';
import type { Rect } from '../lib/klipperConfig';

/**
 * The printer the mesh came from, with the bed the user set for its travel limits. Bed settings are kept in browser
 * storage. `slicerBed` is a test print's bed, which is offered when it differs and hasn't been declined.
 */
export function useMachine(primary: MeshEntry | null, files: LoadedFile[], slicerBed: Rect | null) {
  const [bedSettings, setBedSettings] = useState<BedSettings>(loadBedSettings);
  useEffect(() => {
    saveBedSettings(bedSettings);
  }, [bedSettings]);

  const machine = useMemo(() => {
    if (!primary) return null;
    const resolved = resolveMachine(primary, files);
    return withSetBed(resolved, bedSettings[travelKey(resolved.travel)]?.bed);
  }, [primary, files, bedSettings]);
  const bedSettingKey = machine ? travelKey(machine.travel) : null;

  const changeBedSetting = (change: (settings: BedSettings, key: string) => BedSettings) => {
    if (bedSettingKey) setBedSettings((previous) => change(previous, bedSettingKey));
  };
  const setBed = (bed: Rect | null) => changeBedSetting((settings, key) => withBed(settings, key, bed));
  const offeredBed =
    slicerBed && machine && bedSettingKey && shouldOfferSlicerBed(slicerBed, machine.bed, bedSettings[bedSettingKey])
      ? slicerBed
      : null;
  const declineOfferedBed = () => {
    if (offeredBed) changeBedSetting((settings, key) => withDeclined(settings, key, offeredBed));
  };

  return { machine, setBed, offeredBed, declineOfferedBed };
}
