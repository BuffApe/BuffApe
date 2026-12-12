import { route, zId, zLocale } from '@buffcore/contracts';
import { CONTENT_ACTIONS, ContentRedirect, zPath } from '@buffcore/contracts/content';
import { z } from 'zod';

/**
 * Redirects' and the default share image's routes. `update_redirects` takes its roles, MCP door
 * and action mark from contract 4: `update_redirects` is an editor's high-risk write (a machine's
 * call meets Draft), `set_share_image` an editor's low-risk one (a machine's call meets Ask first).
 */

const BASE = '/v1/admin/ext/publish';

const Redirect = z.object({
  from: zPath,
  to: z.string().nullable(),
  /** The record a move left it for; null for a person's. */
  record: zId.nullable(),
});

export const updateRedirects = route({
  name: 'update_redirects',
  roles: CONTENT_ACTIONS.update_redirects.roles,
  action: CONTENT_ACTIONS.update_redirects.action,
  mcp: true,
  method: 'POST',
  path: `${BASE}/redirects`,
  body: z.object({
    locale: zLocale,
    add: z
      .array(ContentRedirect.pick({ from: true, to: true }))
      .max(100)
      .default([]),
    remove: z.array(zPath).max(100).default([]),
  }),
  response: z.object({ redirects: z.array(Redirect) }),
  description:
    'Add or remove permanent redirects in one language, then list them all (yours, and those moved pages left). `from` and `to` are paths in that language without its prefix (`/docs/old` to `/docs/new`). A redirect leads to a path on this site only, in one hop: it is refused when it would loop, lead to another redirect or off the site, or start where a live page is. Send an empty `add` and `remove` to only list them.',
});

export const setShareImage = route({
  name: 'set_share_image',
  roles: CONTENT_ACTIONS.set_share_image.roles,
  action: CONTENT_ACTIONS.set_share_image.action,
  mcp: true,
  method: 'PUT',
  path: `${BASE}/share-image`,
  body: z.object({ uploadId: zId.nullable() }),
  response: z.object({ uploadId: zId.nullable() }),
  description:
    'Set the picture every page’s share card shows when the page names none: an upload in the media library, or null for none. While set, it can’t be removed from the library.',
});
