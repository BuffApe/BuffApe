// @vitest-environment node
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ICONS } from './icons.ts';

it('documents every icon name generated from the map', () => {
  const docs = readFileSync(new URL('../../../docs/THEMING_AND_UI.md', import.meta.url), 'utf8');
  const list = docs.match(/<!-- app-icon-names -->\s*([^\r\n]+)\s*<!-- \/app-icon-names -->/)?.[1];
  const names = Object.keys(ICONS)
    .sort()
    .map((name) => `\`${name}\``)
    .join(', ');
  expect(list).toBe(names);
});
