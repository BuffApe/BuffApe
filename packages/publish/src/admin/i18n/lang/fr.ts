// French (`fr`): the Content screens' strings, loaded when someone picks the language (`index.ts`).
import type { Messages } from '@buffcore/i18n';
import strings from '../fr.json' with { type: 'json' };

const french: Messages = {
  ...strings,
};
export default french;
