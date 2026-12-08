// The languages BuffCore's console and studio speak, the codes people see for them, and loading a
// language's catalogs when someone picks it, so a bundle carries English (and BuffCore's own few
// Spanish strings, which `createI18n` builds in).
import type { Messages } from './catalog.ts';
import type { Translator } from './i18n.ts';
import { baseLanguage, fallbackChain, matchLocale } from './locale.ts';

/**
 * The console's and the studio's languages, as their base files are named (`people.zh.json`):
 * English, Chinese (Simplified), Japanese, Korean, Spanish, French, Portuguese (Brazilian), Turkish
 * and Russian. A base file holds the whole language; a regional file (`fr-CA`) only its differences.
 */
export const CONSOLE_LANGUAGES = ['en', 'zh', 'ja', 'ko', 'es', 'fr', 'pt', 'tr', 'ru'] as const;
export type ConsoleLanguage = (typeof CONSOLE_LANGUAGES)[number];

/** Base files whose language people know by a regional code. */
const SHOWN: Readonly<Record<string, string>> = { zh: 'zh-CN', pt: 'pt-BR' };

/** The code people see for a base file: `zh` → `zh-CN`, `pt` → `pt-BR`; others as they are. */
export function shownCode(code: string): string {
  return SHOWN[code] ?? code;
}

/**
 * The file code for a code a person gives: `zh-CN` → `zh` and `pt-BR` → `pt` (those base files),
 * any other code as it is (`fr-CA` stays a regional file of differences).
 */
export function fileCode(code: string): string {
  const base = baseLanguage(code);
  return SHOWN[base]?.toLowerCase() === code.toLowerCase() ? base : code;
}

/**
 * A language's plain name (`ja` → `Japanese`, `zh` → `Simplified Chinese`), in English unless
 * `inLocale` says otherwise, for instructions and messages; the code itself when unknown.
 */
export function languageName(code: string, inLocale = 'en'): string {
  const tag = code === 'zh' ? 'zh-Hans' : shownCode(code);
  try {
    return new Intl.DisplayNames([inLocale], { type: 'language' }).of(tag) ?? code;
  } catch {
    return code;
  }
}

/**
 * The language a person reads the console or studio in: the first candidate that is one of the
 * nine wins, in the order given (their choice saved in the app, their member locale, their
 * browser's languages), matched to its base file (`zh-CN` → `zh`, `fr-CA` → `fr`); else English.
 */
export function personLanguage(
  ...candidates: readonly (string | readonly string[] | null | undefined)[]
): ConsoleLanguage {
  const nine: readonly string[] = CONSOLE_LANGUAGES;
  for (const candidate of candidates) {
    const tags = typeof candidate === 'string' ? [candidate] : (candidate ?? []);
    if (tags.some((tag) => nine.includes(baseLanguage(tag))))
      return matchLocale(tags, CONSOLE_LANGUAGES) as ConsoleLanguage;
  }
  return 'en';
}

/**
 * A server's languages, read at start, from per-language files (`{ fr, ja, … }`): each that has
 * strings, so `translator.locales` lists no language with nothing in it. Its keys read in English
 * until a translation fills its file.
 */
export function languagesWithStrings(
  languages: Readonly<Record<string, Messages>>,
): Record<string, Messages> {
  return Object.fromEntries(Object.entries(languages).filter(([, m]) => Object.keys(m).length > 0));
}

/** Per file code, a function that loads that language's messages (a dynamic `import()`). */
export type LanguageLoaders = Readonly<Record<string, () => Promise<{ default: Messages }>>>;

/**
 * An extension's loaders, held to its key as its `catalog` is: a loaded string not starting with
 * `<key>.` is left out (it could not replace another's) and named in `onStray`'s message.
 */
export function keyedLanguages(
  key: string,
  loaders: LanguageLoaders,
  onStray: (message: string) => void = console.error,
): LanguageLoaders {
  const keyed = (load: () => Promise<{ default: Messages }>) => async () => {
    const messages = (await load()).default;
    const stray = Object.keys(messages).filter((name) => !name.startsWith(`${key}.`));
    if (stray.length > 0)
      onStray(
        `Extension "${key}": strings ${stray.slice(0, 3).join(', ')} must start with "${key}.".`,
      );
    const own = Object.entries(messages).filter(([name]) => name.startsWith(`${key}.`));
    return { default: Object.fromEntries(own) };
  };
  return Object.fromEntries(Object.entries(loaders).map(([code, load]) => [code, keyed(load)]));
}

/** A React tree's translator and the languages it loads on demand (`I18nProvider`). */
export interface LanguageSwitch {
  translator?: Translator;
  languages: readonly LanguageLoaders[];
}

/**
 * Switch to a language: load it first when it is one of the tree's languages loaded on demand,
 * else switch at once (English and Spanish are in the bundle).
 */
export function switchLanguage(
  i18n: { changeLanguage(locale: string): Promise<unknown> },
  locale: string,
  { translator, languages }: LanguageSwitch,
): Promise<unknown> {
  return translator && languages.length > 0
    ? loadLanguage(translator, locale, languages)
    : i18n.changeLanguage(locale);
}

/** The locale each translator was last asked for: an earlier, slower load never switches back. */
const wanted = new WeakMap<Translator, string>();

/**
 * Load what a locale reads into the translator, then switch to it: each file code along its chain
 * (`fr-CA`, then `fr`) from every loader set. English is in the bundle, so until the language
 * arrives, and for any key it lacks, people read English, never a key. A loader that fails is
 * skipped (that language's strings read as English). A product's own strings, given to
 * `createI18n`, win over these. Resolves with the language the translator shows afterwards.
 */
export async function loadLanguage(
  translator: Translator,
  locale: string,
  sets: readonly LanguageLoaders[],
): Promise<string> {
  wanted.set(translator, locale);
  const codes = fallbackChain(locale).filter((code) => code !== 'en');
  for (const code of codes) {
    const loads = sets.flatMap((set) => (set[code] ? [set[code]] : []));
    const loaded = await Promise.all(loads.map((load) => load().catch(() => undefined)));
    for (const messages of loaded) {
      if (messages?.default)
        translator.instance.addResourceBundle(code, 'translation', messages.default, true, false);
    }
  }
  if (wanted.get(translator) === locale) await translator.instance.changeLanguage(locale);
  return translator.instance.language;
}
