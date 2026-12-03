import { useRef, useState, type DragEvent } from 'react';
import { formatTimestamp, meshKey, type LoadedFile } from '../lib/library';
import { COMPARE_ROLES, type CompareRole, type RoleKeys } from '../lib/compare';
import { multiTintStyle, tintStyle } from './RoleTag';

interface Props {
  files: LoadedFile[];
  selectedKey: string | null;
  roles: RoleKeys;
  multi: string[];
  averaging: boolean;
  onSelect: (key: string) => void;
  onHoverMesh: (key: string | null) => void;
  onToggleRole: (role: CompareRole, key: string) => void;
  onToggleMulti: (key: string) => void;
  onSetAveraging: (averaging: boolean) => void;
  onOpenFiles: (files: File[]) => void;
  onRemoveFile: (fileId: string) => void;
  onClearFiles: () => void;
  hasSelection: boolean;
  onClearSelection: () => void;
}

export interface CompareControlsProps {
  meshKey: string;
  roles: RoleKeys;
  multi: string[];
  averaging: boolean;
  onToggleRole: (role: CompareRole, key: string) => void;
  onToggleMulti: (key: string) => void;
  /** Editable meshes can only be differenced, never averaged */
  editable?: boolean;
}

/** A/B buttons, or + once averaging, shown at the start of every mesh row */
export function CompareControls({
  meshKey: key,
  roles,
  multi,
  averaging,
  onToggleRole,
  onToggleMulti,
  editable = false,
}: CompareControlsProps) {
  const canAdd = Boolean(roles.a && roles.b) && !editable;
  if (editable && averaging) return null;

  const plusButton = () => {
    const included = multi.includes(key);
    return (
      <button
        type="button"
        className={included ? 'role-button active' : 'role-button'}
        style={multiTintStyle(!included || key === multi[multi.length - 1])}
        title={included ? 'Remove from the average' : 'Add to the average'}
        onClick={() => onToggleMulti(key)}
      >
        +
      </button>
    );
  };

  return (
    <>
      {averaging && plusButton()}
      {!averaging &&
        COMPARE_ROLES.map((role) => (
          <button
            key={role}
            type="button"
            className={roles[role] === key ? 'role-button active' : 'role-button'}
            style={tintStyle(role)}
            title={roles[role] === key ? `Stop comparing as ${role.toUpperCase()}` : `Compare as ${role.toUpperCase()}`}
            onClick={() => onToggleRole(role, key)}
          >
            {role.toUpperCase()}
          </button>
        ))}
      {!averaging && canAdd && (key === roles.a || key === roles.b ? <span className="role-spacer" /> : plusButton())}
    </>
  );
}

export function MeshLibrary({
  files,
  selectedKey,
  roles,
  multi,
  averaging,
  onSelect,
  onHoverMesh,
  onToggleRole,
  onToggleMulti,
  onSetAveraging,
  onOpenFiles,
  onRemoveFile,
  onClearFiles,
  hasSelection,
  onClearSelection,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes('Files');
  const dragOver = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDragging(true);
  };
  // Leaving for one of the panel's own children is not leaving the panel
  const dragLeave = (event: DragEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  };
  const drop = (event: DragEvent) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    onOpenFiles(Array.from(event.dataTransfer.files));
  };

  return (
    <section
      className="panel drop-target"
      onDragEnter={dragOver}
      onDragOver={dragOver}
      onDragLeave={dragLeave}
      onDrop={drop}
    >
      <header className="panel-header">
        <h2>Meshes</h2>
        <button type="button" disabled={files.length === 0} title="Remove every loaded file" onClick={onClearFiles}>
          Clear files
        </button>
        <button type="button" onClick={() => inputRef.current?.click()}>
          Open file…
        </button>
        <input
          ref={inputRef}
          type="file"
          accept=".cfg,.conf,.txt"
          multiple
          hidden
          onChange={(event) => {
            onOpenFiles(Array.from(event.target.files ?? []));
            event.target.value = '';
          }}
        />
      </header>

      {files.length === 0 && <p className="hint">Drop a Klipper printer.cfg here, or use “Open file…”.</p>}

      <div className="compare-mode">
        <div className="segmented">
          <button
            type="button"
            className={averaging ? '' : 'active'}
            disabled={files.length === 0}
            onClick={() => onSetAveraging(false)}
          >
            Difference
          </button>
          <button
            type="button"
            className={averaging ? 'active' : ''}
            disabled={files.length === 0}
            onClick={() => onSetAveraging(true)}
          >
            Average
          </button>
        </div>
        <button type="button" disabled={!hasSelection} title="Deselect every mesh" onClick={onClearSelection}>
          Clear
        </button>
      </div>

      {files.map((file) => (
        <div key={file.id} className="file-group">
          <div className="file-heading">
            <div>
              <div className="file-name" title={file.path ?? file.name}>
                {file.name}
              </div>
              <div className="file-meta">Modified {formatTimestamp(file.lastModified)}</div>
            </div>
            <button type="button" className="icon-button" title="Remove file" onClick={() => onRemoveFile(file.id)}>
              ×
            </button>
          </div>

          {file.config.meshes.length === 0 && <p className="hint">No bed meshes found in this file.</p>}

          <ul className="mesh-list">
            {file.config.meshes.map((mesh) => {
              const key = meshKey(file.id, mesh.name);
              return (
                <li
                  key={key}
                  className="mesh-row"
                  onMouseEnter={() => onHoverMesh(key)}
                  onMouseLeave={() => onHoverMesh(null)}
                >
                  <CompareControls
                    meshKey={key}
                    roles={roles}
                    multi={multi}
                    averaging={averaging}
                    onToggleRole={onToggleRole}
                    onToggleMulti={onToggleMulti}
                  />
                  <button
                    type="button"
                    className={key === selectedKey ? 'mesh-item selected' : 'mesh-item'}
                    onClick={() => onSelect(key)}
                  >
                    <span>{mesh.name}</span>
                    <span className="mesh-size">
                      {mesh.xCount}×{mesh.yCount}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {file.config.warnings.map((warning) => (
            <p key={warning} className="warning">
              {warning}
            </p>
          ))}
        </div>
      ))}

      {dragging && <div className="drop-overlay">Drop config file(s) to load their meshes</div>}
    </section>
  );
}
