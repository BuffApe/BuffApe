// Portuguese (Brazilian) (`pt`): the prototype viewer's strings, loaded when the viewer opens in the language.
// A translation adds `src/i18n/prototype.pt.json` (where `ape i18n pull` writes it), imports it
// below and spreads it into the list. Until it is listed, the viewer reads in English, key by key.
import type { Messages } from '@buffcore/i18n';
import prototype from '../../i18n/prototype.pt.json' with { type: 'json' };

const portuguese: Messages = { ...prototype };
export default portuguese;
