// The media library's routes (contract 4: `upload_media`, `list_media`, `set_media_alt`,
// `remove_media`), shared by the server (`access/routes.ts` binds them) and the admin's screens.
import { ok, route, zId } from '@buffcore/contracts';
import {
  CONTENT_ACTIONS,
  ListMediaQuery,
  RemoveMediaBody,
  SetMediaAltBody,
  UploadMediaBody,
} from '@buffcore/contracts/content';
import { UPLOAD_STATUSES } from '@buffcore/contracts/uploads';
import { z } from 'zod';

const BASE = '/v1/admin/ext/publish/media';
const medium = z.object({ uploadId: zId });

/** A medium in the library: the library's `MediaItem`. */
export const MediaRow = z.object({
  uploadId: zId,
  alt: z.string(),
  decorative: z.boolean(),
  title: z.string().nullable(),
  type: z.string(),
  status: z.enum(UPLOAD_STATUSES),
  size: z.number().nullable(),
  createdAt: z.string(),
  usedBy: z.object({
    count: z.number().int(),
    records: z.array(
      z.object({
        itemId: zId,
        kind: z.string(),
        locale: z.string(),
        title: z.string(),
        path: z.string(),
        versions: z.array(z.enum(['draft', 'live'])),
      }),
    ),
  }),
});
export type MediaRow = z.infer<typeof MediaRow>;

export const uploadMedia = route({
  name: 'upload_media',
  roles: CONTENT_ACTIONS.upload_media.roles,
  mcp: true,
  action: CONTENT_ACTIONS.upload_media.action,
  method: 'POST',
  path: BASE,
  body: UploadMediaBody,
  response: MediaRow,
  description:
    'Add an uploaded file (an upload of kind `content_media`) to the media library with its alt text, or marked decorative. Adding it again replaces its description.',
});

export const listMedia = route({
  name: 'list_media',
  roles: CONTENT_ACTIONS.list_media.roles,
  mcp: true,
  method: 'GET',
  path: BASE,
  query: ListMediaQuery,
  response: z.object({ items: z.array(MediaRow) }),
  description:
    'List the media library, newest first: each file with its alt text, type, size and the records using it. With `missingAlt=true`, only files with no alt text that aren’t decorative.',
});

export const setMediaAlt = route({
  name: 'set_media_alt',
  roles: CONTENT_ACTIONS.set_media_alt.roles,
  mcp: true,
  action: CONTENT_ACTIONS.set_media_alt.action,
  method: 'PUT',
  path: `${BASE}/:uploadId/alt`,
  params: medium,
  body: SetMediaAltBody,
  response: MediaRow,
  description:
    'Set a medium’s alt text, or mark it decorative (its alt text then empty). New image blocks take it; images already placed keep their own.',
});

export const removeMedia = route({
  name: 'remove_media',
  roles: CONTENT_ACTIONS.remove_media.roles,
  mcp: true,
  action: CONTENT_ACTIONS.remove_media.action,
  method: 'POST',
  path: `${BASE}/:uploadId/remove`,
  params: medium,
  body: RemoveMediaBody,
  response: ok,
  description:
    'Take a medium out of the library and delete its file. Refused while any record’s draft or live version uses it, naming those records.',
});
