import { Readable } from 'node:stream';
import { zId } from '@buffcore/contracts';
import { ADMIN_EXPORT_DOWNLOAD_PATH, EXPORT_DOWNLOAD_PATH } from '@buffcore/contracts/privacy';
import {
  type App,
  type Ctx,
  type FastifyInstance,
  forbidden,
  isAppError,
  notFound,
  throughDoor,
} from '@buffcore/server';
import { createStorage } from '@buffcore/storage';
import { isMemberOf, requireAccountOwner, requireOwner, requirePerson } from './access.ts';
import { PrivacyRequest } from './entities.ts';
import { exportExpired, exportNotReady } from './errors.ts';

type Door = 'member' | 'owner';

/**
 * Downloading a ready export: a ZIP, so outside the route schemas. Its account Owner reads
 * it from the app; the console's Owner reads any account's, with every try audited as a sensitive
 * read (refused ones as denied or error, as the server does for audited routes).
 */
export async function downloadRoutes(fastify: FastifyInstance, app: App): Promise<void> {
  const doors = [
    [EXPORT_DOWNLOAD_PATH, 'member'],
    [ADMIN_EXPORT_DOWNLOAD_PATH, 'owner'],
  ] as const;
  for (const [path, door] of doors) {
    fastify.get<{ Params: { requestId: string } }>(path, async (request, reply) => {
      const { ctx } = request;
      const id = request.params.requestId;
      const stream =
        door === 'owner'
          ? await audited(ctx, 'privacy.download_export', id, () => openExport(ctx, id, door))
          : await openExport(ctx, id, door);
      const day = new Date().toISOString().slice(0, 10);
      const name = `${app.product.name}-export-${day}.zip`.replace(/[^\w.-]/g, '-');
      return reply
        .type('application/zip')
        .header('content-disposition', `attachment; filename="${name}"`)
        .header('cache-control', 'no-store')
        .send(Readable.fromWeb(stream as never));
    });
  }
}

/** The export's file, for whoever the door lets in; refused with the reason otherwise. */
async function openExport(ctx: Ctx, requestId: string, door: Door) {
  // The ZIP holds every sensitive kind, outside the door rules: no key or MCP token opens it,
  // at either door.
  if (throughDoor(ctx.actor)) throw forbidden();
  if (door === 'owner') requireOwner(ctx.actor);
  const person = door === 'member' ? requirePerson(ctx.actor) : null;
  const row = zId.safeParse(requestId).success
    ? await ctx.em.findOne(PrivacyRequest, { id: requestId, type: 'export' })
    : null;
  if (!row || (person && !isMemberOf(person, row.accountId))) throw notFound();
  if (person) await requireAccountOwner(ctx, row.accountId);
  if (row.status === 'expired' || (row.expiresAt && row.expiresAt <= new Date())) {
    throw exportExpired;
  }
  if (row.status !== 'ready' || !row.fileKey) throw exportNotReady;
  const stream = await createStorage(ctx.app.env).get(row.fileKey);
  if (!stream) throw exportExpired;
  return stream;
}

/**
 * Audit the Owner's read: ok once the file is open (a read that can't be recorded isn't served),
 * denied or error when refused.
 */
async function audited(
  ctx: Ctx,
  action: string,
  objectId: string,
  read: () => Promise<ReadableStream<Uint8Array>>,
) {
  const audit = (result: 'ok' | 'denied' | 'error') =>
    ctx.app.hooks.call('server.audit', ctx, { action, objectType: 'request', objectId, result });
  let opened: ReadableStream<Uint8Array>;
  try {
    opened = await read();
  } catch (error) {
    const status = isAppError(error) ? error.status : 500;
    await audit(status === 401 || status === 403 ? 'denied' : 'error').catch(() => undefined);
    throw error;
  }
  await audit('ok').catch(async (error: unknown) => {
    await opened.cancel();
    throw error;
  });
  return opened;
}
