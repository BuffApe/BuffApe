// Portuguese (`pt`): the Content screens' strings, loaded when someone picks the language (`index.ts`).
import type { Messages } from '@buffcore/i18n';
import strings from '../pt.json' with { type: 'json' };

const portuguese: Messages = {
  ...strings,
};
export default portuguese;
