// "Who can do what" from identity's answers (W9): whose account it is (`GET /v1/me`), and its
// rights (`GET /v1/accounts/:accountId/rights`) with the roles and areas in words. Pure: the
// screen reads, these map.
import { type AccountRights, type Me, setRights } from '@buffcore/contracts/identity';
import type { AddingRight, PersonRight, RightsData, RightsTab } from './types.ts';

/** The right that opens this screen: changing a person's rights in the account. */
export const CHANGE_RIGHTS = `identity.${setRights.name}`;

/** The account whose rights this person may change, their primary one first; none: no screen. */
export const rightsAccount = (me: Me) =>
  [...me.accounts]
    .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
    .find((a) => a.can?.includes(CHANGE_RIGHTS));

export interface RightsWords {
  /** A role's name: a preset's from the catalogs, one of the account's own by its key. */
  role: (key: string) => string;
  /** An area's name, from its package's key. */
  group: (key: string) => string;
}

export function rightsData(
  answer: AccountRights,
  words: RightsWords,
  selfId: string,
  tab: RightsTab,
): RightsData {
  return {
    tab,
    actions: answer.actions.map((a) => ({ ...a, group: words.group(a.key.split('.')[0] ?? '') })),
    roles: answer.roles.map((r) => ({ ...r, title: words.role(r.key) })),
    people: answer.people.map(({ name, ...p }) => ({ ...p, name: name ?? '' })),
    parts: answer.parts,
    selfId,
  };
}

/** A right picked in the sheet, as the route takes it: `where` is `''` or `type:id`. */
export function rightOf({ gives, where }: AddingRight): PersonRight {
  const at = where.indexOf(':');
  return at < 0
    ? { gives }
    : { gives, part: { type: where.slice(0, at), id: where.slice(at + 1) } };
}
