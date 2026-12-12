import type { ContentActionName } from '@buffcore/contracts/content';
import { type Ctx, handle } from '@buffcore/server';
import * as h from '../admin/history/contract.ts';
import * as m from '../admin/media/contract.ts';
import { restoreVersion } from '../history/restore.ts';
import { getVersionBody, listVersions } from '../history/versions.ts';
import { addMedia, listMedia, setAltText } from '../media/library.ts';
import { removeMedia } from '../media/remove.ts';
import { navigationRoute } from '../nav/routes.ts';
import { publishRecord, unpublishRecord } from '../records/publish.ts';
import { scheduleRecord } from '../records/schedule.ts';
import { createRecord, updateRecord } from '../records/write.ts';
import { redirectsRoute, shareImageRoute } from '../seo/index.ts';
import * as transfer from '../transfer/contract.ts';
import { exportRecords } from '../transfer/export.ts';
import { importRecords } from '../transfer/import.ts';
import { deleteRecord, listRecords, readRecord, rollBackRecord } from './actions.ts';
import * as c from './contract.ts';
import { listRequests, requestPublish } from './request.ts';

/**
 * What an action's AI draft says it changes and how to undo it (`publish.effects.<name>`,
 * `publish.undo.<name>`), for a person deciding a machine's or an agent's call.
 */
const says = (name: string, undo = true) => ({
  describe: async (_input: unknown, ctx: Ctx) => ({
    effects: [ctx.t(`publish.effects.${name}`)],
    undo: undo ? ctx.t(`publish.undo.${name}`) : null,
  }),
});

export const routes = [
  handle(c.listRecords, ({ query }, ctx) => listRecords(ctx, query)),
  handle(c.getRecord, ({ params }, ctx) => readRecord(ctx, params.itemId)),
  handle(c.createRecord, ({ body }, ctx) => createRecord(ctx, body), says('create_record')),
  handle(
    c.updateRecord,
    ({ params, body }, ctx) => updateRecord(ctx, params.itemId, body),
    says('update_record'),
  ),
  handle(
    c.publishRecord,
    ({ params, body }, ctx) => publishRecord(ctx, params.itemId, body),
    says('publish_record'),
  ),
  handle(
    c.unpublishRecord,
    ({ params }, ctx) => unpublishRecord(ctx, params.itemId),
    says('unpublish_record'),
  ),
  handle(
    c.scheduleRecord,
    ({ params, body }, ctx) => scheduleRecord(ctx, params.itemId, body),
    says('schedule_record'),
  ),
  handle(
    c.rollBackRecord,
    ({ params }, ctx) => rollBackRecord(ctx, params.itemId),
    says('roll_back_record'),
  ),
  handle(c.deleteRecord, ({ params, body }, ctx) => deleteRecord(ctx, params.itemId, body)),
  handle(
    c.requestPublish,
    ({ params, body }, ctx) => requestPublish(ctx, params.itemId, body),
    says('request_publish', false),
  ),
  handle(c.listRequests, ({ query }, ctx) => listRequests(ctx, query)),
  handle(transfer.exportRecords, ({ query }, ctx) => exportRecords(ctx, query)),
  handle(transfer.importRecords, ({ body }, ctx) => importRecords(ctx, body), {
    // A dry run saves nothing; a confirmed import writes drafts from the files it names.
    describe: async ({ body }, ctx) =>
      body.confirm
        ? {
            effects: [ctx.t('publish.effects.import_records', { files: body.files.length })],
            undo: ctx.t('publish.undo.import_records'),
          }
        : { effects: [ctx.t('publish.effects.import_records_dry')], undo: null },
  }),
  redirectsRoute,
  shareImageRoute,
  navigationRoute,
  // History (CT11) and the media library (CT12).
  handle(h.listVersions, async ({ params }, ctx) => ({
    items: await listVersions(ctx.app, ctx.em, params.itemId),
  })),
  handle(h.getVersion, ({ params }, ctx) =>
    getVersionBody(ctx.app, ctx.em, params.itemId, params.versionId),
  ),
  handle(
    h.restoreVersion,
    ({ params, body }, ctx) => restoreVersion(ctx, params.itemId, body),
    says('restore_version'),
  ),
  handle(m.uploadMedia, ({ body }, ctx) => addMedia(ctx, body), says('upload_media')),
  handle(m.listMedia, async ({ query }, ctx) => ({ items: await listMedia(ctx, query) })),
  handle(
    m.setMediaAlt,
    ({ params, body }, ctx) => setAltText(ctx, params.uploadId, body),
    says('set_media_alt'),
  ),
  handle(
    m.removeMedia,
    async ({ params }, ctx) => {
      await removeMedia(ctx, params.uploadId);
      return { ok: true as const };
    },
    says('remove_media', false),
  ),
];

/**
 * Contract 4's actions whose storage another slice brings: each binds its route there, with the
 * roles, door and dial `CONTENT_ACTIONS` gives it. Until then no door offers them.
 */
export const LATER: Readonly<Partial<Record<ContentActionName, string>>> = {};
