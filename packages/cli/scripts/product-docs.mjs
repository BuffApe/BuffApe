// The BuffCore documents a product's agent reads, copied into the package's `docs/` at build time
// from `docs/` (the one place they are edited). A link to a document the package does not ship
// (a decision record, a plan, the roadmap) becomes its words, so no link points outside `docs/`.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const productDocs = ['EXTENSIONS.md', 'PROCESS.md', 'PROTOTYPE.md', 'WORKBENCH.md'];

const LINK = /\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;

/** The link stays when it is on the web, in the page, or at one of the shipped files. */
function stays(target) {
  if (/^(?:[a-z][\w+.-]*:|#)/i.test(target)) return true;
  return productDocs.includes(target.replace(/#.*$/, ''));
}

export function plainLinks(text) {
  return text.replace(LINK, (link, words, target) => (stays(target) ? link : words));
}

export function copyProductDocs(source, target) {
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  for (const name of productDocs)
    writeFileSync(join(target, name), plainLinks(readFileSync(join(source, name), 'utf8')));
}
