import { COMPARE_ROLES, type CompareRole } from '../lib/compare';
import type { MeshEntry } from '../lib/library';
import { PlusTag, RoleTag } from './RoleTag';

interface Props {
  roleEntries: Record<CompareRole, MeshEntry | null>;
  /** The + meshes, newest last */
  multiEntries: MeshEntry[];
}

/** Names the meshes compared as A and B, and those averaged with + */
export function CompareKeys({ roleEntries, multiEntries }: Props) {
  return (
    <>
      {(roleEntries.a || roleEntries.b) && (
        <div className="compare-key">
          {COMPARE_ROLES.map((role) => {
            const roleEntry = roleEntries[role];
            return (
              roleEntry && (
                <div key={role}>
                  <RoleTag role={role} /> {roleEntry.profile.name} <span className="note">· {roleEntry.file.name}</span>
                </div>
              )
            );
          })}
        </div>
      )}
      {multiEntries.length > 0 && (
        <div className="compare-key">
          {multiEntries.map((m, index) => (
            <div key={m.key}>
              <PlusTag latest={index === multiEntries.length - 1} /> {m.profile.name}{' '}
              <span className="note">· {m.file.name}</span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
