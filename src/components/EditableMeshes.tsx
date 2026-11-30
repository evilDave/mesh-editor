import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTimestamp } from '../lib/library';
import { editCounts, editableKey, isExpanded, pointMarks, type EditScope, type EditableMesh } from '../lib/editable';
import { LAGRANGE_MAX_POINTS, exceedsLagrange, expandedCounts, type MeshExpansion } from '../lib/expand';
import { describeExtension, type ExtensionSettings } from '../lib/extrapolate';
import { CompareControls, type CompareControlsProps } from './MeshLibrary';
import { ExtensionControls, type ExtensionChoice } from './ExtensionControls';

export interface ExpansionOption {
  /** Null when the mesh already reaches every edge of the bed */
  added: MeshExpansion | null;
  /** The bed size has to come from a printer config rather than the mesh's own bounds */
  bedKnown: boolean;
}

interface Props extends Omit<CompareControlsProps, 'meshKey'> {
  meshes: EditableMesh[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onHoverMesh: (key: string | null) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  /** For the selected mesh */
  expansion: ExpansionOption | null;
  onExpand: (id: string, switchToBicubic: boolean) => void;
  /** For the selected mesh, including a change still waiting on what to do with edited added points */
  extension: ExtensionSettings | null;
  onChangeExtension: (id: string, settings: ExtensionSettings) => void;
  pendingExtensionEdits: number | null;
  onResolveExtension: (choice: ExtensionChoice) => void;
  onClearEdits: (id: string, scope: EditScope) => void;
  onRevertToMeasured: (id: string) => void;
}

const CLEAR_LABELS: Record<EditScope, string> = { all: 'Clear all edits', extended: 'Clear extended edits', measured: 'Clear measured edits' };

function ClearEditsButton({ counts, onClear }: { counts: Record<EditScope, number>; onClear: (scope: EditScope) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [open]);
  const clear = (scope: EditScope) => {
    setOpen(false);
    onClear(scope);
  };
  const none = counts.all === 0;

  return (
    <div className="split-button" ref={ref}>
      <button type="button" disabled={none} title="Returns every edited point to its measured or added value" onClick={() => clear('all')}>
        Clear edits
      </button>
      <button type="button" className="split-toggle" disabled={none} aria-label="Choose which edits to clear" onClick={() => setOpen(!open)}>
        ▾
      </button>
      {open && (
        <div className="menu" role="menu">
          {(Object.keys(CLEAR_LABELS) as EditScope[]).map((scope) => (
            <button key={scope} type="button" role="menuitem" disabled={counts[scope] === 0} onClick={() => clear(scope)}>
              {CLEAR_LABELS[scope]} ({counts[scope]})
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function ExpandControl({ mesh, expansion, onExpand }: {
  mesh: EditableMesh;
  expansion: ExpansionOption;
  onExpand: (switchToBicubic: boolean) => void;
}) {
  const { added, bedKnown } = expansion;
  if (!bedKnown) {
    return (
      <>
        <p className="hint">Expanding needs the bed size from [stepper_x] and [stepper_y]; load the printer’s config.</p>
        <button type="button" disabled>Expand mesh</button>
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
          Klipper’s lagrange interpolation is limited to {LAGRANGE_MAX_POINTS} points per side, so expanding to {size} needs
          bicubic, which also changes the surface between the measured points.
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

export function EditableMeshes({
  meshes,
  selectedKey,
  onSelect,
  onHoverMesh,
  onRename,
  onRemove,
  expansion,
  onExpand,
  extension,
  onChangeExtension,
  pendingExtensionEdits,
  onResolveExtension,
  onClearEdits,
  onRevertToMeasured,
  ...compare
}: Props) {
  const selected = meshes.find((mesh) => editableKey(mesh.id) === selectedKey) ?? null;
  const name = selected?.profile.name ?? '';
  const duplicate = Boolean(selected && meshes.some((mesh) => mesh !== selected && mesh.profile.name === name.trim()));
  const counts = useMemo(() => {
    const marks = selected ? pointMarks(selected).flat() : [];
    return { added: marks.filter((m) => m.added).length, edited: marks.filter((m) => m.edited).length };
  }, [selected]);
  const scopedCounts = useMemo(() => (selected ? editCounts(selected) : null), [selected]);
  const expanded = Boolean(selected && isExpanded(selected));
  // Only worth choosing while there are, or could be, points to fill
  const canExtend = Boolean(expansion?.bedKnown && (expansion.added || expanded));

  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Editable meshes</h2>
      </header>

      {meshes.length === 0 && (
        <p className="hint">Use “Make editable” on a displayed mesh or average to copy it here for editing.</p>
      )}

      <ul className="mesh-list">
        {meshes.map((mesh) => {
          const key = editableKey(mesh.id);
          return (
            <li key={key} className="mesh-row" onMouseEnter={() => onHoverMesh(key)} onMouseLeave={() => onHoverMesh(null)}>
              <CompareControls meshKey={key} {...compare} editable />
              <button
                type="button"
                className={key === selectedKey ? 'mesh-item selected' : 'mesh-item'}
                onClick={() => onSelect(key)}
              >
                <span>{mesh.profile.name || <em className="note">unnamed</em>}</span>
                <span className="mesh-size">{mesh.profile.xCount}×{mesh.profile.yCount}</span>
              </button>
              <button
                type="button"
                className="icon-button"
                title="Delete editable mesh"
                onClick={() => {
                  if (window.confirm(`Delete editable mesh “${mesh.profile.name}”? Its edits will be lost.`)) onRemove(mesh.id);
                }}
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>

      {selected && (
        <div className="editable-details">
          <label className="field">
            <span>Name</span>
            <input type="text" value={name} spellCheck={false} onChange={(event) => onRename(selected.id, event.target.value)} />
          </label>
          {!name.trim() && <p className="warning">Klipper needs a name for the [bed_mesh] section.</p>}
          {duplicate && <p className="warning">Another editable mesh already has this name.</p>}
          <p className="file-meta">
            From {selected.origin} · edited {formatTimestamp(selected.modifiedAt)}
          </p>
          <p className="file-meta">
            {selected.measured.xCount}×{selected.measured.yCount} measured
            {counts.added > 0 && ` · ${counts.added} added`}
            {counts.edited > 0 && ` · ${counts.edited} edited`}
          </p>
          <div className="button-row edit-actions">
            {scopedCounts && <ClearEditsButton counts={scopedCounts} onClear={(scope) => onClearEdits(selected.id, scope)} />}
            <button
              type="button"
              disabled={!expanded}
              title="Removes the added points, keeping the measured ones and any edits to them"
              onClick={() => onRevertToMeasured(selected.id)}
            >
              Revert to measured
            </button>
          </div>
          {expansion && (
            <div className="expand-mesh">
              {extension && (
                <ExtensionControls
                  settings={extension}
                  onChange={(settings) => onChangeExtension(selected.id, settings)}
                  disabled={!canExtend}
                  expanded={expanded}
                  pendingEdits={pendingExtensionEdits}
                  onResolve={onResolveExtension}
                />
              )}
              <ExpandControl mesh={selected} expansion={expansion} onExpand={(switchToBicubic) => onExpand(selected.id, switchToBicubic)} />
            </div>
          )}
        </div>
      )}
    </section>
  );
}
