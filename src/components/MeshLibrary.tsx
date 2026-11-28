import { useRef } from 'react';
import { formatTimestamp, meshKey, type LoadedFile } from '../lib/library';
import { COMPARE_ROLES, type CompareRole, type RoleKeys } from '../lib/compare';
import { tintStyle } from './RoleTag';

interface Props {
  files: LoadedFile[];
  selectedKey: string | null;
  roles: RoleKeys;
  onSelect: (key: string) => void;
  onToggleRole: (role: CompareRole, key: string) => void;
  onOpenFiles: (files: File[]) => void;
  onRemoveFile: (fileId: string) => void;
}

export function MeshLibrary({ files, selectedKey, roles, onSelect, onToggleRole, onOpenFiles, onRemoveFile }: Props) {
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
                <li key={key} className="mesh-row">
                  {COMPARE_ROLES.map((role) => (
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
