// Portuguese (Brazilian) (`pt`): the server's own diagnostics, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../extension-offers.pt.json`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import type { Messages } from '@buffcore/i18n';
import extensionOffers from '../extension-offers.pt.json' with { type: 'json' };

const portuguese: Messages = {
  ...extensionOffers,
};
export default portuguese;
