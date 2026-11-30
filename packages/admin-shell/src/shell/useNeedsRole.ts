// The reason shown when an operator's roles don't cover a screen.
import { useT } from '@buffcore/i18n/react';
import { useFormat, useRoleLabel } from '../hooks.ts';
import type { PlacedScreen } from '../registry.ts';

export function useNeedsRole() {
  const t = useT();
  const f = useFormat();
  const roleLabel = useRoleLabel();
  return (screen: PlacedScreen) =>
    t('admin.access.needsRole', { roles: f.list((screen.roles ?? []).map(roleLabel)) });
}
