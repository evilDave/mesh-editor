import { useMemo } from 'react';
import type { Rect } from '../lib/klipperConfig';
import type { BrushSettings } from '../lib/brush';
import { editCounts, isExpanded, type EditScope, type EditableMesh } from '../lib/editable';
import { planExpansion } from '../lib/expand';
import type { ExtensionSettings } from '../lib/extrapolate';
import { TILT_DIGITS, amountIn, fitTilt, tiltSlope, type TiltSettings } from '../lib/tilt';
import type { ExtensionChoice } from './ExtensionControls';
import { EditSection, type EditSectionId } from './EditSection';
import { TiltPanel } from './TiltPanel';
import { ExtendPanel } from './ExtendPanel';
import { BrushPanel, type BrushPause } from './BrushPanel';

const tiltSummary = (tilt: TiltSettings) =>
  tiltSlope(tilt) === 0
    ? 'off'
    : `${amountIn(tilt, 'mm').toFixed(TILT_DIGITS.mm)} mm ${tilt.direction === 'anticlockwise' ? '↺' : '↻'}`;

interface Props {
  mesh: EditableMesh;
  /** The bed in use, which an untouched tilt is fitted to */
  bed: Rect | null;
  /** The bed to expand to; null when only the mesh's own bounds are known, which would make expansion a no-op */
  expansionBed: Rect | null;
  /** The view can only be used to edit while the mesh is shown on its own */
  canAdjust: boolean;
  /** An extension change waiting on what to do with edited added points, for any mesh */
  pendingExtension: { id: string; settings: ExtensionSettings } | null;
  brush: BrushSettings;
  brushPause: BrushPause | null;
  openSection: EditSectionId | null;
  onToggleSection: (id: EditSectionId) => void;
  onChangeTilt: (settings: TiltSettings) => void;
  onExpand: (switchToBicubic: boolean) => void;
  onChangeExtension: (settings: ExtensionSettings) => void;
  onResolveExtension: (choice: ExtensionChoice) => void;
  onRevertToMeasured: () => void;
  onChangeBrush: (brush: BrushSettings) => void;
  onClearEdits: (scope: EditScope) => void;
}

/** The editing steps for an editable mesh, in the order they apply: tilt, extend, then modify by hand */
export function EditSteps({
  mesh,
  bed,
  expansionBed,
  canAdjust,
  pendingExtension,
  brush,
  brushPause,
  openSection,
  onToggleSection,
  onChangeTilt,
  onExpand,
  onChangeExtension,
  onResolveExtension,
  onRevertToMeasured,
  onChangeBrush,
  onClearEdits,
}: Props) {
  const counts = useMemo(() => editCounts(mesh), [mesh]);
  const expansion = {
    added: expansionBed ? planExpansion(mesh.profile, expansionBed) : null,
    bedKnown: Boolean(expansionBed),
  };
  const pending = pendingExtension?.id === mesh.id ? pendingExtension : null;

  return (
    <div className="edit-sections">
      <EditSection
        step={1}
        title="Tilt"
        summary={tiltSummary(mesh.tilt)}
        open={openSection === 'tilt'}
        onToggle={() => onToggleSection('tilt')}
      >
        <TiltPanel
          settings={!mesh.tilt.enabled && bed ? fitTilt(mesh.tilt, bed) : mesh.tilt}
          onChange={onChangeTilt}
          canAdjust={canAdjust}
        />
      </EditSection>
      <EditSection
        step={2}
        title="Extend"
        summary={isExpanded(mesh) ? `${mesh.profile.xCount}×${mesh.profile.yCount}` : 'not expanded'}
        open={openSection === 'extend'}
        onToggle={() => onToggleSection('extend')}
      >
        <ExtendPanel
          mesh={mesh}
          expansion={expansion}
          onExpand={onExpand}
          extension={pending?.settings ?? mesh.extension}
          onChangeExtension={onChangeExtension}
          pendingExtensionEdits={pending ? counts.extended : null}
          onResolveExtension={onResolveExtension}
          onRevertToMeasured={onRevertToMeasured}
        />
      </EditSection>
      <EditSection
        step={3}
        title="Modify"
        summary={counts.all > 0 ? `${counts.all} edited` : 'no edits'}
        open={openSection === 'modify'}
        onToggle={() => onToggleSection('modify')}
      >
        <BrushPanel
          brush={brush}
          onChange={onChangeBrush}
          counts={counts}
          onClearEdits={onClearEdits}
          paused={brushPause}
        />
      </EditSection>
    </div>
  );
}
