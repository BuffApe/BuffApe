// Portuguese (Brazilian) (`pt`): the payments server's strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../pt.json`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import strings from '../pt.json' with { type: 'json' };

const portuguese: Messages = {
  ...strings,
};
export default portuguese;
