// BuffCore's own strings (errors, validation) in every language that has them, for a server, the
// app shell, a prototype page and `ape i18n check`, which keep every language at hand. English and
// Spanish are built into `createI18n`; a browser console loads the seven others one language at a
// time with `coreLanguages` (`lang/`). A translation fills its own `locales/<code>.json`; nothing
// here changes.
import type { Catalog, Messages } from './catalog.ts';
import { builtInCore } from './i18n.ts';
import fr from './locales/fr.json' with { type: 'json' };
import ja from './locales/ja.json' with { type: 'json' };
import ko from './locales/ko.json' with { type: 'json' };
import pt from './locales/pt.json' with { type: 'json' };
import ru from './locales/ru.json' with { type: 'json' };
import tr from './locales/tr.json' with { type: 'json' };
import zh from './locales/zh.json' with { type: 'json' };

const added: Record<string, Messages> = { zh, ja, ko, fr, pt, tr, ru };

/**
 * BuffCore's own strings, for `createI18n`'s `catalogs`: English, Spanish and each new language
 * once its file has strings (an empty one is left out, so `translator.locales` does not list a
 * language with nothing in it). Products may override any.
 */
export const coreCatalog: Catalog = {
  ...builtInCore,
  ...Object.fromEntries(Object.entries(added).filter(([, m]) => Object.keys(m).length > 0)),
};
