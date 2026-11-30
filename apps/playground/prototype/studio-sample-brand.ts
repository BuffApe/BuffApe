// The three brand directions the studio offers Notes: BuffCore's starter themes and the
// playground's own, each shown by the real app in that theme. Their colors are the themes' own.

import { type Theme, themes } from '@buffcore/tokens';
import type { Direction } from '../admin/src/prototype/views.ts';
import { theme as precision } from '../design/theme.ts';

const direction = (
  id: string,
  name: string,
  theme: Theme,
  line: string,
  voice: string,
  type: string,
): Direction => {
  const c = theme.color.light;
  return {
    id,
    name,
    line,
    voice,
    theme: theme.key,
    type,
    radius: theme.radius['radius-control'],
    colors: [
      { name: 'Brand', value: c['brand-solid'] },
      { name: 'Tint', value: c['brand-tint'] },
      { name: 'Ground', value: c['surface-page'] },
      { name: 'Ink', value: c['text-strong'] },
    ],
  };
};

export const studioDirections = {
  directions: [
    direction(
      'calm',
      'Clear and calm',
      themes.neutral,
      'Write it down.',
      'Plain and quiet. Short sentences, no exclamation marks.',
      `${themes.neutral.font.body[0]}, regular weights`,
    ),
    direction(
      'warm',
      'Warm and human',
      themes.soft,
      'Got a thought? Keep it here.',
      'Friendly and unhurried, like a note on the fridge.',
      `${themes.soft.font.body[0]}, softer shapes`,
    ),
    direction(
      'precise',
      'Technical and precise',
      precision,
      'Write. Keep. Find.',
      'Exact and fast. Three verbs, nothing else.',
      `${precision.font.body[0]}, large tight headlines`,
    ),
  ] satisfies Direction[],
  /** What the agent picks on Auto, and why: the approval stays the person's. */
  pick: {
    id: 'warm',
    why: 'Notes is for one thought in thirty seconds, often on a phone: a warm, plain voice fits the brief best.',
  },
};
