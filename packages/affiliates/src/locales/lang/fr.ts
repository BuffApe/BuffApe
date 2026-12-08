// French (`fr`): the affiliates server's strings, read when the server starts (`index.ts`).
// A translation adds its own files, the ones `ape i18n pull` writes beside the English
// (`../fr.json`), and imports each below and spreads it into the list.
// Until a file is listed, its strings read in English, key by key. Nothing else names these files.
import strings from '../fr.json' with { type: 'json' };

const french: Readonly<Record<string, string>> = {
  ...strings,
};
export default french;
