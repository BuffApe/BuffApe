// The display-ID lookup (`connect`): the record a display ID names, as its type and ID only, so a
// machine given one (by a person, or from the inbox list) can call an offered action on it.
// Re-exported from `@buffcore/contracts/connect`.
import { z } from 'zod';
import { route } from '../route.ts';

/** A display ID: a prefix, a dash and a code, e.g. `IN-7KQ2MD`, or a product's own like `L-2291`. */
export const DISPLAY_ID = /^[A-Za-z0-9]+(-[A-Za-z0-9]+)+$/;

/** What a display ID names, and nothing more. */
export const DisplayIdTarget = z.object({
  /**
   * The record's type, from its entity's name in snake_case: `account`, `profile`, `inbox_item`,
   * `content_set`, `generation_run`, or one of the product's own.
   */
  type: z.string(),
  id: z.string(),
});
export type DisplayIdTarget = z.infer<typeof DisplayIdTarget>;

export const lookUpDisplayId = route({
  method: 'GET',
  path: '/v1/admin/display-ids/:displayId',
  params: z.object({
    displayId: z.string().trim().max(64).regex(DISPLAY_ID, 'a display ID like IN-7KQ2MD'),
  }),
  response: DisplayIdTarget,
  roles: ['owner'],
  name: 'look_up_display_id',
  mcp: true,
  description:
    "The record a display ID names (an inbox item's IN-…, a content set's CS-…, a generation run's GR-…, an account's or a profile's): its type and ID, and nothing else. Pass the ID to the tool that acts on it. Not found when no record has that display ID.",
});
