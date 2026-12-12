// Turkish (`tr`): the Content screens' strings, loaded when someone picks the language (`index.ts`).
import type { Messages } from '@buffcore/i18n';
import strings from '../tr.json' with { type: 'json' };

const turkish: Messages = {
  ...strings,
};
export default turkish;
