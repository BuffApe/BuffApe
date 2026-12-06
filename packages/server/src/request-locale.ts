import { matchLocale, PSEUDO_LOCALES } from '@buffcore/i18n';

/**
 * The request's language (`locale`): the signed-in person's own, else the best of the product's
 * languages for Accept-Language. It is what gets stored and handed to jobs. `words` is the
 * language of the words served back to this request (`ctx.t`): the same, except that a
 * pseudo-locale (`en-XA`, `ar-XB`) asked for first, where the app has it (never in production),
 * pseudo-localizes them, so a pseudo-locale audit of a console sees the server's words too. A
 * pseudo-locale never becomes `locale`, so it never reaches a row, a job or an email.
 */
export function requestLocale(
  header: string | undefined,
  actorLocale: string | undefined,
  productLocales: readonly string[],
  available: readonly string[],
): { locale: string; words: string } {
  const locale = actorLocale ?? matchLocale(header, productLocales);
  const first = header?.split(',')[0]?.split(';')[0]?.trim();
  const pseudo = PSEUDO_LOCALES.find((p) => p.toLowerCase() === first?.toLowerCase());
  return { locale, words: pseudo && available.includes(pseudo) ? pseudo : locale };
}
