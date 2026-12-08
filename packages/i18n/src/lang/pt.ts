// Portuguese, Brazilian (`pt`, shown as `pt-BR`): BuffCore's own strings (errors, validation), loaded when someone picks the language.
// A translation fills `packages/i18n/src/locales/pt.json` (the keys of `core.en.ts`) and edits
// nothing else: this loader, the server's `coreCatalog` and `ape i18n check` already read it.
// A key the file lacks reads in English.
import type { Messages } from '../catalog.ts';
import core from '../locales/pt.json' with { type: 'json' };

const messages: Messages = core;
export default messages;
