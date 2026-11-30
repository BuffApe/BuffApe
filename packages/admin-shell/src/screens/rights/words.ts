// How the rights screens name things: a role, what a right gives, and where it holds.
import { useT } from '@buffcore/i18n/react';
import type { PersonRight, RightsData, RightsDraft, RightsRole } from './types.ts';

export const OWNER = 'owner';

/** `type:id`, the value a part has in a picker; `''` is the whole account. */
export const whereOf = (part?: { type: string; id: string }) =>
  part ? `${part.type}:${part.id}` : '';

export function useRightWords({
  actions,
  roles,
  parts,
}: Pick<RightsData, 'actions' | 'roles' | 'parts'>) {
  const t = useT();
  const role = (key: string) => roles.find((r) => r.key === key);
  /** A role's title; `''` is a person with single rights only, and no account role. */
  const roleTitle = (key: string) =>
    key === '' ? t('admin.rights.noRole') : (role(key)?.title ?? key);
  /** What a right gives: an action's title, or a role's. */
  const gives = (key: string) =>
    actions.find((a) => a.key === key)?.title ?? t('admin.rights.asRole', { role: roleTitle(key) });
  const where = (part?: PersonRight['part']) => {
    if (!part) return t('admin.rights.wholeAccount');
    return parts.find((p) => whereOf(p) === whereOf(part))?.title ?? part.id;
  };
  const right = (r: PersonRight) =>
    t('admin.rights.rightOn', { gives: gives(r.gives), where: where(r.part) });
  return {
    roleTitle,
    gives,
    where,
    right,
    /** What saving a person's rights says first: their role, and each right they will hold besides. */
    asked: (draft: RightsDraft) => [
      t('admin.rights.ask.role', { role: roleTitle(draft.role) }),
      ...draft.rights.map((r) => t('admin.rights.ask.right', { right: right(r) })),
    ],
    /** How much a role gives, in a few words: every right, or how many actions. */
    holds: (r: RightsRole) =>
      r.key === OWNER
        ? t('admin.rights.everyRight')
        : t('admin.rights.actionsOf', { count: r.actions.length, total: actions.length }),
  };
}
