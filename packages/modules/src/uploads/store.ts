import { ACCOUNT_ID, type Ctx, extensionHandlerOf, has } from '@buffcore/server';
import { recordAudit } from '../audit/index.ts';
import { lockLiveAccount } from '../identity/index.ts';
import {
  acceptedType,
  fileLimit,
  type UploadFile,
  type UploadRef,
  uploadsConfig,
} from './config.ts';
import { createUpload, UploadStorageUnavailable } from './create.ts';

export interface StoreUploadInput extends UploadFile {
  accountId: string;
  kind: string;
  name: string;
}

export type StoreUploadResult =
  | UploadRef
  | {
      refused:
        | 'forbidden'
        | 'bad_input'
        | 'account'
        | 'kind'
        | 'type'
        | 'too_big'
        | 'storage_unavailable';
    };

/**
 * Keep received bytes as a private upload, within this handler's grant and transaction: an
 * account's, or, for a kind the product owns, no account's (`accountId` is then ignored), naming
 * the caller who stored it.
 */
export async function storeUpload(ctx: Ctx, input: StoreUploadInput): Promise<StoreUploadResult> {
  const handler = extensionHandlerOf(ctx);
  if (!handler) return { refused: 'forbidden' };
  const grant = ctx.app.composition.extensions.get(handler.key);
  const { accountId, kind, bytes, type, name } = input;
  if (!grant?.uploads?.includes(kind)) return { refused: 'forbidden' };
  const kinds = has(ctx.app, 'uploads') ? uploadsConfig(ctx.app).kinds : {};
  const config = Object.hasOwn(kinds, kind) && kinds[kind];
  const product = config && config.owner === 'product';
  if (!product) {
    if (typeof accountId !== 'string' || !ACCOUNT_ID.test(accountId))
      return { refused: 'bad_input' };
    if (handler.accountId !== undefined && handler.accountId !== accountId)
      return { refused: 'forbidden' };
  }
  if (!(bytes instanceof Uint8Array) || !bytes.byteLength || typeof name !== 'string')
    return { refused: 'bad_input' };
  if (!config) return { refused: 'kind' };
  const mediaType = typeof type === 'string' && acceptedType(config, type);
  if (!mediaType) return { refused: 'type' };
  if (bytes.byteLength > fileLimit(config)) return { refused: 'too_big' };
  if (!product && !(await lockLiveAccount(ctx.em, accountId))) return { refused: 'account' };
  const owner = product
    ? { accountId: null, profileId: null, uploadedBy: ctx.actor?.id ?? 'system' }
    : { accountId, profileId: null };
  try {
    const { id, profileId } = await createUpload(ctx, kind, owner, { bytes, type: mediaType });
    // An account's upload is audited against the account, so that account's deletion anonymizes
    // the line; one the product owns, against the upload itself.
    await recordAudit(
      ctx,
      {
        action: 'store_upload',
        objectType: owner.accountId ? 'account' : 'upload',
        objectId: owner.accountId ?? id,
        result: 'ok',
        detail: { extension: handler.key, kind, size: bytes.byteLength, uploadId: id },
      },
      ctx.em,
    );
    return { id, kind, accountId: owner.accountId, profileId };
  } catch (error) {
    if (error instanceof UploadStorageUnavailable) return { refused: 'storage_unavailable' };
    throw error;
  }
}
