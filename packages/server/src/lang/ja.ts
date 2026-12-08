// Japanese (`ja`): the server's own diagnostics, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../extension-offers.ja.json`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import offers from '../extension-offers.ja.json' with { type: 'json' };

const japanese: Messages = {
  ...offers,
};
export default japanese;
