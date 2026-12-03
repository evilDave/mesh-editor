import type { MeshEntry } from '../lib/library';
import type { ViewOptions } from '../viewOptions';

/** What the toolbar can make editable: the average, the shown mesh (or a copy of it), or nothing in a difference */
export type MakeEditable =
  { kind: 'average'; onClick: () => void } | { kind: 'mesh'; duplicate: boolean; onClick: (() => void) | null } | null;

interface Props {
  view: ViewOptions['view'];
  onView: (view: ViewOptions['view']) => void;
  onResetView: () => void;
  makeEditable: MakeEditable;
  /** Only an editable mesh shown on its own has a data table */
  onShowDataTable: (() => void) | null;
  entry: MeshEntry | null;
}

export function Toolbar({ view, onView, onResetView, makeEditable, onShowDataTable, entry }: Props) {
  return (
    <div className="toolbar">
      <div className="segmented">
        <button type="button" className={view === '3d' ? 'active' : ''} onClick={() => onView('3d')}>
          3D
        </button>
        <button type="button" className={view === '2d' ? 'active' : ''} onClick={() => onView('2d')}>
          2D
        </button>
      </div>
      <button type="button" disabled={view !== '3d'} onClick={onResetView}>
        Reset view
      </button>
      {/* Only the button that can act in the current view is shown: averaging offers the average, a single mesh
          offers itself, and a difference offers neither */}
      {makeEditable?.kind === 'average' && (
        <button type="button" onClick={makeEditable.onClick}>
          Make average editable
        </button>
      )}
      {makeEditable?.kind === 'mesh' && (
        <button type="button" disabled={!makeEditable.onClick} onClick={makeEditable.onClick ?? undefined}>
          {makeEditable.duplicate ? 'Duplicate' : 'Make editable'}
        </button>
      )}
      {onShowDataTable && (
        <button type="button" onClick={onShowDataTable}>
          Data table
        </button>
      )}
      {entry && (
        <span className="toolbar-title">
          {entry.profile.name} <span className="note">· {entry.file.name}</span>
        </span>
      )}
    </div>
  );
}
