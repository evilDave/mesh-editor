import { useCallback, useEffect, useRef, useState } from 'react';
import {
  makeLatest,
  toggleMulti,
  toggleRole,
  withAveraging,
  type CompareRole,
  type CompareSelection,
  type RoleKeys,
} from '../lib/compare';
import { isEditableKey } from '../lib/editable';

export const hasRoles = (roles: RoleKeys) => Boolean(roles.a || roles.b);
const NO_ROLES: RoleKeys = { a: null, b: null };
// Editable meshes are left behind when A and B carry over into an average
const averageableRoles = (roles: RoleKeys): RoleKeys => ({
  a: roles.a && !isEditableKey(roles.a) ? roles.a : null,
  b: roles.b && !isEditableKey(roles.b) ? roles.b : null,
});

/** Which mesh is shown, which are compared as A and B or averaged with +, and which one the pointer is over */
export function useSelection() {
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [roles, setRoles] = useState<RoleKeys>(NO_ROLES);
  const [multi, setMulti] = useState<string[]>([]);
  const [averaging, setAveraging] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const rolesRef = useRef(roles);
  const multiRef = useRef(multi);
  useEffect(() => {
    rolesRef.current = roles;
    multiRef.current = multi;
  }, [roles, multi]);
  const comparing = hasRoles(roles) || multi.length > 0;

  const applySelection = (next: CompareSelection) => {
    setRoles(next.roles);
    setMulti(next.multi);
    setAveraging(next.averaging);
  };

  /** Shows the mesh on its own, ending any comparison */
  const showOnly = (key: string) => {
    applySelection({ roles: NO_ROLES, multi: [], averaging });
    setSelectedKey(key);
  };

  /** Shows the mesh only when nothing is shown or compared, so new files never interrupt what the user is doing */
  const offer = useCallback((key: string | null) => {
    setSelectedKey((previous) => previous ?? (hasRoles(rolesRef.current) || multiRef.current.length ? null : key));
  }, []);

  /** Drops meshes that no longer exist; if the shown one goes and nothing is compared, the fallback is shown */
  const forget = (gone: (key: string) => boolean, fallback: string | null) => {
    const isGone = (key: string | null) => key !== null && gone(key);
    const remainingRoles: RoleKeys = {
      a: isGone(roles.a) ? null : roles.a,
      b: isGone(roles.b) ? null : roles.b,
    };
    const remainingMulti = multi.filter((key) => !isGone(key));
    applySelection({ roles: remainingRoles, multi: remainingMulti, averaging });
    if (isGone(selectedKey)) {
      setSelectedKey(hasRoles(remainingRoles) || remainingMulti.length ? null : fallback);
    }
  };

  // Clicking the shown mesh again only hides it while A or B remain to look at; A and B only ever appear as ghosts
  const select = (key: string) => {
    if (isEditableKey(key)) {
      showOnly(key);
      return;
    }
    if (multi.includes(key)) {
      setMulti(makeLatest(multi, key));
      return;
    }
    if (key === roles.a || key === roles.b) return;
    setSelectedKey((previous) => (previous === key && comparing ? null : key));
  };

  const assignRole = (role: CompareRole, key: string) => {
    const next = toggleRole(roles, role, key);
    setRoles(next);
    if (selectedKey === key && next[role] === key) setSelectedKey(null);
  };

  const toggleMultiMesh = (key: string) => {
    const next = toggleMulti({ roles: averageableRoles(roles), multi, averaging }, key);
    applySelection(next);
    if (selectedKey === key && [next.roles.a, next.roles.b, ...next.multi].includes(key)) setSelectedKey(null);
  };

  const switchAveraging = (on: boolean) =>
    applySelection(withAveraging({ roles: on ? averageableRoles(roles) : roles, multi, averaging }, on));

  const clear = () => {
    applySelection({ roles: NO_ROLES, multi: [], averaging });
    setSelectedKey(null);
  };

  return {
    selectedKey,
    roles,
    multi,
    averaging,
    comparing,
    hoveredKey,
    setHoveredKey,
    select,
    assignRole,
    toggleMulti: toggleMultiMesh,
    switchAveraging,
    clear,
    showOnly,
    offer,
    forget,
  };
}
