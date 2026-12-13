// The cut: copy the last ten releases' Highlights blocks from CHANGELOG.md into this package's
// package.json as `highlights` (contract 6), which the registry serves with `latest`.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { withHighlights } from '../src/commands/highlights.ts';

const changelog = readFileSync(
  fileURLToPath(new URL('../../../CHANGELOG.md', import.meta.url)),
  'utf8',
);
const file = fileURLToPath(new URL('../package.json', import.meta.url));
writeFileSync(file, withHighlights(readFileSync(file, 'utf8'), changelog));
