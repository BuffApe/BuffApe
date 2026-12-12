// Korean (`ko`): the Content screens' strings, loaded when someone picks the language (`index.ts`).
import type { Messages } from '@buffcore/i18n';
import strings from '../ko.json' with { type: 'json' };

const korean: Messages = {
  ...strings,
};
export default korean;
