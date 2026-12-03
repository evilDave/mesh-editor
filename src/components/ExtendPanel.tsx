import { isExpanded, type EditableMesh } from '../lib/editable';
import { LAGRANGE_MAX_POINTS, exceedsLagrange, expandedCounts, type MeshExpansion } from '../lib/expand';
import { describeExtension, type ExtensionSettings } from '../lib/extrapolate';
import { ExtensionControls, type ExtensionChoice } from './ExtensionControls';

export interface ExpansionOption {
  /** Null when the mesh already reaches every edge of the bed */
  added: MeshExpansion | null;
  /** The bed size has to come from a printer config rather than the mesh's own bounds */
  bedKnown: boolean;
}

interface Props {
  mesh: EditableMesh;
  expansion: ExpansionOption;
  onExpand: (switchToBicubic: boolean) => void;
  /** Including a change still waiting on what to do with edited added points */
  extension: ExtensionSettings;
  onChangeExtension: (settings: ExtensionSettings) => void;
  pendingExtensionEdits: number | null;
  onResolveExtension: (choice: ExtensionChoice) => void;
  onRevertToMeasured: () => void;
}

function ExpandControl({
  mesh,
  expansion,
  onExpand,
}: {
  mesh: EditableMesh;
  expansion: ExpansionOption;
  onExpand: (switchToBicubic: boolean) => void;
}) {
  const { added, bedKnown } = expansion;
  if (!bedKnown) {
    return (
      <>
        <p className="hint">
          Expanding needs the bed size from [stepper_x] and [stepper_y]; load the printer’s config.
        </p>
        <button type="button" disabled>
          Expand mesh
        </button>
      </>
    );
  }
  if (!added) {
    return (
      <button type="button" disabled>
        Mesh reaches the bed edges
      </button>
    );
  }
  const { xCount, yCount } = expandedCounts(mesh.profile, added);
  const size = `${xCount}×${yCount}`;
  if (exceedsLagrange(mesh.profile, added)) {
    return (
      <>
        <p className="warning">
          Klipper’s lagrange interpolation is limited to {LAGRANGE_MAX_POINTS} points per side, so expanding to {size}{' '}
          needs bicubic, which also changes the surface between the measured points.
        </p>
        <button type="button" onClick={() => onExpand(true)}>
          Switch to bicubic and expand
        </button>
      </>
    );
  }
  return (
    <button
      type="button"
      title={`Adds points out to the bed edges at the measured spacing; they ${describeExtension(mesh.extension)}`}
      onClick={() => onExpand(false)}
    >
      Expand mesh to {size}
    </button>
  );
}

export function ExtendPanel({
  mesh,
  expansion,
  onExpand,
  extension,
  onChangeExtension,
  pendingExtensionEdits,
  onResolveExtension,
  onRevertToMeasured,
}: Props) {
  const expanded = isExpanded(mesh);
  // Only worth choosing while there are, or could be, points to fill
  const canExtend = Boolean(expansion.bedKnown && (expansion.added || expanded));

  return (
    <>
      <ExtensionControls
        settings={extension}
        onChange={onChangeExtension}
        disabled={!canExtend}
        expanded={expanded}
        pendingEdits={pendingExtensionEdits}
        onResolve={onResolveExtension}
      />
      <ExpandControl mesh={mesh} expansion={expansion} onExpand={onExpand} />
      <div className="button-row edit-actions">
        <button
          type="button"
          disabled={!expanded}
          title="Removes the added points, keeping the measured ones and any edits to them"
          onClick={onRevertToMeasured}
        >
          Revert to measured
        </button>
      </div>
    </>
  );
}
