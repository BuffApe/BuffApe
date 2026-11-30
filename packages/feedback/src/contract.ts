// The feedback extension's routes, shared by its server, its admin section and its app screen. An
// extension's routes live under /v1/ext/<key>/, and the console's under /v1/admin/ext/<key>/.
import { cursorQuery, ok, page, route, zId } from '@buffcore/contracts';
import { z } from 'zod';

/** One piece of feedback, as the console reads it. */
export const FeedbackItem = z.object({
  id: zId,
  text: z.string(),
  sentAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
});
export type FeedbackItem = z.infer<typeof FeedbackItem>;

export const sendFeedback = route({
  method: 'POST',
  path: '/v1/ext/feedback/items',
  body: z.object({ text: z.string().trim().min(1).max(2000) }),
  response: z.object({ id: zId, sentAt: z.iso.datetime() }),
  name: 'send',
  description: 'A member sends the team feedback about the product, in their own words.',
  closedBecause: "A person's app session",
});

export const listFeedback = route({
  method: 'GET',
  path: '/v1/admin/ext/feedback/items',
  query: cursorQuery,
  response: page(FeedbackItem),
  roles: ['owner'],
  name: 'list_items',
  audit: 'sensitive-read',
  carries: ['content'],
  description: "Members' feedback, newest first. Opening it is an audited sensitive read.",
  closedBecause: "An operator's console action",
});

export const closeFeedback = route({
  method: 'POST',
  path: '/v1/admin/ext/feedback/items/:itemId/close',
  params: z.object({ itemId: zId }),
  response: ok,
  roles: ['owner'],
  name: 'close_item',
  action: { risk: 'low' },
  mcp: true,
  description:
    'Close one piece of feedback once it is handled. A machine or an agent may close it without asking (the default rule).',
});
