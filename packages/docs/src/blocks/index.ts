// The docs blocks (P2's docs components): callout, steps, tabs, cards, accordion, code group and
// image, each a definition and its renderer at version 1. `docsBlocks` is what the extension adds.
import { addBlocks, blockRenderers } from '@buffcore/publish';
import { accordion } from './accordion.ts';
import { callout } from './callout.ts';
import { cards } from './cards.ts';
import { codeGroup } from './code-group.ts';
import { image } from './image.ts';
import { steps } from './steps.ts';
import { tabs } from './tabs.ts';

export { CALLOUT_TONES } from './callout.ts';
export { CARD_ICONS } from './icons.ts';
export type { DocsBlock } from './parts.ts';
export { DOCS_CSS, MAX_TABS } from './styles.ts';
export { accordion, callout, cards, codeGroup, image, steps, tabs };

export const docsBlockList = [callout, steps, tabs, cards, accordion, codeGroup, image];

/** What the extension puts in `contributes`: each block's definition and its renderer. */
export const docsBlocks = [
  addBlocks(...docsBlockList.map((b) => b.definition)),
  blockRenderers.add(Object.fromEntries(docsBlockList.map((b) => [b.renderer.type, b.renderer]))),
];
