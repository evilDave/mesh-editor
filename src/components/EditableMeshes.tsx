import { formatTimestamp } from '../lib/library';
import { editableKey, type EditableMesh } from '../lib/editable';
import { CompareControls, type CompareControlsProps } from './MeshLibrary';

interface Props extends Omit<CompareControlsProps, 'meshKey'> {
  meshes: EditableMesh[];
  selectedKey: string | null;
  onSelect: (key: string) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
}

export function EditableMeshes({ meshes, selectedKey, onSelect, onRename, onRemove, ...compare }: Props) {
  const selected = meshes.find((mesh) => editableKey(mesh.id) === selectedKey) ?? null;
  const name = selected?.profile.name ?? '';
  const duplicate = Boolean(selected && meshes.some((mesh) => mesh !== selected && mesh.profile.name === name.trim()));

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
            <li key={key} className="mesh-row">
              <CompareControls meshKey={key} {...compare} />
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
        </div>
      )}
    </section>
  );
}
