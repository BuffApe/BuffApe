/** Control and format characters (bidirectional overrides among them) and line breaks. */
export const UNSHOWN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * Paths as a person reads them in a refusal: the first paths, quoted, without control or format
 * characters, then `more(count)` for the rest, joined as the locale lists words.
 */
export function shownFiles(
  files: readonly string[],
  locale: 'en' | 'es',
  more: (count: number) => string,
  limit = 10,
  display = (file: string) => file,
): string {
  const shown = files
    .slice(0, limit)
    .map((file) => JSON.stringify(display(file).replace(UNSHOWN, '')));
  if (files.length > shown.length) shown.push(more(files.length - shown.length));
  return new Intl.ListFormat(locale).format(shown);
}
