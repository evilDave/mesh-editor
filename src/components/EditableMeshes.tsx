import { useMemo, useRef } from 'react';
import { formatTimestamp } from '../lib/library';
import { editableKey, exportEditables, pointMarks, type EditableMesh } from '../lib/editable';
import { useDialogs } from './Dialog';
import { CompareControls, type CompareControlsProps } from './MeshLibrary';

interface Props extends Omit<CompareControlsProps, 'meshKey'> {
  meshes: EditableMesh[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onHoverMesh: (key: string | null) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
  /** Reads editable meshes from an exported JSON file */
  onImport: (file: File) => void;
  /** Undo and redo cover tilting, extending and modifying alike */
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** Editing steps and details for the selected mesh, shown beneath it in the list */
  children?: React.ReactNode;
}

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);
const MODIFIER = isMac ? '⌘' : 'Ctrl';

// Browser storage belongs to one origin, so a file is how meshes survive clearing site data or a new port
function download(mesh: EditableMesh) {
  const url = URL.createObjectURL(new Blob([exportEditables([mesh])], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${mesh.profile.name.trim().replace(/[^\w.-]+/g, '_') || 'mesh'}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

export function EditableMeshes({
  meshes,
  selectedKey,
  onSelect,
  onHoverMesh,
  onRename,
  onRemove,
  onImport,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  children,
  ...compare
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { confirm } = useDialogs();
  const selected = meshes.find((mesh) => editableKey(mesh.id) === selectedKey) ?? null;
  const name = selected?.profile.name ?? '';
  const duplicate = Boolean(selected && meshes.some((mesh) => mesh !== selected && mesh.profile.name === name.trim()));
  const counts = useMemo(() => {
    const marks = selected ? pointMarks(selected).flat() : [];
    return { added: marks.filter((m) => m.added).length, edited: marks.filter((m) => m.edited).length };
  }, [selected]);

  // Hangs off the selected row so everything in it plainly belongs to that mesh
  const workspace = selected && (
    <div className="mesh-workspace" aria-label={`Editing ${name || 'unnamed mesh'}`}>
      <label className="field">
        <span>Name</span>
        <input
          type="text"
          value={name}
          spellCheck={false}
          onChange={(event) => onRename(selected.id, event.target.value)}
        />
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
        {selected.tilt.enabled && ' · tilted'}
      </p>
      <div className="button-row edit-actions">
        <button type="button" disabled={!canUndo} title={`Undo (${MODIFIER}+Z)`} onClick={onUndo}>
          Undo
        </button>
        <button type="button" disabled={!canRedo} title={`Redo (${MODIFIER}+Shift+Z)`} onClick={onRedo}>
          Redo
        </button>
        <button type="button" title="Download this mesh as a JSON file" onClick={() => download(selected)}>
          Export
        </button>
      </div>
      {children}
    </div>
  );

  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Editable meshes</h2>
        <button
          type="button"
          title="Add editable meshes from an exported JSON file"
          onClick={() => inputRef.current?.click()}
        >
          Import…
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) onImport(file);
            event.target.value = '';
          }}
        />
      </header>

      {meshes.length === 0 && (
        <p className="hint">
          Use “Make editable” on a displayed mesh or average to copy it here for editing, or import an exported file.
        </p>
      )}

      <ul className="mesh-list">
        {meshes.map((mesh) => {
          const key = editableKey(mesh.id);
          return (
            <li key={key} className={mesh === selected ? 'editable-entry selected' : 'editable-entry'}>
              <div className="mesh-row" onMouseEnter={() => onHoverMesh(key)} onMouseLeave={() => onHoverMesh(null)}>
                <CompareControls meshKey={key} {...compare} editable />
                <button
                  type="button"
                  className={key === selectedKey ? 'mesh-item selected' : 'mesh-item'}
                  onClick={() => onSelect(key)}
                >
                  <span>{mesh.profile.name || <em className="note">unnamed</em>}</span>
                  <span className="mesh-size">
                    {mesh.profile.xCount}×{mesh.profile.yCount}
                  </span>
                </button>
                <button
                  type="button"
                  className="icon-button"
                  title="Delete editable mesh"
                  onClick={async () => {
                    const remove = await confirm({
                      title: 'Delete editable mesh',
                      message: `Delete “${mesh.profile.name}”? Its edits will be lost.`,
                      confirmLabel: 'Delete',
                      danger: true,
                    });
                    if (remove) onRemove(mesh.id);
                  }}
                >
                  ×
                </button>
              </div>
              {mesh === selected && workspace}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
