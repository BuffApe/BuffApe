// The studio's agents answer a person in the language they read the studio in; what tools and the
// studio read (plan headings, file names, front matter keys, commands) stays English.
import { baseLanguage, createI18n, fileCode, languageName } from '@buffcore/i18n';
import { en } from './language.en.ts';
import { es } from './language.es.ts';

const words = createI18n({ catalogs: [{ en, es }] });

/**
 * The instruction line for a person's locale, written in the instructions' own language (`in`),
 * with the person's language named plainly (`ja` → "Japanese"). None for English or no locale.
 */
export function languageRule(locale: string | undefined, instructions = 'en'): string {
  if (!locale || baseLanguage(locale) === 'en') return '';
  const language = languageName(fileCode(locale), baseLanguage(instructions));
  return `${words.t(instructions, 'chat.language', { language })}\n`;
}
