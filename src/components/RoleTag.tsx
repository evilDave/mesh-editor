import { ROLE_TINT, type CompareRole } from '../lib/compare';

export const tintStyle = (role: CompareRole) => ({ '--tint': ROLE_TINT[role] }) as React.CSSProperties;

export function RoleTag({ role }: { role: CompareRole }) {
  return (
    <span className="role-tag" style={tintStyle(role)}>
      {role.toUpperCase()}
    </span>
  );
}
