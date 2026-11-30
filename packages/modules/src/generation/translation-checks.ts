import { argumentNames, formatList, type T } from '@buffcore/i18n';

/**
 * BuffCore's checks on a translated item, beside its kind's own: the same shape as the source,
 * its placeholders and ICU arguments kept, and the glossary's terms used. Each answers a reason it
 * fails, or null. Length is the kind's own check (its limit per language is the product's).
 */

type Glossary = Readonly<Record<string, string>>;

/** The first path where the translation isn't shaped like the source; null when it is. */
function shapeDiff(source: unknown, translated: unknown, path: string): string | null {
  if (typeof source === 'string') return typeof translated === 'string' ? null : path;
  if (Array.isArray(source)) {
    if (!Array.isArray(translated) || translated.length !== source.length) return path;
    for (const [i, value] of source.entries()) {
      const diff = shapeDiff(value, translated[i], `${path}/${i}`);
      if (diff) return diff;
    }
    return null;
  }
  if (source !== null && typeof source === 'object') {
    if (translated === null || typeof translated !== 'object' || Array.isArray(translated)) {
      return path;
    }
    const keys = Object.keys(source).sort();
    const got = Object.keys(translated).sort();
    if (keys.join('\n') !== got.join('\n')) return path;
    for (const key of keys) {
      const diff = shapeDiff(
        (source as Record<string, unknown>)[key],
        (translated as Record<string, unknown>)[key],
        `${path}/${key}`,
      );
      if (diff) return diff;
    }
    return null;
  }
  // Numbers, true or false and null stay exactly as they are.
  return Object.is(source, translated) ? null : path;
}

/** Every text in the content, by its path. */
function texts(value: unknown, path = 'content'): [string, string][] {
  if (typeof value === 'string') return [[path, value]];
  if (value !== null && typeof value === 'object') {
    return Object.entries(value).flatMap(([key, v]) => texts(v, `${path}/${key}`));
  }
  return [];
}

/** A text's ICU arguments; null when it doesn't read as a message. */
function argsOf(text: string): Set<string> | null {
  try {
    return argumentNames(text);
  } catch {
    return null;
  }
}

/** The first text whose arguments differ from its source's, and the source's arguments. */
function placeholderDiff(source: unknown, translated: unknown) {
  const got = new Map(texts(translated));
  for (const [path, text] of texts(source)) {
    const expected = argsOf(text);
    if (!expected) continue; // the source isn't a message (e.g. a stray brace): nothing to keep
    const found = argsOf(got.get(path) ?? '');
    const same = found && found.size === expected.size && [...expected].every((a) => found.has(a));
    if (!same) return { path, names: [...expected].map((a) => `{${a}}`) };
  }
  return null;
}

/** Glossary terms the source uses whose approved translation the translation lacks. */
function missingTerms(source: unknown, translated: unknown, glossary: Glossary, locale: string) {
  const lower = (value: unknown) =>
    texts(value)
      .map(([, text]) => text)
      .join('\n')
      .toLocaleLowerCase(locale);
  const from = lower(source);
  const to = lower(translated);
  return Object.entries(glossary).filter(
    ([term, approved]) =>
      from.includes(term.toLocaleLowerCase()) && !to.includes(approved.toLocaleLowerCase(locale)),
  );
}

/** The terms of a glossary that these source items use: what the translating purpose reads. */
export function termsUsed(items: readonly { content: unknown }[], glossary: Glossary): Glossary {
  const all = items
    .flatMap((i) => texts(i.content).map(([, text]) => text))
    .join('\n')
    .toLocaleLowerCase();
  return Object.fromEntries(
    Object.entries(glossary).filter(([term]) => all.includes(term.toLocaleLowerCase())),
  );
}

/**
 * Check one translated item against its source. Reasons are in the reader's language (`t`, whose
 * `locale` they're written in); `to` is the language translated into.
 */
export function translationChecks(
  t: T,
  locale: string,
  item: { source: unknown; translated: unknown; to: string; glossary: Glossary },
): Record<'shape' | 'placeholders' | 'glossary', string | null> {
  const { source, translated, to, glossary } = item;
  const shape = shapeDiff(source, translated, 'content');
  const placeholders = shape ? null : placeholderDiff(source, translated);
  const missing = missingTerms(source, translated, glossary, to);
  return {
    shape: shape ? t('generation.checks.shape', { path: shape }) : null,
    placeholders: placeholders
      ? t('generation.checks.placeholders', {
          path: placeholders.path,
          names: formatList(locale, placeholders.names),
        })
      : null,
    glossary: missing.length
      ? t('generation.checks.glossary', {
          terms: formatList(
            locale,
            missing.map(([term, approved]) =>
              t('generation.checks.glossaryTerm', { term, approved }),
            ),
          ),
        })
      : null,
  };
}
