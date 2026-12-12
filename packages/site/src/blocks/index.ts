// The site sections (P4): hero, features, steps, quote, FAQ, cards, band and plans, each a
// definition and its renderer at version 1. `siteBlocks` is what the extension adds.
import { addBlocks, blockRenderers } from '@buffcore/publish';
import { band } from './band.ts';
import { cards } from './cards.ts';
import { faq } from './faq.ts';
import { features } from './features.ts';
import { hero } from './hero.ts';
import { plans } from './plans.ts';
import { quote } from './quote.ts';
import { steps } from './steps.ts';

export { BAND_TONES } from './band.ts';
export { FEATURE_ICONS } from './icons.ts';
export type { SiteBlock } from './parts.ts';
export { SITE_CSS } from './styles.ts';
export { band, cards, faq, features, hero, plans, quote, steps };

export const siteBlockList = [hero, features, steps, quote, faq, cards, band, plans];

/** What the extension puts in `contributes`: each block's definition and its renderer. */
export const siteBlocks = [
  addBlocks(...siteBlockList.map((b) => b.definition)),
  blockRenderers.add(Object.fromEntries(siteBlockList.map((b) => [b.renderer.type, b.renderer]))),
];
