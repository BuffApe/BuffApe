import { Readable } from 'node:stream';
import { getUpload, UPLOAD_FILE_PATH } from '@buffcore/contracts/uploads';
import { type FastifyInstance, handle, notFound } from '@buffcore/server';
import { createStorage } from '@buffcore/storage';
import { readableUpload } from './access.ts';
import { toUpload } from './entities.ts';
import { notReady } from './errors.ts';
import { processedKey } from './files.ts';

/** How far an upload is, for a member of its account or a device acting as its profile. */
export const routes = [
  handle(getUpload, async ({ params }, ctx) =>
    toUpload(await readableUpload(ctx, params.uploadId)),
  ),
];

/**
 * The processed file, streamed from private storage to the same readers (outside the route
 * schemas: it is the file, not JSON). Never cached, and never run as a page: a file that is
 * HTML or SVG can't script the API's origin.
 */
export async function fileRoute(fastify: FastifyInstance): Promise<void> {
  fastify.get<{ Params: { uploadId: string } }>(UPLOAD_FILE_PATH, async (request, reply) => {
    const { ctx } = request;
    const row = await readableUpload(ctx, request.params.uploadId);
    if (row.status !== 'ready') throw notReady(row.status);
    const stream = await createStorage(ctx.app.env).get(processedKey(row.id));
    if (!stream) throw notFound();
    return reply
      .type(row.type)
      .header('cache-control', 'no-store')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox")
      .send(Readable.fromWeb(stream as never));
  });
}
