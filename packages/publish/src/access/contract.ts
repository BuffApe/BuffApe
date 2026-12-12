import { cursorQuery, ok, page, type RouteDef, route, zId, zLocale } from '@buffcore/contracts';
import {
  CONTENT_ACTIONS,
  type ContentActionDecl,
  type ContentActionName,
  ContentRecord,
  ContentRecordDetail,
  CreateRecordBody,
  DeleteRecordBody,
  PublishRecordBody,
  PublishRequestRow,
  RecordWithRequest,
  RequestPublishBody,
  RollBackRecordBody,
  ScheduleRecordBody,
  UnpublishRecordBody,
  UpdateRecordBody,
} from '@buffcore/contracts/content';
import { z } from 'zod';

/**
 * The records' routes (contract 4): one action each, behind the admin console, the API, MCP and
 * agents. Their keys are `publish.<name>` (the MCP tool `publish_<name>`); the roles, MCP door and
 * action mark come from `CONTENT_ACTIONS`, so the dial a machine meets follows the risk: Draft for
 * a high-risk action, Ask first for a low-risk one. `delete_record` is the Owner's, never a
 * machine's. `request_publish` is the admin prototype's "Ask an editor to publish".
 */

const BASE = '/v1/admin/ext/publish/records';
const record = z.object({ itemId: zId });

/** A route's roles, door and action mark, from contract 4. */
function declared<N extends ContentActionName>(
  name: N,
): { name: N } & Pick<RouteDef, 'roles' | 'action' | 'mcp' | 'closedBecause'> {
  const decl: ContentActionDecl = CONTENT_ACTIONS[name];
  return {
    name,
    roles: decl.roles,
    ...(decl.action ? { action: decl.action } : {}),
    ...(decl.mcp
      ? { mcp: true as const }
      : { closedBecause: 'Deleting a record and its versions is for the Owner, in the console.' }),
  };
}

export const listRecords = route({
  ...declared('list_records'),
  method: 'GET',
  path: BASE,
  query: cursorQuery.extend({
    kind: CreateRecordBody.shape.kind.optional(),
    locale: zLocale.optional(),
  }),
  response: page(ContentRecord),
  description:
    'List records (docs, posts, pages) newest first, with each one’s path, title and status; filter by kind or language. Use it to find a record’s ID before reading or changing it.',
});

export const getRecord = route({
  ...declared('get_record'),
  method: 'GET',
  path: `${BASE}/:itemId`,
  params: record,
  response: RecordWithRequest,
  description:
    'Read one record with the content of its draft, or of its live version when it has no draft, and its open request to publish, if any. `draftVersionId` (null with no draft) and `revision` (null with no draft) are what update sends as `baseVersionId` and `revision`, and what publish, schedule and a request send as `versionId` and `revision`. `versionId` is the version whose content is shown: the live one when there is no draft.',
});

export const createRecord = route({
  ...declared('create_record'),
  method: 'POST',
  path: BASE,
  body: CreateRecordBody,
  response: ContentRecordDetail,
  description:
    'Create a record as a draft at a path, with its title, fields and body of blocks. Nothing is public until an editor publishes it.',
});

export const updateRecord = route({
  ...declared('update_record'),
  method: 'PUT',
  path: `${BASE}/:itemId`,
  params: record,
  body: UpdateRecordBody,
  response: ContentRecordDetail,
  description:
    'Replace a record’s draft, or start one from its live version. Send the record’s `draftVersionId` and `revision` as you read them (`baseVersionId`, `revision`; both null when it has no draft); it is refused when another save came first. A save cancels the draft’s schedule.',
});

export const publishRecord = route({
  ...declared('publish_record'),
  method: 'POST',
  path: `${BASE}/:itemId/publish`,
  params: record,
  body: PublishRecordBody,
  response: ContentRecordDetail,
  description:
    'Publish a record’s draft now, at the revision you read: it goes live at its path, and a moved path leaves a redirect. Refused when the draft was saved since. Rolling it back undoes it.',
});

export const unpublishRecord = route({
  ...declared('unpublish_record'),
  method: 'POST',
  path: `${BASE}/:itemId/unpublish`,
  params: record,
  body: UnpublishRecordBody,
  response: ContentRecordDetail,
  description:
    'Take a published record down: its page goes away and its versions stay. Publishing it again brings it back.',
});

export const scheduleRecord = route({
  ...declared('schedule_record'),
  method: 'POST',
  path: `${BASE}/:itemId/schedule`,
  params: record,
  body: ScheduleRecordBody,
  response: ContentRecordDetail,
  description:
    'Set when a record’s draft publishes, or clear the time with `publishAt: null`, at the revision you read. A save to the draft afterwards cancels the schedule.',
});

export const rollBackRecord = route({
  ...declared('roll_back_record'),
  method: 'POST',
  path: `${BASE}/:itemId/roll-back`,
  params: record,
  body: RollBackRecordBody,
  response: ContentRecordDetail,
  description:
    'Put back the version that was live before the current one; when there was none, the record goes down. Its draft stays as it is. A record taken down is refused: publish it first.',
});

export const deleteRecord = route({
  ...declared('delete_record'),
  method: 'POST',
  path: `${BASE}/:itemId/delete`,
  params: record,
  body: DeleteRecordBody,
  response: ok,
  description:
    'Delete a record and every version of it, freeing its path. Confirm with the record’s path. It can’t be undone.',
});

export const requestPublish = route({
  ...declared('request_publish'),
  method: 'POST',
  path: `${BASE}/:itemId/request-publish`,
  params: record,
  body: RequestPublishBody,
  response: z.object({ itemId: zId, displayId: z.string() }),
  description:
    'Ask an editor to publish a record’s draft, with an optional note. Editors see it in their list of requests and on the record; publishing the record resolves it.',
});

export const listRequests = route({
  ...declared('list_requests'),
  method: 'GET',
  path: '/v1/admin/ext/publish/requests',
  query: cursorQuery,
  response: page(PublishRequestRow),
  description:
    'Open requests to publish, newest first: each record with the writer’s note, who asked (a person, or an API key’s ID) and when. Use it to find what waits for an editor.',
});
