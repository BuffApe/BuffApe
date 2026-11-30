import { type MessageFormatElement, TYPE } from '@formatjs/icu-messageformat-parser';
import { IntlMessageFormat } from 'intl-messageformat';

/** Flat keys, namespaced by module: `identity.signIn.title`. Values are ICU messages. */
export type Messages = Record<string, string>;

/** A module's strings: the English source in code, other languages from JSON files. */
export interface Catalog {
  en: Messages;
  [locale: string]: Messages;
}

/** Merge catalogs per locale. Later catalogs win, so a product can override a core string. */
export function mergeCatalogs(catalogs: readonly Catalog[]): Record<string, Messages> {
  const merged: Record<string, Messages> = {};
  for (const catalog of catalogs) {
    for (const [locale, messages] of Object.entries(catalog)) {
      merged[locale] = { ...merged[locale], ...messages };
    }
  }
  return merged;
}

/**
 * A message as the runtime reads it: i18next-icu builds `IntlMessageFormat` with `ignoreTag`, so
 * angle brackets are plain text. The check, the pseudo-locales and `t()` all read it this way.
 */
export function parseMessage(message: string, locale = 'en'): MessageFormatElement[] {
  return new IntlMessageFormat(message, locale, undefined, { ignoreTag: true }).getAst();
}

/** The argument names a message uses (`{name}`, `{count, plural, …}`), nested ones included. */
export function argumentNames(message: string): Set<string> {
  const names = new Set<string>();
  const walk = (elements: MessageFormatElement[]) => {
    for (const el of elements) {
      if (el.type === TYPE.literal || el.type === TYPE.pound) continue;
      if (el.type === TYPE.tag) {
        walk(el.children);
        continue;
      }
      names.add(el.value);
      if (el.type === TYPE.plural || el.type === TYPE.select) {
        for (const option of Object.values(el.options)) walk(option.value);
      }
    }
  };
  walk(parseMessage(message));
  return names;
}

/** A value for each argument: text, a number for a plural or number, the first select option. */
function dummyValues(elements: MessageFormatElement[], values: Record<string, unknown> = {}) {
  for (const el of elements) {
    if (el.type === TYPE.literal || el.type === TYPE.pound || el.type === TYPE.tag) continue;
    if (el.type === TYPE.select) values[el.value] ??= Object.keys(el.options)[0];
    else if (el.type === TYPE.plural || el.type === TYPE.number) values[el.value] ??= 1;
    else if (el.type === TYPE.date || el.type === TYPE.time) values[el.value] ??= new Date(0);
    else values[el.value] ??= 'x';
    if (el.type === TYPE.plural || el.type === TYPE.select)
      for (const option of Object.values(el.options)) dummyValues(option.value, values);
  }
  return values;
}

/**
 * Read a message as the runtime does, then format it once with a dummy value for each argument:
 * the argument names, or the runtime's own error (a brace left open, a plural with no `other`,
 * a currency style with no currency).
 */
function readMessage(message: string, locale: string): Set<string> {
  const format = new IntlMessageFormat(message, locale, undefined, { ignoreTag: true });
  format.format(dummyValues(format.getAst()));
  return argumentNames(message);
}

export interface CatalogProblem {
  locale: string;
  key: string;
  kind: 'missing' | 'unused' | 'placeholders' | 'invalid';
  detail?: string;
}

const sameSet = (a: Set<string>, b: Set<string>) =>
  a.size === b.size && [...a].every((x) => b.has(x));

/**
 * What `ape i18n check` reports: keys missing from a translation, keys nothing uses, and
 * translations whose placeholders differ from the English source (or don't parse).
 */
export function checkCatalogs(
  source: Messages,
  translations: Record<string, Messages>,
  usedKeys?: Iterable<string>,
): CatalogProblem[] {
  const problems: CatalogProblem[] = [];
  /** The message's arguments, or its problem recorded for that language. */
  const read = (locale: string, key: string, message: string) => {
    try {
      return readMessage(message, locale);
    } catch (error) {
      problems.push({ locale, key, kind: 'invalid', detail: String(error) });
      return undefined;
    }
  };
  const sourceArgs = new Map<string, Set<string> | undefined>();
  for (const [key, message] of Object.entries(source))
    sourceArgs.set(key, read('en', key, message));
  for (const [locale, messages] of Object.entries(translations)) {
    for (const key of Object.keys(source)) {
      const message = messages[key];
      if (message === undefined) {
        problems.push({ locale, key, kind: 'missing' });
        continue;
      }
      const expected = sourceArgs.get(key);
      const found = read(locale, key, message);
      if (expected && found && !sameSet(expected, found)) {
        problems.push({
          locale,
          key,
          kind: 'placeholders',
          detail: `expected {${[...expected].join('}, {')}}`,
        });
      }
    }
    for (const [key, message] of Object.entries(messages)) {
      if (key in source) continue;
      problems.push({ locale, key, kind: 'unused', detail: 'not in the English source' });
      read(locale, key, message);
    }
  }
  if (usedKeys) {
    const used = new Set(usedKeys);
    for (const key of Object.keys(source)) {
      if (!used.has(key)) problems.push({ locale: 'en', key, kind: 'unused' });
    }
  }
  return problems;
}
