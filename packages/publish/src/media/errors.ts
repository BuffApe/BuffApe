import { AppError } from '@buffcore/server';
import type { MediaReference } from './references.ts';

/** The media library's refusals. Each message key is in `locales/`. */

/** The upload isn't media that can be added: missing, past its day, or of another kind. */
export const notMedia = new AppError({
  code: 'not_media',
  status: 400,
  messageKey: 'publish.errors.notMedia',
});

/** Media used by records can't be removed; `details.records` names them. */
export const mediaInUse = (records: MediaReference[]) =>
  new AppError(
    { code: 'media_in_use', status: 409, messageKey: 'publish.errors.mediaInUse' },
    {
      records: records.map(({ itemId, kind, locale, title, path }) => ({
        itemId,
        kind,
        locale,
        title,
        path,
      })),
    },
  );

/** The default share image can't be removed: another must be chosen, or the setting cleared. */
export const mediaIsShareImage = new AppError(
  { code: 'media_in_use', status: 409, messageKey: 'publish.errors.mediaIsShareImage' },
  { records: [], shareImage: true },
);
