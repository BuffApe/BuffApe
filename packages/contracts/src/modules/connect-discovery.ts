import { z } from 'zod';
import { zId } from '../common.ts';
import { route } from '../route.ts';
import { getAccount } from './identity.ts';

/** Installed capabilities, never a person's contact details or provider settings. */
export const ProductDescription = z.object({
  packages: z.array(
    z.object({
      key: z.string(),
      offers: z.array(z.string()),
      uses: z.array(z.string()),
      routes: z.array(
        z.object({
          key: z.string(),
          kind: z.enum(['action', 'read']),
          description: z.string(),
          mcp: z.boolean(),
          closedBecause: z.string().nullable(),
          offeredBy: z.array(z.string()),
          usedBy: z.array(z.string()),
        }),
      ),
    }),
  ),
  channels: z.array(
    z.object({
      key: z.string(),
      module: z.string(),
      consent: z.string().nullable(),
      action: z.string().nullable(),
    }),
  ),
});
export type ProductDescription = z.infer<typeof ProductDescription>;

export const describeProduct = route({
  method: 'GET',
  path: '/v1/connect/product',
  person: true,
  response: ProductDescription,
  name: 'describe_product',
  mcp: true,
  carries: [],
  description:
    'Discover the installed packages, their actions and reads with AI descriptions, extension offers and uses, and sending channels. Returns keys and capability metadata only, never contact details. Installed channels do not guarantee delivery or provider health.',
});

export const listReachable = route({
  method: 'GET',
  path: '/v1/admin/accounts/:accountId/people/:userId/channels',
  params: z.object({ accountId: zId, userId: zId }),
  response: z.object({ channels: z.array(z.string()) }),
  // People uses this same gate. A member or a machine without it cannot inspect a person.
  roles: getAccount.roles,
  audit: 'sensitive-read',
  name: 'list_reachable',
  mcp: true,
  carries: [],
  description:
    'For one account member by accountId and userId, list the installed channel keys whose mapped account consent that person gave is still in force. Requires the People read role; returns no address, phone, consent evidence or profile consent. Reads only: it never gives or withdraws consent, and is not permission to send.',
});
