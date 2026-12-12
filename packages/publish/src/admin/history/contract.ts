// History's routes (contract 4: `list_versions`, `get_version`, `restore_version`), shared by the
// server (`access/routes.ts` binds them) and the admin's history screen.
import { route, zId } from '@buffcore/contracts';
import {
  CONTENT_ACTIONS,
  ContentRecordDetail,
  RecordContent,
  RestoreVersionBody,
} from '@buffcore/contracts/content';
import { z } from 'zod';

const BASE = '/v1/admin/ext/publish/records';
const record = z.object({ itemId: zId });

/** One version of a record in its history: `listVersions`'s `VersionEntry`. */
export const VersionEntry = z.object({
  versionId: zId,
  versionNo: z.number().int(),
  state: z.enum(['draft', 'live', 'previous']),
  savedBy: z.string(),
  savedAt: z.string(),
  publishedAt: z.string().nullable(),
  title: z.string(),
  path: z.string(),
  changes: z
    .object({
      title: z.boolean(),
      path: z.boolean(),
      blocks: z.object({ added: z.number(), removed: z.number(), changed: z.number() }),
    })
    .nullable(),
});
export type VersionEntryRow = z.infer<typeof VersionEntry>;

export const listVersions = route({
  name: 'list_versions',
  roles: CONTENT_ACTIONS.list_versions.roles,
  mcp: true,
  method: 'GET',
  path: `${BASE}/:itemId/versions`,
  params: record,
  response: z.object({ items: z.array(VersionEntry) }),
  description:
    'List a record’s versions, newest first: each one’s state (draft, live or previous), who saved it and when, and what changed from the one before (title, path, blocks added, removed or changed).',
});

export const getVersion = route({
  name: 'get_version',
  roles: CONTENT_ACTIONS.get_version.roles,
  mcp: true,
  method: 'GET',
  path: `${BASE}/:itemId/versions/:versionId`,
  params: z.object({ itemId: zId, versionId: zId }),
  response: z.object({ versionId: zId, versionNo: z.number().int(), content: RecordContent }),
  description:
    'Read one version of a record: its title, path, fields and body of blocks, at this release’s block versions. Use it to compare an old version with the draft before restoring it.',
});

export const restoreVersion = route({
  name: 'restore_version',
  roles: CONTENT_ACTIONS.restore_version.roles,
  mcp: true,
  action: CONTENT_ACTIONS.restore_version.action,
  method: 'POST',
  path: `${BASE}/:itemId/restore`,
  params: record,
  body: RestoreVersionBody,
  response: ContentRecordDetail,
  description:
    'Make an old version the record’s draft again, at the draft revision you read; history is kept and nothing is public until the draft publishes. A newer draft is replaced only with `replaceDraft: true`; a first try without it is refused, naming that draft.',
});
