import type { Me } from '@buffcore/contracts/identity';
import type { ComponentType } from 'react';
import type { IconName } from './components/icons.ts';

/** A screen in the rail. Labels are translation keys. */
export interface AdminScreen {
  key: string;
  path: `/${string}`;
  label: string;
  icon?: IconName;
  /** Who may open it; Owner always may. No roles: every operator. */
  roles?: readonly string[];
  /**
   * Instead of roles, who may open it by what `GET /v1/me` says (Approvals: a rule's approvers);
   * to anyone else it isn't shown at all. The server still checks every call.
   */
  shown?: (me: Me) => boolean;
  /** The screen triggers a named sensitive read: it shows the audit line. */
  audit?: boolean;
  /** The container: reads its data with `useAdmin().api` and renders its view. */
  screen: ComponentType;
}

/** A rail section. Products register theirs; core sections come after them. */
export interface AdminSection {
  key: string;
  /** A translation key. None: one screen shown on its own, without a title (Overview, Analytics). */
  label?: string;
  /**
   * A translation key: the group it sits under in the rail (`admin.rail.group.system` joins
   * BuffCore's System). None: ungrouped, first in the rail, where it was before groups.
   */
  group?: string;
  items: readonly AdminScreen[];
}

export const canUse = (roles: readonly string[], screen: Pick<AdminScreen, 'roles'>): boolean =>
  roles.includes('owner') || !screen.roles || screen.roles.some((r) => roles.includes(r));

/** Whether the signed-in operator may open the screen: `shown` decides when given, else its roles. */
export const opens = (me: Me, screen: Pick<AdminScreen, 'roles' | 'shown'>): boolean =>
  screen.shown ? screen.shown(me) : canUse(me.operator?.roles ?? [], screen);

export interface PlacedScreen extends AdminScreen {
  section: AdminSection;
  /** `<section>.<screen>`: sent as `x-ape-screen` and recorded in the audit log. */
  id: string;
}

export function placeScreens(sections: readonly AdminSection[]): PlacedScreen[] {
  return sections.flatMap((section) =>
    section.items.map((item) => ({ ...item, section, id: `${section.key}.${item.key}` })),
  );
}
