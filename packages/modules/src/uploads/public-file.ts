import type { Ctx } from '@buffcore/server';
import { createStorage } from '@buffcore/storage';
import { Upload } from './entities.ts';
import { processedKey } from './files.ts';

/**
 * The processed file of an upload the product owns, for the extension that serves it publicly
 * (publish's media on public pages): its type and contents, while it is ready and in date, belongs
 * to no account, and its kind is in the grant of the extension `ctx.extension` names. Null
 * otherwise. No actor is checked: whether a file is public at all is that extension's decision.
 */
export async function productUploadFile(
  ctx: Ctx,
  id: string,
): Promise<{ type: string; body: ReadableStream<Uint8Array> } | null> {
  const grant = ctx.extension ? ctx.app.composition.extensions.get(ctx.extension) : undefined;
  const row = await ctx.em.findOne(Upload, { id, accountId: null, status: 'ready' });
  if (!row || !grant?.uploads?.includes(row.kind) || row.deleteAfter <= new Date()) return null;
  const body = await createStorage(ctx.app.env).get(processedKey(row.id));
  return body && { type: row.type, body };
}
