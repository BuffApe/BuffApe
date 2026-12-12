// A campaign page's top bar (P4's landing): the page's `menu` field, a template setting, says
// `hidden`, so the bar shows no menu and puts the page's one call to action (its first hero's
// main button) where the menu was, on a wide screen. A part at the top bar's end (publish's
// `frameParts`) marks the bar; the site sheet hides the menu beside the mark. Every other page,
// and every other layout, draws the bar as it is.
import type { SavedBlock } from '@buffcore/contracts/content';
import { frameParts, html } from '@buffcore/publish';
import { button } from '../blocks/parts.ts';
import { PAGE_KIND } from '../kind/index.ts';

/** The first hero's main button, from settings as saved: only text, only a safe target. */
function callToAction(body: readonly SavedBlock[]) {
  const settings = body.find((b) => b.type === 'site.hero')?.settings ?? {};
  const label = typeof settings.primaryLabel === 'string' ? settings.primaryLabel : '';
  const target = typeof settings.primaryLink === 'string' ? settings.primaryLink : undefined;
  return button(label, target, 'primary');
}

export const campaignBar = frameParts.add({
  'site.campaign': {
    place: 'top_bar_end',
    layouts: ['site'],
    render: ({ record }) => {
      if (record?.kind !== PAGE_KIND || record.fields.menu !== 'hidden') return null;
      return html`<span class="st-campaign">${callToAction(record.body)}</span>`;
    },
  },
});
