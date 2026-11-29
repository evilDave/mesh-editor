import { useRef } from 'react';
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
}

export interface CompareControlsProps {
  meshKey: string;
  roles: RoleKeys;
  multi: string[];
  averaging: boolean;
  onToggleRole: (role: CompareRole, key: string) => void;
  onToggleMulti: (key: string) => void;
}

/** A/B buttons, or + once averaging, shown at the start of every mesh row */
export function CompareControls({ meshKey: key, roles, multi, averaging, onToggleRole, onToggleMulti }: CompareControlsProps) {
  const canAdd = Boolean(roles.a && roles.b);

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
      {!averaging && COMPARE_ROLES.map((role) => (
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
      {!averaging && canAdd &&
        (key === roles.a || key === roles.b ? <span className="role-spacer" /> : plusButton())}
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
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <section className="panel">
      <header className="panel-header">
        <h2>Meshes</h2>
        <button type="button" onClick={() => inputRef.current?.click()}>Open file…</button>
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

      {files.length === 0 && (
        <p className="hint">Drop a Klipper printer.cfg anywhere in the window, or use “Open file…”.</p>
      )}

      {files.length > 0 && (
        <div className="segmented compare-mode">
          <button type="button" className={averaging ? '' : 'active'} onClick={() => onSetAveraging(false)}>
            Difference
          </button>
          <button type="button" className={averaging ? 'active' : ''} onClick={() => onSetAveraging(true)}>
            Average
          </button>
        </div>
      )}

      {files.map((file) => (
        <div key={file.id} className="file-group">
          <div className="file-heading">
            <div>
              <div className="file-name" title={file.path ?? file.name}>{file.name}</div>
              <div className="file-meta">
                Modified {formatTimestamp(file.lastModified)} · {file.source}
              </div>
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
                <li key={key} className="mesh-row" onMouseEnter={() => onHoverMesh(key)} onMouseLeave={() => onHoverMesh(null)}>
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
                    <span className="mesh-size">{mesh.xCount}×{mesh.yCount}</span>
                  </button>
                </li>
              );
            })}
          </ul>

          {file.config.warnings.map((warning) => (
            <p key={warning} className="warning">{warning}</p>
          ))}
        </div>
      ))}
    </section>
  );
}
