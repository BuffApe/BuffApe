import { fillPath } from '@buffcore/contracts';
import { UPLOAD_PATH, UploadTarget } from '@buffcore/contracts/uploads';
import { type App, AppError, type Ctx, type FastifyInstance } from '@buffcore/server';
import { productUploader, type UploadOwner, uploadOwner } from './access.ts';
import { acceptedType, fileLimit, type UploadKind, uploadsConfig } from './config.ts';
import { createUpload } from './create.ts';
import { tooLarge, typeRefused } from './errors.ts';

export { createUpload } from './create.ts';

/** The owner each upload request was admitted for, from its `onRequest` check to its handler. */
const admitted = new WeakMap<object, { owner: UploadOwner; type: string }>();

/**
 * `POST /v1/uploads/<kind>` for each kind the product declares: the file's bytes as the body.
 * Who may upload, and the type, are checked before the body is read; the kind's cap stops the
 * body as it arrives. Each kind is a scope of its own, so its body parser (any type, as bytes)
 * and its "too large" answer touch no other route.
 */
export async function uploadRoutes(fastify: FastifyInstance, app: App): Promise<void> {
  for (const [key, kind] of Object.entries(uploadsConfig(app).kinds)) {
    // Not awaited: loaded with the rest at `ready`, as the server's other scopes are.
    fastify.register(async (scope) => {
      scope.removeAllContentTypeParsers();
      scope.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) =>
        done(null, body),
      );
      // Fastify's own "too large" becomes this kind's, with its cap; the server answers either.
      scope.setErrorHandler((error: { code?: unknown }) => {
        throw error.code === 'FST_ERR_CTP_BODY_TOO_LARGE' ? tooLarge(kind.maxMb) : error;
      });
      scope.post(
        fillPath(UPLOAD_PATH, { kind: key }),
        {
          bodyLimit: fileLimit(kind),
          onRequest: async (request) => {
            const type = request.headers['content-type'];
            admitted.set(request, await admit(request.ctx, request.query, type, kind));
          },
        },
        async (request) => {
          const target = admitted.get(request);
          const bytes = request.body;
          if (!target || !(bytes instanceof Uint8Array) || bytes.length === 0) {
            throw new AppError('bad_request');
          }
          return createUpload(request.ctx, key, target.owner, { bytes, type: target.type });
        },
      );
    });
  }
}

/** Who the upload is for, once the caller may upload and the type is one the kind takes. */
async function admit(ctx: Ctx, query: unknown, contentType: string | undefined, kind: UploadKind) {
  const target = UploadTarget.safeParse(query);
  if (!target.success) throw new AppError('bad_request');
  const owner =
    kind.owner === 'product' ? productUploader(ctx, kind) : await uploadOwner(ctx, target.data);
  const type = acceptedType(kind, contentType);
  if (!type) throw typeRefused(kind.types);
  return { owner, type };
}
