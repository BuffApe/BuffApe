// The `ape-content-block` skill's example, as a product writes it: a "before and after" block at
// version 2, whose upgrade renames version 1's `left` and `right` to `before` and `after`.
import { z } from 'zod';
import { addBlocks, blockRenderers, html } from '../../../server.ts';

const settings = z.object({ before: z.string().max(500), after: z.string().max(500) });
type Settings = z.infer<typeof settings>;

export const beforeAfter = [
  addBlocks({
    type: 'extras.before_after',
    version: 2,
    settings,
    upgrades: {
      1: (old) => {
        const { left, right, ...rest } = old as { left: string; right: string };
        return { ...rest, before: left, after: right };
      },
    },
  }),
  blockRenderers.add({
    'extras.before_after': {
      type: 'extras.before_after',
      version: 2,
      render: (s: Settings, { t }) =>
        html`<div class="ex-ba"><p><strong>${t('extras.before')}</strong> ${s.before}</p><p><strong>${t('extras.after')}</strong> ${s.after}</p></div>`,
      css: '.ex-ba{display:grid;grid-template-columns:1fr 1fr;gap:var(--space-4)}',
    },
  }),
];
