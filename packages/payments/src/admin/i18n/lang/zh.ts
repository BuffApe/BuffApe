// Chinese (Simplified) (`zh`): the payments console section's strings, loaded when someone picks the language (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../zh.json`), imports each below and spreads it into the list. Until a
// file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import strings from '../zh.json' with { type: 'json' };

const chinese: Messages = {
  ...strings,
};
export default chinese;
