import { ok, route, zId } from '@buffcore/contracts';
import { z } from 'zod';
import { localPath } from './settings.ts';

const admin = {
  roles: ['owner'],
  closedBecause: 'Affiliate personal data and money are for the Owner in the console.',
} as const;
const human = { roles: ['owner'], action: { risk: 'high', alwaysHuman: true }, mcp: true } as const;
const affiliateId = z.object({ affiliateId: zId });
export const month = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
  .refine((v) => !v.startsWith('0000'));
const period = z.object({ month });
export const StatementRow = z.object({
  affiliateId: zId.nullable(),
  lineType: z.string(),
  currency: z.string(),
  accrued: z.number().int(),
  reversed: z.number().int(),
  total: z.number().int(),
});

export const click = route({
  method: 'GET',
  path: '/v1/ext/affiliates/links/:code',
  access: 'public',
  limit: { tries: 30, seconds: 60 },
  params: z.object({ code: z.string().regex(/^[a-zA-Z0-9_-]{8,64}$/) }),
  query: z.object({ to: localPath.optional() }),
  response: z.object({ location: z.string(), cookie: z.string() }),
  name: 'click',
  description:
    'Count a browser click, set its signed referral cookie and redirect to the product app.',
  closedBecause: 'A browser navigation, with a first-party referral cookie.',
});
export const createAffiliate = route({
  ...human,
  method: 'POST',
  path: '/v1/admin/ext/affiliates/affiliates',
  body: z.object({ email: z.email().max(254), accountId: zId.optional() }),
  response: z.object({ id: zId }),
  carries: ['contact'],
  name: 'create_affiliate',
  description:
    'Create an affiliate from their contact address and optional account. A person must approve this action.',
});
export const closeAffiliate = route({
  ...human,
  method: 'POST',
  path: '/v1/admin/ext/affiliates/affiliates/:affiliateId/close',
  params: affiliateId,
  response: ok,
  name: 'close_affiliate',
  description:
    'Close an affiliate to new referrals and commissions. Existing refund reversals remain in the books.',
});
export const createLink = route({
  ...human,
  method: 'POST',
  path: '/v1/admin/ext/affiliates/affiliates/:affiliateId/links',
  params: affiliateId,
  body: z.object({ placement: z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/) }),
  response: z.object({ code: z.string(), url: z.string() }),
  name: 'create_link',
  description:
    'Make a tagged link for an active affiliate. Returns its code and the product API navigation URL.',
});
export const publishTerms = route({
  ...human,
  method: 'POST',
  path: '/v1/admin/ext/affiliates/terms/publish',
  response: z.object({ id: zId }),
  name: 'publish_terms',
  description:
    'Publish the configured rates and duration for future referrals. Existing sellers keep their agreed rates.',
});
export const registerClient = route({
  ...human,
  method: 'POST',
  path: '/v1/admin/ext/affiliates/affiliates/:affiliateId/clients',
  params: affiliateId,
  body: z.object({ accountId: zId }),
  response: ok,
  name: 'register_client',
  description:
    'Assign an existing account to an affiliate as seller of record once, after a person approves it.',
});
export const getStatement = route({
  ...admin,
  audit: 'sensitive-read',
  method: 'GET',
  path: '/v1/admin/ext/affiliates/affiliates/:affiliateId/statement',
  params: affiliateId,
  query: period,
  response: z.object({ rows: z.array(StatementRow) }),
  name: 'get_statement',
  description:
    'Read one affiliate monthly statement in UTC, grouped by line type and currency, without customer names.',
});
export const exportPayouts = route({
  ...admin,
  audit: 'sensitive-read',
  method: 'GET',
  path: '/v1/admin/ext/affiliates/payouts/export',
  query: period,
  response: z.object({ csv: z.string() }),
  name: 'export_payouts',
  description:
    'Export monthly affiliate totals as CSV for the Owner to review before manual payment. Sends no money.',
});
export const approvePayout = route({
  ...admin,
  method: 'POST',
  path: '/v1/admin/ext/affiliates/affiliates/:affiliateId/payouts',
  action: { risk: 'high', alwaysHuman: true },
  params: affiliateId,
  body: z.object({ month, currency: z.string().regex(/^[a-z]{3}$/) }),
  response: ok,
  name: 'approve_payout',
  description:
    'Record the Owner approval of a monthly payout for manual payment. Silent mode refuses every approval.',
});
