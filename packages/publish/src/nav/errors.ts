import { AppError } from '@buffcore/server';

/** Navigation's refusals. Each message key is in `locales/`. */

/** Someone saved the menu since it was read: read it again, then save. */
export const menuStale = new AppError({
  code: 'menu_stale',
  status: 409,
  messageKey: 'publish.errors.menuStale',
});

/** The product doesn't serve pages in this language. */
export const menuLocale = (locale: string) =>
  new AppError(
    { code: 'menu_locale', status: 400, messageKey: 'publish.errors.menuLocale' },
    { locale },
  );

/** A link names a record that doesn't exist or isn't a page. */
export const menuTarget = (itemIds: string[]) =>
  new AppError(
    { code: 'menu_target', status: 400, messageKey: 'publish.errors.menuTarget' },
    { itemIds },
  );
