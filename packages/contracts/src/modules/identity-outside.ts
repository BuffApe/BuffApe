import { z } from 'zod';
import { ok, zId } from '../common.ts';
import { route } from '../route.ts';

/**
 * Outside sign-in providers (OAuth): an outside identity (the provider and its subject id) linked
 * to one person, whose token only the product's server code uses. Listed in `signIn.methods` and
 * set up in Admin › Services under the same key.
 */
export const OUTSIDE_PROVIDERS = ['github'] as const;
export type OutsideProvider = (typeof OUTSIDE_PROVIDERS)[number];

/** One linked identity, as staff and its person see it: never a token. */
export const OutsideIdentity = z.object({
  provider: z.string(),
  /** The provider's own id for the person (GitHub's numeric user id). */
  subject: z.string(),
  /** The scopes the person granted, as the provider named them. */
  scopes: z.array(z.string()),
  linkedAt: z.string(),
});
export type OutsideIdentity = z.infer<typeof OutsideIdentity>;

export const listOutsideIdentities = route({
  method: 'GET',
  path: '/v1/admin/users/:userId/identities',
  params: z.object({ userId: zId }),
  response: z.object({ items: z.array(OutsideIdentity) }),
  roles: ['owner'],
  name: 'list_outside_identities',
  audit: 'sensitive-read',
  description:
    "A person's linked outside identities (provider, subject id, scopes granted, when linked), never their tokens. Opening it is an audited read.",
  closedBecause: "An operator's console action",
});

export const unlinkOutsideIdentity = route({
  method: 'DELETE',
  path: '/v1/admin/users/:userId/identities/:provider',
  params: z.object({ userId: zId, provider: z.string().min(1).max(40) }),
  response: ok,
  roles: ['owner'],
  name: 'unlink_outside_identity',
  description:
    'Unlink one outside identity from a person: its token is revoked with the provider where it allows, and deleted here. The person signs in another way afterwards.',
  closedBecause: "An operator's console action",
});

export const disconnectOutside = route({
  method: 'DELETE',
  path: '/v1/me/identities/:provider',
  person: true,
  params: z.object({ provider: z.string().min(1).max(40) }),
  response: ok,
  name: 'disconnect_outside',
  description:
    "Disconnect the signed-in person's own outside identity: its token is revoked with the provider where it allows and deleted here. Refused when it is their only way to sign in.",
  closedBecause: "A person's app session",
});
