/** Languages written right to left. */
const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb']);

/** The pseudo-locales every snapshot run draws: long accented text, and right to left. */
export const PSEUDO_LOCALES = ['en-XA', 'ar-XB'] as const;
/** Wide characters at the same length rules, for Chinese, Japanese and Korean layouts; on request. */
export const CJK_PSEUDO_LOCALE = 'en-XC' as const;
export type PseudoLocale = (typeof PSEUDO_LOCALES)[number] | typeof CJK_PSEUDO_LOCALE;

export function baseLanguage(locale: string): string {
  return (locale.split('-')[0] ?? locale).toLowerCase();
}

export function isRtl(locale: string): boolean {
  return locale === 'ar-XB' || RTL_LANGUAGES.has(baseLanguage(locale));
}

/** `es-US` → `es-US`, `es`, `en`: strings and content fall back along this chain. */
export function fallbackChain(locale: string, last = 'en'): string[] {
  const parts = locale.split('-');
  const chain: string[] = [];
  for (let i = parts.length; i > 0; i--) chain.push(parts.slice(0, i).join('-'));
  if (locale === 'ar-XB' || locale === 'en-XA' || locale === CJK_PSEUDO_LOCALE) chain.splice(1);
  if (!chain.includes(last)) chain.push(last);
  return chain;
}

/**
 * Pick the best supported locale for what a person asked for: a list of tags or an
 * Accept-Language header. Exact match first, then the same base language.
 */
export function matchLocale(
  requested: string | readonly string[] | undefined,
  supported: readonly string[],
): string {
  const fallback = supported[0] ?? 'en';
  if (!requested) return fallback;
  const wanted =
    typeof requested === 'string'
      ? requested
          .split(',')
          .map((part) => {
            const [tag = '', ...params] = part.trim().split(';');
            const q = params.find((p) => p.trim().startsWith('q='));
            return { tag: tag.trim(), q: q ? Number(q.trim().slice(2)) : 1 };
          })
          .filter((w) => w.tag && w.tag !== '*' && w.q > 0)
          .sort((a, b) => b.q - a.q)
          .map((w) => w.tag)
      : requested;
  const lower = supported.map((s) => s.toLowerCase());
  for (const tag of wanted) {
    const exact = lower.indexOf(tag.toLowerCase());
    if (exact >= 0) return supported[exact] as string;
    const base = baseLanguage(tag);
    const sameBase = supported.find((s) => baseLanguage(s) === base);
    if (sameBase) return sameBase;
  }
  return fallback;
}
