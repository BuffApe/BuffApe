import { ACTOR_KINDS } from '@buffcore/contracts';
import { throughDoor } from './access.ts';
import type { App } from './app.ts';
import type { Actor } from './module.ts';
import { entriesOf } from './registry.ts';

// Actor kinds packages add (the kernel contract §8). The kernel knows five kinds; a package adds a
// closed one through identity's `actorKinds` registry. A route admits one by naming it in `actors`.

/** Identity's registry of added kinds, by kind: `actorKinds.add({ <kind>: { description } })`. */
export const ACTOR_KINDS_REGISTRY = 'identity.actorKinds';

/** An actor kind a package adds. */
export interface ActorKindDef {
  /** What the kind is, for people and AI (`ape manifest`). */
  description: string;
  /**
   * The request header that carries its credential, if any: a request with it is never a member's,
   * even with a session cookie (identity steps aside for it).
   */
  header?: string;
  /**
   * How rules read its calls (AUTOMATION.md). `machines`, the default: a call to an action waits
   * for a person unless a rule lets machines run it, an always-human action always waits, and its
   * writes are audited. `people`: a person using the product through it, read as a member is.
   */
  rulesAs?: 'people' | 'machines';
  /**
   * The privacy subject type its `id` is, if it is one: a held call it asked for goes when that
   * subject is deleted, as well as with its account.
   */
  subject?: string;
}

const CORE: ReadonlySet<string> = new Set(ACTOR_KINDS);

/** An actor of a kind a package added: closed, it reaches only routes that name it. */
export const isAddedKind = (actor: Actor | null): boolean =>
  actor !== null && !CORE.has(actor.kind);

/** An added kind's definition (identity's registry); undefined for the kernel's kinds and for one no package registered. */
export function addedKindOf(app: App, actor: Actor | null): ActorKindDef | undefined {
  if (!actor || !isAddedKind(actor)) return undefined;
  const kinds = entriesOf(app, ACTOR_KINDS_REGISTRY) as ReadonlyMap<string, ActorKindDef>;
  return kinds.get(actor.kind);
}

/** Whether the caller acts as a machine for rules and the audit: through a door, or an added kind not read as people. */
export function actsAsMachine(app: App, actor: Actor | null): boolean {
  if (throughDoor(actor)) return true;
  return isAddedKind(actor) && addedKindOf(app, actor)?.rulesAs !== 'people';
}

/**
 * The actor a request authenticated as, refused when an added kind carries what only the kernel's
 * kinds may (memberships, roles, a door): an authenticator's mistake fails the request instead of
 * passing a member's or an operator's check anywhere.
 */
export function checkActor(actor: Actor | null): Actor | null {
  if (!actor || !isAddedKind(actor)) return actor;
  const {
    accountIds,
    actingAccountId,
    rightsOnlyAccountIds,
    roles,
    needsTwoFactor,
    via,
    credentialId,
  } = actor;
  const member = accountIds || rightsOnlyAccountIds || actingAccountId !== undefined;
  if (member || roles || needsTwoFactor !== undefined || via || credentialId) {
    throw new Error(`A "${actor.kind}" actor carries a member's or an operator's fields`);
  }
  return actor;
}
