// How each development level looks in the top bar's pill and its menu: one picture and one tone.
import type { IconName } from '../../../components/icons.ts';
import type { Level } from '../types.ts';

/** The menu's order, as the sheet draws it: the most the agent does first. */
export const MODE_ORDER: readonly Level[] = ['auto', 'review', 'guide', 'lead'];

/** It decides (sparkles), you check (eye), you steer (wheel), it drafts what you ask (pencil). */
export const MODE_ICON: Record<Level, IconName> = {
  auto: 'sparkles',
  review: 'eye',
  guide: 'steering-wheel',
  lead: 'pencil',
};

/** Autopilot carries the brand's tone, Review the info tone; the other two stay plain. */
export const MODE_TONE: Record<Level, { tint: string; ink: string }> = {
  auto: { tint: 'var(--brand-tint)', ink: 'var(--brand-ink)' },
  review: { tint: 'var(--info-tint)', ink: 'var(--info-ink)' },
  guide: { tint: 'var(--surface-sunken)', ink: 'var(--text-strong)' },
  lead: { tint: 'var(--surface-sunken)', ink: 'var(--text-strong)' },
};
