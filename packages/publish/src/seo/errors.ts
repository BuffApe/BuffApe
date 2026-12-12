import { AppError } from '@buffcore/server';

/** Redirects' and share images' refusals. Each message key is in `locales/`. */

/** A redirect leads to a path on this site only: never another host or a scheme. */
export const redirectOutside = new AppError({
  code: 'redirect_outside',
  status: 400,
  messageKey: 'publish.errors.redirectOutside',
});

/** A redirect would lead to itself, back, or to another redirect (a chain of two or more). */
export const redirectLoop = (from: string, to: string) =>
  new AppError(
    { code: 'redirect_loop', status: 409, messageKey: 'publish.errors.redirectLoop' },
    { from, to },
  );

/** The page door answers no path there: redirects start under a section of the site. */
export const redirectUnserved = (from: string) =>
  new AppError(
    { code: 'redirect_unserved', status: 400, messageKey: 'publish.errors.redirectUnserved' },
    { from },
  );

/** A live page is at the path, so a redirect there would never answer. */
export const redirectLive = (from: string) =>
  new AppError(
    { code: 'redirect_live', status: 409, messageKey: 'publish.errors.redirectLive' },
    { from, path: from },
  );

/** The default share image is a ready raster picture: PNG, JPEG, GIF, WebP or AVIF. */
export const shareImageRefused = new AppError({
  code: 'share_image_refused',
  status: 400,
  messageKey: 'publish.errors.shareImageRefused',
});
