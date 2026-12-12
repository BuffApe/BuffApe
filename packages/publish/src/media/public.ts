// Content media on public pages, through publish's page door at `/media/<uploadId>`: a medium is
// served, signed out, only while a live version of a record holds its ID or it is the default
// share image; anything else is 404, drafts' images included. A preview shows a draft's images
// from uploads' own signed-in address instead (`/v1/uploads/<id>/file`).
import { zId } from '@buffcore/contracts';
import { UPLOAD_FILE_PATH } from '@buffcore/contracts/uploads';
import { productUploadFile } from '@buffcore/modules/uploads';
import {
  type Ctx,
  has,
  PAGE_FILE_TYPES,
  type PageAnswer,
  type PageDef,
  type PageRequest,
} from '@buffcore/server';
import { cachedFact } from '../cache/cache.ts';
import { kindTag } from '../cache/tags.ts';
import { recordKinds } from '../records/kinds.ts';
import { siteLocales } from '../render/locales.ts';
import { isMedium, isPublicMedia } from './public-read.ts';
import { mediaId } from './references.ts';

/** Where media are served: one stable path per upload, never another. */
export const MEDIA_PATH = '/media';

/**
 * A day's cache: an upload's file never changes under its ID, and a picture taken down (no live
 * page uses it any more) may still show from a browser or proxy for up to a day.
 */
export const MEDIA_CACHE_CONTROL = 'public, max-age=86400';

/** How long "no live page uses it" is kept: a publish clears it anyway, this only bounds it. */
export const MEDIA_NO_SECONDS = 60;

/** A medium's public address. */
export const publicMediaPath = (uploadId: string) =>
  `${MEDIA_PATH}/${encodeURIComponent(mediaId(uploadId))}`;

/** A medium's address in a preview: uploads' own, for a signed-in reader. */
export const previewMediaPath = (uploadId: string) =>
  UPLOAD_FILE_PATH.replace(':uploadId', encodeURIComponent(mediaId(uploadId)));

const missing: PageAnswer = {
  status: 404,
  html: 'Not found',
  type: 'text/plain',
  headers: { 'cache-control': 'no-store' },
};

/**
 * "A live page uses it", kept beside pages under every record kind's tag in every language, so
 * a publish, unpublish, roll back or delete of any record (and a share image change, which clears
 * every page) clears it; a "no" is kept briefly.
 */
function publicKept(ctx: Ctx, id: string): Promise<boolean> {
  const kinds = [...recordKinds.entries(ctx.app).keys()];
  const tags = siteLocales(ctx.app).all.flatMap((l) => kinds.map((k) => kindTag(l, k)));
  return cachedFact(ctx, `media:*:${id}`, tags, MEDIA_NO_SECONDS, () => isPublicMedia(ctx, id));
}

/**
 * The page door's handler: a public medium's file, as stored, or 404. A path that isn't a content
 * medium costs one indexed read; a medium's "is it public" is searched once and kept.
 */
export async function mediaPage(request: PageRequest, ctx: Ctx): Promise<PageAnswer> {
  const id = request.path.slice(MEDIA_PATH.length + 1);
  if (!request.canonical || !zId.safeParse(id).success || id !== mediaId(id)) return missing;
  if (!has(ctx.app, 'uploads') || !(await isMedium(ctx, id))) return missing;
  if (!(await publicKept(ctx, id))) return missing;
  const file = await productUploadFile(ctx, id);
  const type = PAGE_FILE_TYPES.find((t) => t === file?.type);
  if (!file || !type) {
    await file?.body.cancel();
    return missing;
  }
  return {
    status: 200,
    file: file.body,
    type,
    headers: { 'cache-control': MEDIA_CACHE_CONTROL },
  };
}

export const mediaPages: PageDef[] = [{ path: `${MEDIA_PATH}/*`, handler: mediaPage }];
