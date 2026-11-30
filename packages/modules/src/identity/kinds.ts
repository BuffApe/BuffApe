import { ACTOR_KINDS } from '@buffcore/contracts';
import type { Me } from '@buffcore/contracts/identity';
import {
  ACTOR_KINDS_REGISTRY,
  type ActorKindDef,
  type Ctx,
  hookPoint,
  registry,
  type Subject,
} from '@buffcore/server';

/**
 * Who may act, beyond the kernel's five kinds (the kernel contract §8): a package adds a closed
 * kind here (`devices` adds `device` and `profile`). An added kind reaches public routes and
 * routes that name it (`actors`), never passes a member's or an operator's check, may act for one
 * account (`accountId`), and carries its own data in `actor.claims`, read through its package.
 */
export const actorKinds = registry<ActorKindDef>(ACTOR_KINDS_REGISTRY, {
  check: (kind, key) => {
    if ((ACTOR_KINDS as readonly string[]).includes(key)) return 'it is one of the kernel’s kinds';
    if (!/^[a-z][a-z0-9_]*$/.test(key)) return 'name it in lower case, e.g. "kiosk"';
    if (kind.header !== undefined && !/^[a-z][a-z0-9-]*$/i.test(kind.header))
      return 'name its header in letters, digits and dashes, e.g. "x-acme-kiosk"';
    return kind.description ? undefined : 'describe it';
  },
});

/** What a preview shows of its subject, as its app reads it in `GET /v1/me`. */
export type PreviewShown = NonNullable<NonNullable<Me['preview']>['profile']>;

type ShowSubject = (ctx: Ctx, subject: Subject) => Promise<PreviewShown | null>;

/**
 * What a preview may show of a subject, answered by the package that owns its type (`profiles`:
 * a test profile, synthetic data only); null when it may show none. Read on each call, so a
 * subject deleted since is gone.
 */
export const previewSubject = hookPoint<ShowSubject>('identity.previewSubject', 'first');

/**
 * Whether an operator with these roles approves calls a rule holds for a person, answered by the
 * package that holds them (`rules`), so `GET /v1/me` can say so and the console show Approvals.
 */
export const approves = hookPoint<(ctx: Ctx, roles: readonly string[]) => Promise<boolean>>(
  'identity.approves',
  'first',
);
