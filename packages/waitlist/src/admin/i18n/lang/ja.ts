// Japanese (`ja`): the waitlist console section's strings, loaded when someone picks the language (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../ja.json`), imports each below and spreads it into the list. Until a
// file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import strings from '../ja.json' with { type: 'json' };

const japanese: Messages = {
  ...strings,
};
export default japanese;
