// Japanese (`ja`): the Content screens' strings, loaded when someone picks the language (`index.ts`).
import type { Messages } from '@buffcore/i18n';
import strings from '../ja.json' with { type: 'json' };

const japanese: Messages = {
  ...strings,
};
export default japanese;
