// Writes the stock list R2 recognises (src/commands/prototype/milestone-stock.json): the product
// template's vite, vitest, babel and metro configs, its format hook and its bootstrap-lock script as
// committed today, and every version a release tag shipped, with the tags it read (so a clone that
// holds only some of them, like a public one, can tell). Run it after a change to one of them:
// `node scripts/stock-toolchain.mjs`.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { releaseTags, stockList } from './stock-list.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const out = new URL('../src/commands/prototype/milestone-stock.json', import.meta.url);
const files = stockList(repo);
const tags = releaseTags(repo);
// One slot list per line, as Biome formats it.
const text = JSON.stringify({ generated: 'node scripts/stock-toolchain.mjs', tags, files }, null, 2)
  .replace(/\[\s+(\d+),\s+("\w+")\s+\]/g, '[$1, $2]')
  .replace(
    /"slots": \[\s+([^\n]*(?:\n\s+\[[^\n]*)*)\s+\]/g,
    (_, list) => `"slots": [${list.replace(/,\s+/g, ', ')}]`,
  );
writeFileSync(out, `${text}\n`);
console.log(`${files.length} stock files`);
