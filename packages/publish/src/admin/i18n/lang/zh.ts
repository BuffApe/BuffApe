// Chinese (`zh`): the Content screens' strings, loaded when someone picks the language (`index.ts`).
import type { Messages } from '@buffcore/i18n';
import strings from '../zh.json' with { type: 'json' };

const chinese: Messages = {
  ...strings,
};
export default chinese;
