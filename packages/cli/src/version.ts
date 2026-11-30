import { readFileSync } from 'node:fs';

/** BuffCore's version, as this CLI's package says (all `@buffcore/*` packages share one). */
export const BUFFCORE_RELEASE = (
  JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;
