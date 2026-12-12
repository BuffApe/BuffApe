// The console's two routes for the starter drafts' notice: the pieces whose starters it hasn't
// shown yet, and closing it for a piece, after which it never shows again.
import { route } from '@buffcore/contracts';
import { CONTENT_ACTIONS } from '@buffcore/contracts/content';
import { z } from 'zod';

const BASE = '/v1/admin/ext/publish/starters';

export const StarterNotice = z.object({
  piece: z.string(),
  at: z.string(),
  made: z.array(
    z.object({ itemId: z.string(), title: z.string(), path: z.string(), template: z.string() }),
  ),
});
export type StarterNotice = z.infer<typeof StarterNotice>;

export const getStarters = route({
  name: 'get_starters',
  roles: CONTENT_ACTIONS.list_records.roles,
  method: 'GET',
  path: BASE,
  response: z.object({ starters: z.array(StarterNotice) }),
  description:
    'The starter drafts the studio made from each piece’s templates on the first run, for the pieces whose notice the console hasn’t closed yet.',
  closedBecause: 'A notice for the people who open the console.',
});

export const dismissStarters = route({
  name: 'dismiss_starters',
  roles: CONTENT_ACTIONS.list_records.roles,
  method: 'POST',
  path: `${BASE}/seen`,
  body: z.object({ piece: z.string().regex(/^[a-z][a-z0-9_]*$/) }),
  response: z.object({ ok: z.literal(true) }),
  description:
    'Close the starter drafts’ notice for one piece; the console never shows it again. The drafts stay as they are.',
  closedBecause: 'A notice for the people who open the console.',
});
