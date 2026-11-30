import { zKey } from '@buffcore/contracts/content';
import { argumentNames, type T } from '@buffcore/i18n';
import { z } from 'zod';
import type { ContentKindDef } from '../content/index.ts';

/**
 * The built-in `catalog` content kind: one string of an app's catalogs, `{ text }`, keyed by its
 * message key. `ape i18n translate` writes the English strings as these items and drafts the
 * missing ones in another language through a translation run; `ape i18n pull` writes the
 * approved ones into the catalog files. Its checks need the English string, so they run with a
 * translation run's own checks (`catalogChecks`), beside the placeholder and glossary checks.
 */

export const catalogSchema = z.object({ text: z.string().min(1).max(2000) }).strict();

export const catalogKind: ContentKindDef = {
  schema: catalogSchema,
  description: "One string of the app's catalogs, by its message key: { text }.",
};

/**
 * The item key for a message key. Item keys are lowercase, so a capital becomes a dash and its
 * letter (`notes.errors.imageNotFound` → `notes.errors.image-not-found`); null when the result
 * isn't a valid item key (too long, or other characters). `itemKeys` refuses two message keys
 * that meet on one item key.
 */
export function itemKeyOf(messageKey: string): string | null {
  const key = messageKey.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return zKey.safeParse(key).success ? key : null;
}

/** Item key → message key for these English keys, and the keys that can't be items. */
export function itemKeys(messageKeys: Iterable<string>): {
  keys: Map<string, string>;
  unfit: string[];
} {
  const keys = new Map<string, string>();
  const unfit: string[] = [];
  for (const messageKey of messageKeys) {
    const key = itemKeyOf(messageKey);
    if (key === null || keys.has(key)) unfit.push(messageKey);
    else keys.set(key, messageKey);
  }
  return { keys, unfit };
}

/** The tags a message uses (`<b>`, `</b>`, `<br/>`), by name. */
const tagsOf = (text: string) =>
  new Set(
    [...text.matchAll(/<\/?\s*([a-zA-Z][\w-]*)[^>]*>/g)].map((m) => (m[1] as string).toLowerCase()),
  );

/** At most this much longer than English: half again, plus a few characters for short strings. */
export const maxLength = (english: string) => Math.ceil(english.length * 1.5) + 10;

/**
 * A drafted string's checks against its English source, beside the translation checks
 * (placeholders, glossary): it parses as an ICU message, adds no HTML tag English lacks, and is
 * within reason of English's length. Each answers a reason it fails, or null.
 */
export function catalogChecks(
  t: T,
  item: { source: unknown; translated: unknown },
): Record<'icu' | 'markup' | 'length', string | null> {
  const english = String((item.source as { text?: unknown })?.text ?? '');
  const text = String((item.translated as { text?: unknown })?.text ?? '');
  let parses = true;
  try {
    argumentNames(text);
  } catch {
    parses = false;
  }
  const englishTags = tagsOf(english);
  const added = [...tagsOf(text)].filter((tag) => !englishTags.has(tag));
  const max = maxLength(english);
  return {
    icu: parses ? null : t('generation.checks.icu'),
    markup: added.length ? t('generation.checks.markup', { tags: added.join(', ') }) : null,
    length: text.length > max ? t('generation.checks.length', { length: text.length, max }) : null,
  };
}
