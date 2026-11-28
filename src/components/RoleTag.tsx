import { MULTI_TINT, ROLE_TINT, type CompareRole } from '../lib/compare';

export const tintStyle = (role: CompareRole) => ({ '--tint': ROLE_TINT[role] }) as React.CSSProperties;

export const multiTintStyle = (latest: boolean) =>
  ({ '--tint': latest ? MULTI_TINT.latest : MULTI_TINT.other }) as React.CSSProperties;

export function RoleTag({ role }: { role: CompareRole }) {
  return (
    <span className="role-tag" style={tintStyle(role)}>
      {role.toUpperCase()}
    </span>
  );
}

export function PlusTag({ latest }: { latest: boolean }) {
  return (
    <span className="role-tag" style={multiTintStyle(latest)}>
      +
    </span>
  );
}
