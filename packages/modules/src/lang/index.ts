// The modules' strings in the languages beyond English and Spanish, one file per language, each
// holding its modules' files by module key, read when the server starts. A translation fills its
// own file; a module with no strings in a language yet reads in English.
import type { Messages } from '@buffcore/i18n';
import type { ModuleManifest } from '@buffcore/server';
import french from './fr.ts';
import japanese from './ja.ts';
import korean from './ko.ts';
import portuguese from './pt.ts';
import russian from './ru.ts';
import turkish from './tr.ts';
import chinese from './zh.ts';

const languages: Readonly<Record<string, Readonly<Record<string, Messages>>>> = {
  zh: chinese,
  ja: japanese,
  ko: korean,
  fr: french,
  pt: portuguese,
  tr: turkish,
  ru: russian,
};

/**
 * A module with its strings in every language that has them, after its English and Spanish. The
 * manifest keeps its identity: its features look their settings up by it (`profilesConfig`).
 */
export function withLanguages(module: ModuleManifest): ModuleManifest {
  const added: Record<string, Messages> = {};
  for (const [code, modules] of Object.entries(languages)) {
    const messages = modules[module.key];
    if (messages && Object.keys(messages).length > 0) added[code] = messages;
  }
  if (Object.keys(added).length === 0) return module;
  module.catalog = { ...(module.catalog ?? { en: {} }), ...added };
  return module;
}
