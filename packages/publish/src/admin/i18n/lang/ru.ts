// Russian (`ru`): the Content screens' strings, loaded when someone picks the language (`index.ts`).
import type { Messages } from '@buffcore/i18n';
import strings from '../ru.json' with { type: 'json' };

const russian: Messages = {
  ...strings,
};
export default russian;
