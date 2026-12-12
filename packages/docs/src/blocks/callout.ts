// A callout: a note set apart in one of four tones, its label in the reader's language ("Tip")
// and its text in Markdown. P2 drew note, tip and warning; danger takes the theme's error colours.
import { html } from '@buffcore/publish';
import { z } from 'zod';
import { type IconName, icon } from './icons.ts';
import { docsBlock, rich, richText } from './parts.ts';

export const CALLOUT_TONES = ['info', 'tip', 'warning', 'danger'] as const;

const ICONS: Record<(typeof CALLOUT_TONES)[number], IconName> = {
  info: 'info',
  tip: 'sparkles',
  warning: 'triangle-alert',
  danger: 'circle-alert',
};

export const callout = docsBlock({
  name: 'callout',
  settings: z.object({ tone: z.enum(CALLOUT_TONES), text: richText() }).strict(),
  render: ({ tone, text }, { t }) =>
    html`<div class="dc-callout dc-callout-${tone}" role="note"><span class="dc-callout-icon">${icon(ICONS[tone])}</span><div><p class="dc-callout-label">${t(`docs.callout.${tone}`)}</p>${rich(text)}</div></div>`,
});
