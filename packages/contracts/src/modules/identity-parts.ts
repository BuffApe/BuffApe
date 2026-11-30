import { z } from 'zod';
import { cursorQuery, ok, page, zId } from '../common.ts';
import { route } from '../route.ts';
import { RightPart } from './identity-rights.ts';

export const OfferPartInput = z.object({
  email: z.email().trim().max(320),
  expiresAt: z.iso.datetime().refine((at) => {
    const ms = Date.parse(at) - Date.now();
    return ms > 0 && ms <= 30 * 86_400_000;
  }),
});
export type OfferPartInput = z.infer<typeof OfferPartInput>;

/** No token or hash leaves the email delivery path. */
export const PartOffer = z.object({
  id: zId,
  accountId: zId,
  offeredBy: zId,
  part: RightPart,
  email: z.string(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export type PartOffer = z.infer<typeof PartOffer>;
export const PartOfferSummary = PartOffer.omit({ email: true });

const account = z.object({ accountId: zId });
const onPart = account.extend({ type: RightPart.shape.type, id: RightPart.shape.id });
const human = { risk: 'high', alwaysHuman: true } as const;
const closedBecause = 'Moving ownership is a person’s action.';

export const offerPart = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/parts/:type/:id/offers',
  params: onPart,
  body: OfferPartInput,
  response: PartOffer.extend({ emailSent: z.boolean() }),
  name: 'offer_part',
  action: human,
  carries: ['contact'],
  closedBecause,
  description: 'An account Owner offers one movable part to an email, for at most 30 days.',
});
export const revokePartOffer = route({
  method: 'POST',
  path: '/v1/accounts/:accountId/part-offers/:offerId/revoke',
  params: account.extend({ offerId: zId }),
  response: ok,
  name: 'revoke_part_offer',
  action: human,
  closedBecause,
  description: 'An account Owner revokes a pending offer to move one part.',
});
export const acceptPart = route({
  method: 'POST',
  path: '/v1/part-offers/accept',
  person: true,
  body: z.object({ token: z.string().regex(/^[a-f0-9]{64}$/), toAccountId: zId }),
  response: ok,
  name: 'accept_part',
  action: human,
  closedBecause,
  noReplay: true,
  description:
    'The offered email accepts once into an account they own. All rows move together and old part rights end.',
});
export const listPartOffers = route({
  method: 'GET',
  path: '/v1/accounts/:accountId/part-offers',
  params: account,
  query: cursorQuery.extend({ cursor: zId.optional() }),
  response: page(PartOfferSummary),
  name: 'list_part_offers',
  part: { type: 'account', param: 'accountId' },
  mcp: true,
  description: 'Pending, unexpired part offers in this account, without tokens or hashes.',
});
